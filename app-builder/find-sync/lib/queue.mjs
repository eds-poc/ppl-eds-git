/*
 * The find sync's queue in App Builder: fragment events mark "changes waiting"; one sync run at a
 * time takes them, waits for a quiet moment (authors often save many fragments in a row), syncs
 * both sites, and goes again if more changes came in meanwhile. No App Builder library here:
 * `state` (aio-lib-state: get/put/delete), `startSync` (invokes the sync action without waiting)
 * and `syncSites` are passed in, so it runs the same in the tests.
 */

export const PENDING = 'find-sync.pending';
export const LOCK = 'find-sync.lock';
export const LAST_RUN = 'find-sync.last-run';
// a run that died keeps the lock at most this long (seconds)
export const LOCK_TTL = 15 * 60;
// how long after the last change a run waits, and at most how many rounds one run makes
export const QUIET_MS = 30 * 1000;
export const MAX_ROUNDS = 5;

const AEM_FRAGMENT_EVENT = /^aem\.sites\.contentFragment\./;

// how long the waiting changes and the last run's report are kept (seconds)
const WEEK = 7 * 24 * 60 * 60;
const YEAR = 365 * 24 * 60 * 60;

const readJson = (entry) => {
  if (!entry?.value) return null;
  try {
    return JSON.parse(entry.value);
  } catch {
    return null;
  }
};

/**
 * What a fragment event is about: its type and the fragment's path ('' when the event doesn't
 * say), from an I/O Events delivery (a CloudEvent, as the action's params or under `event`).
 * @param {Object} params
 * @returns {{type: string, path: string, id: string}}
 */
export function readEvent(params = {}) {
  const event = params.event && typeof params.event === 'object' ? params.event : params;
  const data = event.data || {};
  const fragment = data.contentFragment || data.fragment || data;
  return {
    type: String(event.type || params.type || ''),
    path: String(fragment.path || data.path || data.repositoryPath || ''),
    id: String(fragment.id || data.id || ''),
  };
}

/**
 * Handles one fragment event: an AEM fragment event for a fragment in the find folder (or one
 * that doesn't say where) marks changes waiting, and starts a sync run unless one is running.
 * @param {Object} params The action's params
 * @param {{state: Object, startSync: function(): Promise<void>, root: string,
 *   now?: function(): number}} deps
 * @returns {Promise<{queued: boolean, started: boolean, why: string}>}
 */
export async function onFragmentEvent(params, {
  state, startSync, root, now = Date.now,
}) {
  const event = readEvent(params);
  if (!AEM_FRAGMENT_EVENT.test(event.type)) return { queued: false, started: false, why: `not a fragment event: ${event.type || 'no type'}` };
  if (event.path && !event.path.startsWith(`${root}/`)) return { queued: false, started: false, why: `not in ${root}: ${event.path}` };
  const pending = readJson(await state.get(PENDING)) || { since: now(), count: 0 };
  pending.count += 1;
  pending.last = now();
  pending.lastEvent = event;
  await state.put(PENDING, JSON.stringify(pending), { ttl: WEEK });
  const lock = readJson(await state.get(LOCK));
  if (lock) return { queued: true, started: false, why: `a run is going (since ${new Date(lock.at).toISOString()}); it takes this change too` };
  await startSync();
  return { queued: true, started: true, why: `${event.type} ${event.path || event.id}` };
}

/**
 * One sync run: takes the lock (or stops if another run has it), then while changes are waiting
 * (at most MAX_ROUNDS): waits until QUIET_MS after the last change, takes them, syncs the sites.
 * The lock goes at the end, also after a failure; a failed round leaves its changes waiting.
 * @param {Object} params The action's params (`force`: sync even without changes waiting)
 * @param {{state: Object, syncSites: function(): Promise<Object>, sleep?: function(number):
 *   Promise<void>, now?: function(): number, runId?: string}} deps
 * @returns {Promise<{ran: number, skipped?: string, results: Object[]}>}
 */
export async function runQueued(params, {
  state, syncSites, sleep = (ms) => new Promise((r) => { setTimeout(r, ms); }),
  now = Date.now, runId = `run-${Date.now()}`,
}) {
  const held = readJson(await state.get(LOCK));
  if (held && held.id !== runId) return { ran: 0, skipped: `another run has the lock (${held.id})`, results: [] };
  await state.put(LOCK, JSON.stringify({ id: runId, at: now() }), { ttl: LOCK_TTL });
  const results = [];
  try {
    let force = Boolean(params.force);
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      // eslint-disable-next-line no-await-in-loop
      let pending = readJson(await state.get(PENDING));
      if (!pending && !force) break;
      // a quiet moment first: more saves of the same batch come in
      while (pending && now() - pending.last < QUIET_MS) {
        // eslint-disable-next-line no-await-in-loop
        await sleep(Math.min(QUIET_MS, QUIET_MS - (now() - pending.last) + 1000));
        // eslint-disable-next-line no-await-in-loop
        pending = readJson(await state.get(PENDING));
      }
      // eslint-disable-next-line no-await-in-loop
      if (pending) await state.delete(PENDING);
      force = false;
      try {
        // eslint-disable-next-line no-await-in-loop
        const result = await syncSites();
        results.push({ at: now(), changes: pending?.count || 0, ...result });
      } catch (error) {
        // the changes stay waiting for the next event or a manual run
        if (pending) {
          // eslint-disable-next-line no-await-in-loop
          const again = readJson(await state.get(PENDING))
            || { since: pending.since, count: 0, last: now() };
          again.count += pending.count;
          // eslint-disable-next-line no-await-in-loop
          await state.put(PENDING, JSON.stringify(again), { ttl: WEEK });
        }
        results.push({ at: now(), changes: pending?.count || 0, error: error.message });
        break;
      }
    }
  } finally {
    await state.put(LAST_RUN, JSON.stringify({ id: runId, at: now(), results }), { ttl: YEAR });
    await state.delete(LOCK);
  }
  return { ran: results.length, results };
}

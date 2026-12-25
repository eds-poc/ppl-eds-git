#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Local tests of the App Builder app (no network, no App Builder libraries): the event filter,
 * the queue (one run at a time, quiet moment, more rounds, failures) and the run of both sites
 * against stand-ins for Author and Edge Delivery, with the trial fragments.
 *
 *   node app-builder/find-sync/test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOCK, onFragmentEvent, PENDING, QUIET_MS, readEvent, runQueued,
} from './lib/queue.mjs';
import { edgeKeyName, syncSites } from './lib/sites.mjs';
import { seedFragments } from '../../tools/find-sync/lib/seed.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (file) => JSON.parse(readFileSync(join(here, file), 'utf8'));
const settings = read('../../tools/find-sync/languages.json');
const ROOT = settings.root;

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok   ${name}`);
}

// aio-lib-state as the code uses it
function fakeState() {
  const map = new Map();
  return {
    map,
    get: async (key) => (map.has(key) ? { value: map.get(key) } : undefined),
    put: async (key, value) => { map.set(key, value); },
    delete: async (key) => { map.delete(key); },
  };
}
// a clock the fake sleep moves on
function fakeClock(start = 1e12) {
  let t = start;
  return { now: () => t, sleep: async (ms) => { t += ms; }, add: (ms) => { t += ms; } };
}
const event = (type, path) => ({ type, data: { path } });

await test('events: the type and the fragment path are read from either shape', () => {
  assert.deepEqual(readEvent(event('aem.sites.contentFragment.modified', `${ROOT}/a/b`)), { type: 'aem.sites.contentFragment.modified', path: `${ROOT}/a/b`, id: '' });
  assert.equal(readEvent({ event: { type: 'x', data: { contentFragment: { path: '/p', id: 'i' } } } }).path, '/p');
});

await test('events: other events and fragments outside the find folder are ignored', async () => {
  const state = fakeState();
  let started = 0;
  const deps = { state, root: ROOT, startSync: async () => { started += 1; } };
  assert.equal((await onFragmentEvent(event('aem.sites.page.published', `${ROOT}/a`), deps)).queued, false);
  assert.equal((await onFragmentEvent(event('aem.sites.contentFragment.modified', '/content/dam/other/x'), deps)).queued, false);
  assert.equal(started, 0);
  assert.equal(state.map.size, 0);
});

await test('events: the first change starts a run; one during a run only queues', async () => {
  const state = fakeState();
  let started = 0;
  const deps = { state, root: ROOT, startSync: async () => { started += 1; } };
  const first = await onFragmentEvent(event('aem.sites.contentFragment.created', `${ROOT}/asia/x`), deps);
  assert.deepEqual([first.queued, first.started], [true, true]);
  await state.put(LOCK, JSON.stringify({ id: 'r1', at: Date.now() }));
  const second = await onFragmentEvent(event('aem.sites.contentFragment.modified', `${ROOT}/asia/y`), deps);
  assert.deepEqual([second.queued, second.started], [true, false]);
  assert.equal(started, 1);
  assert.equal(JSON.parse(state.map.get(PENDING)).count, 2);
});

await test('queue: nothing waiting, nothing run (unless forced); the lock is given back', async () => {
  const state = fakeState();
  let runs = 0;
  const none = await runQueued({}, { state, syncSites: async () => { runs += 1; return {}; } });
  assert.equal(none.ran, 0);
  const count = async () => { runs += 1; return {}; };
  const forced = await runQueued({ force: true }, { state, syncSites: count });
  assert.equal(forced.ran, 1);
  assert.equal(runs, 1);
  assert.equal(state.map.has(LOCK), false);
});

await test('queue: waits for a quiet moment, then one sync for the whole batch', async () => {
  const state = fakeState();
  const clock = fakeClock();
  await state.put(PENDING, JSON.stringify({ since: clock.now(), last: clock.now(), count: 12 }));
  let ranAt = 0;
  const result = await runQueued({}, {
    state,
    now: clock.now,
    sleep: clock.sleep,
    syncSites: async () => { ranAt = clock.now(); return { ok: 1 }; },
  });
  assert.equal(result.ran, 1);
  assert.equal(result.results[0].changes, 12);
  assert.ok(ranAt - 1e12 >= QUIET_MS);
  assert.equal(state.map.has(PENDING), false);
});

await test('queue: changes made during a run get a second round', async () => {
  const state = fakeState();
  const clock = fakeClock();
  await state.put(PENDING, JSON.stringify({ since: 0, last: 0, count: 1 }));
  let runs = 0;
  const result = await runQueued({}, {
    state,
    now: clock.now,
    sleep: clock.sleep,
    syncSites: async () => {
      runs += 1;
      const more = { since: clock.now(), last: clock.now(), count: 3 };
      if (runs === 1) await state.put(PENDING, JSON.stringify(more));
      return {};
    },
  });
  assert.equal(runs, 2);
  assert.deepEqual(result.results.map((r) => r.changes), [1, 3]);
});

await test('queue: a failed sync keeps its changes waiting; a held lock stops a second run', async () => {
  const state = fakeState();
  await state.put(PENDING, JSON.stringify({ since: 0, last: 0, count: 2 }));
  const failed = await runQueued({}, { state, syncSites: async () => { throw new Error('Author down'); } });
  assert.equal(failed.results[0].error, 'Author down');
  assert.equal(JSON.parse(state.map.get(PENDING)).count, 2);
  assert.equal(state.map.has(LOCK), false);
  await state.put(LOCK, JSON.stringify({ id: 'other', at: 0 }));
  const blocked = await runQueued({}, { state, runId: 'mine', syncSites: async () => ({}) });
  assert.match(blocked.skipped, /another run/);
});

// stand-ins for Author and Edge Delivery, recording the writes
function fakeClients(fragments) {
  const calls = [];
  const tags = [];
  let listed = 0;
  const author = {
    listFragments: async () => { listed += 1; return fragments; },
    hasTags: async () => true,
    readTags: async () => tags,
    findPicks: async () => [],
    saveTag: async (path, props) => { tags.push({ 'jcr:path': path, ...props }); },
    moveTag: async () => {},
    importTags: async () => calls.push(['importTags']),
    writeSheet: async (path) => calls.push(['writeSheet', path]),
  };
  const edge = (site, key) => ({
    publishedRows: async () => [],
    previewAndPublish: async (path) => calls.push(['sheet', key, path]),
    publishPages: async (paths, { goLive }) => { calls.push(['pages', key, paths.length, goLive]); return { ok: paths, failed: [] }; },
    unpublishPages: async () => ({ ok: [], failed: [] }),
  });
  return {
    author, edge, calls, listed: () => listed,
  };
}
const trial = seedFragments(read('../../tools/find-sync/seed/trial.json'), settings)
  .map((f, i) => ({ ...f, id: `id-${i}` }));

await test('sites: fragments read once, tags with the first site only, both sites written', async () => {
  const fake = fakeClients(trial);
  // (no tags yet: the first site's run makes the 48 trial tags, then reads them back)
  const lines = [];
  const result = await syncSites({ MODE: 'live' }, {
    settings, out: (l) => lines.push(l), clients: { author: fake.author, edge: fake.edge },
  });
  assert.equal(fake.listed(), 1);
  assert.deepEqual(result.sites.map((s) => s.site), ['ppl-eds-git', 'ppl-eds']);
  assert.equal(result.sites[0].tags, 48);
  assert.equal(result.sites[1].tags, 0);
  const sheets = fake.calls.filter((c) => c[0] === 'writeSheet').map((c) => c[1]);
  assert.equal(sheets.length, 10);
  assert.ok(sheets.includes('/content/ppl-eds/data/find-locations-ja-jp'));
  assert.ok(fake.calls.filter((c) => c[0] === 'pages').every((c) => c[3] === true));
});

await test('sites: dry-run writes nothing; preview-only previews pages only', async () => {
  const dry = fakeClients(trial);
  await syncSites({ MODE: 'dry-run' }, { settings, clients: { author: dry.author, edge: dry.edge } });
  assert.deepEqual(dry.calls, []);
  const preview = fakeClients(trial);
  await syncSites({ MODE: 'preview-only', SITES: 'ppl-eds-git' }, { settings, clients: { author: preview.author, edge: preview.edge } });
  const pages = preview.calls.filter((c) => c[0] === 'pages');
  assert.equal(pages.length, 5);
  assert.ok(pages.every((c) => c[3] === false));
});

await test('sites: missing keys or an unknown site stop before anything is read', async () => {
  assert.equal(edgeKeyName('ppl-eds-git'), 'EDS_KEY_PPL_EDS_GIT');
  await assert.rejects(syncSites({}, { settings }), /Missing inputs: AEM_SERVICE_CREDENTIALS, EDS_KEY_PPL_EDS_GIT, EDS_KEY_PPL_EDS/);
  await assert.rejects(syncSites({ SITES: 'nope' }, { settings }), /Unknown site/);
  await assert.rejects(syncSites({ MODE: 'fast' }, { settings }), /Unknown MODE/);
});

console.log(`\n${passed} passed`);

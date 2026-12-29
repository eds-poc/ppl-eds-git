/*
 * The locations CSV jobs behind the Content Fragments console button (README "Locations CSV in the
 * Content Fragments console"): export (the current locations as a CSV), check (an author's CSV
 * against Author, read only) and import (the checked CSV, update only: nothing is deleted). The
 * dialog starts a job through the csv web action and asks for its status; the job action does
 * the work in the background, as the signed-in author (their AEM permissions, their name on the
 * changes). Jobs are kept in aio-lib-state, their files (the CSV, reports, backups) in
 * aio-lib-files. No App Builder library here: state, files, the Author and Edge clients and
 * `invoke` (starts the job action without waiting) are passed in, so it runs the same in the tests.
 */
import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import {
  decodeCsv, fragmentsToItems, itemsToCsv, toCsv,
} from '../../../tools/find-sync/lib/csv.mjs';
import { placeLabel } from '../../../tools/find-sync/lib/import.mjs';
import {
  applySteps, checkImport, importSteps, readBack, stepsKey, toPublish,
} from '../../../tools/find-sync/lib/import-run.mjs';

export const KINDS = ['export', 'check', 'import'];
const JOB = (id) => `find-csv.job.${id}`;
export const LOCK = 'find-csv.lock';
// jobs (and their files' addresses) are kept 30 days; a lock at most 20 minutes after its job's
// last sign of life
const JOB_TTL = 30 * 24 * 60 * 60;
const LOCK_TTL = 20 * 60;
// the largest CSV taken (after unzipping): 923 locations are about 0.7 MB
export const MAX_CSV_BYTES = 8 * 1024 * 1024;
// how long one run of the job action writes before it hands over to the next (its limit is 10 min)
export const RUN_MS = 7 * 60 * 1000;
// how many lines of each list a job's status carries (the full report is a file)
const LIST = 300;

/**
 * Who a token belongs to (the IMS user id), read from the token (already checked by I/O
 * Runtime's require-adobe-auth); '' if it can't be read.
 * @param {string} token
 * @returns {string}
 */
export function userOf(token) {
  try {
    const payload = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
    return String(payload.user_id || payload.sub || '');
  } catch {
    return '';
  }
}

const filePath = (id, name) => `find-sync/csv/${id}/${name}`;
const readJson = (entry) => {
  if (!entry?.value) return null;
  try {
    return JSON.parse(entry.value);
  } catch {
    return null;
  }
};

export async function getJob(state, id) {
  return /^[a-z]+-[0-9a-zA-Z-]+$/.test(String(id)) ? readJson(await state.get(JOB(id))) : null;
}

async function saveJob(state, job, now) {
  const saved = { ...job, updated: new Date(now()).toISOString() };
  await state.put(JOB(job.id), JSON.stringify(saved), { ttl: JOB_TTL });
  return saved;
}

/**
 * Starts a job (the web action): saves it, then starts the job action.
 * @param {string} kind export, check or import
 * @param {Object} input check: {csv: gzip+base64 text, fileName}; import: {checkId}
 * @param {{state: Object, files: Object, user: string, invoke: function(Object): Promise<void>,
 *   now?: function(): number}} deps
 * @returns {Promise<Object>} The job
 */
export async function startJob(kind, input, {
  state, files, user, invoke, now = Date.now,
}) {
  if (!KINDS.includes(kind)) throw Object.assign(new Error(`Unknown job ${kind}`), { status: 400 });
  if (!user) throw Object.assign(new Error('Sign in to AEM again'), { status: 401 });
  const id = `${kind}-${new Date(now()).toISOString().replace(/[^0-9]/g, '').slice(0, 14)}-${randomUUID().slice(0, 8)}`;
  const job = {
    id, kind, user, status: 'queued', created: new Date(now()).toISOString(), files: {},
  };
  if (kind === 'check') {
    let bytes;
    try {
      bytes = gunzipSync(Buffer.from(String(input.csv || ''), 'base64'), { maxOutputLength: MAX_CSV_BYTES });
    } catch {
      throw Object.assign(new Error(`The file couldn't be read, or is larger than ${MAX_CSV_BYTES / 1024 / 1024} MB`), { status: 400 });
    }
    // not UTF-8: said now, before a job starts
    try {
      decodeCsv(bytes);
    } catch (e) {
      throw Object.assign(new Error(e.message), { status: 400 });
    }
    job.fileName = String(input.fileName || 'locations.csv').slice(0, 200);
    job.files.csv = filePath(id, 'upload.csv');
    await files.write(job.files.csv, bytes);
  }
  if (kind === 'import') {
    const check = await getJob(state, input.checkId);
    if (!check || check.kind !== 'check' || check.user !== user) {
      throw Object.assign(new Error('Check the file first'), { status: 400 });
    }
    if (check.status !== 'done' || !check.summary?.ok) {
      throw Object.assign(new Error('The check found problems: fix the file and check it again'), { status: 400 });
    }
    if (!check.summary.steps) throw Object.assign(new Error('Nothing to import: the file is the same as Author'), { status: 400 });
    if (check.importId) throw Object.assign(new Error('This check was imported already: check the file again'), { status: 409 });
    const held = readJson(await state.get(LOCK));
    if (held && held.id) {
      throw Object.assign(new Error(`Another import is running (started ${held.started}); try again when it has finished`), { status: 409 });
    }
    job.checkId = check.id;
    job.fileName = check.fileName;
    job.files.csv = check.files.csv;
    await saveJob(state, { ...check, importId: id }, now);
  }
  const saved = await saveJob(state, job, now);
  await invoke({ jobId: id });
  return saved;
}

/**
 * A signed URL to download one of a job's files (good for 30 minutes).
 * @returns {Promise<string>}
 */
export async function downloadUrl(state, files, { id, file, user }) {
  const job = await getJob(state, id);
  if (!job || job.user !== user || !job.files?.[file]) throw Object.assign(new Error('No such file'), { status: 404 });
  return files.generatePresignURL(job.files[file], { expiryInSeconds: 30 * 60 });
}

// what a check's status carries: counts and the first lines of each list
function checkSummary(check, steps) {
  const plan = check.plan || { create: [], update: [], same: 0 };
  return {
    ok: check.ok,
    problems: check.problems.slice(0, LIST),
    problemCount: check.problems.length,
    errors: check.errors.slice(0, LIST),
    errorCount: check.errors.length,
    rows: check.counts?.rows || 0,
    kept: check.counts?.kept || 0,
    create: plan.create.slice(0, LIST).map((b) => ({ path: `/content/dam${b.parentPath}/${b.name}`, title: b.title })),
    createCount: plan.create.length,
    update: plan.update.slice(0, LIST).map((u) => ({
      path: u.fragment.path, label: placeLabel(u.item), changes: u.changes, emptied: u.emptied,
    })),
    updateCount: plan.update.length,
    same: plan.same,
    titles: (check.titles || []).map((t) => ({ path: t.path, before: t.before, title: t.title })),
    impact: check.impact || [],
    missingModels: check.missingModels || [],
    steps: steps.length,
    key: createHash('sha256').update(stepsKey(steps)).digest('hex'),
  };
}

async function runExport(job, {
  state, files, author, settings, now = Date.now,
}, out, report) {
  const fragments = await author.listFragments(settings.root);
  const items = fragmentsToItems(fragments, settings);
  job.files.csv = filePath(job.id, 'locations.csv');
  await files.write(job.files.csv, toCsv(itemsToCsv(items, settings)));
  out(`Exported ${items.length} locations`);
  await report();
  return saveJob(state, {
    ...job, status: 'done', summary: { rows: items.length },
  }, now);
}

async function checkFile(job, {
  files, author, edge, settings, definitions,
}, out) {
  const csv = await files.read(job.files.csv);
  return checkImport({
    csv: new Uint8Array(csv), updateOnly: true, settings, definitions, author, edge, out,
  });
}

async function runCheck(job, deps, out, report) {
  const { state, now = Date.now } = deps;
  out(`Check of ${job.fileName} (update only: nothing is deleted)`);
  const result = await checkFile(job, deps, out);
  const steps = result.ok ? importSteps(result) : [];
  const summary = checkSummary(result, steps);
  if (result.ok && summary.missingModels.length) {
    summary.ok = false;
    summary.errors.push(`Models missing on Author: ${summary.missingModels.join(', ')}`);
    summary.errorCount += 1;
  }
  out(summary.ok ? `\n${steps.length ? `${steps.length} change(s) to import` : 'Nothing to change'}` : '\nNot importable: fix the problems above');
  await report();
  return saveJob(state, { ...job, status: 'done', summary }, now);
}

async function releaseLock(state, id) {
  const held = readJson(await state.get(LOCK));
  if (held?.id === id) await state.delete(LOCK);
}

async function runImport(job, params, deps, out, report) {
  const {
    state, files, author, settings, invoke, now = Date.now,
  } = deps;
  const deadline = now() + RUN_MS;
  const lock = { id: job.id, started: job.started || new Date(now()).toISOString() };
  let steps;
  let next = 0;
  if (!params.resume) {
    const held = readJson(await state.get(LOCK));
    if (held && held.id !== job.id) throw new Error('Another import is running');
    await state.put(LOCK, JSON.stringify(lock), { ttl: LOCK_TTL });
    // the check again: the import goes ahead only if Author still gives the same changes
    out(`Import of ${job.fileName} (update only: nothing is deleted)`);
    const result = await checkFile(job, deps, out);
    if (!result.ok || result.missingModels.length) throw new Error('The file no longer passes the check: check it again');
    steps = importSteps(result);
    const checked = await getJob(state, job.checkId);
    if (checkSummary(result, steps).key !== checked?.summary?.key) {
      throw new Error('The fragments changed on Author since the check (someone edited them, or another import ran): check the file again, nothing was written');
    }
    job.files.backup = filePath(job.id, 'before-import.json');
    await files.write(job.files.backup, JSON.stringify({
      author: settings.author,
      root: settings.root,
      exported: new Date(now()).toISOString(),
      csv: job.fileName,
      fragments: result.fragments,
    }, null, 1));
    await files.write(filePath(job.id, 'steps.json'), JSON.stringify({
      steps, after: Object.fromEntries(result.after), expected: result.items.length,
    }));
    out(`\nBackup saved. Writing ${steps.length} change(s)`);
  } else {
    next = job.progress?.done || 0;
  }
  const saved = JSON.parse(String(await files.read(filePath(job.id, 'steps.json'))));
  steps = saved.steps;
  job.progress = { done: next, total: steps.length };
  await saveJob(state, job, now);
  const applied = await applySteps(steps, author, {
    from: next,
    deadline,
    now,
    out,
    onStep: async (done) => {
      job.progress = { done, total: steps.length };
      if (done % 10 === 0) {
        await saveJob(state, job, now);
        await state.put(LOCK, JSON.stringify(lock), { ttl: LOCK_TTL });
      }
    },
  });
  job.removedFolders = (job.removedFolders || 0) + applied.removedFolders;
  job.progress = { done: applied.next, total: steps.length };
  if (!applied.done) {
    // out of time for this run: the next one goes on from here
    out(`  ${applied.next} of ${steps.length} saved; going on`);
    await report();
    await saveJob(state, job, now);
    await state.put(LOCK, JSON.stringify(lock), { ttl: LOCK_TTL });
    await invoke({ jobId: job.id, resume: true });
    return job;
  }
  const back = await readBack(author, settings, saved.after, saved.expected);
  const publish = toPublish(steps);
  out(`\nDone: ${steps.length} change(s) saved; ${back.fragments} fragments on Author`);
  out(back.ok ? 'Read-back matches the file in every language.' : `Read-back differs from the file (${back.differ.join(', ') || `${back.fragments} fragments for ${saved.expected} locations`})`);
  out(`\nTo publish (${publish.length}):`);
  publish.forEach((p) => out(`  ${p}`));
  await report();
  await releaseLock(state, job.id);
  return saveJob(state, {
    ...job,
    status: back.ok ? 'done' : 'failed',
    error: back.ok ? undefined : 'The fragments on Author differ from the file after the import: see the report; the backup has every fragment as it was',
    summary: { saved: steps.length, readBack: back, toPublish: publish },
  }, now);
}

/**
 * Runs (or goes on with) a job: the job action.
 * @param {{jobId: string, resume?: boolean}} params
 * @param {{state: Object, files: Object, author: Object, edge: Object, settings: Object,
 *   definitions: Object, invoke: function(Object): Promise<void>, now?: function(): number,
 *   log?: function(string): void}} deps author: signed in as the job's author
 * @returns {Promise<Object>} The job as saved
 */
export async function runJob(params, deps) {
  const {
    state, files, now = Date.now, log = () => {},
  } = deps;
  const job = await getJob(state, params.jobId);
  if (!job) throw new Error(`No job ${params.jobId}`);
  if (['done', 'failed'].includes(job.status)) return job;
  const lines = [];
  const out = (line) => {
    lines.push(line);
    log(line);
  };
  // a resumed import adds to its report
  const before = params.resume ? await files.read(filePath(job.id, 'report.txt')).then(String, () => '') : '';
  const report = async () => {
    job.files.report = filePath(job.id, 'report.txt');
    await files.write(job.files.report, `${before}${lines.join('\n')}\n`);
  };
  try {
    if (!params.resume) {
      job.started = new Date(now()).toISOString();
      job.status = 'running';
      await saveJob(state, job, now);
    }
    if (job.kind === 'export') return await runExport(job, deps, out, report);
    if (job.kind === 'check') return await runCheck(job, deps, out, report);
    return await runImport(job, params, deps, out, report);
  } catch (error) {
    out(`\nSTOPPED: ${error.message}`);
    await report().catch(() => {});
    if (job.kind === 'import') await releaseLock(state, job.id);
    const done = job.progress ? ` ${job.progress.done} of ${job.progress.total} changes were saved before it stopped; the backup has every fragment as it was.` : '';
    return saveJob(state, { ...job, status: 'failed', error: `${error.message}.${done}` }, now);
  }
}

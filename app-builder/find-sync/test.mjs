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
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOCK, onFragmentEvent, PENDING, QUIET_MS, readEvent, runQueued,
} from './lib/queue.mjs';
import {
  edgeKeyName, keyExpiry, keyWarning, syncSites,
} from './lib/sites.mjs';
import { seedFragments } from '../../tools/find-sync/lib/seed.mjs';
import { readCredentials, tokenSource } from '../../tools/find-sync/lib/ims.mjs';
import { edgeClient } from '../../tools/find-sync/lib/edge.mjs';
import { authorClient, publishedVersionOf } from '../../tools/find-sync/lib/aem.mjs';
import { runSync } from '../../tools/find-sync/lib/run.mjs';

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
function fakeClients(fragments, { live = {} } = {}) {
  const calls = [];
  const tags = [];
  const sheets = new Map();
  let listed = 0;
  const author = {
    listFragments: async () => { listed += 1; return fragments; },
    // (a fragment without a status counts as published here; the real reading has its own test)
    publishedFragments: async (all) => {
      const out = {
        fragments: [], left: [], fromVersion: [], noVersion: [],
      };
      all.forEach((f) => (!f.status || f.status === 'PUBLISHED' ? out.fragments.push(f) : out.left.push(f.path)));
      return out;
    },
    readSheet: async (path) => sheets.get(path) || [],
    hasTags: async () => true,
    readTags: async () => tags,
    findPicks: async () => [],
    saveTag: async (path, props) => { tags.push({ 'jcr:path': path, ...props }); },
    moveTag: async () => {},
    importTags: async () => calls.push(['importTags']),
    writeSheet: async (path, title, rows) => { sheets.set(path, rows); calls.push(['writeSheet', path]); },
  };
  const edge = (site, key) => ({
    publishedRows: async (sheet) => live[`${key}${sheet}`] || [],
    isLive: async (path) => { calls.push(['isLive', key, path]); return true; },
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

await test('sites: a site that fails does not stop the others; the run still counts as failed', async () => {
  const fake = fakeClients(trial);
  const edge = (site, key) => {
    const client = fake.edge(site, key);
    if (key !== 'ppl-eds-git') return client;
    return { ...client, previewAndPublish: async () => { throw new Error('HTTP 401'); } };
  };
  const lines = [];
  const error = await syncSites({ MODE: 'live', SITES: 'ppl-eds-git, ppl-eds' }, {
    settings, out: (l) => lines.push(l), clients: { author: fake.author, edge },
  }).then(() => null, (e) => e);
  assert.match(error.message, /^ppl-eds-git: HTTP 401$/);
  assert.deepEqual(error.sites.map((s) => [s.site, Boolean(s.error)]), [['ppl-eds-git', true], ['ppl-eds', false]]);
  assert.ok(lines.includes('\nSTOPPED ppl-eds-git: HTTP 401'));
  // ppl-eds wrote all its sheets and pages
  assert.equal(fake.calls.filter((c) => c[0] === 'sheet' && c[1] === 'ppl-eds').length, 5);
  // a "$NAME" the deploy left (no .env line) means every site
  const all = fakeClients(trial);
  const result = await syncSites({ MODE: 'dry-run', SITES: '$FIND_SYNC_SITES' }, { settings, clients: { author: all.author, edge: all.edge } });
  assert.deepEqual(result.sites.map((s) => s.site), ['ppl-eds-git', 'ppl-eds']);
  // only ppl-eds (after ppl-eds-git is gone): its key alone is needed, and it makes the tags
  const one = fakeClients(trial);
  const only = await syncSites({ MODE: 'live', SITES: 'ppl-eds' }, { settings, clients: { author: one.author, edge: one.edge } });
  assert.deepEqual(only.sites.map((s) => s.site), ['ppl-eds']);
  assert.equal(only.sites[0].tags, 48);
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

// a fake IMS answering token requests, recording them
function fakeIms(answer) {
  const asked = [];
  const fetchImpl = async (url, { body }) => {
    asked.push([url, Object.fromEntries(body)]);
    return { ok: true, status: 200, json: async () => answer };
  };
  return { asked, fetchImpl };
}

await test('sign-in: OAuth Server-to-Server credentials (client credentials, kept until near expiry)', async () => {
  const s2s = {
    imsEndpoint: 'ims-na1.adobelogin.com',
    technicalAccount: { clientId: 'cid', clientSecret: 'secret' },
    scopes: ['AdobeID', 'openid', 'read_organizations'],
  };
  const ims = fakeIms({ access_token: 'tok-1', expires_in: 86399 });
  const token = tokenSource(JSON.stringify(s2s), { fetchImpl: ims.fetchImpl });
  assert.equal(await token(), 'tok-1');
  assert.equal(await token(), 'tok-1');
  assert.equal(ims.asked.length, 1);
  assert.equal(ims.asked[0][0], 'https://ims-na1.adobelogin.com/ims/token/v3');
  assert.deepEqual(ims.asked[0][1], {
    grant_type: 'client_credentials', client_id: 'cid', client_secret: 'secret', scope: 'AdobeID,openid,read_organizations',
  });
  // the `integration` wrapper and scopes as text are read too; the IMS host defaults
  const wrapped = readCredentials({ integration: { ...s2s, imsEndpoint: undefined, scopes: 'AdobeID, openid' } });
  assert.equal(wrapped.type, 's2s');
  assert.equal(wrapped.imsEndpoint, 'ims-na1.adobelogin.com');
});

await test('sign-in: JWT service credentials still work; missing parts are named, secrets not shown', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwt = {
    integration: {
      imsEndpoint: 'ims-na1.adobelogin.com',
      org: 'org@AdobeOrg',
      id: 'tech@techacct.adobe.com',
      metascopes: 'ent_aem_cloud_api',
      privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      technicalAccount: { clientId: 'cid', clientSecret: 'secret' },
    },
  };
  const ims = fakeIms({ access_token: 'tok-2', expires_in: 86399000 });
  assert.equal(await tokenSource(jwt, { fetchImpl: ims.fetchImpl })(), 'tok-2');
  assert.equal(ims.asked[0][0], 'https://ims-na1.adobelogin.com/ims/exchange/jwt');
  assert.equal(ims.asked[0][1].jwt_token.split('.').length, 3);
  assert.throws(() => readCredentials({ technicalAccount: { clientId: 'cid' } }), /lack technicalAccount.clientSecret, scopes/);
  assert.throws(() => readCredentials('{secret'), (e) => /not valid JSON/.test(e.message) && !/secret/.test(e.message));
});

await test('edge: previews carry the AEM sign-in for Author (x-content-source-authorization); publishing does not', async () => {
  const sent = [];
  const realFetch = global.fetch;
  // the admin API as the client uses it: a job per bulk call, stopped at once, every path ok
  const answer = (url, body) => {
    if (url.endsWith('/details')) {
      const started = sent.filter((s) => s.method === 'POST' && s.url.endsWith('/*')).pop();
      const { paths = [] } = JSON.parse(started.body || '{}');
      return { data: { resources: paths.map((path) => ({ path, status: 200 })) } };
    }
    if (url.includes('/job/')) return { state: 'stopped' };
    return body ? { job: { name: 'job-1', topic: url.includes('/live/') ? 'live' : 'preview' } } : {};
  };
  global.fetch = async (url, {
    method, headers, body,
  }) => {
    sent.push({
      url, method, headers, body,
    });
    const json = answer(url, body);
    return {
      ok: true, status: 200, headers: { get: () => '' }, text: async () => JSON.stringify(json),
    };
  };
  try {
    let asked = 0;
    const edge = edgeClient({ org: 'o', site: 's', ref: 'main' }, {
      token: 'key', contentSourceToken: async () => { asked += 1; return 'aem-token'; },
    });
    await edge.previewAndPublish('/data/find-locations-en-uk.json');
    await edge.publishPages(['/en-uk/find/a']);
    const source = (s) => s.headers['x-content-source-authorization'];
    const previews = sent.filter((s) => s.method === 'POST' && s.url.includes('/preview/'));
    const lives = sent.filter((s) => s.method === 'POST' && s.url.includes('/live/'));
    assert.equal(previews.length, 2);
    assert.ok(previews.every((s) => source(s) === 'Bearer aem-token' && s.headers.Authorization === 'token key'));
    assert.equal(lives.length, 2);
    assert.ok(lives.every((s) => !source(s) && s.headers.Authorization === 'token key'));
    assert.equal(asked, 2);
    // without an AEM token (the command line: the environment signs in), no header
    sent.length = 0;
    await edgeClient({ org: 'o', site: 's', ref: 'main' }).previewAndPublish('/data/x.json');
    assert.ok(sent.every((s) => !source(s)));
  } finally {
    global.fetch = realFetch;
  }
});

await test('keys: a warning 30 days before an Edge Delivery key expires, and after', async () => {
  const jwt = (exp) => ['{"alg":"RS256"}', JSON.stringify({ exp, jti: 'id' }), 'sig']
    .map((p) => Buffer.from(p).toString('base64url')).join('.');
  const day = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2027, 10, 30);
  const key = jwt(Date.UTC(2027, 11, 25, 10) / 1000);
  assert.equal(keyExpiry(key).toISOString().slice(0, 10), '2027-12-25');
  assert.equal(keyWarning('ppl-eds', key, now - 30 * day), '');
  assert.match(keyWarning('ppl-eds', key, now), /ppl-eds Edge Delivery key \(EDS_KEY_PPL_EDS\) expires on 2027-12-25 \(in 25 days\)/);
  assert.match(keyWarning('ppl-eds', key, now + 30 * day), /expired on 2027-12-25/);
  // a key that isn't a JWT: no warning, no error, nothing of the key shown
  assert.equal(keyExpiry('not-a-jwt'), null);
  assert.equal(keyWarning('ppl-eds', 'not-a-jwt', now), '');
});

await test('published: the version saved at the last publish, not one made later', async () => {
  const versions = [
    { id: 'v1.1', created: '2026-12-25T04:54:47.94Z' },
    { id: 'v1.0', created: '2026-12-25T04:37:48.847Z' },
    { id: 'v0', created: '2026-12-24T01:00:00Z' },
  ];
  assert.equal(publishedVersionOf(versions, '2026-12-25T04:37:55.543Z').id, 'v1.0');
  assert.equal(publishedVersionOf(versions, '2026-12-25T05:00:00Z').id, 'v1.1');
  assert.equal(publishedVersionOf(versions, '2026-12-23T00:00:00Z'), null);
  assert.equal(publishedVersionOf(versions, undefined), null);
});

await test('published: PUBLISHED as is, MODIFIED as its published version, the rest left out', async () => {
  const item = (id, status, name) => ({
    id, path: `/content/dam/ppl-eds/find/${id}`, status, model: { path: '/m' }, title: id, fields: [{ name: 'displayName', values: [name] }],
  });
  const answers = {
    '/adobe/sites/cf/fragments/b': { ...item('b', 'MODIFIED', 'B edited'), published: { at: '2026-12-25T04:37:55Z' } },
    '/adobe/sites/cf/fragments/b/versions': { items: [{ id: 'vb', created: '2026-12-25T04:37:48Z' }] },
    '/adobe/sites/cf/fragments/b/versions/vb': item('b', 'MODIFIED', 'B as published'),
    '/adobe/sites/cf/fragments/c': { ...item('c', 'MODIFIED', 'C edited'), published: { at: '2026-12-25T04:00:00Z' } },
    '/adobe/sites/cf/fragments/c/versions': { items: [] },
  };
  const realFetch = global.fetch;
  global.fetch = async (url) => {
    const path = new URL(url).pathname;
    const body = answers[path];
    return {
      ok: Boolean(body), status: body ? 200 : 404, text: async () => JSON.stringify(body || {}),
    };
  };
  try {
    const author = authorClient('https://author.example', { token: 't' });
    const fragments = [
      { ...item('a', 'PUBLISHED', 'A'), fields: { displayName: 'A' } },
      { ...item('b', 'MODIFIED', 'B edited'), fields: { displayName: 'B edited' } },
      { ...item('c', 'MODIFIED', 'C edited'), fields: { displayName: 'C edited' } },
      { ...item('d', 'DRAFT', 'D'), fields: {} },
      { ...item('e', 'UNPUBLISHED', 'E'), fields: {} },
      { ...item('f', 'NEW', 'F'), fields: {} },
    ];
    const result = await author.publishedFragments(fragments);
    assert.deepEqual(result.fragments.map((f) => [f.id, f.fields.displayName]), [['a', 'A'], ['b', 'B as published'], ['c', 'C edited']]);
    assert.deepEqual(result.fromVersion, ['/content/dam/ppl-eds/find/b']);
    assert.deepEqual(result.noVersion, ['/content/dam/ppl-eds/find/c']);
    assert.deepEqual(result.left.map((p) => p.split('/').pop()), ['d', 'e', 'f']);
  } finally {
    global.fetch = realFetch;
  }
});

await test('published: drafts stay off the sheets but get their tags; a big removal stops the run first', async () => {
  // a lounge that's a draft: not in the sheets, still a tag (authors can pick it)
  const lounge = trial.find((f) => /lounge/.test(f.model));
  const mixed = trial.map((f) => (f === lounge ? { ...f, status: 'DRAFT' } : f));
  const fake = fakeClients(mixed);
  const lines = [];
  await runSync({
    settings, siteKey: 'ppl-eds', author: fake.author, edge: fake.edge(settings.sites['ppl-eds'], 'ppl-eds'), opts: { published: true }, out: (l) => lines.push(l),
  });
  assert.ok(lines.some((l) => /48 saved; 47 published .* 1 not published/.test(l)));
  assert.equal(fake.calls.filter((c) => c[0] === 'importTags').length, 0);
  const tagged = (await fake.author.readTags()).map((t) => t['jcr:path'].split('/').pop());
  assert.equal(tagged.length, 48);
  assert.ok(tagged.includes(lounge.id.toLowerCase()));
  const sheetRows = fake.calls.filter((c) => c[0] === 'writeSheet').length;
  assert.equal(sheetRows, 5);
  assert.ok(lines.some((l) => /^\nen-uk: \d+ rows/.test(l)));
  // nothing published (the start of the switch): the run stops before tags and sheets
  const live = {};
  const full = fakeClients(trial);
  await runSync({
    settings, siteKey: 'ppl-eds', author: full.author, edge: full.edge(settings.sites['ppl-eds'], 'ppl-eds'), opts: { published: false }, out: () => {}, onSheet: (lang, rows) => { live[`ppl-eds/data/find-locations-${lang}`] = rows; },
  });
  const drafts = trial.map((f) => ({ ...f, status: 'DRAFT' }));
  const stop = fakeClients(drafts);
  const edgeStop = { ...stop.edge(settings.sites['ppl-eds'], 'ppl-eds'), publishedRows: async (sheet) => live[`ppl-eds${sheet}`] || [] };
  const error = await runSync({
    settings, siteKey: 'ppl-eds', author: stop.author, edge: edgeStop, opts: { published: true }, out: () => {},
  }).then(() => null, (e) => e);
  assert.match(error.message, /would remove more than 20% .*are the fragments published/);
  assert.deepEqual(stop.calls, []);
});

await test('unchanged: a run with nothing to change writes and publishes nothing', async () => {
  const first = fakeClients(trial);
  const live = {};
  await runSync({
    settings, siteKey: 'ppl-eds', author: first.author, edge: first.edge(settings.sites['ppl-eds'], 'ppl-eds'), opts: { published: true }, out: () => {}, onSheet: (lang, rows) => { live[`/data/find-locations-${lang}`] = rows; },
  });
  const sheetsWritten = first.calls.filter((c) => c[0] === 'writeSheet').length;
  assert.equal(sheetsWritten, 5);
  // the same fragments again, the live sheets as wanted, Author's copies too: no writes
  first.calls.length = 0;
  const edge = { ...first.edge(settings.sites['ppl-eds'], 'ppl-eds'), publishedRows: async (sheet) => live[sheet] || [] };
  const lines = [];
  await runSync({
    settings, siteKey: 'ppl-eds', author: first.author, edge, opts: { published: true }, out: (l) => lines.push(l),
  });
  assert.deepEqual(first.calls.filter((c) => c[0] !== 'pages'), []);
  assert.equal(lines.filter((l) => l === '  sheet unchanged').length, 5);
});

await test('page images: the SEO images in use are published before the pages', async () => {
  // checked at its Edge Delivery address, published by its DAM path
  const image = '/content/dam/ppl-eds/metadata/Beijing_City.jpg';
  const web = '/content/dam/ppl-eds/metadata/beijing-city.jpg';
  const city = trial.find((f) => f.path.endsWith('/mainland-china/beijing/beijing'));
  const withImage = trial.map((f) => (f === city
    ? { ...f, fields: { ...f.fields, seoImage: image } } : f));
  const fake = fakeClients(withImage);
  const live = {};
  // the city's image isn't live yet (the default image is the template's: not checked)
  const base = fake.edge(settings.sites['ppl-eds'], 'ppl-eds');
  const edge = {
    ...base,
    isLive: async (path) => { fake.calls.push(['isLive', path]); return false; },
    publishPages: async (paths, opts = {}) => { fake.calls.push(['pages', paths]); return base.publishPages(paths, { goLive: true, ...opts }); },
  };
  const lines = [];
  await runSync({
    settings, siteKey: 'ppl-eds', author: fake.author, edge, opts: { published: true }, out: (l) => lines.push(l), onSheet: (lang, rows) => { live[`/data/find-locations-${lang}`] = rows; },
  });
  const order = fake.calls.filter((c) => c[0] === 'isLive' || (c[0] === 'pages' && Array.isArray(c[1])));
  assert.deepEqual(order.slice(0, 2), [['isLive', web], ['pages', [image]]]);
  assert.ok(Object.values(live).flat().some((r) => r.image === web));
  assert.ok(order.slice(2).every((c) => c[0] === 'pages' && !c[1].some((p) => p.startsWith('/content/dam/'))));
  assert.ok(lines.some((l) => /^\nPage images: 1 SEO image\(s\) in use/.test(l)));
  // next time, the image is in the published sheets: nothing is checked
  fake.calls.length = 0;
  const changed = withImage.map((f) => (f.path === city.path ? { ...f, fields: { ...f.fields, displayName: 'Beijing!' } } : f));
  const again = fakeClients(changed);
  const edge2 = {
    ...again.edge(settings.sites['ppl-eds'], 'ppl-eds'),
    publishedRows: async (sheet) => live[sheet] || [],
    isLive: async (path) => { again.calls.push(['isLive', path]); return true; },
  };
  await runSync({
    settings, siteKey: 'ppl-eds', author: again.author, edge: edge2, opts: { published: true }, out: () => {},
  });
  assert.deepEqual(again.calls.filter((c) => c[0] === 'isLive'), []);
});

/* ---------- the locations CSV jobs (the Content Fragments console button) ---------- */

const definitions = read('../../tools/find-sync/models.json');
// Author as the import sees it: fragments that creates and overwrites change, model ids, folders
function fakeAuthor(start, { failAt = -1 } = {}) {
  let list = start.map((f) => ({ ...f, fields: { ...f.fields }, status: f.status || 'DRAFT' }));
  const writes = [];
  const fieldsOf = (body) => Object.fromEntries(body.fields.map((f) => [f.name, f.values.length > 1 ? f.values : f.values[0] ?? '']));
  const write = (what) => {
    writes.push(what);
    if (writes.length === failAt) throw new Error('HTTP 500 on Author');
  };
  return {
    writes,
    list: () => list,
    listFragments: async () => list.map((f) => ({ ...f })),
    call: async (path) => {
      if (path.startsWith('/adobe/sites/cf/models')) {
        return { items: definitions.models.map((m) => ({ path: `${settings.modelsFolder}/${m.technicalName}`, id: m.technicalName })) };
      }
      return { 'jcr:title': 'same' };
    },
    findPicks: async () => [],
    ensureFolder: async (path) => write(['folder', path]),
    setFolderTitle: async (path) => write(['title', path]),
    createFragment: async (body) => {
      write(['create', body.name]);
      list.push({
        path: `${settings.root}${body.parentPath.slice(settings.root.length - '/content/dam'.length)}/${body.name}`,
        model: body.modelId,
        title: body.title,
        id: `new-${body.name}`,
        status: 'NEW',
        fields: fieldsOf(body),
      });
    },
    updateFragment: async (id, body) => {
      write(['update', id]);
      list = list.map((f) => (f.id === id ? {
        ...f, title: body.title, fields: fieldsOf(body), status: 'MODIFIED',
      } : f));
    },
  };
}
function fakeFiles() {
  const map = new Map();
  return {
    map,
    write: async (path, content) => { map.set(path, Buffer.from(content)); },
    read: async (path) => {
      if (!map.has(path)) throw new Error(`no file ${path}`);
      return map.get(path);
    },
    generatePresignURL: async (path) => `https://files.example/${path}`,
  };
}
const { gzipSync } = await import('node:zlib');
const {
  downloadUrl, getJob, LOCK: CSV_LOCK, RUN_MS, runJob, startJob,
} = await import('./lib/csv-jobs.mjs');
const {
  fragmentsToItems, itemsToCsv, parseCsv, toCsv,
} = await import('../../tools/find-sync/lib/csv.mjs');
const { buildSheets } = await import('../../tools/find-sync/lib/build.mjs');
const zipped = (text) => gzipSync(Buffer.from(text)).toString('base64');
// the trial as CSV rows: one lounge renamed, one new lounge (update only, lounges only)
function editedCsv() {
  const rows = parseCsv(toCsv(itemsToCsv(fragmentsToItems(trial, settings), settings)));
  const h = rows[0];
  const lounges = rows.slice(1).filter((r) => r[h.indexOf('lounge')]);
  const renamed = [...lounges[0]];
  renamed[h.indexOf('en-uk name')] = 'Renamed Lounge';
  const added = [...lounges[0]];
  added[h.indexOf('lounge')] = 'new-lounge';
  added[h.indexOf('page name')] = 'new-lounge';
  added[h.indexOf('code')] = 'PRNEW1';
  return toCsv([h, renamed, added]);
}
// one setup: state, files, Author, the live sheets as the trial gives them, a job action that
// runs when invoked (as I/O Runtime would, later)
// the trial as Author lists it: with English titles
const { titleOf } = await import('../../tools/find-sync/lib/seed.mjs');
const trialItems = read('../../tools/find-sync/seed/trial.json').items;
const titled = trial.map((f, i) => ({ ...f, title: titleOf(trialItems[i], settings) }));
function csvSetup(fragments = titled, options = {}) {
  const state = fakeState();
  const files = fakeFiles();
  const author = fakeAuthor(fragments, options);
  const live = buildSheets(trial, settings).sheets;
  const liveRows = async (sheet) => live.get(sheet.slice(settings.sheetPrefix.length)) || [];
  const edge = { publishedRows: liveRows };
  const invoked = [];
  const clock = options.clock || { now: Date.now };
  const deps = {
    state,
    files,
    author,
    edge,
    settings,
    definitions,
    now: clock.now,
    invoke: async (p) => { invoked.push(p); },
  };
  const start = (kind, input, user = 'author-1') => startJob(kind, input, {
    state, files, user, invoke: deps.invoke, now: clock.now,
  });
  const run = async () => {
    let job;
    // eslint-disable-next-line no-await-in-loop
    while (invoked.length) job = await runJob(invoked.shift(), deps);
    return job;
  };
  return {
    state, files, author, invoked, start, run, deps,
  };
}

await test('csv: export gives every location as a CSV to download', async () => {
  const t = csvSetup();
  const job = await t.start('export', {});
  assert.equal(job.status, 'queued');
  const done = await t.run();
  assert.equal(done.status, 'done');
  assert.equal(done.summary.rows, 48);
  const text = String(t.files.map.get(done.files.csv));
  assert.ok(text.startsWith('\uFEFFregion,country,city'));
  assert.equal(parseCsv(text).length, 49);
  assert.equal(await downloadUrl(t.state, t.files, { id: done.id, file: 'csv', user: 'author-1' }), `https://files.example/${done.files.csv}`);
  await assert.rejects(downloadUrl(t.state, t.files, { id: done.id, file: 'csv', user: 'someone-else' }), /No such file/);
});

await test('csv: a check reads only and lists the changes; problems are listed by row', async () => {
  const t = csvSetup();
  await t.start('check', { csv: zipped(editedCsv()), fileName: 'edited.csv' });
  const done = await t.run();
  assert.equal(done.status, 'done');
  const s = done.summary;
  assert.equal(s.ok, true);
  assert.deepEqual([s.rows, s.kept, s.createCount, s.updateCount, s.same], [2, 47, 1, 1, 47]);
  assert.deepEqual(s.update[0].changes, ['displayName', 'title']);
  assert.deepEqual(s.impact.find((l) => l.language === 'en-uk'), {
    language: 'en-uk', added: 1, changed: 1, removed: 0,
  });
  assert.deepEqual(t.author.writes, []);
  // a row with a problem: not importable
  const bad = editedCsv().replace('PRNEW1', '');
  await t.start('check', { csv: zipped(bad) });
  const failed = await t.run();
  assert.equal(failed.summary.ok, false);
  assert.ok(failed.summary.problems.some((p) => /^Row 3: /.test(p)), failed.summary.problems.join(' | '));
  // not UTF-8, or not a zipped file: refused before a job starts
  await assert.rejects(t.start('check', { csv: gzipSync(Buffer.from([0xff, 0xfe, 0x41])).toString('base64') }), /not UTF-8/);
  await assert.rejects(t.start('check', { csv: 'not zipped' }), /couldn't be read/);
});

await test('csv: the import writes the checked changes as drafts, reads back, lists what to publish', async () => {
  const t = csvSetup();
  const checked = await t.start('check', { csv: zipped(editedCsv()) });
  await t.run();
  await assert.rejects(t.start('import', { checkId: checked.id }, 'someone-else'), /Check the file first/);
  const job = await t.start('import', { checkId: checked.id });
  const done = await t.run();
  assert.equal(done.status, 'done', done.error);
  assert.deepEqual(t.author.writes.map((w) => w[0]), ['create', 'update']);
  assert.equal(done.summary.readBack.ok, true);
  assert.equal(done.summary.toPublish.length, 2);
  assert.ok(done.summary.toPublish[0].endsWith('/new-lounge'));
  assert.ok(t.files.map.has(done.files.backup));
  assert.equal(t.state.map.has(CSV_LOCK), false);
  // a check is imported once
  await assert.rejects(t.start('import', { checkId: checked.id }), /imported already/);
  assert.equal((await getJob(t.state, checked.id)).importId, job.id);
});

await test('csv: an import stops, writing nothing, if Author changed since the check', async () => {
  const t = csvSetup();
  const checked = await t.start('check', { csv: zipped(editedCsv()) });
  await t.run();
  // a lounge the CSV doesn't hold changes meanwhile: it is kept as it is, the import is the same
  const { path } = (await getJob(t.state, checked.id)).summary.update[0];
  const other = t.author.list().find((f) => f.model.endsWith('lounge') && f.path !== path);
  other.fields.order = 98;
  // the lounge the CSV overwrites changes meanwhile: the overwrite isn't the checked one any more
  t.author.list().find((f) => f.path === path).fields.order = 99;
  await t.start('import', { checkId: checked.id });
  const done = await t.run();
  assert.equal(done.status, 'failed');
  assert.match(done.error, /changed on Author since the check/);
  assert.deepEqual(t.author.writes, []);
  assert.equal(t.state.map.has(CSV_LOCK), false);
});

await test('csv: a long import goes on in a next run; a failed write says how far it got', async () => {
  // a new fragment takes longer than one run has: the overwrite goes to the next run
  let t0 = 1e12;
  const clock = { now: () => t0 };
  const t = csvSetup(titled, { clock });
  const realCreate = t.author.createFragment;
  t.author.createFragment = async (b) => { t0 += RUN_MS + 1; return realCreate(b); };
  const checked = await t.start('check', { csv: zipped(editedCsv()) });
  await t.run();
  await t.start('import', { checkId: checked.id });
  const first = await runJob(t.invoked.shift(), t.deps);
  assert.equal(first.status, 'running');
  assert.deepEqual(first.progress, { done: 1, total: 2 });
  assert.deepEqual(t.invoked, [{ jobId: first.id, resume: true }]);
  assert.ok(t.state.map.has(CSV_LOCK));
  const done = await t.run();
  assert.equal(done.status, 'done', done.error);
  assert.match(String(t.files.map.get(done.files.report)), /1 of 2 saved; going on[\s\S]*Read-back matches/);
  // a write that fails: the job fails, the lock is given back
  const f = csvSetup(titled, { failAt: 2 });
  const c2 = await f.start('check', { csv: zipped(editedCsv()) });
  await f.run();
  await f.start('import', { checkId: c2.id });
  const failed = await f.run();
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /HTTP 500 on Author\. 1 of 2 changes were saved/);
  assert.equal(f.state.map.has(CSV_LOCK), false);
});

console.log(`\n${passed} passed`);

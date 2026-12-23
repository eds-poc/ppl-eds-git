#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Local tests of the build (no network): the trial seed gives the expected sheets
 * (test/expected/<language>.json, the published sheets of the trial), and the hide rules work.
 * Nothing is read from or written to AEM.
 *
 *   node tools/find-sync/test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSheets, COLUMNS, PAGE_TYPES } from './lib/build.mjs';
import { seedFragments, seedRequests } from './lib/seed.mjs';
import { fieldName } from './lib/models.mjs';

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv.length > 2) throw new Error(`Unknown option ${process.argv[2]}`);
const read = (file) => JSON.parse(readFileSync(join(here, file), 'utf8'));
const settings = read('languages.json');
const definitions = read('models.json');
const seed = read('seed/trial.json');
const sites = settings.languages.map((l) => l.site);
const expected = new Map(sites.map((site) => [site, read(`test/expected/${site}.json`)]));

const fragments = seedFragments(seed, settings);
const build = (list = fragments, own = settings) => buildSheets(list, own);
const clean = (rows) => rows.map((r) => Object.fromEntries(COLUMNS.map((c) => [c, String(r[c] ?? '')])));
// a copy of the fragments with one fragment's fields changed (found by its path's end)
const edit = (end, change) => fragments.map((f) => (f.path.endsWith(end)
  ? { ...f, fields: change({ ...f.fields }) } : f));
// Beijing: the city, its 2 airports and 4 lounges
const BEIJING = '/china-regions/mainland-china/beijing';
const beijing = (rows) => rows.filter((r) => r.path.includes('/beijing/') || r.path.endsWith('/beijing'));
const same = (result, site) => {
  assert.deepEqual(clean(result.sheets.get(site)), expected.get(site), site);
};

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok   ${name}`);
}

test('the trial gives the expected sheets: 48 rows, 42 pages per language', () => {
  const result = build();
  assert.deepEqual([...result.report.problems, ...result.report.errors], []);
  assert.deepEqual(result.report.regions, ['asia', 'china-regions']);
  sites.forEach((site) => {
    same(result, site);
    assert.equal(result.sheets.get(site).filter((r) => PAGE_TYPES.includes(r.type)).length, 42);
  });
});

test('the seed creates 48 fragments in 25 folders, every value in a model field', () => {
  const models = {};
  definitions.models.forEach((m) => {
    models[m.technicalName.split('-').pop()] = { id: m.technicalName, fields: m.fields };
  });
  const { folders, fragments: requests } = seedRequests(seed, settings, models);
  assert.equal(requests.length, 48);
  assert.equal(folders.length, 25);
  assert.ok(requests.some((r) => r.name === 'hong-kong-country'));
  const valued = fragments.reduce((n, f) => n + Object.values(f.fields).filter((v) => v !== '').length, 0);
  assert.equal(requests.reduce((n, r) => n + r.fields.length, 0), valued);
});

test('a fragment of another model (e.g. the older find-*) is an error', () => {
  const result = build(fragments.map((f, i) => (i === 3 ? { ...f, model: 'find-city' } : f)));
  assert.equal(result.report.errors.length, 1);
  assert.match(result.report.errors[0], /needs a location-\* model/);
});

test('Active off hides an item and everything under it in every language', () => {
  const result = build(edit('/beijing/beijing', (f) => ({ ...f, active: false })));
  sites.forEach((site) => {
    assert.equal(beijing(result.sheets.get(site)).length, 0, site);
    assert.equal(result.sheets.get(site).length, 48 - 7, site);
  });
});

test('Show off on the English tab hides it in English only', () => {
  const result = build(edit('/beijing/beijing', (f) => ({ ...f, show: false })));
  assert.equal(beijing(result.sheets.get('en-uk')).length, 0);
  assert.equal(result.sheets.get('en-uk').length, 41);
  sites.filter((s) => s !== 'en-uk').forEach((site) => same(result, site));
});

test('Show off on one language tab hides it in that language only', () => {
  const result = build(edit('/beijing/beijing', (f) => ({ ...f, [fieldName('show', 'zh_cn')]: false })));
  assert.equal(beijing(result.sheets.get('zh-cn')).length, 0);
  sites.filter((s) => s !== 'zh-cn').forEach((site) => same(result, site));
});

test('Show off on a lounge hides only that lounge', () => {
  const result = build(edit('/v2-china-eastern', (f) => ({ ...f, [fieldName('show', 'ja_jp')]: false })));
  assert.equal(result.sheets.get('ja-jp').length, 47);
  assert.ok(!result.sheets.get('ja-jp').some((r) => r.path.endsWith('/v2-china-eastern')));
  same(result, 'en-uk');
});

const emptyJa = (f) => {
  const out = { ...f };
  ['displayName', 'seoTitle', 'seoDescription', 'seoKeywords'].forEach((n) => delete out[fieldName(n, 'ja_jp')]);
  return out;
};
test('an empty translation falls back to the English text', () => {
  const result = build(edit('/beijing/beijing', emptyJa));
  const row = result.sheets.get('ja-jp').find((r) => r.type === 'city' && r.path.endsWith('/beijing'));
  assert.equal(row.name, 'Beijing (PEK/PKX)');
  assert.equal(row.title, 'Beijing (PEK/PKX) (PKX) | Plaza Premium Lounge');
  assert.deepEqual(result.report.languages['ja-jp'].fallbacks, [`${BEIJING}/beijing`]);
  assert.equal(result.sheets.get('ja-jp').length, 48);
});

test('an empty translation is hidden with the hide rule', () => {
  const own = {
    ...settings,
    languages: settings.languages.map((l) => (l.site === 'ja-jp' ? { ...l, missing: 'hide' } : l)),
  };
  const result = build(edit('/beijing/beijing', emptyJa), own);
  assert.equal(beijing(result.sheets.get('ja-jp')).length, 0);
  same(result, 'en-uk');
});

test('an empty display name falls back per field (SEO title kept)', () => {
  const result = build(edit('/beijing/beijing', (f) => ({ ...f, [fieldName('displayName', 'pt_br')]: '' })));
  const row = result.sheets.get('pt-br').find((r) => r.type === 'city' && r.path.endsWith('/beijing'));
  assert.equal(row.name, 'Beijing (PEK/PKX)');
  assert.equal(row.title, 'Pequim (PEK/PKX) (PKX) | Plaza Premium Lounge');
});

console.log(`\n${passed} passed`);

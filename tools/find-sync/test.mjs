#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Local tests of the build (no network): region trees and master + language copies give the same
 * sheets, and the hide rules work in both. Nothing is read from or written to AEM.
 *
 *   node tools/find-sync/test.mjs                    compare with a build of the copies
 *   node tools/find-sync/test.mjs --baseline dir     also compare with saved sheets
 *                                                    (<dir>/<language>.json, e.g. the live ones)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSheets, COLUMNS, PAGE_TYPES } from './lib/build.mjs';
import { seedFragments } from './lib/seed.mjs';
import { fieldName } from './lib/models.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
argv.forEach((a, i) => {
  if (a !== '--baseline' && argv[i - 1] !== '--baseline') throw new Error(`Unknown option ${a}. Options: --baseline <dir>`);
});
const baselineDir = argv.includes('--baseline') ? resolve(argv[argv.indexOf('--baseline') + 1]) : '';
const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
const seed = JSON.parse(readFileSync(join(here, 'seed/trial.json'), 'utf8'));
const regions = seed.items.filter((i) => i.level === 'region').map((i) => i.key.split('/')[0]);
const PILOT = 'china-regions';
const OTHER = regions.find((r) => r !== PILOT);

const copiesOf = (region) => seedFragments(seed, settings, { region });
const treeOf = (region) => seedFragments(seed, settings, { tabs: true, region });
const build = (fragments, own = settings) => buildSheets(fragments, own);
const clean = (rows) => rows.map((r) => Object.fromEntries(COLUMNS.map((c) => [c, String(r[c] ?? '')])));
const paths = (rows) => rows.map((r) => r.path);
const sites = settings.languages.map((l) => l.site);
// the fragment of a tree item by its key's end (e.g. /beijing/beijing)
const edit = (fragments, end, change) => fragments.map((f) => (f.path.endsWith(end)
  ? { ...f, fields: change({ ...f.fields }) } : f));

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok   ${name}`);
}

const legacy = build([...copiesOf(PILOT), ...copiesOf(OTHER)]);
const pilot = build([...treeOf(PILOT), ...copiesOf(OTHER)]);

test('the copies build 48 rows and 42 pages per language, no problems', () => {
  sites.forEach((site) => {
    assert.equal(legacy.sheets.get(site).length, 48);
    assert.equal(legacy.sheets.get(site).filter((r) => PAGE_TYPES.includes(r.type)).length, 42);
  });
  assert.deepEqual([...legacy.report.problems, ...legacy.report.errors], []);
});

if (baselineDir) {
  test(`the copies equal the saved sheets in ${baselineDir}`, () => {
    sites.forEach((site) => {
      const saved = JSON.parse(readFileSync(join(baselineDir, `${site}.json`), 'utf8')).data;
      assert.deepEqual(clean(legacy.sheets.get(site)), clean(saved), site);
    });
  });
}

test(`pilot (${PILOT} as a region tree, ${OTHER} as copies) gives the same sheets`, () => {
  assert.deepEqual(pilot.report.errors, []);
  assert.deepEqual(pilot.report.problems, []);
  assert.deepEqual(pilot.report.tabbedRegions, [PILOT]);
  assert.deepEqual(pilot.report.copyRegions, [OTHER]);
  sites.forEach((site) => {
    assert.deepEqual(clean(pilot.sheets.get(site)), clean(legacy.sheets.get(site)), site);
  });
});

test('every region as a region tree gives the same sheets', () => {
  const all = build([...treeOf(PILOT), ...treeOf(OTHER)]);
  assert.deepEqual(all.report.errors, []);
  sites.forEach((site) => {
    assert.deepEqual(clean(all.sheets.get(site)), clean(legacy.sheets.get(site)), site);
  });
});

test(`the pilot region tree has 23 fragments, 12 folders; the copies ${23 * 5}`, () => {
  const tree = treeOf(PILOT);
  assert.equal(tree.length, 23);
  const folders = new Set(tree.map((f) => f.path.slice(0, f.path.lastIndexOf('/'))));
  assert.equal(folders.size, 12);
  assert.equal(copiesOf(PILOT).length, 115);
});

test('a region in both kinds is an error (the sync stops)', () => {
  const both = build([...treeOf(PILOT), ...copiesOf(PILOT), ...copiesOf(OTHER)]);
  assert.equal(both.report.errors.length, 1);
  assert.match(both.report.errors[0], new RegExp(`^${PILOT}: in both`));
});

test('a fragment of the wrong kind of model is an error', () => {
  const wrong = treeOf(PILOT).map((f, i) => (i === 3 ? { ...f, model: 'find-city' } : f));
  const result = build([...wrong, ...copiesOf(OTHER)]);
  assert.equal(result.report.errors.length, 1);
  assert.match(result.report.errors[0], /needs a location-\* model/);
});

// Beijing in the pilot: the city, its 2 airports and 4 lounges
const BEIJING = '/china-regions/mainland-china/beijing';
const under = (rows) => rows.filter((r) => r.path.includes('/beijing/') || r.path.endsWith('/beijing'));
test('Active off hides an item and everything under it in every language', () => {
  const off = build([...edit(treeOf(PILOT), '/beijing/beijing', (f) => ({ ...f, active: false })), ...copiesOf(OTHER)]);
  sites.forEach((site) => {
    assert.equal(under(off.sheets.get(site)).length, 0, site);
    assert.equal(off.sheets.get(site).length, 48 - 7, site);
  });
});

test('Show off on the English tab hides it in English only', () => {
  const off = build([...edit(treeOf(PILOT), '/beijing/beijing', (f) => ({ ...f, show: false })), ...copiesOf(OTHER)]);
  assert.equal(under(off.sheets.get('en-uk')).length, 0);
  assert.equal(off.sheets.get('en-uk').length, 41);
  sites.filter((s) => s !== 'en-uk').forEach((site) => {
    assert.deepEqual(clean(off.sheets.get(site)), clean(legacy.sheets.get(site)), site);
  });
});

test('Show off on one language tab hides it in that language only', () => {
  const off = build([...edit(treeOf(PILOT), '/beijing/beijing', (f) => ({ ...f, [fieldName('show', 'zh_cn')]: false })), ...copiesOf(OTHER)]);
  assert.equal(under(off.sheets.get('zh-cn')).length, 0);
  sites.filter((s) => s !== 'zh-cn').forEach((site) => {
    assert.deepEqual(clean(off.sheets.get(site)), clean(legacy.sheets.get(site)), site);
  });
});

test('Show off on a lounge hides only that lounge', () => {
  const off = build([...edit(treeOf(PILOT), '/v2-china-eastern', (f) => ({ ...f, [fieldName('show', 'ja_jp')]: false })), ...copiesOf(OTHER)]);
  assert.equal(off.sheets.get('ja-jp').length, 47);
  assert.ok(!paths(off.sheets.get('ja-jp')).some((p) => p.endsWith('/v2-china-eastern')));
  assert.equal(off.sheets.get('en-uk').length, 48);
});

const emptyJa = (f) => {
  const out = { ...f };
  ['displayName', 'seoTitle', 'seoDescription', 'seoKeywords'].forEach((n) => delete out[fieldName(n, 'ja_jp')]);
  return out;
};
test('an empty translation falls back to the English text', () => {
  const result = build([...edit(treeOf(PILOT), '/beijing/beijing', emptyJa), ...copiesOf(OTHER)]);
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
  const result = build([...edit(treeOf(PILOT), '/beijing/beijing', emptyJa), ...copiesOf(OTHER)], own);
  assert.equal(under(result.sheets.get('ja-jp')).length, 0);
  assert.equal(result.sheets.get('en-uk').length, 48);
});

test('an empty display name falls back per field (SEO title kept)', () => {
  const result = build([...edit(treeOf(PILOT), '/beijing/beijing', (f) => ({ ...f, [fieldName('displayName', 'pt_br')]: '' })), ...copiesOf(OTHER)]);
  const row = result.sheets.get('pt-br').find((r) => r.type === 'city' && r.path.endsWith('/beijing'));
  assert.equal(row.name, 'Beijing (PEK/PKX)');
  assert.equal(row.title, 'Pequim (PEK/PKX) (PKX) | Plaza Premium Lounge');
});

console.log(`\n${passed} passed`);

#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Local tests of the build (no network): the trial seed gives the expected sheets
 * (test/expected/<language>.json, the published sheets of the trial), the hide rules work, and a
 * locations CSV is read, checked and planned against the fragments.
 * Nothing is read from or written to AEM.
 *
 *   node tools/find-sync/test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSheets, COLUMNS, diffRows, PAGE_TYPES, schemaMembers, UNSHOWN_COLUMNS, webPath,
} from './lib/build.mjs';
import { seedFragments, seedRequests, titleOf } from './lib/seed.mjs';
import { fieldName } from './lib/models.mjs';
import {
  addressOf, csvColumns, csvToItems, fragmentsToItems, itemsToCsv, mergeItems, parseCsv, toCsv,
} from './lib/csv.mjs';
import { importPlan, unneededFolders } from './lib/import.mjs';
import {
  applyTags, currentTags, desiredTags, pickedFragments, picksToCheck, planTags, tagIds,
  tagTreeContent, TAG_ROOT,
} from './lib/tags.mjs';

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
// (the expected sheets are the trial's, before the `id` column)
const SHOWN = COLUMNS.filter((c) => !UNSHOWN_COLUMNS.includes(c));
const clean = (rows) => rows.map((r) => Object.fromEntries(SHOWN.map((c) => [c, String(r[c] ?? '')])));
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
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok   ${name}`);
}

await test('the trial gives the expected sheets: 48 rows, 42 pages per language', () => {
  const result = build();
  assert.deepEqual([...result.report.problems, ...result.report.errors], []);
  assert.deepEqual(result.report.regions, ['asia', 'china-regions']);
  sites.forEach((site) => {
    same(result, site);
    assert.equal(result.sheets.get(site).filter((r) => PAGE_TYPES.includes(r.type)).length, 42);
  });
});

await test('the seed creates 48 fragments in 25 folders, every value in a model field', () => {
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

await test('a fragment of another model (e.g. the older find-*) is an error', () => {
  const result = build(fragments.map((f, i) => (i === 3 ? { ...f, model: 'find-city' } : f)));
  assert.equal(result.report.errors.length, 1);
  assert.match(result.report.errors[0], /needs a location-\* model/);
});

await test('Active off hides an item and everything under it in every language', () => {
  const result = build(edit('/beijing/beijing', (f) => ({ ...f, active: false })));
  sites.forEach((site) => {
    assert.equal(beijing(result.sheets.get(site)).length, 0, site);
    assert.equal(result.sheets.get(site).length, 48 - 7, site);
  });
});

await test('Show off on the English tab hides it in English only', () => {
  const result = build(edit('/beijing/beijing', (f) => ({ ...f, show: false })));
  assert.equal(beijing(result.sheets.get('en-uk')).length, 0);
  assert.equal(result.sheets.get('en-uk').length, 41);
  sites.filter((s) => s !== 'en-uk').forEach((site) => same(result, site));
});

await test('Show off on one language tab hides it in that language only', () => {
  const result = build(edit('/beijing/beijing', (f) => ({ ...f, [fieldName('show', 'zh_cn')]: false })));
  assert.equal(beijing(result.sheets.get('zh-cn')).length, 0);
  sites.filter((s) => s !== 'zh-cn').forEach((site) => same(result, site));
});

await test('Show off on a lounge hides only that lounge', () => {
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
await test('an empty translation falls back to the English text', () => {
  const result = build(edit('/beijing/beijing', emptyJa));
  const row = result.sheets.get('ja-jp').find((r) => r.type === 'city' && r.path.endsWith('/beijing'));
  assert.equal(row.name, 'Beijing (PEK/PKX)');
  assert.equal(row.title, 'Beijing (PEK/PKX) (PKX) | Plaza Premium Lounge');
  assert.deepEqual(result.report.languages['ja-jp'].fallbacks, [`${BEIJING}/beijing`]);
  assert.equal(result.sheets.get('ja-jp').length, 48);
});

await test('an empty translation is hidden with the hide rule', () => {
  const own = {
    ...settings,
    languages: settings.languages.map((l) => (l.site === 'ja-jp' ? { ...l, missing: 'hide' } : l)),
  };
  const result = build(edit('/beijing/beijing', emptyJa), own);
  assert.equal(beijing(result.sheets.get('ja-jp')).length, 0);
  same(result, 'en-uk');
});

await test('an empty display name falls back per field (SEO title kept)', () => {
  const result = build(edit('/beijing/beijing', (f) => ({ ...f, [fieldName('displayName', 'pt_br')]: '' })));
  const row = result.sheets.get('pt-br').find((r) => r.type === 'city' && r.path.endsWith('/beijing'));
  assert.equal(row.name, 'Beijing (PEK/PKX)');
  assert.equal(row.title, 'Pequim (PEK/PKX) (PKX) | Plaza Premium Lounge');
});

await test('a region, country or city pageName is its part of the address (and its children\'s)', () => {
  const result = build(edit(`${BEIJING}/beijing`, (f) => ({ ...f, pageName: 'peking' })));
  const rows = result.sheets.get('en-uk');
  const city = rows.find((r) => r.type === 'city' && r.code === '' && r.cityCode === 'CNPEK');
  assert.equal(city.path, '/en-uk/find/china-regions/mainland-china/peking');
  assert.ok(rows.filter((r) => r.parent === city.path).length > 0);
  assert.equal(rows.filter((r) => /\/beijing(\/|$)/.test(r.path)).length, 0);
});

await test('the same pageName under one parent stops the sync; under different parents it is fine', () => {
  // two cities in Mainland China with the address of Beijing
  const twice = edit('/mainland-china/shanghai/shanghai', (f) => ({ ...f, pageName: 'beijing' }));
  const errors = build(twice).report.errors.join(' | ');
  assert.match(errors, /pageName "beijing" is used twice under \/china-regions\/mainland-china/);
  assert.match(errors, /beijing\/beijing and .*shanghai\/shanghai/);
  // one lounge pageName at two airports, one airport pageName in two cities
  const lounges = fragments.filter((f) => f.model.endsWith('lounge'));
  const airports = fragments.filter((f) => f.model.endsWith('airport'));
  const [a, b] = [lounges[0], lounges.find((f) => dirname(f.path) !== dirname(lounges[0].path))];
  const otherCity = airports.find((f) => !f.path.startsWith(dirname(dirname(airports[0].path))));
  const repeats = fragments.map((f) => {
    if (f === b) return { ...f, fields: { ...f.fields, pageName: a.fields.pageName } };
    if (f === otherCity) {
      return { ...f, fields: { ...f.fields, pageName: airports[0].fields.pageName } };
    }
    return f;
  });
  const result = build(repeats);
  assert.deepEqual(result.report.errors, []);
  const paths = result.sheets.get('en-uk').map((r) => r.path);
  assert.equal(paths.filter((p) => p.endsWith(`/${a.fields.pageName}`)).length, 2);
  assert.equal(paths.filter((p) => p.endsWith(`/${airports[0].fields.pageName}`)).length, 2);
});

// the CSV tests: the trial as a CSV (parsed back from its text, as a file would be)
const trialCsv = parseCsv(toCsv(itemsToCsv(seed.items, settings)));
const header = trialCsv[0];
const at = (name) => header.indexOf(name);
const withRows = (change) => {
  const rows = trialCsv.map((r) => [...r]);
  change(rows);
  return rows;
};
const problemsOf = (rows) => csvToItems(rows, settings).problems;
const cityRow = (rows, city) => rows.find((r) => r[at('city')] === city && !r[at('airport')]);
const models = {};
definitions.models.forEach((m) => {
  models[m.technicalName.split('-').pop()] = { id: m.technicalName, fields: m.fields };
});
// the trial's fragments as Author lists them (id, English title, draft)
const onAuthor = fragments.map((f, i) => ({
  ...f, id: `id-${i}`, title: titleOf(seed.items[i], settings), status: 'DRAFT',
}));

await test('the trial as a CSV: 36 columns, 48 rows, and it gives the expected sheets', () => {
  assert.equal(header.length, 36);
  assert.deepEqual(header, csvColumns(settings));
  const { items, problems } = csvToItems(trialCsv, settings);
  assert.deepEqual(problems, []);
  assert.equal(items.length, 48);
  const result = build(seedFragments({ items }, settings));
  sites.forEach((site) => same(result, site));
});

await test('fragments → CSV → fragments gives the same values', () => {
  const items = fragmentsToItems(onAuthor, settings);
  const back = csvToItems(parseCsv(toCsv(itemsToCsv(items, settings))), settings);
  assert.deepEqual(back.problems, []);
  // the values that are set, in name order
  const set = (fields) => Object.keys(fields).sort().filter((k) => fields[k] !== '')
    .map((k) => `${k}=${fields[k]}`)
    .join('|');
  const values = (list) => list.map((f) => `${f.path} ${set(f.fields)}`).sort();
  assert.deepEqual(values(seedFragments({ items: back.items }, settings)), values(fragments));
});

await test('the CSV reads quotes, commas, line breaks, CRLF and an Excel byte-order mark', () => {
  const text = '\uFEFFa,b\r\n"x, ""y""","line 1\nline 2"\r\n\r\n';
  assert.deepEqual(parseCsv(text), [['a', 'b'], ['x, "y"', 'line 1\nline 2']]);
});

await test('CSV checks: columns, places, codes, values and parents', () => {
  const cases = [
    [(r) => { r[0] = r[0].filter((c) => c !== 'ja-jp name'); }, /missing columns: ja-jp name/],
    [(r) => { r[0].push('extra'); r.slice(1).forEach((x) => x.push('')); }, /unknown columns: extra/],
    [(r) => { cityRow(r, 'bangkok')[at('country')] = ''; }, /country empty, but a later column/],
    [(r) => { cityRow(r, 'bangkok')[at('city')] = 'Bang Kok'; }, /lower-case letters/],
    [(r) => { r.push([...cityRow(r, 'bangkok')]); }, /also on row/],
    [(r) => { cityRow(r, 'bangkok')[at('code')] = ''; }, /code \(the city code\) is empty/],
    [(r) => { cityRow(r, 'bangkok')[at('page name')] = 'Bang Kok'; }, /page name "Bang Kok": use lower-case/],
    [(r) => { cityRow(r, 'bangkok')[at('page name')] = 'phuket'; }, /page name "phuket" is also on row \d+, under the same parent/],
    [(r) => { cityRow(r, 'bangkok')[at('icon')] = 'train'; }, /icon "train" must be one of/],
    [(r) => { r[1][at('icon')] = 'none'; }, /icon is only for city rows/],
    [(r) => { cityRow(r, 'bangkok')[at('order')] = 'first'; }, /order "first" is not a number/],
    [(r) => { cityRow(r, 'bangkok')[at('zh-cn show')] = 'maybe'; }, /must be yes, no or empty/],
    [(r) => { r[1][at('en-uk seo title')] = 'x'; }, /only for city, airport and lounge rows/],
    [(r) => { cityRow(r, 'bangkok')[at('en-uk seo keywords')] = 'x'; }, /only for lounge rows/],
    [(r) => { cityRow(r, 'bangkok')[at('en-uk name')] = ''; }, /"en-uk name" is empty/],
    [(r) => { r[1][at('seo image')] = '/content/dam/ppl-eds/metadata/asia.jpg'; }, /seo image is only for city, airport and lounge rows/],
    [(r) => { cityRow(r, 'bangkok')[at('seo image')] = 'https://example.com/a.jpg'; }, /must be an image path in AEM Assets/],
    [(r) => { cityRow(r, 'bangkok')[at('seo image')] = '/content/dam/ppl-eds/metadata/a.pdf'; }, /must be an image path in AEM Assets/],
    [(r) => { r.splice(r.indexOf(cityRow(r, 'bangkok')), 1); }, /no row for its city \(asia\/thailand\/bangkok\)/],
    [(r) => {
      const lounge = r.slice(1).find((x) => x[at('lounge')]);
      lounge[at('lounge')] = lounge[at('airport')];
    }, /has its airport's name/],
  ];
  cases.forEach(([change, expect]) => {
    const problems = problemsOf(withRows(change));
    assert.ok(problems.some((p) => expect.test(p)), `${expect}: ${problems.join(' | ') || 'no problem'}`);
  });
  // a page name of its own; an empty one (or no column, as in older files) is the place value
  const own = csvToItems(withRows((r) => { cityRow(r, 'bangkok')[at('page name')] = 'bangkok-city'; }), settings);
  assert.equal(own.items.find((i) => i.key === 'asia/thailand/bangkok/bangkok').shared.pageName, 'bangkok-city');
  const older = csvToItems(withRows((r) => {
    const col = at('page name');
    r.forEach((x) => x.splice(col, 1));
  }), settings);
  assert.deepEqual(older.problems, []);
  assert.equal(older.items.find((i) => i.key === 'asia/thailand/bangkok/bangkok').shared.pageName, 'bangkok');
  // one lounge page name at two airports is fine
  const pairs = withRows((r) => {
    const lounges = r.slice(1).filter((x) => x[at('lounge')]);
    const other = lounges.find((x) => x[at('airport')] !== lounges[0][at('airport')]);
    other[at('page name')] = lounges[0][at('page name')];
  });
  assert.deepEqual(problemsOf(pairs), []);
  // yes/no spellings, and an empty cell is yes
  const { items } = csvToItems(withRows((r) => {
    cityRow(r, 'bangkok')[at('active')] = 'N';
    cityRow(r, 'bangkok')[at('ja-jp show')] = 'false';
    cityRow(r, 'shanghai')[at('active')] = '';
  }), settings);
  const bangkok = items.find((i) => i.key === 'asia/thailand/bangkok/bangkok');
  assert.equal(bangkok.active, false);
  assert.deepEqual(bangkok.show, { 'ja-jp': false });
  assert.equal(items.find((i) => i.key.endsWith('/shanghai/shanghai')).active, undefined);
});

await test('import plan: the same CSV changes nothing', () => {
  const plan = importPlan(csvToItems(trialCsv, settings).items, onAuthor, settings, models);
  assert.deepEqual([plan.create.length, plan.update.length, plan.remove.length, plan.same,
    plan.errors.length], [0, 0, 0, 48, 0]);
});

await test('import plan: create, overwrite (empty cells clear fields) and delete', () => {
  const rows = withRows((r) => {
    cityRow(r, 'bangkok')[at('en-uk seo description')] = '';
    // the Don Mueang airport and its lounges go
    r.filter((x) => x[at('airport')] === 'don-mueang-international-airport')
      .forEach((x) => r.splice(r.indexOf(x), 1));
    const row = header.map(() => '');
    Object.entries({
      region: 'asia', country: 'thailand', city: 'chiang-mai', code: 'THCNX', 'en-uk name': 'Chiang Mai',
    }).forEach(([k, v]) => { row[at(k)] = v; });
    r.push(row);
  });
  const { items, problems } = csvToItems(rows, settings);
  assert.deepEqual(problems, []);
  const plan = importPlan(items, onAuthor, settings, models);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.create.map((b) => `${b.parentPath}/${b.name}`), ['/ppl-eds/find/asia/thailand/chiang-mai/chiang-mai']);
  assert.equal(plan.update.length, 1);
  assert.deepEqual(plan.update[0].emptied, ['seoDescription']);
  const field = plan.update[0].body.fields.find((f) => f.name === 'seoDescription');
  assert.deepEqual(field.values, []);
  assert.equal(plan.update[0].body.fields.length, models.city.fields.length);
  assert.ok(plan.remove.length >= 2 && plan.remove.every((f) => f.path.includes('/don-mueang-')));
  assert.deepEqual(
    unneededFolders(plan.remove, plan.folders, settings.root),
    [`${settings.root}/asia/thailand/bangkok/don-mueang-international-airport`],
  );
});

await test('import plan: a published fragment to delete, or two fragments at one place, stop it', () => {
  const rows = withRows((r) => {
    r.splice(r.indexOf(r.slice(1).find((x) => x[at('lounge')])), 1);
  });
  const { items } = csvToItems(rows, settings);
  const published = onAuthor.map((f) => ({ ...f, status: 'PUBLISHED' }));
  assert.ok(importPlan(items, published, settings, models).errors.some((e) => /unpublish it/.test(e)));
  const twice = [...onAuthor, { ...onAuthor[0], path: `${onAuthor[0].path}-copy`, id: 'x' }];
  assert.ok(importPlan(csvToItems(trialCsv, settings).items, twice, settings, models)
    .errors.some((e) => /Two fragments/.test(e)));
});

await test('update only: a CSV of some lounges changes them, adds new ones and deletes nothing', () => {
  const lounges = trialCsv.slice(1).filter((x) => x[at('lounge')]);
  const changed = [...lounges[0]];
  changed[at('en-uk name')] = 'Renamed Lounge';
  const added = [...lounges[0]];
  added[at('lounge')] = 'new-lounge';
  added[at('page name')] = 'new-lounge';
  added[at('code')] = 'PRNEW1';
  // only lounges: their airports, cities, … have no row, they are on Author
  const rows = [header, changed, added];
  assert.ok(problemsOf(rows).some((p) => /no row for its airport/.test(p)));
  const current = fragmentsToItems(onAuthor, settings);
  const known = new Set(current.map(addressOf));
  const { items, problems } = csvToItems(rows, settings, { known });
  assert.deepEqual(problems, []);
  const merged = mergeItems(current, items);
  assert.equal(merged.length, 49);
  assert.ok(merged.every((i) => !i.fragment));
  const plan = importPlan(merged, onAuthor, settings, models);
  assert.deepEqual(plan.errors, []);
  const counts = [plan.create.length, plan.update.length, plan.remove.length, plan.same];
  assert.deepEqual(counts, [1, 1, 0, 47]);
  assert.ok(plan.update[0].changes.length > 0);
  assert.equal(plan.create[0].name, 'new-lounge');
  // the merged list builds; a page name used twice under one parent doesn't
  assert.deepEqual(build(seedFragments({ items: merged }, settings)).report.errors, []);
  const twice = [...added];
  twice[at('lounge')] = 'other-lounge';
  twice[at('page name')] = lounges[0][at('page name')];
  const clash = csvToItems([header, twice], settings, { known });
  assert.deepEqual(clash.problems, []);
  const { report } = build(seedFragments({ items: mergeItems(current, clash.items) }, settings));
  assert.ok(report.errors.length > 0, 'a page name used twice is an error');
});

await test('seo image: set, cleared, or left as it is by a CSV without the column', async () => {
  const image = '/content/dam/ppl-eds/metadata/bangkok.jpg';
  const bangkokKey = 'asia/thailand/bangkok/bangkok';
  // a CSV with an image: the city's fragment gets it
  const rows = withRows((r) => { cityRow(r, 'bangkok')[at('seo image')] = image; });
  const { items, problems } = csvToItems(rows, settings);
  assert.deepEqual(problems, []);
  const plan = importPlan(items, onAuthor, settings, models);
  assert.deepEqual([plan.update.length, plan.update[0].changes], [1, ['seoImage']]);
  const sent = plan.update[0].body.fields.find((f) => f.name === 'seoImage');
  assert.deepEqual(sent, { name: 'seoImage', type: 'content-reference', values: [image] });
  // on Author now: the same CSV changes nothing, the CSV export has it
  const withImage = onAuthor.map((f) => (f.path.endsWith('/bangkok/bangkok') ? { ...f, fields: { ...f.fields, seoImage: image } } : f));
  assert.equal(importPlan(items, withImage, settings, models).update.length, 0);
  const exported = itemsToCsv(fragmentsToItems(withImage, settings), settings);
  assert.equal(exported.find((r) => r[at('city')] === 'bangkok' && !r[at('airport')])[at('seo image')], image);
  // an empty cell clears it; an older CSV without the column leaves it (both import modes)
  const cleared = importPlan(csvToItems(trialCsv, settings).items, withImage, settings, models);
  assert.deepEqual(cleared.update.map((u) => u.changes), [['seoImage']]);
  const col = at('seo image');
  const older = trialCsv.map((r) => r.filter((c, i) => i !== col));
  const old = csvToItems(older, settings);
  assert.deepEqual(old.problems, []);
  assert.equal(importPlan(old.items, withImage, settings, models).update.length, 0);
  const current = fragmentsToItems(withImage, settings);
  const merged = mergeItems(current, old.items.filter((i) => i.key === bangkokKey));
  assert.equal(merged.find((i) => i.key === bangkokKey).shared.seoImage, image);
  assert.equal(importPlan(merged, withImage, settings, models).update.length, 0);
  // a model on Author without the field yet: left out of the writes, and an image is an error
  const { checkImport, locationModels } = await import('./lib/import-run.mjs');
  const author = {
    call: async () => ({
      items: definitions.models.map((m) => ({
        id: m.technicalName,
        path: `${settings.modelsFolder}/settings/dam/cfm/models/${m.technicalName}`,
        fields: m.fields.filter((f) => f.name !== 'seoImage'),
      })),
    }),
  };
  const { models: authorModels } = await locationModels(settings, definitions, author);
  assert.ok(!authorModels.city.fields.some((f) => f.name === 'seoImage'));
  const check = await checkImport({
    csv: toCsv(rows), settings, definitions, author, fragments: onAuthor,
  });
  assert.ok(check.plan.errors.some((e) => /no SEO image field yet/.test(e)), check.plan.errors.join(' | '));
  const none = await checkImport({
    csv: toCsv(trialCsv), settings, definitions, author, fragments: onAuthor,
  });
  assert.deepEqual(none.plan.errors, []);
});

await test('sheets: the SEO image path (empty when none is picked), headings and lounge titles', () => {
  const image = '/content/dam/ppl-eds/metadata/beijing.jpg';
  const lounges = fragments.filter((f) => f.path.includes(`${BEIJING}/`) && f.model.endsWith('-lounge'));
  const lounge = lounges[0].path.slice(lounges[0].path.indexOf(BEIJING));
  let list = edit(`${BEIJING}/beijing`, (f) => ({ ...f, seoImage: image }));
  // a lounge without an SEO title in English, and without any text in Japanese
  list = list.map((f) => (f.path.endsWith(lounge) ? {
    ...f,
    fields: {
      ...f.fields, seoTitle: '', [fieldName('seoTitle', 'ja_jp')]: '', [fieldName('displayName', 'ja_jp')]: '',
    },
  } : f));
  const result = build(list);
  const en = result.sheets.get('en-uk');
  const ja = result.sheets.get('ja-jp');
  const city = (rows) => rows.find((r) => r.path.endsWith(BEIJING));
  assert.equal(city(en).image, image);
  assert.equal(city(ja).image, image, 'one image for every language');
  assert.ok(en.filter((r) => r !== city(en)).every((r) => r.image === ''), 'no image: empty (the template has the default)');
  // headings: a city's is the language's "Lounges in {name}" wording, the others their name
  assert.equal(city(en).heading, `Lounges in ${city(en).name}`);
  assert.equal(city(ja).heading, `${city(ja).name}のラウンジ`);
  en.filter((r) => r.type === 'airport').forEach((r) => assert.equal(r.heading, r.name));
  en.filter((r) => r.type === 'region' || r.type === 'country').forEach((r) => assert.equal(r.heading, ''));
  // a lounge without an SEO title: its name and the brand
  const enLounge = en.find((r) => r.path.endsWith(lounge));
  assert.equal(enLounge.title, `${enLounge.name} | Plaza Premium Lounge`);
  assert.equal(ja.find((r) => r.path.endsWith(lounge)).title, `${enLounge.name} | Plaza Premium Lounge`);
  // a picked image is a page change: that page is published again
  const changed = diffRows(build().sheets.get('en-uk'), build(edit(`${BEIJING}/beijing`, (f) => ({ ...f, seoImage: image }))).sheets.get('en-uk'));
  assert.deepEqual(changed.publish, [city(en).path]);
});

await test('sheets: an SEO image as its Edge Delivery address (the DAM path kept to publish it)', () => {
  assert.equal(webPath('/content/dam/ppl-eds/metadata/meta_image_default.jpg'), '/content/dam/ppl-eds/metadata/meta-image-default.jpg');
  assert.equal(webPath('/content/dam/ppl-eds/My_Folder/Beijing Café__2.JPG'), '/content/dam/ppl-eds/My_Folder/beijing-cafe-2.JPG');
  assert.equal(webPath('/content/dam/ppl-eds/metadata/beijing.jpg'), '/content/dam/ppl-eds/metadata/beijing.jpg');
  const dam = '/content/dam/ppl-eds/metadata/Beijing_City.jpg';
  const web = '/content/dam/ppl-eds/metadata/beijing-city.jpg';
  const result = build(edit(`${BEIJING}/beijing`, (f) => ({ ...f, seoImage: dam })));
  sites.forEach((site) => assert.equal(result.sheets.get(site).find((r) => r.type === 'city' && r.image).image, web));
  assert.deepEqual([...result.images], [[web, dam]]);
  assert.deepEqual(result.report.problems, build().report.problems);
});

await test('sheets: the JSON-LD text (schema), escaped for JSON, and unsafe SEO image paths', () => {
  // quotes, backslash, a script end, Chinese; an empty description is left out
  const members = schemaMembers({
    title: 'Beijing (PEK/PKX) "Best" | A & B </script>', description: '', heading: 'Lounges in 北京 \\ x',
  });
  assert.ok(!members.includes('<'), 'no < in the JSON text');
  assert.ok(members.endsWith(','));
  const parsed = JSON.parse(`{${members}"url":"u"}`);
  assert.deepEqual(parsed, {
    name: 'Beijing (PEK/PKX) "Best" | A & B </script>', headline: 'Lounges in 北京 \\ x', url: 'u',
  });
  // every page row has it and it parses; regions and countries have none
  const result = build();
  sites.forEach((site) => result.sheets.get(site).forEach((r) => {
    if (!PAGE_TYPES.includes(r.type)) {
      assert.equal(r.schema, '', r.path);
      return;
    }
    const json = JSON.parse(`{${r.schema}"url":"u"}`);
    assert.equal(json.name, r.title, r.path);
    assert.equal(json.headline, r.heading, r.path);
  }));
  // an SEO image with a space: reported once (not per language), and the page uses the default
  const bad = '/content/dam/ppl-eds/metadata/beijing city.jpg';
  const withBad = build(edit(`${BEIJING}/beijing`, (f) => ({ ...f, seoImage: bad })));
  assert.equal(withBad.report.problems.filter((p) => p.includes(bad)).length, 1);
  assert.ok(sites.every((site) => withBad.sheets.get(site).every((r) => r.image === '')));
  const good = build(edit(`${BEIJING}/beijing`, (f) => ({ ...f, seoImage: '/content/dam/ppl-eds/metadata/beijing_city-1.jpg' })));
  assert.deepEqual(good.report.problems, []);
});

await test('sheets: pages without a description are reported, per language', () => {
  const lounges = fragments.filter((f) => f.path.includes(`${BEIJING}/`) && f.model.endsWith('-lounge'));
  const end = lounges[0].path.slice(lounges[0].path.indexOf(BEIJING));
  const before = build().report.languages;
  // no SEO description in any language: listed in every language
  const none = build(edit(end, (f) => {
    const out = { ...f };
    Object.keys(out).filter((k) => k.startsWith('seoDescription')).forEach((k) => { out[k] = ''; });
    return out;
  })).report.languages;
  sites.forEach((site) => {
    const added = none[site].noDescription.filter((p) => !before[site].noDescription.includes(p));
    assert.equal(added.length, 1, site);
    assert.ok(added[0].endsWith(end.split('/').pop()), site);
  });
  // English only: every language falls back to it, so none is listed
  const english = build(edit(end, (f) => {
    const out = { ...f };
    Object.keys(out).filter((k) => k.startsWith('seoDescription_')).forEach((k) => { out[k] = ''; });
    return out;
  })).report.languages;
  sites.forEach((site) => {
    assert.deepEqual(english[site].noDescription, before[site].noDescription, site);
  });
  // regions and countries have no page: never listed
  const rows = build().sheets.get('en-uk');
  const noPage = new Set(rows.filter((r) => !PAGE_TYPES.includes(r.type)).map((r) => r.path));
  assert.ok(before['en-uk'].noDescription.every((p) => !noPage.has(p)));
});

await test('import read-back: fragment ids (which a CSV has none of) are not a difference', async () => {
  const { readBack } = await import('./lib/import-run.mjs');
  const after = buildSheets(seedFragments({ items: seed.items }, settings), settings).sheets;
  const author = { listFragments: async () => onAuthor };
  const back = await readBack(author, settings, after, seed.items.length);
  assert.deepEqual(back, { ok: true, fragments: 48, differ: [] });
  const renamed = onAuthor.map((f, i) => (i ? f : { ...f, fields: { ...f.fields, displayName: 'Other' } }));
  const other = { listFragments: async () => renamed };
  const differs = await readBack(other, settings, Object.fromEntries(after), 48);
  assert.equal(differs.ok, false);
  assert.ok(differs.differ.includes('en-uk'));
});

/* ---------- the location tags ---------- */

// the trial's fragments with IDs (as the Sites API gives them): id-<n>
const withIds = (list) => list.map((f, i) => ({ ...f, id: f.id || `ID-${String(i).padStart(4, '0')}` }));
const idFragments = withIds(fragments);
const tagsOf = (list) => desiredTags(buildSheets(list, settings).roots, settings);
// the tags as AEM would list them after writing `wanted` (QueryBuilder hits)
const hitsOf = (wanted) => wanted.map((t) => ({ 'jcr:path': `${TAG_ROOT}/${t.path}`, ...t.props }));
const idOf = (end) => idFragments.find((f) => f.path.endsWith(end)).id.toLowerCase();

await test('tags: one per location, named by its ID, in the fragments\' tree, with titles per language', () => {
  const { tags, problems } = tagsOf(idFragments);
  assert.deepEqual(problems, []);
  assert.equal(tags.length, 48);
  const city = tags.find((t) => t.id === idOf('/beijing/beijing'));
  assert.equal(city.level, 'city');
  assert.equal(city.path.split('/').length, 3);
  assert.equal(city.props['jcr:title'], 'Beijing (PEK/PKX)');
  assert.match(city.props['jcr:description'], /^City · .+ · /);
  assert.ok(city.props['jcr:title.zh_cn']);
  assert.ok(!('jcr:title.en' in city.props));
  // the tree: a lounge below its airport, below its city
  const lounge = tags.find((t) => t.level === 'lounge' && t.path.startsWith(`${city.path}/`));
  assert.equal(lounge.path.split('/').length, 5);
  // the import body nests them all under the namespace
  const tree = tagTreeContent(tags);
  const [r, c, ci] = city.path.split('/');
  assert.equal(tree[r][c][ci]['jcr:title'], 'Beijing (PEK/PKX)');
  assert.equal(tree.retired['jcr:primaryType'], 'cq:Tag');
});

await test('tags: a fragment without an ID has no tag; two with one ID are a problem', () => {
  const noId = idFragments.map((f) => (f.path.endsWith('/beijing/beijing') ? { ...f, id: '' } : f));
  const one = tagsOf(noId);
  assert.equal(one.tags.length, 48 - 7);
  assert.match(one.problems[0], /no ID/);
  const twice = idFragments.map((f, i) => (i === 1 ? { ...f, id: idFragments[0].id } : f));
  assert.ok(tagsOf(twice).problems.some((p) => /two locations with the fragment ID/.test(p)));
});

await test('tags: the same fragments change nothing; a rename only retitles; inactive is marked', () => {
  const { tags } = tagsOf(idFragments);
  const current = currentTags(hitsOf(tags));
  const none = planTags(tags, current);
  assert.equal(none.same, 48);
  assert.equal(none.create.length + none.move.length + none.update.length + none.retire.length, 0);
  const renamed = tagsOf(idFragments.map((f) => (f.path.endsWith('/beijing/beijing')
    ? { ...f, fields: { ...f.fields, displayName: 'Peking' } } : f))).tags;
  const plan = planTags(renamed, current);
  assert.equal(plan.update.length, 1);
  assert.equal(plan.update[0].props['jcr:title'], 'Peking');
  assert.equal(plan.move.length, 0);
  const off = tagsOf(idFragments.map((f) => (f.path.endsWith('/beijing/beijing')
    ? { ...f, fields: { ...f.fields, active: false } } : f))).tags;
  const offPlan = planTags(off, current);
  // the city and the 6 below it
  assert.equal(offPlan.update.length, 7);
  assert.ok(offPlan.update.every((u) => u.props['jcr:title'].endsWith(' (inactive)')));
});

await test('tags: a location under another parent moves once (its children go with it)', () => {
  const { tags } = tagsOf(idFragments);
  const current = currentTags(hitsOf(tags));
  const city = tags.find((t) => t.id === idOf('/beijing/beijing'));
  const other = tags.find((t) => t.level === 'country' && !city.path.startsWith(`${t.path}/`));
  const moved = tags.map((t) => (t.path === city.path || t.path.startsWith(`${city.path}/`)
    ? { ...t, path: `${other.path}/${t.path.slice(city.path.split('/').slice(0, -1).join('/').length + 1)}` } : t));
  const plan = planTags(moved, current);
  assert.deepEqual(plan.move.map((m) => m.id), [city.id]);
  assert.equal(plan.move[0].to, `${other.path}/${city.id}`);
});

await test('tags: a removed location is retired (once, with what is under it); back again, it returns', async () => {
  const { tags } = tagsOf(idFragments);
  const current = currentTags(hitsOf(tags));
  const city = tags.find((t) => t.id === idOf('/beijing/beijing'));
  const gone = tags.filter((t) => t.path !== city.path && !t.path.startsWith(`${city.path}/`));
  const plan = planTags(gone, current);
  assert.equal(plan.retire.length, 7);
  assert.deepEqual(plan.retire.filter((r) => r.to).map((r) => r.id), [city.id]);
  assert.equal(plan.retire.find((r) => r.id === city.id).props['jcr:title'], 'Beijing (PEK/PKX) (removed)');
  // applied with a fake Author: titles first, then the move; paths followed
  const calls = [];
  const author = {
    saveTag: async (path, props) => calls.push(['save', path, props['jcr:title']]),
    moveTag: async (from, to) => calls.push(['move', from, to]),
    hasTags: async () => false,
  };
  assert.equal(await applyTags(author, plan), 7 + 1 + 1);
  assert.deepEqual(calls.at(-1), ['move', `${TAG_ROOT}/${city.path}`, `${TAG_ROOT}/retired/${city.id}`]);
  assert.deepEqual(calls.at(-2), ['save', `${TAG_ROOT}/retired`, 'Retired locations']);
  // after: retired; a second run changes nothing
  const retiredHits = [...gone, ...tags.filter((t) => !gone.includes(t)).map((t) => {
    const r = plan.retire.find((x) => x.id === t.id);
    return { ...t, path: `retired/${t.path.slice(city.path.length - city.id.length)}`, props: { ...t.props, ...r.props } };
  })];
  const after = currentTags([{ 'jcr:path': `${TAG_ROOT}/retired`, 'jcr:title': 'Retired locations' }, ...hitsOf(retiredHits)]);
  const again = planTags(gone, after);
  assert.equal(again.retire.length, 0);
  // back: the city moves out of retired (its children with it) and is retitled
  const back = planTags(tags, after);
  assert.deepEqual(back.move.map((m) => m.id), [city.id]);
  assert.equal(back.update.length, 7);
});

await test('tags: stored values give IDs; the picks of inactive or removed locations are reported', () => {
  assert.deepEqual(tagIds('find-locations:aa/BB/cc, find-locations:dd\nfind-locations:cc'), ['cc', 'dd']);
  assert.deepEqual(tagIds(['/content/cq:tags/find-locations/aa/bb']), ['bb']);
  const { tags } = tagsOf(idFragments.map((f) => (f.path.endsWith('/beijing/beijing')
    ? { ...f, fields: { ...f.fields, active: false } } : f)));
  const city = tags.find((t) => t.id === idOf('/beijing/beijing'));
  const picks = [{ path: '/content/ppl-eds-git/en-uk/x', tags: [`find-locations:${city.path}`, 'find-locations:gone'] }];
  const check = picksToCheck(picks, tags);
  assert.deepEqual(check.map((c) => c.why), ['inactive', 'not in the fragments (removed)']);
  const beijingFragment = idFragments.find((f) => f.path.endsWith('/beijing/beijing'));
  assert.deepEqual(pickedFragments([beijingFragment, idFragments[0]], picks)
    .map((f) => f.pages), [['/content/ppl-eds-git/en-uk/x']]);
});

await test('sheets: the id column is filled, and alone it publishes no page', () => {
  const rows = buildSheets(idFragments, settings).sheets.get('en-uk');
  assert.ok(rows.every((r) => /^id-\d{4}$/.test(r.id)));
  const before = rows.map((r) => ({ ...r, id: '' }));
  const diff = diffRows(before, rows);
  assert.equal(diff.changed.length, 0);
  assert.equal(diff.publish.length, 0);
});

console.log(`\n${passed} passed`);

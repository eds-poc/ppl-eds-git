#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Imports a locations CSV (one row per location, see README.md "Locations from a CSV") into the
 * location fragments on AEM Author. The CSV is the full list: a fragment at a row's place is
 * overwritten (empty cells clear fields), a missing one is created, and fragments with no row
 * are deleted, then the folders they leave empty. With --update-only the CSV may hold only some
 * locations: its rows are overwritten or created, and nothing is deleted. A backup of the
 * fragments is saved first. Without --dry-run it writes to AEM Author: run it only when asked.
 * It publishes nothing: the find pages show the changes once the fragments are published (the
 * sync then runs on its own), so it lists the fragments to publish.
 *
 *   node tools/find-sync/import.mjs --csv locations.csv --dry-run   checks and what would change
 *   node tools/find-sync/import.mjs --csv locations.csv             import
 *   node tools/find-sync/import.mjs --csv some.csv --update-only    only the CSV's rows
 *   node tools/find-sync/import.mjs --csv l.csv --fragments f.json  check against an export
 *                                                                   (no Author, nothing written)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorClient } from './lib/aem.mjs';
import { edgeClient } from './lib/edge.mjs';
import { buildSheets, diffRows, LEVELS } from './lib/build.mjs';
import {
  addressOf, csvToItems, decodeCsv, fragmentsToItems, mergeItems, parseCsv,
} from './lib/csv.mjs';
import { importPlan, placeLabel, unneededFolders } from './lib/import.mjs';
import { seedFragments } from './lib/seed.mjs';
import { pickedFragments } from './lib/tags.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function args(argv) {
  const out = {
    csv: '', dryRun: false, updateOnly: false, fragments: '', site: 'ppl-eds-git', out: resolve(here, '../../migration-work/find-sync/export'),
  };
  // anything unknown (e.g. --help) stops here, before any call to Author
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--update-only') out.updateOnly = true;
    else if (a === '--csv' && argv[i + 1]) { out.csv = resolve(argv[i + 1]); i += 1; } else if (a === '--fragments' && argv[i + 1]) { out.fragments = resolve(argv[i + 1]); i += 1; } else if (a === '--site' && argv[i + 1]) { out.site = argv[i + 1]; i += 1; } else throw new Error(`Unknown option ${a}. Options: --csv <file>, --dry-run, --update-only, --fragments <file>, --site <site>`);
  }
  if (!out.csv) throw new Error('Give the CSV: --csv <file>');
  return out;
}

// the sheets the fragments give, by language
const sheetsOf = (fragments, settings) => buildSheets(fragments, settings).sheets;

async function main() {
  const opts = args(process.argv.slice(2));
  const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
  const definitions = JSON.parse(readFileSync(join(here, 'models.json'), 'utf8'));
  const site = settings.sites[opts.site];
  if (!site) throw new Error(`Unknown site ${opts.site}`);
  const local = Boolean(opts.fragments);
  const writes = !opts.dryRun && !local;

  // 1. the CSV (read first: a broken file stops before any call to Author)
  const rows = parseCsv(decodeCsv(readFileSync(opts.csv)));

  // 2. the fragments now, and the models' ids
  const author = authorClient(settings.author, { log: (m) => console.log(`  ${m}`) });
  const fragments = local
    ? [].concat(JSON.parse(readFileSync(opts.fragments, 'utf8')).fragments || JSON.parse(readFileSync(opts.fragments, 'utf8')))
    : await author.listFragments(settings.root);
  console.log(`Fragments on Author: ${fragments.length}`);

  // the CSV, checked; with --update-only a row's parent may be a location already on Author,
  // and the locations with no row stay as they are
  const current = opts.updateOnly ? fragmentsToItems(fragments, settings) : [];
  const known = new Set(current.map(addressOf));
  const { items: csvItems, problems } = csvToItems(rows, settings, { known });
  if (problems.length) {
    problems.forEach((p) => console.log(`  ${p}`));
    throw new Error(`Stopped: ${problems.length} problem(s) in the CSV; nothing was written`);
  }
  const count = (list) => LEVELS.map((l) => `${list.filter((i) => i.level === l).length} ${l}`).join(', ');
  const items = opts.updateOnly ? mergeItems(current, csvItems) : csvItems;
  console.log(`CSV: ${csvItems.length} locations (${count(csvItems)})${opts.updateOnly ? `; update only: ${items.length - csvItems.length} other locations kept as they are` : ''}`);
  // the whole list must still build: e.g. a page name used twice under one parent
  const built = buildSheets(seedFragments({ items }, settings), settings);
  if (built.report.errors.length) {
    built.report.errors.forEach((e) => console.log(`  ERROR: ${e}`));
    throw new Error(`Stopped: ${built.report.errors.length} error(s) in the locations the CSV gives; nothing was written`);
  }
  const models = {};
  const ids = {};
  if (!local) {
    const list = await author.call('/adobe/sites/cf/models?limit=50', { headers: { Accept: 'application/json' } });
    (list.items || []).filter((m) => (m.path || '').startsWith(settings.modelsFolder))
      .forEach((m) => { ids[(m.path || '').split('/').pop()] = m.id; });
  }
  LEVELS.forEach((level) => {
    const name = `${settings.modelPrefix}${level}`;
    const def = definitions.models.find((m) => m.technicalName === name);
    models[level] = { id: ids[name] || `(${name})`, fields: def.fields };
  });
  const noModel = LEVELS.filter((l) => !ids[`${settings.modelPrefix}${l}`]);
  if (writes && noModel.length) {
    throw new Error(`Models missing on Author: ${noModel.map((l) => settings.modelPrefix + l).join(', ')}. Run seed.mjs first.`);
  }

  // 3. the plan
  const plan = importPlan(items, fragments, settings, models);
  if (opts.updateOnly && plan.remove.length) {
    // can't happen (every fragment is in the merged list): never delete in this mode
    throw new Error(`Stopped: update only, but ${plan.remove.length} fragment(s) would be deleted; nothing was written`);
  }
  if (opts.updateOnly) {
    // only the folders of the CSV's own rows are created or retitled (a lounge has none): the
    // others are on Author, and a lounge row doesn't rename its airport's folder
    const own = new Set(csvItems.filter((i) => i.level !== 'lounge').map((i) => `${settings.root}/${addressOf(i)}`));
    plan.folders = plan.folders.filter((f) => own.has(f.path));
  }
  const titles = [];
  if (!local) {
    // folder titles (English) that change
    // eslint-disable-next-line no-restricted-syntax
    for (const folder of plan.folders) {
      // eslint-disable-next-line no-await-in-loop
      const node = await author.call(`${folder.path}/jcr:content.json`).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (node && node['jcr:title'] !== folder.title) titles.push({ ...folder, before: node['jcr:title'] || '' });
    }
  }
  const folders = unneededFolders(plan.remove, plan.folders, settings.root);
  console.log(`\nCreate: ${plan.create.length}`);
  plan.create.forEach((b) => console.log(`  + /content/dam${b.parentPath}/${b.name} (${b.title})`));
  console.log(`Overwrite: ${plan.update.length} (${plan.same} already the same)`);
  plan.update.forEach((u) => {
    console.log(`  ~ ${placeLabel(u.item)}: ${u.changes.join(', ')}`);
    if (u.emptied.length) console.log(`      emptied: ${u.emptied.join(', ')}`);
  });
  console.log(`Delete: ${plan.remove.length} fragments, ${folders.length} folders when empty`);
  plan.remove.forEach((f) => console.log(`  - ${f.path} (${f.title || ''})`));
  folders.forEach((f) => console.log(`  - folder ${f}`));
  if (titles.length) console.log(`Folder titles: ${titles.length}`);
  titles.forEach((t) => console.log(`  ~ ${t.path}: "${t.before}" → "${t.title}"`));
  if (!local && plan.remove.length) {
    // a fragment a Property Filter block picked (its location tag) isn't deleted: the block
    // would lose those lounges without a word. Untick it on those pages first, or keep its row.
    const picks = await author.findPicks(Object.values(settings.sites).map((s) => s.authorFolder), {
      model: settings.tagModel, field: settings.tagField,
    });
    pickedFragments(plan.remove, picks).forEach((f) => plan.errors.push(`${f.fragment} is picked in Select Location on ${f.pages.join(', ')}: untick it there first, or keep its row`));
  }
  plan.errors.forEach((e) => console.log(`  ERROR: ${e}`));
  if (plan.errors.length) throw new Error(`Stopped: ${plan.errors.length} error(s); nothing was written`);

  // 4. what a sync would then change on the find pages, per language
  const after = built.sheets;
  const edge = edgeClient(site, {});
  console.log('\nFind pages once these fragments are published (against the live sheets):');
  // eslint-disable-next-line no-restricted-syntax
  for (const language of settings.languages) {
    // eslint-disable-next-line no-await-in-loop
    const before = await edge.publishedRows(`${settings.sheetPrefix}${language.site}`);
    const diff = diffRows(before, after.get(language.site));
    console.log(`  ${language.site}: ${diff.added.length} new, ${diff.changed.length} changed, ${diff.removed.length} removed (${diff.publish.length} to publish, ${diff.unpublish.length} to unpublish)`);
  }
  if (!writes) {
    console.log(`\n${local ? 'Checked against the file' : 'Dry run'}, nothing written`);
    return;
  }
  if (!plan.create.length && !plan.update.length && !plan.remove.length && !titles.length) {
    console.log('\nNothing to change');
    return;
  }

  // 5. the backup, then the changes
  mkdirSync(opts.out, { recursive: true });
  const backup = join(opts.out, `before-import-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(backup, `${JSON.stringify({
    author: settings.author,
    root: settings.root,
    exported: new Date().toISOString(),
    csv: opts.csv,
    fragments,
  }, null, 1)}\n`);
  console.log(`\nBackup: ${backup}`);
  // eslint-disable-next-line no-restricted-syntax
  for (const folder of plan.folders) {
    // eslint-disable-next-line no-await-in-loop
    await author.ensureFolder(folder.path, folder.title);
  }
  // eslint-disable-next-line no-restricted-syntax
  for (const t of titles) {
    // eslint-disable-next-line no-await-in-loop
    await author.setFolderTitle(t.path, t.title);
  }
  // eslint-disable-next-line no-restricted-syntax
  for (const body of plan.create) {
    // eslint-disable-next-line no-await-in-loop
    await author.createFragment(body);
  }
  // eslint-disable-next-line no-restricted-syntax
  for (const u of plan.update) {
    // eslint-disable-next-line no-await-in-loop
    await author.updateFragment(u.fragment.id, u.body);
  }
  // eslint-disable-next-line no-restricted-syntax
  for (const f of plan.remove) {
    // eslint-disable-next-line no-await-in-loop
    await author.deleteFragment(f.id, f.path);
  }
  let removedFolders = 0;
  // eslint-disable-next-line no-restricted-syntax
  for (const folder of folders) {
    // eslint-disable-next-line no-await-in-loop
    const children = await author.folderChildren(folder);
    if (children && !Object.keys(children).length) {
      // eslint-disable-next-line no-await-in-loop
      await author.deletePath(folder);
      removedFolders += 1;
    } else if (children) console.log(`  kept ${folder} (not empty: ${Object.keys(children).join(', ')})`);
  }

  // 6. read back: the fragments on Author must give the sheets the CSV gives
  const now = await author.listFragments(settings.root);
  const got = sheetsOf(now, settings);
  const differ = settings.languages
    .filter((l) => JSON.stringify(got.get(l.site)) !== JSON.stringify(after.get(l.site)));
  console.log(`\nDone: ${plan.create.length} created, ${plan.update.length} overwritten, ${plan.remove.length} deleted, ${removedFolders} folders deleted; ${now.length} fragments on Author`);
  if (differ.length || now.length !== items.length) {
    throw new Error(`Read-back differs from the CSV (${differ.map((l) => l.site).join(', ') || `${now.length} fragments for ${items.length} rows`}). The backup is ${backup}`);
  }
  console.log('Read-back matches the CSV in every language.');
  // 7. nothing is published: the fragments to publish (Manage Publication), for the find pages
  const toPublish = [
    ...plan.create.map((b) => `/content/dam${b.parentPath}/${b.name}`),
    ...plan.update.map((u) => u.fragment.path),
  ];
  console.log(`\nTo publish (${toPublish.length}), then the find pages update on their own:`);
  toPublish.forEach((p) => console.log(`  ${p}`));
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Saves the find fragments as they are on AEM Author to a local file: read only, nothing on
 * Author changes. Run it before deleting or replacing fragments (see README.md).
 *
 *   node tools/find-sync/export.mjs                          every find fragment
 *   node tools/find-sync/export.mjs --region china-regions   one region
 *   node tools/find-sync/export.mjs --csv        as a locations CSV (the import's format), to
 *                                                edit and import back
 *   node tools/find-sync/export.mjs --out dir    (default: migration-work/find-sync/export)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorClient } from './lib/aem.mjs';
import { fragmentsToItems, itemsToCsv, toCsv } from './lib/csv.mjs';

const here = dirname(fileURLToPath(import.meta.url));

async function main() {
  const argv = process.argv.slice(2);
  const opts = { region: '', csv: false, out: resolve(here, '../../migration-work/find-sync/export') };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--csv') opts.csv = true;
    else if (argv[i] === '--region' && argv[i + 1]) { opts.region = argv[i + 1]; i += 1; } else if (argv[i] === '--out' && argv[i + 1]) { opts.out = resolve(argv[i + 1]); i += 1; } else throw new Error(`Unknown option ${argv[i]}. Options: --region <folder>, --csv, --out <dir>`);
  }
  const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
  const author = authorClient(settings.author, { log: (m) => console.log(`  ${m}`) });
  const all = await author.listFragments(settings.root);
  // a fragment's region: the folder below the find folder
  const regionOf = (path) => path.slice(settings.root.length + 1).split('/')[0];
  const fragments = all.filter((f) => !opts.region || regionOf(f.path) === opts.region);
  if (!fragments.length) throw new Error(`No fragments${opts.region ? ` in ${opts.region}` : ''}`);
  const byRegion = {};
  fragments.forEach((f) => { byRegion[regionOf(f.path)] = (byRegion[regionOf(f.path)] || 0) + 1; });
  mkdirSync(opts.out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  if (opts.csv) {
    const file = join(opts.out, `locations-${opts.region || 'all'}-${stamp}.csv`);
    writeFileSync(file, toCsv(itemsToCsv(fragmentsToItems(fragments, settings), settings)));
    console.log(`Exported ${fragments.length} locations as CSV\n  ${file}`);
    return;
  }
  const file = join(opts.out, `${opts.region || 'all'}-${stamp}.json`);
  writeFileSync(file, `${JSON.stringify({
    author: settings.author,
    root: settings.root,
    region: opts.region,
    exported: new Date().toISOString(),
    fragments,
  }, null, 1)}\n`);
  console.log(`Exported ${fragments.length} fragments (${Object.entries(byRegion).map(([k, v]) => `${k}: ${v}`).join(', ')})\n  ${file}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

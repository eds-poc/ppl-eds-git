#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * While a region is in both kinds (its new region tree is made, its old copies not yet deleted):
 * builds the region's rows from the tree alone and from the copies alone, and compares them in
 * every language. Read only: nothing on Author or the site changes. See README.md.
 *
 *   node tools/find-sync/check-tree.mjs --region china-regions
 *   node tools/find-sync/check-tree.mjs --region china-regions --fragments export.json
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorClient } from './lib/aem.mjs';
import { buildSheets, COLUMNS } from './lib/build.mjs';

const here = dirname(fileURLToPath(import.meta.url));

async function main() {
  const argv = process.argv.slice(2);
  const opts = { region: '', fragments: '' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--region' && argv[i + 1]) { opts.region = argv[i + 1]; i += 1; } else if (argv[i] === '--fragments' && argv[i + 1]) { opts.fragments = argv[i + 1]; i += 1; } else throw new Error(`Unknown option ${argv[i]}. Options: --region <folder>, --fragments <file>`);
  }
  if (!opts.region) throw new Error('--region <folder> is needed, e.g. --region china-regions');
  const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
  const roots = new Set(settings.languages.map((l) => l.dam));
  let all;
  if (opts.fragments) {
    const file = JSON.parse(readFileSync(opts.fragments, 'utf8'));
    all = Array.isArray(file) ? file : file.fragments;
  } else {
    all = await authorClient(settings.author).listFragments(settings.root);
  }
  const prefix = `${settings.root}/`;
  const parts = (f) => f.path.slice(prefix.length).split('/');
  const isTree = (f) => parts(f)[0] === opts.region;
  const isCopy = (f) => roots.has(parts(f)[0]) && parts(f)[1] === opts.region;
  const tree = all.filter(isTree);
  const copies = all.filter(isCopy);
  console.log(`${opts.region}: region tree ${tree.length} fragments, old copies ${copies.length}`);
  if (!tree.length || !copies.length) throw new Error('Both kinds are needed for the comparison');
  const fromTree = buildSheets(tree, settings);
  const fromCopies = buildSheets(copies, settings);
  const errors = [...fromTree.report.errors, ...fromTree.report.problems];
  errors.forEach((e) => console.log(`  tree: ${e}`));
  let differences = errors.length;
  settings.languages.forEach(({ site }) => {
    const a = fromCopies.sheets.get(site);
    const b = fromTree.sheets.get(site);
    const byPath = new Map(a.map((r) => [r.path, r]));
    const diffs = [];
    b.forEach((row) => {
      const old = byPath.get(row.path);
      if (!old) diffs.push(`only in the tree: ${row.path}`);
      else {
        COLUMNS.filter((c) => String(old[c] ?? '') !== String(row[c] ?? ''))
          .forEach((c) => diffs.push(`${row.path} ${c}: "${old[c]}" → "${row[c]}"`));
        byPath.delete(row.path);
      }
    });
    byPath.forEach((row) => diffs.push(`only in the copies: ${row.path}`));
    if (a.map((r) => r.path).join() !== b.map((r) => r.path).join() && !diffs.length) diffs.push('same rows, different order');
    console.log(`${site}: ${b.length} rows from the tree, ${a.length} from the copies; ${diffs.length ? `${diffs.length} differences` : 'identical'}`);
    diffs.forEach((d) => console.log(`  ${d}`));
    differences += diffs.length;
  });
  if (differences) throw new Error(`${differences} differences: fix the tree before deleting the copies`);
  console.log('Identical in every language: the old copies can be deleted (remove-copies.mjs)');
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

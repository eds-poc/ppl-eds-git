#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Saves the find fragments as they are on AEM Author to a local file: read only, nothing on
 * Author changes. Run it before deleting or replacing fragments (see README.md).
 *
 *   node tools/find-sync/export.mjs                          every find fragment
 *   node tools/find-sync/export.mjs --region china-regions   one region (both kinds)
 *   node tools/find-sync/export.mjs --out dir    (default: migration-work/find-sync/export)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorClient } from './lib/aem.mjs';

const here = dirname(fileURLToPath(import.meta.url));

async function main() {
  const argv = process.argv.slice(2);
  const opts = { region: '', out: resolve(here, '../../migration-work/find-sync/export') };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--region' && argv[i + 1]) { opts.region = argv[i + 1]; i += 1; } else if (argv[i] === '--out' && argv[i + 1]) { opts.out = resolve(argv[i + 1]); i += 1; } else throw new Error(`Unknown option ${argv[i]}. Options: --region <folder>, --out <dir>`);
  }
  const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
  const author = authorClient(settings.author, { log: (m) => console.log(`  ${m}`) });
  const roots = new Set(settings.languages.map((l) => l.dam));
  const all = await author.listFragments(settings.root);
  // a fragment's region: the folder below the find folder, or below its language folder
  const regionOf = (path) => {
    const parts = path.slice(settings.root.length + 1).split('/');
    return roots.has(parts[0]) ? parts[1] : parts[0];
  };
  const fragments = all.filter((f) => !opts.region || regionOf(f.path) === opts.region);
  if (!fragments.length) throw new Error(`No fragments${opts.region ? ` in ${opts.region}` : ''}`);
  const byRoot = {};
  fragments.forEach((f) => {
    const top = f.path.slice(settings.root.length + 1).split('/')[0];
    const where = roots.has(top) ? top : 'region tree';
    byRoot[where] = (byRoot[where] || 0) + 1;
  });
  mkdirSync(opts.out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = join(opts.out, `${opts.region || 'all'}-${stamp}.json`);
  writeFileSync(file, `${JSON.stringify({
    author: settings.author,
    root: settings.root,
    region: opts.region,
    exported: new Date().toISOString(),
    fragments,
  }, null, 1)}\n`);
  console.log(`Exported ${fragments.length} fragments (${Object.entries(byRoot).map(([k, v]) => `${k}: ${v}`).join(', ')})\n  ${file}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

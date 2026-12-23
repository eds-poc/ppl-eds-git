#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * After a region has moved to a region tree: lists, and with --confirm deletes, that region's
 * old master + language copies (the folder <find>/<language>/<region> in each language, with
 * everything in it). It refuses unless the region tree has a fragment for every item of the
 * master. Deleting writes to AEM Author: run it only when asked, after export.mjs. See README.md.
 *
 *   node tools/find-sync/remove-copies.mjs --region china-regions             list only
 *   node tools/find-sync/remove-copies.mjs --region china-regions --confirm   delete
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorClient } from './lib/aem.mjs';
import { byKind } from './lib/build.mjs';

const here = dirname(fileURLToPath(import.meta.url));

async function main() {
  const argv = process.argv.slice(2);
  const opts = { region: '', confirm: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--region' && argv[i + 1]) { opts.region = argv[i + 1]; i += 1; } else if (argv[i] === '--confirm') opts.confirm = true;
    else throw new Error(`Unknown option ${argv[i]}. Options: --region <folder>, --confirm`);
  }
  if (!opts.region) throw new Error('--region <folder> is needed, e.g. --region china-regions');
  const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
  const author = authorClient(settings.author, { log: (m) => console.log(`  ${m}`) });
  const all = await author.listFragments(settings.root);
  const { master, tree, copies } = byKind(all, settings);
  const inRegion = (key) => key.startsWith(`/${opts.region}/`);
  // the master's items of the region, and whether the region tree has each of them
  const masterKeys = [...master.keys()].filter(inRegion);
  const treeKeys = new Set([...tree.keys()].filter(inRegion));
  const notInTree = masterKeys.filter((k) => !treeKeys.has(k));
  const copyCount = [...copies.values()]
    .reduce((n, m) => n + [...m.keys()].filter(inRegion).length, 0);
  const prefix = `${settings.root}/`;
  const old = all.filter((f) => {
    const parts = f.path.slice(prefix.length).split('/');
    return settings.languages.some((l) => l.dam === parts[0]) && parts[1] === opts.region;
  });
  const folders = new Set();
  old.forEach((f) => {
    const parts = f.path.slice(prefix.length).split('/');
    for (let i = 2; i < parts.length; i += 1) folders.add(`${prefix}${parts.slice(0, i).join('/')}`);
  });
  const targets = settings.languages.map((l) => `${prefix}${l.dam}/${opts.region}`);
  console.log(`${opts.region}: region tree ${treeKeys.size} fragments; old copies ${old.length} fragments (master ${masterKeys.length}, language copies ${copyCount}) in ${folders.size} folders`);
  old.map((f) => f.path).sort().forEach((p) => console.log(`  fragment ${p}`));
  [...folders].sort().forEach((p) => console.log(`  folder   ${p}`));
  if (!old.length) {
    console.log('Nothing to delete');
    return;
  }
  if (!treeKeys.size || notInTree.length) {
    notInTree.forEach((k) => console.log(`  not in the region tree: ${k}`));
    throw new Error(`Refused: the region tree ${prefix}${opts.region} doesn't have every item of the master yet`);
  }
  if (!opts.confirm) {
    console.log(`List only. To delete: --confirm (deletes ${targets.join(', ')} with everything in them)`);
    return;
  }
  // eslint-disable-next-line no-restricted-syntax
  for (const target of targets) {
    // eslint-disable-next-line no-await-in-loop
    const there = await author.call(`${target}.json`).then(() => true, (e) => (e.status === 404 ? false : Promise.reject(e)));
    // eslint-disable-next-line no-await-in-loop
    if (there) await author.deletePath(target);
  }
  const after = await author.listFragments(settings.root);
  const left = after.filter((f) => old.some((o) => o.path === f.path));
  console.log(`Done: ${old.length - left.length} of ${old.length} fragments deleted${left.length ? `; still there: ${left.map((f) => f.path).join(', ')}` : ''}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

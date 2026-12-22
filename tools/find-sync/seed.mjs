#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Creates the location fragments on AEM Author from a seed file (POC): the five models (if
 * missing), the find folder's link to them (cq:conf), the language root folders and their
 * folders, and every master fragment and language copy. Fragments already there are left alone.
 * Writes to AEM Author: run it only when asked. See README.md.
 *
 *   node tools/find-sync/seed.mjs --dry-run                 what it would create
 *   node tools/find-sync/seed.mjs                           create (seed/trial.json)
 *   node tools/find-sync/seed.mjs --seed seed/other.json
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorClient } from './lib/aem.mjs';
import { seedRequests } from './lib/seed.mjs';
import { LEVELS } from './lib/build.mjs';

const here = dirname(fileURLToPath(import.meta.url));

async function main() {
  const argv = process.argv.slice(2);
  // anything unknown (e.g. --help) stops here, before any call to Author
  argv.forEach((a, i) => {
    if (a !== '--dry-run' && a !== '--seed' && argv[i - 1] !== '--seed') {
      throw new Error(`Unknown option ${a}. Options: --dry-run, --seed <file>`);
    }
  });
  const dryRun = argv.includes('--dry-run');
  const seedFile = argv.includes('--seed') ? resolve(argv[argv.indexOf('--seed') + 1]) : join(here, 'seed/trial.json');
  const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
  const definitions = JSON.parse(readFileSync(join(here, 'models.json'), 'utf8'));
  const seed = JSON.parse(readFileSync(seedFile, 'utf8'));
  const author = authorClient(settings.author, { log: (m) => console.log(`  ${m}`) });

  // 1. the models: found by technical name in the configuration folder, else created
  const wanted = definitions.models.map((m) => m.technicalName);
  const found = {};
  const list = await author.call('/adobe/sites/cf/models?limit=50', { headers: { Accept: 'application/json' } });
  (list.items || []).forEach((m) => {
    const name = (m.path || '').split('/').pop();
    if (wanted.includes(name) && (m.path || '').startsWith(settings.modelsFolder)) found[name] = m;
  });
  const missing = definitions.models.filter((m) => !found[m.technicalName]);
  console.log(`Models: ${Object.keys(found).length} found, ${missing.length} to create`);
  if (missing.length && !dryRun) {
    const created = await author.call('/adobe/sites/cf/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...definitions, models: missing }),
    });
    (created.items || []).forEach((m) => { found[(m.path || '').split('/').pop()] = m; });
  }
  const models = {};
  LEVELS.forEach((level) => {
    const def = definitions.models.find((m) => m.technicalName === `find-${level}`);
    models[level] = { id: found[`find-${level}`]?.id || `(new find-${level})`, fields: def.fields };
  });

  // 2. the folders (the find folder linked to the models' configuration) and the fragments
  const { folders, fragments } = seedRequests(seed, settings, models);
  console.log(`Folders: ${folders.length}; fragments: ${fragments.length} (${seed.items.length} items, ${settings.languages.length} languages)`);
  if (dryRun) {
    folders.slice(0, 8).forEach((f) => console.log(`  folder ${f.path} (${f.title})`));
    fragments.slice(0, 5).forEach((f) => console.log(`  fragment /content/dam${f.parentPath}/${f.name}: ${f.fields.map((x) => `${x.name}=${x.values[0]}`).join(', ')}`));
    console.log('Dry run, nothing written');
    return;
  }
  await author.ensureFolder(settings.root, 'Find locations');
  const form = new FormData();
  form.set('jcr:content/cq:conf', settings.modelsFolder);
  form.set('jcr:content/jcr:primaryType', 'nt:unstructured');
  await author.call(settings.root, { method: 'POST', body: form, headers: { 'CSRF-Token': (await author.call('/libs/granite/csrf/token.json')).token } });
  // eslint-disable-next-line no-restricted-syntax
  for (const folder of folders) {
    // eslint-disable-next-line no-await-in-loop
    await author.ensureFolder(folder.path, folder.title);
  }
  let created = 0;
  // eslint-disable-next-line no-restricted-syntax
  for (const fragment of fragments) {
    // eslint-disable-next-line no-await-in-loop
    if (await author.createFragment(fragment)) created += 1;
  }
  console.log(`Done: ${created} fragments created, ${fragments.length - created} already there`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Creates the location fragments on AEM Author from a seed file (POC): the models (if missing),
 * the find folder's link to them (cq:conf), the folders and the fragments. Fragments already there
 * are left alone. Writes to AEM Author: run it only when asked. See README.md.
 *
 *   node tools/find-sync/seed.mjs --dry-run                       what it would create
 *   node tools/find-sync/seed.mjs --tabs --region china-regions   one region as a region tree:
 *                                                                 location-* models (with their
 *                                                                 tabs), one fragment per item
 *   node tools/find-sync/seed.mjs --region china-regions          one region as master + language
 *                                                                 copies (find-* models; rollback)
 *   node tools/find-sync/seed.mjs                                 every region, master + copies
 *   node tools/find-sync/seed.mjs --seed seed/other.json
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorClient } from './lib/aem.mjs';
import { seedItems, seedRequests } from './lib/seed.mjs';
import { LEVELS } from './lib/build.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function args(argv) {
  const out = {
    dryRun: false, tabs: false, region: '', seed: join(here, 'seed/trial.json'),
  };
  // anything unknown (e.g. --help) stops here, before any call to Author
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--tabs') out.tabs = true;
    else if (a === '--region' && argv[i + 1]) { out.region = argv[i + 1]; i += 1; } else if (a === '--seed' && argv[i + 1]) { out.seed = resolve(argv[i + 1]); i += 1; } else throw new Error(`Unknown option ${a}. Options: --dry-run, --tabs, --region <folder>, --seed <file>`);
  }
  return out;
}

async function main() {
  const opts = args(process.argv.slice(2));
  const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
  const definitions = JSON.parse(readFileSync(join(here, 'models.json'), 'utf8'));
  const seed = JSON.parse(readFileSync(opts.seed, 'utf8'));
  if (opts.region && !seedItems(seed, opts.region).length) throw new Error(`No region ${opts.region} in the seed`);
  const author = authorClient(settings.author, { log: (m) => console.log(`  ${m}`) });

  // 1. the models of this kind: found by technical name in the configuration folder, else created
  const prefix = opts.tabs ? settings.modelPrefix : settings.legacyModelPrefix;
  const kind = definitions.models.filter((m) => m.technicalName.startsWith(prefix));
  const wanted = kind.map((m) => m.technicalName);
  const found = {};
  const listModels = async () => {
    const list = await author.call('/adobe/sites/cf/models?limit=50', { headers: { Accept: 'application/json' } });
    (list.items || []).forEach((m) => {
      const name = (m.path || '').split('/').pop();
      if (wanted.includes(name) && (m.path || '').startsWith(settings.modelsFolder)) found[name] = m;
    });
  };
  await listModels();
  const missing = kind.filter((m) => !found[m.technicalName]);
  console.log(`Models (${prefix}*): ${Object.keys(found).length} found, ${missing.length} to create`);
  if (missing.length && !opts.dryRun) {
    // the tabs aren't part of the Sites API request; they're added below
    const request = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...definitions, models: missing.map(({ tabs, ...m }) => m) }),
    };
    // validate first: nothing is created if the models are refused
    await author.call('/adobe/sites/cf/models?dryRun=true', request);
    await author.call('/adobe/sites/cf/models', request);
    // read them back, so every model has its id before any folder or fragment is made
    await listModels();
    const lost = wanted.filter((n) => !found[n]?.id);
    if (lost.length) throw new Error(`Models not found after creating them: ${lost.join(', ')}`);
    console.log(`Models created: ${missing.map((m) => m.technicalName).join(', ')}`);
  }
  if (opts.tabs) {
    // the tabs (Details, then one per language), on every location model; updated if there
    const tabs = kind.reduce((n, m) => n + m.tabs.length, 0);
    console.log(`Tabs: ${tabs} in ${kind.length} models (${kind[0].tabs.map((t) => t.label).join(', ')})`);
    if (!opts.dryRun) {
      // eslint-disable-next-line no-restricted-syntax
      for (const model of kind) {
        // eslint-disable-next-line no-await-in-loop
        await author.addTabs(found[model.technicalName].path, model.tabs);
      }
    }
  }
  const models = {};
  LEVELS.forEach((level) => {
    const def = kind.find((m) => m.technicalName === `${prefix}${level}`);
    models[level] = { id: found[`${prefix}${level}`]?.id || `(new ${prefix}${level})`, fields: def.fields };
  });

  // 2. the folders (the find folder linked to the models' configuration) and the fragments
  const { folders, fragments } = seedRequests(seed, settings, models, opts);
  const items = seedItems(seed, opts.region).length;
  console.log(`Folders: ${folders.length}; fragments: ${fragments.length} (${items} items${opts.tabs ? ', one fragment each' : `, ${settings.languages.length} languages`})`);
  if (opts.dryRun) {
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

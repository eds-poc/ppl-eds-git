#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Creates the location fragments on AEM Author from a seed file (POC): the five location-* models
 * if missing, or the fields they lack (e.g. after adding a language), then their tabs (Details
 * and one per language), the find folder's link to them
 * (cq:conf), the folders (English titles) and one fragment per item. Fragments already there are
 * left alone. Writes to AEM Author: run it only when asked. See README.md.
 *
 *   node tools/find-sync/seed.mjs --dry-run                  what it would create
 *   node tools/find-sync/seed.mjs --region china-regions     one region
 *   node tools/find-sync/seed.mjs                            every region (seed/trial.json)
 *   node tools/find-sync/seed.mjs --seed seed/other.json
 *   node tools/find-sync/seed.mjs --models-only [--dry-run]  the models only (new fields, tabs):
 *                                                            no folder or fragment is made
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
    dryRun: false, modelsOnly: false, region: '', seed: join(here, 'seed/trial.json'),
  };
  // anything unknown (e.g. --help) stops here, before any call to Author
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--models-only') out.modelsOnly = true;
    else if (a === '--region' && argv[i + 1]) { out.region = argv[i + 1]; i += 1; } else if (a === '--seed' && argv[i + 1]) { out.seed = resolve(argv[i + 1]); i += 1; } else throw new Error(`Unknown option ${a}. Options: --dry-run, --models-only, --region <folder>, --seed <file>`);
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

  // 1. the location models: found by technical name in the configuration folder, else created
  const prefix = settings.modelPrefix;
  const kind = definitions.models;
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
  // fields added to a model since it was created (e.g. pageName, a new language): added in
  // their place (JSON Patch), so the fragments and their values stay
  const additions = kind.filter((m) => found[m.technicalName]?.fields).map((m) => {
    const names = found[m.technicalName].fields.map((f) => f.name);
    const ops = [];
    m.fields.forEach((field, i) => {
      if (names.includes(field.name)) return;
      // right after the field before it in the definition
      const at = i ? names.indexOf(m.fields[i - 1].name) + 1 : 0;
      names.splice(at, 0, field.name);
      ops.push({ op: 'add', path: `/fields/${at}`, value: field });
    });
    return { model: m, ops };
  }).filter((a) => a.ops.length);
  console.log(`Model fields to add: ${additions.map((a) => `${a.model.technicalName} (${a.ops.map((o) => o.value.name).join(', ')})`).join('; ') || 'none'}`);
  if (additions.length && !opts.dryRun) {
    // eslint-disable-next-line no-restricted-syntax
    for (const { model, ops } of additions) {
      const { id, etag } = found[model.technicalName];
      // eslint-disable-next-line no-await-in-loop
      await author.call(`/adobe/sites/cf/models/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json-patch+json', Accept: 'application/json', 'If-Match': etag },
        body: JSON.stringify(ops),
      });
      console.log(`  ${model.technicalName}: added ${ops.map((o) => o.value.name).join(', ')}`);
    }
  }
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
  // the models only (e.g. a new field on models already in use): no folders, no fragments
  if (opts.modelsOnly) {
    console.log(opts.dryRun ? 'Dry run, nothing written (models only)' : 'Done (models only): no folder or fragment made');
    return;
  }
  const models = {};
  LEVELS.forEach((level) => {
    const def = kind.find((m) => m.technicalName === `${prefix}${level}`);
    models[level] = { id: found[`${prefix}${level}`]?.id || `(new ${prefix}${level})`, fields: def.fields };
  });

  // 2. the folders (the find folder linked to the models' configuration) and the fragments
  const { folders, fragments } = seedRequests(seed, settings, models, opts);
  const items = seedItems(seed, opts.region).length;
  console.log(`Folders: ${folders.length}; fragments: ${fragments.length} (${items} items, one fragment each)`);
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

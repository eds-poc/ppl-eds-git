#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Regenerates the location-* models in models.json from languages.json (after adding a
 * language, for example). Local only: it writes models.json, nothing on AEM. To update the
 * models on AEM Author afterwards, see README.md.
 *
 *   node tools/find-sync/models.mjs           write models.json
 *   node tools/find-sync/models.mjs --check   fail if models.json isn't up to date
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { locationModels } from './lib/models.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
argv.forEach((a) => {
  if (a !== '--check') throw new Error(`Unknown option ${a}. Options: --check`);
});
const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
const file = join(here, 'models.json');
const before = readFileSync(file, 'utf8');
const definitions = JSON.parse(before);
const prefix = settings.modelPrefix;
const legacy = definitions.models.filter((m) => !m.technicalName.startsWith(prefix));
definitions.models = [...legacy, ...locationModels(legacy, settings)];
const after = `${JSON.stringify(definitions, null, 2)}\n`;
if (argv.includes('--check')) {
  if (after !== before) {
    console.error('models.json is out of date: run node tools/find-sync/models.mjs');
    process.exit(1);
  }
  console.log('models.json is up to date');
} else {
  writeFileSync(file, after);
  console.log(`models.json: ${legacy.length} find models, ${definitions.models.length - legacy.length} location models`);
}

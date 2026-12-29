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
import {
  applySteps, checkImport, importSteps, readBack, toPublish,
} from './lib/import-run.mjs';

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

async function main() {
  const opts = args(process.argv.slice(2));
  const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
  const definitions = JSON.parse(readFileSync(join(here, 'models.json'), 'utf8'));
  const site = settings.sites[opts.site];
  if (!site) throw new Error(`Unknown site ${opts.site}`);
  const local = Boolean(opts.fragments);
  const writes = !opts.dryRun && !local;
  // the CSV is read first: a missing file stops before any call to Author
  const csv = readFileSync(opts.csv);
  const author = local ? null : authorClient(settings.author, { log: (m) => console.log(`  ${m}`) });
  const given = local
    ? [].concat(JSON.parse(readFileSync(opts.fragments, 'utf8')).fragments || JSON.parse(readFileSync(opts.fragments, 'utf8')))
    : undefined;

  // 1. the check (reads only)
  const check = await checkImport({
    csv,
    updateOnly: opts.updateOnly,
    settings,
    definitions,
    author,
    fragments: given,
    edge: edgeClient(site, {}),
    out: (line) => console.log(line),
  });
  if (check.problems.length) throw new Error(`Stopped: ${check.problems.length} problem(s) in the CSV; nothing was written`);
  if (!check.ok) throw new Error(`Stopped: ${check.errors.length} error(s); nothing was written`);
  if (writes && check.missingModels.length) {
    throw new Error(`Models missing on Author: ${check.missingModels.join(', ')}. Run seed.mjs first.`);
  }
  if (!writes) {
    console.log(`\n${local ? 'Checked against the file' : 'Dry run'}, nothing written`);
    return;
  }
  const steps = importSteps(check);
  if (!steps.length) {
    console.log('\nNothing to change');
    return;
  }

  // 2. the backup, then the changes
  mkdirSync(opts.out, { recursive: true });
  const backup = join(opts.out, `before-import-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(backup, `${JSON.stringify({
    author: settings.author,
    root: settings.root,
    exported: new Date().toISOString(),
    csv: opts.csv,
    fragments: check.fragments,
  }, null, 1)}\n`);
  console.log(`\nBackup: ${backup}`);
  const { removedFolders } = await applySteps(steps, author, { out: (line) => console.log(line) });
  const { plan } = check;

  // 3. read back: the fragments on Author must give the sheets the CSV gives
  const back = await readBack(author, settings, check.after, check.items.length);
  console.log(`\nDone: ${plan.create.length} created, ${plan.update.length} overwritten, ${plan.remove.length} deleted, ${removedFolders} folders deleted; ${back.fragments} fragments on Author`);
  if (!back.ok) {
    throw new Error(`Read-back differs from the CSV (${back.differ.join(', ') || `${back.fragments} fragments for ${check.items.length} locations`}). The backup is ${backup}`);
  }
  console.log('Read-back matches the CSV in every language.');
  // 4. nothing is published: the fragments to publish (Manage Publication), for the find pages
  const publish = toPublish(steps);
  console.log(`\nTo publish (${publish.length}), then the find pages update on their own:`);
  publish.forEach((p) => console.log(`  ${p}`));
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

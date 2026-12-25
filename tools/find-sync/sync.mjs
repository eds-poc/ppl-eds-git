#!/usr/bin/env node
/* eslint-disable no-console */
/*
 * Find sync (POC): Content Fragments → one sheet per language → find pages and the Locations menu.
 * See README.md. Every run without --dry-run writes to AEM Author and publishes on Edge Delivery:
 * run it only when asked.
 *
 *   node tools/find-sync/sync.mjs --dry-run            what would change, nothing written
 *   node tools/find-sync/sync.mjs                      write the sheets, publish the changes
 *   node tools/find-sync/sync.mjs --all                also re-publish every page (template change)
 *   node tools/find-sync/sync.mjs --preview-only       test: sheets published (JSON2HTML reads
 *                                                      them live), pages previewed, not live;
 *                                                      to take them live later, sync with --all
 *   node tools/find-sync/sync.mjs --lang zh-cn         one language only
 *   node tools/find-sync/sync.mjs --site ppl-eds       the other site (the final step)
 *   node tools/find-sync/sync.mjs --fragments f.json   read fragments from a file (local test)
 *   node tools/find-sync/sync.mjs --out dir            also write each sheet as <dir>/<lang>.json
 *   node tools/find-sync/sync.mjs --no-tags            leave the location tags as they are
 *   node tools/find-sync/sync.mjs --saved              the sheets from the SAVED fragments
 *                                                      (drafts too), not the published ones
 *   node tools/find-sync/sync.mjs --allow-removals     no stop when more than 20% of a
 *                                                      language's locations would go
 *
 * The sheets come from the PUBLISHED fragments (as the App Builder app does): a fragment edited
 * since its publish counts as published, unpublished ones are left out. Use --dry-run first.
 * The location tags (lib/tags.mjs, the Property Filter block's Select Location) are made first,
 * once for both sites (tags are Author-wide), with a backup of the old ones.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorClient } from './lib/aem.mjs';
import { edgeClient } from './lib/edge.mjs';
import { runSync } from './lib/run.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function args(argv) {
  const out = {
    dryRun: false,
    all: false,
    previewOnly: false,
    tags: true,
    published: true,
    allowRemovals: false,
    lang: '',
    site: 'ppl-eds-git',
    fragments: '',
    out: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--all') out.all = true;
    else if (a === '--preview-only') out.previewOnly = true;
    else if (a === '--no-tags') out.tags = false;
    else if (a === '--saved') out.published = false;
    else if (a === '--allow-removals') out.allowRemovals = true;
    else if (a === '--lang') { out.lang = argv[i + 1]; i += 1; } else if (a === '--site') { out.site = argv[i + 1]; i += 1; } else if (a === '--fragments') { out.fragments = argv[i + 1]; i += 1; } else if (a === '--out') { out.out = argv[i + 1]; i += 1; } else throw new Error(`Unknown option ${a}`);
  }
  return out;
}

async function main() {
  const opts = args(process.argv.slice(2));
  const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
  const log = (m) => console.log(`  ${m}`);
  const author = authorClient(settings.author, { log });
  const site = settings.sites[opts.site];
  if (!site) throw new Error(`Unknown site ${opts.site}`);
  await runSync({
    settings,
    siteKey: opts.site,
    author,
    edge: edgeClient(site, { log }),
    fragments: opts.fragments ? JSON.parse(readFileSync(opts.fragments, 'utf8')) : undefined,
    opts: { ...opts, local: Boolean(opts.fragments) },
    out: (line) => console.log(line),
    saveBackup: async (name, data) => {
      const file = join(here, '../../migration-work/find-sync', name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
      return file;
    },
    onSheet: (lang, rows) => {
      if (!opts.out) return;
      mkdirSync(opts.out, { recursive: true });
      writeFileSync(join(opts.out, `${lang}.json`), `${JSON.stringify({ total: rows.length, data: rows }, null, 1)}\n`);
    },
  });
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

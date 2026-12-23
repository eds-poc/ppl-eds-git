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
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSheets, diffRows } from './lib/build.mjs';
import { authorClient } from './lib/aem.mjs';
import { edgeClient } from './lib/edge.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function args(argv) {
  const out = {
    dryRun: false, all: false, previewOnly: false, lang: '', site: 'ppl-eds-git', fragments: '', out: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--all') out.all = true;
    else if (a === '--preview-only') out.previewOnly = true;
    else if (a === '--lang') { out.lang = argv[i + 1]; i += 1; } else if (a === '--site') { out.site = argv[i + 1]; i += 1; } else if (a === '--fragments') { out.fragments = argv[i + 1]; i += 1; } else if (a === '--out') { out.out = argv[i + 1]; i += 1; } else throw new Error(`Unknown option ${a}`);
  }
  return out;
}

async function main() {
  const opts = args(process.argv.slice(2));
  const settings = JSON.parse(readFileSync(join(here, 'languages.json'), 'utf8'));
  const site = settings.sites[opts.site];
  if (!site) throw new Error(`Unknown site ${opts.site}`);
  const languages = settings.languages.filter((l) => !opts.lang || l.site === opts.lang);
  if (!languages.length) throw new Error(`Unknown language ${opts.lang}`);
  const log = (m) => console.log(`  ${m}`);

  // 1. the fragments
  const author = authorClient(settings.author, { log });
  const fragments = opts.fragments
    ? JSON.parse(readFileSync(opts.fragments, 'utf8'))
    : await author.listFragments(settings.root);
  console.log(`Fragments: ${fragments.length}`);

  // 2. the rows per language (the master is needed even for one language)
  const { sheets, report } = buildSheets(fragments, { ...settings, languages });
  report.skipped.forEach((p) => console.log(`  skipped (not a location or find fragment under the find folder): ${p}`));
  report.problems.forEach((p) => console.log(`  problem: ${p}`));
  console.log(`Region trees: ${report.tabbedRegions.join(', ') || 'none'}; language copies: ${report.copyRegions.join(', ') || 'none'}`);
  // a region in both kinds, or a fragment of the wrong kind of model: stop before any write
  report.errors.forEach((e) => console.log(`  ERROR: ${e}`));
  if (report.errors.length) {
    throw new Error(`Stopped: ${report.errors.length} error(s) in the fragments; nothing was written or published`);
  }

  const edge = edgeClient(site, { log });
  const summary = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const language of languages) {
    const rows = sheets.get(language.site);
    const sheet = `${settings.sheetPrefix}${language.site}`;
    const info = report.languages[language.site];
    // eslint-disable-next-line no-await-in-loop
    const before = opts.fragments ? [] : await edge.publishedRows(sheet);
    const diff = diffRows(before, rows, opts.all);
    console.log(`\n${language.site}: ${rows.length} rows, ${info.pages} pages; ${diff.added.length} new, ${diff.changed.length} changed, ${diff.removed.length} removed`);
    if (info.hidden.length) console.log(`  hidden here: ${info.hidden.join(', ')}`);
    if (info.fallbacks.length) console.log(`  no ${language.site} text, English used: ${info.fallbacks.length}`);
    diff.publish.forEach((p) => console.log(`  publish   ${p}`));
    diff.unpublish.forEach((p) => console.log(`  unpublish ${p}`));
    if (opts.out) {
      mkdirSync(opts.out, { recursive: true });
      writeFileSync(join(opts.out, `${language.site}.json`), `${JSON.stringify({ total: rows.length, data: rows }, null, 1)}\n`);
    }
    if (!opts.dryRun && !opts.fragments) {
      // the sheet first (JSON2HTML builds the pages from the published sheet), then the pages
      // eslint-disable-next-line no-await-in-loop
      await author.writeSheet(`${site.authorFolder}${sheet}`, `Find locations (${language.site})`, rows);
      // eslint-disable-next-line no-await-in-loop
      await edge.previewAndPublish(`${sheet}.json`);
      // eslint-disable-next-line no-await-in-loop
      const published = await edge.publishPages(diff.publish, { goLive: !opts.previewOnly });
      // eslint-disable-next-line no-await-in-loop
      const removed = await edge.unpublishPages(diff.unpublish);
      [...published.failed, ...removed.failed].forEach((f) => console.log(`  FAILED ${f}`));
      summary.push(`${language.site}: ${published.ok.length} ${opts.previewOnly ? 'previewed (not live)' : 'published'}, ${removed.ok.length} unpublished, ${published.failed.length + removed.failed.length} failed`);
    } else {
      summary.push(`${language.site}: would publish ${diff.publish.length}, unpublish ${diff.unpublish.length}`);
    }
  }
  console.log(`\n${opts.dryRun || opts.fragments ? 'Dry run, nothing written' : 'Done'}:\n  ${summary.join('\n  ')}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

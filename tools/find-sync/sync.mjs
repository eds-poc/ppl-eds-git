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
 *
 * The location tags (lib/tags.mjs, the Property Filter block's Select Location) are made first,
 * once for both sites (tags are Author-wide), with a backup of the old ones.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSheets, diffRows } from './lib/build.mjs';
import { authorClient } from './lib/aem.mjs';
import { edgeClient } from './lib/edge.mjs';
import {
  applyTags, currentTags, desiredTags, picksToCheck, planTags, tagTreeContent, TAG_ROOT,
} from './lib/tags.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function args(argv) {
  const out = {
    dryRun: false, all: false, previewOnly: false, tags: true, lang: '', site: 'ppl-eds-git', fragments: '', out: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--all') out.all = true;
    else if (a === '--preview-only') out.previewOnly = true;
    else if (a === '--no-tags') out.tags = false;
    else if (a === '--lang') { out.lang = argv[i + 1]; i += 1; } else if (a === '--site') { out.site = argv[i + 1]; i += 1; } else if (a === '--fragments') { out.fragments = argv[i + 1]; i += 1; } else if (a === '--out') { out.out = argv[i + 1]; i += 1; } else throw new Error(`Unknown option ${a}`);
  }
  return out;
}

/**
 * The location tags: what changes (printed), the blocks to look at, then (not on a dry run) the
 * changes, after a backup of the tags as they were.
 */
async function syncTags(author, roots, settings, opts) {
  const { tags: wanted, problems } = desiredTags(roots, settings);
  problems.forEach((p) => console.log(`  tag problem: ${p}`));
  const local = Boolean(opts.fragments);
  const exists = local ? false : await author.hasTags(TAG_ROOT);
  const hits = exists ? await author.readTags(TAG_ROOT) : [];
  const plan = planTags(wanted, currentTags(hits));
  console.log(`\nLocation tags (${TAG_ROOT}): ${wanted.length}${exists ? '' : ', none there yet (all made at once)'}; ${plan.create.length} new, ${plan.move.length} moved, ${plan.update.length} changed, ${plan.retire.length} retired, ${plan.same} the same`);
  if (exists) {
    plan.create.forEach((t) => console.log(`  + ${t.props['jcr:title']} (${t.props['jcr:description']})`));
    plan.move.forEach((m) => console.log(`  > ${m.id}: ${m.from} → ${m.to}`));
    plan.update.forEach((u) => console.log(`  ~ ${u.props['jcr:title']}: ${u.changes.join(', ')}`));
    plan.retire.forEach((r) => console.log(`  - ${r.id}${r.props ? `: ${r.props['jcr:title']}` : ''}`));
  }
  if (!local) {
    const picks = await author.findPicks(Object.values(settings.sites).map((s) => s.authorFolder), {
      model: settings.tagModel, field: settings.tagField,
    });
    const check = picksToCheck(picks, wanted);
    console.log(`  Property Filter blocks with Select Location: ${picks.filter((p) => p.tags.length).length}; picks the block skips: ${check.length}`);
    check.forEach((c) => console.log(`    ${c.page}: ${c.title || c.id} (${c.why})`));
  }
  if (opts.dryRun || local) return;
  const changes = plan.create.length + plan.move.length + plan.update.length + plan.retire.length;
  if (!changes) return;
  const dir = join(here, '../../migration-work/find-sync/tags-backup');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, `${JSON.stringify(hits, null, 1)}\n`);
  console.log(`  backup of the tags: ${file}`);
  if (!exists) {
    await author.importTags(TAG_ROOT, tagTreeContent(wanted));
  } else {
    console.log(`  ${await applyTags(author, plan)} tag changes made`);
  }
  // read back: every wanted tag there, with its title
  const after = planTags(wanted, currentTags(await author.readTags(TAG_ROOT)));
  const left = after.create.length + after.move.length + after.update.length;
  if (left) throw new Error(`The tags don't match after writing (${left} still to change); the sheets weren't written`);
  console.log('  read back: the tags match the fragments');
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
  const { sheets, report, roots } = buildSheets(fragments, { ...settings, languages });
  report.skipped.forEach((p) => console.log(`  skipped (not a location or find fragment under the find folder): ${p}`));
  report.problems.forEach((p) => console.log(`  problem: ${p}`));
  console.log(`Regions: ${report.regions.join(', ') || 'none'}`);
  // a fragment of another model, or two locations at one address: stop before any write
  report.errors.forEach((e) => console.log(`  ERROR: ${e}`));
  if (report.errors.length) {
    throw new Error(`Stopped: ${report.errors.length} error(s) in the fragments; nothing was written or published`);
  }

  // 3. the location tags (every language's titles, whatever --lang says)
  if (opts.tags) await syncTags(author, roots, settings, opts);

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

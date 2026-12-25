/*
 * One find sync run for one site: the fragments → the location tags → each language's sheet →
 * its find pages. Shared by the command line (sync.mjs) and the App Builder app
 * (app-builder/find-sync). No file or console access here: what it says goes to `out`, a backup
 * of the old tags to `saveBackup`.
 */
import { buildSheets, diffRows } from './build.mjs';
import {
  applyTags, currentTags, desiredTags, picksToCheck, planTags, tagTreeContent, TAG_ROOT,
} from './tags.mjs';

/**
 * The location tags: what changes (said), the blocks to look at, then (not on a dry run) the
 * changes, after a backup of the tags as they were, and a read-back.
 * @returns {Promise<{changes: number}>}
 */
async function syncTags(author, roots, settings, opts, out, saveBackup) {
  const { tags: wanted, problems } = desiredTags(roots, settings);
  problems.forEach((p) => out(`  tag problem: ${p}`));
  const local = Boolean(opts.local);
  const exists = local ? false : await author.hasTags(TAG_ROOT);
  const hits = exists ? await author.readTags(TAG_ROOT) : [];
  const plan = planTags(wanted, currentTags(hits));
  const changes = plan.create.length + plan.move.length + plan.update.length + plan.retire.length;
  out(`\nLocation tags (${TAG_ROOT}): ${wanted.length}${exists ? '' : ', none there yet (all made at once)'}; ${plan.create.length} new, ${plan.move.length} moved, ${plan.update.length} changed, ${plan.retire.length} retired, ${plan.same} the same`);
  if (exists) {
    plan.create.forEach((t) => out(`  + ${t.props['jcr:title']} (${t.props['jcr:description']})`));
    plan.move.forEach((m) => out(`  > ${m.id}: ${m.from} → ${m.to}`));
    plan.update.forEach((u) => out(`  ~ ${u.props['jcr:title']}: ${u.changes.join(', ')}`));
    plan.retire.forEach((r) => out(`  - ${r.id}${r.props ? `: ${r.props['jcr:title']}` : ''}`));
  }
  if (!local) {
    const picks = await author.findPicks(Object.values(settings.sites).map((s) => s.authorFolder), {
      model: settings.tagModel, field: settings.tagField,
    });
    const check = picksToCheck(picks, wanted);
    out(`  Property Filter blocks with Select Location: ${picks.filter((p) => p.tags.length).length}; picks the block skips: ${check.length}`);
    check.forEach((c) => out(`    ${c.page}: ${c.title || c.id} (${c.why})`));
  }
  if (opts.dryRun || local || !changes) return { changes };
  const where = await saveBackup(`tags-backup/${new Date().toISOString().replace(/[:.]/g, '-')}.json`, hits);
  out(`  backup of the tags: ${where}`);
  if (!exists) {
    await author.importTags(TAG_ROOT, tagTreeContent(wanted));
  } else {
    out(`  ${await applyTags(author, plan)} tag changes made`);
  }
  // read back: every wanted tag there, with its title
  const after = planTags(wanted, currentTags(await author.readTags(TAG_ROOT)));
  const left = after.create.length + after.move.length + after.update.length;
  if (left) throw new Error(`The tags don't match after writing (${left} still to change); the sheets weren't written`);
  out('  read back: the tags match the fragments');
  return { changes };
}

/**
 * Syncs one site.
 * @param {Object} run
 * @param {Object} run.settings languages.json
 * @param {string} run.siteKey e.g. ppl-eds-git
 * @param {Object} run.author From aem.mjs authorClient
 * @param {Object} run.edge From edge.mjs edgeClient, for this site
 * @param {Object[]} [run.fragments] Already read (else read from Author)
 * @param {{dryRun?: boolean, all?: boolean, previewOnly?: boolean, tags?: boolean,
 *   lang?: string, local?: boolean}} [run.opts] local: fragments from a file, nothing read from
 *   or written to Author or Edge Delivery
 * @param {function(string): void} [run.out] What the run says, a line at a time
 * @param {function(string, *): Promise<string>} [run.saveBackup] Keeps a backup; gives its place
 * @param {function(string, Object[]): void} [run.onSheet] Each language's rows (e.g. to save)
 * @returns {Promise<{fragments: Object[], tags: number, languages: Object[], failed: number}>}
 */
export async function runSync({
  settings, siteKey, author, edge, fragments: given, opts = {}, out = () => {},
  saveBackup = async () => '(no backup kept)', onSheet = () => {},
}) {
  const site = settings.sites[siteKey];
  if (!site) throw new Error(`Unknown site ${siteKey}`);
  const languages = settings.languages.filter((l) => !opts.lang || l.site === opts.lang);
  if (!languages.length) throw new Error(`Unknown language ${opts.lang}`);
  const write = !opts.dryRun && !opts.local;

  // 1. the fragments
  const fragments = given || await author.listFragments(settings.root);
  out(`Fragments: ${fragments.length}`);

  // 2. the rows per language (the master is needed even for one language)
  const { sheets, report, roots } = buildSheets(fragments, { ...settings, languages });
  report.skipped.forEach((p) => out(`  skipped (not a location or find fragment under the find folder): ${p}`));
  report.problems.forEach((p) => out(`  problem: ${p}`));
  out(`Regions: ${report.regions.join(', ') || 'none'}`);
  // a fragment of another model, or two locations at one address: stop before any write
  report.errors.forEach((e) => out(`  ERROR: ${e}`));
  if (report.errors.length) {
    throw new Error(`Stopped: ${report.errors.length} error(s) in the fragments; nothing was written or published`);
  }

  // 3. the location tags (every language's titles, whatever `lang` says)
  const tags = opts.tags === false ? { changes: 0 }
    : await syncTags(author, roots, settings, opts, out, saveBackup);

  // 4. per language: the sheet, then its pages
  const results = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const language of languages) {
    const rows = sheets.get(language.site);
    const sheet = `${settings.sheetPrefix}${language.site}`;
    const info = report.languages[language.site];
    // eslint-disable-next-line no-await-in-loop
    const before = opts.local ? [] : await edge.publishedRows(sheet);
    const diff = diffRows(before, rows, opts.all);
    out(`\n${language.site}: ${rows.length} rows, ${info.pages} pages; ${diff.added.length} new, ${diff.changed.length} changed, ${diff.removed.length} removed`);
    if (info.hidden.length) out(`  hidden here: ${info.hidden.join(', ')}`);
    if (info.fallbacks.length) out(`  no ${language.site} text, English used: ${info.fallbacks.length}`);
    diff.publish.forEach((p) => out(`  publish   ${p}`));
    diff.unpublish.forEach((p) => out(`  unpublish ${p}`));
    onSheet(language.site, rows);
    const result = {
      site: language.site,
      publish: diff.publish.length,
      unpublish: diff.unpublish.length,
      published: 0,
      unpublished: 0,
      failed: [],
    };
    if (write) {
      // the sheet first (JSON2HTML builds the pages from the published sheet), then the pages
      // eslint-disable-next-line no-await-in-loop
      await author.writeSheet(`${site.authorFolder}${sheet}`, `Find locations (${language.site})`, rows);
      // eslint-disable-next-line no-await-in-loop
      await edge.previewAndPublish(`${sheet}.json`);
      // eslint-disable-next-line no-await-in-loop
      const published = await edge.publishPages(diff.publish, { goLive: !opts.previewOnly });
      // eslint-disable-next-line no-await-in-loop
      const removed = await edge.unpublishPages(diff.unpublish);
      result.published = published.ok.length;
      result.unpublished = removed.ok.length;
      result.failed = [...published.failed, ...removed.failed];
      result.failed.forEach((f) => out(`  FAILED ${f}`));
    }
    results.push(result);
  }
  const summary = results.map((r) => (write
    ? `${r.site}: ${r.published} ${opts.previewOnly ? 'previewed (not live)' : 'published'}, ${r.unpublished} unpublished, ${r.failed.length} failed`
    : `${r.site}: would publish ${r.publish}, unpublish ${r.unpublish}`));
  out(`\n${write ? 'Done' : 'Dry run, nothing written'}:\n  ${summary.join('\n  ')}`);
  const failed = results.reduce((n, r) => n + r.failed.length, 0);
  return {
    fragments, tags: tags.changes, languages: results, failed,
  };
}

/*
 * One find sync run for one site: the fragments → the location tags → each language's sheet →
 * its find pages. The sheets (what the sites show) come from the PUBLISHED fragments (`published`
 * option: a published fragment as published, one edited since as its last published version,
 * unpublished ones left out); the tags (the authors' Select Location picker) from every saved
 * fragment. Shared by the command line (sync.mjs) and the App Builder app
 * (app-builder/find-sync). No file or console access here: what it says goes to `out`, a backup
 * of the old tags to `saveBackup`.
 */
import {
  buildSheets, diffRows, pageImages, sameRows,
} from './build.mjs';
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

/** How much of a language's rows a run may remove before it stops (unless allowRemovals). */
export const REMOVAL_LIMIT = 0.2;

/**
 * Syncs one site.
 * @param {Object} run
 * @param {Object} run.settings languages.json
 * @param {string} run.siteKey e.g. ppl-eds-git
 * @param {Object} run.author From aem.mjs authorClient
 * @param {Object} run.edge From edge.mjs edgeClient, for this site
 * @param {Object[]} [run.fragments] The saved fragments, already read (else read from Author)
 * @param {Object} [run.published] Their published state, already read (from an earlier site)
 * @param {{dryRun?: boolean, all?: boolean, previewOnly?: boolean, tags?: boolean,
 *   lang?: string, local?: boolean, published?: boolean, allowRemovals?: boolean}} [run.opts]
 *   local: fragments from a file, nothing read from or written to Author or Edge Delivery;
 *   published: the sheets from the published fragments only; allowRemovals: no stop when more
 *   than REMOVAL_LIMIT of a language's rows would go
 * @param {function(string): void} [run.out] What the run says, a line at a time
 * @param {function(string, *): Promise<string>} [run.saveBackup] Keeps a backup; gives its place
 * @param {function(string, Object[]): void} [run.onSheet] Each language's rows (e.g. to save)
 * @returns {Promise<{fragments: Object[], published: Object, tags: number, languages: Object[],
 *   failed: number}>}
 */
export async function runSync({
  settings, siteKey, author, edge, fragments: given, published: givenPublished, opts = {},
  out = () => {}, saveBackup = async () => '(no backup kept)', onSheet = () => {},
}) {
  const site = settings.sites[siteKey];
  if (!site) throw new Error(`Unknown site ${siteKey}`);
  const languages = settings.languages.filter((l) => !opts.lang || l.site === opts.lang);
  if (!languages.length) throw new Error(`Unknown language ${opts.lang}`);
  const write = !opts.dryRun && !opts.local;

  // 1. the fragments: every saved one (for the tags), and what's published (for the sheets)
  const fragments = given || await author.listFragments(settings.root);
  const usePublished = Boolean(opts.published) && !opts.local;
  const published = !usePublished ? {
    fragments, left: [], fromVersion: [], noVersion: [],
  }
    : givenPublished || await author.publishedFragments(fragments);
  if (usePublished) {
    out(`Fragments: ${fragments.length} saved; ${published.fragments.length} published (${published.fromVersion.length} edited since: their published version used); ${published.left.length} not published (left out)`);
    published.noVersion.forEach((p) => out(`  no published version found, the saved content used: ${p}`));
  } else {
    out(`Fragments: ${fragments.length}`);
  }

  // 2. the rows per language (the master is needed even for one language)
  const { sheets, report, images: imagePaths } = buildSheets(
    published.fragments,
    { ...settings, languages },
  );
  report.skipped.forEach((p) => out(`  skipped (not a location or find fragment under the find folder): ${p}`));
  report.problems.forEach((p) => out(`  problem: ${p}`));
  out(`Regions: ${report.regions.join(', ') || 'none'}`);
  // a fragment of another model, or two locations at one address: stop before any write
  report.errors.forEach((e) => out(`  ERROR: ${e}`));
  if (report.errors.length) {
    throw new Error(`Stopped: ${report.errors.length} error(s) in the fragments; nothing was written or published`);
  }

  // 3. what changes per language, all before any write (a run that would empty a site stops here)
  const plans = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const language of languages) {
    const rows = sheets.get(language.site);
    const sheet = `${settings.sheetPrefix}${language.site}`;
    // eslint-disable-next-line no-await-in-loop
    const before = opts.local ? [] : await edge.publishedRows(sheet);
    plans.push({
      language, rows, sheet, before, diff: diffRows(before, rows, opts.all),
    });
  }
  const tooMany = plans.filter((p) => p.before.length
    && p.diff.removed.length > Math.max(5, p.before.length * REMOVAL_LIMIT));
  if (tooMany.length && !opts.allowRemovals) {
    tooMany.forEach((p) => out(`  ERROR: ${p.language.site} would remove ${p.diff.removed.length} of its ${p.before.length} rows`));
    throw new Error(`Stopped: the run would remove more than ${REMOVAL_LIMIT * 100}% of the locations of ${tooMany.map((p) => p.language.site).join(', ')}${usePublished ? ' (are the fragments published?)' : ''}; nothing was written or published. If that is meant, run it by hand with allowRemovals`);
  }

  // 4. the location tags (every language's titles, whatever `lang` says), from every saved
  // fragment: authors can pick a location before it's published
  let tags = { changes: 0 };
  if (opts.tags !== false) {
    const saved = usePublished ? buildSheets(fragments, settings) : null;
    if (saved && saved.report.errors.length) {
      out(`\nLocation tags: not updated (${saved.report.errors.length} error(s) in the saved fragments: ${saved.report.errors[0]})`);
    } else {
      const { roots } = saved || buildSheets(published.fragments, settings);
      tags = await syncTags(author, roots, settings, opts, out, saveBackup);
    }
  }

  // 5. the page images (the SEO images in use): live before any page is
  // previewed, as a page's preview downloads its image from the live site. Published even in a
  // preview-only run (an image isn't a page).
  const images = pageImages(plans, opts.all);
  const toPreview = plans.some((p) => p.diff.publish.length);
  let imageFailed = [];
  out(`\nPage images: ${images.used.length} SEO image(s) in use; ${images.check.length} to check${toPreview ? '' : ' (no page to publish: not checked)'}`);
  if (write && toPreview && images.check.length) {
    let missing = images.check;
    if (!opts.all) {
      missing = [];
      // a few at a time
      for (let i = 0; i < images.check.length; i += 10) {
        const batch = images.check.slice(i, i + 10);
        // eslint-disable-next-line no-await-in-loop
        const live = await Promise.all(batch.map((path) => edge.isLive(path)));
        missing.push(...batch.filter((path, j) => !live[j]));
      }
    }
    // checked at its Edge Delivery address, published by its DAM path (meta_image.jpg is live
    // as meta-image.jpg)
    const publish = missing.map((path) => imagePaths.get(path) || path);
    publish.forEach((path) => out(`  publish   ${path}`));
    const done = publish.length ? await edge.publishPages(publish) : { ok: [], failed: [] };
    imageFailed = done.failed;
    imageFailed.forEach((f) => out(`  FAILED ${f} (its pages show no image until it is published)`));
    out(`  ${done.ok.length} published, ${images.check.length - missing.length} already live`);
  } else if (!write) {
    images.check.forEach((path) => out(`  check     ${path}`));
  }

  // 6. per language: the sheet (only when it changed), then its pages
  const results = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const {
    language, rows, sheet, before, diff,
  } of plans) {
    const info = report.languages[language.site];
    out(`\n${language.site}: ${rows.length} rows, ${info.pages} pages; ${diff.added.length} new, ${diff.changed.length} changed, ${diff.removed.length} removed`);
    if (info.hidden.length) out(`  hidden here: ${info.hidden.join(', ')}`);
    if (info.fallbacks.length) out(`  no ${language.site} text, English used: ${info.fallbacks.length}`);
    if (info.noDescription.length) {
      out(`  no description (fill the fragment's SEO description): ${info.noDescription.length} page(s)`);
      info.noDescription.forEach((p) => out(`    ${p}`));
    }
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
      const authorPath = `${site.authorFolder}${sheet}`;
      // the live sheet already as wanted (every column, the id too): no write, no publish,
      // unless Author's copy is behind (an earlier run stopped half way)
      const liveSame = !opts.all && sameRows(before, rows);
      // eslint-disable-next-line no-await-in-loop
      const authorSame = liveSame && sameRows(await author.readSheet(authorPath), rows);
      if (!authorSame) {
        // eslint-disable-next-line no-await-in-loop
        await author.writeSheet(authorPath, `Find locations (${language.site})`, rows);
      }
      if (liveSame) {
        out(`  sheet unchanged${authorSame ? '' : ' (Author\'s copy brought up to date)'}`);
      } else {
        // the sheet first (JSON2HTML builds the pages from the published sheet), then the pages
        // eslint-disable-next-line no-await-in-loop
        await edge.previewAndPublish(`${sheet}.json`);
      }
      // eslint-disable-next-line no-await-in-loop
      const pagesDone = await edge.publishPages(diff.publish, { goLive: !opts.previewOnly });
      // eslint-disable-next-line no-await-in-loop
      const removed = await edge.unpublishPages(diff.unpublish);
      result.published = pagesDone.ok.length;
      result.unpublished = removed.ok.length;
      result.failed = [...pagesDone.failed, ...removed.failed];
      result.failed.forEach((f) => out(`  FAILED ${f}`));
    }
    results.push(result);
  }
  const summary = results.map((r) => (write
    ? `${r.site}: ${r.published} ${opts.previewOnly ? 'previewed (not live)' : 'published'}, ${r.unpublished} unpublished, ${r.failed.length} failed`
    : `${r.site}: would publish ${r.publish}, unpublish ${r.unpublish}`));
  out(`\n${write ? 'Done' : 'Dry run, nothing written'}:\n  ${summary.join('\n  ')}`);
  const failed = results.reduce((n, r) => n + r.failed.length, imageFailed.length);
  return {
    fragments, published, tags: tags.changes, languages: results, failed,
  };
}

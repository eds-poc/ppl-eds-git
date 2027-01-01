/*
 * A locations CSV import, as the command line (import.mjs) and the App Builder app (the Content
 * Fragments console button) both run it: check (read only) → the changes as a list of steps →
 * the steps (resumable, for time-limited actions) → read-back. No file system and no
 * process: the clients (lib/aem.mjs, lib/edge.mjs) and the report (`out`) are passed in.
 */
import {
  buildSheets, diffRows, IMAGE_FIELD, LEVELS, UNSHOWN_COLUMNS,
} from './build.mjs';
import {
  addressOf, csvToItems, decodeCsv, fragmentsToItems, keepFields, mergeItems, parseCsv,
} from './csv.mjs';
import { importPlan, placeLabel, unneededFolders } from './import.mjs';
import { seedFragments } from './seed.mjs';
import { pickedFragments } from './tags.mjs';

const count = (list) => LEVELS.map((l) => `${list.filter((i) => i.level === l).length} ${l}`).join(', ');

/**
 * The location models' ids on Author and their field definitions, by level.
 * @param {Object} settings languages.json
 * @param {{models: Object[]}} definitions models.json
 * @param {Object|null} author lib/aem.mjs client (null: no Author, ids are placeholders)
 * @returns {Promise<{models: Object, missing: string[]}>} missing: model names not on Author
 */
export async function locationModels(settings, definitions, author) {
  const ids = {};
  // the field names of each model on Author: a field models.json has but the model doesn't yet
  // (e.g. seoImage before the seed step adds it) is left out of the writes
  const onAuthor = {};
  if (author) {
    const list = await author.call('/adobe/sites/cf/models?limit=50', { headers: { Accept: 'application/json' } });
    (list.items || []).filter((m) => (m.path || '').startsWith(settings.modelsFolder))
      .forEach((m) => {
        const name = (m.path || '').split('/').pop();
        ids[name] = m.id;
        if (Array.isArray(m.fields)) onAuthor[name] = new Set(m.fields.map((f) => f.name));
      });
  }
  const models = {};
  LEVELS.forEach((level) => {
    const name = `${settings.modelPrefix}${level}`;
    const def = definitions.models.find((m) => m.technicalName === name);
    const fields = onAuthor[name]
      ? def.fields.filter((f) => onAuthor[name].has(f.name)) : def.fields;
    models[level] = { id: ids[name] || `(${name})`, fields };
  });
  const missing = LEVELS.map((l) => `${settings.modelPrefix}${l}`).filter((n) => !ids[n]);
  return { models, missing };
}

/**
 * Checks a CSV against the fragments (reads only) and plans the import.
 * @param {Object} args
 * @param {Uint8Array|string} args.csv The file's bytes (or its text)
 * @param {boolean} [args.updateOnly] Only the CSV's rows: nothing is deleted
 * @param {Object} args.settings languages.json
 * @param {Object} args.definitions models.json
 * @param {Object|null} args.author lib/aem.mjs client; null with `fragments` (a local check)
 * @param {Object[]} [args.fragments] The fragments (default: read from Author)
 * @param {Object|null} [args.edge] lib/edge.mjs client of one site: the find pages compared with
 *   its live sheets (null: not compared)
 * @param {function(string): void} [args.out] The report, line by line
 * @returns {Promise<Object>} ok, problems (CSV rows), errors, plan, titles (folder titles that
 *   change), folders (left empty, deleted), impact (per language), fragments, after (the sheets
 *   the fragments give after the import), counts
 */
export async function checkImport({
  csv, updateOnly = false, settings, definitions, author, fragments: given, edge = null,
  out = () => {},
}) {
  const rows = parseCsv(typeof csv === 'string' ? csv : decodeCsv(csv));
  const fragments = given || await author.listFragments(settings.root);
  out(`Fragments on Author: ${fragments.length}`);
  const result = {
    ok: false, problems: [], errors: [], updateOnly, fragments,
  };

  // the CSV, checked; update only: a row's parent may be on Author, the others stay as they are
  // (the locations on Author also give the fields of columns the CSV hasn't got, e.g. seo image)
  const current = fragmentsToItems(fragments, settings);
  const known = new Set(updateOnly ? current.map(addressOf) : []);
  const { items: csvItems, problems } = csvToItems(rows, settings, { known });
  result.problems = problems;
  if (problems.length) {
    problems.forEach((p) => out(`  ${p}`));
    return result;
  }
  const items = updateOnly ? mergeItems(current, csvItems) : keepFields(csvItems, current);
  result.counts = { rows: csvItems.length, kept: items.length - csvItems.length };
  out(`CSV: ${csvItems.length} locations (${count(csvItems)})${updateOnly ? `; update only: ${result.counts.kept} other locations kept as they are` : ''}`);
  // the whole list must still build: e.g. a page name used twice under one parent
  const built = buildSheets(seedFragments({ items }, settings), settings);
  if (built.report.errors.length) {
    result.errors = built.report.errors;
    result.errors.forEach((e) => out(`  ERROR: ${e}`));
    return result;
  }
  result.after = built.sheets;
  result.items = items;

  // the plan
  const { models, missing } = await locationModels(settings, definitions, author);
  result.missingModels = author ? missing : [];
  const plan = importPlan(items, fragments, settings, models);
  // an SEO image for a model that hasn't got the field yet would be lost
  const noField = csvItems.filter((i) => i.shared.seoImage
    && !models[i.level].fields.some((f) => f.name === IMAGE_FIELD));
  if (noField.length) {
    plan.errors.push(`${noField.length} row(s) have an seo image, but the ${[...new Set(noField.map((i) => `${settings.modelPrefix}${i.level}`))].join(', ')} model(s) on Author have no SEO image field yet`);
  }
  if (updateOnly && plan.remove.length) {
    plan.errors.push(`Update only, but ${plan.remove.length} fragment(s) would be deleted`);
  }
  if (updateOnly) {
    // only the folders of the CSV's own rows are created or retitled (a lounge has none): the
    // others are on Author, and a lounge row doesn't rename its airport's folder
    const own = new Set(csvItems.filter((i) => i.level !== 'lounge').map((i) => `${settings.root}/${addressOf(i)}`));
    plan.folders = plan.folders.filter((f) => own.has(f.path));
  }
  const titles = [];
  if (author) {
    // folder titles (English) that change
    // eslint-disable-next-line no-restricted-syntax
    for (const folder of plan.folders) {
      // eslint-disable-next-line no-await-in-loop
      const node = await author.call(`${folder.path}/jcr:content.json`).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (node && node['jcr:title'] !== folder.title) titles.push({ ...folder, before: node['jcr:title'] || '' });
    }
  }
  const folders = unneededFolders(plan.remove, plan.folders, settings.root);
  out(`\nCreate: ${plan.create.length}`);
  plan.create.forEach((b) => out(`  + /content/dam${b.parentPath}/${b.name} (${b.title})`));
  out(`Overwrite: ${plan.update.length} (${plan.same} already the same)`);
  plan.update.forEach((u) => {
    out(`  ~ ${placeLabel(u.item)}: ${u.changes.join(', ')}`);
    if (u.emptied.length) out(`      emptied: ${u.emptied.join(', ')}`);
  });
  out(`Delete: ${plan.remove.length} fragments, ${folders.length} folders when empty`);
  plan.remove.forEach((f) => out(`  - ${f.path} (${f.title || ''})`));
  folders.forEach((f) => out(`  - folder ${f}`));
  if (titles.length) out(`Folder titles: ${titles.length}`);
  titles.forEach((t) => out(`  ~ ${t.path}: "${t.before}" → "${t.title}"`));
  if (author && plan.remove.length) {
    // a fragment a Property Filter block picked (its location tag) isn't deleted: the block
    // would lose those lounges without a word. Untick it on those pages first, or keep its row.
    const picks = await author.findPicks(Object.values(settings.sites).map((s) => s.authorFolder), {
      model: settings.tagModel, field: settings.tagField,
    });
    pickedFragments(plan.remove, picks).forEach((f) => plan.errors.push(`${f.fragment} is picked in Select Location on ${f.pages.join(', ')}: untick it there first, or keep its row`));
  }
  result.errors = plan.errors;
  result.errors.forEach((e) => out(`  ERROR: ${e}`));
  Object.assign(result, { plan, titles, folders });
  if (result.errors.length) return result;

  // what the find pages would show once the fragments are published, per language
  result.impact = [];
  if (edge) {
    out('\nFind pages once these fragments are published (against the live sheets):');
    // eslint-disable-next-line no-restricted-syntax
    for (const language of settings.languages) {
      // eslint-disable-next-line no-await-in-loop
      const before = await edge.publishedRows(`${settings.sheetPrefix}${language.site}`);
      const diff = diffRows(before, built.sheets.get(language.site));
      const line = {
        language: language.site,
        added: diff.added.length,
        changed: diff.changed.length,
        removed: diff.removed.length,
      };
      result.impact.push(line);
      out(`  ${line.language}: ${line.added} new, ${line.changed} changed, ${line.removed} removed (${diff.publish.length} to publish, ${diff.unpublish.length} to unpublish)`);
    }
  }
  result.ok = true;
  return result;
}

/**
 * The import's writes, in order: folders, folder titles, new fragments, overwrites, deletes,
 * then the folders left empty. Plain data (JSON), so a time-limited action can save it and go on.
 * @param {Object} check From checkImport (ok)
 * @returns {Object[]}
 */
export function importSteps(check) {
  const { plan, titles, folders } = check;
  return [
    ...plan.folders.map((f) => ({ step: 'folder', path: f.path, title: f.title })),
    ...titles.map((t) => ({
      step: 'title', path: t.path, title: t.title, before: t.before,
    })),
    ...plan.create.map((body) => ({ step: 'create', path: `/content/dam${body.parentPath}/${body.name}`, body })),
    // with what changes: an overwrite that would also undo someone's later edit isn't the same
    ...plan.update.map((u) => ({
      step: 'update', path: u.fragment.path, id: u.fragment.id, body: u.body, changes: u.changes,
    })),
    ...plan.remove.map((f) => ({ step: 'delete', path: f.path, id: f.id })),
    ...folders.map((path) => ({ step: 'empty-folder', path })),
  ];
}

/**
 * The same import as another check gave: the same writes with the same values. An import
 * planned at "check" time only goes ahead if Author hasn't changed meanwhile.
 * @param {Object[]} steps From importSteps
 * @returns {string}
 */
export const stepsKey = (steps) => JSON.stringify(steps);

/**
 * Makes the writes, from `from` on, until done or `deadline` (ms since epoch) passes.
 * @param {Object[]} steps From importSteps
 * @param {Object} author lib/aem.mjs client
 * @param {{from?: number, deadline?: number, now?: function(): number,
 *   out?: function(string): void, onStep?: function(number): Promise<void>}} [options]
 *   onStep: after each write, with the number of steps made
 * @returns {Promise<{next: number, done: boolean, removedFolders: number}>} next: the first step
 *   not made yet
 */
export async function applySteps(steps, author, {
  from = 0, deadline = Infinity, now = Date.now, out = () => {}, onStep = async () => {},
} = {}) {
  let removedFolders = 0;
  let i = from;
  for (; i < steps.length && now() < deadline; i += 1) {
    const s = steps[i];
    /* eslint-disable no-await-in-loop */
    if (s.step === 'folder') await author.ensureFolder(s.path, s.title);
    else if (s.step === 'title') await author.setFolderTitle(s.path, s.title);
    else if (s.step === 'create') await author.createFragment(s.body);
    else if (s.step === 'update') await author.updateFragment(s.id, s.body);
    else if (s.step === 'delete') await author.deleteFragment(s.id, s.path);
    else if (s.step === 'empty-folder') {
      const children = await author.folderChildren(s.path);
      if (children && !Object.keys(children).length) {
        await author.deletePath(s.path);
        removedFolders += 1;
      } else if (children) out(`  kept ${s.path} (not empty: ${Object.keys(children).join(', ')})`);
    }
    await onStep(i + 1);
    /* eslint-enable no-await-in-loop */
  }
  return { next: i, done: i >= steps.length, removedFolders };
}

/**
 * After the writes: the fragments on Author must give the sheets the CSV gives.
 * @param {Object} author lib/aem.mjs client
 * @param {Object} settings languages.json
 * @param {Map<string, Object[]>|Object<string, Object[]>} after checkImport's `after` (or the
 *   same as a plain object, as saved between two runs of an action)
 * @param {number} expected How many fragments there should be (the merged list's length)
 * @returns {Promise<{ok: boolean, fragments: number, differ: string[]}>}
 */
export async function readBack(author, settings, after, expected) {
  const now = await author.listFragments(settings.root);
  const got = buildSheets(now, settings).sheets;
  const wanted = (site) => (after instanceof Map ? after.get(site) : after[site]);
  // the rows without the fragment ids (a CSV has none; Author gives new fragments theirs)
  const shown = (rows = []) => JSON.stringify(rows.map((r) => Object.fromEntries(
    Object.entries(r).filter(([c]) => !UNSHOWN_COLUMNS.includes(c)),
  )));
  const differ = settings.languages.map((l) => l.site)
    .filter((site) => shown(got.get(site)) !== shown(wanted(site)));
  return { ok: !differ.length && now.length === expected, fragments: now.length, differ };
}

/**
 * The fragments an import created or changed: the ones to publish.
 * @param {Object[]} steps From importSteps
 * @returns {string[]}
 */
export const toPublish = (steps) => steps.filter((s) => s.step === 'create' || s.step === 'update').map((s) => s.path);

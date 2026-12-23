/*
 * The find locations build: Content Fragments in, one sheet of rows per language out. No network:
 * the same functions run in the POC script (sync.mjs) and, later, in an App Builder action.
 *
 * Two kinds of fragments can sit under the find folder (see ../README.md):
 * - one tree per region (`find/<region>/…`, location-* models): one fragment per location, with
 *   the shared values and every language's text and Show switch in its own fields;
 * - the older master + language copies (`find/<language>/<region>/…`, find-* models): an English
 *   master and a copy per language with the same folders; shared values from the master, text and
 *   each language's Active from the copies.
 * A region may be in one kind only: in both, the build reports an error and the sync stops.
 * In both kinds there is one folder per region, country, city and airport, holding that item's
 * fragment; an airport folder also holds its lounges. Active off hides an item in every language,
 * a language's Show (or a copy's Active) in that language; a hidden item hides everything under it.
 */
import { fieldName, SHOW_FIELD } from './models.mjs';

// the levels, top down; a fragment's model name ends with one of them (find-region …)
export const LEVELS = ['region', 'country', 'city', 'airport', 'lounge'];
// the levels that have a page (JSON2HTML builds them from their rows)
export const PAGE_TYPES = ['city', 'airport', 'lounge'];
// the sheet's columns, in order
export const COLUMNS = [
  'type', 'path', 'parent', 'name', 'code', 'iataCode', 'cityCode', 'propertyCode', 'icon',
  'title', 'description', 'keywords', 'order',
];
const dirname = (path) => path.slice(0, path.lastIndexOf('/')) || '';
const basename = (path) => path.slice(path.lastIndexOf('/') + 1);
const text = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const isOff = (value) => value === false || /^(false|off|no|0)$/i.test(String(value ?? '').trim());

/**
 * A URL part: lower case, letters and digits joined by dashes.
 * @param {string} value
 * @returns {string}
 */
export function slug(value) {
  return text(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * The level of a fragment from its model (`find-city`, `/conf/…/models/find-city`, `Find City`).
 * @param {string} model
 * @returns {string} one of LEVELS, or ''
 */
export function levelOf(model) {
  const key = slug(basename(String(model || '')));
  return LEVELS.find((level) => key === `find-${level}` || key.endsWith(`-${level}`)) || '';
}

/**
 * A fragment as the build reads it.
 * @typedef {{path: string, model: string, fields: Object<string, *>}} Fragment
 */

/**
 * Sorts the fragments by kind and keys each by its path below its tree, the same in both kinds
 * (e.g. `/china-regions/mainland-china/beijing/beijing`):
 * - `tree`: the region trees (location-* models), each item one fragment;
 * - `master` and `copies`: the master + language copies (find-* models), by language root.
 * `items` joins the two for the structure: every master fragment and every tree fragment (marked
 * `tabbed`). Errors (a region in both kinds, a fragment of the wrong kind of model) stop the sync.
 * @param {Fragment[]} fragments
 * @param {{root: string, master: string, languages: Object[], modelPrefix?: string,
 *   legacyModelPrefix?: string}} settings languages.json
 * @returns {{items: Map<string, Fragment>, master: Map<string, Fragment>,
 *   tree: Map<string, Fragment>, copies: Map<string, Map<string, Fragment>>, skipped: string[],
 *   errors: string[], tabbedRegions: string[], copyRegions: string[]}}
 */
export function byKind(fragments, settings) {
  const modelPrefix = settings.modelPrefix || 'location-';
  const legacyPrefix = settings.legacyModelPrefix || 'find-';
  const roots = new Set(settings.languages.map((l) => l.dam));
  const master = new Map();
  const tree = new Map();
  const copies = new Map();
  const skipped = [];
  const errors = [];
  const prefix = `${settings.root.replace(/\/+$/, '')}/`;
  const modelName = (fragment) => slug(basename(String(fragment.model || '')));
  fragments.forEach((fragment) => {
    if (!fragment.path.startsWith(prefix) || !levelOf(fragment.model)) {
      skipped.push(fragment.path);
      return;
    }
    const rest = fragment.path.slice(prefix.length);
    const top = rest.split('/')[0];
    if (roots.has(top)) {
      // master + language copies
      const key = rest.slice(top.length);
      if (!key) {
        skipped.push(fragment.path);
        return;
      }
      if (!modelName(fragment).startsWith(legacyPrefix)) {
        errors.push(`${fragment.path}: in a language folder, so it needs a ${legacyPrefix}* model, not ${modelName(fragment)}`);
        return;
      }
      if (top === settings.master) master.set(key, fragment);
      else {
        if (!copies.has(top)) copies.set(top, new Map());
        copies.get(top).set(key, fragment);
      }
      return;
    }
    // a region tree: one fragment per location
    if (!modelName(fragment).startsWith(modelPrefix)) {
      errors.push(`${fragment.path}: in a region tree, so it needs a ${modelPrefix}* model, not ${modelName(fragment)}`);
      return;
    }
    tree.set(`/${rest}`, { ...fragment, tabbed: true });
  });
  const regionOf = (key) => key.split('/')[1];
  const tabbedRegions = [...new Set([...tree.keys()].map(regionOf))].sort();
  const copyKeys = [master, ...copies.values()].flatMap((m) => [...m.keys()]);
  const copyRegions = [...new Set(copyKeys.map(regionOf))].sort();
  tabbedRegions.filter((r) => copyRegions.includes(r)).forEach((region) => {
    errors.push(`${region}: in both a region tree (${prefix}${region}) and language folders (${prefix}<language>/${region}); remove one before syncing`);
  });
  const items = new Map([...master, ...tree]);
  return {
    items, master, tree, copies, skipped, errors, tabbedRegions, copyRegions,
  };
}

/**
 * One language's view of a tree fragment: its text and Show switch from that language's fields.
 * @param {Object} fields
 * @param {{fields?: string}} language
 * @returns {Object<string, *>}
 */
export function languageFields(fields, language) {
  const out = {};
  ['displayName', 'seoTitle', 'seoDescription', 'seoKeywords', SHOW_FIELD].forEach((name) => {
    out[name] = fields[fieldName(name, language.fields || '')];
  });
  return out;
}

/**
 * The tree of items (the masters and the region trees' fragments, see byKind): each item has its
 * level, its folder (the folder that stands for it in the address; a lounge's is its own key), its
 * URL part, its parent and children. Fragments in the wrong place (e.g. a city right under a
 * region) are reported, not used.
 * @param {Map<string, Fragment>} master
 * @returns {{roots: Object[], problems: string[]}}
 */
export function buildTree(master) {
  const problems = [];
  const byFolder = new Map();
  const lounges = [];
  [...master.entries()].sort(([a], [b]) => a.localeCompare(b)).forEach(([key, fragment]) => {
    const level = levelOf(fragment.model);
    const item = {
      key, level, fragment, children: [], folder: level === 'lounge' ? key : dirname(key),
    };
    if (level === 'lounge') {
      lounges.push(item);
      return;
    }
    if (byFolder.has(item.folder)) {
      problems.push(`${key}: a second ${level} fragment in ${item.folder}; only ${byFolder.get(item.folder).key} is used`);
      return;
    }
    byFolder.set(item.folder, item);
  });
  const roots = [];
  const attach = (item, parentFolder) => {
    const wanted = LEVELS[LEVELS.indexOf(item.level) - 1];
    if (!wanted) {
      if (dirname(item.folder)) problems.push(`${item.key}: a region must be in a top folder`);
      else roots.push(item);
      return;
    }
    const parent = byFolder.get(parentFolder);
    if (!parent || parent.level !== wanted) {
      problems.push(`${item.key}: no ${wanted} fragment in ${parentFolder || '/'}; left out`);
      return;
    }
    item.parent = parent;
    parent.children.push(item);
  };
  // top down, so a parent left out leaves out its children (they have no parent in the tree)
  [...byFolder.values()]
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level))
    .forEach((item) => attach(item, dirname(item.folder)));
  lounges.forEach((item) => attach(item, dirname(item.key)));
  // only items that reached a root
  const inTree = new Set();
  const walk = (item) => { inTree.add(item); item.children.forEach(walk); };
  roots.forEach(walk);
  [...byFolder.values(), ...lounges].forEach((item) => {
    if (item.parent && !inTree.has(item)) problems.push(`${item.key}: its parent is left out, so it is too`);
  });
  const prune = (item) => {
    item.children = item.children.filter((c) => inTree.has(c));
    item.children.forEach(prune);
  };
  roots.forEach(prune);
  return { roots, problems };
}

/**
 * An item's URL part: the folder name for a region, country or city; the master's pageName for
 * an airport or lounge (else its folder or fragment name).
 * @param {Object} item
 * @returns {string}
 */
export function urlPart(item) {
  const { fields } = item.fragment;
  if (item.level === 'airport' || item.level === 'lounge') {
    return slug(fields.pageName) || slug(basename(item.folder));
  }
  return slug(basename(item.folder));
}

/**
 * A wording with `{name}` filled in, or ''.
 * @param {string} pattern
 * @param {string} name
 * @returns {string}
 */
function fill(pattern, name) {
  return pattern && name ? pattern.replace(/\{name\}/g, name) : '';
}

/**
 * One language's rows: every item shown in that language, top down, regions first.
 * @param {Object[]} roots From buildTree
 * @param {Map<string, Fragment>} copies That language's copies by key (none for the master's own
 *   language; region trees carry every language in their own fields)
 * @param {{site: string, dam: string, fields?: string, missing?: string, cityTitle?: string,
 *   airportTitle?: string, isMaster?: boolean}} language
 * @param {string} [findFolder] The address folder, `find`
 * @returns {{rows: Object<string, string>[], hidden: string[], fallbacks: string[]}}
 */
export function languageRows(roots, copies, language, findFolder = 'find') {
  const rows = [];
  const hidden = [];
  const fallbacks = [];
  const visit = (item, parentRow, parentPath, cityCode) => {
    const master = item.fragment.fields;
    const path = `${parentPath}/${urlPart(item)}`;
    let show = !isOff(master.active);
    let copy;
    if (item.fragment.tabbed) {
      // one fragment: this language's fields; none of its text filled in counts as missing
      copy = { fields: languageFields(master, language) };
      if (show) show = !isOff(copy.fields[SHOW_FIELD]);
      const untranslated = ['displayName', 'seoTitle', 'seoDescription', 'seoKeywords']
        .every((name) => !text(copy.fields[name]));
      if (show && !language.isMaster && untranslated) {
        if (language.missing === 'hide') show = false;
        else fallbacks.push(item.key);
      }
    } else {
      copy = language.isMaster ? item.fragment : copies?.get(item.key);
      if (show && !language.isMaster) {
        if (copy) show = !isOff(copy.fields.active);
        else if (language.missing === 'hide') show = false;
        else fallbacks.push(item.key);
      }
    }
    if (!show) {
      hidden.push(item.key);
      return;
    }
    // text from the copy, else the master's English (an empty field in a copy falls back too)
    const own = (name) => text(copy?.fields[name]) || text(master[name]);
    // (shared values, below, are read from `master` only: codes, pageName, icon, order)
    // (an SEO title loses its " | Plaza Premium Lounge" style suffix when used as the name)
    const name = own('displayName') || own('seoTitle').replace(/\s+\|[^|]*$/, '')
      || text(master.propertyCode) || urlPart(item);
    const row = {
      type: item.level,
      path,
      parent: parentRow ? parentRow.path : '',
      name,
      code: text(master.regionCode || master.countryCode),
      iataCode: item.level === 'airport' ? text(master.iataCode).toUpperCase() : '',
      cityCode: '',
      propertyCode: item.level === 'lounge' ? text(master.propertyCode).toUpperCase() : '',
      icon: item.level === 'city' ? text(master.icon).replace(/^none$/i, '') : '',
      title: own('seoTitle'),
      description: own('seoDescription'),
      keywords: item.level === 'lounge' ? own('seoKeywords') : '',
      order: master.order === undefined || master.order === null || master.order === '' ? '' : String(master.order),
    };
    let ownCity = cityCode;
    if (item.level === 'city') {
      ownCity = text(master.cityCode).toUpperCase();
      row.cityCode = ownCity;
      row.title = row.title || fill(language.cityTitle, name);
    } else if (item.level === 'airport') {
      row.cityCode = cityCode;
      row.title = row.title || fill(language.airportTitle, name);
    }
    rows.push(row);
    item.children.forEach((child) => visit(child, row, path, ownCity));
  };
  const top = `/${language.site}/${findFolder}`;
  roots.forEach((root) => visit(root, null, top, ''));
  return { rows, hidden, fallbacks };
}

/**
 * Builds every language's rows from the fragments.
 * @param {Fragment[]} fragments
 * @param {{root: string, master: string, findFolder?: string, languages: Object[]}} settings
 *   From languages.json
 * @returns {{sheets: Map<string, Object[]>, report: Object}}
 */
export function buildSheets(fragments, settings) {
  const {
    items, copies, skipped, errors, tabbedRegions, copyRegions,
  } = byKind(fragments, settings);
  const { roots, problems } = buildTree(items);
  const sheets = new Map();
  const report = {
    skipped, problems, errors, tabbedRegions, copyRegions, languages: {},
  };
  settings.languages.forEach((language) => {
    const isMaster = language.dam === settings.master;
    const own = { ...language, isMaster };
    const result = languageRows(roots, copies.get(language.dam), own, settings.findFolder);
    sheets.set(language.site, result.rows);
    report.languages[language.site] = {
      rows: result.rows.length,
      pages: result.rows.filter((r) => PAGE_TYPES.includes(r.type)).length,
      hidden: result.hidden,
      fallbacks: result.fallbacks,
    };
    // the same address twice (two pageNames alike) would make one page for two items
    const seen = new Set();
    result.rows.forEach((row) => {
      if (seen.has(row.path)) problems.push(`${language.site}: ${row.path} is used twice`);
      seen.add(row.path);
    });
  });
  return { sheets, report };
}

/**
 * What changed between the published rows and the new ones: page addresses to preview and
 * publish (new or changed rows), and page addresses to unpublish (gone). A changed region or
 * country row has no page, but its pages below don't change either (they don't show its name).
 * @param {Object[]} before The published sheet's rows (empty the first time)
 * @param {Object[]} after
 * @param {boolean} [all] Every page of `after`, changed or not (after a template change)
 * @returns {{publish: string[], unpublish: string[], added: string[], changed: string[],
 *   removed: string[]}}
 */
export function diffRows(before, after, all = false) {
  const old = new Map(before.map((row) => [row.path, row]));
  const now = new Map(after.map((row) => [row.path, row]));
  const same = (a, b) => COLUMNS.every((c) => text(a[c]) === text(b[c]));
  const added = after.filter((r) => !old.has(r.path)).map((r) => r.path);
  const changed = after
    .filter((r) => old.has(r.path) && !same(old.get(r.path), r))
    .map((r) => r.path);
  const removed = before.filter((r) => !now.has(r.path)).map((r) => r.path);
  const isPage = (path, map) => PAGE_TYPES.includes(map.get(path)?.type);
  const publish = (all ? after.map((r) => r.path) : [...added, ...changed])
    .filter((p) => isPage(p, now));
  const unpublish = removed.filter((p) => isPage(p, old));
  return {
    publish, unpublish, added, changed, removed,
  };
}

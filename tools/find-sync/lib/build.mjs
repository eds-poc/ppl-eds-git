/*
 * The find locations build: Content Fragments in, one sheet of rows per language out. No network:
 * the same functions run in the POC script (sync.mjs) and, later, in an App Builder action.
 *
 * The fragments (see ../README.md): one tree per region under the find folder
 * (`find/<region>/…`, location-* models), one fragment per location with the shared values and
 * every language's text and Show switch in its own fields. One folder per region, country, city
 * and airport holds that item's fragment; an airport folder also holds its lounges. Active off
 * hides an item in every language, a language's Show in that language; a hidden item hides
 * everything under it.
 */
import { fieldName, SHOW_FIELD } from './models.mjs';

// the levels, top down; a fragment's model name ends with one of them (find-region …)
export const LEVELS = ['region', 'country', 'city', 'airport', 'lounge'];
// the levels that have a page (JSON2HTML builds them from their rows)
export const PAGE_TYPES = ['city', 'airport', 'lounge'];
// the sheet's columns, in order
export const COLUMNS = [
  'type', 'path', 'parent', 'name', 'code', 'iataCode', 'cityCode', 'propertyCode', 'icon',
  'title', 'description', 'keywords', 'heading', 'image', 'schema', 'order', 'id',
];
// columns no page shows: a change to them alone doesn't republish a page (`id`: the fragment's
// ID, the name of its location tag, for the Property Filter block)
export const UNSHOWN_COLUMNS = ['id'];
const dirname = (path) => path.slice(0, path.lastIndexOf('/')) || '';
const basename = (path) => path.slice(path.lastIndexOf('/') + 1);
const text = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const isOff = (value) => value === false || /^(false|off|no|0)$/i.test(String(value ?? '').trim());

// the page image on city, airport and lounge pages (the SEO image's DAM path; empty: the find
// template's default image)
export const IMAGE_FIELD = 'seoImage';

/**
 * A DAM asset's Edge Delivery address: its file name lowercased, accents dropped, any other run
 * of characters a hyphen (as Edge Delivery names it; the folders and extension stay). The sheet
 * holds this (the template writes it); the asset is previewed and published by its DAM path.
 * @param {string} path e.g. /content/dam/ppl-eds/metadata/Meta_Image.jpg
 * @returns {string} e.g. /content/dam/ppl-eds/metadata/meta-image.jpg
 */
export function webPath(path) {
  const slash = path.lastIndexOf('/') + 1;
  const dot = path.lastIndexOf('.');
  const base = dot < slash ? path.slice(slash) : path.slice(slash, dot);
  const name = base.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${path.slice(0, slash)}${name}${dot < slash ? '' : path.slice(dot)}`;
}
// an SEO image path the find template can write as it is (in a URL and in JSON): no spaces,
// quotes, backslashes or angle brackets
const SAFE_IMAGE = /^\/content\/dam\/[^\s"\\<>]+$/;
// a lounge's page title without an SEO title (the language's loungeTitle, else this)
const LOUNGE_TITLE = '{name} | Plaza Premium Lounge';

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
 * The fragments keyed by their path below the find folder (e.g.
 * `/china-regions/mainland-china/beijing/beijing`). A fragment of another model (e.g. one of the
 * older find-* models) is an error, which stops the sync.
 * @param {Fragment[]} fragments
 * @param {{root: string, modelPrefix?: string}} settings languages.json
 * @returns {{items: Map<string, Fragment>, skipped: string[], errors: string[],
 *   regions: string[]}}
 */
export function byPath(fragments, settings) {
  const modelPrefix = settings.modelPrefix || 'location-';
  const items = new Map();
  const skipped = [];
  const errors = [];
  const prefix = `${settings.root.replace(/\/+$/, '')}/`;
  fragments.forEach((fragment) => {
    if (!fragment.path.startsWith(prefix) || !levelOf(fragment.model)) {
      skipped.push(fragment.path);
      return;
    }
    const model = slug(basename(String(fragment.model || '')));
    if (!model.startsWith(modelPrefix)) {
      errors.push(`${fragment.path}: needs a ${modelPrefix}* model, not ${model}`);
      return;
    }
    items.set(`/${fragment.path.slice(prefix.length)}`, fragment);
  });
  const regions = [...new Set([...items.keys()].map((key) => key.split('/')[1]))].sort();
  return {
    items, skipped, errors, regions,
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
 * The tree of items (see byPath): each item has its level, its folder (the folder that stands
 * for it in the address; a lounge's is its own key), its URL part, its parent and children.
 * Fragments in the wrong place (e.g. a city right under a region) are reported, not used.
 * @param {Map<string, Fragment>} items
 * @returns {{roots: Object[], problems: string[]}}
 */
export function buildTree(items) {
  const problems = [];
  const byFolder = new Map();
  const lounges = [];
  [...items.entries()].sort(([a], [b]) => a.localeCompare(b)).forEach(([key, fragment]) => {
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
 * An item's URL part: its pageName, else its folder's name (a lounge: its fragment's name).
 * @param {Object} item
 * @returns {string}
 */
export function urlPart(item) {
  return slug(item.fragment.fields.pageName) || slug(basename(item.folder));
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
 * The text part of a find page's JSON-LD (schema.org WebPage): name, description and headline as
 * JSON members, each followed by a comma, for the find template to put between its own `{` and
 * its url and image (the template's escaping is for HTML, so the JSON is escaped here; `<` too,
 * so no text can close the script). Empty values are left out.
 * @param {{title: string, description: string, heading: string}} row
 * @returns {string} e.g. `"name":"…","headline":"…",`
 */
export function schemaMembers(row) {
  return [['name', row.title], ['description', row.description], ['headline', row.heading]]
    .filter(([, value]) => text(value))
    .map(([key, value]) => `"${key}":${JSON.stringify(text(value)).replace(/</g, '\\u003c')},`)
    .join('');
}

/**
 * One language's rows: every item shown in that language, top down, regions first.
 * @param {Object[]} roots From buildTree
 * @param {{site: string, fields?: string, missing?: string, cityTitle?: string,
 *   airportTitle?: string, loungeTitle?: string}} language English has no `fields` suffix
 * @param {string} [findFolder] The address folder, `find`
 * @returns {{rows: Object<string, string>[], hidden: string[], fallbacks: string[],
 *   badImages: string[], images: Map<string, string>}} badImages: SEO images left out (see
 *   SAFE_IMAGE); images: each SEO image's Edge Delivery address (the rows' image) to its DAM path
 */
export function languageRows(roots, language, findFolder = 'find') {
  const rows = [];
  const hidden = [];
  const fallbacks = [];
  const badImages = [];
  const images = new Map();
  const visit = (item, parentRow, parentPath, cityCode) => {
    const { fields } = item.fragment;
    const path = `${parentPath}/${urlPart(item)}`;
    let show = !isOff(fields.active);
    const isEnglish = !language.fields;
    // this language's fields; none of its text filled in counts as untranslated
    const lang = languageFields(fields, language);
    if (show) show = !isOff(lang[SHOW_FIELD]);
    const untranslated = ['displayName', 'seoTitle', 'seoDescription', 'seoKeywords']
      .every((name) => !text(lang[name]));
    if (show && !isEnglish && untranslated) {
      if (language.missing === 'hide') show = false;
      else fallbacks.push(item.key);
    }
    if (!show) {
      hidden.push(item.key);
      return;
    }
    // text in this language, else the English (an empty field falls back by itself)
    const own = (name) => text(lang[name]) || text(fields[name]);
    // (shared values, below, come from the Details tab: codes, pageName, icon, order)
    // (an SEO title loses its " | Plaza Premium Lounge" style suffix when used as the name)
    const name = own('displayName') || own('seoTitle').replace(/\s+\|[^|]*$/, '')
      || text(fields.propertyCode) || urlPart(item);
    const row = {
      type: item.level,
      path,
      parent: parentRow ? parentRow.path : '',
      name,
      code: text(fields.regionCode || fields.countryCode),
      iataCode: item.level === 'airport' ? text(fields.iataCode).toUpperCase() : '',
      cityCode: '',
      propertyCode: item.level === 'lounge' ? text(fields.propertyCode).toUpperCase() : '',
      icon: item.level === 'city' ? text(fields.icon).replace(/^none$/i, '') : '',
      title: own('seoTitle'),
      description: own('seoDescription'),
      keywords: item.level === 'lounge' ? own('seoKeywords') : '',
      // the page's heading (og:heading): as the page's built title (city: "Lounges in {name}"),
      // else the name
      heading: name,
      // the picked SEO image only: the template has the default
      image: PAGE_TYPES.includes(item.level) ? text(fields[IMAGE_FIELD]) : '',
      schema: '',
      order: fields.order === undefined || fields.order === null || fields.order === '' ? '' : String(fields.order),
      id: text(item.fragment.id).toLowerCase(),
    };
    let ownCity = cityCode;
    if (item.level === 'city') {
      ownCity = text(fields.cityCode).toUpperCase();
      row.cityCode = ownCity;
      row.heading = fill(language.cityTitle, name) || name;
      row.title = row.title || row.heading;
    } else if (item.level === 'airport') {
      row.cityCode = cityCode;
      row.heading = fill(language.airportTitle, name) || name;
      row.title = row.title || row.heading;
    } else if (item.level === 'lounge') {
      // this language's own name when it has one (the sheet's name falls back to English)
      row.heading = text(lang.displayName) || text(lang.seoTitle).replace(/\s+\|[^|]*$/, '') || name;
      row.title = row.title || fill(language.loungeTitle || LOUNGE_TITLE, row.heading);
    } else row.heading = '';
    // an image path the template can't write as it is: left out (the page gets the default)
    if (row.image && !SAFE_IMAGE.test(row.image)) {
      badImages.push(`${item.key}: SEO image "${row.image}" has a space, quote, backslash or angle bracket; the default image is used. Rename the image (or pick another) and publish the fragment`);
      row.image = '';
    }
    // the row holds the image's Edge Delivery address (the DAM file meta_image.jpg answers as
    // meta-image.jpg); two DAM files with one address: the second is left out
    if (row.image) {
      const dam = row.image;
      row.image = webPath(dam);
      if (images.has(row.image) && images.get(row.image) !== dam) {
        badImages.push(`${item.key}: SEO image "${dam}" has the same Edge Delivery address as "${images.get(row.image)}" (${row.image}); the default image is used. Rename one of them`);
        row.image = '';
      } else images.set(row.image, dam);
    }
    if (PAGE_TYPES.includes(item.level)) row.schema = schemaMembers(row);
    rows.push(row);
    item.children.forEach((child) => visit(child, row, path, ownCity));
  };
  const top = `/${language.site}/${findFolder}`;
  roots.forEach((root) => visit(root, null, top, ''));
  return {
    rows, hidden, fallbacks, badImages, images,
  };
}

/**
 * Locations with the same address: the same pageName under the same parent (a pageName may
 * repeat under different parents, e.g. one lounge name at two airports). Such a pair would
 * share one page, so it is an error, whichever languages show them.
 * @param {Object[]} roots From buildTree
 * @param {string} root The find folder, to name the fragments
 * @returns {string[]}
 */
export function sameAddress(roots, root) {
  const errors = [];
  const visit = (items, parentAddress) => {
    const byPart = new Map();
    items.forEach((item) => {
      const address = `${parentAddress}/${urlPart(item)}`;
      if (byPart.has(address)) {
        errors.push(`pageName "${urlPart(item)}" is used twice under ${parentAddress || '/'}: ${root}${byPart.get(address).key} and ${root}${item.key}. Give one of them another pageName`);
      } else byPart.set(address, item);
      visit(item.children, address);
    });
  };
  visit(roots, '');
  return errors;
}

/**
 * Builds every language's rows from the fragments.
 * @param {Fragment[]} fragments
 * @param {{root: string, modelPrefix?: string, findFolder?: string, languages: Object[]}} settings
 *   From languages.json
 * @returns {{sheets: Map<string, Object[]>, report: Object, roots: Object[],
 *   images: Map<string, string>}} roots: the tree (buildTree), for the location tags; images:
 *   each SEO image's Edge Delivery address (as in the rows) to its DAM path, to publish it by
 */
export function buildSheets(fragments, settings) {
  const {
    items, skipped, errors, regions,
  } = byPath(fragments, settings);
  const { roots, problems } = buildTree(items);
  errors.push(...sameAddress(roots, settings.root));
  const sheets = new Map();
  const images = new Map();
  const report = {
    skipped, problems, errors, regions, languages: {},
  };
  settings.languages.forEach((language) => {
    const result = languageRows(roots, language, settings.findFolder);
    // (the same image is in every language: reported once)
    result.badImages.forEach((p) => { if (!problems.includes(p)) problems.push(p); });
    sheets.set(language.site, result.rows);
    result.images.forEach((dam, web) => images.set(web, dam));
    report.languages[language.site] = {
      rows: result.rows.length,
      pages: result.rows.filter((r) => PAGE_TYPES.includes(r.type)).length,
      hidden: result.hidden,
      fallbacks: result.fallbacks,
      // pages with no description (the SEO description empty in this language and in English):
      // reported, so authors can fill it in; nothing else fills it
      noDescription: result.rows
        .filter((r) => PAGE_TYPES.includes(r.type) && !text(r.description)).map((r) => r.path),
    };
  });
  return {
    sheets, report, roots, images,
  };
}

/**
 * The page images to check before the pages are published: each SEO image in use. A page's
 * preview downloads its image from the live site (templates/find.html), so they must be live
 * first. (The default image is the template's alone: it is published once, by hand.) An image
 * already in a published sheet was published then; `all` checks them all (e.g. after an image
 * file was replaced).
 * @param {{rows: Object[], before: Object[]}[]} plans Per language: the new and published rows
 * @param {boolean} [all]
 * @returns {{used: string[], check: string[]}} Edge Delivery addresses (buildSheets' images
 *   has the DAM path each is published by)
 */
export function pageImages(plans, all = false) {
  const used = new Set();
  const known = new Set();
  plans.forEach(({ rows, before }) => {
    rows.forEach((r) => { if (text(r.image)) used.add(text(r.image)); });
    before.forEach((r) => { if (text(r.image)) known.add(text(r.image)); });
  });
  return { used: [...used], check: [...used].filter((image) => all || !known.has(image)) };
}

/**
 * Whether two sheets are the same: the same rows in the same order, every column (the id too).
 * A sheet that is already like this needs no write and no publish.
 * @param {Object[]} a
 * @param {Object[]} b
 * @returns {boolean}
 */
export function sameRows(a, b) {
  return a.length === b.length
    && a.every((row, i) => COLUMNS.every((c) => text(row[c]) === text(b[i][c])));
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
  // (the `id` column is for the Property Filter block's location tags: no page shows it)
  const same = (a, b) => COLUMNS.filter((c) => !UNSHOWN_COLUMNS.includes(c))
    .every((c) => text(a[c]) === text(b[c]));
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

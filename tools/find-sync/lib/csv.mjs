/*
 * Locations as a CSV sheet (one row per location, see ../README.md "Locations from a CSV"):
 * reading and checking it, and turning rows into seed items and back. No network.
 *
 * Columns: where the location sits (region, country, city, airport, lounge: the last one filled
 * in is its level), its Details (code, page name, icon, order, active, seo image), then per
 * language
 * "<site> show", "<site> name", "<site> seo title", "<site> seo description",
 * "<site> seo keywords".
 */
import { fieldName, SHOW_FIELD } from './models.mjs';
import { LEVELS, levelOf } from './build.mjs';

// the code column's field on each level
export const CODE_FIELDS = {
  region: 'regionCode', country: 'countryCode', city: 'cityCode', airport: 'iataCode', lounge: 'propertyCode',
};
const SHARED_COLUMNS = ['code', 'page name', 'icon', 'order', 'active', 'seo image'];
// columns a CSV may leave out (older files): their cells count as empty
const OPTIONAL_COLUMNS = ['page name', 'seo image'];
// optional columns whose field a CSV without the column leaves as it is on Author (instead of
// clearing it): the column and the field it fills
export const KEPT_COLUMNS = [['seo image', 'seoImage']];
// the levels with a page (and so an SEO image)
const PAGE_LEVELS = ['city', 'airport', 'lounge'];
// an SEO image: an image in the site's DAM folder
const DAM_IMAGE = /^\/content\/dam\/ppl-eds\/\S+\.(jpe?g|png|gif|webp)$/i;
// a language's columns and the text field each fills
const TEXT_COLUMNS = [
  ['name', 'displayName'], ['seo title', 'seoTitle'], ['seo description', 'seoDescription'], ['seo keywords', 'seoKeywords'],
];
const ICONS = ['none', 'railway-lounge', 'airport-dining'];
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const YES = /^(yes|y|true)$/i;
const NO = /^(no|n|false)$/i;
const english = (settings) => settings.languages.find((l) => !l.fields);

/**
 * The template's header row, in order.
 * @param {{languages: Object[]}} settings languages.json
 * @returns {string[]}
 */
export function csvColumns(settings) {
  return [...LEVELS, ...SHARED_COLUMNS, ...settings.languages.flatMap((l) => [
    `${l.site} show`, ...TEXT_COLUMNS.map(([c]) => `${l.site} ${c}`),
  ])];
}

/**
 * Reads CSV text (RFC 4180: quoted fields with commas, quotes and line breaks; CRLF or LF; an
 * Excel byte-order mark) into rows of cells.
 * @param {string} input
 * @returns {string[][]}
 */
export function parseCsv(input) {
  const s = input.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  // blank lines (e.g. at the end) are not rows
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/**
 * Writes rows of cells as CSV (quoted where needed, CRLF, with a byte-order mark so Excel reads
 * it as UTF-8).
 * @param {string[][]} rows
 * @returns {string}
 */
export function toCsv(rows) {
  const quote = (v) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${rows.map((r) => r.map(quote).join(',')).join('\r\n')}\r\n`;
}

/**
 * Decodes a CSV file's bytes as UTF-8, or throws if they aren't UTF-8 (e.g. saved by Excel as
 * plain "CSV", which garbles Chinese and Japanese).
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function decodeCsv(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('The file is not UTF-8. In Excel, save it with File → Save As → "CSV UTF-8 (Comma delimited)".');
  }
}

/**
 * A location's address (its folders; a lounge's key): how rows find their parent.
 * @param {{level: string, key: string}} item
 * @returns {string}
 */
export const addressOf = (item) => (item.level === 'lounge' ? item.key : item.key.slice(0, item.key.lastIndexOf('/')));

/**
 * Checks CSV rows and turns them into seed items (see seed.mjs). Problems are listed with their
 * row number (the header is row 1); with any problem, no items are returned.
 * @param {string[][]} rows Header row first
 * @param {Object} settings languages.json
 * @param {{known?: Set<string>}} [options] known: the addresses of locations already on Author
 *   (an update-only import): a row's parent may be one of them instead of a row
 * @returns {{items: Object[], problems: string[]}}
 */
export function csvToItems(rows, settings, { known = new Set() } = {}) {
  const problems = [];
  const columns = csvColumns(settings);
  const header = (rows[0] || []).map((h) => h.trim().toLowerCase());
  const missing = columns.filter((c) => !header.includes(c) && !OPTIONAL_COLUMNS.includes(c));
  const unknown = header.filter((h) => h && !columns.includes(h));
  if (missing.length) problems.push(`Row 1: missing columns: ${missing.join(', ')}`);
  if (unknown.length) problems.push(`Row 1: unknown columns: ${unknown.join(', ')}`);
  if (problems.length) return { items: [], problems };
  const items = [];
  const byAddress = new Map();
  const byPage = new Map();
  rows.slice(1).forEach((cells, i) => {
    const n = i + 2;
    const get = (c) => String(cells[header.indexOf(c)] ?? '').trim();
    const bad = (m) => problems.push(`Row ${n}: ${m}`);
    const yesNo = (c) => {
      const v = get(c);
      if (!v || YES.test(v)) return true;
      if (NO.test(v)) return false;
      bad(`"${c}" must be yes, no or empty, not "${v}"`);
      return true;
    };
    // where it sits: the filled place columns, with no gap
    const place = LEVELS.map(get);
    const depth = place.reduce((d, v, j) => (v ? j + 1 : d), 0);
    if (!depth) {
      bad('no region, country, city, airport or lounge filled in');
      return;
    }
    const gap = LEVELS.slice(0, depth).filter((l, j) => !place[j]);
    if (gap.length) bad(`${gap.join(', ')} empty, but a later column is filled in`);
    place.slice(0, depth).forEach((v, j) => {
      if (v && !NAME.test(v)) bad(`${LEVELS[j]} "${v}": use lower-case letters, digits and hyphens only`);
    });
    const level = LEVELS[depth - 1];
    const parts = place.slice(0, depth);
    const address = parts.join('/');
    if (byAddress.has(address)) bad(`${address} is also on row ${byAddress.get(address).row}`);
    // a lounge named like its airport would need the airport fragment's place
    if (level === 'lounge' && parts[3] === parts[4]) bad(`lounge "${parts[4]}" has its airport's name: pick another`);
    // shared values
    const shared = {};
    const code = get('code');
    if (code) shared[CODE_FIELDS[level]] = code;
    else bad(`code (the ${CODE_FIELDS[level].replace(/Code$/, '')} code) is empty`);
    // the page address part: the page name, else the place value (also the folder name)
    const pageName = get('page name');
    if (pageName && !NAME.test(pageName)) bad(`page name "${pageName}": use lower-case letters, digits and hyphens only`);
    shared.pageName = pageName || parts[depth - 1];
    const icon = get('icon').toLowerCase();
    if (icon && level !== 'city') bad('icon is only for city rows');
    else if (icon && !ICONS.includes(icon)) bad(`icon "${icon}" must be one of ${ICONS.join(', ')}`);
    else if (level === 'city') shared.icon = icon || 'none';
    const order = get('order');
    if (order && !Number.isFinite(Number(order))) bad(`order "${order}" is not a number`);
    else if (order) shared.order = Number(order);
    const image = get('seo image');
    if (image && !PAGE_LEVELS.includes(level)) bad('seo image is only for city, airport and lounge rows');
    else if (image && !DAM_IMAGE.test(image)) bad(`seo image "${image}" must be an image path in AEM Assets, e.g. /content/dam/ppl-eds/metadata/beijing.jpg`);
    else if (image) shared.seoImage = image;
    const item = {
      level, key: level === 'lounge' ? address : `${address}/${parts[depth - 1]}`, shared, text: {}, row: n,
    };
    // a column the file hasn't got: its field stays as it is on Author
    const keep = KEPT_COLUMNS.filter(([c]) => !header.includes(c)).map(([, f]) => f);
    if (keep.length) item.keep = keep;
    if (!yesNo('active')) item.active = false;
    settings.languages.forEach((language) => {
      if (!yesNo(`${language.site} show`)) item.show = { ...item.show, [language.seedKey]: false };
      const text = {};
      TEXT_COLUMNS.forEach(([c, name]) => {
        const v = get(`${language.site} ${c}`);
        if (!v) return;
        if ((name === 'seoTitle' || name === 'seoDescription') && (level === 'region' || level === 'country')) {
          bad(`"${language.site} ${c}" is only for city, airport and lounge rows`);
        } else if (name === 'seoKeywords' && level !== 'lounge') {
          bad(`"${language.site} ${c}" is only for lounge rows`);
        } else text[name] = v;
      });
      if (Object.keys(text).length) item.text[language.seedKey] = text;
    });
    if (level !== 'lounge' && !item.text[english(settings).seedKey]?.displayName) {
      bad(`"${english(settings).site} name" is empty`);
    }
    // two pages under one parent can't have the same address
    const parentAddress = parts.slice(0, -1).join('/');
    const page = `${parentAddress}|${shared.pageName}`;
    if (byPage.has(page)) bad(`page name "${shared.pageName}" is also on row ${byPage.get(page)}, under the same parent`);
    byPage.set(page, n);
    byAddress.set(address, item);
    items.push(item);
  });
  // every location needs its parent's row
  items.forEach((item) => {
    const address = addressOf(item);
    const parent = address.includes('/') ? address.slice(0, address.lastIndexOf('/')) : '';
    if (parent && !byAddress.has(parent) && !known.has(parent)) {
      problems.push(`Row ${item.row}: no row for its ${LEVELS[LEVELS.indexOf(item.level) - 1]} (${parent})`);
    }
  });
  if (problems.length) return { items: [], problems };
  return { items: items.map(({ row, ...item }) => item), problems };
}

/**
 * Seed items as CSV rows (header first), parents before children.
 * @param {Object[]} items
 * @param {Object} settings languages.json
 * @returns {string[][]}
 */
export function itemsToCsv(items, settings) {
  const columns = csvColumns(settings);
  const placeOf = (item) => {
    const parts = item.key.split('/');
    return item.level === 'lounge' ? parts : parts.slice(0, -1);
  };
  const sorted = [...items].sort((a, b) => {
    const pa = placeOf(a).join('/');
    const pb = placeOf(b).join('/');
    return pa.localeCompare(pb);
  });
  const rows = sorted.map((item) => {
    const place = placeOf(item);
    const cell = {};
    LEVELS.forEach((level, j) => { cell[level] = place[j] || ''; });
    cell.code = item.shared[CODE_FIELDS[item.level]] || '';
    cell['page name'] = item.shared.pageName || '';
    cell.icon = item.level === 'city' ? (item.shared.icon || 'none') : '';
    cell.order = item.shared.order ?? '';
    cell.active = item.active === false ? 'no' : 'yes';
    cell['seo image'] = item.shared.seoImage || '';
    settings.languages.forEach((language) => {
      const text = item.text[language.seedKey] || {};
      cell[`${language.site} show`] = item.show?.[language.seedKey] === false ? 'no' : 'yes';
      TEXT_COLUMNS.forEach(([c, name]) => { cell[`${language.site} ${c}`] = text[name] || ''; });
    });
    return columns.map((c) => String(cell[c] ?? ''));
  });
  return [columns, ...rows];
}

/**
 * The fields of columns a CSV hasn't got (an item's `keep`, e.g. seoImage from an older file):
 * taken from the location on Author, so the import leaves them as they are.
 * @param {Object[]} items Seed items (csvToItems or mergeItems)
 * @param {Object[]} current From fragmentsToItems
 * @returns {Object[]} The items, without `keep`
 */
export function keepFields(items, current) {
  const byKey = new Map(current.map((item) => [item.key, item]));
  return items.map(({ keep, ...item }) => {
    const found = byKey.get(item.key);
    if (!keep || !found) return item;
    const shared = { ...item.shared };
    keep.forEach((name) => {
      if (found.shared[name] !== undefined) shared[name] = found.shared[name];
      else delete shared[name];
    });
    return { ...item, shared };
  });
}

/**
 * For an update-only import: the locations on Author with the CSV's rows laid over them (a row
 * replaces the location at its place, a new place is added). Nothing on Author is left out, so
 * nothing is deleted.
 * @param {Object[]} current From fragmentsToItems
 * @param {Object[]} rows From csvToItems
 * @returns {Object[]} Seed items, the locations on Author first (in their order), then new ones
 */
export function mergeItems(current, rows) {
  const byKey = new Map(rows.map((item) => [item.key, item]));
  const merged = current.map(({ fragment, ...item }) => byKey.get(item.key) || item);
  const onAuthor = new Set(current.map((item) => item.key));
  return keepFields([...merged, ...rows.filter((item) => !onAuthor.has(item.key))], current);
}

/**
 * Fragments (as the build reads them) as seed items: the inverse of seed.mjs fragmentValues.
 * The key comes from the folders (a country fragment's own name, e.g. hong-kong-country, is
 * ignored).
 * @param {{path: string, model: string, fields: Object}[]} fragments
 * @param {Object} settings languages.json
 * @returns {Object[]} items, each with `fragment` (the fragment it came from)
 */
export function fragmentsToItems(fragments, settings) {
  const prefix = `${settings.root}/`;
  const text = (v) => (v === undefined || v === null ? '' : String(v).trim());
  return fragments.filter((f) => f.path.startsWith(prefix) && levelOf(f.model)).map((fragment) => {
    const level = levelOf(fragment.model);
    const { fields } = fragment;
    const rest = fragment.path.slice(prefix.length);
    const folder = rest.slice(0, rest.lastIndexOf('/'));
    const key = level === 'lounge' ? rest : `${folder}/${folder.split('/').pop()}`;
    const shared = {};
    const code = text(fields[CODE_FIELDS[level]]);
    if (code) shared[CODE_FIELDS[level]] = code;
    if (text(fields.pageName)) shared.pageName = text(fields.pageName);
    if (level === 'city') shared.icon = text(fields.icon) || 'none';
    if (text(fields.order)) shared.order = Number(fields.order);
    if (text(fields.seoImage)) shared.seoImage = text(fields.seoImage);
    const item = {
      level, key, shared, text: {}, fragment,
    };
    const off = (v) => v === false || /^(false|no|off|0)$/i.test(text(v));
    if (off(fields.active)) item.active = false;
    settings.languages.forEach((language) => {
      const suffix = language.fields || '';
      if (off(fields[fieldName(SHOW_FIELD, suffix)])) {
        item.show = { ...item.show, [language.seedKey]: false };
      }
      const own = {};
      TEXT_COLUMNS.forEach(([, name]) => {
        const v = text(fields[fieldName(name, suffix)]);
        if (v) own[name] = v;
      });
      if (Object.keys(own).length) item.text[language.seedKey] = own;
    });
    return item;
  });
}

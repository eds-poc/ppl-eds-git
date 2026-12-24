/*
 * The find locations sheet of a language: `/data/find-locations-<site>` (read as `.json`), written
 * by the find sync from the location Content Fragments (tools/find-sync/README.md). One row an
 * item shown in that language: `type` (region, country, city, airport, lounge), `path` (its page
 * address; regions and countries have no page), `parent` (the parent's path), `name`, the codes
 * (`code`, `cityCode`, `iataCode`, `propertyCode`), `icon` (a city's badge: railway-lounge,
 * airport-dining) and `order`.
 *
 * Used by the header (the Locations menu) and the lounge index (lounge page links). Read once a
 * page per sheet; a sheet that's missing or can't be read gives no rows (callers fall back).
 */
import { DEFAULT_SITE, getSiteFolder } from './i18n.js';
import { fetchJson } from './utility.js';

const TIMEOUT_MS = 5000;
export const FIND_SHEET_PREFIX = '/data/find-locations-';
const LEVELS = ['region', 'country', 'city', 'airport', 'lounge'];
const pending = new Map();

/**
 * The sheet path of a language site (`/data/find-locations-en-uk`), without `.json`.
 * @param {string} [site] e.g. zh-cn; the page's own by default
 * @returns {string}
 */
export function findSheetPath(site = getSiteFolder() || DEFAULT_SITE) {
  return `${FIND_SHEET_PREFIX}${site}`;
}

/**
 * The language site a link to a find sheet names (`/data/find-locations-zh-cn` → zh-cn; also an
 * Author link, `/content/ppl-eds-git/data/find-locations-zh-cn.html`), or ''.
 * @param {string} href
 * @returns {string}
 */
export function findSheetSite(href) {
  const match = String(href || '').match(/\/data\/find-locations-([a-z]{2}-[a-z]{2})(?:\.(?:json|html))?(?:[?#]|$)/i);
  return match ? match[1].toLowerCase() : '';
}

/**
 * The rows of a find sheet (an empty list when it's missing or can't be read).
 * @param {string} [path] e.g. /data/find-locations-en-uk; the page's language by default
 * @returns {Promise<Object<string, string>[]>}
 */
export function readFindLocations(path = findSheetPath()) {
  if (!pending.has(path)) {
    pending.set(path, fetchJson(`${path}.json?limit=10000`, TIMEOUT_MS)
      .then((json) => (Array.isArray(json?.data) ? json.data : []))
      .then((rows) => rows
        .map((row) => ({ ...row, type: String(row.type || '').trim().toLowerCase() }))
        .filter((row) => LEVELS.includes(row.type) && row.path))
      .catch(() => []));
  }
  return pending.get(path);
}

/**
 * The rows as a tree: regions, each with `children` (countries, cities, airports, lounges), in
 * the sheet's `order` (lower first; without one, by name in the page's language), down to `levels`
 * (3: region, country, city). Rows whose parent isn't in the sheet are left out.
 * @param {Object<string, string>[]} rows
 * @param {number} [levels]
 * @returns {Object[]}
 */
export function findLocationTree(rows, levels = 3) {
  const max = Math.min(Math.max(Number(levels) || 3, 1), LEVELS.length);
  const nodes = new Map(rows.filter((r) => LEVELS.indexOf(r.type) < max)
    .map((r) => [r.path, { ...r, children: [] }]));
  const roots = [];
  nodes.forEach((node) => {
    if (!node.parent) {
      if (node.type === 'region') roots.push(node);
      return;
    }
    nodes.get(node.parent)?.children.push(node);
  });
  const rank = (node) => (node.order === '' || node.order === undefined || Number.isNaN(Number(node.order))
    ? Number.POSITIVE_INFINITY : Number(node.order));
  const collator = new Intl.Collator(document.documentElement.lang || undefined);
  const sort = (list) => {
    list.sort((a, b) => rank(a) - rank(b) || collator.compare(a.name || '', b.name || ''));
    list.forEach((node) => sort(node.children));
    return list;
  };
  return sort(roots);
}

/*
 * The lounge index: each lounge's own page, by property code. Read from two sheets:
 * - first the lounge rows of the page language's find sheet (`/data/find-locations-<site>`,
 *   written by the find sync from the location Content Fragments, see scripts/find-locations.js):
 *   `propertyCode` and `path`;
 * - then one sheet for the site, `/lounge-index` (read as `/lounge-index.json`): `propertycode`
 *   (e.g. PRPRTY816) and `pagename` (or `pageName`), its page's path without a language folder
 *   (e.g. /finds/china-regions/hong-kong/hong-kong/hong-kong-international-airport/
 *   departures-near-gate-one). A sheet from before, with the path in `url` (or `path`), still
 *   works.
 *
 * Every language uses that path in its own folder (the lounge pages have the same names in every
 * language): on an /en-uk/ page the lounge links to /en-uk/finds/…, on a /pt-br/ page to
 * /pt-br/finds/…. (A path written with a language folder, or a full address, works too: its
 * folder is replaced by the page's own.)
 *
 * Read once a page, on first use. A sheet that's missing or can't be read adds nothing (lounges
 * without a page link to the lounge template page).
 */
import { DEFAULT_SITE, SITES, getSiteFolder } from './i18n.js';
import { fetchJson } from './utility.js';
import { readFindLocations } from './find-locations.js';

const TIMEOUT_MS = 8000;
export const LOUNGE_INDEX_PATH = '/lounge-index.json';
let pending = null;

/**
 * A page's path without its language folder, as compared: lower case, without a trailing slash
 * or `.html` (`/en-uk/finds/…/departures-near-gate-one` → `/finds/…/departures-near-gate-one`).
 * A full address gives its path.
 * @param {string} value
 * @returns {string} '' for a value that isn't a path from the site root
 */
function toKey(value) {
  let path = String(value || '').trim();
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      return '';
    }
  }
  if (!path.startsWith('/')) return '';
  path = path.toLowerCase()
    .replace(/\.html$/, '')
    .replace(/\/+$/, '');
  const [first, ...rest] = path.split('/').filter(Boolean);
  return first in SITES ? `/${rest.join('/')}` : path;
}

/**
 * The lounge index (see above): lounge page paths (without their language folder) by property
 * code, and property codes by page path. Rows without a page path or a property code (letters and
 * digits) are left out; a code or a path listed twice keeps its first row.
 * @returns {Promise<{byCode: Map<string, string>, byPath: Map<string, string>}>}
 */
export function readLoungeIndex() {
  if (!pending) {
    pending = Promise.all([
      readFindLocations(),
      fetchJson(LOUNGE_INDEX_PATH, TIMEOUT_MS).catch(() => ({ data: [] })),
    ])
      .then(([findRows, json]) => {
        const byCode = new Map();
        const byPath = new Map();
        // the find sheet's lounges first (their pages are built from it), then /lounge-index
        const lounges = findRows.filter((row) => row.type === 'lounge')
          .map((row) => ({ pagename: row.path, propertycode: row.propertyCode }));
        [...lounges, ...(Array.isArray(json?.data) ? json.data : [])].forEach((row) => {
          const key = toKey(row.pagename || row.pageName || row.url || row.path);
          const code = String(row.propertycode || row['property-code'] || '').trim().toUpperCase();
          if (!key || key === '/' || !/^[A-Z0-9]+$/.test(code)) return;
          if (!byCode.has(code)) byCode.set(code, key);
          if (!byPath.has(key)) byPath.set(key, code);
        });
        return { byCode, byPath };
      })
      // (no index: the lounges link to the template page)
      .catch(() => ({ byCode: new Map(), byPath: new Map() }));
  }
  return pending;
}

/**
 * A lounge's own page in the current language folder (e.g. /pt-br/finds/…), or '' when the index
 * has none.
 * @param {{byCode: Map<string, string>}} index See readLoungeIndex
 * @param {string} code
 * @returns {string}
 */
export function loungePagePath(index, code) {
  const key = index?.byCode.get(String(code || '').toUpperCase());
  return key ? `/${getSiteFolder() || DEFAULT_SITE}${key}` : '';
}

/**
 * The property code the index gives a page (the current page by default, in any language folder),
 * or ''.
 * @param {string} [path]
 * @returns {Promise<string>}
 */
export async function loungeCodeForPath(path = window.location.pathname) {
  const { byPath } = await readLoungeIndex();
  return byPath.get(toKey(path)) || '';
}

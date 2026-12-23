/*
 * Page Resolver: which language a live page is in, the EDS page it becomes and the English EDS
 * page it takes its structure from. Nothing is guessed: a relationship that can't be shown is an
 * issue (the page isn't imported).
 */
import { LANGUAGES, REFERENCE_LANGUAGE } from './config.js';
import PAGE_TYPES from './page-types.js';

/**
 * A path as EDS names pages: lower case, no `.html`, no trailing slash, and characters EDS doesn't
 * keep (e.g. `_`) as `-`.
 * @param {string} path
 * @returns {string}
 */
export function toEdsPath(path) {
  return path
    .replace(/\.html?$/i, '')
    .replace(/\/+$/, '')
    .split('/')
    .map((part) => part.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-')
      .replace(/^-|-$/g, ''))
    .join('/') || '/';
}

const FOLDER = /\/\*$/;
const english = (path) => toEdsPath(`/${LANGUAGES[REFERENCE_LANGUAGE].folder}${path}`);

/**
 * A page's path in the English folder ('' for an address of no site language).
 * @param {string} liveUrl
 * @returns {string} e.g. /en-uk/about-us
 */
export function samePath(liveUrl) {
  const [first = '', ...parts] = new URL(liveUrl).pathname.split('/').filter(Boolean);
  if (!Object.values(LANGUAGES).some(({ folder }) => folder === first.toLowerCase())) return '';
  return english(`/${parts.join('/')}`);
}

/**
 * A page's type, by its address (page-types.js), or null.
 * @param {string} liveUrl
 * @returns {{ name: string, type: Object }|null}
 */
export function pageType(liveUrl) {
  const path = samePath(liveUrl);
  const [best] = Object.entries(PAGE_TYPES)
    .flatMap(([name, type]) => [].concat(type.url).map((url) => ({ name, type, url })))
    .filter(({ url }) => path && (FOLDER.test(url)
      ? path.startsWith(`${english(url.replace(FOLDER, ''))}/`) : path === english(url)))
    .sort((a, b) => FOLDER.test(a.url) - FOLDER.test(b.url) || b.url.length - a.url.length);
  return best ? { name: best.name, type: best.type } : null;
}

/**
 * The English EDS page a page's type names for this very page ('' for none).
 * @param {string} liveUrl
 * @returns {string}
 */
export function mappedPage(liveUrl) {
  const path = samePath(liveUrl);
  const line = Object.entries(pageType(liveUrl)?.type.pages || {})
    .find(([live]) => english(live) === path);
  return line ? english(line[1]) : '';
}

/**
 * The reference a page's type has for pages without an English page of their own, or null.
 * @param {string} liveUrl
 * @returns {{ path: string, isFolder: boolean }|null}
 */
export function typeReference(liveUrl) {
  const { reference } = pageType(liveUrl)?.type || {};
  if (!reference) return null;
  return { path: english(reference.replace(FOLDER, '')), isFolder: FOLDER.test(reference) };
}

/**
 * What a page's type expects on the live page and isn't there.
 * @param {Object} type
 * @param {Element} root The live content
 * @returns {string[]}
 */
export const missingParts = (type, root) => type.livePage
  .filter((selector) => !root.querySelector(selector));

/**
 * The English EDS page a page takes its structure from ('' for an address of no site language):
 * its type's for it, else the one of the same path.
 * @param {string} liveUrl
 * @returns {string} e.g. /en-uk/about-us
 */
export function englishPath(liveUrl) {
  return mappedPage(liveUrl) || samePath(liveUrl);
}

/**
 * The live page's language and paths.
 * @param {string} liveUrl The live page's address (the importer's original URL)
 * @param {Document} document The live page as the importer loaded it
 * @returns {{ language: string, folder: string, rest: string, edsPath: string,
 *   referencePath: string, remarks: string[], issues: string[] }}
 */
export function resolvePage(liveUrl, document) {
  const remarks = [];
  const issues = [];
  const url = new URL(liveUrl);
  const [first = '', ...parts] = url.pathname.split('/').filter(Boolean);
  const language = Object.keys(LANGUAGES)
    .find((key) => LANGUAGES[key].folder === first.toLowerCase());
  const result = {
    language: language || first, folder: first, rest: '', edsPath: '', referencePath: '', remarks, issues,
  };
  if (!language) {
    issues.push(`"${first}" isn't one of the site's languages (${Object.keys(LANGUAGES).join(', ')})`);
    return result;
  }
  const rest = `/${parts.join('/')}`;
  result.rest = rest;
  result.edsPath = toEdsPath(`/${LANGUAGES[language].folder}${rest}`);
  if (result.edsPath !== `/${first}${rest}`.replace(/\/+$/, '')) {
    remarks.push(`URL change: /${first}${rest} → ${result.edsPath} (EDS page names are lower case, with - for other characters)`);
  }
  result.referencePath = englishPath(liveUrl);

  // the live page must be that page, in that language: the live site answers a missing page with
  // a 404 page, or with the language's home page at the same address (e.g. /pt-br/about-us)
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  const canonicalPath = canonical ? new URL(canonical, url).pathname.replace(/\/+$/, '') : '';
  const title = document.title || '';
  if (/404|not found|不存在/i.test(title) || /不存在/.test(document.querySelector('h1')?.textContent || '')) {
    issues.push(`the live page is a "not found" page (title "${title}")`);
  } else if (canonicalPath && canonicalPath.toLowerCase() !== url.pathname.replace(/\/+$/, '').toLowerCase()) {
    issues.push(`the live page's canonical is ${canonicalPath}, not ${url.pathname}: the live site shows another page here (e.g. the home page for a page that doesn't exist in this language)`);
  }
  const htmlLang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
  if (htmlLang && !LANGUAGES[language].htmlLang.includes(htmlLang)) {
    issues.push(`the live page is in "${htmlLang}", not ${language}`);
  }
  return result;
}

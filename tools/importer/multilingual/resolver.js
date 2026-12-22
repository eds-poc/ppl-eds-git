/*
 * Page Resolver: which language a live page is in, the EDS page it becomes and the English EDS
 * page it takes its structure from. Nothing is guessed: a relationship that can't be shown is an
 * issue (the page isn't imported).
 */
import { LANGUAGES, PAGE_MAP, REFERENCE_LANGUAGE } from './config.js';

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

/**
 * The English EDS page a page takes its structure from ('' for an address of no site language).
 * @param {string} liveUrl
 * @returns {string} e.g. /en-uk/about-us
 */
export function englishPath(liveUrl) {
  const [first = '', ...parts] = new URL(liveUrl).pathname.split('/').filter(Boolean);
  if (!Object.values(LANGUAGES).some(({ folder }) => folder === first.toLowerCase())) return '';
  const rest = `/${parts.join('/')}`;
  return toEdsPath(`/${LANGUAGES[REFERENCE_LANGUAGE].folder}${PAGE_MAP[rest.replace(/\/+$/, '')] || rest}`);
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
  const mapped = PAGE_MAP[rest.replace(/\/+$/, '')];
  result.referencePath = englishPath(liveUrl);
  if (mapped) remarks.push(`English reference from the page map: ${result.referencePath}`);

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

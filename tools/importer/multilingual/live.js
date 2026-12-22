/*
 * The live pages: cleaning a live document down to its content, its links and images, and reading
 * further live pages (a dropdown's other options, e.g. ?faqId=158) through the AEM Importer's own
 * proxy, as the importer reads the page itself (the live site blocks other requests).
 */
import {
  LANGUAGES, LIVE_CHROME, LIVE_ORIGIN, MODAL_LINKS,
} from './config.js';

/**
 * The address the importer's proxy serves a live page at (`aem import`: the importer's own server,
 * `/<path>?host=<live origin>`).
 * @param {string} liveUrl
 * @returns {string}
 */
export function proxyUrl(liveUrl) {
  const live = new URL(liveUrl);
  const url = new URL(`${live.pathname}${live.search}`, window.location.origin);
  url.searchParams.set('host', live.origin);
  return url.href;
}

const pages = new Map();

/**
 * Another live page, as a document (read once per import run).
 * @param {string} liveUrl
 * @returns {Promise<Document>}
 */
export async function fetchLiveDocument(liveUrl) {
  if (!pages.has(liveUrl)) {
    pages.set(liveUrl, (async () => {
      const response = await fetch(proxyUrl(liveUrl));
      if (!response.ok) throw new Error(`${liveUrl}: HTTP ${response.status}`);
      return new DOMParser().parseFromString(await response.text(), 'text/html');
    })());
  }
  return pages.get(liveUrl);
}

/**
 * The live page's content area, without the site's header, footer and widgets.
 * @param {Document} document
 * @returns {HTMLElement}
 */
export function liveContent(document) {
  const root = document.querySelector('.contentWrapper') || document.body;
  root.querySelectorAll(LIVE_CHROME.join(',')).forEach((n) => n.remove());
  return root;
}

/**
 * Makes a live fragment EDS-ready, in place, by the English pages' conventions (config.js):
 * site links relative and in the page's language folder, the booking pop-up as #book-now, no
 * <strong>, target, classes, styles or data attributes. Images keep their live address (the
 * importer downloads them).
 * @param {Element} fragment
 * @param {{ folder: string, liveUrl: string, remarks: string[] }} context
 * @returns {Element} the fragment
 */
export function cleanFragment(fragment, { folder, liveUrl, remarks }) {
  const folders = Object.values(LANGUAGES).map((l) => l.folder);
  fragment.querySelectorAll('a').forEach((a) => {
    const before = a.getAttribute('href') || '';
    let href = before;
    const modal = a.getAttribute('data-bs-target');
    if ((!href || href === '#') && modal && MODAL_LINKS[modal]) href = MODAL_LINKS[modal];
    else if (href && !href.startsWith('#') && !/^(mailto|tel):/i.test(href)) {
      const url = new URL(href, liveUrl);
      if (url.origin === new URL(LIVE_ORIGIN).origin) {
        let path = url.pathname.replace(/\/+$/, '') || '/';
        const first = path.split('/')[1] || '';
        if (!folders.includes(first)) path = `/${folder}${path === '/' ? '' : path}`;
        // (kept as the live page has it, but worth a look)
        else if (first !== folder) remarks.push(`Link to another language, as on the live page: ${path} ("${a.textContent.trim()}")`);
        href = `${path}${url.search}${url.hash}`;
      } else href = url.href;
    }
    if (href !== before) remarks.push(`Link: ${before || '(empty)'}${modal ? ` [${modal}]` : ''} → ${href}`);
    a.setAttribute('href', href);
    [...a.attributes].forEach(({ name }) => { if (name !== 'href') a.removeAttribute(name); });
    a.querySelectorAll('strong, b').forEach((s) => s.replaceWith(...s.childNodes));
  });
  fragment.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('data-src') || img.getAttribute('src') || '';
    if (src) img.setAttribute('src', new URL(src, liveUrl).href);
    [...img.attributes].forEach(({ name }) => { if (!['src', 'alt'].includes(name)) img.removeAttribute(name); });
  });
  fragment.querySelectorAll('*').forEach((n) => {
    if (n.tagName === 'A' || n.tagName === 'IMG') return;
    [...n.attributes].forEach(({ name }) => n.removeAttribute(name));
  });
  return fragment;
}

/**
 * The text of a node, its spaces collapsed.
 * @param {Node} node
 * @returns {string}
 */
export function text(node) {
  return (node?.textContent || '').replace(/\s+/g, ' ').trim();
}

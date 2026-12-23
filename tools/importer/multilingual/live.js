/*
 * The live pages: cleaning a live document down to its content, its links and images, and reading
 * further live pages (a dropdown's other options, e.g. ?faqId=158) through the AEM Importer's own
 * proxy, as the importer reads the page itself (the live site blocks other requests).
 */
import {
  LANGUAGES, LIVE_CHROME, LIVE_ORIGIN, MODAL_LINKS, SITE_ORIGINS,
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

const EMAIL_LINK = '/cdn-cgi/l/email-protection';

/** An email address as Cloudflare writes it in the page: hex bytes, each XORed with the first. */
function decodeEmail(hex) {
  const [key, ...bytes] = (hex.match(/../g) || []).map((byte) => parseInt(byte, 16));
  // eslint-disable-next-line no-bitwise
  return new TextDecoder().decode(Uint8Array.from(bytes, (byte) => byte ^ key));
}

/**
 * Puts back the email addresses Cloudflare hides in the page's markup ("[email protected]"), as its
 * own script does for visitors (the importer doesn't run the page's scripts): the address as text,
 * and its links as mailto:.
 */
function restoreEmails(root) {
  root.querySelectorAll(`a[href*="${EMAIL_LINK}#"]`).forEach((a) => {
    a.setAttribute('href', `mailto:${decodeEmail(a.getAttribute('href').split('#')[1])}`);
  });
  root.querySelectorAll('[data-cfemail]').forEach((n) => {
    n.replaceWith(decodeEmail(n.getAttribute('data-cfemail')));
  });
}

// how an <ol> counts, by its CSS list style
const LIST_TYPES = {
  'lower-alpha': 'a', 'lower-latin': 'a', 'upper-alpha': 'A', 'upper-latin': 'A', 'lower-roman': 'i', 'upper-roman': 'I',
};

/** Keeps how a list counts (a, b, c) in its type attribute: styles are removed from the page. */
function keepListTypes(root) {
  root.querySelectorAll('ol[style]').forEach((ol) => {
    const type = LIST_TYPES[ol.getAttribute('style').match(/list-style(?:-type)?\s*:[^;]*?((?:lower|upper)-(?:alpha|latin|roman))/i)?.[1].toLowerCase()];
    if (type) ol.setAttribute('type', type);
  });
}

/** A list item's number as the list shows it: 3, c, C, iii or III. */
function listMarker(number, type) {
  let marker = '';
  let rest = number;
  if (/^a$/i.test(type)) {
    for (; rest > 0; rest = Math.floor((rest - 1) / 26)) {
      marker = String.fromCharCode(97 + ((rest - 1) % 26)) + marker;
    }
  } else if (/^i$/i.test(type)) {
    [[100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].forEach(([value, letters]) => {
      for (; rest >= value; rest -= value) marker += letters;
    });
  } else return `${number}`;
  return type === type.toUpperCase() ? marker.toUpperCase() : marker;
}

/**
 * AEM's text only has lists counting 1, 2, 3: the items of any other (a, b, c, or not starting at
 * 1) become paragraphs that start with what the live page shows before them ("a. ").
 */
function writeListMarkers(fragment) {
  [...fragment.querySelectorAll('ol')].reverse().forEach((ol) => {
    const type = ol.getAttribute('type') || '1';
    let next = Number.parseInt(ol.getAttribute('start'), 10) || 1;
    const items = [...ol.children].filter((n) => n.tagName === 'LI').map((li) => {
      const number = Number.parseInt(li.getAttribute('value'), 10) || next;
      next = number + 1;
      return { li, number };
    });
    if (type === '1' && items.every(({ number }, i) => number === i + 1)) return;
    ol.replaceWith(...items.flatMap(({ li, number }) => {
      const p = fragment.ownerDocument.createElement('p');
      const first = li.firstElementChild?.tagName === 'P' ? li.firstElementChild : li;
      p.append(`${listMarker(number, type)}. `);
      const nodes = [...first.childNodes];
      const split = nodes.findIndex((n) => /^(P|DIV|UL|OL)$/.test(n.nodeName));
      p.append(...(split < 0 ? nodes : nodes.slice(0, split)));
      if (first !== li) first.remove();
      while (p.lastChild.nodeName === 'BR' || !p.lastChild.textContent.trim()) p.lastChild.remove();
      return [p, ...li.childNodes];
    }));
  });
}

/**
 * Styles, scripts and frames in an offer's own HTML (`.fr-view`) are part of it (an Embed Code
 * block): kept as data, which nothing runs, in place of the elements.
 */
function keepEmbedded(root) {
  root.querySelectorAll('.fr-view :is(style, script, iframe, noscript, link)').forEach((n) => {
    if (n.parentElement.closest('noscript')) return;
    const kept = root.ownerDocument.createElement('template');
    kept.setAttribute('data-embedded', n.outerHTML);
    n.replaceWith(kept);
  });
}

/**
 * The live page's content area, without the site's header, footer and widgets.
 * @param {Document} document
 * @returns {HTMLElement}
 */
export function liveContent(document) {
  const root = document.querySelector('.contentWrapper') || document.body;
  keepEmbedded(root);
  root.querySelectorAll(LIVE_CHROME.join(',')).forEach((n) => n.remove());
  restoreEmails(root);
  keepListTypes(root);
  return root;
}

/**
 * A live link's address on EDS (see cleanFragment), listed in the remarks when it changes.
 * @param {HTMLAnchorElement} a
 * @param {{ folder: string, liveUrl: string, remarks: string[] }} context
 * @returns {string}
 */
function edsHref(a, { folder, liveUrl, remarks }) {
  const folders = Object.values(LANGUAGES).map((l) => l.folder);
  const before = a.getAttribute('href') || '';
  let href = before;
  const modal = a.getAttribute('data-bs-target');
  if ((!href || href === '#') && modal && MODAL_LINKS[modal]) href = MODAL_LINKS[modal];
  else if (href && !href.startsWith('#') && !/^(mailto|tel):/i.test(href)) {
    const url = new URL(href, liveUrl);
    if (SITE_ORIGINS.includes(url.origin)) {
      let path = url.pathname.replace(/\/+$/, '') || '/';
      const first = path.split('/')[1] || '';
      if (!folders.includes(first)) path = `/${folder}${path === '/' ? '' : path}`;
      // (kept as the live page has it, but worth a look)
      else if (first !== folder) remarks.push(`Link to another language, as on the live page: ${path} ("${a.textContent.trim()}")`);
      href = `${path}${url.search}${url.hash}`;
    } else href = url.href;
  }
  if (href !== before) remarks.push(`Link: ${before || '(empty)'}${modal ? ` [${modal}]` : ''} → ${href}`);
  return href;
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
export function cleanFragment(fragment, context) {
  const { liveUrl } = context;
  fragment.querySelectorAll('template').forEach((n) => n.remove());
  fragment.querySelectorAll('a').forEach((a) => {
    a.setAttribute('href', edsHref(a, context));
    [...a.attributes].forEach(({ name }) => { if (name !== 'href') a.removeAttribute(name); });
    a.querySelectorAll('strong, b').forEach((s) => s.replaceWith(...s.childNodes));
  });
  fragment.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('data-src') || img.getAttribute('src') || '';
    if (src) img.setAttribute('src', new URL(src, liveUrl).href);
    [...img.attributes].forEach(({ name }) => { if (!['src', 'alt'].includes(name)) img.removeAttribute(name); });
  });
  writeListMarkers(fragment);
  fragment.querySelectorAll('*').forEach((n) => {
    if (n.tagName === 'A' || n.tagName === 'IMG') return;
    [...n.attributes].forEach(({ name }) => n.removeAttribute(name));
  });
  return fragment;
}

/**
 * A live element's HTML as code, for an Embed Code block: as it is (its classes, styles and
 * scripts), but its links as EDS has them (cleanFragment) and its images' addresses usable there:
 * the site's own as the downloaded copies, the others where they are.
 * @param {Element} element
 * @param {{ folder: string, liveUrl: string, remarks: string[], asset: function }} context
 *   `asset`: a live image's address → its downloaded copy's, if there is one
 * @returns {{ code: string, review: string[] }}
 */
export function embedCode(element, context) {
  const { liveUrl, asset } = context;
  const review = [];
  const copy = element.cloneNode(true);
  copy.querySelectorAll('a[href], a[data-bs-target]').forEach((a) => a.setAttribute('href', edsHref(a, context)));
  copy.querySelectorAll('img').forEach((img) => {
    const original = new URL(img.getAttribute('data-original') || img.getAttribute('data-src') || img.getAttribute('src') || '', liveUrl);
    if (!SITE_ORIGINS.includes(original.origin)) img.setAttribute('src', original.href);
    ['data-original', 'data-src'].forEach((name) => img.removeAttribute(name));
  });
  copy.querySelectorAll('[data-style]').forEach((n) => {
    n.setAttribute('style', n.getAttribute('data-style'));
    n.removeAttribute('data-style');
  });
  copy.querySelectorAll('[data-background]').forEach((n) => n.removeAttribute('data-background'));
  const embedded = [...copy.querySelectorAll('template[data-embedded]')].map((n, i) => {
    n.replaceWith(`\uE002${i}\uE002`);
    return n.getAttribute('data-embedded');
  });
  if (embedded.some((html) => /^<script/i.test(html))) review.push('Embed Code: the offer has a script of its own, copied as it is: check that it works on EDS');
  const missing = new Set();
  const code = copy.innerHTML.replace(/\uE002(\d+)\uE002/g, (_, i) => embedded[i])
    // (addresses of the site's files anywhere else: styles, videos)
    .replace(/(?:https?:\/\/[\w.-]+)?\/getContentAsset\/[^\s"'()<>\\]+/g, (address) => {
      const url = new URL(address.replace(/&(amp|quot);.*$/, (rest) => (rest.startsWith('&amp;') ? rest.replace(/&amp;/g, '&').replace(/&quot;.*/, '') : '')), liveUrl);
      if (!SITE_ORIGINS.includes(url.origin)) return address;
      const rest = address.match(/&quot;.*$/)?.[0] || '';
      const local = asset?.(url.href);
      if (local) return `${local}${rest}`;
      missing.add(url.pathname.split('/').pop());
      return `${LIVE_ORIGIN}${url.pathname}${url.search.replace(/&/g, '&amp;')}${rest}`;
    });
  if (missing.size) review.push(`Embed Code: files still shown from the live site, move them to AEM before it is switched off: ${[...missing].join(', ')}`);
  return { code: code.trim(), review };
}

/**
 * An element's own background image: its inline style's, or the downloaded copy's (snapshots.js
 * keeps it in data-background).
 * @param {Element} element
 * @returns {string} '' for none
 */
export function backgroundImage(element) {
  return element.getAttribute('data-background')
    || (element.getAttribute('style') || '').match(/url\(\s*["']?([^"')]+)/i)?.[1].trim() || '';
}

/**
 * The text of a node, its spaces collapsed.
 * @param {Node} node
 * @returns {string}
 */
export function text(node) {
  return (node?.textContent || '').replace(/\s+/g, ' ').trim();
}

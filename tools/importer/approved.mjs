/*
 * Approved examples: one page of each type that is right in AEM, kept with what it's made from
 * (test/approved/<type>/): the live page, the EDS page its layout comes from, and the AEM content.
 * test/approved.test.mjs imports them again and compares, so a change for one page type can't
 * change another one unnoticed.
 *
 *   npm run import <live page URL> -- --approve     keeps the page as its type's example (again: to
 *                                                   accept a change)
 *
 * Images aren't kept: each address stands for a picture of its own.
 */
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { JSDOM } from 'jsdom';
import { AEM_IMAGES, CONTENT_ORIGIN, LIVE_ORIGIN } from './multilingual/config.js';
import { contentUrl, snapshotFolder } from './download-pages.mjs';

export const EXAMPLES = fileURLToPath(new URL('./test/approved', import.meta.url));
const SET = 'approved-examples';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

/** The page with its content only: without the site's header, footer, forms and scripts. */
function trim(html) {
  const { document } = new JSDOM(html).window;
  const content = document.querySelector('.contentWrapper');
  if (!content) throw new Error('the live page has no .contentWrapper to keep');
  content.querySelectorAll('header, footer, script, input[type="hidden"], .modal, .newsletter-wrapper').forEach((n) => n.remove());
  // (scripts kept as text by the download: only an offer's own)
  content.querySelectorAll('template').forEach((n) => { if (!n.closest('.fr-view')) n.remove(); });
  const head = [...document.querySelectorAll('title, meta[name="description"], meta[property="og:image"], link[rel="canonical"]')];
  const lang = document.documentElement.getAttribute('lang') || '';
  return `<!DOCTYPE html>\n<html lang="${lang}"><head>\n${head.map((n) => n.outerHTML).join('\n')}\n</head><body>\n${content.outerHTML}\n</body></html>\n`
    .replace(/[ \t]+$/gm, '').replace(/\n{2,}/g, '\n');
}

/**
 * Imports an example again, from its own files only.
 * @param {string} folder
 * @param {function} importPages
 * @returns {Promise<{ content: string, status: string, remarks: string }>} `content`: the page's
 *   AEM content, whichever site it's for
 */
export async function replay(folder, importPages) {
  const example = JSON.parse(readFileSync(resolve(folder, 'example.json'), 'utf8'));
  const temp = mkdtempSync(resolve(tmpdir(), 'approved-'));
  const headersFile = resolve(temp, 'headers.json');
  writeFileSync(headersFile, '{"Authorization":""}');
  const site = new Map(example.pages.map(({ path, file }) => [path, file]));
  const { fetch } = globalThis;
  globalThis.fetch = async (address) => {
    const url = new URL(address);
    if (address === `${example.reference}.plain.html`) return new Response(readFileSync(resolve(folder, 'reference.html')));
    if (/\.aem\.(page|live)$/.test(url.host)) return new Response('', { status: 404 });
    const file = url.origin === CONTENT_ORIGIN && site.get(`${url.pathname}${url.search}`);
    if (file) return new Response(readFileSync(resolve(folder, file)), { headers: { 'content-type': 'text/html' } });
    return new Response(Buffer.concat([PIXEL, Buffer.from(`${url.pathname}${url.search}`)]), { headers: { 'content-type': 'image/png' } });
  };
  try {
    rmSync(snapshotFolder(SET), { recursive: true, force: true });
    const { rows: [row], zip } = await importPages([{ live: example.live, reference: example.reference }], {
      set: SET, headersFile, pause: 0, output: temp, includeIncomplete: true,
    });
    if (!zip) throw new Error(`${basename(folder)}: ${row.Remarks}`);
    const { files } = await JSZip.loadAsync(readFileSync(zip));
    const name = Object.keys(files).find((path) => path.endsWith(`${row['EDS Page URL']}/.content.xml`));
    const content = await files[name].async('string');
    return {
      content: content.replaceAll(`${AEM_IMAGES}/`, '{images}/'), status: row['Import Status'], remarks: row.Remarks,
    };
  } finally {
    globalThis.fetch = fetch;
    rmSync(snapshotFolder(SET), { recursive: true, force: true });
    rmSync(temp, { recursive: true, force: true });
  }
}

/**
 * Keeps an imported page as the example of its type.
 * @param {{ live: string, reference: string, set: string, type: string }} page
 * @param {function} importPages
 * @returns {Promise<string>} The example's folder
 */
export async function approve({
  live, reference, set, type,
}, importPages) {
  const source = snapshotFolder(set);
  const { pages } = JSON.parse(readFileSync(resolve(source, 'manifest.json'), 'utf8'));
  const main = pages.find((page) => page.url === contentUrl(live));
  const kept = [main, ...(main.requiredUrls || []).map((url) => pages.find((page) => page.url === url))];
  const layout = await fetch(`${reference}.plain.html`);
  if (!layout.ok) throw new Error(`The EDS page ${reference} can't be read: HTTP ${layout.status}`);
  const folder = resolve(EXAMPLES, type);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(resolve(folder, 'reference.html'), await layout.text());
  const files = kept.map((page, i) => {
    const file = `live${i ? `-${i}` : ''}.html`;
    writeFileSync(resolve(folder, file), trim(readFileSync(resolve(source, page.file), 'utf8')));
    const { pathname, search } = new URL(page.url);
    return { path: `${pathname}${search}`, file };
  });
  const { pathname, search } = new URL(contentUrl(live));
  const example = { live: `${LIVE_ORIGIN}${pathname}${search}`, reference, pages: files };
  const write = () => writeFileSync(resolve(folder, 'example.json'), `${JSON.stringify(example, null, 2)}\n`);
  write();
  const { content, status } = await replay(folder, importPages);
  writeFileSync(resolve(folder, 'content.xml'), content);
  example.status = status;
  write();
  return folder;
}

/** The kept examples' folders. */
export const examples = () => (existsSync(EXAMPLES)
  ? readdirSync(EXAMPLES).filter((name) => existsSync(resolve(EXAMPLES, name, 'example.json'))).map((name) => resolve(EXAMPLES, name)) : []);

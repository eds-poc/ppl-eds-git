#!/usr/bin/env node
/*
 * Downloads the site's pages for the import script: each page, the pages of its dropdown options
 * (e.g. the FAQ's ?faqId=158) and their images, as a snapshot set
 * (tools/importer/bd-snapshots/<set>/, git-ignored). import-pages.mjs runs it; on its own:
 *
 *   node tools/importer/download-pages.mjs [--set staging] [--headers ../ppl-staging-headers.json]
 *     <page URL>, or --list pages.csv
 *
 * The pages come from config.js CONTENT_ORIGIN, whichever address of the site is given (staging has
 * the same paths as live). These are plain requests, one at a time: when the site refuses one (401,
 * 403, 429, 503), the run stops.
 */
import {
  existsSync, mkdirSync, readFileSync, writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './csv.mjs';
import { CONTENT_ORIGIN, LIVE_ORIGIN, SITE_ORIGINS } from './multilingual/config.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const REFUSED = [401, 403, 429, 503];
const PAUSE = 500;
const DEFAULT_SHARE_IMAGE = /\/meta_image_default\.[a-z]+$/i;
const IMAGE_TYPES = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg',
};

class Refused extends Error {}

export const HEADERS_FILE = resolve(ROOT, '../ppl-staging-headers.json');
export const snapshotFolder = (set) => resolve(ROOT, 'tools/importer/bd-snapshots', set);

const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"')
  .replace(/&amp;/g, '&');
const attribute = (tag, name) => decode(tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i'))?.[1]
  ?? tag.match(new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`, 'i'))?.[1] ?? '').trim();
const escape = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** Where a page's content is: its path on CONTENT_ORIGIN (as snapshots.js snapshotKey names it). */
export function contentUrl(value) {
  const { origin, pathname, search } = new URL(value);
  if (!SITE_ORIGINS.includes(origin)) throw new Error(`${value} isn't a page of the site`);
  const url = new URL(`${pathname.replace(/(.)\/+$/, '$1')}${search}`, CONTENT_ORIGIN);
  url.searchParams.sort();
  return url.href;
}

/** @param {boolean} [follow] Whether an address of the site may send to another one of it */
async function get(url, authorization, follow = false) {
  const own = new URL(url).origin === CONTENT_ORIGIN;
  const response = await fetch(url, {
    headers: own && authorization ? { authorization } : {}, // (the login: for staging only)
    redirect: own ? 'manual' : 'follow',
    signal: AbortSignal.timeout(60000),
  });
  if (response.ok) return response;
  const next = follow && own && response.status >= 300 && response.status < 400
    && new URL(response.headers.get('location') || '', url);
  if (next && next.origin === CONTENT_ORIGIN) return get(next.href, authorization);
  const reason = response.headers.get('cf-mitigated') ? 'Cloudflare challenge' : response.headers.get('location') || response.statusText;
  const message = `HTTP ${response.status} (${reason})`;
  if (own && REFUSED.includes(response.status)) throw new Refused(message);
  // (missing: the site says it doesn't have it, not that it can't be had now)
  throw Object.assign(new Error(message), { missing: [404, 410].includes(response.status) });
}

/** The page's filter dropdown: the selected option's name and its other options' links. */
function dropdown(html, url) {
  const filter = html.match(/<div[^>]*class="filter"[\s\S]*?<\/ul>/i)?.[0] || '';
  const selected = filter.match(/<a[^>]*dropdown-toggle[^>]*>([\s\S]*?)<\/a>/i)?.[1]
    .replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || '';
  const page = new URL(url);
  const links = [...(filter.match(/<ul[\s\S]*/i)?.[0] || '').matchAll(/<a\b[^>]*>/gi)]
    .map(([tag]) => attribute(tag, 'href'))
    .filter((href) => href && !href.startsWith('#'))
    .map((href) => new URL(href, url))
    .filter((link) => link.search && link.origin === page.origin
      && link.pathname === page.pathname);
  // (an option's own page links back to the default one: only the default page has options to read)
  const params = new Set(links.flatMap((link) => [...link.searchParams.keys()]));
  const isOption = [...params].some((name) => page.searchParams.has(name));
  return { selected, options: isOption ? [] : [...new Set(links.map((l) => contentUrl(l.href)))] };
}

/** The addresses of the images in the page's content, and its share image. */
function imageUrls(html, url) {
  const from = html.search(/class="[^"]*\bcontentWrapper\b/);
  const end = html.indexOf('<footer', from);
  const content = html.slice(Math.max(from, 0), end < 0 ? undefined : end);
  const images = [...content.matchAll(/<img\b[^>]*>/gi)]
    .map(([tag]) => attribute(tag, 'data-src') || attribute(tag, 'src'));
  [...content.matchAll(/<\w+\b[^>]*\sstyle\s*=[^>]*url\([^>]*>/gi)].forEach(([tag]) => {
    images.push(attribute(tag, 'style').match(/url\(\s*["']?([^"')]+)/i)?.[1].trim());
  });
  const share = [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => tag)
    .find((tag) => attribute(tag, 'property') === 'og:image');
  const shareUrl = share ? attribute(share, 'content') : '';
  if (shareUrl && !DEFAULT_SHARE_IMAGE.test(shareUrl)) images.push(shareUrl);
  return [...new Set(images.filter((src) => src && !src.startsWith('data:'))
    .map((src) => new URL(src, url).href))];
}

/** A readable file name for an image (it becomes its name in AEM): its own name, and a short hash. */
function imageName(url, response, extension) {
  const given = response.headers.get('content-disposition')?.match(/filename="?([^";]+)/i)?.[1]
    || decodeURIComponent(new URL(url).pathname.split('/').pop());
  const base = /\.\w{2,5}$/.test(given) ? given.replace(/\.\w+$/, '') : 'image';
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'image';
  return `${slug}-${createHash('sha256').update(url).digest('hex').slice(0, 8)}.${extension}`;
}

const SCRIPT = /<script\b[\s\S]*?<\/script\s*>/gi;

/**
 * Downloads pages (the ones not downloaded yet, or all with `refresh`).
 * @param {string[]} inputs The pages' addresses
 * @param {{ set?: string, headersFile?: string, refresh?: boolean }} [options]
 * @returns {Promise<Array<{ input: string, url: string, file?: string, capturedAt?: string,
 *   options: number, reused: boolean, problems: string[], error?: string }>>} One for each page
 */
export async function downloadPages(inputs, {
  set = 'staging', headersFile = HEADERS_FILE, refresh = false, pause = PAUSE,
} = {}) {
  if (!/^[\w-]+$/.test(set)) throw new Error(`"${set}" can't be a folder name`);
  const folder = snapshotFolder(set);
  mkdirSync(resolve(folder, 'pages'), { recursive: true });
  mkdirSync(resolve(folder, 'assets'), { recursive: true });
  const manifestFile = resolve(folder, 'manifest.json');
  const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : { version: 1, pages: [], assets: [] };
  const refreshed = new Set();
  let authorization = null;
  const login = () => {
    if (authorization === null) {
      authorization = CONTENT_ORIGIN === LIVE_ORIGIN ? '' : JSON.parse(readFileSync(headersFile, 'utf8')).Authorization;
      if (authorization === undefined) throw new Error(`${headersFile} has no "Authorization"`);
    }
    return authorization;
  };
  const request = async (url, follow) => {
    await new Promise((done) => { setTimeout(done, pause); });
    return get(url, login(), follow);
  };
  const saved = (url) => {
    const page = manifest.pages.find((p) => p.url === url);
    return page && existsSync(resolve(folder, page.file)) ? page : null;
  };

  /** Saves one page and its images. */
  const save = async (url, defaultOption) => {
    const response = await request(url);
    if (!response.headers.get('content-type')?.includes('text/html')) throw new Error('not an HTML page');
    // (as data: without its scripts, whose templates also look like images and links)
    const source = await response.text();
    const html = source.replace(SCRIPT, '');
    const menu = dropdown(html, url);
    if (defaultOption && menu.selected === defaultOption) throw new Error('the site answered with the default option\'s content');
    const problems = [];
    const missingImages = [];
    // eslint-disable-next-line no-restricted-syntax
    for (const image of imageUrls(html, url)) {
      const known = manifest.assets.find((asset) => asset.url === image);
      if (!known || !existsSync(resolve(folder, known.file)) || (refresh && !refreshed.has(image))) {
        try {
          // eslint-disable-next-line no-await-in-loop
          const answer = await request(image, true);
          const type = answer.headers.get('content-type')?.split(';')[0].trim();
          if (!IMAGE_TYPES[type]) throw new Error(`not an image (${type})`);
          const file = `assets/${imageName(image, answer, IMAGE_TYPES[type])}`;
          // eslint-disable-next-line no-await-in-loop
          writeFileSync(resolve(folder, file), Buffer.from(await answer.arrayBuffer()));
          manifest.assets = [...manifest.assets.filter((asset) => asset.url !== image), { url: image, file }];
          refreshed.add(image);
        } catch (error) {
          if (error instanceof Refused) throw error;
          if (error.missing) missingImages.push(image);
          problems.push(`image ${image}: ${error.message}`);
        }
      }
    }
    // (the policy: the page loads nothing when the importer opens it)
    const head = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
<meta name="eds-snapshot-url" content="${escape(url)}">
<meta name="eds-snapshot-manifest" content="../manifest.json">`;
    // (an offer's own scripts are part of its content: kept as text, see live.js keepEmbedded)
    const start = source.search(/class="fr-view\b/);
    const end = source.search(/class="newsletter-wrapper|<footer\b/);
    const page = source.replace(SCRIPT, (script, offset) => (start >= 0 && offset > start && offset < end
      ? `<template data-embedded="${escape(script)}"></template>` : '')).replace(/<head\b[^>]*>/i, (tag) => `${tag}\n${head}`);
    if (!page.includes('eds-snapshot-url')) throw new Error('the page has no <head>');
    const { pathname, search } = new URL(url);
    const name = `${pathname}${search}`.replace(/[^a-zA-Z0-9-]+/g, '_').replace(/^_|_$/g, '') || 'index';
    const file = `pages/${name}.html`;
    writeFileSync(resolve(folder, file), page);
    const entry = {
      url, file, capturedAt: new Date().toISOString(), requiredUrls: menu.options,
    };
    // (a page with something missing isn't reused: the next run asks for it again)
    if (problems.length) entry.incomplete = true;
    // (images the site itself doesn't have: the page is imported without them)
    if (missingImages.length) entry.missingImages = missingImages;
    manifest.pages = [...manifest.pages.filter((p) => p.url !== url && p.file !== file), entry];
    writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
    return { entry, selected: menu.selected, problems };
  };

  const results = [];
  let refused = '';
  // eslint-disable-next-line no-restricted-syntax
  for (const input of inputs) {
    const result = {
      input, url: '', options: 0, reused: false, problems: [],
    };
    results.push(result);
    try {
      result.url = contentUrl(input);
      const before = saved(result.url);
      const complete = before && !before.incomplete
        && (before.requiredUrls || []).every((url) => saved(url) && !saved(url).incomplete);
      if (complete && !refresh) {
        Object.assign(result, {
          file: before.file, capturedAt: before.capturedAt, options: before.requiredUrls?.length || 0, reused: true,
        });
      } else {
        if (refused) throw new Error('not requested');
        // eslint-disable-next-line no-await-in-loop
        const { entry, selected, problems } = await save(result.url);
        Object.assign(result, { file: entry.file, capturedAt: entry.capturedAt, problems });
        // eslint-disable-next-line no-restricted-syntax
        for (const option of entry.requiredUrls) {
          try {
            // eslint-disable-next-line no-await-in-loop
            result.problems.push(...(await save(option, selected)).problems);
            result.options += 1;
          } catch (error) {
            if (error instanceof Refused) throw error;
            result.problems.push(`option ${option}: ${error.message}`);
          }
        }
      }
    } catch (error) {
      if (error instanceof Refused) refused = error.message;
      result.error = error instanceof Refused
        ? `the site refused the download: ${error.message}. Nothing more was requested` : error.message;
    }
  }
  return results;
}

const LIVE_COLUMN = 'Live Page URL';
const REFERENCE_COLUMN = 'EDS Reference Page URL';

/** An EDS page's address without .html, query or slash at its end ('' when it isn't one). */
function edsAddress(value) {
  if (!URL.canParse(value)) return '';
  const { protocol, host, pathname } = new URL(value);
  if (protocol !== 'https:' || !/^[a-z0-9-]+\.aem\.(page|live)$/.test(host)) return '';
  return `https://${host}${pathname.replace(/(\.plain)?\.html$/, '').replace(/\/+$/, '') || '/index'}`;
}

/**
 * The pages in a CSV file with the column Live Page URL and, where a page's reference isn't found by
 * itself (import-pages.mjs), EDS Reference Page URL (others are ignored). Every mistake in it is reported at once, by its row, before anything is requested.
 * @param {string} file
 * @returns {Array<{ live: string, reference?: string }>}
 */
export function readPageList(file) {
  if (!existsSync(file)) throw new Error(`There's no file ${resolve(file)}`);
  const rows = parseCsv(readFileSync(file, 'utf8')).map((row) => row.map((value) => value.trim()));
  const top = rows.findIndex((row) => row.some(Boolean));
  const header = (rows[top] || []).map((name) => name.toLowerCase().replace(/\s+/g, ' '));
  const [liveAt, referenceAt] = [LIVE_COLUMN, REFERENCE_COLUMN].map((name) => header.indexOf(name.toLowerCase()));
  if (liveAt < 0) {
    throw new Error(`${file} must be a CSV file whose first row has the column "${LIVE_COLUMN}" (and, if needed, "${REFERENCE_COLUMN}")`);
  }
  const problems = [];
  const pages = new Map();
  rows.forEach((row, i) => {
    if (i <= top || !row.some(Boolean)) return;
    const [live = '', given = ''] = [row[liveAt], row[referenceAt]];
    const reference = edsAddress(given);
    const problem = (text) => problems.push(`Row ${i + 1}: ${text}`);
    const isLive = URL.canParse(live) && SITE_ORIGINS.includes(new URL(live).origin);
    if (!isLive) problem(live ? `"${live}" isn't a page of the live site` : `no ${LIVE_COLUMN}`);
    if (given && !reference) problem(`"${given}" isn't an EDS page address (https://….aem.page/… or .aem.live/…)`);
    if (!isLive || (given && !reference)) return;
    const key = contentUrl(live);
    const before = pages.get(key);
    if (before && before.reference !== reference) problem(`${live} is already in row ${before.row}, with another reference page`);
    if (!before) pages.set(key, { live, reference, row: i + 1 });
  });
  if (problems.length) throw new Error(`${file} has mistakes, nothing was imported:\n${problems.join('\n')}`);
  if (!pages.size) throw new Error(`${file} has no pages`);
  return [...pages.values()].map(({ live, reference }) => ({ live, ...(reference && { reference }) }));
}

/**
 * Command line arguments: the options, and the pages: a live page address, with its EDS reference
 * page's after it when that isn't the default one, or --list <file.csv>.
 * @returns {{ pages: Array<{ live: string, reference?: string }>, options: Object }}
 */
export function readArguments(argv) {
  const args = [...argv];
  const flag = (name) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 && !!args.splice(at, 1);
  };
  const option = (name) => {
    const at = args.indexOf(`--${name}`);
    if (at < 0) return undefined;
    const [, value] = args.splice(at, 2);
    if (!value || value.startsWith('--')) throw new Error(`--${name} needs a ${name === 'set' ? 'name' : 'file'}${name === 'list' ? ', e.g. npm run import:list ../pages.csv' : ''}`);
    return value;
  };
  const [refresh, check, includeIncomplete, approve] = ['refresh', 'check', 'include-incomplete', 'approve'].map(flag);
  const [set, headers, list] = ['set', 'headers', 'list'].map(option);
  const unknown = args.find((arg) => arg.startsWith('--'));
  if (unknown) throw new Error(`Unknown option ${unknown}`);
  if (list && args.length) throw new Error('Give a page address or a CSV file, not both');
  const references = args.map(edsAddress).filter(Boolean);
  const lives = [...new Set(args.filter((arg) => !edsAddress(arg)))];
  const other = lives.find((arg) => !URL.canParse(arg) || !SITE_ORIGINS.includes(new URL(arg).origin));
  if (other) {
    throw new Error(/^https?:\/\//i.test(other)
      ? `"${other}" is neither a live page address nor an EDS page address (https://….aem.page/… or .aem.live/…)`
      : `"${other}" isn't a full page address, e.g. ${LIVE_ORIGIN}/pt-br/about-us`);
  }
  if (lives.length > 1 || references.length > lives.length) {
    throw new Error('Give one live page address and, if needed, its EDS reference page address (https://….aem.page/… or .aem.live/…):\nnpm run import <live page URL> <EDS reference page URL>\nFor several pages: npm run import:list ../pages.csv');
  }
  if (approve && (list || check)) throw new Error('--approve is for one page: npm run import <live page URL> -- --approve');
  const [reference] = references;
  return {
    pages: list ? readPageList(list) : lives.map((live) => ({ live, ...(reference && { reference }) })),
    options: {
      refresh, ...(check && { check }), ...(includeIncomplete && { includeIncomplete }), ...(approve && { approve }), ...(set && { set }), ...(headers && { headersFile: resolve(headers) }),
    },
  };
}

async function main() {
  const { pages, options } = readArguments(process.argv.slice(2));
  if (!pages.length) throw new Error('Usage: node tools/importer/download-pages.mjs [--set name] [--headers file.json] <page URL>, or --list pages.csv');
  const results = await downloadPages(pages.map(({ live }) => live), { ...options, refresh: true });
  results.forEach((r) => {
    console.log(`${r.error ? 'FAILED' : (r.problems.length && 'INCOMPLETE') || 'OK'} ${r.input}${r.options ? ` + ${r.options} dropdown options` : ''}`);
    [r.error, ...r.problems].filter(Boolean).forEach((problem) => console.log(`   ${problem}`));
    if (r.file) console.log(`   ${resolve(snapshotFolder(options.set || 'staging'), r.file)}`);
  });
  if (results.some((r) => r.error || r.problems.length)) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

#!/usr/bin/env node
/*
 * Live page addresses in, one AEM content package out:
 *
 *   npm run import <live page URL> [<EDS reference page URL>]
 *   npm run import:list ../pages.csv     several pages in one package, from a CSV file with the
 *                                        columns Live Page URL and EDS Reference Page URL
 *   (options at the end: -- --refresh, -- --headers file.json)
 *
 * 1. Downloads the pages (download-pages.mjs); pages downloaded before are reused (--refresh: again).
 * 2. Reads each page's EDS reference page now (build-references.mjs): sections, blocks and variants.
 *    It's the one given (after the live address, or in the CSV file), else the English page with the
 *    live page's path (/en-uk/<page>).
 * 3. Runs the import script (import.js) on the local copy: that structure, the page's own content.
 * 4. Writes tools/importer/output/<package>/: the package (.zip), with the pages and their images,
 *    and report.csv. A page's languages share its image folder (/content/dam/ppl-eds/about-us): the
 *    same image is one asset, whichever language it comes from.
 *
 * A page that can't be imported is left out, with the reason; one that needs review is in the
 * package, and marked. The exit code is 0 when every page is in the package.
 */
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import {
  basename, extname, resolve,
} from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { md2jcr } from '@adobe/helix-importer';
import { createJcrPackage, getAssetUrlsFromMarkdown } from '@adobe/helix-importer-jcr-packaging';
import { readReferences } from './build-references.mjs';
import { downloadPages, readArguments, snapshotFolder } from './download-pages.mjs';
import { writeCsv } from './csv.mjs';
import { completePackage } from './aem-package.mjs';
import { checkContent, keepLineBreaks, tidyContent } from './aem-content.mjs';
import importer from './import.js';
import {
  AEM_IMAGES, AEM_SITE, EDS_PREVIEW_ORIGIN, LIVE_ORIGIN, REFERENCE_LANGUAGE,
} from './multilingual/config.js';
import { englishPath, toEdsPath } from './multilingual/resolver.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// (the local copy's address, as the import script knows it from the importer; nothing listens there)
const LOCAL = 'http://localhost:3001';
const COLUMNS = ['Language', 'EDS Reference Page URL', 'Live Page URL', 'EDS Page URL', 'Import Status',
  'Structural Validation', 'Content Validation', 'Remarks'];
const TYPES = {
  '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.svg': 'image/svg+xml',
};

/** The import script's requests: the downloaded files only. */
async function localFetch(address) {
  const url = new URL(address);
  const file = resolve(ROOT, `.${decodeURIComponent(url.pathname)}`);
  if (url.origin !== LOCAL || !file.startsWith(snapshotFolder(''))) throw new Error(`Not a downloaded file: ${address}`);
  if (!existsSync(file)) return new Response('', { status: 404 });
  return new Response(readFileSync(file), { headers: { 'content-type': TYPES[extname(file)] || 'text/plain' } });
}

/**
 * The components for the conversion, which finds a block by its component's title and takes the first
 * of that title: the blocks first, titled as they are named. (The block "Image" is titled Image
 * Banner, and Image is also a default component.)
 */
function blocksFirst(definition) {
  const isBlock = (c) => /\/block\/v1\/block$/.test(c.plugins?.xwalk?.page?.resourceType || '');
  const components = definition.groups.flatMap((group) => group.components);
  const blocks = components.filter(isBlock)
    .map((c) => ({ ...c, title: c.plugins.xwalk.page.template?.name || c.title }));
  return { ...definition, groups: [{ components: [...blocks, ...components.filter((c) => !isBlock(c))] }] };
}

/** Runs the import script on a downloaded page, and converts its result to AEM content. */
async function convert(page, set, references, reference) {
  const url = `${LOCAL}/tools/importer/bd-snapshots/${set}/${page.file}`;
  const { window } = new JSDOM('', { url });
  const globals = { window, DOMParser: window.DOMParser, fetch: localFetch };
  const before = Object.fromEntries(Object.keys(globals).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  try {
    const html = readFileSync(resolve(snapshotFolder(set), page.file), 'utf8');
    const parse = () => new window.DOMParser().parseFromString(html, 'text/html');
    const json = (name) => JSON.parse(readFileSync(resolve(ROOT, `component-${name}.json`), 'utf8'));
    const components = { models: json('models'), definition: blocksFirst(json('definition')), filters: json('filters') };
    let element;
    const script = {
      transform: async (source) => {
        // (the page as downloaded: Adobe's importer has already removed e.g. links without text)
        const results = await importer.transform({ ...source, document: parse() });
        element = results[0].element.cloneNode(true);
        keepLineBreaks(results[0].element);
        return results;
      },
    };
    const result = [].concat(await md2jcr(url, parse(), script, {}, {
      originalURL: url, components, references, reference,
    }))[0];
    if (!result?.jcr) throw new Error('no AEM content was made');
    const jcr = tidyContent(result.jcr);
    const problems = checkContent(new window.DOMParser().parseFromString(jcr, 'text/xml'), element, reference.sections);
    return { ...result, jcr, problems };
  } finally {
    // (the packaging library takes a global window for a browser)
    Object.entries(before).forEach(([key, value]) => {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    });
  }
}

/**
 * The names the downloaded images get in AEM: their own, and a short hash of their content. So the
 * same image has one name in every language (the site gives each language its own address for it),
 * and two images with one name don't replace each other.
 * @returns {function(string): string} A downloaded file's name → its name in AEM
 */
function imageNames(set) {
  const folder = snapshotFolder(set);
  const { assets } = JSON.parse(readFileSync(resolve(folder, 'manifest.json'), 'utf8'));
  const byContent = new Map();
  const names = new Map();
  assets.filter(({ file }) => existsSync(resolve(folder, file))).forEach(({ file }) => {
    const hash = createHash('sha256').update(readFileSync(resolve(folder, file))).digest('hex').slice(0, 8);
    const own = basename(file, extname(file)).replace(/(^|-)[0-9a-f]{8,}$/, '') || 'image';
    // (the first real name: some addresses have none)
    if (!byContent.has(hash) || byContent.get(hash).startsWith('image-')) byContent.set(hash, `${own}-${hash}${extname(file)}`);
    names.set(basename(file), hash);
  });
  return (file) => byContent.get(names.get(file));
}

/** The images' real types, where the conversion wrote "image/unknown". */
const imageTypes = (jcr) => jcr.replace(
  /(\w+)="([^"]+)"((?:\s+[\w:.-]+="[^"]*")*?\s+)\1MimeType="image\/unknown"/g,
  (whole, name, image, between) => (TYPES[extname(image)]
    ? `${name}="${image}"${between}${name}MimeType="${TYPES[extname(image)]}"` : whole),
);

/** A page's image folder: its path without the language, as the English page's (`home` for none). */
const imageFolder = (url) => englishPath(url).split('/').slice(2).join('/') || 'home';

/**
 * The package's name: the page and its language (/pt-br/about-us → about-us_pt-br), or, for several
 * pages, the first one's name and how many others there are (about-us_and_other_3_pages).
 * @param {string[]} paths The pages in it, in the list's order
 */
function packageName(paths) {
  if (!paths.length) {
    // (nothing imported: the report's folder)
    return `0-pages_${new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}`;
  }
  const [language, ...rest] = paths[0].split('/').filter(Boolean);
  if (paths.length === 1) return `${rest.join('_') || 'home'}_${language}`;
  return `${rest.pop() || 'home'}_and_other_${paths.length - 1}_pages`;
}

/**
 * Why a page can't be imported, before anything is downloaded ('' when it can): installing it would
 * replace a page others take their structure from, or an English page already on EDS.
 */
async function refusal({ live, reference }) {
  const path = toEdsPath(new URL(live).pathname);
  if (reference && path === new URL(reference).pathname) return 'it is its own reference page: it\'s already on EDS, and the package would replace it';
  if (path.split('/')[1] !== REFERENCE_LANGUAGE) return '';
  const { ok } = await fetch(`${EDS_PREVIEW_ORIGIN}${path}.plain.html`);
  return ok ? 'an English page that is already on EDS: the package would replace it' : '';
}

/**
 * @param {Array<{ live: string, reference?: string }>} inputs Page addresses, each with the EDS page
 *   it takes its structure from (default: the English page)
 * @param {Object} [options] downloadPages' options
 * @returns {Promise<{ rows: Object[], zip?: string, version?: string, images: string[],
 *   folder: string }>}
 */
export async function importPages(inputs, options = {}) {
  const { set = 'staging' } = options;
  const wanted = inputs.map(({ live, reference }) => ({
    live, reference: reference || (englishPath(live) && `${EDS_PREVIEW_ORIGIN}${englishPath(live)}`),
  }));
  const refusals = await Promise.all(wanted.map(refusal));
  const allowed = wanted.filter((_, i) => !refusals[i]);
  const { references, errors } = await readReferences(allowed.map((w) => w.reference).filter(Boolean));
  // (a page whose reference can't be read isn't downloaded)
  const ready = allowed.filter(({ reference }) => !errors[reference]);
  const results = await downloadPages(ready.map(({ live }) => live), options);
  const downloads = wanted.map((page, i) => ({
    ...(results[ready.indexOf(page)] || {
      input: page.live,
      error: refusals[i] || `its EDS reference page ${page.reference} can't be read: ${errors[page.reference]}${
        inputs[i].reference ? '' : '. If it has another address on EDS, give that after the live page\'s'}`,
    }),
    reference: page.reference,
  }));
  const imageName = downloads.some((d) => d.file) ? imageNames(set) : null;
  const pages = [];
  const images = new Map();
  const rows = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const download of downloads) {
    const { pathname, search } = new URL(download.url || download.input);
    const live = `${LIVE_ORIGIN}${pathname}${search}`;
    try {
      if (download.error) throw new Error(download.error);
      // eslint-disable-next-line no-await-in-loop
      const result = await convert(download, set, references, {
        url: download.reference, ...references.pages[download.reference],
      });
      const { path, md, jcr } = result;
      // the images, under the name and folder they get in AEM
      const local = `${LOCAL}/tools/importer/bd-snapshots/${set}/assets/`;
      const target = (file) => `${imageFolder(download.url)}/${imageName(file)}`;
      const place = (value) => value.replace(new RegExp(`${local}([\\w.-]+)`, 'g'), (_, file) => `${LOCAL}/${target(file)}`);
      // (images in an Embed Code's code: by their AEM address there, for the site shows it as it is)
      const placed = place(jcr).replace(/ code="[^"]*"/g, (code) => code.replaceAll(`${LOCAL}/`, `${AEM_IMAGES}/`));
      const inCode = (jcr.match(/ code="[^"]*"/g) || []).join('').match(new RegExp(`${local}[\\w.-]+`, 'g')) || [];
      if (inCode.length) {
        const names = [...new Set(inCode)].map((url) => imageName(basename(url)));
        result.report['Import Status'] = 'Needs Review';
        result.report.Remarks = [`Images in the Embed Code: publish them in AEM Assets too, or they don't show on the site: ${names.join(', ')}`, result.report.Remarks].filter(Boolean).join(' • ');
      }
      [...getAssetUrlsFromMarkdown(md), ...inCode].filter((url) => url.startsWith(local)).forEach((url) => {
        images.set(place(url), { file: basename(new URL(url).pathname), target: target(basename(new URL(url).pathname)) });
      });
      pages.push({
        type: 'jcr', path, data: imageTypes(placed), url: `${LOCAL}${path}`,
      });
      const row = { ...result.report, 'Live Page URL': live };
      const problems = [...download.problems.map((p) => `Not downloaded: ${p}`), ...result.problems.map((p) => `AEM content: ${p}`)];
      if (problems.length) {
        row['Import Status'] = 'Needs Review';
        row.Remarks = [...problems, row.Remarks].join(' • ');
      }
      rows.push(row);
    } catch (error) {
      rows.push({
        Language: pathname.split('/')[1], 'EDS Reference Page URL': download.reference, 'Live Page URL': live, 'Import Status': 'Not Imported', Remarks: error.message,
      });
    }
  }

  const name = packageName(pages.map(({ path }) => path));
  const folder = resolve(ROOT, 'tools/importer/output', name);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  let zip;
  let version;
  if (pages.length) {
    const temp = mkdtempSync(resolve(tmpdir(), 'import-pages-'));
    try {
      await createJcrPackage(temp, pages, [...images.keys()], AEM_SITE, AEM_IMAGES, name);
      zip = resolve(folder, `${name}.zip`);
      const assets = [...new Map([...images.values()].map(({ file, target }) => [target, {
        path: `${AEM_IMAGES}/${target}`,
        type: TYPES[extname(file)],
        data: readFileSync(resolve(snapshotFolder(set), 'assets', file)),
      }])).values()];
      version = new Date().toISOString().slice(0, 19).replace(/[-T]/g, '.').replace(/:/g, '');
      writeFileSync(zip, await completePackage(readFileSync(resolve(temp, `${name}.zip`)), assets, version));
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  writeFileSync(resolve(folder, 'report.csv'), writeCsv(COLUMNS, rows));
  return {
    rows, zip, version, images: [...new Set([...images.values()].map(({ target }) => `${AEM_IMAGES}/${target}`))], folder,
  };
}

async function main() {
  const { pages, options } = readArguments(process.argv.slice(2));
  if (!pages.length) throw new Error(`Give a page address: npm run import ${LIVE_ORIGIN}/pt-br/about-us\nand its EDS reference page's after it, if that isn't /en-uk/about-us\nor a CSV file of them: npm run import:list ../pages.csv`);
  const {
    rows, zip, version, images, folder,
  } = await importPages(pages, options);
  rows.forEach((row) => {
    console.log(`${row['Import Status'].toUpperCase()}  ${row['Live Page URL']}`);
    if (row['EDS Reference Page URL']) console.log(`   reference: ${row['EDS Reference Page URL']}`);
    if (row['Import Status'] !== 'Imported') row.Remarks.split(' • ').slice(0, 8).forEach((r) => console.log(`   ${r}`));
  });
  console.log(`\nReport:  ${resolve(folder, 'report.csv')}`);
  if (zip) console.log(`Package: ${zip}\nVersion: ${version}, ${Math.ceil(statSync(zip).size / 1024)} KB (as Package Manager shows them)`);
  if (images.length) console.log(`Images:  ${images.length}, in the package`);
  if (rows.some((row) => row['Import Status'] === 'Not Imported')) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

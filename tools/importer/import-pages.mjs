#!/usr/bin/env node
/*
 * Live page addresses in, one AEM content package out:
 *
 *   npm run import https://www.plazapremiumlounge.com/pt-br/about-us
 *   npm run import:list ../urls.txt      a file of addresses, one a line: one package
 *   (options at the end: -- --refresh, -- --headers file.json)
 *
 * 1. Downloads the pages (download-pages.mjs); pages downloaded before are reused (--refresh: again).
 * 2. Reads each page's English EDS page now (build-references.mjs): sections, blocks and variants.
 * 3. Runs the import script (import.js) on the local copy: that structure, the page's own content.
 * 4. Writes tools/importer/output/<package>/: the package (.zip), with the pages and their images,
 *    and report.csv. A page's languages share its image folder (/content/dam/ppl-eds-git/about-us): the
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
import { completePackage } from './aem-package.mjs';
import { checkContent, keepLineBreaks, tidyContent } from './aem-content.mjs';
import importer from './import.js';
import {
  AEM_IMAGES, AEM_SITE, LIVE_ORIGIN, REFERENCE_LANGUAGE,
} from './multilingual/config.js';
import { englishPath } from './multilingual/resolver.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// (the local copy's address, as the import script knows it from the importer; nothing listens there)
const LOCAL = 'http://localhost:3001';
const COLUMNS = ['Language', 'English EDS URL', 'Live Page URL', 'EDS Page URL', 'Import Status',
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

/** Runs the import script on a downloaded page, and converts its result to AEM content. */
async function convert(page, set, references) {
  const url = `${LOCAL}/tools/importer/bd-snapshots/${set}/${page.file}`;
  const { window } = new JSDOM('', { url });
  const globals = { window, DOMParser: window.DOMParser, fetch: localFetch };
  const before = Object.fromEntries(Object.keys(globals).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  try {
    const html = readFileSync(resolve(snapshotFolder(set), page.file), 'utf8');
    const parse = () => new window.DOMParser().parseFromString(html, 'text/html');
    const json = (name) => JSON.parse(readFileSync(resolve(ROOT, `component-${name}.json`), 'utf8'));
    const components = { models: json('models'), definition: json('definition'), filters: json('filters') };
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
      originalURL: url, components, references,
    }))[0];
    if (!result?.jcr) throw new Error('no AEM content was made');
    const jcr = tidyContent(result.jcr);
    const { sections } = references.pages[englishPath(page.url)];
    const problems = checkContent(new window.DOMParser().parseFromString(jcr, 'text/xml'), element, sections);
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
 * The package's name: the page and its languages (/pt-br/about-us → about-us_pt-br), or, for
 * different pages together, their number and the time.
 * @param {string[]} paths The pages in it
 */
function packageName(paths) {
  const parts = paths.map((path) => path.split('/').filter(Boolean));
  const languages = [...new Set(parts.map(([language]) => language))].sort();
  const names = [...new Set(parts.map(([, ...rest]) => rest.join('_') || 'home'))];
  if (names.length === 1) return `${names[0]}_${languages.join('_')}`;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  return `${paths.length}-pages_${stamp}`;
}

const csv = (value) => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/**
 * @param {string[]} inputs Page addresses
 * @param {Object} [options] downloadPages' options
 * @returns {Promise<{ rows: Object[], zip?: string, version?: string, images: string[], folder: string }>}
 */
export async function importPages(inputs, options = {}) {
  const { set = 'staging' } = options;
  // (installing an English page would replace the one the other languages take their structure from)
  const isEnglish = (address) => new URL(address).pathname.split('/')[1]?.toLowerCase() === REFERENCE_LANGUAGE;
  const english = inputs.filter(isEnglish);
  const downloads = [
    ...await downloadPages(inputs.filter((input) => !isEnglish(input)), options),
    ...english.map((input) => ({ input, error: 'an English page: it is the reference, already on EDS, and the package would replace it' })),
  ];
  const { references, errors } = await readReferences(downloads.filter((d) => d.file && !d.error)
    .map((d) => englishPath(d.url)).filter(Boolean));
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
      const unread = errors[englishPath(download.url)];
      if (unread) throw new Error(`no English EDS page ${englishPath(download.url)}: ${unread}`);
      // eslint-disable-next-line no-await-in-loop
      const result = await convert(download, set, references);
      const { path, md, jcr } = result;
      // the images, under the name and folder they get in AEM
      const local = `${LOCAL}/tools/importer/bd-snapshots/${set}/assets/`;
      const target = (file) => `${imageFolder(download.url)}/${imageName(file)}`;
      const place = (value) => value.replace(new RegExp(`${local}([\\w.-]+)`, 'g'), (_, file) => `${LOCAL}/${target(file)}`);
      getAssetUrlsFromMarkdown(md).filter((url) => url.startsWith(local)).forEach((url) => {
        images.set(place(url), { file: basename(new URL(url).pathname), target: target(basename(new URL(url).pathname)) });
      });
      pages.push({
        type: 'jcr', path, data: imageTypes(place(jcr)), url: `${LOCAL}${path}`,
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
        Language: pathname.split('/')[1], 'Live Page URL': live, 'Import Status': 'Not Imported', Remarks: error.message,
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
  writeFileSync(resolve(folder, 'report.csv'), `${[COLUMNS, ...rows.map((row) => COLUMNS.map((c) => row[c] || ''))]
    .map((row) => row.map(csv).join(',')).join('\n')}\n`);
  return {
    rows, zip, version, images: [...new Set([...images.values()].map(({ target }) => `${AEM_IMAGES}/${target}`))], folder,
  };
}

async function main() {
  const { inputs, options } = readArguments(process.argv.slice(2));
  if (!inputs.length) throw new Error(`Give a page address: npm run import ${LIVE_ORIGIN}/pt-br/about-us\nor a file of them: npm run import:list ../urls.txt`);
  const {
    rows, zip, version, images, folder,
  } = await importPages(inputs, options);
  rows.forEach((row) => {
    console.log(`${row['Import Status'].toUpperCase()}  ${row['Live Page URL']}`);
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

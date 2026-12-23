import { SITE_ORIGINS } from './config.js';
import { backgroundImage, liveContent } from './live.js';
import { resolvePage } from './resolver.js';

const ROOT = '/tools/importer/bd-snapshots/';

export function snapshotKey(value) {
  const url = new URL(value);
  if (!SITE_ORIGINS.includes(url.origin) || url.username || url.password) {
    throw new Error(`Snapshot source isn't a page of the site: ${value}`);
  }
  url.hash = '';
  url.searchParams.sort();
  return url.href;
}

function localFile(file, base, folder) {
  if (typeof file !== 'string' || !file.startsWith(`${folder}/`)
    || !/^[a-zA-Z0-9._/-]+$/.test(file)
    || file.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`Invalid snapshot ${folder} path: ${file}`);
  }
  return new URL(file, base).href;
}

async function read(url, type) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Snapshot ${url}: HTTP ${response.status}`);
  return response[type]();
}

function assertPage(document, url) {
  if (/just a moment|attention required|access denied|forbidden|sign in|log ?in/i.test(document.title)
    || document.querySelector('#challenge-running, #challenge-form, script[src*="/cdn-cgi/challenge"]')) {
    throw new Error(`Snapshot is a challenge, login or access-denied page: ${url}`);
  }
  const page = resolvePage(url, document);
  if (page.issues.length) throw new Error(`Invalid snapshot ${url}: ${page.issues.join('; ')}`);
  const recorded = document.querySelector('meta[name="eds-snapshot-url"]')?.content;
  if (!recorded || snapshotKey(recorded) !== snapshotKey(url)) {
    throw new Error(`Snapshot URL marker does not match ${url}`);
  }
}

/**
 * Snapshot URLs enter through the importer's existing local tools route. The live URL remains
 * the identity used by the resolver, links and reports; local URLs are only transport.
 */
export async function openSnapshot(document, input) {
  const inputUrl = new URL(input, window.location.href);
  inputUrl.searchParams.delete('host');
  const marker = document.querySelector('meta[name="eds-snapshot-manifest"]')?.content;
  if (!inputUrl.pathname.startsWith(ROOT)) {
    if (marker) throw new Error(`Snapshots must be loaded from ${ROOT}`);
    return null;
  }
  if (inputUrl.origin !== window.location.origin || !marker) {
    throw new Error('Load a captured local snapshot with its manifest marker');
  }
  const manifestUrl = new URL(marker, inputUrl);
  if (manifestUrl.origin !== inputUrl.origin || !manifestUrl.pathname.startsWith(ROOT)
    || !manifestUrl.pathname.endsWith('/manifest.json') || manifestUrl.search || manifestUrl.hash) {
    throw new Error('Snapshot manifest must be inside the local snapshot folder');
  }
  const manifest = await read(manifestUrl.href, 'json');
  if (manifest.version !== 1 || !Array.isArray(manifest.pages) || !Array.isArray(manifest.assets)) {
    throw new Error('Invalid snapshot manifest: expected version 1, pages and assets arrays');
  }
  const pages = new Map();
  const files = new Set();
  manifest.pages.forEach((entry) => {
    const key = snapshotKey(entry.url);
    const file = localFile(entry.file, manifestUrl, 'pages');
    if (!entry.file.endsWith('.html') || !Number.isFinite(Date.parse(entry.capturedAt))) {
      throw new Error(`Invalid snapshot HTML file or capture time: ${entry.url}`);
    }
    if (pages.has(key) || files.has(file)) throw new Error(`Duplicate snapshot URL or file: ${entry.url}`);
    files.add(file);
    pages.set(key, { ...entry, file });
  });
  const assets = new Map();
  manifest.assets.forEach((entry) => {
    const url = new URL(entry.url);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || assets.has(url.href)) {
      throw new Error(`Invalid or duplicate snapshot asset: ${entry.url}`);
    }
    assets.set(url.href, localFile(entry.file, manifestUrl, 'assets'));
  });
  const entry = [...pages.values()].find((page) => page.file === inputUrl.href);
  if (!entry) throw new Error(`Snapshot input is not registered in its manifest: ${inputUrl.href}`);
  const remarks = [];
  const checkedAssets = new Map();

  const assetUrl = async (value, page) => {
    const original = new URL(value, page.url).href;
    const local = [...assets.values()].includes(original) ? original : assets.get(original);
    if (!local) throw new Error(`Missing captured asset for ${page.url}: ${value}`);
    if (!checkedAssets.has(local)) {
      checkedAssets.set(local, (async () => {
        const response = await fetch(local, { cache: 'no-store' });
        if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
          throw new Error(`Captured image unavailable or not an image: ${local} (HTTP ${response.status})`);
        }
      })());
    }
    await checkedAssets.get(local);
    return local;
  };

  const prepare = async (doc, page) => {
    assertPage(doc, page.url);
    // (a background image isn't always in a snapshot: the block that needs it reports it)
    liveContent(doc).querySelectorAll('[style]').forEach((node) => {
      const background = backgroundImage(node);
      const local = background && assets.get(new URL(background, page.url).href);
      if (local) node.setAttribute('data-background', local);
      // (for an Embed Code block, which keeps its styles)
      if (node.closest('.fr-view')) node.setAttribute('data-style', node.getAttribute('style'));
    });
    // Snapshots are data, never a second execution of the source site's scripts.
    doc.querySelectorAll('script, iframe, object, embed, base, link, style, source, meta[http-equiv]')
      .forEach((node) => node.remove());
    doc.querySelectorAll('*').forEach((node) => {
      [...node.attributes].filter(({ name }) => /^on/i.test(name) || name === 'style')
        .forEach(({ name }) => node.removeAttribute(name));
    });
    // (the content's images only: a downloaded page has the site's header and footer too)
    await Promise.all([...liveContent(doc).querySelectorAll('img')].map(async (img) => {
      const src = img.getAttribute('data-src') || img.getAttribute('src');
      const missing = src && (page.missingImages || []).includes(new URL(src, page.url).href);
      if (!src || missing) {
        remarks.push(`Image left out, ${missing ? `the source site doesn't have it: ${src}` : `it has no address on the source page (${img.getAttribute('alt') || 'no description'})`}`);
        img.remove();
        return;
      }
      const local = new URL(src, page.file).href;
      img.setAttribute('data-original', new URL(src, page.url).href);
      img.src = await assetUrl([...assets.values()].includes(local) ? local : src, page);
      img.removeAttribute('srcset');
      img.removeAttribute('data-src');
    }));
    const share = doc.querySelector('meta[property="og:image"]');
    if (share?.content && (page.missingImages || []).includes(new URL(share.content, page.url).href)) share.content = '';
    if (share?.content && !/\/meta_image_default\.[a-z]+$/i.test(share.content)) {
      share.content = await assetUrl(share.content, page);
    }
    remarks.push(`Snapshot: ${page.url}, captured ${page.capturedAt}`);
    return doc;
  };
  await prepare(document, entry);
  // Cache pristine documents, not mapper-mutated DOM, and never cache across import runs.
  const loaded = new Map();
  return {
    liveUrl: entry.url,
    remarks,
    asset: (url) => assets.get(url),
    async load(url) {
      const key = snapshotKey(url);
      const page = pages.get(key);
      if (!page) throw new Error(`Missing snapshot: ${url}; capture this category in the same folder`);
      if (!loaded.has(key)) {
        loaded.set(key, (async () => {
          const html = await read(page.file, 'text');
          const doc = new DOMParser().parseFromString(html, 'text/html');
          return prepare(doc, page);
        })());
      }
      return (await loaded.get(key)).cloneNode(true);
    },
  };
}

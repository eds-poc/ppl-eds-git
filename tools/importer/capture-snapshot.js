/*
 * Paste this file into DevTools on an authorized, fully loaded public live page. Run on a page with
 * a dropdown (e.g. the FAQ without ?faqId), it also saves the page of every dropdown option.
 */
(() => {
  const ORIGIN = 'https://www.plazapremiumlounge.com';
  const PANEL_ID = 'eds-snapshot-capture';
  const DEFAULT_IMAGE = /\/meta_image_default\.[a-z]+$/i;
  const OPTION_LINKS = '.contentWrapper .filter .dropdown-menu a[href]';
  // between the option pages' requests: the live site is the customer's
  const PAUSE = 300;
  // the site refusing or limiting requests: the remaining options aren't asked for
  const REFUSED = [401, 403, 429, 503];
  const key = (value) => {
    const url = new URL(value);
    if (url.origin !== ORIGIN || url.username || url.password) {
      throw new Error(`Capture only public pages on ${ORIGIN}`);
    }
    url.hash = '';
    url.searchParams.sort();
    return url.href;
  };
  const digest = async (value) => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
  };
  const write = async (folder, name, data) => {
    const file = await folder.getFileHandle(name, { create: true });
    const stream = await file.createWritable();
    await stream.write(data);
    await stream.close();
  };
  const readManifest = async (folder) => {
    let handle;
    try {
      handle = await folder.getFileHandle('manifest.json');
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
      return { version: 1, pages: [], assets: [] };
    }
    const manifest = JSON.parse(await (await handle.getFile()).text());
    if (manifest.version !== 1 || !Array.isArray(manifest.pages)
      || !Array.isArray(manifest.assets)) {
      throw new Error('Invalid manifest.json in the selected folder');
    }
    return manifest;
  };

  const selectedOption = (doc) => (doc.querySelector('.contentWrapper .filter .dropdown-toggle')
    ?.textContent || '').replace(/\s+/g, ' ').trim();

  /**
   * The pages of the page's dropdown options: the same path with the option's parameter. None on an
   * option's own page (its menu links back to the default page under an id of its own).
   */
  const optionUrls = (doc, url) => {
    const page = new URL(url);
    const links = [...doc.querySelectorAll(OPTION_LINKS)]
      .map((a) => new URL(a.getAttribute('href'), url))
      .filter((link) => link.search && link.origin === page.origin
        && link.pathname === page.pathname);
    if (links.some((link) => [...link.searchParams.keys()].some((k) => page.searchParams.has(k)))) {
      return [];
    }
    return [...new Set(links.map((link) => key(link.href)))];
  };

  /** Saves one page and its images, and registers it in the manifest. */
  async function capturePage(doc, url, folder, manifest) {
    const unavailable = /just a moment|attention required|access denied|forbidden|404|not found|sign in|log ?in/i;
    const source = doc.querySelector('.contentWrapper');
    if (unavailable.test(doc.title)) {
      throw new Error('Do not capture login, challenge or error pages.');
    }
    if (!source?.querySelector('.title-wrapper, .accordion')) {
      throw new Error('Expected FAQ content is missing from .contentWrapper. Wait for the page to finish loading.');
    }
    if (source.querySelector('input[type="password"]')) {
      throw new Error('Captured content contains password controls; do not capture login or private content.');
    }
    const link = doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
    const canonical = link ? new URL(link, url).href : '';
    if (canonical && new URL(canonical).pathname.replace(/\/+$/, '') !== new URL(url).pathname.replace(/\/+$/, '')) {
      throw new Error('Canonical path differs from this page; refusing to capture a redirect/error page.');
    }
    const pages = await folder.getDirectoryHandle('pages', { create: true });
    const assetFolder = await folder.getDirectoryHandle('assets', { create: true });
    const output = document.implementation.createHTMLDocument(doc.title);
    output.documentElement.lang = doc.documentElement.lang;
    const addMeta = (name, content, property = false) => {
      const meta = output.createElement('meta');
      meta.setAttribute(property ? 'property' : 'name', name);
      meta.content = content;
      output.head.append(meta);
    };
    output.head.insertAdjacentHTML('afterbegin', '<meta charset="utf-8">');
    const policy = output.createElement('meta');
    policy.httpEquiv = 'Content-Security-Policy';
    policy.content = "default-src 'none'; img-src 'self'; form-action 'none'; base-uri 'none'";
    output.head.append(policy);
    addMeta('description', doc.querySelector('meta[name="description"]')?.content || '');
    addMeta('eds-snapshot-url', url);
    addMeta('eds-snapshot-manifest', '../manifest.json');
    const canonicalLink = output.createElement('link');
    canonicalLink.rel = 'canonical';
    canonicalLink.href = canonical || url;
    output.head.append(canonicalLink);
    const content = source.cloneNode(true);
    content.querySelectorAll(`header, footer, nav, script, style, noscript, iframe, object, embed,
      link, base, source, meta, #${PANEL_ID}, .newsletter-wrapper, .modal, .ui-datepicker,
      #onetrust-consent-sdk, .ra-festive, input, textarea, select`).forEach((node) => node.remove());
    [content, ...content.querySelectorAll('*')].forEach((node) => {
      [...node.attributes].filter(({ name }) => /^on/i.test(name)
        || ['style', 'srcset', 'action', 'formaction', 'srcdoc'].includes(name))
        .forEach(({ name }) => node.removeAttribute(name));
    });
    content.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href');
      if (href && !href.startsWith('#')) {
        const target = new URL(href, url);
        if (!['http:', 'https:', 'mailto:', 'tel:'].includes(target.protocol)) {
          throw new Error(`Unsupported link protocol: ${target.protocol}`);
        }
        a.setAttribute('href', target.href);
      }
    });
    const capturedAssets = new Map(manifest.assets.map((asset) => [asset.url, asset]));
    const saved = new Map();
    const saveAsset = async (value) => {
      const assetUrl = new URL(value, url);
      if (!['http:', 'https:'].includes(assetUrl.protocol) || assetUrl.username || assetUrl.password) {
        throw new Error(`Unsupported image URL: ${value}`);
      }
      if (!saved.has(assetUrl.href)) {
        saved.set(assetUrl.href, (async () => {
          // Ordinary browser access only. Cross-origin restrictions must be respected.
          const response = await fetch(assetUrl.href, { credentials: 'same-origin' });
          const type = response.headers.get('content-type')?.split(';')[0];
          const extensions = {
            'image/png': 'png',
            'image/jpeg': 'jpg',
            'image/webp': 'webp',
            'image/gif': 'gif',
            'image/avif': 'avif',
          };
          if (!response.ok || !extensions[type]) {
            throw new Error(`Cannot capture image ${assetUrl.href}: HTTP ${response.status}, ${type || 'unknown type'}. Provide an accessible raster image.`);
          }
          const blob = await response.blob();
          const image = await createImageBitmap(blob);
          image.close();
          const file = `${await digest(assetUrl.href)}.${extensions[type]}`;
          await write(assetFolder, file, blob);
          capturedAssets.set(assetUrl.href, { url: assetUrl.href, file: `assets/${file}` });
          return `../assets/${file}`;
        })());
      }
      return saved.get(assetUrl.href);
    };
    // Sequential writes avoid concurrent filesystem writes and excessive source requests.
    // eslint-disable-next-line no-restricted-syntax
    for (const img of content.querySelectorAll('img')) {
      const src = img.getAttribute('data-src') || img.getAttribute('src');
      if (!src) throw new Error('A content image has no source; load the page fully before capture.');
      // eslint-disable-next-line no-await-in-loop
      img.setAttribute('src', await saveAsset(src));
      [...img.attributes].filter(({ name }) => !['src', 'alt'].includes(name))
        .forEach(({ name }) => img.removeAttribute(name));
    }
    const share = doc.querySelector('meta[property="og:image"]')?.content;
    if (share && !DEFAULT_IMAGE.test(share)) {
      await saveAsset(share);
      addMeta('og:image', new URL(share, url).href, true);
    }
    output.body.append(content);
    const file = `${await digest(url)}.html`;
    const entry = {
      url,
      file: `pages/${file}`,
      capturedAt: new Date().toISOString(),
      requiredUrls: optionUrls(doc, url),
    };
    await write(pages, file, `<!doctype html>\n${output.documentElement.outerHTML}`);
    manifest.pages = [...manifest.pages.filter((page) => key(page.url) !== url), entry];
    manifest.assets = [...capturedAssets.values()];
    // Commit the manifest last: failed captures must not register as successful pages.
    await write(folder, 'manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
    return entry;
  }

  /** An option's page, as the browser session the user opened the live page in gets it. */
  async function readOption(url) {
    const response = await fetch(url, { credentials: 'same-origin' });
    if (!response.ok) {
      throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    }
    if (!response.headers.get('content-type')?.includes('text/html')) throw new Error('not an HTML page');
    if (response.redirected && key(response.url) !== url) {
      throw new Error(`redirected to ${response.url}`);
    }
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (selectedOption(doc) === selectedOption(document)) {
      throw new Error('the site answered with the default option\'s content');
    }
    return doc;
  }

  async function capture(folder, progress) {
    const url = key(window.location.href);
    const manifest = await readManifest(folder);
    const entry = await capturePage(document, url, folder, manifest);
    const options = entry.requiredUrls;
    const failed = [];
    let refused = '';
    // eslint-disable-next-line no-restricted-syntax
    for (const [i, option] of options.entries()) {
      if (refused) failed.push(`${option}: not requested (${refused})`);
      else {
        progress(`Capturing dropdown option ${i + 1} of ${options.length}...\n${option}`);
        try {
          // eslint-disable-next-line no-await-in-loop
          await new Promise((resolve) => { setTimeout(resolve, PAUSE); });
          // eslint-disable-next-line no-await-in-loop
          await capturePage(await readOption(option), option, folder, manifest);
        } catch (error) {
          failed.push(`${option}: ${error.message}`);
          if (REFUSED.includes(error.status)) refused = `the site refused: ${error.message}`;
        }
      }
    }
    return { entry, options, failed };
  }

  document.getElementById(PANEL_ID)?.remove();
  const panel = document.createElement('aside');
  panel.id = PANEL_ID;
  panel.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;background:white;color:black;padding:16px;max-width:480px;max-height:70vh;overflow:auto;border:2px solid black;font:14px sans-serif';
  const button = document.createElement('button');
  button.textContent = 'Capture page and dropdown options';
  const status = document.createElement('pre');
  status.style.whiteSpace = 'pre-wrap';
  status.textContent = 'Run on the default page (no option selected) to save every dropdown option too. Choose the capture-set folder. Do not capture private or personalized pages.';
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      if (!window.showDirectoryPicker) throw new Error('Use desktop Chrome or Edge with directory access support.');
      const folder = await window.showDirectoryPicker({ mode: 'readwrite', id: 'eds-snapshots' });
      status.textContent = 'Capturing HTML and images...';
      const { entry, options, failed } = await capture(folder, (message) => {
        status.textContent = message;
      });
      const optionPage = !options.length && document.querySelector(OPTION_LINKS);
      status.textContent = [
        `Saved ${1 + options.length - failed.length} of ${1 + options.length} page(s)`,
        ...(failed.length ? ['Dropdown options NOT saved (open each one and run this helper on it, same folder):', ...failed] : []),
        optionPage
          ? 'This is one dropdown option only. Import the default page, not this one.'
          : `Import: http://localhost:3001/tools/importer/bd-snapshots/${folder.name || '<set>'}/${entry.file}`,
      ].join('\n');
    } catch (error) {
      status.textContent = `Capture failed: ${error.message}`;
      // eslint-disable-next-line no-console
      console.error('Snapshot capture failed', error);
    } finally {
      button.disabled = false;
    }
  });
  panel.append(button, status);
  document.body.append(panel);
})();

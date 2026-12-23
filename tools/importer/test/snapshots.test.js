/* global WebImporter */
import importer from '../import.js';
import references from '../multilingual/references.js';
import { openSnapshot } from '../multilingual/snapshots.js';

const originalFetch = window.fetch;
const { origin } = window.location;
const base = `${origin}/tools/importer/bd-snapshots/test/`;
const live = 'https://www.plazapremiumlounge.com/zh-cn/frequently-asked-questions';
const image = 'https://www.plazapremiumlounge.com/example.png';
const canvas = document.createElement('canvas');
canvas.width = 1;
canvas.height = 1;
const png = await new Promise((resolve) => { canvas.toBlob(resolve); });
const reference = references.pages['/en-uk/frequently-asked-questions'];
const categories = reference.sections.filter((section) => section.data['section-id']);
const ids = categories.map((section) => section.data['section-id']).filter((id) => id !== 'default');
const results = [];
const check = (condition, message) => { if (!condition) throw new Error(message); };
const parse = (html) => new DOMParser().parseFromString(html, 'text/html');
let manifest;
let documents;
let asked;

function fixture(id = 'default') {
  const url = id === 'default' ? live : `${live}?faqId=${id}`;
  const ref = categories.find((section) => section.data['section-id'] === id).items[0];
  return `<!doctype html><html lang="zh-hans"><head><title>Captured FAQ</title>
    <link rel="canonical" href="${live}">
    <meta name="description" content="Captured description">
    <meta name="eds-snapshot-url" content="${url}">
    <meta name="eds-snapshot-manifest" content="../manifest.json">
    <meta property="og:image" content="${image}">
    </head><body><div class="contentWrapper">
    <section class="faq"><div class="title-wrapper"><h1>Captured FAQ</h1></div>
    <div class="filter">Captured label <div class="dropdown">
      <button class="dropdown-toggle">Captured ${id}</button>
      <div class="dropdown-menu">${ids.map((value) => `<a href="${live}?faqId=${value}">Captured ${value}</a>`).join('')}</div>
    </div></div>
    <div class="accordion">${ref.rows.map((_, i) => `<div class="accordion-item">
      <h2 class="accordion-button">Question ${id}-${i}</h2>
      <div class="accordion-body"><p>Answer ${id}-${i}</p><a href="/contact-us/">Contact</a></div>
    </div>`).join('')}</div>
    <div class="card-wrapper"><div class="card"><p>Captured help</p>
      <img src="../assets/example.png" alt="Captured image"></div>
      <div class="card"><p>Captured contact</p></div></div>
    </section></div></body></html>`;
}

function reset() {
  manifest = {
    version: 1,
    pages: ['default', ...ids].map((id) => ({
      url: id === 'default' ? live : `${live}?faqId=${id}`,
      file: `pages/${id}.html`,
      capturedAt: '2026-12-22T06:00:00Z',
    })),
    assets: [{ url: image, file: 'assets/example.png' }],
  };
  documents = new Map(['default', ...ids].map((id) => [`${base}pages/${id}.html`, fixture(id)]));
  asked = [];
  window.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' ? input : input.url || input.href, origin);
    url.searchParams.delete('host');
    asked.push(url.href);
    if (url.href === `${base}manifest.json`) return Response.json(manifest);
    if (documents.has(url.href)) return new Response(documents.get(url.href), { headers: { 'content-type': 'text/html' } });
    if (url.href === `${base}assets/example.png`) return new Response(png, { headers: { 'content-type': 'image/png' } });
    if (url.origin === origin && !url.pathname.startsWith('/tools/importer/bd-snapshots/')) {
      return originalFetch(input, options);
    }
    throw new Error(`Unexpected network request: ${url.href}`);
  };
}

const transform = () => importer.transform({
  document: parse(documents.get(`${base}pages/default.html`)),
  url: `${base}pages/default.html?host=${encodeURIComponent(origin)}`,
  params: { originalURL: `${base}pages/default.html` },
});

async function rejects(action, pattern) {
  try {
    await action();
  } catch (error) {
    check(pattern.test(error.message), `Wrong error: ${error.message}`);
    return;
  }
  throw new Error(`Expected failure: ${pattern}`);
}

async function test(name, action) {
  reset();
  try {
    await action();
    results.push({ name, pass: true });
  } catch (error) {
    results.push({ name, pass: false, error: (error.stack || error.message).slice(0, 1500) });
  } finally {
    window.fetch = originalFetch;
  }
  document.getElementById('results').textContent = JSON.stringify(results, null, 2);
}

async function captureFixture(doc, url, files = new Map()) {
  const snippet = await (await originalFetch('../capture-snapshot.js')).text();
  const directory = (prefix = '') => ({
    async getDirectoryHandle(name) { return directory(`${prefix}${name}/`); },
    async getFileHandle(name, options = {}) {
      const path = `${prefix}${name}`;
      if (!options.create && !files.has(path)) throw new DOMException('Missing', 'NotFoundError');
      return {
        async getFile() { return new Blob([files.get(path)]); },
        async createWritable() {
          return {
            async write(data) { files.set(path, data); },
            async close() { return undefined; },
          };
        },
      };
    },
  });
  // Execute the actual paste-in snippet against a public-page fixture and an in-memory picker.
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', snippet)({
    location: { href: url },
    showDirectoryPicker: async () => directory(),
  }, doc);
  const status = doc.querySelector('#eds-snapshot-capture pre');
  await new Promise((resolve, reject) => {
    let timer;
    const observer = new MutationObserver(() => {
      if (/^(Saved |Capture failed:)/.test(status.textContent)) {
        clearTimeout(timer);
        observer.disconnect();
        resolve();
      }
    });
    timer = setTimeout(() => {
      observer.disconnect();
      reject(new Error('Capture did not complete'));
    }, 10000);
    observer.observe(status, { childList: true });
    doc.querySelector('#eds-snapshot-capture button').click();
  });
  return { files, status: status.textContent };
}

await test('Browser capture saves sanitized HTML, images, category URLs and merges recaptures', async () => {
  window.fetch = async () => new Response(png, { headers: { 'content-type': 'image/png' } });
  const makeDoc = (id) => parse(fixture(id).replace('../assets/example.png', image)
    .replace('class="contentWrapper"', 'class="contentWrapper" onclick="alert(1)"'));
  const first = await captureFixture(makeDoc('default'), live);
  check(first.status.startsWith('Saved '), first.status);
  const second = await captureFixture(makeDoc(ids[0]), `${live}?faqId=${ids[0]}`, first.files);
  check(second.status.startsWith('Saved '), second.status);
  const savedManifest = JSON.parse(second.files.get('manifest.json'));
  check(savedManifest.pages.length === 2 && savedManifest.assets.length === 1, 'Manifest lost pages or duplicated images');
  const captured = parse(second.files.get(savedManifest.pages[0].file));
  check(!captured.querySelector('script, [onclick]'), 'Executable content survived capture');
  check(captured.querySelector('img').getAttribute('src').startsWith('../assets/'), 'Image is not local');
  check(savedManifest.pages[0].requiredUrls.length === ids.length, 'Category discovery incomplete');
  const third = await captureFixture(makeDoc('default'), live, second.files);
  check(JSON.parse(third.files.get('manifest.json')).pages.length === 2, 'Recapture duplicated the page');
  // eslint-disable-next-line no-restricted-syntax
  for (const id of ids.slice(1)) {
    // eslint-disable-next-line no-await-in-loop
    const category = await captureFixture(makeDoc(id), `${live}?faqId=${id}`, third.files);
    check(category.status.startsWith('Saved '), category.status);
  }
  window.fetch = async (input) => {
    const href = String(input);
    if (!href.startsWith(base)) throw new Error(`Unexpected request: ${href}`);
    const data = third.files.get(href.slice(base.length));
    check(data !== undefined, `Missing captured file: ${href}`);
    return new Response(data, { headers: { 'content-type': data instanceof Blob ? data.type : 'application/json' } });
  };
  const entry = JSON.parse(third.files.get('manifest.json')).pages.find((page) => page.url === live);
  const [result] = await importer.transform({
    document: parse(third.files.get(entry.file)),
    url: `${base}${entry.file}`,
  });
  check(result.report['Import Status'] === 'Imported', result.report.Remarks);
});

// the live site: each option's page, and the image; `answer` overrides an option's response
const liveSite = (answer = () => null) => async (input) => {
  const url = new URL(String(input));
  asked.push(url.href);
  if (url.href === image) return new Response(png, { headers: { 'content-type': 'image/png' } });
  const id = url.searchParams.get('faqId');
  return answer(id) || new Response(fixture(id).replace('../assets/example.png', image), { headers: { 'content-type': 'text/html; charset=utf-8' } });
};
const liveDoc = (id) => parse(fixture(id).replace('../assets/example.png', image));
const savedUrls = (files) => JSON.parse(files.get('manifest.json')).pages.map((page) => page.url);

await test('One capture of the default page saves every dropdown option, and imports complete', async () => {
  window.fetch = liveSite();
  const { files, status } = await captureFixture(liveDoc('default'), live);
  check(status.startsWith(`Saved ${ids.length + 1} of ${ids.length + 1}`), status);
  check(savedUrls(files).length === ids.length + 1, 'An option is missing from the manifest');
  const { pages, assets } = JSON.parse(files.get('manifest.json'));
  documents = new Map(pages.map((page) => [`${base}${page.file}`, files.get(page.file)]));
  window.fetch = async (input) => {
    const data = files.get(String(input).slice(base.length));
    check(String(input).startsWith(base) && data !== undefined, `Unexpected request: ${input}`);
    return new Response(data, { headers: { 'content-type': data instanceof Blob ? data.type : 'text/html' } });
  };
  const { file } = pages.find((page) => page.url === live);
  const [result] = await importer.transform({ document: parse(files.get(file)), url: `${base}${file}` });
  check(assets.length === 1 && result.report['Import Status'] === 'Imported', result.report.Remarks);
  ids.forEach((id) => check(result.element.textContent.includes(`Answer ${id}-0`), `Missing option ${id}`));
});

await test('An option that fails, or gets the default content, is reported; the others are saved', async () => {
  window.fetch = liveSite((id) => {
    if (id === ids[0]) return new Response('Gone', { status: 404 });
    if (id === ids[1]) return new Response(fixture(), { headers: { 'content-type': 'text/html' } });
    return null;
  });
  const { files, status } = await captureFixture(liveDoc('default'), live);
  check(status.startsWith(`Saved ${ids.length - 1} of ${ids.length + 1}`), status);
  check(status.includes(`faqId=${ids[0]}: HTTP 404`) && status.includes(`faqId=${ids[1]}: the site answered with the default`), status);
  check(![ids[0], ids[1]].some((id) => savedUrls(files).includes(`${live}?faqId=${id}`)), 'A failed option was registered');
});

await test('A refusal by the site stops the remaining option requests', async () => {
  window.fetch = liveSite(() => new Response('Just a moment...', { status: 403 }));
  const { files, status } = await captureFixture(liveDoc('default'), live);
  check(asked.filter((url) => url.includes('faqId')).length === 1, `Kept asking: ${asked}`);
  check(savedUrls(files).length === 1 && status.includes('not requested'), status);
});

await test('Run on an option page, the helper saves that page only', async () => {
  window.fetch = liveSite();
  const { files, status } = await captureFixture(liveDoc(ids[0]), `${live}?faqId=${ids[0]}`);
  check(savedUrls(files).length === 1 && !asked.some((url) => url.includes('faqId')), status);
  check(status.includes('Import the default page'), status);
});

await test('Browser capture never commits a manifest after image access fails', async () => {
  window.fetch = async () => new Response('Forbidden', { status: 403 });
  const result = await captureFixture(parse(fixture().replace('../assets/example.png', image)), live);
  check(result.status.includes('Capture failed:') && result.status.includes('HTTP 403'), result.status);
  check(!result.files.has('manifest.json'), 'Failed capture committed a manifest');
});

await test('Browser capture rejects challenge pages without saving them', async () => {
  const result = await captureFixture(parse(fixture().replace('<title>Captured FAQ', '<title>Just a moment')), live);
  check(result.status.includes('Capture failed:') && !result.files.size, result.status);
});

await test('A shared login modal outside the captured content does not block a public FAQ', async () => {
  window.fetch = async () => new Response(png, { headers: { 'content-type': 'image/png' } });
  const doc = parse(fixture().replace(
    '</body>',
    '<div class="modal" hidden><label>Private login</label><input type="password"></div></body>',
  ));
  const result = await captureFixture(doc, live);
  check(result.status.startsWith('Saved '), result.status);
  const entry = JSON.parse(result.files.get('manifest.json')).pages[0];
  const html = result.files.get(entry.file);
  check(!html.includes('Private login') && !html.includes('type="password"'), 'Login modal was captured');
});

await test('Password controls inside the captured content still block capture', async () => {
  const doc = parse(fixture().replace(
    'class="contentWrapper">',
    'class="contentWrapper"><input type="password">',
  ));
  const result = await captureFixture(doc, live);
  check(result.status.includes('contains password controls') && !result.files.size, result.status);
});

await test('Complete FAQ preserves its destination, 9 sections, 10 blocks and captured content', async () => {
  const [result] = await transform();
  check(result.path === '/zh-cn/frequently-asked-questions', result.path);
  check(result.element.querySelectorAll('hr').length === 8, 'Expected 9 sections');
  const blocks = [...result.element.querySelectorAll('table')].filter((table) => !/Metadata/.test(table.rows[0].textContent));
  check(blocks.length === 10, `Expected 10 blocks, got ${blocks.length}`);
  check(result.report['Import Status'] === 'Imported', result.report.Remarks);
  ids.forEach((id) => check(result.element.textContent.includes(`Answer ${id}-0`), `Missing category ${id}`));
  check(result.element.querySelector('a').getAttribute('href') === '/zh-cn/contact-us', 'Link resolved against localhost');
  check(result.element.querySelector('img').src === `${base}assets/example.png`, 'Image is not local');
  check(result.report['Live Page URL'] === live && result.report.Remarks.includes('captured 2026'), 'Missing provenance');
  check(asked.every((url) => url.startsWith(base)), 'Unexpected live request');
});

await test('Missing category is Incomplete, never a live fallback', async () => {
  manifest.pages = manifest.pages.filter((page) => page.url !== `${live}?faqId=${ids[0]}`);
  const [result] = await transform();
  check(result.report['Import Status'] === 'Incomplete', result.report.Remarks);
  check(result.report.Remarks.includes('Missing snapshot:'), result.report.Remarks);
  check(asked.every((url) => url.startsWith(base)), 'Unexpected live request');
});

await test('A category snapshot cannot be mistaken for the main FAQ page', async () => {
  await rejects(() => importer.transform({
    document: parse(fixture(ids[0])),
    url: `${base}pages/${ids[0]}.html`,
  }), /Start snapshot import from the default page/);
});

await test('A captured dropdown option without an English section needs review', async () => {
  const url = `${base}pages/default.html`;
  documents.set(url, fixture().replace(
    '<div class="dropdown-menu">',
    `<div class="dropdown-menu"><a href="${live}?faqId=999">Additional category</a>`,
  ));
  const [result] = await transform();
  check(result.report['Import Status'] === 'Needs Review'
    && result.report.Remarks.includes('999'), result.report.Remarks);
});

await test('Additional category content is reported, repeated page scaffolding is not', async () => {
  const url = `${base}pages/${ids[0]}.html`;
  documents.set(url, documents.get(url).replace('</div></body>', '<p>Unmapped category detail</p></div></body>'));
  const [result] = await transform();
  check(result.report['Content Validation'] === 'Fail'
    && result.report.Remarks.includes('Unmapped category detail'), result.report.Remarks);
});

await test('Manifest traversal, duplicate URLs and reused files are rejected', async () => {
  manifest.pages[0].file = 'pages/../secret.html';
  await rejects(transform, /Invalid snapshot pages path/);
  reset();
  manifest.pages.push({ ...manifest.pages[0] });
  await rejects(transform, /Duplicate snapshot/);
  reset();
  manifest.pages[1].file = manifest.pages[0].file;
  await rejects(transform, /Duplicate snapshot/);
});

await test('Wrong language, challenge HTML and mismatched URL markers are rejected', async () => {
  const url = `${base}pages/default.html`;
  documents.set(url, fixture().replace('lang="zh-hans"', 'lang="en"'));
  await rejects(transform, /Invalid snapshot/);
  documents.set(url, fixture().replace('<title>Captured FAQ', '<title>Just a moment'));
  await rejects(transform, /challenge/);
  documents.set(url, fixture().replace(`name="eds-snapshot-url" content="${live}"`, `name="eds-snapshot-url" content="${live}?faqId=wrong"`));
  await rejects(transform, /URL marker/);
});

await test('Missing or unavailable captured assets stop a clean import', async () => {
  manifest.assets = [];
  await rejects(transform, /Missing captured asset/);
  reset();
  const delegate = window.fetch;
  window.fetch = (input, options) => (String(input).includes('/assets/')
    ? Promise.resolve(new Response('Missing', { status: 404 })) : delegate(input, options));
  await rejects(transform, /Captured image unavailable/);
});

await test('Category query identities are distinct and cached documents cannot leak mutations', async () => {
  const source = await openSnapshot(parse(fixture()), `${base}pages/default.html`);
  const first = await source.load(`${live}?faqId=${ids[0]}`);
  first.body.replaceChildren();
  const again = await source.load(`${live}?faqId=${ids[0]}`);
  const other = await source.load(`${live}?faqId=${ids[1]}`);
  check(again.body.textContent.includes(`Answer ${ids[0]}-0`), 'Cached document was mutated');
  check(other.body.textContent.includes(`Answer ${ids[1]}-0`), 'Wrong query snapshot');
});

await test('Live input remains live, and a local snapshot without a marker fails explicitly', async () => {
  const doc = parse('<title>Ordinary live page</title>');
  check(await openSnapshot(doc, live) === null && asked.length === 0, 'Live behavior changed');
  await rejects(() => openSnapshot(doc, `${base}pages/default.html`), /manifest marker/);
});

await test('A staging page: its links are relative, and hidden email addresses are put back', async () => {
  const staging = 'https://www.ppl2-stg.plazapremiumlounge.com';
  const hide = (email) => `2a${[...email].map((c) => (c.charCodeAt(0) ^ 0x2a).toString(16).padStart(2, '0')).join('')}`; // eslint-disable-line no-bitwise
  const hex = hide('a.b@example.com');
  const hidden = `<p>Write to <a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="${hex}">[email&#160;protected]</a>,
    <a href="/cdn-cgi/l/email-protection#${hex}"><span class="__cf_email__" data-cfemail="${hex}">[email&#160;protected]</span></a>
    or <a href="${live}">live</a></p>`;
  const page = (id) => fixture(id).replace(/<meta name="eds-snapshot[^>]*>/g, '').replaceAll(new URL(live).origin, staging)
    .replace('../assets/example.png', `${staging}/example.png`)
    .replace(`<p>Answer ${id}-0</p>`, `<p>Answer ${id}-0</p>${hidden}`);
  window.fetch = async (input) => new Response(page(new URL(input).searchParams.get('faqId')));
  const url = `${staging}${new URL(live).pathname}`;
  const [result] = await importer.transform({ document: parse(page('default')), url, params: { originalURL: url } });
  const hrefs = [...result.element.querySelectorAll('a')].map((a) => a.getAttribute('href'));
  check(!hrefs.some((href) => /ppl2-stg|cdn-cgi|^https?:/.test(href)), `Not relative: ${hrefs}`);
  check(hrefs.includes('/zh-cn/contact-us') && hrefs.includes('mailto:a.b@example.com'), `Missing links: ${hrefs}`);
  check(result.element.textContent.includes('Write to a.b@example.com,') && !/protected/.test(result.element.textContent), 'Email still hidden');
  check(result.report['Import Status'] === 'Imported', result.report.Remarks.slice(0, 600));
});

await test('Snapshot output converts through the real XWalk JCR converter and package generator', async () => {
  const components = {};
  const names = { models: 'component-models', definition: 'component-definition', filters: 'component-filters' };
  await Promise.all(Object.entries(names).map(async ([name, file]) => {
    components[name] = await (await originalFetch(`/${file}.json`)).json();
  }));
  const out = await WebImporter.md2jcr(
    `${base}pages/default.html`,
    parse(fixture()),
    importer,
    {
      components,
      originalURL: `${base}pages/default.html`,
      sitePath: '/content/ppl-eds-git',
      assetPath: '/content/dam/ppl-eds',
    },
  );
  const result = Array.isArray(out) ? out[0] : out;
  check(result.jcr && result.md, 'Missing JCR or Markdown output');
  check(result.jcr.includes('Question') && result.jcr.includes(`${base}assets/`), 'Missing content or captured image reference');
  const saved = new Map();
  const directory = (prefix = '') => ({
    async getDirectoryHandle(name) { return directory(`${prefix}${name}/`); },
    async getFileHandle(name) {
      return {
        async createWritable() {
          return {
            async write(data) { saved.set(`${prefix}${name}`, data); },
            async close() { return undefined; },
          };
        },
      };
    },
  });
  const assets = WebImporter.JCRUtils.getAssetUrlsFromMarkdown(result.md);
  check(assets.length > 0, 'No package assets discovered');
  await WebImporter.JCRUtils.createJcrPackage(
    directory(),
    [{
      type: 'jcr', path: result.path, data: result.jcr, url: live,
    }],
    assets,
    '/content/ppl-eds-git',
    '/content/dam/ppl-eds',
  );
  check([...saved.keys()].some((name) => name.endsWith('.zip')), `No package ZIP: ${[...saved.keys()]}`);
  const pageXml = [...saved.entries()].find(([name]) => name.endsWith('/zh-cn/frequently-asked-questions/.content.xml'))?.[1];
  check(typeof pageXml === 'string' && pageXml.includes('/content/dam/ppl-eds/')
    && !pageXml.includes('localhost:'), 'Packaged page contains missing DAM references or localhost URLs');
  check(asked.every((url) => new URL(url).origin === origin), 'Package attempted a live request');
});

window.snapshotTestResults = results;
document.title = results.every((result) => result.pass) ? 'PASS: snapshot tests' : 'FAIL: snapshot tests';

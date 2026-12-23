// Live page addresses to an AEM package (import-pages.mjs), on made-up pages: no site is contacted.
// Usage: node --test tools/importer/test/import-pages.test.mjs
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, resolve } from 'node:path';
import JSZip from 'jszip';
import { JSDOM } from 'jsdom';
import { checkContent } from '../aem-content.mjs';
import { readArguments, snapshotFolder } from '../download-pages.mjs';
import { importPages } from '../import-pages.mjs';
import {
  AEM_IMAGES, AEM_SITE, CONTENT_ORIGIN, EDS_PREVIEW_ORIGIN, LIVE_ORIGIN,
} from '../multilingual/config.js';
import PAGE_TYPES from '../multilingual/page-types.js';

const SET = 'automated-test';
const temp = mkdtempSync(resolve(tmpdir(), 'import-pages-test-'));
const headersFile = resolve(temp, 'headers.json');
writeFileSync(headersFile, '{"Authorization":"Basic dGVzdDp0ZXN0"}');
const options = { set: SET, headersFile };
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const folders = new Set();
let site;
let asked;

const row = (...cells) => `<div>${cells.map((c) => `<div>${c}</div>`).join('')}</div>`;
const block = (cls, ...rows) => `<div class="${cls}">${rows.join('')}</div>`;
const page = (path, content) => `<!doctype html><html lang="ja"><head><title>ページ</title><link rel="canonical" href="${path}"></head>
  <body><header><img src="/logo.png"></header><div class="contentWrapper">${content}</div><footer></footer></body></html>`;
const faq = (selected, menu, answer) => page('/ja-jp/test-faq', `<div class="title-wrapper"><h2>よくある質問</h2></div>
  <div class="filter">表示 <div class="dropdown"><a class="dropdown-toggle">${selected}</a><ul class="dropdown-menu">
  ${menu.map(([id, name]) => `<li><a href="${CONTENT_ORIGIN}:443/ja-jp/test-faq?faqId=${id}">${name}</a></li>`).join('')}</ul></div></div>
  <div class="accordion"><div class="accordion-item"><button class="accordion-button">質問</button><div class="accordion-body"><p>${answer}</p></div></div></div>`);

const about = (extra = '') => page('/ja-jp/test-about', `<div class="title-wrapper"><h2><small>価値</small><p>革新</p><p>協力</p></h2></div>
  <div class="featured-card" style="background-image: url(/bg.png)"><div><small>創業者</small><h2>宋</h2><p>紹介</p></div><img src="/founder.png" alt="宋"></div>${extra}`);

const listing = page('/ja-jp/test-listing', `<div class="title-wrapper"><h2>娯楽</h2></div><div class="fs-5"><p>一<br><br>二</p></div>
  <div class="newsListing">${['bg', 'founder'].map((name) => `<div class="offerCarousel-item"><div class="offerImg" style="background-image: url('/${name}.png')"></div>
  <h4>${name}</h4><div><p>説明</p><p><em>注</em></p></div></div>`).join('')}</div>`);

const ENGLISH = {
  '/en-uk/test-listing': `<div>${block('title', row('<h2>Fun</h2>'), row(''), row(''))}${block('columns text-large', row('One<br><br>Two'))}</div>
    <div>${block('cards large', row('<picture><img src="a.png"></picture>', '<h3>A</h3><p>Text</p>'))}</div>`,
  '/en-uk/test-faq': `<div>${block('title', row('<h2>FAQ</h2>'), row(''), row(''))}
    ${block('dropdown', row('label', 'Show'), row('namespace', 'faqId'), row('options', '<ul><li>General</li><li>Booking | 7</li></ul>'))}</div>
    <div data-section-id="default">${block('accordion', row('Q', 'A'))}</div>
    <div data-section-id="7" data-background="grey" class="band">${block('accordion', row('Q', 'A'))}</div>`,
  '/en-uk/test-about': `<div>${block('title large-multiline-heading', row('VALUES'), row('<h2>New<br>Team</h2>'), row(''))}
    ${block('featured-carousel rounded', row('<picture><img src="b.png"></picture>'), row('<p>FOUNDER</p><h2>Song</h2><p>Text</p>', '<picture><img src="f.png"></picture>'))}</div>`,
};

beforeEach(() => {
  rmSync(snapshotFolder(SET), { recursive: true, force: true });
  site = {
    '/ja-jp/test-faq': faq('全般', [['7', '予約']], '全般の答え'),
    '/ja-jp/test-faq?faqId=7': faq('予約', [['1', '全般']], '予約の答え'),
    '/ja-jp/test-about': about(),
    '/ja-jp/test-listing': listing,
    '/bg.png': Buffer.concat([PIXEL, Buffer.from('background')]),
    '/founder.png': PIXEL,
  };
  asked = [];
  globalThis.fetch = async (address, { headers = {} } = {}) => {
    const { origin, pathname, search } = new URL(address);
    if (origin === EDS_PREVIEW_ORIGIN) {
      if (pathname === '/query-index.json') return Response.json({ data: Object.keys(ENGLISH).map((path) => ({ path })) });
      if (pathname.includes('/broken')) return new Response('', { status: 500 });
      const html = ENGLISH[pathname.replace('.plain.html', '')];
      return new Response(html || '', { status: html ? 200 : 404 });
    }
    assert.equal(origin, CONTENT_ORIGIN, `Unexpected request: ${address}`);
    asked.push(`${pathname}${search}`);
    assert.equal(headers.authorization, 'Basic dGVzdDp0ZXN0');
    const body = site[`${pathname}${search}`];
    if (body instanceof Response) return body;
    return new Response(body ?? '', { status: body ? 200 : 404, headers: { 'content-type': Buffer.isBuffer(body) ? 'image/png' : 'text/html' } });
  };
});

after(() => {
  rmSync(snapshotFolder(SET), { recursive: true, force: true });
  rmSync(temp, { recursive: true, force: true });
  folders.forEach((folder) => rmSync(folder, { recursive: true, force: true }));
});

async function run(paths, extra, pages = paths.map((path) => ({ live: `${LIVE_ORIGIN}${path}` }))) {
  const result = await importPages(pages, { ...options, ...extra });
  folders.add(result.folder);
  return result;
}

async function readPage(zip, path) {
  const xml = await (await JSZip.loadAsync(readFileSync(zip))).file(`jcr_root${AEM_SITE}${path}/.content.xml`).async('string');
  return new (new JSDOM('').window.DOMParser)().parseFromString(xml, 'text/xml');
}
const byModel = (xml, model) => [...xml.getElementsByTagName('*')].filter((n) => n.getAttribute('model') === model);

test('a live address becomes a package: English structure and settings, the page\'s content', async () => {
  const { rows, zip } = await run(['/ja-jp/test-faq']);
  assert.equal(rows[0]['Import Status'], 'Imported', rows[0].Remarks);
  assert.equal(rows[0]['Live Page URL'], `${LIVE_ORIGIN}/ja-jp/test-faq`);
  const xml = await readPage(zip, '/ja-jp/test-faq');
  assert.deepEqual(byModel(xml, 'section').map((s) => s.getAttribute('section-id')), [null, 'default', '7']);
  assert.equal(byModel(xml, 'section')[2].getAttribute('background'), 'grey');
  assert.match(byModel(xml, 'section')[2].getAttribute('style'), /band/);
  const [title] = byModel(xml, 'title-block');
  assert.equal(title.getAttribute('heading_title'), 'よくある質問');
  assert.equal(title.getAttribute('heading_titleType'), 'h2');
  assert.equal(title.getAttribute('heading_eyebrow'), null);
  assert.deepEqual(byModel(xml, 'accordion-item').map((i) => i.getAttribute('answer')), ['<p>全般の答え</p>', '<p>予約の答え</p>']);
});

test('a text page: its title, and all of its text in order, however many paragraphs the reference has', async () => {
  ENGLISH['/en-uk/test-policy'] = `<div data-background="grey">${block('title page-title', row('<h2>Policy</h2>'), row(''), row(''))}</div>
    <div><p>Updated</p><p><strong>1. One</strong><br>Text</p></div>`;
  site['/ja-jp/test-policy'] = page('/ja-jp/test-policy', `<section class="pageTitle greyBg"><div><h2 class="title">個人情報</h2></div></section>
    <section><div class="container-fluid"><p>更新日</p><div><br><strong>1. 概要</strong></div><p>&nbsp;“<strong>関連会社</strong>”とは、<a href="/ja-jp/x"><strong>会社</strong></a>。</p><p>&nbsp;</p>
    <h3>小見出し</h3><ol style="list-style-type: lower-alpha"><li>一<br><br></li><li value="2"><strong>二</strong>つ</li></ol>
    <ol><li>甲<br><br></li><li><p>乙</p></li></ol><ul><li>点</li></ul><div>終わり</div><p>最後</p></div></section>`);
  const { rows, zip } = await run(['/ja-jp/test-policy']);
  assert.equal(rows[0]['Import Status'], 'Imported', rows[0].Remarks);
  const xml = await readPage(zip, '/ja-jp/test-policy');
  assert.equal(byModel(xml, 'title-block')[0].getAttribute('heading_title'), '個人情報');
  assert.equal(byModel(xml, 'section')[0].getAttribute('background'), 'grey');
  const written = [...byModel(xml, 'section')[1].getElementsByTagName('*')].map((n) => n.getAttribute('text') || '').join('').replace(/>\s+</g, '><');
  assert.equal(written, '<p>更新日</p><p><strong>1. 概要</strong></p><p>“<strong>関連会社</strong>”とは、<a href="/ja-jp/x">会社</a>。</p>'
    + '<h3>小見出し</h3><p>a. 一</p><p>b. <strong>二</strong>つ</p><ol><li>甲</li><li>乙</li></ol><ul><li>点</li></ul><p>終わり</p><p>最後</p>');
});

test('an offer: its banner, its own HTML as code, and the reference\'s product codes', async () => {
  ENGLISH['/en-uk/offers/test'] = `<div>${block('image offer-banner', row('<picture><img src="a.jpg"></picture>', ''))}</div>
    <div class="inset">${block('title text-lg', row('<h2>Offer</h2>'), row(''), row(''))}${block('embed-code', row('html', '<pre><code>&lt;p>English&lt;/p></code></pre>', '', ''))}</div>
    <div>${block('product-passes', row('products', 'PRD3684, PRD3677'), row('empty-message', 'No passes right now.'))}</div>`;
  site['/ja-jp/offers/test'] = page('/ja-jp/offers/test', `<section class="pageBanner"><div class="pagebannerImg" style="background-image: url('/bg.png')">&nbsp;</div></section>
    <section class="offer"><div class="title-wrapper"><h2>特典</h2></div><div class="accordion"><div class="fr-view"><style>.a{background:url(/getContentAsset/1/b.jpg?x=1)}</style>
<p class="a" style="color: red">一 &lt;二&gt; &amp;amp; <a class="btn" target="_blank" href="/contact-us/?a=1&amp;b=2">三</a></p>
<ul>
  <li>四</li>
</ul><img src="/founder.png" height="30"><script>if (1 < 2) run();</script><iframe src="https://example.com/v"></iframe></div></div></section>`);
  const { rows, zip, images } = await run(['/ja-jp/offers/test']);
  const xml = await readPage(zip, '/ja-jp/offers/test');
  const [banner] = byModel(xml, 'image-block-item');
  assert.match(banner.getAttribute('image'), /\/offers\/test\/bg-\w{8}\.png$/);
  assert.equal(banner.getAttribute('imageAlt'), '特典');
  assert.equal(byModel(xml, 'image-block')[0].getAttribute('classes'), 'offer-banner');
  const [item] = byModel(xml, 'embed-code-item');
  assert.equal(item.getAttribute('type'), 'html');
  const code = new JSDOM(item.getAttribute('code')).window.document.querySelector('pre code').textContent.trim();
  const founder = images.find((image) => /founder/.test(image));
  assert.equal(code, `<style>.a{background:url(${LIVE_ORIGIN}/getContentAsset/1/b.jpg?x=1)}</style>
<p class="a" style="color: red">一 &lt;二&gt; &amp;amp; <a class="btn" target="_blank" href="/ja-jp/contact-us?a=1&amp;b=2">三</a></p>
<ul>
  <li>四</li>
</ul><img src="${founder}" height="30"><script>if (1 < 2) run();</script><iframe src="https://example.com/v"></iframe>`);
  const [passes] = byModel(xml, 'product-passes');
  assert.equal(passes.getAttribute('products'), 'PRD3684, PRD3677');
  assert.equal(passes.getAttribute('empty-message'), null);
  // only what needs a person: nothing is missing
  assert.equal(rows[0]['Import Status'], 'Needs Review');
  ['a script of its own', 'still shown from the live site', 'product codes are the reference', 'publish them in AEM Assets']
    .forEach((value) => assert.ok(rows[0].Remarks.includes(value), rows[0].Remarks));
  assert.doesNotMatch(rows[0].Remarks, /AEM content:|not written|no block took|Reference page text/);
});

test('live text the reference page has no section for is reported', async () => {
  ENGLISH['/en-uk/test-terms'] = '<div><h2>Terms</h2><p>Text</p></div>';
  site['/ja-jp/test-terms'] = page('/ja-jp/test-terms', `<section><div class="title-wrapper"><h2>規約</h2></div><p>本文一</p><p>本文二</p>
    <table><tbody><tr><td>表の中</td></tr></tbody></table></section><section><p>別の節</p></section>`);
  const { rows, zip } = await run(['/ja-jp/test-terms'], { includeIncomplete: true });
  assert.equal(rows[0]['Import Status'], 'Incomplete');
  assert.match(rows[0].Remarks, /^Incomplete: \d+% of the live page's text has no place/);
  ['表の中', '別の節'].forEach((value) => assert.ok(rows[0].Remarks.includes(`no block took: "${value}"`), rows[0].Remarks));
  assert.doesNotMatch(rows[0].Remarks, /本文/);
  const xml = await readPage(zip, '/ja-jp/test-terms');
  assert.ok([...xml.getElementsByTagName('*')].some((n) => n.getAttribute('text') === '<p>本文一</p><p>本文二</p>'));
});

const EDS = EDS_PREVIEW_ORIGIN;
const listFile = (text) => {
  const file = resolve(temp, 'pages.csv');
  writeFileSync(file, text);
  return file;
};

test('one page is given by its full address, several by a CSV file with their reference pages', () => {
  const [a, b] = [`${LIVE_ORIGIN}/pt-br/a`, `${LIVE_ORIGIN}/ja-jp/b`];
  assert.deepEqual(readArguments([a, '--refresh']), { pages: [{ live: a }], options: { refresh: true } });
  // with another reference page than the default one
  assert.deepEqual(readArguments([a, `${EDS}/en-uk/other.html`, '--refresh']), { pages: [{ live: a, reference: `${EDS}/en-uk/other` }], options: { refresh: true } });
  assert.throws(() => readArguments([a, 'https://example.com/en-uk/a']), /neither a live page address nor an EDS page address/);
  [[a, b], [a, `${LIVE_ORIGIN}/en-uk/a`], [a, `${EDS}/en-uk/a`, `${EDS}/en-uk/b`], [`${EDS}/en-uk/a`]]
    .forEach((args) => assert.throws(() => readArguments(args), /Give one live page address/));
  assert.throws(() => readArguments(['about-us']), /"about-us" isn't a full page address/);
  assert.throws(() => readArguments(['--list']), /--list needs a file/);
  const expected = [{ live: a, reference: `${EDS}/en-uk/a` }, { live: b, reference: 'https://x--y--z.aem.live/en-uk/other' }];
  // as spreadsheets write it: a mark at the start, other columns, blank and repeated rows
  const rows = [`1,${a},"${EDS}/en-uk/a"`, ',,', `2, ${b} ,https://x--y--z.aem.live/en-uk/other.html?a=b`, `3,${a}/,${EDS}/en-uk/a/`];
  const csv = `\uFEFFNo,live page url,EDS Reference Page  URL\r\n${rows.join('\r\n')}\r\n`;
  assert.deepEqual(readArguments(['--list', listFile(csv)]).pages, expected);
  assert.deepEqual(readArguments(['--list', listFile(csv.replaceAll(',', ';'))]).pages, expected);
});

test('mistakes in the CSV file are all reported, by row', () => {
  const read = (...rows) => () => readArguments(['--list', listFile(['Live Page URL,EDS Reference Page URL', ...rows].join('\n'))]);
  const [a, reference] = [`${LIVE_ORIGIN}/pt-br/a`, `${EDS}/en-uk/a`];
  assert.throws(() => readArguments(['--list', resolve(temp, 'none.csv')]), /There's no file/);
  assert.throws(() => readArguments(['--list', listFile(`${a}\n`)]), /must be a CSV file whose first row has the column "Live Page URL"/);
  assert.throws(read(), /has no pages/);
  // (the reference is optional)
  assert.deepEqual(read(`${a},`)().pages, [{ live: a }]);
  assert.deepEqual(readArguments(['--list', listFile(`Live Page URL\n${a}\n`)]).pages, [{ live: a }]);
  assert.throws(read(`${a},`, '', `https://example.com/a,${reference}`, `${a},https://www.example.com/a`), (error) => {
    ['Row 4: "https://example.com/a" isn\'t a page of the live site', 'Row 5: "https://www.example.com/a" isn\'t an EDS page address']
      .forEach((text) => assert.ok(error.message.includes(text), error.message));
    return true;
  });
  assert.throws(read(`${a},${reference}`, `${a},${EDS}/en-uk/b`), /Row 3: .* already in row 2, with another reference page/);
});

test('each page takes its blocks and layout from its own reference page', async () => {
  // the same content on two pages, with different reference pages (neither the English page's name)
  site['/zh-cn/test-copy'] = about().replace('lang="ja"', 'lang="zh-hans"').replace('/ja-jp/test-about', '/zh-cn/test-copy');
  ENGLISH['/en-uk/layout-a'] = ENGLISH['/en-uk/test-about'];
  ENGLISH['/zh-hk/layout-b'] = `<div data-background="grey">${block('title center', row('<h1>T</h1>'), row(''), row(''))}</div>
    <div>${block('featured-carousel', row('<h3>A</h3>', '<picture><img src="f.png"></picture>'))}</div>`;
  const { rows, zip } = await run([], {}, [
    { live: `${LIVE_ORIGIN}/ja-jp/test-about`, reference: `${EDS}/en-uk/layout-a` },
    { live: `${LIVE_ORIGIN}/zh-cn/test-copy`, reference: `${EDS}/zh-hk/layout-b` },
  ]);
  assert.deepEqual(rows.map((r) => r['EDS Reference Page URL']), [`${EDS}/en-uk/layout-a`, `${EDS}/zh-hk/layout-b`]);
  const [a, b] = await Promise.all(['/ja-jp/test-about', '/zh-cn/test-copy'].map((path) => readPage(zip, path)));
  const shape = (xml) => [byModel(xml, 'section').length, byModel(xml, 'section')[0].getAttribute('background'),
    byModel(xml, 'title-block')[0].getAttribute('classes'), byModel(xml, 'featured-carousel')[0].getAttribute('classes')];
  assert.deepEqual(shape(a), [1, null, 'large-multiline-heading', 'rounded']);
  assert.deepEqual(shape(b), [2, 'grey', 'center', null]);
  assert.match(byModel(b, 'featured-carousel-slide')[0].getAttribute('content_text'), /<h3>宋<\/h3>/);
});

test('one page: the reference is the English page of the same path, unless another is given', async () => {
  ENGLISH['/en-uk/renamed'] = ENGLISH['/en-uk/test-about'].replace('title large-multiline-heading', 'title center');
  const live = `${LIVE_ORIGIN}/ja-jp/test-about`;
  const imported = async (...args) => {
    const { rows, zip, images } = await run([], {}, readArguments(args).pages);
    return { row: rows[0], images, classes: byModel(await readPage(zip, '/ja-jp/test-about'), 'title-block')[0].getAttribute('classes') };
  };
  const [own, given] = [await imported(live), await imported(live, `${EDS}/en-uk/renamed`)];
  assert.deepEqual([own.row['EDS Reference Page URL'], own.classes], [`${EDS}/en-uk/test-about`, 'large-multiline-heading']);
  assert.deepEqual([given.row['EDS Reference Page URL'], given.classes], [`${EDS}/en-uk/renamed`, 'center']);
  // only the layout differs: the page and its images keep the live page's name
  assert.equal(given.row['EDS Page URL'], '/ja-jp/test-about');
  assert.deepEqual(given.images, own.images);
});

test('without a reference: the type\'s page for it, the same path, then the type\'s most common layout', async () => {
  const layoutOf = (cls, extra = '') => `<div>${block(`title ${cls}`, row('<h2>T</h2>'), row(''), row(''))}${extra}</div>`;
  const livePage = ['.title-wrapper'];
  Object.assign(PAGE_TYPES, {
    map: {
      url: '/map/*', livePage, reference: '/map-layouts/*', pages: { '/map/named': '/map-layouts/z-named' },
    },
    deep: { url: '/map/deep/*', livePage, reference: '/map-layouts/a-rare' },
  });
  Object.assign(ENGLISH, {
    '/en-uk/map-layouts/a-rare': layoutOf('compact'),
    '/en-uk/map-layouts/b-common': layoutOf('center', '<p>1</p>'),
    '/en-uk/map-layouts/c-common': layoutOf('center', '<p>1</p><p>2</p>'),
    '/en-uk/map-layouts/z-named': layoutOf('text-lg'),
    '/en-uk/map/same': layoutOf('large-multiline-heading'),
  });
  const paths = ['/ja-jp/map/one', '/ja-jp/map/Two_x/three', '/ja-jp/map/deep/four', '/ja-jp/map/named', '/ja-jp/map/same', '/ja-jp/map/broken', '/ja-jp/mapped'];
  paths.forEach((path) => {
    site[path] = page(path, `<div class="title-wrapper"><h2>題</h2></div><p>文${path}</p><img src="/founder.png">`);
  });
  const { rows, zip, images } = await run(paths);
  const L = `${EDS}/en-uk/map-layouts`;
  assert.deepEqual(rows.map((r) => [r['EDS Reference Page URL'], r['Reference Source']]), [
    [`${L}/b-common`, 'Page type map (the layout of 2 of 4 pages in /en-uk/map-layouts)'],
    [`${L}/b-common`, 'Page type map (the layout of 2 of 4 pages in /en-uk/map-layouts)'],
    [`${L}/a-rare`, 'Page type deep'],
    [`${L}/z-named`, 'Page type map: this page'],
    [`${EDS}/en-uk/map/same`, 'Same path'],
    // (EDS failed: that isn't "no such page", so no other layout is used)
    [`${EDS}/en-uk/map/broken`, 'Same path'],
    [`${EDS}/en-uk/mapped`, 'Same path'],
  ]);
  assert.match(rows[5].Remarks, /can't be read: HTTP 500/);
  assert.match(rows[6].Remarks, /can't be read: HTTP 404.*page-types\.js/);
  assert.equal(byModel(await readPage(zip, '/ja-jp/map/one'), 'title-block')[0].getAttribute('classes'), 'center');
  assert.ok(!images.some((image) => image.includes('map-layouts')), images.join());
});

const NEW_BLOCKS = () => {
  ENGLISH['/en-uk/new/hero'] = `<div>${block('title', row('<h2>T</h2>'), row(''), row(''))}${block('hero', row('<h1>English</h1>'))}</div>`;
  ENGLISH['/en-uk/new/settings'] = `<div>${block('title', row('<h2>T</h2>'), row(''), row(''))}${block('divider', row(''))}${block(
    'property-filter',
    row('iata', 'FCO, LHR'),
    row('view-button', 'View'),
    row('view-link', '<a href="/content/other/en-uk/find/lounge">/content/other/en-uk/find/lounge</a>'),
    row('search-label', 'BOOKING SEARCH'),
  )}</div>`;
  ['hero', 'settings', 'nowhere'].forEach((name) => {
    site[`/ja-jp/new/${name}`] = page(`/ja-jp/new/${name}`, '<section class="new"><div class="title-wrapper"><h2>題</h2></div></section>');
  });
};

test('a page with a block without a rule is incomplete: not in the package, unless asked for', async () => {
  NEW_BLOCKS();
  const paths = ['/ja-jp/new/hero', '/ja-jp/test-faq'];
  const { rows, zip } = await run(paths);
  assert.deepEqual(rows.map((r) => [r['Import Status'], r['Missing Blocks']]), [['Incomplete', 'hero'], ['Imported', '']]);
  assert.match(rows[0].Remarks, /^Incomplete: no rule yet for: hero/);
  await readPage(zip, '/ja-jp/test-faq');
  await assert.rejects(readPage(zip, '/ja-jp/new/hero'));
  await readPage((await run(paths, { includeIncomplete: true })).zip, '/ja-jp/new/hero');
  assert.equal((await run(paths.slice(0, 1))).zip, undefined);
});

test('a simple block takes its settings from the reference, never its English texts', async () => {
  NEW_BLOCKS();
  const { rows, zip } = await run(['/ja-jp/new/settings']);
  assert.equal(rows[0]['Import Status'], 'Needs Review', rows[0].Remarks);
  const xml = await readPage(zip, '/ja-jp/new/settings');
  const [filter] = byModel(xml, 'property-filter');
  assert.deepEqual(['iata', 'view-link', 'view-button', 'search-label'].map((name) => filter.getAttribute(name)), ['FCO, LHR', '/ja-jp/find/lounge', null, null]);
  assert.match(rows[0].Remarks, /write these in AEM, in the page's language: view-button, search-label/);
  assert.doesNotMatch(rows[0].Remarks, /AEM content:|not written|Reference page text/);
});

test('a check groups the pages and makes no package', async () => {
  NEW_BLOCKS();
  PAGE_TYPES['test-about'] = { url: '/test-about', livePage: ['.featured-card', '.gone'] };
  PAGE_TYPES['test-new'] = { url: '/test-else', livePage: ['section.new', '.title-wrapper'] };
  site['/ja-jp/test-404'] = '';
  ENGLISH['/en-uk/test-404'] = ENGLISH['/en-uk/test-about'];
  const { rows, zip, summary } = await run(['/ja-jp/test-faq', '/ja-jp/test-about', '/ja-jp/new/hero', '/ja-jp/new/nowhere', '/ja-jp/test-404'], { check: true });
  delete PAGE_TYPES['test-about'];
  delete PAGE_TYPES['test-new'];
  assert.equal(zip, undefined);
  assert.deepEqual(rows.map((r) => r['Check Result']), ['Ready', 'Known type, but something is different', 'New type', 'New type', 'Can\'t be imported']);
  assert.match(summary, /READY: 1 page\(s\)\n {2}\/test-faq: 1/);
  assert.match(summary, /the live page has no \.gone/);
  assert.match(summary, /\/new\/\*: 2, e\.g\. .*\/new\/hero\n {5}blocks without a rule yet: hero\n {5}on the live page: section\.new, \.title-wrapper\n {5}looks like: test-new/);
});

test('a reference page that is missing or empty leaves its page out, without downloading it', async () => {
  ENGLISH['/en-uk/empty'] = '<div></div>';
  const { rows, zip } = await run([], {}, [
    { live: `${LIVE_ORIGIN}/ja-jp/test-about`, reference: `${EDS}/en-uk/none` },
    { live: `${LIVE_ORIGIN}/ja-jp/test-listing`, reference: `${EDS}/en-uk/empty` },
    { live: `${LIVE_ORIGIN}/ja-jp/test-faq`, reference: `${EDS}/en-uk/test-faq` },
  ]);
  assert.deepEqual(rows.map((r) => r['Import Status']), ['Not Imported', 'Not Imported', 'Imported']);
  assert.match(rows[0].Remarks, /en-uk\/none can't be read: HTTP 404/);
  assert.match(rows[1].Remarks, /the page is empty/);
  assert.ok(!asked.some((path) => /about|listing/.test(path)));
  await readPage(zip, '/ja-jp/test-faq');
});

test('downloaded pages are reused; refresh asks for them again', async () => {
  await run(['/ja-jp/test-faq']);
  assert.deepEqual(asked, ['/ja-jp/test-faq', '/ja-jp/test-faq?faqId=7']);
  await run(['/ja-jp/test-faq']);
  assert.equal(asked.length, 2);
  await run(['/ja-jp/test-faq'], { refresh: true });
  assert.equal(asked.length, 4);
});

test('the carousel\'s background is the block\'s own, its text and the heading\'s lines are kept', async () => {
  const { rows, zip, images } = await run(['/ja-jp/test-about']);
  assert.equal(rows[0]['Import Status'], 'Imported', rows[0].Remarks);
  const xml = await readPage(zip, '/ja-jp/test-about');
  const [carousel] = byModel(xml, 'featured-carousel');
  const slides = byModel(xml, 'featured-carousel-slide');
  assert.match(carousel.getAttribute('background'), new RegExp(`^${AEM_IMAGES}/test-about/bg-\\w{8}\\.png$`));
  assert.equal(slides.length, 1);
  assert.equal(slides[0].getAttribute('content_text'), '<p>創業者</p><h2>宋</h2><p>紹介</p>');
  const [title] = byModel(xml, 'title-block');
  assert.equal(title.getAttribute('heading_eyebrow'), '価値');
  assert.equal(title.getAttribute('intro'), '<h2>革新<br>協力</h2>');
  assert.equal(images.length, 2);
});

test('the package is named after its page and language, or the first page and the number of others', async () => {
  const other = '/zh-cn/test-about';
  site[other] = about().replace('lang="ja"', 'lang="zh-hans"').replace('/ja-jp/', '/zh-cn/');
  const name = async (...paths) => basename((await run(paths)).zip);
  assert.equal(await name('/ja-jp/test-about'), 'test-about_ja-jp.zip');
  assert.equal(await name(other, '/ja-jp/test-about'), 'test-about_and_other_1_pages.zip');
  assert.equal(await name('/ja-jp/test-faq', '/ja-jp/test-about', other), 'test-faq_and_other_2_pages.zip');
  // a page that isn't imported isn't in the package, nor in its name
  assert.equal(await name('/ja-jp/none', '/ja-jp/test-faq', other), 'test-faq_and_other_1_pages.zip');
});

test('a listing becomes cards: the background picture, described by the card\'s title, and the text', async () => {
  const { rows, zip } = await run(['/ja-jp/test-listing']);
  assert.equal(rows[0]['Import Status'], 'Imported', rows[0].Remarks);
  const xml = await readPage(zip, '/ja-jp/test-listing');
  const cards = byModel(xml, 'card');
  assert.deepEqual(cards.map((card) => card.getAttribute('media_imageAlt')), ['bg', 'founder']);
  assert.match(cards[0].getAttribute('media_image'), /\/test-listing\/bg-\w{8}\.png$/);
  assert.equal(cards[0].getAttribute('media_imageMimeType'), 'image/png');
  assert.equal(cards[0].getAttribute('text'), '<h3>bg</h3><p>説明</p><p><em>注</em></p>');
  assert.match(xml.getElementsByTagName('text')[0].getAttribute('text'), /一<br>\s*<br>\s*二/);
});

test('the package holds the images as AEM assets, which only add to their folder', async () => {
  const { zip, images } = await run(['/ja-jp/test-about']);
  const pack = await JSZip.loadAsync(readFileSync(zip));
  const filter = await pack.file('META-INF/vault/filter.xml').async('string');
  const photo = images.find((path) => path.includes('/founder-'));
  const { version } = await run(['/ja-jp/test-about']);
  assert.match(version, /^\d{4}\.\d\d\.\d\d\.\d{6}$/);
  assert.match(await pack.file('META-INF/vault/properties.xml').async('string'), /key="version">\d{4}\.\d\d\.\d\d\.\d{6}</);
  assert.equal(images.length, 2);
  assert.deepEqual([...filter.matchAll(/root="(\/content\/dam[^"]*)" mode="merge_properties"/g)].map((m) => m[1]).sort(), [...images].sort());
  assert.equal(filter.match(/root="/g).length, 3);
  assert.deepEqual(await pack.file(`jcr_root${photo}/_jcr_content/renditions/original`).async('nodebuffer'), PIXEL);
  const asset = await pack.file(`jcr_root${photo}/.content.xml`).async('string');
  [/dam:Asset"/, /mix:referenceable/, /dam:assetState="processed"/, /tiff:ImageWidth="\{Long\}1"/].forEach((part) => assert.match(asset, part));
  assert.ok(pack.file(`jcr_root${photo}/_jcr_content/renditions/cq5dam.thumbnail.319.319.png`));
  assert.match(await pack.file(`jcr_root${photo}/_jcr_content/renditions/original.dir/.content.xml`).async('string'), /image\/png/);
});

test('languages share a page\'s images: the same picture is one file, a different one its own', async () => {
  const other = Buffer.concat([PIXEL, Buffer.from('x')]);
  // the site's address for an image differs by language, and says nothing about its content
  site['/ja-jp/test-about'] = about().replace('/founder.png', '/image/founder.png?language=ja-jp');
  site['/zh-cn/test-about'] = about().replace('lang="ja"', 'lang="zh-hans"').replace('/ja-jp/', '/zh-cn/')
    .replace('/founder.png', '/image/founder.png?language=zh-cn').replace('/bg.png', '/zh/bg.png');
  Object.assign(site, { '/image/founder.png?language=ja-jp': PIXEL, '/image/founder.png?language=zh-cn': PIXEL, '/zh/bg.png': other });
  const { rows, zip, images } = await run(['/ja-jp/test-about', '/zh-cn/test-about']);
  assert.deepEqual(rows.map((r) => r['Import Status']), ['Imported', 'Imported'], rows.map((r) => r.Remarks).join());
  const slides = [];
  const backgrounds = [];
  await Promise.all(['ja-jp', 'zh-cn'].map(async (language, i) => {
    const xml = await readPage(zip, `/${language}/test-about`);
    slides[i] = byModel(xml, 'featured-carousel-slide')[0].getAttribute('image');
    backgrounds[i] = byModel(xml, 'featured-carousel')[0].getAttribute('background');
  }));
  assert.match(slides[0], new RegExp(`^${AEM_IMAGES}/test-about/`));
  assert.equal(slides[0], slides[1]);
  assert.notEqual(backgrounds[0], backgrounds[1]);
  assert.equal(images.length, 3);
  // on its own, a language's page refers to the same file
  const alone = await run(['/zh-cn/test-about']);
  assert.equal(byModel(await readPage(alone.zip, '/zh-cn/test-about'), 'featured-carousel-slide')[0].getAttribute('image'), slides[0]);
});

test('an image or a video link with no place in the English page needs review', async () => {
  site['/ja-jp/test-about'] = about('<div><img src="/founder.png" alt="動画"><a href="https://youtu.be/x"><i></i></a></div>');
  const { rows, zip } = await run(['/ja-jp/test-about']);
  assert.equal(rows[0]['Import Status'], 'Needs Review');
  assert.match(rows[0].Remarks, /img "動画"/);
  assert.match(rows[0].Remarks, /link https:\/\/youtu\.be\/x/);
  assert.ok(zip);
});

test('an image that can\'t be downloaded leaves the page out, and it is asked for again', async () => {
  site['/founder.png'] = new Response('', { status: 500 });
  const { rows, zip } = await run(['/ja-jp/test-about']);
  assert.equal(rows[0]['Import Status'], 'Not Imported');
  assert.equal(zip, undefined);
  site['/founder.png'] = PIXEL;
  assert.equal((await run(['/ja-jp/test-about'])).rows[0]['Import Status'], 'Imported');
});

test('an image the site itself doesn\'t have, or without an address, is left out and reported', async () => {
  ENGLISH['/en-uk/news/test'] = `<div>${block('title', row('<h2>N</h2>'), row(''), row(''))}${block('embed-code', row('html', 'x', '', ''))}</div>`;
  site['/ja-jp/news/test'] = page('/ja-jp/news/test', `<section class="news"><div class="title-wrapper"><h2>題</h2></div>
    <div class="news-content fs-5"><p>紹介</p></div><div class="fr-view"><p>本文</p><img src="/gone.png" alt="無"><img alt="空"><img src="/moved.png"></div></section>`);
  site['/moved.png'] = new Response('', { status: 302, headers: { location: '/founder.png' } });
  site['/gone.png'] = new Response('', { status: 302, headers: { location: '/en-uk/gone.png' } });
  const { rows, zip, images } = await run(['/ja-jp/news/test']);
  assert.equal(rows[0]['Import Status'], 'Needs Review');
  assert.match(rows[0].Remarks, /the source site doesn't have it: \/gone\.png/);
  assert.match(rows[0].Remarks, /it has no address on the source page \(空\)/);
  assert.doesNotMatch(rows[0].Remarks, /no block took|not written/);
  const codes = byModel(await readPage(zip, '/ja-jp/news/test'), 'embed-code-item').map((item) => new JSDOM(item.getAttribute('code')).window.document.querySelector('code').textContent.trim());
  // a story's introduction, then its text
  assert.deepEqual(codes, ['<p>紹介</p>', `<p>本文</p><img src="${images[0]}">`]);
});

test('when the site refuses a page, nothing more is requested', async () => {
  site['/ja-jp/test-faq'] = new Response('Just a moment...', { status: 403, headers: { 'cf-mitigated': 'challenge' } });
  const { rows, zip } = await run(['/ja-jp/test-faq', '/ja-jp/test-about']);
  assert.deepEqual(asked, ['/ja-jp/test-faq']);
  assert.deepEqual(rows.map((r) => r['Import Status']), ['Not Imported', 'Not Imported']);
  assert.match(rows[0].Remarks, /refused.*Cloudflare/);
  assert.equal(zip, undefined);
});

test('a page without an English EDS page is left out; the others are packaged', async () => {
  site['/ja-jp/test-other'] = page('/ja-jp/test-other', '<p>他</p>');
  const { rows, zip } = await run(['/ja-jp/test-other', '/ja-jp/test-faq']);
  assert.deepEqual(rows.map((r) => r['Import Status']), ['Not Imported', 'Imported']);
  assert.match(rows[0].Remarks, /en-uk\/test-other can't be read: HTTP 404.*another address on EDS/);
  await readPage(zip, '/ja-jp/test-faq');
});

test('a page already on EDS that is a reference, or English, is never packaged', async () => {
  site['/en-uk/test-new'] = about().replace('lang="ja"', 'lang="en"').replace('/ja-jp/test-about', '/en-uk/test-new');
  const { rows, zip } = await run([], {}, [
    { live: `${LIVE_ORIGIN}/en-uk/test-faq` },
    { live: `${LIVE_ORIGIN}/en-uk/test-faq`, reference: `${EDS}/en-uk/test-about` },
    { live: `${LIVE_ORIGIN}/en-uk/test-new`, reference: `${EDS}/en-uk/test-about` },
  ]);
  assert.deepEqual(rows.map((r) => r['Import Status']), ['Not Imported', 'Not Imported', 'Imported'], rows.map((r) => r.Remarks).join());
  assert.match(rows[0].Remarks, /its own reference page/);
  assert.match(rows[1].Remarks, /already on EDS/);
  await readPage(zip, '/en-uk/test-new');
});

test('the read-back check finds lost settings, misplaced headings and missing text', () => {
  const { window } = new JSDOM(`<main><table><tr><th>Title</th></tr><tr><td><h2>見出し</h2></td></tr><tr><td></td></tr></table>
    <table><tr><th colspan="2">Accordion</th></tr><tr><td>質問</td><td><p>答え</p></td></tr></table></main>`);
  const xml = (section, title, answer) => new window.DOMParser().parseFromString(`<root><section model="section" ${section}>
    <block name="Title" modelFields="[heading_eyebrow,heading_title,heading_titleType,intro]" ${title}/>
    <block_1 name="Accordion" filter="accordion"><item_0 modelFields="[question,answer]" question="質問" answer="${answer}"/></block_1></section></root>`, 'text/xml');
  const problems = (...args) => checkContent(xml(...args), window.document.querySelector('main'), [{ classes: [], data: { 'section-id': '7' } }]);
  const good = ['section-id="7"', 'heading_title="見出し" heading_titleType="h2"', '&lt;p>答え&lt;/p>'];
  assert.deepEqual(problems(...good), []);
  assert.match(problems('', good[1], good[2]).join(), /section-id/);
  assert.match(problems(good[0], 'heading_eyebrow="見出し"', good[2]).join(), /isn't in a heading field/);
  assert.match(problems(good[0], good[1], '').join(), /答え.*isn't in answer/);
});

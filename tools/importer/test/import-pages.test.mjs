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
import { CONTENT_ORIGIN, EDS_PREVIEW_ORIGIN, LIVE_ORIGIN } from '../multilingual/config.js';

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

async function run(paths, extra) {
  const result = await importPages(paths.map((path) => `${LIVE_ORIGIN}${path}`), { ...options, ...extra });
  folders.add(result.folder);
  return result;
}

async function readPage(zip, path) {
  const xml = await (await JSZip.loadAsync(readFileSync(zip))).file(`jcr_root/content/ppl-eds-git${path}/.content.xml`).async('string');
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

test('pages are given by full address, or a file of them', () => {
  const list = resolve(temp, 'urls.txt');
  const urls = [`${LIVE_ORIGIN}/pt-br/a`, `${LIVE_ORIGIN}/ja-jp/b`];
  writeFileSync(list, `${urls.join('\n')}\n\n${urls[0]}\n`);
  assert.deepEqual(readArguments([urls[0], '--refresh']), { inputs: [urls[0]], options: { refresh: true } });
  assert.deepEqual(readArguments(['--list', list]).inputs, urls);
  assert.throws(() => readArguments(['about-us']), /"about-us" isn't a full page address/);
  assert.throws(() => readArguments(['--list', resolve(temp, 'none.txt')]), /There's no file/);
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
  assert.match(carousel.getAttribute('background'), /^\/content\/dam\/ppl-eds-git\/test-about\/bg-\w{8}\.png$/);
  assert.equal(slides.length, 1);
  assert.equal(slides[0].getAttribute('content_text'), '<p>創業者</p><h2>宋</h2><p>紹介</p>');
  const [title] = byModel(xml, 'title-block');
  assert.equal(title.getAttribute('heading_eyebrow'), '価値');
  assert.equal(title.getAttribute('intro'), '<h2>革新<br>協力</h2>');
  assert.equal(images.length, 2);
});

test('the package is named after its page and languages, or the number of pages', async () => {
  const other = '/zh-cn/test-about';
  site[other] = about().replace('lang="ja"', 'lang="zh-hans"').replace('/ja-jp/', '/zh-cn/');
  const name = async (...paths) => basename((await run(paths)).zip);
  assert.equal(await name('/ja-jp/test-about'), 'test-about_ja-jp.zip');
  assert.equal(await name(other, '/ja-jp/test-about'), 'test-about_ja-jp_zh-cn.zip');
  assert.match(await name('/ja-jp/test-about', '/ja-jp/test-faq'), /^2-pages_\d{8}-\d{4}\.zip$/);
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
  assert.match(slides[0], /^\/content\/dam\/ppl-eds-git\/test-about\//);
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
  delete site['/founder.png'];
  const { rows, zip } = await run(['/ja-jp/test-about']);
  assert.equal(rows[0]['Import Status'], 'Not Imported');
  assert.equal(zip, undefined);
  site['/founder.png'] = PIXEL;
  assert.equal((await run(['/ja-jp/test-about'])).rows[0]['Import Status'], 'Imported');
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
  assert.match(rows[0].Remarks, /no English EDS page \/en-uk\/test-other/);
  await readPage(zip, '/ja-jp/test-faq');
});

test('an English page is never packaged: it would replace the reference', async () => {
  const { rows, zip } = await run(['/en-uk/test-faq']);
  assert.equal(rows[0]['Import Status'], 'Not Imported');
  assert.match(rows[0].Remarks, /reference/);
  assert.equal(zip, undefined);
  assert.deepEqual(asked, []);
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

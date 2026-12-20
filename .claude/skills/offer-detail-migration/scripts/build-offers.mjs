// Offer detail pages (live site -> Universal Editor): image map, JCR XML and local preview copies.
//
// Usage (from the repo root), once per language:
//   node build-offers.mjs map   --locale <locale> [--src <dir>] [--config <file>]
//     -> prints "live image url<TAB>dam path" lines (the images to download and upload)
//   node build-offers.mjs build --locale <locale> [--src <dir>] [--config <file>] [--out <dir>]
//     -> writes <out>/migration-work/jcr-content/<locale>/offers/<page>.xml
//        and <out>/content/<locale>/offers/<page>.plain.html (out defaults to the current folder)
//
// <locale> is the site's language folder (en-uk, zh-cn, ...). <src> (default
// migration-work/offers-src/<locale>) holds live.json and live-css-js.json, written by
// collect-live.js; <config> defaults to <src>/offers-config.json. Every "{locale}" in the config
// is replaced by <locale>.
/* eslint-disable no-console */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const [mode] = args;
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const locale = opt('locale');
if (!['map', 'build'].includes(mode) || !/^[a-z]{2}(-[a-z]{2,4})?$/.test(locale || '')) {
  console.error('usage: node build-offers.mjs map|build --locale <locale> [--src <dir>] [--config <file>] [--out <dir>]');
  process.exit(1);
}
const SRC = opt('src', `migration-work/offers-src/${locale}`);
const OUT = opt('out', '.');
const CONFIG = JSON.parse(readFileSync(opt('config', join(SRC, 'offers-config.json')), 'utf8')
  .split('{locale}').join(locale));

const {
  site, liveOrigin, damBase, renamedFiles = {}, filterLabels = [],
} = CONFIG;
const PAGES = CONFIG.pages || {};

const pages = JSON.parse(readFileSync(join(SRC, 'live.json'), 'utf8'));
// the page's own CSS (head) and JS (end of body) from the live page; a script on 3+ pages is the
// site's code, not the page's
const extras = JSON.parse(readFileSync(join(SRC, 'live-css-js.json'), 'utf8'));
const seen = {};
Object.values(extras).forEach(({ js }) => js.forEach((s) => { seen[s] = (seen[s] || 0) + 1; }));
pages.forEach((page) => {
  const { css = [], js = [] } = extras[page.path] || {};
  page.css = css.map((c) => c.trim()).filter(Boolean);
  page.js = js.filter((s) => seen[s] < 3).map((s) => s.trim()).filter(Boolean);
});

const BLOCK = 'core/franklin/components/block/v1/block';
const ITEM = 'core/franklin/components/block/v1/block/item';
const SECTION = 'core/franklin/components/section/v1/section';
const SECTION_FIELDS = '[name,style,background,title-position,modal,description,section-name,section-id,hide-on]';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/\n/g, '&#xA;');
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// images on the site (getContentAsset) or its image CDN go to the DAM; others stay external
const IMG_RE = /(?:https?:\/\/(?:www\.)?plazapremiumlounge\.com)?\/getContentAsset\/[^"'()\s>]+?(?=&quot;|["'()\s>])|https?:\/\/img\.plazapremiumlounge\.com\/[^"'()\s>]+?(?=&quot;|["'()\s>])/g;

const PASSES_FIELDS = '[classes,products,empty-message]';
const FILTER_FIELDS = '[classes,region,country,iata,property,view-button,view-link,regions-label,country-placeholder,city-placeholder,search-label,countries-label,services-label,status,hours-label,location-label,updated]';
// a page's widget from its config: "passes" (Product Passes) or "filter" (Property Filter)
function widgetOf(path) {
  const { passes, filter } = PAGES[path] || {};
  if (passes) {
    return {
      name: 'Product Passes', model: 'product-passes', fields: PASSES_FIELDS, rows: Object.entries(passes),
    };
  }
  if (filter) {
    return {
      name: 'Property Filter', model: 'property-filter', fields: FILTER_FIELDS, rows: [...Object.entries(filter), ...filterLabels],
    };
  }
  return null;
}

function imageMap(page) {
  const base = `${damBase}/${page.path}`;
  const map = new Map();
  const used = new Set();
  const add = (raw) => {
    const url = decode(raw);
    if (map.has(url)) return;
    const file = decodeURIComponent(url.split('?')[0].split('/').pop())
      .toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/-+/g, '-')
      .replace(/^-|-(?=\.)/g, '');
    // a file whose name says one type but holds another (checked after download)
    let name = renamedFiles[file] || file;
    for (let i = 2; used.has(name); i += 1) name = file.replace(/(\.[a-z0-9]+)$/, `-${i}$1`);
    used.add(name);
    map.set(url, `${base}/${name}`);
  };
  if (page.banner) add(page.banner);
  page.frs.forEach((html) => (html.match(IMG_RE) || []).forEach(add));
  page.css.forEach((code) => (code.match(IMG_RE) || []).forEach(add));
  return map;
}

const absolute = (url) => (url.startsWith('/') ? `${liveOrigin}${url}` : url);
const MIMES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
};
const mime = (path) => MIMES[path.split('.').pop()] || 'image/jpeg';

// an fr-view with no text and no image is left out
const isEmpty = (html) => !/<img|<iframe|<video/i.test(html)
  && !html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|\s/g, '');

if (mode === 'map') {
  pages.forEach((page) => imageMap(page).forEach((dam, url) => console.log(`${absolute(url)}\t${dam}`)));
  process.exit(0);
}

// Author delivers a textarea's value as HTML, and Edge Delivery keeps only content markup: the
// code is stored as an escaped code block (<pre>; Author drops a <code> inside it), which reaches
// the block as written, line breaks included (embed-code reads a cell's <pre> as its code)
const codeBlock = (code) => `<pre>${escText(code)}</pre>`;

// the page properties the offers list (Offer List block, /<locale>-offers.json) reads, from the
// page's config "list": tag (e.g. "Limited Time"), showOnHomepage (true), date (2026-10-12) and
// image (a file in the page's DAM folder or a DAM path: the card picture of a page without a
// banner; with a banner the card shows the banner)
function offerProps(path) {
  const {
    tag, showOnHomepage, date, image,
  } = (PAGES[path] || {}).list || {};
  return {
    ...(tag ? { tag } : {}),
    ...(showOnHomepage ? { showonhomepage: 'true' } : {}),
    ...(date ? { 'published-date': date } : {}),
    ...(image ? { image: image.startsWith('/') ? image : `${damBase}/${path}/${image}` } : {}),
  };
}
// a page property as Author stores it: a Boolean, a date, or text
const jcrValue = (k, v) => {
  if (k === 'showonhomepage') return '{Boolean}true';
  if (k === 'published-date') return `{Date}${v}T00:00:00.000Z`;
  return v;
};

// links without the language folder, which the live site redirects: per page, the start of the
// link as written -> the address the live site opens (its other parameters kept)
const fixLinks = (path, html) => ((PAGES[path] || {}).links || [])
  .reduce((out, [from, to]) => out.split(from).join(to), html);

const report = [];
pages.forEach((page) => {
  const map = imageMap(page);
  const rewrite = (html) => html.replace(IMG_RE, (raw) => map.get(decode(raw)) || raw);
  const frs = page.frs.filter((h) => !isEmpty(h))
    .map((h) => fixLinks(page.path, rewrite(h)).trim());
  const style = page.css.map((c) => `<style>\n${rewrite(c)}\n</style>\n`).join('');
  const scripts = page.js.map((js) => `\n<script>\n${js}\n</script>`);
  frs[0] = `${style}${frs[0]}${scripts.join('')}`;
  const heading = page.h2;
  const { title } = page;
  const xml = [];
  const html = [];

  let si = 0;
  const sectionName = () => (si ? `section_${si}` : 'section');
  if (page.banner) {
    const dam = map.get(decode(page.banner));
    xml.push(`      <${sectionName()} sling:resourceType="${SECTION}" jcr:primaryType="nt:unstructured" model="section" modelFields="${SECTION_FIELDS}">
        <block sling:resourceType="${BLOCK}" jcr:primaryType="nt:unstructured" classes="[offer-banner,border-rounded]" filter="image-block" model="image-block" modelFields="[classes]" name="Image">
          <item_0 sling:resourceType="${ITEM}" jcr:primaryType="nt:unstructured" image="${esc(dam)}" imageAlt="${esc(heading)}" imageMimeType="${mime(dam)}" model="image-block-item" modelFields="[image,imageAlt,imageMimeType,link]" name="Image"/>
        </block>
      </${sectionName()}>`);
    html.push(`<div><div class="image offer-banner border-rounded"><div><div><picture><img src="${esc(dam)}" alt="${esc(heading)}"></picture></div><div></div></div></div></div>`);
    si += 1;
  }

  xml.push(`      <${sectionName()} sling:resourceType="${SECTION}" jcr:primaryType="nt:unstructured" style="[inset]" model="section" modelFields="${SECTION_FIELDS}">
        <block sling:resourceType="${BLOCK}" jcr:primaryType="nt:unstructured" classes="text-lg" heading_title="${esc(heading)}" heading_titleType="h2" model="title-block" modelFields="[heading_eyebrow,heading_title,heading_titleType,intro,link,classes]" name="Title"/>`);
  html.push(`<div><div class="title text-lg"><div><div><h2>${escText(heading)}</h2></div></div><div><div></div></div><div><div></div></div></div>`);
  frs.forEach((code, i) => {
    xml.push(`        <block_${i + 1} sling:resourceType="${BLOCK}" jcr:primaryType="nt:unstructured" filter="embed-code" name="Embed Code">
          <item_0 sling:resourceType="${ITEM}" jcr:primaryType="nt:unstructured" type="html" code="${esc(codeBlock(code))}" model="embed-code-item" modelFields="[type,code,iframe-title,height]" name="Embed Code Item"/>
        </block_${i + 1}>`);
    html.push(`<div class="embed-code"><div><div>html</div><div>${codeBlock(code)}</div><div></div><div></div></div></div>`);
  });
  xml.push(`      </${sectionName()}>`);
  html.push('<div class="section-metadata"><div><div>style</div><div>inset</div></div></div></div>');
  si += 1;

  const widget = widgetOf(page.path);
  if (widget) {
    const rows = widget.rows.filter(([, v]) => v);
    const sitePath = (v) => v.replace(new RegExp(`^/${locale}/`), `${site}/${locale}/`);
    const props = rows.map(([k, v]) => ` ${k}="${esc(k === 'view-link' ? sitePath(v) : v)}"`).join('');
    xml.push(`      <${sectionName()} sling:resourceType="${SECTION}" jcr:primaryType="nt:unstructured" model="section" modelFields="${SECTION_FIELDS}">
        <block sling:resourceType="${BLOCK}" jcr:primaryType="nt:unstructured"${props} key-value="{Boolean}true" model="${widget.model}" modelFields="${widget.fields}" name="${widget.name}"/>
      </${sectionName()}>`);
    const cell = (k, v) => (k === 'view-link' ? `<a href="${esc(v)}">${escText(v)}</a>` : escText(v));
    html.push(`<div><div class="${widget.model}">${rows.map(([k, v]) => `<div><div>${k}</div><div>${cell(k, v)}</div></div>`).join('')}</div></div>`);
  }

  // the offer's list properties from the config (see offerProps)
  const props = offerProps(page.path);
  const meta = {
    title,
    ...(page.description ? { description: page.description } : {}),
    ...(page.keywords ? { keywords: page.keywords } : {}),
    ...props,
  };
  const metaCell = (k, v) => (k === 'image' ? `<picture><img src="${esc(v)}" alt=""></picture>` : escText(v));
  html.push(`<div><div class="metadata">${Object.entries(meta).map(([k, v]) => `<div><div>${k}</div><div>${metaCell(k, v)}</div></div>`).join('')}</div></div>`);

  const pageProps = (page.keywords
    ? ` keywords="${esc(`[${page.keywords.split(',').map((k) => k.trim()).filter(Boolean).join(',')}]`)}"`
    : '') + Object.entries(props).map(([k, v]) => ` ${k}="${esc(jcrValue(k, v))}"`).join('');
  // page names: Edge Delivery serves no underscores (the images keep the live names in the DAM)
  const webPath = page.path.replace(/_/g, '-');
  const xmlFile = join(OUT, `migration-work/jcr-content/${locale}/offers/${webPath}.xml`);
  const htmlFile = join(OUT, `content/${locale}/offers/${webPath}.plain.html`);
  mkdirSync(dirname(xmlFile), { recursive: true });
  mkdirSync(dirname(htmlFile), { recursive: true });
  writeFileSync(xmlFile, `<?xml version="1.0" encoding="UTF-8"?>
<jcr:root xmlns:jcr="http://www.jcp.org/jcr/1.0" xmlns:nt="http://www.jcp.org/jcr/nt/1.0" xmlns:cq="http://www.day.com/jcr/cq/1.0" xmlns:sling="http://sling.apache.org/jcr/sling/1.0" jcr:primaryType="cq:Page">
  <jcr:content cq:template="/libs/core/franklin/templates/page" sling:resourceType="core/franklin/components/page/v1/page" jcr:primaryType="cq:PageContent" jcr:title="${esc(title)}"${page.description ? ` jcr:description="${esc(page.description)}"` : ''}${pageProps}>
    <root jcr:primaryType="nt:unstructured" sling:resourceType="core/franklin/components/root/v1/root">
${xml.join('\n')}
    </root>
  </jcr:content>
</jcr:root>
`);
  writeFileSync(htmlFile, `${html.join('\n')}\n`);
  report.push(`${webPath}: banner=${page.banner ? 'yes' : 'no'} embeds=${frs.length} images=${map.size} widget=${widget ? widget.name : '-'} css=${page.css.length} js=${page.js.length}`);
});
console.log(report.join('\n'));

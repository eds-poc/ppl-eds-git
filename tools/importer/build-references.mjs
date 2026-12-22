#!/usr/bin/env node
/*
 * Builds tools/importer/multilingual/references.js: the structure of each English EDS page the
 * importer uses as the structural reference (sections, their settings, blocks, variants and rows),
 * read from the EDS preview (`.plain.html`, read only). Run it before importing, and again when an
 * English page's structure changes:
 *
 *   node tools/importer/build-references.mjs /en-uk/frequently-asked-questions [/en-uk/… …]
 *   node tools/importer/build-references.mjs --add /en-uk/about-us   (keeps the pages already there)
 *
 * The AEM Importer runs in the browser and can't read the preview itself (it allows no cross-site
 * requests), so the structures are written into the script.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../../', import.meta.url);
const OUT = new URL('./multilingual/references.js', import.meta.url);
const ORIGIN = process.env.EDS_ORIGIN || 'https://main--ppl-eds-git--eds-poc.aem.page';
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

const toClassName = (name) => String(name || '').trim().toLowerCase().replace(/[^0-9a-z]+/g, '-').replace(/^-|-$/g, '');

const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/&amp;/g, '&');

/**
 * A tree of the (well-formed, EDS-generated) markup: { tag, attrs, children, start, end } with
 * start/end the inner HTML's offsets, and text nodes as { text }.
 */
function parse(html) {
  const root = { tag: '#root', attrs: {}, children: [], start: 0, end: html.length };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
  let m;
  // eslint-disable-next-line no-cond-assign
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) top.children.push({ text: decode(m[5]) });
    else if (m[2]) {
      const tag = m[2].toLowerCase();
      if (m[1]) {
        // a closing tag: up to its element
        const at = stack.map((n) => n.tag).lastIndexOf(tag);
        if (at > 0) {
          stack[at].end = m.index;
          stack.length = at;
        }
      } else {
        const attrs = {};
        (m[3] || '').replace(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g, (_, k, a, b, c) => {
          attrs[k.toLowerCase()] = decode(a ?? b ?? c ?? '');
          return '';
        });
        const node = {
          tag, attrs, children: [], start: m.index + m[0].length, end: m.index + m[0].length,
        };
        top.children.push(node);
        if (!VOID.has(tag) && !m[4]) stack.push(node);
      }
    }
  }
  return root;
}

const elements = (node) => node.children.filter((c) => c.tag);
const BLOCK_TAGS = new Set(['p', 'div', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'table', 'tr', 'td', 'th']);
// (inline elements join their text as written; block ones are separated by a space)
const textOf = (node) => (node.text !== undefined ? node.text
  : node.children.map((c) => textOf(c) + (BLOCK_TAGS.has(c.tag) ? ' ' : '')).join(''));
const clean = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * The site's blocks, by their class name: their Universal Editor definition, and the variants
 * their model offers (its `classes…` fields' options).
 */
function readDefinitions() {
  const json = JSON.parse(readFileSync(new URL('component-definition.json', ROOT), 'utf8'));
  const models = JSON.parse(readFileSync(new URL('component-models.json', ROOT), 'utf8'));
  const variantsOf = (id) => (models.find((m) => m.id === id)?.fields || [])
    .filter((f) => /^classes/.test(f.name))
    .flatMap((f) => (f.options || []).map((o) => o.value).filter(Boolean));
  const byClass = {};
  json.groups.flatMap((g) => g.components).forEach((c) => {
    const page = c.plugins?.xwalk?.page;
    // (blocks, and Columns, which has its own resource type)
    if (!page || !/\/(block\/v1\/block|columns\/v1\/columns)$/.test(page.resourceType || '')) return;
    const name = page.template?.name || c.title;
    const model = page.template?.model || c.id;
    byClass[toClassName(name)] = {
      id: c.id, name, model, keyValue: !!page.template?.['key-value'], variants: variantsOf(model),
    };
  });
  return byClass;
}

/** One page's structure. */
function readStructure(html, definitions, path) {
  const tree = parse(html);
  return elements(tree).filter((s) => s.tag === 'div').map((section) => {
    const data = {};
    Object.entries(section.attrs).forEach(([k, v]) => { if (k.startsWith('data-')) data[k.slice(5)] = v; });
    const items = elements(section).map((node) => {
      const classes = (node.attrs.class || '').split(/\s+/).filter(Boolean);
      if (node.tag === 'div' && classes.length) {
        const [cls, ...variants] = classes;
        const definition = definitions[cls];
        if (!definition) console.warn(`${path}: block "${cls}" has no Universal Editor definition`);
        return {
          type: 'block',
          class: cls,
          variants,
          name: definition?.name || cls,
          definition: definition?.id || null,
          keyValue: definition?.keyValue || false,
          rows: elements(node).map((row) => elements(row).map((cell) => ({
            html: html.slice(cell.start, cell.end).trim(),
            text: clean(textOf(cell)),
          }))),
        };
      }
      return { type: 'default', tag: node.tag, text: clean(textOf(node)) };
    });
    return { classes: (section.attrs.class || '').split(/\s+/).filter(Boolean), data, items };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const add = args.includes('--add');
  const paths = args.filter((a) => a.startsWith('/'));
  if (!paths.length) {
    console.error('Usage: node tools/importer/build-references.mjs [--add] /en-uk/<page> …');
    process.exit(1);
  }
  let pages = {};
  if (add && existsSync(OUT)) {
    pages = (await import(`${fileURLToPath(OUT)}?t=${Date.now()}`)).default.pages || {};
  }
  const definitions = readDefinitions();
  // (one page at a time: the preview is the customer's)
  // eslint-disable-next-line no-restricted-syntax
  for (const raw of paths) {
    const path = raw.replace(/\.plain\.html$|\/+$/g, '');
    // eslint-disable-next-line no-await-in-loop
    const response = await fetch(`${ORIGIN}${path}.plain.html`);
    if (!response.ok) {
      console.error(`${path}: HTTP ${response.status} on the EDS preview (the page must be previewed to be a reference); skipped`);
      // eslint-disable-next-line no-continue
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    const sections = readStructure(await response.text(), definitions, path);
    pages[path] = { read: new Date().toISOString(), sections };
    const blocks = sections.flatMap((s) => s.items.filter((i) => i.type === 'block').map((b) => [b.class, ...b.variants].join(' ')));
    console.log(`${path}: ${sections.length} sections, blocks: ${blocks.join(' | ')}`);
  }
  // the site's blocks (all of them: a language's variant table may name a block English doesn't use)
  const blocks = Object.fromEntries(Object.entries(definitions).map(([cls, d]) => [cls, {
    name: d.name, definition: d.id, keyValue: d.keyValue, variants: d.variants,
  }]));
  const body = `/* eslint-disable */\n// Generated by tools/importer/build-references.mjs from ${ORIGIN}: don't edit by hand.\n`
    + `export default ${JSON.stringify({ source: ORIGIN, blocks, pages }, null, 2)};\n`;
  writeFileSync(OUT, body);
  console.log(`Wrote ${fileURLToPath(OUT)} (${Object.keys(pages).length} pages)`);
}

main();

/*
 * Validator: the generated page against its two references, before the importer authors it.
 * - Structure: the English page's blocks, in its order, with existing blocks and variants only.
 * - Content: every text from the live page; no English text the live page doesn't have; the live
 *   page's content all placed (what no block took is listed).
 * - Authoring: each block's rows in the shape its model and its JavaScript read.
 */
import { text } from './live.js';

const words = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * The live page's text no block took (its significant leftovers), e.g. a live section the
 * English page has no block for.
 * @param {Element} root The live content
 * @param {Set<Element>} taken
 * @returns {string[]}
 */
export function leftovers(root, taken) {
  const out = [];
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  const inTaken = (node) => [...taken].some((el) => el.contains(node));
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const t = words(node.textContent);
    if (t && !inTaken(node)) out.push(t);
  }
  return out;
}

/**
 * @param {Object} input
 * @param {Array<{ ref: Object, block: Object|null, rows: Array|null }>} input.blocks Each English
 *   block, the block written for it (class, variants, name) and its rows (null: not written)
 * @param {Object<string, Object>} input.known The site's blocks (references.js `blocks`)
 * @param {string[]} input.englishTexts The English reference's texts
 * @param {string} input.liveText All the live pages' text used
 * @param {string} input.outputText The generated page's text
 * @param {string[]} input.unplaced Live text no block took
 * @param {Object<string, string>} input.metadata
 * @returns {{ structure: string[], content: string[], authoring: string[] }} the problems found
 */
export function validate({
  blocks, known, englishTexts, liveText, outputText, unplaced, metadata,
}) {
  const structure = [];
  const content = [];
  const authoring = [];
  blocks.forEach(({ ref, block, rows }, i) => {
    const where = `block ${i + 1} (${[ref.class, ...ref.variants].join(' ')})`;
    if (!block || !rows) {
      structure.push(`${where}: not written`);
      return;
    }
    const site = known[block.class];
    if (!site) structure.push(`${where}: "${block.class}" isn't one of the site's blocks`);
    block.variants.filter((v) => !site?.variants.includes(v))
      .forEach((v) => structure.push(`${where}: variant "${v}" isn't one of ${block.class}'s (${site?.variants.join(', ') || 'none'})`));
    if (!rows.length) content.push(`${where}: no content`);
    if (ref.keyValue) {
      const keys = (r) => r.map((row) => words(typeof row[0] === 'string' ? row[0] : text(row[0])).toLowerCase()).join(',');
      if (keys(rows) !== keys(ref.rows.map((r) => [r[0].text]))) authoring.push(`${where}: rows ${keys(rows)}, the model's ${keys(ref.rows.map((r) => [r[0].text]))}`);
    }
    const width = Math.max(...ref.rows.map((r) => r.length));
    rows.forEach((row, r) => {
      if (!ref.keyValue && row.length !== width && ref.class !== 'columns') authoring.push(`${where} row ${r + 1}: ${row.length} cells, ${width} expected`);
    });
  });
  // English text in the page that the live page doesn't have (a fallback leaking in)
  englishTexts.map(words)
    .filter((t) => t.length >= 12 && outputText.includes(t) && !liveText.includes(t))
    .forEach((t) => content.push(`English text not on the live page: "${t.slice(0, 60)}"`));
  unplaced.forEach((t) => content.push(`Live content no block took: "${t.slice(0, 80)}"`));
  if (!metadata.Title) authoring.push('no page title (the live <title>)');
  return { structure, content, authoring };
}

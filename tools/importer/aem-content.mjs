/*
 * The AEM content a page is converted to (Adobe's md2jcr, through markdown): what markdown can't
 * hold is kept, and the result is read back and compared with what the import script wrote, so a
 * value that is lost or in the wrong place is reported.
 */

// stands for a line break in a heading while it goes through markdown, which has none there
const LINE_BREAK = '\uE000';
// and for one in code, which the conversion would indent
const CODE_BREAK = '\uE001';

/** Marks the headings' and the code's line breaks, before the conversion. */
export function keepLineBreaks(element) {
  element.querySelectorAll('h1 br, h2 br, h3 br, h4 br, h5 br, h6 br').forEach((br) => br.replaceWith(LINE_BREAK));
  element.querySelectorAll('pre code').forEach((code) => {
    code.textContent = code.textContent.replace(/\r?\n/g, CODE_BREAK);
  });
}

/**
 * A line of a longer text that is all bold (or italic) loses its paragraph in the conversion: this
 * puts it back.
 */
function wrapBoldLines(value) {
  const [open, close] = ['(?:&lt;|&#x3C;|<)', '(?:&gt;|&#x3E;|>)'];
  const block = '(?:p|h[1-6]|ul|ol)';
  const parts = value.split(new RegExp(`(${open}(${block})${close}.*?${open}/\\2${close})`, 'gis'));
  if (parts.length < 4) return value; // (nothing else than this text)
  const tags = parts[1].match(/^(&[^;]+;|<)[a-z0-9]+(&[^;]+;|>)/i);
  const bold = new RegExp(`${open}(strong|em)${close}.*?${open}/\\1${close}`, 'gis');
  // (split: the text between blocks, a block, its tag, and so on)
  return parts.map((part, i) => {
    if (i % 3 === 2) return '';
    if (i % 3 === 1 || part.replace(bold, '').trim()) return part;
    return part.replace(bold, `${tags[1]}p${tags[2]}$&${tags[1]}/p${tags[2]}`);
  }).join('');
}

/**
 * The converted content with its line breaks back (a space in a plain text field), and without the
 * paragraphs the conversion puts around headings and lists.
 * @param {string} jcr
 * @returns {string}
 */
export function tidyContent(jcr) {
  return jcr.replace(/="([^"]*)"/g, (whole, value) => {
    const tag = value.match(/(&[^;]+;|<)h[1-6](&[^;]+;|>)/); // (how the tags are escaped here)
    const br = tag ? `${tag[1]}br${tag[2]}` : ' ';
    const unwrapped = value
      // (a heading; or a list: up to the end of the paragraph around it, which has no other)
      .replace(/(?:&lt;|&#x3C;|<)p(?:&gt;|&#x3E;|>)\s*((?:&lt;|&#x3C;|<)(?:h[1-6]|ul|ol)(?:&gt;|&#x3E;|>)(?:(?!(?:&lt;|&#x3C;|<)\/?p(?:&gt;|&#x3E;|>)).)*)(?:&lt;|&#x3C;|<)\/p(?:&gt;|&#x3E;|>)/gis, '$1');
    return `="${wrapBoldLines(unwrapped).replaceAll(LINE_BREAK, br).replaceAll(CODE_BREAK, '&#xA;')}"`;
  });
}

const squash = (value) => value.replace(/\s+/g, '');
const ENTITIES = {
  lt: '<', gt: '>', quot: '"', nbsp: '\u00A0', amp: '&',
};
const decode = (value) => value.replace(/&(?:(lt|gt|quot|nbsp|amp)|#x([0-9a-f]+));/gi, (_, name, hex) => (
  name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(parseInt(hex, 16))));
/** A field's text, without its tags. */
const plain = (value) => decode(value.replace(/<\/?[a-z][^>]*>/gi, ''));

/** The fields of a component with content, by the row or cell they make (their group's name). */
function groups(node) {
  const names = (node.getAttribute('modelFields') || '').replace(/^\[|\]$/g, '').split(',').filter((name) => name && !/^classes/.test(name));
  const result = new Map();
  names.filter((name) => !/(Alt|Type|MimeType)$/.test(name)).forEach((name) => {
    const group = name.split('_')[0];
    result.set(group, [...(result.get(group) || []), name]);
  });
  return [...result.values()];
}

/**
 * Compares a block with the table written for it: each row (or, for the block's items, each cell)
 * must be in the fields that make that row, a heading in a heading field.
 */
function checkBlock(node, table, where) {
  const problems = [];
  const rows = [...table.rows].slice(1);
  const compare = (owner, cells, at) => groups(owner).forEach((names, i) => {
    const cell = cells[i];
    const value = names.map((name) => owner.getAttribute(name) || '').join('');
    const image = cell?.querySelector('img');
    const link = cell?.querySelector('a[href]');
    const wanted = squash(cell?.textContent || '');
    const found = squash(plain(value));
    const ok = found === wanted || (!wanted && image && value)
      || (link && value === link.getAttribute('href'));
    if (!ok) problems.push(`${where}${at}: "${(cell?.textContent || '').trim().slice(0, 40)}" isn't in ${names.join('/')} ("${plain(value).slice(0, 40)}")`);
    const heading = cell?.querySelector('h1, h2, h3, h4, h5, h6');
    if (heading && (value.match(/<br/g) || []).length < heading.querySelectorAll('br').length && /<h[1-6]/.test(value)) {
      problems.push(`${where}${at}: the heading "${heading.textContent.slice(0, 40)}" lost its line breaks`);
    }
    if (heading && !/<h[1-6]/.test(value)
      && !names.some((name) => owner.getAttribute(`${name}Type`) === heading.localName && owner.getAttribute(name))) {
      problems.push(`${where}${at}: the heading "${heading.textContent.slice(0, 40)}" isn't in a heading field`);
    }
  });
  const items = [...node.children].filter((child) => /^item_/.test(child.nodeName));
  if (node.getAttribute('filter')) {
    const width = Math.max(...rows.map((row) => row.cells.length));
    const own = rows.filter((row) => row.cells.length < width);
    const each = rows.filter((row) => row.cells.length === width);
    if (own.length) compare(node, own.map((row) => row.cells[0]), '');
    if (items.length !== each.length) problems.push(`${where}: ${items.length} items, ${each.length} expected`);
    else items.forEach((item, i) => compare(item, [...each[i].cells], ` item ${i + 1}`));
  } else if (node.getAttribute('key-value')) {
    rows.forEach((row) => {
      const value = plain(node.getAttribute(row.cells[0].textContent) || '');
      if (squash(value) !== squash(row.cells[1].textContent)) problems.push(`${where}: "${row.cells[0].textContent}" is "${value.slice(0, 40)}"`);
    });
  } else compare(node, rows.map((row) => row.cells[0]), '');
  return problems;
}

/**
 * Reads the AEM content back.
 * @param {Document} content The page's AEM content (XML)
 * @param {Element} element What the import script wrote for it
 * @param {Array<{ classes: string[], data: Object<string, string>}>} reference The English sections
 * @returns {string[]} What is lost or misplaced
 */
export function checkContent(content, element, reference) {
  const problems = [];
  const sections = [...content.getElementsByTagName('*')].filter((n) => n.getAttribute('model') === 'section');
  if (sections.length !== reference.length) return [`${sections.length} sections, ${reference.length} expected`];
  const written = [[]];
  [...element.children].forEach((child) => {
    if (child.localName === 'hr') written.push([]);
    else if (!/^(section )?metadata$/i.test(child.rows?.[0].textContent || '')) written[written.length - 1].push(child);
  });
  sections.forEach((section, s) => {
    const where = `section ${s + 1}`;
    const { classes, data } = reference[s];
    const settings = { ...data, ...(classes.length && { style: classes.join(',') }) };
    Object.entries(settings).forEach(([name, value]) => {
      const found = (section.getAttribute(name) || '').replace(/^\[|\]$/g, '').replace(/\s/g, '');
      if (found !== value.replace(/\s/g, '')) problems.push(`${where}: its setting ${name} is "${found}", not "${value}"`);
    });
    const parts = [...section.children];
    const blocks = parts.filter((n) => /^(block|columns)(_|$)/.test(n.nodeName));
    const tables = written[s].filter((n) => n.localName === 'table');
    if (blocks.length !== tables.length) {
      problems.push(`${where}: ${blocks.length} blocks, ${tables.length} expected`);
      return;
    }
    blocks.forEach((node, b) => {
      const [, name, variants = ''] = tables[b].rows[0].textContent.match(/^([^(]+?)\s*(?:\((.*)\))?$/);
      const at = `${where} ${name}`;
      if (squash(node.getAttribute('classes') || '').replace(/^\[|\]$/g, '') !== squash(variants)) problems.push(`${at}: its options are "${node.getAttribute('classes') || ''}", not "${variants}"`);
      if (!node.nodeName.startsWith('columns')) problems.push(...checkBlock(node, tables[b], at));
    });
    // text outside blocks, and in columns: components of their own
    const loose = (node) => [node, ...node.getElementsByTagName('*')].map((n) => plain(
      n.getAttribute('text') || n.getAttribute('title') || n.getAttribute('linkText') || '',
    )).join('');
    const columns = blocks.filter((n) => n.nodeName.startsWith('columns')).map(loose);
    const wanted = tables.filter((_, b) => blocks[b].nodeName.startsWith('columns')).map((t) => [...t.rows].slice(1).map((row) => row.textContent).join(''));
    columns.push(parts.filter((n) => !blocks.includes(n)).map(loose).join(''));
    wanted.push(written[s].filter((n) => n.localName !== 'table').map((n) => n.textContent).join(''));
    wanted.forEach((value, i) => {
      if (squash(value) !== squash(columns[i])) problems.push(`${where}: text differs: "${columns[i].trim().slice(0, 50)}", not "${value.trim().slice(0, 50)}"`);
    });
    // (smaller headings stay in the text)
    const headings = written[s].filter((n) => /^h[12]$/.test(n.localName)).length;
    const titles = parts.filter((n) => n.getAttribute('titleType')).length;
    if (headings !== titles) problems.push(`${where}: ${titles} headings, ${headings} expected`);
  });
  const images = [...element.querySelectorAll('img')].filter((img) => !/^metadata$/i.test(img.closest('table')?.rows[0].textContent || ''));
  const names = new Set([...content.getElementsByTagName('*')].flatMap((n) => [...n.attributes].map((a) => a.value)));
  images.filter((img) => !names.has(img.getAttribute('src'))).forEach((img) => problems.push(`the image ${img.getAttribute('src').split('/').pop()} is missing`));
  return problems;
}

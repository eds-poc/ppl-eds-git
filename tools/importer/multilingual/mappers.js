/*
 * Block Mapper: one mapper per EDS block, reading the live site's markup for it. A mapper takes
 * the English block (its rows: the shape to fill) and the live content, finds the next live
 * element of its kind that no earlier block took (so live order is kept), and returns the rows,
 * filled with the live page's content only. It never copies English text: what the live page
 * doesn't have stays empty or is reported.
 *
 * Add a block: a function here, keyed by its class name (as in references.js). The live selectors
 * are the live site's (the same in every language).
 */
import { cleanFragment, text } from './live.js';

/**
 * The next live element matching the selector that no block took yet (marked as taken).
 * @param {Element} root
 * @param {string} selector
 * @param {Set<Element>} taken The live elements earlier blocks took (and so their contents)
 * @returns {Element|null}
 */
function take(root, selector, taken) {
  const found = [...root.querySelectorAll(selector)]
    .find((n) => !taken.has(n) && ![...taken].some((t) => t.contains(n)));
  if (found) taken.add(found);
  return found || null;
}

/**
 * A cleaned copy of live nodes: a cell's content (its nodes, without the live layout's wrappers,
 * spacers and empty paragraphs).
 * @returns {Node[]}
 */
function cell(document, nodes, context) {
  const div = document.createElement('div');
  nodes.forEach((n) => div.append(n.cloneNode(true)));
  cleanFragment(div, context);
  div.querySelectorAll('div, span').forEach((n) => n.replaceWith(...n.childNodes));
  div.querySelectorAll('p').forEach((p) => { if (!p.textContent.trim() && !p.querySelector('img')) p.remove(); });
  // (a link on its own becomes a paragraph of its own, as the English cells have it)
  [...div.childNodes].forEach((n) => {
    if (n.nodeName === 'A') {
      const p = document.createElement('p');
      n.replaceWith(p);
      p.append(n);
    }
  });
  return [...div.childNodes].filter((n) => n.nodeType === 1 || n.textContent.trim());
}

/** The heading level the English block uses in a cell (h1–h6), else h2. */
function headingTag(refCell) {
  return refCell?.html.match(/^<(h[1-6])\b/i)?.[1].toLowerCase() || 'h2';
}

const MAPPERS = {
  /*
   * Title: the live page title (`.title-wrapper` heading), at the English block's heading level;
   * its intro and link rows from the live wrapper's text and link, when it has them.
   */
  title({
    document, ref, live, taken,
  }) {
    const wrapper = take(live, '.title-wrapper', taken);
    const heading = wrapper?.querySelector('h1, h2, h3, h4, h5, h6');
    if (!heading || !text(heading)) return { missing: 'no live page title (.title-wrapper heading)' };
    const h = document.createElement(headingTag(ref.rows[0]?.[0]));
    h.textContent = text(heading);
    const intro = [...wrapper.querySelectorAll('p')].filter((p) => text(p));
    const link = wrapper.querySelector('a[href]');
    return {
      rows: ref.rows.map((_, i) => {
        if (i === 0) return [h];
        if (i === 1) return [intro.length ? intro.map((p) => p.cloneNode(true)) : ''];
        if (i === 2) return [link ? link.cloneNode(true) : ''];
        return [''];
      }),
    };
  },

  /*
   * Dropdown (key-value): the label, the namespace and the options, from the live filter: the
   * label before the menu, the selected option (the default, no id) and the menu's links, each as
   * "name | id" with the id from the link's address parameter. The namespace is the English
   * block's (it's the EDS address parameter): the live links must use it.
   */
  dropdown({
    document, ref, live, taken,
  }) {
    const filter = take(live, '.filter-wrapper .filter, .filter', taken);
    const menu = filter?.querySelector('.dropdown');
    if (!menu) return { missing: 'no live filter dropdown (.filter .dropdown)' };
    const refValue = (key) => ref.rows.find((r) => r[0]?.text.toLowerCase() === key)?.[1]?.text || '';
    const namespace = refValue('namespace');
    const label = [...filter.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const remarks = [];
    const ul = document.createElement('ul');
    const current = text(menu.querySelector('.dropdown-toggle'));
    if (current) ul.append(Object.assign(document.createElement('li'), { textContent: current }));
    const ids = [];
    menu.querySelectorAll('.dropdown-menu a[href]').forEach((a) => {
      const id = new URL(a.getAttribute('href'), 'https://x').searchParams.get(namespace);
      if (!id) {
        remarks.push(`Dropdown option "${text(a)}" has no ${namespace} in its link: left out`);
        return;
      }
      ids.push(id);
      ul.append(Object.assign(document.createElement('li'), { textContent: `${text(a)} | ${id}` }));
    });
    const rows = ref.rows.map(([key]) => {
      const k = key.text.toLowerCase();
      if (k === 'label') return [key.text, label];
      if (k === 'namespace') return [key.text, namespace];
      if (k === 'options') return [key.text, ul];
      remarks.push(`Dropdown row "${key.text}" isn't known to the importer: left empty`);
      return [key.text, ''];
    });
    return { rows, remarks, options: { namespace, ids } };
  },

  /*
   * Accordion: one row per live question (`.accordion-item`): the question's text and the
   * answer's content. The live page's questions, in its order (their number may differ from
   * English: that's reported).
   */
  accordion({
    document, ref, live, taken, context,
  }) {
    const accordion = take(live, '.accordion', taken);
    if (!accordion) return { missing: 'no live accordion (.accordion)' };
    const rows = [...accordion.querySelectorAll('.accordion-item')].map((item) => {
      const q = text(item.querySelector('.accordion-button, .accordion-header'));
      const body = item.querySelector('.accordion-body');
      return [q, cell(document, body ? [...body.childNodes] : [], context)];
    }).filter(([q]) => q);
    const remarks = rows.length !== ref.rows.length
      ? [`Accordion: ${rows.length} live questions, ${ref.rows.length} in English`] : [];
    return { rows, remarks };
  },

  /*
   * Columns: one row of cells, from the live card row (`.card-wrapper`): each card's text, its
   * link in a paragraph of its own (as the English cells).
   */
  columns({
    document, ref, live, taken, context,
  }) {
    const wrapper = take(live, '.card-wrapper', taken);
    const cards = wrapper ? [...wrapper.querySelectorAll('.card')] : [];
    if (!cards.length) return { missing: 'no live cards (.card-wrapper .card)' };
    const cells = cards.map((card) => cell(document, [...card.childNodes], context));
    const width = Math.max(...ref.rows.map((r) => r.length));
    const remarks = cells.length !== width ? [`Columns: ${cells.length} live cards, ${width} columns in English`] : [];
    return { rows: [cells], remarks };
  },
};

export default MAPPERS;

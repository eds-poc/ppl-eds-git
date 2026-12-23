/*
 * Block Mapper: one mapper per EDS block, reading the live site's markup for it. A mapper takes
 * the English block (its rows: the shape to fill) and the live content, finds the next live
 * element of its kind that no earlier block took (so live order is kept), and returns the rows,
 * filled with the live page's content only. It never copies English text: what the live page
 * doesn't have stays empty or is reported.
 *
 * It may return `remarks` (listed) and `review` (listed, and the page needs review: something the
 * English block shows is missing on the live page).
 *
 * Add a block: a function here, keyed by its class name (as in references.js). The live selectors
 * are the live site's (the same in every language).
 */
import { fieldHint } from './authoring.js';
import {
  backgroundImage, cleanFragment, embedCode, text,
} from './live.js';

// a live section's title; text-only pages (e.g. the policies) have theirs in a .pageTitle
const LIVE_TITLE = '.title-wrapper, .pageTitle';
// live elements that are a block's: text and rows inside them belong to it
const LIVE_BLOCKS = '.title-wrapper, .pageTitle, .filter, .accordion, .card-wrapper, .partners-wrapper, .featured-card, .newsListing';

/**
 * The next live element matching the selector that no block took yet (marked as taken).
 * @param {Element} root
 * @param {string} selector
 * @param {Set<Element>} taken The live elements earlier blocks took (and so their contents)
 * @param {function(Element): boolean} [matches] A further condition
 * @returns {Element|null}
 */
function take(root, selector, taken, matches = () => true) {
  const found = [...root.querySelectorAll(selector)]
    .find((n) => !taken.has(n) && ![...taken].some((t) => t.contains(n)) && matches(n));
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
  div.querySelectorAll('div, span, section').forEach((n) => n.replaceWith(...n.childNodes));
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

const BLOCK_TAGS = 'p, h1, h2, h3, h4, h5, h6, ul, ol, div, section, article, blockquote, hr';

/** Removes the spaces and line breaks at the start and end of an element. */
function trim(element) {
  ['firstChild', 'lastChild'].forEach((end) => {
    const blank = (n) => n && (n.nodeName === 'BR' || (!n.textContent.trim() && n.nodeName !== 'IMG' && !n.querySelector?.('img')));
    while (blank(element[end])) element[end].remove();
    const node = element[end];
    if (node?.nodeType === 3) node.textContent = end === 'firstChild' ? node.textContent.trimStart() : node.textContent.trimEnd();
  });
  return element;
}

/** Cleaned nodes as paragraphs, headings and lists only, without the live layout and spacers. */
function flow(document, nodes) {
  const out = [];
  let line = null;
  nodes.forEach((n) => {
    if (n.nodeType === 8) return;
    if (n.nodeType === 3 || !(n.matches(BLOCK_TAGS) || n.querySelector(BLOCK_TAGS))) {
      if (!line) {
        line = document.createElement('p');
        out.push(line);
      }
      line.append(n);
      return;
    }
    line = null;
    if (n.matches('ul, ol')) {
      n.querySelectorAll('li p, li div').forEach((p) => p.replaceWith(...p.childNodes, document.createElement('br')));
      n.querySelectorAll('li').forEach(trim);
      out.push(n);
    } else if (n.matches('p, h1, h2, h3, h4, h5, h6')) out.push(n);
    else out.push(...flow(document, [...n.childNodes]));
  });
  return out.map(trim).filter((n) => n.textContent.trim() || n.querySelector('img'));
}

const hasHeading = (refCell) => /<h[1-6]\b/i.test(refCell?.html || '');

/** The heading level the English block uses in a cell (h1–h6), else h2. */
function headingTag(refCell) {
  return refCell?.html.match(/<(h[1-6])\b/i)?.[1].toLowerCase() || 'h2';
}

/**
 * A live heading: its small line above (the eyebrow) and its text, on as many lines as the live
 * one has (paragraphs or line breaks inside it).
 * @returns {{ eyebrow: string, heading: HTMLElement }}
 */
function readHeading(document, live, tag) {
  const copy = live.cloneNode(true);
  const small = copy.querySelector('small');
  const eyebrow = text(small);
  small?.remove();
  copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  const paragraphs = [...copy.querySelectorAll('p')];
  const lines = (paragraphs.length ? paragraphs : [copy])
    .flatMap((n) => n.textContent.split(paragraphs.length || live.querySelector('br') ? '\n' : /$^/))
    .map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const heading = document.createElement(tag);
  lines.forEach((line, i) => heading.append(...(i ? [document.createElement('br')] : []), line));
  return { eyebrow, heading };
}

const MAPPERS = {
  /*
   * Text outside blocks (the English page's default content): a heading is the live section's title
   * (LIVE_TITLE), at the English level; a paragraph is the next live text that is in no
   * block, after what earlier blocks took. Returns `nodes`, not rows.
   */
  default({
    document, ref, live, taken, context,
  }) {
    if (/^h[1-6]$/.test(ref.tag)) {
      const title = take(live, LIVE_TITLE, taken)?.querySelector('h1, h2, h3, h4, h5, h6');
      if (!text(title)) return { missing: 'no live title (.title-wrapper or .pageTitle heading)' };
      const { eyebrow, heading } = readHeading(document, title, ref.tag);
      return { nodes: [...(eyebrow ? [Object.assign(document.createElement('p'), { textContent: eyebrow })] : []), heading] };
    }
    if (ref.tag !== 'p') return { missing: `the importer has no mapper for <${ref.tag}>`, unsupported: true };
    const found = take(live, 'p, strong, b', taken, (n) => text(n) && !n.closest(LIVE_BLOCKS)
      && [...taken].every((t) => t.compareDocumentPosition(n) % 8 >= 4)); // (4: n follows t)
    if (!found) return { missing: 'no live text here' };
    const p = document.createElement('p');
    p.append(...cell(document, [...found.childNodes], context));
    p.querySelectorAll('p').forEach((inner) => inner.replaceWith(...inner.childNodes));
    if (found.closest('strong, b')) {
      const strong = document.createElement('strong');
      strong.append(...p.childNodes);
      p.append(strong);
    }
    return { nodes: [p] };
  },

  /*
   * A section of the English page that is only text: all of the next live section's text, in its
   * order (a translation needn't have as many paragraphs as the English page), up to the next live
   * block. Returns `nodes`, not rows. Tables aren't taken, so they are reported.
   */
  text({
    document, refs, live, taken, context,
  }) {
    const nodes = [];
    if (/^h[1-6]$/.test(refs[0].tag)) {
      const title = MAPPERS.default({
        document, ref: refs[0], live, taken, context,
      });
      nodes.push(...(title.nodes || []));
      if (refs.length === 1) return title;
    }
    const follows = (n) => [...taken].every((t) => t.compareDocumentPosition(n) % 8 >= 4);
    const other = `${LIVE_BLOCKS}, table`;
    const free = (n) => text(n) && follows(n) && !n.parentElement.closest(other);
    const walker = document.createTreeWalker(live, 4);
    let first = walker.nextNode();
    while (first && !free(first)) first = walker.nextNode();
    if (!first) return nodes.length ? { nodes } : { missing: 'no live text here' };
    const section = first.parentElement.closest('section');
    const found = [];
    // (false: at the next live block)
    const collect = (parent) => [...parent.childNodes].every((n) => {
      if (n.nodeType === 1 && n.matches(other)) return !found.length || !n.matches(LIVE_BLOCKS);
      if (n.nodeType === 1 && (n.querySelector(other) || [...taken].some((t) => n.contains(t)))) {
        return collect(n);
      }
      if (follows(n)) found.push(n);
      return true;
    });
    collect(section && live.contains(section) ? section : live);
    found.forEach((n) => taken.add(n));
    const div = document.createElement('div');
    div.append(...found.map((n) => n.cloneNode(true)));
    cleanFragment(div, context);
    div.querySelectorAll('span').forEach((n) => n.replaceWith(...n.childNodes));
    nodes.push(...flow(document, [...div.childNodes]));
    return { nodes };
  },

  /*
   * Title: the live page title (LIVE_TITLE's heading), at the English block's heading level;
   * its intro and link rows from the live wrapper's text and link, when it has them. Where the
   * English block has its small line in the first row and the heading in the second, so has this.
   */
  title({
    document, ref, live, taken, context,
  }) {
    const wrapper = take(live, LIVE_TITLE, taken);
    const title = wrapper?.querySelector('h1, h2, h3, h4, h5, h6');
    if (!title || !text(title)) return { missing: 'no live page title (.title-wrapper or .pageTitle heading)' };
    const second = !hasHeading(ref.rows[0]?.[0]) && hasHeading(ref.rows[1]?.[0]);
    const tag = headingTag(ref.rows[second ? 1 : 0]?.[0]);
    const { eyebrow, heading } = readHeading(document, title, tag);
    const intro = cell(document, [...wrapper.querySelectorAll('p')]
      .filter((p) => text(p) && !title.contains(p)), context);
    const link = [...wrapper.querySelectorAll('a[href]')].find((a) => !a.closest('p'));
    const line = eyebrow ? [Object.assign(document.createElement('p'), { textContent: eyebrow })] : [];
    const rows = second ? [[eyebrow], [[heading, ...intro]]] : [[[...line, fieldHint(document, 'heading_title'), heading]], [intro]];
    rows.push([link ? cell(document, [link], context) : '']);
    return {
      rows: ref.rows.map((_, i) => rows[i] || ['']),
      review: second && !eyebrow ? ['Title: the live title has no small line above it: left empty'] : [],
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
      ? [`Accordion: ${rows.length} live questions, ${ref.rows.length} on the reference page`] : [];
    return { rows, remarks };
  },

  /*
   * Columns: one row of cells, from the live markup for the English variant:
   * - text-image: the next live row (`.row`) of columns that isn't inside another block
   * - media-image: the logos (`.partners-wrapper`), an image a cell (their `#` links go nowhere)
   * - a single column of text in English: the next live text (`.fs-5`) that is in no block or row
   * - others: the card row (`.card-wrapper`), each card's text, its link in a paragraph of its own
   */
  columns({
    document, ref, live, taken, context,
  }) {
    const has = (variant) => ref.variants.includes(variant);
    let parts;
    let what = 'cards';
    const review = [];
    if (has('text-image')) {
      what = 'columns';
      const row = take(live, '.row', taken, (n) => n.children.length > 1
        && (text(n) || n.querySelector('img')) && !n.closest(LIVE_BLOCKS) && !n.querySelector('.row'));
      if (!row) return { missing: 'no live text and image row (.row with columns)' };
      parts = [...row.children].map((column) => [...column.childNodes]);
      if (!row.querySelector('img')) review.push('Columns: the live page has no image beside this text: left empty');
    } else if (has('media-image')) {
      what = 'images';
      const wrapper = take(live, '.partners-wrapper', taken);
      parts = [...(wrapper?.querySelectorAll('img') || [])].map((img) => {
        const link = img.closest('a[href]');
        return [link && link.getAttribute('href') !== '#' ? link : img];
      });
      if (!parts.length) return { missing: 'no live images (.partners-wrapper img)' };
    } else if (ref.rows.length === 1 && ref.rows[0].length === 1) {
      const part = take(live, '.fs-5', taken, (n) => text(n) && !n.closest(`.row, ${LIVE_BLOCKS}`));
      if (!part) return { missing: 'no live text (.fs-5)' };
      parts = [[...part.childNodes]];
    } else {
      const wrapper = take(live, '.card-wrapper', taken);
      parts = [...(wrapper?.querySelectorAll('.card') || [])].map((card) => [...card.childNodes]);
      if (!parts.length) return { missing: 'no live cards (.card-wrapper .card)' };
    }
    const cells = parts.map((nodes) => cell(document, nodes, context));
    const width = Math.max(...ref.rows.map((r) => r.length));
    const remarks = cells.length !== width ? [`Columns: ${cells.length} live ${what}, ${width} columns on the reference page`] : [];
    return { rows: [cells], remarks, review };
  },

  /*
   * Cards: the live listing (`.newsListing`), a row a card: its picture (a background image there),
   * described by the card's title as on the English cards, and its text.
   */
  cards({
    document, ref, live, taken, context,
  }) {
    const list = take(live, '.newsListing', taken);
    const cards = [...(list?.querySelectorAll('.offerCarousel-item') || [])];
    if (!cards.length) return { missing: 'no live cards (.newsListing .offerCarousel-item)' };
    const review = [];
    const rows = cards.map((card, i) => {
      const heading = card.querySelector('h1, h2, h3, h4, h5, h6');
      const name = text(heading) || `card ${i + 1}`;
      const picture = card.querySelector('.offerImg');
      const background = picture && backgroundImage(picture);
      if (!background) review.push(`Cards: no picture for "${name}" on the live page (or in its downloaded copy): left empty`);
      const copy = card.cloneNode(true);
      copy.querySelector('.offerImg')?.replaceWith(...copy.querySelector('.offerImg').childNodes);
      const title = copy.querySelector('h1, h2, h3, h4, h5, h6');
      const tag = headingTag(ref.rows[0]?.[1]);
      if (title) title.replaceWith(readHeading(document, heading, tag).heading);
      return [
        background ? Object.assign(document.createElement('img'), { src: new URL(background, context.liveUrl).href, alt: text(heading) }) : '',
        cell(document, [...copy.childNodes], context),
      ];
    });
    const remarks = rows.length !== ref.rows.length ? [`Cards: ${rows.length} live cards, ${ref.rows.length} on the reference page`] : [];
    return { rows, remarks, review };
  },

  /*
   * Image (a page's banner): the live banner (`.pagebannerImg`), a background image without a
   * description: the page's title describes it, as on the English pages.
   */
  image({
    document, ref, live, taken, context,
  }) {
    const banner = take(live, '.pagebannerImg', taken, (n) => backgroundImage(n) || n.querySelector('img'));
    if (!banner) return { missing: 'no live banner (.pagebannerImg with an image)' };
    const src = backgroundImage(banner) || banner.querySelector('img').getAttribute('src');
    const title = [...live.querySelectorAll(LIVE_TITLE)].map((n) => text(n.querySelector('h1, h2, h3, h4, h5, h6'))).find(Boolean);
    const image = Object.assign(document.createElement('img'), {
      src: new URL(src, context.liveUrl).href, alt: banner.querySelector('img')?.alt || title || '',
    });
    const link = banner.closest('a[href]') || banner.querySelector('a[href]');
    const href = link ? cell(document, [Object.assign(link.cloneNode(false), { textContent: link.getAttribute('href') })], context) : '';
    return {
      rows: [[image, href].slice(0, Math.max(ref.rows[0]?.length || 0, link ? 2 : 1))],
      review: image.alt ? [] : ['Image: no title on the live page to describe the banner: write its alt text in AEM'],
    };
  },

  /*
   * Embed Code (an offer's or a news story's text): its own HTML (a story's introduction,
   * `.news-content`, and each `.fr-view` of the section), as code, a row each, as on the English
   * pages.
   */
  'embed-code': ({
    document, ref, live, taken, context,
  }) => {
    const types = ref.rows.map((row) => row[0]?.text.toLowerCase());
    if (types.some((type) => type !== 'html')) return { missing: `only its HTML rows can be imported (the reference has ${types.join(', ')})`, unsupported: true };
    const filled = (n) => text(n) || n.querySelector('img, video, template');
    const TEXT = '.news-content, .fr-view';
    const first = take(live, TEXT, taken, filled);
    if (!first) return { missing: 'no live offer or news text (.fr-view, .news-content)' };
    const views = [first];
    const section = first.closest('section') || live;
    for (let next = first; next;) {
      next = take(section, TEXT, taken, filled);
      if (next) views.push(next);
    }
    const review = [];
    const rows = views.map((view) => {
      const result = embedCode(view, context);
      review.push(...result.review);
      const pre = document.createElement('pre');
      pre.append(Object.assign(document.createElement('code'), { textContent: result.code }));
      return ['html', pre, '', ''];
    });
    return { rows, review };
  },

  /*
   * Product Passes: the passes come from the site's service. The live page's HTML has no product
   * codes, so they are the English block's (`settings`: not text); its message isn't on the live
   * page and stays empty.
   */
  'product-passes': ({ ref }) => {
    const settings = ref.rows.map(([name]) => name.text);
    const rows = ref.rows.map(([name, value]) => {
      if (name.text.toLowerCase() !== 'products') return [name.text, ''];
      settings.push(value?.text || '');
      return [name.text, value?.text || ''];
    });
    return {
      rows,
      settings,
      review: ['Product Passes: the product codes are the reference page\'s (the live page\'s HTML has none): check they are sold for this language, and write the Empty message in AEM'],
    };
  },

  /*
   * Featured Carousel: the live feature card (`.featured-card`): its background image in the first
   * row, when the English block has one, then a slide: its text (small line, heading, text) and its
   * image.
   */
  'featured-carousel': ({
    document, ref, live, taken, context,
  }) => {
    const card = take(live, '.featured-card', taken);
    const title = card?.querySelector('h1, h2, h3, h4, h5, h6');
    if (!text(title)) return { missing: 'no live feature card (.featured-card with a heading)' };
    const remarks = [];
    const review = [];
    const slides = ref.rows.filter((row) => row.length > 1);
    if (slides.length !== 1) remarks.push(`Featured Carousel: 1 live slide, ${slides.length} on the reference page`);
    const content = title.parentElement.cloneNode(true);
    const { heading } = readHeading(document, title, headingTag(slides[0]?.[0]));
    content.querySelector('h1, h2, h3, h4, h5, h6').replaceWith(heading);
    content.querySelectorAll('small').forEach((small) => {
      small.replaceWith(Object.assign(document.createElement('p'), { textContent: text(small) }));
    });
    const image = card.querySelector('img');
    const rows = [[
      [fieldHint(document, 'content_text'), ...cell(document, [...content.childNodes], context)],
      image && !title.parentElement.contains(image) ? cell(document, [image], context) : '',
    ]];
    if (slides.length < ref.rows.length) {
      const background = backgroundImage(card);
      if (!background) review.push('Featured Carousel: no background image on the live page (or in its downloaded copy): left empty');
      rows.unshift([background ? Object.assign(document.createElement('img'), { src: new URL(background, context.liveUrl).href, alt: '' }) : '']);
    }
    return { rows, remarks, review };
  },
};

// a settings row's name and value that count for every language: codes, numbers and addresses
const SETTING_NAME = /(^|-)(codes?|ids?|iata|products?|partner|page|link|url|type|namespace|max-length)$/i;
const SETTING_VALUE = /^(\d[\d.,]*|[A-Z]{2,}\d+|[A-Z0-9]{2,}(\s*[,;]\s*[A-Z0-9]{2,})+|https?:\/\/\S+|\/\S*)$/;

/**
 * The rule for simple blocks without a mapper of their own, or null when the block isn't one:
 * - an empty one (e.g. Divider): as it is
 * - a list of settings (name | value): the settings are the English block's, with its links in the
 *   page's language; its texts aren't the live page's to be found in one place, so they stay empty
 *   and are reported. It never copies English text.
 * Every setting the block can have is written, in its order: the AEM conversion goes by position.
 * @param {Object} ref The English block
 * @returns {function|null} A mapper
 */
export function simpleBlock(ref) {
  const cells = ref.rows.flat();
  const inOrder = (rows) => (ref.keyValue && ref.fields?.length
    ? ref.fields.map((name) => rows.find((row) => row[0] === name) || [name, '']) : rows);
  if (cells.every((c) => !c.text && !/<(img|a|picture)\b/i.test(c.html))) {
    return () => ({ rows: inOrder(ref.rows.map((row) => row.map(() => ''))) });
  }
  if (!ref.keyValue || ref.rows.some((row) => row.length !== 2)) return null;
  return ({ context }) => {
    const settings = [...ref.rows.map(([name]) => name.text), ...(ref.fields || [])];
    const texts = [];
    const used = [];
    const rows = ref.rows.map(([name, { text: value, html }]) => {
      const address = html.match(/<a\b[^>]*href="([^"]*)"/i)?.[1];
      const isLink = SETTING_NAME.test(name.text) && address;
      if (isLink || (value && (SETTING_NAME.test(name.text) || SETTING_VALUE.test(value)))) {
        // (a page of the site: in the page's language, wherever the English site keeps its pages)
        const own = (isLink ? address : value).replace(/^(\/content\/[^/]+)?\/en-uk(?=\/|$)/, `/${context.folder}`);
        settings.push(value, own);
        used.push(`${name.text} ${own}`);
        return [name.text, own];
      }
      if (value || /<(img|picture)\b/i.test(html)) texts.push(name.text);
      return [name.text, ''];
    });
    const lost = ref.rows.filter(([name]) => ref.fields?.length && !ref.fields.includes(name.text));
    const review = lost.length ? [`${ref.name}: not in this project's block, left out: ${lost.map(([name]) => name.text).join(', ')}`] : [];
    if (used.length) review.push(`${ref.name}: settings from the reference page, check they are right for this page: ${used.join('; ')}`);
    if (texts.length) review.push(`${ref.name}: write these in AEM, in the page's language: ${texts.join(', ')}`);
    return { rows: inOrder(rows), settings, review };
  };
}

export default MAPPERS;

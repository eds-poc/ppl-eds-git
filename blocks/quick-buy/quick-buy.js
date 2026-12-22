import { translate } from '../../scripts/i18n.js';
import {
  PASSES_TIMEOUT_MS as TIMEOUT_MS, buildAddButton, buildPoints, formatPrice, icon, openPassDetails,
  readCurrency, readPass, takeSelectedPass, trackPassView,
} from '../../scripts/passes.js';
import {
  el, fetchPass, fetchPassList, getApiContext, isPreview, readApiRow, readPassList,
} from '../../scripts/properties.js';
import { moveInstrumentation } from '../../scripts/scripts.js';

const ADD_TO_CART = 'quick-buy:add-to-cart';
const PRODUCT_CODE = /^[A-Z0-9]+$/;
const HEADINGS = 'h1, h2, h3, h4, h5, h6';

/**
 * The authored rows: an optional header row (a heading and intro, no product code), the passes
 * service's codes (`propertycode | …`, `iata-code | …`) and one row per pass: the product code |
 * the tag (the first line) and the Best for lines (a list).
 * @param {Element} block
 * @returns {{header: Node[], headerCell: Element|null, codes: Object<string, string>,
 *   products: {code: string, tag: string, lines: string[], source: Element,
 *   placeholder?: string}[], skipped: string[]}} `headerCell` and `source` (the pass's row)
 *   carry Universal Editor's instrumentation; `placeholder` marks an editor pass without a valid
 *   product code (`new`, or the code as typed)
 */
function readRows(block) {
  const header = [];
  let headerCell = null;
  const codes = {};
  const products = [];
  const skipped = [];
  const rows = [...block.children];
  // Universal Editor: the block's own fields come first, a cell each (the header, the property
  // code, the airport code), then a row per pass. The last two one-cell rows before the first
  // pass that aren't the header are the codes
  const firstPass = rows.findIndex((row) => row.children.length > 1);
  const lead = firstPass < 0 ? rows : rows.slice(0, firstPass);
  const fields = lead.filter((row) => !row.querySelector(HEADINGS));
  const fieldCodes = fields.length >= 2 ? fields.slice(-2) : [];
  rows.forEach((row) => {
    const [first, second] = row.children;
    const code = (first?.textContent || '').trim().toUpperCase();
    // (read first: "PROPERTYCODE" looks like a product code)
    const api = readApiRow(row);
    const fieldCode = fieldCodes.indexOf(row);
    if (api) {
      codes[api.name] = api.value;
    } else if (fieldCode >= 0) {
      codes[['propertyCode', 'iataCode'][fieldCode]] = row.textContent.trim();
    } else if (code && PRODUCT_CODE.test(code) && second) {
      const lines = [...second.querySelectorAll('li')]
        .map((li) => li.textContent.trim())
        .filter(Boolean);
      const texts = [...second.children]
        .filter((node) => !node.matches('ul, ol'))
        .map((node) => node.textContent.trim())
        .filter(Boolean);
      const loose = second.children.length ? '' : second.textContent.trim();
      if (loose) texts.push(loose);
      // without a list, the lines after the tag are the Best for lines
      if (!lines.length) lines.push(...texts.slice(1));
      products.push({
        code, tag: texts[0] || '', lines, source: row,
      });
    } else if (row.hasAttribute('data-aue-resource')) {
      // Universal Editor: a pass without a (valid) product code yet, e.g. one just added with +,
      // stays as a placeholder card so it can be selected and filled in (only the editor's rows
      // carry data-aue-*, the live site never sees one)
      products.push({
        code: '', tag: '', lines: [], source: row, placeholder: code || 'new',
      });
    } else if (!products.length && row.querySelector(HEADINGS)) {
      headerCell ||= first;
      [...row.children].forEach((cell) => header.push(...cell.childNodes));
    } else if (row.textContent.trim()) {
      skipped.push(row.textContent.trim().slice(0, 40));
    }
  });
  return {
    header, headerCell, codes, products, skipped,
  };
}

/**
 * A pass card: the tag and Best for lines from the page straight away, the rest (image, name,
 * price, points, Learn more and Add to Cart) once the service answers.
 * @param {{code: string, tag: string, lines: string[]}} product
 * @returns {{card: HTMLElement, fill: Function}}
 */
function buildCard(product) {
  const card = el('li', 'quick-buy-card');
  card.setAttribute('aria-busy', 'true');
  if (product.tag) card.append(el('p', 'quick-buy-tag', product.tag));
  const media = el('div', 'quick-buy-media');
  const body = el('div', 'quick-buy-body');
  // the name over the price and points
  const head = el('div', 'quick-buy-head');
  const name = el('h3', 'quick-buy-name');
  const pricing = el('div', 'quick-buy-pricing');
  const price = el('p', 'quick-buy-price');
  pricing.append(price);
  head.append(name, pricing);
  body.append(head);
  const bestFor = [];
  if (product.lines.length) {
    const list = el('ul', 'quick-buy-lines');
    list.append(...product.lines.map((line) => {
      const item = el('li');
      item.append(icon('check-line', '', 'quick-buy-check'), el('span', '', line));
      return item;
    }));
    bestFor.push(el('p', 'quick-buy-best-for', translate('quickBuyBestFor')), list);
  }
  const actions = el('div', 'quick-buy-actions');
  card.append(media, body);
  body.append(...bestFor, actions);

  let shown = '';
  /**
   * Shows the pass's data (again when it changes, e.g. a fresh price after the session's kept one;
   * the same data leaves the card as it is).
   * @param {Object} pass See readPass
   */
  const fill = (pass) => {
    const data = JSON.stringify(pass);
    if (data === shown) return;
    shown = data;
    media.replaceChildren();
    price.replaceChildren();
    pricing.querySelector('.quick-buy-points')?.remove();
    actions.replaceChildren();
    if (pass.image) {
      const img = el('img');
      img.src = pass.image;
      img.alt = pass.name;
      img.loading = 'lazy';
      img.decoding = 'async';
      media.append(img);
    }
    name.textContent = pass.name;
    price.append(el('b', '', formatPrice(pass.total, pass.currency)));
    if (pass.perVisit) {
      price.append(' ', el('span', 'quick-buy-per-visit', `(${formatPrice(pass.perVisit, pass.currency)}${translate('quickBuyPerVisit')})`));
    }
    if (pass.points) price.after(buildPoints(pass.points, 'quick-buy-points'));
    const learn = el('button', 'quick-buy-learn', translate('quickBuyLearnMore'));
    learn.type = 'button';
    learn.setAttribute('aria-haspopup', 'dialog');
    learn.setAttribute('aria-label', `${translate('quickBuyLearnMore')}: ${pass.name}`);
    learn.addEventListener('click', () => {
      openPassDetails(pass, learn, ADD_TO_CART);
      // GA4's view_item for the pass
      trackPassView(pass);
    });
    actions.append(learn, buildAddButton(pass, 'quick-buy-add', ADD_TO_CART));
    card.removeAttribute('aria-busy');
  };
  /**
   * Universal Editor: turns the card into a placeholder with a note for the author, e.g. a pass
   * without a product code yet or one the passes service doesn't have, so it stays selectable.
   * @param {string} text
   */
  const markUnavailable = (text) => {
    card.removeAttribute('aria-busy');
    card.classList.add('is-unavailable');
    // (the image and details only come from the service)
    media.remove();
    body.remove();
    card.querySelector('.quick-buy-note')?.remove();
    card.append(el('p', 'quick-buy-note', text));
  };
  return {
    card, fill, markUnavailable, isFilled: () => !!shown,
  };
}

/**
 * Universal Editor: the note on a pass card the page can't show.
 * @param {string} placeholder `new` (no product code yet), else the code as typed
 * @returns {string}
 */
function placeholderNote(placeholder) {
  return placeholder === 'new'
    ? 'New pass: add a product code (e.g. PRD3705), then its tag and Best for list.'
    : `"${placeholder}" isn't a product code: use letters and digits only (e.g. PRD3705).`;
}

/**
 * A note in place of the passes (the service failed), with Try again, and a hint for authors
 * on the preview site.
 * @param {HTMLElement} at
 * @param {string} text
 * @param {Function} [retry]
 * @param {string[]} [hints]
 * @param {boolean} [forAuthors] Whether the hints are shown (the preview site, the editor)
 */
function showMessage(at, text, retry, hints = [], forAuthors = isPreview()) {
  const box = el('div', 'quick-buy-message');
  box.setAttribute('role', 'alert');
  if (text) box.append(el('p', '', text));
  if (forAuthors) hints.forEach((hint) => box.append(el('p', 'quick-buy-hint', hint)));
  if (retry) {
    const again = el('button', 'button secondary', translate('propertyRetry'));
    again.type = 'button';
    again.addEventListener('click', retry);
    box.append(again);
  }
  at.replaceChildren(box);
}

/**
 * Decorates the quick buy block: a row of passes from the passes service, as the source lounge
 * passes page's quick buy. The page authors the product codes, each pass's tag and its Best for
 * lines (and an optional heading and intro), and the property and airport codes the service asks
 * for (see getApiContext); the name, image, price, points and details come from the service, in
 * the visitor's currency (passes.js `readCurrency`).
 * @param {Element} block
 */
export default function decorate(block) {
  const {
    header, headerCell, codes, products, skipped,
  } = readRows(block);
  const context = getApiContext(codes);
  const hints = skipped.map((text) => `A row without a product code was left out: "${text}".`);
  block.replaceChildren();
  if (header.length) {
    const head = el('div', 'quick-buy-header');
    head.append(...header);
    head.querySelector(HEADINGS)?.classList.add('quick-buy-title');
    if (headerCell) moveInstrumentation(headerCell, head);
    block.append(head);
  }
  const results = el('div', 'quick-buy-results');
  block.append(results);
  // Universal Editor (only there the block carries data-aue-resource): every pass keeps a card,
  // also one that can't be shown yet, so authors can select it, and the hints are shown
  const inEditor = block.hasAttribute('data-aue-resource');
  const forAuthors = isPreview() || inEditor;
  if (context.problems.length || !products.length) {
    // nothing to show visitors; authors see why on the preview site and in the editor
    if (!products.length) hints.push('Add a row per pass: the product code, then its tag and Best for list.');
    hints.push(...context.problems);
    if (forAuthors) showMessage(results, '', null, hints, true);
    else block.hidden = true;
    if (inEditor && products.length) {
      const grid = el('ul', 'quick-buy-grid');
      products.forEach((product) => {
        const { card, markUnavailable } = buildCard(product);
        moveInstrumentation(product.source, card);
        markUnavailable(product.placeholder ? placeholderNote(product.placeholder)
          : 'Add the block\'s property and airport codes to load this pass.');
        grid.append(card);
      });
      results.prepend(grid);
    }
    return;
  }

  const currency = readCurrency();
  // the Kwanko listing tag went out (once a page, once the service has answered)
  let tagged = false;
  const load = () => {
    const grid = el('ul', 'quick-buy-grid');
    const cards = products.map((product) => ({ product, ...buildCard(product) }));
    // (Universal Editor: each pass's item stays selectable on its card, again after Try again)
    cards.forEach(({ product, card, markUnavailable }) => {
      moveInstrumentation(product.source, card);
      product.source = card;
      // (Universal Editor: a pass without a product code yet isn't asked for)
      if (product.placeholder) markUnavailable(placeholderNote(product.placeholder));
    });
    grid.append(...cards.map(({ card }) => card));
    results.replaceChildren(grid);
    /**
     * Fills the cards whose passes are in a list.
     * @param {Map<string, Object>} list By product code
     */
    const show = (list) => cards.forEach(({ product, fill }) => {
      const item = list.get(product.code);
      const pass = item ? readPass(item) : null;
      if (pass) fill(pass);
    });
    // a page seen again in this session: the passes straight away, refreshed below
    const kept = readPassList(context, currency);
    if (kept) show(kept);
    // the passes the service says it doesn't have
    const gone = new Set();
    /**
     * Leaves out the passes the service doesn't have (or has no price for), with a hint. A pass
     * shown from the session whose own call failed stays. In the Universal Editor such a pass
     * keeps its card, with a note, so it can be selected and its code fixed.
     */
    const finish = (list) => {
      const missing = [];
      cards.forEach(({
        product, card, isFilled, markUnavailable,
      }) => {
        if (product.placeholder) return;
        const item = list.get(product.code);
        if (item && readPass(item)) return;
        if (item || gone.has(product.code) || !isFilled()) {
          const text = `${product.code} isn't in the passes service, or has no price.`;
          if (inEditor) markUnavailable(text);
          else card.remove();
          missing.push(text);
        }
      });
      const notes = [...hints, ...missing];
      if (!grid.children.length) {
        if (forAuthors) showMessage(results, '', null, notes, true);
        else block.hidden = true;
      } else if (notes.length && forAuthors) {
        const note = el('div');
        showMessage(note, '', null, notes, true);
        results.append(note.firstChild);
      }
    };
    // one call for all the passes (the service takes one code per call; its whole list answers as
    // fast as one code); a pass the list doesn't have is asked for on its own
    fetchPassList(context, currency, TIMEOUT_MS)
      .then((list) => {
        show(list);
        const others = cards.filter(({ product }) => !product.placeholder
          && !list.has(product.code));
        const askOne = ({ product, fill }) => fetchPass(product.code, context, currency, TIMEOUT_MS)
          .then((item) => {
            const pass = item ? readPass(item) : null;
            if (!pass) {
              gone.add(product.code);
              return;
            }
            list.set(product.code, item);
            fill(pass);
          });
        return Promise.allSettled(others.map(askOne)).then(() => {
          finish(list);
          // the Kwanko listing tag: the passes shown (the cards kept), their catalogue codes in the
          // page's order (it waits for Kwanko UniJS, which loads with the other tags)
          const catalogueCodes = cards
            .filter(({ card, isFilled }) => card.isConnected && isFilled())
            .map(({ product }) => list.get(product.code) || kept?.get(product.code))
            .map((item) => (item ? readPass(item)?.catalogueCode : ''))
            .filter(Boolean);
          if (!tagged && catalogueCodes.length) {
            tagged = true;
            import('../../scripts/kwanko.js').then(({ listingTag }) => listingTag(catalogueCodes));
          }
          // the promotional address's pass (?selectedPassID=) into the cart
          takeSelectedPass(list, block, ADD_TO_CART);
        });
      })
      .catch((error) => {
        // eslint-disable-next-line no-console
        console.error('quick-buy: could not load the passes', error);
        // the session's passes stay when they're all there; otherwise, Try again
        const open = cards.filter(({ product, isFilled }) => !product.placeholder && !isFilled());
        if (!open.length) return;
        if (inEditor) {
          // (Universal Editor: the cards stay selectable, with the message below them)
          open.forEach(({ markUnavailable }) => markUnavailable(translate('quickBuyError')));
          const note = el('div');
          showMessage(note, translate('quickBuyError'), load, hints, true);
          results.append(note.firstChild);
        } else {
          showMessage(results, translate('quickBuyError'), load, hints);
        }
      });
  };
  load();
}

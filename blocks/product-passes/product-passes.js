/**
 * The Product Passes block: a grid of lounge passes to buy, as the source offer pages' passes
 * (`.offer-place-wrapper`, e.g. /en-uk/offers/ppl-pass-canada). The authored table: the passes'
 * product codes (`Products`, the request's `productCode` list) and the block's texts (TEXTS); the
 * passes service is asked for those products only. The pass page (Property Detail) asks for its
 * property's passes instead (see decorate). The passes and everything on them come from the
 * service, in its order: the image, name, location, price, points, location tags, Learn more (the
 * shared pass pop-up) and Add to Cart (scripts/passes.js).
 */
import { translate } from '../../scripts/i18n.js';
import {
  PASSES_TIMEOUT_MS, buildAddButton, buildLearnButton, formatPrice, locationName, readCurrency,
  readPass, takeSelectedPass,
} from '../../scripts/passes.js';
import {
  el, fetchPassList, getApiContext, isPreview, readPassList, toKey,
} from '../../scripts/properties.js';
import { cellText, clean } from '../../scripts/utility.js';

// the cart takes a pass announced under this name (scripts/scripts.js CART_EVENTS)
const ADD_TO_CART = 'product-passes:add-to-cart';

// the settings rows (not texts; names ignore capitals and spaces): the passes' product codes
const SETTINGS = { products: 'Products' };

// the authored texts: the block's name for each, and its row's name; a text left out isn't shown
const TEXTS = {
  empty: 'Empty message',
};

// what a product code looks like (e.g. PRD2766); others are left out, with a note on preview pages
const PRODUCT_CODE = /^[A-Z0-9]+$/;

// placeholder cards while the passes load: a row's worth at the widest layout
const PLACEHOLDERS = 3;

/**
 * The authored settings, rows of name | value (names ignore capitals and spaces):
 * - `productCodes`: the `Products` row's codes, comma-separated (or one per line), once each;
 * - `texts`: the authored texts by their TEXTS key ('' when not authored);
 * - `notes`: what couldn't be used (rows not found or not known, codes that don't look like
 *   product codes), for preview pages.
 * @param {HTMLElement} block
 * @returns {{productCodes: string[], texts: Object<string, string>, notes: string[]}}
 */
function readSettings(block) {
  // (a row the block doesn't read, e.g. a `propertycode` or `iata-code` left from before, is one
  // of the rows not known)
  const cells = [...block.children].map((row) => [...row.children]);
  const cell = (name) => cells.find((c) => c.length >= 2
    && toKey(c[0].textContent) === toKey(name))?.[1];
  const notes = [];

  const products = cell(SETTINGS.products);
  // codes separated by commas, semicolons, spaces or lines
  const listed = products ? cellText(products).split(/[,;\s]+/)
    .map((code) => code.trim().toUpperCase()).filter(Boolean) : [];
  const wrong = listed.filter((code) => !PRODUCT_CODE.test(code));
  if (wrong.length) notes.push(`${SETTINGS.products}: "${wrong.join('", "')}" left out (not a product code)`);
  const productCodes = [...new Set(listed.filter((code) => PRODUCT_CODE.test(code)))];

  const texts = Object.fromEntries(Object.entries(TEXTS)
    .map(([key, name]) => [key, clean(cell(name)?.textContent)]));
  // a row name mistyped leaves its text out without a word: say so on preview pages
  const known = [...Object.values(SETTINGS), ...Object.values(TEXTS)].map(toKey);
  const missing = Object.entries(TEXTS).filter(([key]) => !texts[key]).map(([, name]) => name);
  const unknown = cells.filter((c) => c.length >= 2)
    .map((c) => clean(c[0].textContent))
    .filter((name) => name && !known.includes(toKey(name)));
  if (missing.length || unknown.length) {
    notes.push(`rows not found: ${missing.join(', ') || 'none'}; rows not known: ${unknown.join(', ') || 'none'}`);
  }
  return { productCodes, texts, notes };
}

/**
 * A pass card, as the source offer page's: the image, the name and its first location beside the
 * price and points, a dashed line, every location as a tag, Learn more (the shared pass pop-up)
 * and Add to Cart.
 * @param {Object} pass See scripts/passes.js readPass
 * @returns {HTMLElement}
 */
function buildCard(pass) {
  const card = el('li', 'product-passes-card');
  const media = el('div', 'product-passes-media');
  if (pass.image) {
    const img = el('img');
    img.src = pass.image;
    img.alt = pass.name;
    img.loading = 'lazy';
    img.decoding = 'async';
    media.append(img);
  }
  const body = el('div', 'product-passes-body');
  const head = el('div', 'product-passes-head');
  const title = el('div', 'product-passes-title');
  title.append(el('h3', 'product-passes-name', pass.name));
  const names = pass.locations.map(locationName);
  if (names.length) title.append(el('p', 'product-passes-location', names[0]));
  const pricing = el('div', 'product-passes-pricing');
  pricing.append(el('p', 'product-passes-price', formatPrice(pass.total, pass.currency)));
  // (as the source offer card writes it: "+150 ST Points", text only)
  if (pass.points) pricing.append(el('p', 'product-passes-points', pass.points));
  head.append(title, pricing);
  body.append(head);
  if (names.length) {
    const tags = el('ul', 'product-passes-tags');
    tags.append(...names.map((name) => el('li', 'product-passes-tag', name)));
    body.append(tags);
  }
  body.append(buildLearnButton(pass, 'product-passes-learn', ADD_TO_CART));
  // (the site's primary button, as the source's Add To Cart)
  const actions = el('div', 'product-passes-actions');
  actions.append(buildAddButton(pass, 'button primary product-passes-add', ADD_TO_CART));
  card.append(media, body, actions);
  return card;
}

/**
 * A placeholder card while the passes load: the image and three lines, shimmering.
 * @returns {HTMLElement}
 */
function buildPlaceholder() {
  const card = el('li', 'product-passes-card product-passes-placeholder');
  card.setAttribute('aria-hidden', 'true');
  const body = el('div', 'product-passes-body');
  body.append(...['title', 'line', 'button']
    .map((kind) => el('span', `skeleton product-passes-bone product-passes-bone-${kind}`)));
  card.append(el('div', 'skeleton product-passes-media product-passes-bone'), body);
  return card;
}

/**
 * A message in place of the passes (the service failed, or answered none), with Try again for a
 * failure, and the notes for authors on preview pages.
 * @param {HTMLElement} at
 * @param {string} text
 * @param {Function} [retry]
 * @param {string[]} [notes]
 */
function showMessage(at, text, retry, notes = []) {
  const box = el('div', 'product-passes-message');
  box.setAttribute('role', 'status');
  if (text) box.append(el('p', '', text));
  if (isPreview()) notes.forEach((note) => box.append(el('p', 'product-passes-hint', note)));
  if (retry) {
    const again = el('button', 'button secondary', translate('propertyRetry'));
    again.type = 'button';
    again.addEventListener('click', retry);
    box.append(again);
  }
  at.replaceChildren(box);
}

/**
 * Decorates the Product Passes block from its table (see readSettings). The passes load in the
 * background: the page doesn't wait for them. The request is the Products row's codes (left out
 * when the row is empty) and the currency. Only the pass page's block (Property Detail sets
 * `data-property-code` and `data-iata-code` on it, in code: nothing authored) asks for its
 * property's passes instead; codes there that aren't valid hide the block (on preview pages it
 * says why).
 * @param {HTMLElement} block
 */
export default function decorate(block) {
  const settings = readSettings(block);
  const { propertyCode, iataCode } = block.dataset;
  const property = propertyCode ? getApiContext({ propertyCode, iataCode }) : null;
  const context = property
    // Global pass (PRPRTY1234)
    ? { propertyCode: property.propertyCode, iataCode: property.iataCode, isGlobal: true }
    : { productCodes: settings.productCodes };
  const problems = property?.problems || [];
  const notes = [...settings.notes, ...problems];
  block.replaceChildren();
  if (isPreview()) {
    // eslint-disable-next-line no-console
    notes.forEach((note) => console.warn(`product-passes: ${note}`));
  }
  if (problems.length) {
    if (isPreview()) showMessage(block, '', null, notes);
    else block.hidden = true;
    return;
  }

  const grid = el('ul', 'product-passes-grid');
  let shown = '';
  let count = 0;
  // the Kwanko listing tag went out (once a page, the first time passes are shown)
  let tagged = false;
  /**
   * Shows the passes from a list (the same list again leaves the cards as they are).
   * @param {Map<string, Object>} list By product code
   */
  const show = (list) => {
    const passes = [...list.values()].map(readPass).filter(Boolean);
    const data = JSON.stringify(passes);
    if (data === shown) return;
    shown = data;
    count = passes.length;
    block.removeAttribute('aria-busy');
    if (!count) {
      if (settings.texts.empty) showMessage(block, settings.texts.empty);
      else block.replaceChildren();
      return;
    }
    grid.replaceChildren(...passes.map(buildCard));
    block.replaceChildren(grid);
    // the Kwanko listing tag: the passes' catalogue codes, in the order shown (it waits for Kwanko
    // UniJS, which loads with the other tags)
    if (!tagged) {
      tagged = true;
      const codes = passes.map((pass) => pass.catalogueCode);
      import('../../scripts/kwanko.js').then(({ listingTag }) => listingTag(codes));
    }
  };
  const load = () => {
    const currency = readCurrency();
    const kept = readPassList(context, currency);
    if (kept) show(kept);
    else {
      block.setAttribute('aria-busy', 'true');
      grid.replaceChildren(...Array.from({ length: PLACEHOLDERS }, buildPlaceholder));
      block.replaceChildren(grid);
    }
    fetchPassList(context, currency, PASSES_TIMEOUT_MS)
      .then((list) => {
        show(list);
        // the promotional address's pass (?selectedPassID=) into the cart
        takeSelectedPass(list, block, ADD_TO_CART);
      })
      .catch((error) => {
        // eslint-disable-next-line no-console
        console.error('product-passes: could not load the passes', error);
        block.removeAttribute('aria-busy');
        // the session's passes stay; without them, Try again
        if (!count) showMessage(block, translate('quickBuyError'), load);
      });
  };
  load();
}

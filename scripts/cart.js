/*
 * The cart, without UI (see mini-cart.js): products go in through their type's adapter (lounges
 * and lounge passes; others get their own adapter), after the cart's rules, as the source's cart:
 * a lounge only into an empty cart, passes together (the same pass again is one more of it). The
 * booking system's cart API makes a cart with the products (POST), reads it back (GET), replaces
 * its products (PUT: how a pass joins a cart, one more of it is counted, or a line goes) and
 * deletes it (DELETE: taking out its last line). The cart's id and a summary are kept by
 * cart-state.js.
 */
import { getMetadata } from './aem.js';
import apiUrl from './endpoints.js';
import {
  DAY_MINUTES, chooseSlot, nextDay, nowAt, readTimeZone, toStartDateTime, toTime,
} from './booking.js';
import { DEFAULT_SITE, getSiteFolder } from './i18n.js';
import {
  forgetCart, getCart, getCartId, saveCart,
} from './cart-state.js';
import { getToken } from './utility.js';

// the service answers in about 1-3s
const CART_TIMEOUT_MS = 20000;
// what the source's site sends with every cart (and an adapter's `order`, e.g. a lounge's)
const ORDER = { pointOfPurchase: 'Online', channel: 'B2C' };
// passes are sold from Hong Kong: their start is in its time (the service refuses a start that's
// past there; the passes service gives no time zone), an hour ahead, as the source's
const PASS_TIME_ZONE = 'Asia/Hong_Kong';
const PASS_LEAD_MINUTES = 60;

/**
 * The text a field holds, trimmed (without the service's zero-width spaces).
 * @param {*} value
 * @returns {string}
 */
function text(value) {
  return String(value ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * The page's language as the booking system takes it (as properties.js `getApiLanguage`): page
 * metadata `language-code`, else the site folder (en-uk is "en").
 * @returns {string}
 */
function apiLanguage() {
  const authored = getMetadata('language-code').trim();
  if (authored) return authored;
  const folder = getSiteFolder() || DEFAULT_SITE;
  return folder === 'en-uk' ? 'en' : folder;
}

/**
 * Fetches the cart service's JSON (a POST with `body`, or `method` with it: PUT; or `method`
 * alone, e.g. DELETE), giving up after the timeout. Every call carries the login token (see
 * getToken), when there's one, as `Authorization: Bearer <jwt>` (a guest's goes without it). A
 * failure (HTTP, network, not JSON, or the service's error object: `{ errorCode, message }`, or
 * nested as `{ error: { … } }`) rejects with an Error carrying `status` and the service's error as
 * `service`.
 * @param {URL} url
 * @param {Object} [body]
 * @param {string} [method]
 * @returns {Promise<Object>}
 */
async function fetchJson(url, body, method) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CART_TIMEOUT_MS);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      ...(method && { method }),
      headers: {
        Accept: 'application/json',
        ...(body && { 'Content-Type': 'application/json' }),
        ...(getToken() && { Authorization: `Bearer ${getToken()}` }),
      },
      ...(body && {
        method: method || 'POST',
        body: JSON.stringify(body),
      }),
    });
    if (!resp.ok) throw Object.assign(new Error(`HTTP ${resp.status}`), { status: resp.status });
    const json = await resp.json();
    const failure = json?.errorCode ? json : json?.error && typeof json.error === 'object' && json.error;
    if (failure) {
      throw Object.assign(new Error(`${failure.errorCode || failure.code || 'error'}: ${failure.message || ''}`), { status: resp.status, service: failure });
    }
    return json;
  } catch (error) {
    if (error.status === undefined) error.status = 0;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A pass's start as the cart takes it: an hour from now, in Hong Kong ("2026-11-04 19:49:00").
 * @returns {string}
 */
export function passStart() {
  const { date, minutes } = nowAt(PASS_TIME_ZONE);
  const later = minutes + PASS_LEAD_MINUTES;
  return toStartDateTime(later >= DAY_MINUTES ? nextDay(date) : date, toTime(later % DAY_MINUTES));
}

/**
 * A pass as the cart API takes it.
 * @param {string} catalogueCode
 * @param {number} quantity
 * @returns {{catalogueCode: string, quantity: string, startDate: string}}
 */
function passProduct(catalogueCode, quantity) {
  return { catalogueCode, quantity: String(quantity), startDate: passStart() };
}

/**
 * How each type of product goes into the cart. An adapter checks what it was given (`check`
 * answers why it can't be added, or ''), makes the cart API's product from it (`toProduct`) in
 * its currency (`currency`), with what its cart takes besides (`order`), and a cart line from it
 * (`toLine`), shown when the cart was made but couldn't be read back.
 */
const ADAPTERS = {
  // a lounge booking from the homepage's lounge card (`booking-widget:book`) or the lounge page's
  // Reserve Now (`property-detail:reserve`): the product's catalogue code, the visit's date and
  // time at the lounge, and the guests
  lounge: {
    check(item) {
      const adults = Number.parseInt(item.adult, 10);
      const children = Number.parseInt(item.children, 10) || 0;
      const when = /^\d{4}-\d{2}-\d{2}$/.test(item.date || '') && /^\d{4}$/.test(item.time || '');
      if (!item.catalogueCode || !when) return 'invalid';
      // (the cart API itself takes 0 adults)
      if (!(adults >= 1) || children < 0) return 'invalid';
      // still bookable at the lounge: not before its first bookable slot (lead time included)
      const { timeZone, lead = 0 } = item.location || {};
      const slot = chooseSlot({ date: item.date, time: item.time }, timeZone, lead);
      if (slot.date !== item.date || slot.time !== item.time) return 'slot';
      return '';
    },
    toProduct(item) {
      return {
        catalogueCode: item.catalogueCode,
        startDate: toStartDateTime(item.date, item.time),
        // (one, or a room service's rooms: Private Resting Area)
        quantity: Math.max(1, Number.parseInt(item.quantity, 10) || 1),
        guestsCount: {
          adult: String(Number.parseInt(item.adult, 10)),
          child: String(Number.parseInt(item.children, 10) || 0),
        },
      };
    },
    currency: (item) => text(item.currency).toUpperCase(),
    order: { isThirdPartyFulfilment: false },
    toLine(item) {
      return {
        id: '',
        catalogueCode: item.catalogueCode,
        productCode: '',
        propertyCode: text(item.propertyCode),
        type: 'lounge',
        kind: 'lounge',
        name: text(item.propertyName),
        product: text(item.productName),
        place: text(item.place),
        start: toStartDateTime(item.date, item.time),
        adults: Number.parseInt(item.adult, 10) || 1,
        children: Number.parseInt(item.children, 10) || 0,
        quantity: Math.max(1, Number.parseInt(item.quantity, 10) || 1),
        total: Number(item.price),
      };
    },
  },
  // a lounge pass (the quick buy and pass finder's Add to Cart, and their Learn more): its
  // catalogue code (the regular rate's), one of it, from an hour from now (as the source's pass
  // cart; the user's sample: no isThirdPartyFulfilment, the quantity as text)
  pass: {
    check: (item) => (text(item.catalogueCode) ? '' : 'invalid'),
    toProduct: (item) => passProduct(item.catalogueCode, 1),
    currency: (item) => text(item.currency).toUpperCase(),
    order: {},
    toLine(item) {
      const name = text(item.name);
      return {
        id: '',
        catalogueCode: item.catalogueCode,
        productCode: text(item.productCode),
        type: 'gftcrd',
        kind: 'pass',
        name,
        product: name,
        place: '',
        start: passStart(),
        adults: 0,
        children: 0,
        quantity: 1,
        total: Number(item.price),
      };
    },
  },
};

/**
 * The cart's rules, in turn: each answers why a product can't go in, or '' ("checkout-first":
 * the source's "Please proceed to checkout before adding new item into cart.").
 */
const RULES = [
  // a lounge only goes into an empty cart (so a cart holds one lounge, and no passes with it)
  ({ cart, item }) => (item.type !== 'pass' && cart?.lines.length ? 'checkout-first' : ''),
  // a pass joins passes only, never a lounge
  ({ cart, item }) => (item.type === 'pass' && cart?.lines.some((line) => line.kind !== 'pass') ? 'checkout-first' : ''),
];

/**
 * Adds a type of product to the cart (see ADAPTERS).
 * @param {string} type
 * @param {{check: Function, toProduct: Function, currency: Function, order?: Object,
 *   toLine: Function}} adapter
 */
export function registerAdapter(type, adapter) {
  ADAPTERS[type] = adapter;
}

/**
 * A line's promo code from the service's product (`itemPriceDetails.promocode[]`), or null.
 * @param {Object} p
 * @returns {{code: string, name: string, value: number}|null}
 */
function readLinePromo(p) {
  const promo = (Array.isArray(p?.itemPriceDetails?.promocode) ? p.itemPriceDetails.promocode : [])
    .find((x) => text(x?.code));
  if (!promo) return null;
  return {
    code: text(promo.code),
    name: text(promo.promocodeDisplayName) || text(promo.name),
    value: Number(promo.value) || 0,
  };
}

/**
 * A cart line from the service's product: what the mini cart shows.
 * @param {Object} p
 * @returns {Object}
 */
function readLine(p) {
  const price = p?.itemPriceDetails?.productTotalPrice || {};
  const type = text(p?.propertyTypeCode).toLowerCase();
  return {
    id: text(p?.cartItemId),
    catalogueCode: text(p?.catalogueCode),
    productCode: text(p?.productCode),
    // LOUNGE, GFTCRD (passes), …
    type,
    kind: type === 'gftcrd' || text(p?.serviceType).toUpperCase() === 'PASS' ? 'pass' : 'lounge',
    name: text(p?.propertyDisplayName) || text(p?.propertyName),
    product: text(p?.productDisplayName) || text(p?.productName),
    place: [p?.shortLocation, p?.locationName].map(text).filter(Boolean).join(', '),
    start: text(p?.startDate),
    adults: Number.parseInt(p?.guestsCount?.adult, 10) || 0,
    children: Number.parseInt(p?.guestsCount?.child, 10) || 0,
    quantity: Number.parseInt(p?.quantity, 10) || 1,
    total: Number(price.totalPrice),
    // what the checkout asks for (the flight number; a Smart Traveller login)
    flightRequired: p?.isFlightNumberMandatory === true,
    loginRequired: p?.isStLoginMandatory === true,
    // the promo code on this line, if any: its code, the service's name for it ("Pass 15% off")
    // and its amount (each line the code applies to carries its own)
    promo: readLinePromo(p),
    // the data layer's Check Out's discount (scripts/mini-cart.js): the line's discounts
    // (productTotalPrice.totalDiscounts), else its promo code's amount (totalPromocodeAmount),
    // else 0
    checkoutDiscount: Number(price?.totalDiscounts) || Number(price?.totalPromocodeAmount) || 0,
    // for analytics (scripts/mini-cart.js trackCartView): the LMS outlet code, the location's name,
    // IATA code and time zone ('' while the service doesn't give them; the time zone as its IANA
    // name, from e.g. "(GMT+8:00) Asia/Hong_Kong, …"), the service's name as the product's
    // category, and the line's price before discounts and its discounts, the rate plan's and an
    // applied promo code's (as `total`, the line's: its quantity included)
    outletId: text(p?.lmsOutletCode),
    // the lounge's codes (Book Your Visit's add-ons request; the property also for the listings'
    // lounges in the cart): its property and service
    propertyCode: text(p?.propertyCode),
    serviceCode: text(p?.serviceCode),
    locationName: text(p?.locationName),
    iataCode: text(p?.iataCode),
    timeZone: readTimeZone(text(p?.timeZone)) || '',
    category: text(p?.serviceDisplayName),
    basePrice: Number(price.totalBasePrice),
    discount: (Number(price.totalDiscounts) || 0) + (Number(price.totalPromocodeAmount) || 0),
    // for the GA4 view_cart (scripts/mini-cart.js trackViewCart): the property's code and its
    // short location ("International Departures, Terminal 1")
    shortLocation: text(p?.shortLocation),
    // for the GA4 begin_checkout (scripts/mini-cart.js trackBeginCheckout): the property's full
    // name ("Plaza Premium Lounge (Near Gate 1, Departures)"), the first discount's code and a
    // pass's number of visits (numberOfVisits; 0 while the cart API doesn't give it)
    propertyName: text(p?.propertyName),
    discountCode: text(p?.itemPriceDetails?.discounts?.[0]?.code),
    visits: Number.parseInt(p?.numberOfVisits, 10) || 0,
  };
}

// an add-on's product in the booking system's cart (Book Your Visit's Additional Services)
const ADDON = /-Add-On-/i;

/**
 * Whether a product of the service's cart is an add-on (its type, or its catalogue code's).
 * @param {Object} p
 * @returns {boolean}
 */
function isAddon(p) {
  return text(p?.productType).toLowerCase() === 'add-on' || ADDON.test(text(p?.catalogueCode));
}

/**
 * An add-on of the lounge, from the service's product: its code, name, quantity and total (what
 * the mini cart's "Additional Services: 2x …" and the summary show).
 * @param {Object} p
 * @returns {{id: string, catalogueCode: string, productCode: string, name: string,
 *   quantity: number, total: number, start: string}}
 */
function readAddon(p) {
  return {
    id: text(p?.cartItemId),
    catalogueCode: text(p?.catalogueCode),
    productCode: text(p?.productCode),
    name: text(p?.productDisplayName) || text(p?.productName),
    quantity: Number.parseInt(p?.quantity, 10) || 1,
    total: Number(p?.itemPriceDetails?.productTotalPrice?.totalPrice),
    start: text(p?.startDate),
  };
}

/**
 * The cart's terms and conditions, as the checkout shows them: each policy's name and its text
 * (the service's HTML, made safe where it's shown).
 * @param {Object} json
 * @returns {{name: string, html: string}[]}
 */
function readTerms(json) {
  const policies = Array.isArray(json?.sortedTermsPolicies) ? json.sortedTermsPolicies : [];
  return policies
    .map((t) => ({ name: text(t?.termsName), html: String(t?.description ?? '').trim() }))
    .filter((t) => t.name || t.html);
}

/**
 * The cart's lines from the service's products: its lounge (with its add-ons, as `addons`) or
 * passes. Add-ons without a lounge (not expected) are left out.
 * @param {Object[]} products
 * @returns {Object[]}
 */
function attachAddons(products) {
  const lines = products.filter((p) => !isAddon(p)).map(readLine)
    .filter((line) => line.catalogueCode);
  const addons = products.filter(isAddon).map(readAddon).filter((a) => a.catalogueCode);
  const lounge = lines.find((line) => line.kind !== 'pass');
  if (lounge && addons.length) lounge.addons = addons;
  return lines;
}

/**
 * The cart's summary from the service's cart: its lines, its currency and totals (the base,
 * each discount, the total), and its terms.
 * @param {Object} json
 * @returns {Object}
 */
export function readCart(json) {
  const totals = json?.cartTotalPrice || {};
  const products = Array.isArray(json?.products) ? json.products : [];
  const discounts = products
    .flatMap((p) => p?.itemPriceDetails?.discounts)
    .filter(Boolean)
    .map((d) => ({ name: text(d?.name), value: Number(d?.value) }))
    .filter((d) => d.name && Number.isFinite(d.value) && d.value > 0);
  return {
    cartId: text(json?.cartId),
    currency: text(json?.currency),
    // (a lounge's add-ons go with it, as line.addons: a cart has one lounge)
    lines: attachAddons(products),
    totals: {
      base: Number(totals.totalBasePrice),
      discounts,
      // the promo code's discount, all its lines together
      promo: Number(totals.totalPromocodeAmount) || 0,
      total: Number(totals.totalPrice),
    },
    terms: readTerms(json),
    // the cart's promo code: the one on its lines (one code per cart)
    promoCode: products.map(readLinePromo).find(Boolean)?.code || '',
    // for the GA4 view_cart (scripts/mini-cart.js trackViewCart): its airport's city and country
    // code ("Hong Kong SAR", "HK")
    cityName: text(json?.cityName),
    countryCode: text(json?.countryCode).toUpperCase(),
  };
}

/**
 * Reads the cart from the booking system (in the page's language) and keeps its summary. A cart
 * the service no longer knows (BKNG001) is forgotten. Reading the cart this site has (no `cartId`
 * given) keeps the answer only if it is still that cart (not taken out meanwhile).
 * @param {string} [cartId] A cart just made, to keep
 * @returns {Promise<Object|null>}
 */
export async function refreshCart(cartId) {
  const id = cartId || getCartId();
  if (!id) return null;
  const url = apiUrl('cart');
  url.searchParams.set('cartId', id);
  url.searchParams.set('locale', apiLanguage());
  // (a background read: the cart may be taken out before it answers)
  const current = () => cartId || getCartId() === id;
  try {
    const cart = readCart(await fetchJson(url));
    if (!current()) return getCart();
    if (!cart.lines.length) {
      forgetCart();
      return null;
    }
    saveCart({ ...cart, cartId: id });
    return getCart();
  } catch (error) {
    if (error.service?.errorCode === 'BKNG001' && current()) {
      forgetCart();
      return null;
    }
    throw error;
  }
}

/**
 * Replaces the cart's products in the booking system (PUT ?cartId=: the products given are the
 * cart's from then on, in this currency).
 * @param {string} cartId
 * @param {string} currency
 * @param {Object[]} products
 * @param {Object} order
 * @returns {Promise<Object>}
 */
function putProducts(cartId, currency, products, order) {
  const url = apiUrl('cart');
  url.searchParams.set('cartId', cartId);
  return fetchJson(url, { currency, products, ...order }, 'PUT');
}

/**
 * The cart's passes again as the cart API takes them (only passes share a cart).
 * @param {Object[]} lines
 * @returns {Object[]}
 */
function passProducts(lines) {
  return lines.map((line) => passProduct(line.catalogueCode, line.quantity));
}

/**
 * A lounge's add-ons as the cart API takes them: each with the lounge's start and its quantity (as
 * the source's addrelatedservice: the visit's date and time).
 * @param {Object} line The lounge's line
 * @returns {Object[]}
 */
function addonProducts(line) {
  return (line.addons || []).filter((a) => a.quantity > 0).map((a) => ({
    catalogueCode: a.catalogueCode, startDate: line.start, quantity: String(a.quantity),
  }));
}

/**
 * The cart's products again as the cart API takes them, whatever they are (a lounge: its
 * product, start and guests; passes: as passProducts), with what its order takes besides.
 * @param {Object[]} lines
 * @returns {{products: Object[], order: Object}}
 */
function cartProducts(lines) {
  const lounge = lines.some((line) => line.kind !== 'pass');
  const products = lines.flatMap((line) => (line.kind === 'pass'
    ? [passProduct(line.catalogueCode, line.quantity)]
    : [{
      catalogueCode: line.catalogueCode,
      startDate: line.start,
      quantity: line.quantity || 1,
      guestsCount: { adult: String(line.adults || 1), child: String(line.children || 0) },
    }, ...addonProducts(line)]));
  return { products, order: { ...ORDER, ...(lounge ? ADAPTERS.lounge.order : {}) } };
}

// the service's promo code errors (a 200 with the error object)
const PROMO_REASONS = { BKNG048: 'invalid', BKNG043: 'not-eligible', BKNG001: 'gone' };

/**
 * Sends a promo code for the cart (PUT cart-validate-promocode `{ cartId, promocode }`; it
 * answers `{ code: "200", description: "Success" }`, or a 200 with `{ errorCode, message,
 * details }`).
 * @param {string} cartId
 * @param {string} promocode
 * @returns {Promise<{status: 'applied'|'invalid'|'failed', reason?: string, message?: string,
 *   error?: Error}>} reason: invalid (BKNG048), not-eligible (BKNG043), gone (BKNG001), else
 *   the service's error code
 */
async function sendPromo(cartId, promocode) {
  try {
    await fetchJson(apiUrl('cartPromo'), { cartId, promocode }, 'PUT');
    return { status: 'applied' };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn('cart: the promo code was not applied', error);
    const code = error.service?.errorCode;
    // (a refusal: the service's error, or a 4xx; else the service didn't answer)
    if (!code && !(error.status >= 400 && error.status < 500)) return { status: 'failed', error };
    return {
      status: 'invalid',
      reason: PROMO_REASONS[code] || code || 'invalid',
      message: text(error.service?.details || error.service?.message),
      error,
    };
  }
}

// the event when a cart's change takes its promo code off (the service refused it again)
export const PROMO_DROPPED_EVENT = 'cart:promo-dropped';

/**
 * Puts the cart's promo code back after a PUT (every PUT takes it off), or onto a new cart (the
 * code its product was priced with): the code again; a refusal (e.g. no line it applies to any
 * more) is announced as `cart:promo-dropped`.
 * @param {string} cartId
 * @param {string} code The code the cart had before the PUT, or the product's ('' for none)
 */
async function keepPromo(cartId, code) {
  if (!code) return;
  const result = await sendPromo(cartId, code);
  if (result.status === 'applied') return;
  const detail = { cartId, code, ...result };
  document.dispatchEvent(new CustomEvent(PROMO_DROPPED_EVENT, { detail }));
}

/**
 * The cart's totals from its lines, when the booking system couldn't be read (no discounts).
 * @param {Object[]} lines
 * @returns {{base: number, discounts: Object[], total: number}}
 */
function sumLines(lines) {
  const total = lines.reduce((sum, line) => sum + (Number(line.total) || 0), 0);
  return { base: total, discounts: [], total };
}

let pending = null;
// a cart being priced in another currency (see convertCart)
let converting = null;

/**
 * The cart as an add finds it, and the rule that keeps a product out ('' when it may go in). The
 * booking system has the last word on what the cart holds (as the source's, where it answers
 * 409, or `validtoaddcart` isValid false): a cart it no longer has doesn't hold the product back.
 * @param {{type: string}} item
 * @returns {Promise<{cart: Object|null, rule: string, error?: Error}>} error: a cart this tab
 *   hasn't read couldn't be read (nothing may be added then)
 */
async function readForAdd(item) {
  let cart = getCart();
  if (cart?.lines.length) {
    try {
      cart = await refreshCart();
    } catch { /* (unreachable: what this site knows stands) */ }
  } else if (getCartId()) {
    // a cart this tab hasn't read yet (a new tab, its data past its 2 hours, another tab's
    // change): read it first, or the add would make a second cart; unreachable, no add
    try {
      cart = await refreshCart();
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('cart: the cart could not be read before the add', error);
      return { cart: null, rule: '', error };
    }
  }
  return { cart, rule: RULES.map((r) => r({ cart, item })).find(Boolean) || '' };
}

/**
 * Whether a product may go into the cart as it is, without adding it (the source's lounge page
 * Reserve Now asks `validtoaddcart` first): the cart's rules, the cart read from the booking
 * system as an add reads it. Nothing in the cart changes.
 * @param {{type: string}} item The product's type (e.g. `{ type: 'lounge' }`)
 * @returns {Promise<{status: 'allowed'|'refused'|'failed', reason?: string, error?: Error}>}
 *   refused: a rule said no (`reason`, e.g. 'checkout-first'); failed: the cart couldn't be read
 */
export async function checkAdd(item) {
  // (after an add or a conversion under way: they change the cart)
  await Promise.allSettled([pending, converting].filter(Boolean));
  const { rule, error } = await readForAdd(item);
  if (error) return { status: 'failed', error };
  return rule ? { status: 'refused', reason: rule } : { status: 'allowed' };
}

/**
 * Adds a product to the cart. An empty cart is made with it (POST), with the promo code it was
 * priced with (`item.promoCode`, the lounge page's); a pass joins the cart's passes (PUT with them
 * all), and the same pass again is one more of it. One at a time: while an add is under way,
 * another click gets the same answer.
 * @param {{type: string, promoCode?: string}} item The product, as its type's adapter takes it
 * @returns {Promise<{status: 'added'|'refused'|'failed', reason?: string, cart?: Object,
 *   error?: Error}>} refused: a rule or the adapter's check said no (`reason`); failed: the
 *   booking system didn't take it
 */
export function addToCart(item) {
  if (pending) return pending;
  pending = (async () => {
    // (after a conversion under way: it rewrites the cart's products)
    if (converting) await converting;
    const adapter = ADAPTERS[item?.type];
    if (!adapter) return { status: 'refused', reason: 'invalid' };
    const { cart, rule, error: unread } = await readForAdd(item);
    if (unread) return { status: 'failed', error: unread };
    if (rule) return { status: 'refused', reason: rule };
    const check = adapter.check(item);
    if (check) return { status: 'refused', reason: check };
    const currency = adapter.currency(item);
    const order = { ...ORDER, ...adapter.order };
    const known = cart?.lines.length ? cart.lines : [];
    // what the cart holds after it, should the booking system not be read back
    const unit = Number(item.price);
    const lines = known.some((line) => line.catalogueCode === item.catalogueCode)
      ? known.map((line) => (line.catalogueCode === item.catalogueCode
        ? { ...line, quantity: line.quantity + 1, total: line.total + unit } : line))
      : [...known, adapter.toLine(item)];
    try {
      let cartId = cart?.cartId;
      if (known.length) {
        // (the rules let only a pass join a cart: its passes, with this one or one more of it)
        await putProducts(cartId, currency, passProducts(lines), order);
        await keepPromo(cartId, cart.promoCode);
      } else {
        const answer = await fetchJson(apiUrl('cart'), {
          currency, products: [adapter.toProduct(item)], ...order,
        });
        cartId = text(answer?.cartId);
        if (!cartId) throw new Error('no cartId');
        // a promo code the product was priced with (the lounge page's): on the new cart too; a
        // refusal keeps the product, without it (`cart:promo-dropped`)
        await keepPromo(cartId, text(item.promoCode));
      }
      try {
        return { status: 'added', cart: await refreshCart(cartId) };
      } catch (error) {
        // the product is in: keep the cart, with what the page knows of it
        // eslint-disable-next-line no-console
        console.warn('cart: the cart could not be read back', error);
        saveCart({
          cartId, currency, lines, totals: sumLines(lines),
        });
        return { status: 'added', cart: getCart() };
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('cart: the product was not added', error);
      return { status: 'failed', error };
    }
  })().finally(() => { pending = null; });
  return pending;
}

/**
 * Deletes the cart in the booking system (DELETE ?cartId=; it empties the cart), then forgets it
 * here. A cart the system doesn't know (CRT_ERR_004, or BKNG001) is gone already: forgotten too.
 * Any other failure keeps it.
 * @param {string} [cartId]
 * @returns {Promise<{status: 'removed'|'failed', error?: Error}>}
 */
export async function deleteCart(cartId = getCartId()) {
  if (!cartId) return { status: 'removed' };
  const url = apiUrl('cart');
  url.searchParams.set('cartId', cartId);
  try {
    await fetchJson(url, undefined, 'DELETE');
  } catch (error) {
    if (!['CRT_ERR_004', 'BKNG001'].includes(error.service?.errorCode)) {
      // eslint-disable-next-line no-console
      console.error('cart: the cart was not deleted', error);
      return { status: 'failed', error };
    }
  }
  // (unless it's another cart by now)
  if (getCartId() === cartId) forgetCart();
  return { status: 'removed' };
}

/**
 * Takes a line out of a cart that keeps others (passes): the booking system gets the cart's
 * other products (PUT), then the cart is read again.
 * @param {Object} cart
 * @param {Object[]} rest The lines that stay
 * @returns {Promise<{status: 'removed'|'failed', error?: Error}>}
 */
async function keepLines(cart, rest) {
  try {
    await putProducts(cart.cartId, cart.currency, passProducts(rest), ORDER);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('cart: the line was not taken out', error);
    return { status: 'failed', error };
  }
  await keepPromo(cart.cartId, cart.promoCode);
  try {
    await refreshCart(cart.cartId);
  } catch {
    // (taken out: what the page knows of the rest stands)
    if (getCartId() === cart.cartId) saveCart({ ...cart, lines: rest, totals: sumLines(rest) });
  }
  return { status: 'removed' };
}

let removing = null;

/**
 * Takes a product (its whole line, as the source's ⊗) out of the cart: the cart's last line
 * deletes the cart; otherwise the cart keeps its other lines. One at a time: a second click while
 * it's under way gets the same answer.
 * @param {string} catalogueCode
 * @returns {Promise<{status: 'removed'|'failed'|'absent', error?: Error}>} absent: it wasn't in
 *   the cart
 */
export function removeFromCart(catalogueCode) {
  if (removing) return removing;
  removing = (async () => {
    let cart = getCart();
    // a cart this tab hasn't read yet (e.g. a new tab, from the id's codes): read it first
    if (!cart && getCartId()) {
      try {
        cart = await refreshCart();
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('cart: the cart could not be read before the removal', error);
        return { status: 'failed', error };
      }
    }
    if (!cart?.lines.some((line) => line.catalogueCode === catalogueCode)) return { status: 'absent' };
    const rest = cart.lines.filter((line) => line.catalogueCode !== catalogueCode);
    return rest.length ? keepLines(cart, rest) : deleteCart(cart.cartId);
  })().finally(() => { removing = null; });
  return removing;
}

/**
 * Prices a cart of passes in another currency, as the source shows its cart in the page's
 * currency: the same passes again (PUT, which converts the cart), then the cart is read again. A
 * cart with a lounge stays in the lounge's currency (converting one isn't known to work). Not while
 * an add or a removal is under way.
 * @param {string} currency
 * @returns {Promise<{status: 'converted'|'unchanged'|'failed', error?: Error}>}
 */
export function convertCart(currency) {
  if (converting) return converting;
  const cart = getCart();
  const code = text(currency).toUpperCase();
  const passesOnly = !!cart?.lines.length && cart.lines.every((line) => line.kind === 'pass');
  if (pending || removing || !passesOnly || !/^[A-Z]{3}$/.test(code) || cart.currency === code) {
    return Promise.resolve({ status: 'unchanged' });
  }
  converting = (async () => {
    try {
      await putProducts(cart.cartId, code, passProducts(cart.lines), ORDER);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('cart: the cart was not priced in', code, error);
      return { status: 'failed', error };
    }
    await keepPromo(cart.cartId, cart.promoCode);
    try {
      // (only while it's still this site's cart: not one taken out meanwhile)
      if (getCartId() === cart.cartId) await refreshCart();
    } catch { /* (converted: read again next time) */ }
    return { status: 'converted' };
  })().finally(() => { converting = null; });
  return converting;
}

let promoting = null;

/**
 * Applies a promo code to the cart (see sendPromo), then reads the cart again: the booking system
 * prices it, and its lines name the code. One at a time, after an add, a removal or a conversion
 * under way.
 * @param {string} code As typed (the service's codes are case sensitive)
 * @returns {Promise<{status: 'applied'|'invalid'|'failed'|'stale', reason?: string,
 *   message?: string, error?: Error}>} invalid: the booking system refused the code (`reason`:
 *   invalid, not-eligible, gone, …); failed: it didn't answer; stale: the cart was taken out or
 *   replaced while it answered (nothing kept)
 */
export function applyPromo(code) {
  if (promoting) return promoting;
  promoting = (async () => {
    await Promise.allSettled([pending, removing, converting].filter(Boolean));
    const cart = getCart();
    const promocode = text(code);
    if (!cart || !promocode) return { status: 'invalid', reason: 'empty' };
    const result = await sendPromo(cart.cartId, promocode);
    // a cart taken out (or replaced) meanwhile keeps nothing of this code
    if (getCartId() !== cart.cartId) return { status: 'stale' };
    if (result.status === 'failed') return result;
    // (read again either way: a refusal leaves the cart as it was, a cart the service doesn't
    // know any more is forgotten)
    let now = null;
    try {
      now = await refreshCart();
    } catch { /* (read again next time) */ }
    if (getCartId() !== cart.cartId) return result.reason === 'gone' ? result : { status: 'stale' };
    if (result.status !== 'applied') return result;
    return now?.promoCode ? { status: 'applied' } : { status: 'invalid', reason: 'invalid' };
  })().finally(() => { promoting = null; });
  return promoting;
}

/**
 * Takes the cart's promo code off: the service has no call for it, but a cart PUT takes the code
 * off, so the cart's own products are sent again (PUT, the same products, currency and guests);
 * then the cart is read again. One at a time, as applyPromo.
 * @returns {Promise<{status: 'removed'|'failed', error?: Error}>}
 */
export function removePromo() {
  if (promoting) return promoting;
  promoting = (async () => {
    await Promise.allSettled([pending, removing, converting].filter(Boolean));
    const cart = getCart();
    if (!cart?.lines.length || !cart.promoCode) return { status: 'removed' };
    const { products, order } = cartProducts(cart.lines);
    try {
      await putProducts(cart.cartId, cart.currency, products, order);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('cart: the promo code was not taken off', error);
      return { status: 'failed', error };
    }
    // (only while it's still this site's cart: not one taken out meanwhile)
    if (getCartId() !== cart.cartId) return { status: 'removed' };
    try {
      await refreshCart();
    } catch {
      // (taken off: what the page knows, without the code)
      const known = getCart();
      if (known?.cartId === cart.cartId) {
        const total = (known.totals.total || 0) + (known.totals.promo || 0);
        saveCart({
          ...known,
          promoCode: '',
          lines: known.lines.map((line) => ({ ...line, promo: null })),
          totals: { ...known.totals, promo: 0, total },
        });
      }
    }
    return { status: 'removed' };
  })().finally(() => { promoting = null; });
  return promoting;
}

let updating = null;

/**
 * Sends the cart's lounge again with a change (PUT: the lounge and its add-ons, in the cart's
 * currency), puts the promo code back, then reads the cart again. One at a time, after an add, a
 * removal, a conversion or a promo code under way.
 * @param {function(Object): Object} change The lounge's line → the line to send
 * @param {string} what For the console when it fails
 * @returns {Promise<{status: 'updated'|'failed'|'absent', cart?: Object, error?: Error}>} absent:
 *   no lounge in the cart
 */
function updateLoungeLine(change, what) {
  if (updating) return updating.then(() => updateLoungeLine(change, what));
  updating = (async () => {
    await Promise.allSettled([pending, removing, converting, promoting].filter(Boolean));
    let cart = getCart();
    if (!cart && getCartId()) {
      try {
        cart = await refreshCart();
      } catch (error) {
        return { status: 'failed', error };
      }
    }
    const lounge = cart?.lines.find((line) => line.kind !== 'pass');
    if (!lounge) return { status: 'absent' };
    const lines = cart.lines.map((line) => (line === lounge ? change(line) : line));
    const { products, order } = cartProducts(lines);
    try {
      await putProducts(cart.cartId, cart.currency, products, order);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(`cart: ${what} not saved`, error);
      return { status: 'failed', error };
    }
    await keepPromo(cart.cartId, cart.promoCode);
    try {
      return { status: 'updated', cart: await refreshCart(cart.cartId) };
    } catch {
      // (saved: what the page knows, the totals read again next time)
      const known = { ...cart, lines };
      if (getCartId() === cart.cartId) saveCart(known);
      return { status: 'updated', cart: getCart() };
    }
  })().finally(() => { updating = null; });
  return updating;
}

/**
 * Changes the cart's lounge visit (Book Your Visit): its start (and with it its add-ons'), as the
 * booking system takes it ("YYYY-MM-DD HH:mm:ss").
 * @param {{start: string}} changes
 * @returns {Promise<{status: 'updated'|'failed'|'absent', cart?: Object, error?: Error}>}
 */
export function updateLounge({ start }) {
  return updateLoungeLine((line) => ({ ...line, start }), 'the visit');
}

/**
 * Sets one of the lounge's add-ons (Book Your Visit's Additional Services): added with this
 * quantity, or another quantity of it; 0 takes it out.
 * @param {{catalogueCode: string, name?: string, quantity: number}} addon
 * @returns {Promise<{status: 'updated'|'failed'|'absent', cart?: Object, error?: Error}>}
 */
export function setAddon({ catalogueCode, name = '', quantity }) {
  const qty = Math.max(0, Number.parseInt(quantity, 10) || 0);
  return updateLoungeLine((line) => {
    const others = (line.addons || []).filter((a) => a.catalogueCode !== catalogueCode);
    const addons = qty ? [...others, { catalogueCode, name, quantity: qty }] : others;
    return { ...line, addons };
  }, qty ? 'the add-on' : 'the add-on\'s removal');
}

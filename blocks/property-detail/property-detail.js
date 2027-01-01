import {
  buildBlock, decorateBlock, getMetadata, loadBlock,
} from '../../scripts/aem.js';
import { PAGE_VIEW, pushEvent, setPageDetails } from '../../scripts/adobe-datalayer.js';
import {
  BRAND, chosenVisit, listLabel, pushEcommerce, trackAllError, viewSource,
} from '../../scripts/gtag-datalayer.js';
import apiUrl from '../../scripts/endpoints.js';
import { translate } from '../../scripts/i18n.js';
import openGallery from '../../scripts/gallery.js';
import { openModal } from '../../scripts/modal-dialog.js';
import {
  DAY_MINUTES, MAX_GUESTS, SLOT_MINUTES, chooseSlot, fitGuests, formatDate,
  readLeadTime, readTimeZone, toStartDateTime, toTime,
} from '../../scripts/booking.js';
import buildDatePicker from '../../scripts/date-picker.js';
import {
  AIRPORT_DINING, EXTERNAL, LOUNGE, PASS, buildBadge, buildSlider, el, fetchJson, getApiLanguage,
  isPreview, propertyDetailPath, readProperty, safeHtml, setLoading, toKey, toUrl,
} from '../../scripts/properties.js';
import {
  clean, daysUntil, toCheckInDate, toUtcDateTime,
} from '../../scripts/utility.js';

// the detail service answers in about 0.2-2s; the services one in 3-7s (at times far longer)
const DETAIL_TIMEOUT_MS = 15000;
const SERVICES_TIMEOUT_MS = 30000;
// the price service answers in about 1-4s
const PRICE_TIMEOUT_MS = 30000;
// a pause after a date or time change before asking for that slot's services
const SERVICES_DELAY_MS = 400;
const MOBILE = '(width < 768px)';
// desktop shows the first four photos, as the source
const DESKTOP_PHOTOS = 4;
const DEFAULT_CURRENCY = 'USD';
// the property types the page shows: lounges, passes, external partners' services, airport dining
const DETAIL_TYPES = [LOUNGE, PASS, EXTERNAL, AIRPORT_DINING];
// the note (Note / Important Information panel) shows for these types, when it has text; its title
// is the site's text (scripts/i18n.js propertyPanelNote)
const NOTE_TYPES = [EXTERNAL, AIRPORT_DINING];
// a service booked by the room (Private Resting Area), as the services data types it: its form has
// a Rooms field, as PPL2 staging's
const ROOM_SERVICE = 'NAPROOM';
// the Rooms choices: 1 to 3, as PPL2 staging's page lists them (its markup, not the services data)
const ROOM_CHOICES = 3;
// the panels open on desktop, as the source (Available Services and Details closed, even when a
// lounge has no features)
const OPEN_PANELS = ['lounge', 'features', 'note'];

/**
 * The page address's lounge and booking choices, as the source detail pages use them
 * (`?propertycode=PRPRTY758&currency=MYR&adult=1&children=1&date=2026-12-17&time=1800`). The
 * currency is `currencyCode` when there's one (the language and currency modal's Apply writes it),
 * else `currency`. The guests are counts or null (the booking form holds them to its limits).
 * Unknown parameters are kept.
 * @returns {{code: string, currency: string, adults: number|null, children: number|null,
 *   date: string, time: string}}
 */
function readParams() {
  const params = new URLSearchParams(window.location.search);
  const get = (name) => (params.get(name) || '').trim();
  const guests = (name) => (/^\d{1,2}$/.test(get(name)) ? Number(get(name)) : null);
  return {
    code: get('propertycode').toUpperCase(),
    currency: (get('currencyCode') || get('currency')).toUpperCase(),
    adults: guests('adult'),
    children: guests('children'),
    date: get('date'),
    time: get('time'),
  };
}

/**
 * The block's authored `property-code` (e.g. PRPRTY816): a `property-code | PRPRTY816` row (the
 * name ignores capitals, spaces and dashes: `Property Code`, `propertycode`), else the Universal
 * Editor's one-cell row (the field's value) when it's one word. Rows left from before
 * (`Note title | …`, `signup-button | …`: two cells, other names) are ignored. Read before the
 * block is emptied; checked by the caller.
 * @param {HTMLElement} block
 * @returns {string} the value as authored, without its outer spaces ('' when none)
 */
function readCode(block) {
  const rows = [...block.children].map((row) => [...row.children]);
  const pair = rows.find((cells) => cells.length >= 2 && toKey(cells[0].textContent).replace(/-/g, '') === 'propertycode');
  if (pair) return pair[1].textContent.trim();
  const single = rows.find((cells) => cells.length === 1)?.[0].textContent.trim() || '';
  return /^\S+$/.test(single) ? single : '';
}

/**
 * Puts the lounge's code first in the page address (`?propertycode=…`), as the source's links
 * have it, when the page has its lounge from the block (its authored `property-code`); no reload.
 * @param {string} code
 */
function writeCode(code) {
  const url = new URL(window.location.href);
  const rest = [...url.searchParams].filter(([key]) => key !== 'propertycode');
  url.search = new URLSearchParams([['propertycode', code], ...rest]).toString();
  window.history.replaceState(window.history.state, '', url);
}

/**
 * Whether this is the lounge template page (e.g. /en-uk/find/lounge, which shows any lounge from
 * its address), not a lounge's own page.
 * @returns {boolean}
 */
function isTemplatePage() {
  return window.location.pathname.replace(/\/+$/, '').toLowerCase() === propertyDetailPath();
}

/**
 * Writes the booking choices back into the page address (no reload, no new history entry).
 * @param {Object<string, string>} values
 */
function writeParams(values) {
  const url = new URL(window.location.href);
  Object.entries(values).forEach(([key, value]) => {
    if (value) url.searchParams.set(key, value);
  });
  window.history.replaceState(window.history.state, '', url);
}

/**
 * A price as the source shows it, e.g. "HKD 650.00".
 * @param {{amount: number, currency: string}} price
 * @returns {string}
 */
function formatPrice(price) {
  return `${price.currency} ${price.amount.toFixed(2)}`;
}

/**
 * A product's room limits (a room service's: `additionalParams`, e.g. { maxAdults: 2,
 * maxChildrens: 1, maxOccupancy: 1, minOccupancy: 1 }): the guests a room takes, at most and at
 * least (0: no limit given). Null for a product that isn't booked by the room.
 * @param {Object} product The services data's product
 * @param {boolean} roomService Whether its service is booked by the room
 * @returns {{maxAdults: number, maxChildren: number, maxGuests: number, minGuests: number}|null}
 */
function readRoom(product, roomService) {
  const params = product?.additionalParams || {};
  const type = String(params.serviceType || '').trim().toUpperCase();
  if (!roomService && type !== ROOM_SERVICE) return null;
  const n = (value) => Math.max(0, Number.parseInt(value, 10) || 0);
  return {
    maxAdults: n(params.maxAdults),
    maxChildren: n(params.maxChildrens),
    maxGuests: n(params.maxOccupancy),
    minGuests: n(params.minOccupancy),
  };
}

/**
 * The bookable services in a services response, each with its products (durations); services
 * without products (e.g. the "Pass Service" every lounge lists) aren't bookable here. The service
 * answers in English only, so a service's name comes from the lounge's own (translated) list when
 * it has it (SRVC1619 there is serviceId 1619). A service booked by the room (`serviceType`
 * NAPROOM, e.g. Private Resting Area) has its products' room limits (`room`, see readRoom).
 * @param {Object} json
 * @param {Object<string, string>} [names] Translated service names by serviceId
 * @returns {{code: string, name: string, rooms: boolean,
 *   products: {code: string, name: string, minutes: number, room: Object|null}[]}[]}
 */
function readServices(json, names = {}) {
  const items = Array.isArray(json?.items) ? json.items : [];
  const order = (x) => Number(x.sequence) || 0;
  return [...items].sort((a, b) => order(a) - order(b)).map((s) => {
    const rooms = String(s.serviceType || '').trim().toUpperCase() === ROOM_SERVICE;
    return {
      code: s.serviceCode,
      name: (names[String(s.serviceCode || '').replace(/^SRVC/, '')] || s.serviceDisplayName || s.serviceName || '').trim(),
      // for GA4's property_price_search_click: the service's currency
      currency: String(s.currency || '').trim().toUpperCase(),
      rooms,
      // the service lists the products in no fixed order: shortest first, as the source
      products: (s.availableProducts || [])
        .map((p) => ({
          code: p.productCode,
          name: (p.displayName || '').trim(),
          minutes: Number(p.durationInMinutes) || 0,
          room: readRoom(p, rooms),
        }))
        .filter((p) => p.code && p.name)
        // (a product before its bundle of the same length: "5 Hours", then "5 Hours + Sakura…")
        .sort((a, b) => a.minutes - b.minutes || a.name.length - b.name.length),
    };
  }).filter((s) => s.code && s.name && s.products.length);
}

/**
 * The service's promo code rejection in a price response: the `isPromoRejected` of any item (its
 * message, e.g. "No campaign found with given promocode"; `true` gets the site's own wording).
 * @param {Object} json
 * @returns {string} '' when the promo code wasn't rejected
 */
function readPromoRejection(json) {
  const items = Array.isArray(json?.items) ? json.items : [];
  const rejected = items.find((i) => i?.isPromoRejected)?.isPromoRejected;
  if (!rejected) return '';
  return typeof rejected === 'string' && rejected.trim() ? rejected.trim() : translate('propertyPromoRejected');
}

/**
 * The price in a price response (the first product's first price): the total, the price before
 * discounts, the discount (the first discount's amount, else the promo code's, else 0), the
 * applied promo code and its amount ('' and 0 without one), the currency, and the product's and
 * service's names. Null when there's none (not available for that start or guests).
 * @param {Object} json
 * @param {string} currency The currency asked for
 * @returns {{total: number, base: number, discountValue: number, promoCode: string,
 *   promoValue: number, currency: string, catalogueCode: string, productName: string,
 *   serviceName: string}|null}
 */
function readPrice(json, currency) {
  const item = Array.isArray(json?.items) ? json.items[0] : null;
  const price = Array.isArray(item?.prices) ? item.prices[0] : null;
  const total = Number(price?.totalPrice);
  if (!price || item.availability === false || price.isInventoryAvailable === false
    || !Number.isFinite(total)) return null;
  const base = Number(price.basePrice);
  // only with an applied promo code, e.g. promocode: [{ "code": "ACG20", "discountValue": 217.6 }]
  const promoData = Array.isArray(price.promocode) ? price.promocode[0] : null;
  // e.g. discounts: [{ "name": "10% Online Discount [Lounge Booking]", "discountValue": 175.5 }]
  const discountData = Array.isArray(price.discounts) ? price.discounts[0] : null;
  return {
    total,
    base: Number.isFinite(base) ? base : total,
    // the first discount's amount (discounts[0].discountValue), else the promo code's
    // (promocode[0].discountValue), else 0
    discountValue: Number(discountData?.discountValue) || Number(promoData?.discountValue) || 0,
    // the applied promo code and its amount; '' and 0 without one
    promoCode: (promoData?.code || '').trim(),
    promoValue: Number(promoData?.discountValue) || 0,
    currency: price.baseRate?.[0]?.currency || currency,
    catalogueCode: price.catalogueCode || '',
    // e.g. "Lounge Use - 2 Hours" of the service "Lounge"
    productName: (item.productDisplayName || '').trim(),
    serviceName: (item.serviceDisplayName || '').trim(),
  };
}

/**
 * Reads the detail service's response into the page's model: the listing's fields (shared with
 * the property list) plus the detail-only ones. Null for a lounge that isn't shown.
 * @param {Object} json
 * @returns {Object|null}
 */
function readDetail(json) {
  const detail = json?.propertyDetail;
  if (!detail || typeof detail !== 'object') return null;
  const base = readProperty(detail, { types: DETAIL_TYPES });
  if (!base) return null;
  const iata = (detail.iataCode || '').trim();
  const locationName = (detail.locationName || '').trim();
  const shortLocation = (detail.shortLocation || '').trim();
  const place = /^[A-Z]{3}$/.test(iata) && locationName ? `${locationName} (${iata})` : locationName;
  return {
    ...base,
    // for analytics: the city and the airport or station with its code
    // ("Hong Kong International Airport (HKG)")
    city: (detail.cityName || '').trim(),
    airport: place,
    // the lounge's place in the airport ("Arrivals, Terminal 2"), for GA4's item names
    shortLocation,
    fullName: (detail.propertyName || base.name).trim(),
    place: [shortLocation, place].filter((part, i, all) => part && (i === 0 || !all[0].includes(part))).join(', '),
    crumb: [translate('propertyLoungeIn', { city: (detail.cityName || '').trim() }), place].filter(Boolean).join(' | '),
    address: (detail.address || '').trim(),
    // the phone only: the service's contact emails aren't for visitors
    phone: (detail.contactInfo?.primaryNumber || '').trim(),
    // the lounge's factsheet (a PDF): the first of the service's files
    factsheet: (Array.isArray(detail.factsheetLink) ? detail.factsheetLink : [])
      .map((file, i) => ({ href: toUrl(file?.path), order: Number(file?.sequence) || i + 1 }))
      .filter((file) => /^https?:/.test(file.href || ''))
      .sort((a, b) => a.order - b.order)[0]?.href || '',
    description: detail.description || '',
    // (readProperty keeps only active properties, so each of these is for an active one)
    // shown as its passes, without the booking form (see renderPasses)
    passProperty: detail.propertyTypeCode === PASS,
    // the booking form (and the phone's Book your visit bar): online booking
    bookable: detail.isTecoEnabled === true,
    // the Note / Important Information panel: an external partner's or airport dining's note,
    // when it has text (not only empty paragraphs or spaces)
    showNote: NOTE_TYPES.includes(detail.propertyTypeCode)
      && !!safeHtml(base.note).textContent.trim(),
    timeZone: readTimeZone(detail.timeZone),
    iata,
    leadMinutes: readLeadTime(detail.leadTime),
    defaultCurrency: (detail.defaultCurrency || '').trim().toUpperCase(),
    // the translated service names, for the services call's English ones
    serviceNames: Object.fromEntries((detail.availableServices || [])
      .filter((s) => s.serviceId && s.serviceDisplayName)
      .map((s) => [String(s.serviceId), s.serviceDisplayName.trim()])),
  };
}

/**
 * The Smart Traveller line: the service's text with percentages in bold.
 * @param {string} text
 * @returns {HTMLElement|null}
 */
function buildLoyalty(text) {
  if (!text) return null;
  // (not shown for now)
  const line = el('p', 'property-detail-loyalty hidden');
  text.split(/(\d+(?:\.\d+)?\s?%)/).forEach((part, i) => {
    if (!part) return;
    line.append(i % 2 ? el('b', '', part) : part);
  });
  return line;
}

/**
 * The title band: the lounge's name (the page's h1) with its location, and the opening hours.
 * On phones the journey badge sits above the name.
 * @param {Object} lounge
 * @returns {HTMLElement}
 */
function buildHero(lounge) {
  const hero = el('div', 'property-detail-hero');
  if (lounge.departure || lounge.arrival) {
    hero.append(buildBadge(lounge.departure ? 'departure' : 'arrival', 'property-detail-badge-tip', 'property-detail-badge'));
  }
  const title = el('h1', 'property-detail-title', lounge.name);
  if (lounge.place) title.append(el('small', 'property-detail-place', lounge.place));
  hero.append(title);
  if (lounge.hours) hero.append(el('p', 'property-detail-hours', lounge.hours));
  return hero;
}

/**
 * The breadcrumb: Lounges (back to the listing the visitor came from) < this lounge.
 * @param {Object} lounge
 * @returns {HTMLElement}
 */
function buildCrumbs(lounge) {
  const nav = el('nav', 'property-detail-crumbs');
  nav.setAttribute('aria-label', 'Breadcrumb');
  const list = el('ol');
  const back = el('li');
  let from = '';
  try {
    const ref = new URL(document.referrer);
    const { origin, pathname } = window.location;
    if (ref.origin === origin && ref.pathname !== pathname) from = ref.href;
  } catch { /* no referrer */ }
  if (from) {
    const link = el('a', '', translate('propertyLounges'));
    link.href = from;
    back.append(link);
  } else back.append(translate('propertyLounges'));
  const current = el('li', '', lounge.crumb);
  current.setAttribute('aria-current', 'page');
  list.append(back, current);
  nav.append(list);
  return nav;
}

/**
 * The photos: the first four stacked on desktop, a slider on phones. A photo opens the gallery
 * of all the lounge's photos at that one, as the source (captioned with the photos' names).
 * @param {Object} lounge
 * @param {boolean} mobile Which one loads its first photo straight away
 * @returns {{photos: HTMLElement, slider: HTMLElement}}
 */
function buildGallery(lounge, mobile) {
  const altFor = (i) => (i === 0 ? [lounge.name, lounge.place].filter(Boolean).join(', ') : `${lounge.name}, ${translate('propertyPhoto', { n: i + 1, total: lounge.images.length })}`);
  const images = lounge.images.map((image, i) => ({ ...image, alt: altFor(i) }));
  const open = (i, link) => openGallery(images, i, { label: lounge.name, trigger: link });
  const photos = el('ul', 'property-detail-photos');
  lounge.images.slice(0, DESKTOP_PHOTOS).forEach((image, i) => {
    const item = el('li');
    const link = el('a');
    link.href = image.src;
    link.setAttribute('aria-haspopup', 'dialog');
    const img = el('img');
    img.src = image.src;
    img.alt = altFor(i);
    img.loading = !mobile && i === 0 ? 'eager' : 'lazy';
    img.decoding = 'async';
    link.append(img);
    link.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      open(i, link);
    });
    item.append(link);
    photos.append(item);
  });
  const slider = buildSlider({ ...lounge, line: lounge.place }, mobile, 'property-detail-slider', { onOpen: open });
  return { photos, slider };
}

/**
 * A labelled field of the booking form.
 * @param {string} label
 * @param {HTMLElement} control
 * @param {string} [note] A small note after the label
 * @returns {HTMLElement}
 */
function field(label, control, note) {
  const wrap = el('div', 'property-detail-field');
  const text = el('label', 'property-detail-label', label);
  const input = control.matches('input, select')
    ? control : control.querySelector('.property-detail-date-text, input:not([type="hidden"]), select');
  if (input) {
    input.id = input.id || `property-detail-${toKey(label)}`;
    text.htmlFor = input.id;
  }
  if (note) text.append(el('span', 'property-detail-label-note', note));
  wrap.append(text, control);
  return wrap;
}

/**
 * A number field with minus and plus buttons (adults, children); the buttons stay within the
 * field's `min` and `max` (the booking form moves `max` with the other count, see fixGuests), and
 * a step that changes nothing announces nothing.
 * @param {string} name
 * @param {string} group The label, for the buttons' names
 * @param {number} value
 * @param {number} min
 * @returns {HTMLElement}
 */
function counter(name, group, value, min) {
  const wrap = el('div', 'property-detail-counter');
  const input = el('input');
  input.type = 'number';
  input.name = name;
  input.min = min;
  input.max = MAX_GUESTS;
  input.value = value;
  input.inputMode = 'numeric';
  const step = (delta, label, className, text) => {
    const btn = el('button', className, text);
    btn.type = 'button';
    btn.setAttribute('aria-label', label);
    btn.addEventListener('click', () => {
      const now = Number.parseInt(input.value, 10) || min;
      const next = Math.min(Number(input.max), Math.max(min, now + delta));
      if (next === Number(input.value)) return;
      input.value = next;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return btn;
  };
  wrap.append(
    step(-1, translate('propertyFewer', { group }), 'property-detail-step property-detail-step-minus', '-'),
    input,
    step(1, translate('propertyMoreOf', { group }), 'property-detail-step property-detail-step-plus', '+'),
  );
  return wrap;
}

/**
 * The page load's booking, as the booking form has it: the date and time in UTC and the guests,
 * and the chosen product (its code as the SKU; none without services).
 * @param {Object} lounge
 * @param {HTMLFormElement} form The booking form
 * @returns {{bookingInfo: Object, productList?: Object[]}}
 */
function readBookingDetails(lounge, form) {
  const formData = new FormData(form);
  // the guests as the form has them (at least 1 adult)
  const adultCount = Number(formData.get('adults')) || 1;
  const childCount = Number(formData.get('children')) || 0;
  // the chosen service and service details (the product), as the form shows them
  const serviceData = form.querySelector('select[name="service"]')?.selectedOptions[0];
  const productData = form.querySelector('select[name="product"]')?.selectedOptions[0];
  const formFieldsData = {
    service: serviceData?.value ? serviceData.textContent : '',
    product: productData?.value ? productData.textContent : '',
    productCode: productData?.value || '',
    date: String(formData.get('date') || ''),
    time: String(formData.get('time') || ''),
  };
  const details = {
    bookingInfo: {
      // the form's date and time at the lounge, in UTC (1830 in Hong Kong: 10:30:00Z)
      checkinDateTime: toUtcDateTime(
        formFieldsData.date,
        formFieldsData.time,
        lounge.timeZone,
      ),
      daysToBooking: 0,
      totalGuestCount: adultCount + childCount,
      adultCount,
      childCount,
    },
  };
  // (the price's catalogueCode comes with Get Price only: the product's code instead)
  if (formFieldsData.productCode) {
    details.productList = [
      {
        sku: formFieldsData.productCode,
        name: formFieldsData.product,
        category: formFieldsData.service,
      },
    ];
  }
  return details;
}

/**
 * GA4's `property_price_search_click` (window.dataLayer, scripts/gtag-datalayer.js) as the
 * services and service details answer (the services API, every call: the page's first, a new date
 * or time, Try again): the lounge with its airport, city and country, and the visit as the booking
 * form has it, in the list of the airport with how the visitor came ("Other - HKG" / "Other - Hong
 * Kong International Airport"); the value, price, discount and item_category '', and the error
 * shown when the services couldn't be loaded (the service's message and code, else the page's) or
 * there are none (the page's note).
 * @param {Object} lounge
 * @param {HTMLFormElement} form The booking form, with the answer's services in it
 * @param {Promise<Object>} request The services request, answered
 */
async function trackPriceSearch(lounge, form, request) {
  let services = [];
  let errorMessage = '';
  let errorCode = '';
  try {
    services = readServices(await request, lounge.serviceNames);
    if (!services.length) errorMessage = translate('propertyNoServices');
  } catch (error) {
    errorMessage = error.service?.message || translate('propertyServicesError');
    errorCode = String(error.service?.errorCode || '');
  }
  const formData = new FormData(form);
  const adults = Number(formData.get('adults')) || 1;
  const children = Number(formData.get('children')) || 0;
  const totalGuestCount = adults + children;
  // the service shown (the first one, as the form fills it): its currency
  const chosen = services.find((s) => s.code === formData.get('service')) || services[0];
  const source = viewSource();
  pushEcommerce('property_price_search_click', {
    currency: chosen?.currency || lounge.defaultCurrency,
    value: '',
    promo_code_message: '',
    promo_code_message_code: '',
    error_message: errorMessage,
    error_message_code: errorCode,
    items: [
      {
        item_id: lounge.code,
        // the lounge and its place: "Plaza Premium Lounge (Arrivals, Terminal 2)"
        item_name: lounge.shortLocation ? `${lounge.name} (${lounge.shortLocation})` : lounge.name,
        coupon: '',
        discount: '',
        item_brand: BRAND,
        item_category: '',
        // the airport with its code: "Hong Kong International Airport (HKG)"
        item_category2: lounge.airport,
        item_category3: lounge.name,
        item_category4: lounge.city,
        item_category5: lounge.country,
        item_list_id: listLabel(source, lounge.iata),
        item_list_name: listLabel(source, lounge.location.name),
        price: '',
        quantity: totalGuestCount,
        checkInDate: toCheckInDate(String(formData.get('date') || '')),
        checkInTime: String(formData.get('time') || ''),
        adults,
        children,
        total_guest_count: totalGuestCount,
      },
    ],
  });
}

/**
 * The GA4 `view_item` for the lounge page (window.dataLayer, scripts/gtag-datalayer.js), as the
 * page loads: the lounge with its airport, city and country, its lowest price ("" without one) and
 * the visit as the booking form has it (its date, time and guests); without a booking form, as the
 * page address has it (see chosenVisit). The list is the airport, with how the visitor came
 * ("Other - HKG" as the id, "Other - Hong Kong International Airport" as the name).
 * @param {Object} lounge
 * @param {HTMLFormElement} [form] The booking form (none when the lounge isn't bookable)
 */
function trackViewItem(lounge, form) {
  let visit = chosenVisit(lounge.timeZone);
  if (form) {
    const formData = new FormData(form);
    const adults = Number(formData.get('adults')) || 1;
    const children = Number(formData.get('children')) || 0;
    visit = {
      checkInDate: toCheckInDate(formData.get('date')),
      checkInTime: String(formData.get('time') || ''),
      adults,
      children,
      total_guest_count: adults + children,
    };
  }
  const source = viewSource();
  const listId = listLabel(source, lounge.iata);
  const listName = listLabel(source, lounge.location.name);
  // the lounge's lowest price, "" without one (as the listing's view_item_list)
  const price = lounge.price ? lounge.price.amount : '';
  pushEcommerce('view_item', {
    currency: lounge.defaultCurrency,
    value: price,
    items: [
      {
        item_id: lounge.code,
        item_name: clean(lounge.fullName),
        coupon: '',
        discount: '',
        item_brand: BRAND,
        // the product's display name: none before Get Price
        item_category: '',
        item_category2: lounge.location.name,
        item_category3: lounge.name,
        item_category4: lounge.city,
        item_category5: lounge.country,
        item_list_id: listId,
        item_list_name: listName,
        price,
        quantity: visit.total_guest_count,
        ...visit,
      },
    ],
  });
}

/**
 * The data layer's "page load" page view, once the booking form has its first services: the
 * page's name and site section, the booking as the form has it (the date and time in UTC, the
 * guests), the lounge and its airport or station, and the chosen product (its code as the SKU;
 * none without services). Without a booking form, only the page, the airport and the lounge.
 * @param {Object} lounge
 * @param {HTMLFormElement} [form] The booking form (none when the lounge isn't bookable)
 */
function trackPageLoad(lounge, form) {
  // the page's name and site section, for this event and every one after it:
  // "<cityName>:<locationName (iataCode)>:<lounge>" in "lounge detail"
  const pageName = [lounge.city, lounge.airport, lounge.name].filter(Boolean).join(':');
  setPageDetails({
    pageName,
    siteSection: 'lounge detail',
  });
  const details = {
    ...(form && readBookingDetails(lounge, form)),
    locationDetails: {
      iataCode: lounge.iata,
      locationName: lounge.airport,
    },
    outletDetails: {
      outletId: lounge.outletId,
      outletName: lounge.name,
    },
  };
  pushEvent(PAGE_VIEW, 'page load', {
    web: {
      webPageDetails: {
        name: pageName,
      },
    },
    _plazapremiumloungemanagementli: details,
  });
  // and GA4's view_item, at the same moment, with the same booking form
  trackViewItem(lounge, form);
}

/**
 * The data layer's link click for Get Price, once the price service has answered: the page's name
 * and site section, the booking (the chosen date and time in UTC, the guests, the lounge's
 * currency), the lounge and its airport or station, the product with its price and the promo
 * code. Without a price (none for the choices, an error, or a newer request), the product goes
 * without its SKU and prices.
 * @param {Object} lounge
 * @param {Object} request The price request (see buildBooking)
 * @param {{service: string, product: string, date: string, time: string}} formFieldsData The
 *   chosen service's and product's names, and the form's date (YYYY-MM-DD) and time (HHmm)
 * @param {{total: number, base: number, discountValue: number, promoCode: string,
 *   promoValue: number, catalogueCode: string}|null} price
 */
function trackGetPrice(lounge, request, formFieldsData, price) {
  const eventName = 'get price';
  // the page's name and site section, for this event and every one after it:
  // "<cityName>:<locationName (iataCode)>:<lounge>" in "lounge detail"
  const pageName = [lounge.city, lounge.airport, lounge.name].filter(Boolean).join(':');
  setPageDetails({
    pageName,
    siteSection: 'lounge detail',
  });
  let product = {
    name: formFieldsData.product,
    category: formFieldsData.service,
  };
  if (price) {
    product = {
      sku: price.catalogueCode,
      name: formFieldsData.product,
      actualPricePayCurr: price.base,
      // the first discount's amount, else the promo code's, else 0 (see readPrice)
      discount: price.discountValue,
      sellPricePayCurr: price.total,
      category: formFieldsData.service,
    };
  }
  const { adult, child } = request.guests;
  pushEvent('web.webInteraction.linkClicks', eventName, {
    web: {
      webInteraction: {
        name: eventName,
        type: 'other',
        linkClicks: {
          value: 1,
        },
      },
    },
    _plazapremiumloungemanagementli: {
      bookingInfo: {
        // the form's date and time at the lounge, in UTC (1400 in Hong Kong: 06:00:00Z)
        checkinDateTime: toUtcDateTime(
          formFieldsData.date,
          formFieldsData.time,
          lounge.timeZone,
        ),
        daysToBooking: 0,
        totalGuestCount: adult + child,
        adultCount: adult,
        childCount: child,
        propertyCurrencyCode: lounge.defaultCurrency,
      },
      locationDetails: {
        iataCode: lounge.iata,
        locationName: lounge.location.name,
      },
      outletDetails: {
        outletId: lounge.outletId,
        outletName: lounge.name,
      },
      productList: [product],
      // the applied promo code (promocode[0].code) and its amount (promocode[0].discountValue);
      // '' and 0 without one or without a price
      offerDetails: {
        promoCode: price?.promoCode || '',
        promocodeValuePayCurr: price?.promoValue || 0,
      },
    },
  });
}

/**
 * GA4's `property_getprice_click` for Get Price, once the price service has answered
 * (window.dataLayer, scripts/gtag-datalayer.js): the lounge with its airport, city and country,
 * the product with its price, discount and promo code, the visit chosen, in the list of the
 * airport with how the visitor came ("Other - HKG" / "Other - Hong Kong International Airport");
 * and the promo code's rejection and the error shown, when there are. Without a price (none for
 * the choices, an error), the price, discount and promo code are blank and the product is the
 * form's.
 * @param {Object} lounge
 * @param {Object} request The price request (see buildBooking)
 * @param {{product: string, date: string, time: string}} formFieldsData The chosen product's
 *   name, and the form's date (YYYY-MM-DD) and time (HHmm)
 * @param {{price: Object|null, promoMessage: string, errorMessage: string, errorCode: string}}
 *   outcome The price (see readPrice), the promo code's rejection, and the error shown with the
 *   service's code ('' without them)
 */
function trackGetPriceClick(lounge, request, formFieldsData, outcome) {
  const { price } = outcome;
  // how the visitor came (the same for every event on the page, see viewSource)
  const source = viewSource();
  const { adult, child } = request.guests;
  const totalGuestCount = adult + child;
  const total = price ? price.total : '';
  // the first discount's amount, else the promo code's (see readPrice), else ""
  const discount = price?.discountValue || '';
  pushEcommerce('property_getprice_click', {
    currency: lounge.defaultCurrency,
    value: total,
    promo_code_message: outcome.promoMessage,
    promo_code_message_code: '',
    error_message: outcome.errorMessage,
    error_message_code: outcome.errorCode,
    items: [
      {
        item_id: lounge.code,
        item_name: clean(lounge.fullName),
        // the applied promo code (promocode[0].code)
        coupon: price?.promoCode || '',
        discount,
        item_brand: BRAND,
        item_category: price?.productName || formFieldsData.product,
        // the airport with its code: "Hong Kong International Airport (HKG)"
        item_category2: lounge.airport,
        item_category3: lounge.name,
        item_category4: lounge.city,
        item_category5: lounge.country,
        item_list_id: listLabel(source, lounge.iata),
        item_list_name: listLabel(source, lounge.location.name),
        price: total,
        quantity: totalGuestCount,
        checkInDate: toCheckInDate(formFieldsData.date),
        checkInTime: formFieldsData.time,
        adults: adult,
        children: child,
        total_guest_count: totalGuestCount,
      },
    ],
  });
}

/**
 * The data layer's link click for Reserve Now (shown once Get Price has a price): the page's name
 * and site section, the booking as the form has it (the date and time in UTC, the guests, the
 * lounge's currency), the lounge and its airport or station, the promo code, the priced product
 * (the guests as the quantity) and the booking form's step.
 * @param {Object} lounge
 * @param {HTMLFormElement} form The booking form (unchanged since the price: a change clears it)
 * @param {{price: Object}} priced The priced choices: their price (see readPrice)
 */
function trackReserve(lounge, form, { price }) {
  const eventName = 'reserve now';
  // the page's name and site section, for this event and every one after it:
  // "<cityName>:<locationName (iataCode)>:<lounge>" in "lounge detail"
  const pageName = [lounge.city, lounge.airport, lounge.name].filter(Boolean).join(':');
  setPageDetails({
    pageName,
    siteSection: 'lounge detail',
  });
  const formData = new FormData(form);
  // the guests as the form has them (at least 1 adult)
  const adultCount = Number(formData.get('adults')) || 1;
  const childCount = Number(formData.get('children')) || 0;
  const totalGuestCount = adultCount + childCount;
  pushEvent('web.webInteraction.linkClicks', eventName, {
    web: {
      webInteraction: {
        name: eventName,
        type: 'other',
        linkClicks: {
          value: 1,
        },
      },
    },
    _plazapremiumloungemanagementli: {
      bookingInfo: {
        // the form's date and time at the lounge, in UTC (1400 in Hong Kong: 06:00:00Z)
        checkinDateTime: toUtcDateTime(
          formData.get('date') || '',
          formData.get('time') || '',
          lounge.timeZone,
        ),
        // the days from today (at the lounge) to the form's date: 0 for today
        daysToBooking: daysUntil(formData.get('date') || '', lounge.timeZone),
        totalGuestCount,
        adultCount,
        childCount,
        propertyCurrencyCode: lounge.defaultCurrency,
      },
      locationDetails: {
        iataCode: lounge.iata,
        locationName: lounge.location.name,
      },
      outletDetails: {
        outletId: lounge.outletId,
        outletName: lounge.name,
      },
      // the applied promo code (promocode[0].code) and its amount (promocode[0].discountValue)
      offerDetails: {
        promoCode: price.promoCode,
        promocodeValuePayCurr: price.promoValue,
      },
      productList: [
        {
          sku: price.catalogueCode,
          name: price.productName,
          category: price.serviceName,
          // the prices are for all the guests already (basePrice, totalPrice)
          actualPricePayCurr: price.base,
          // the first discount's amount, else the promo code's, else 0 (see readPrice)
          discountPayCurr: price.discountValue,
          sellPricePayCurr: price.total,
          quantity: totalGuestCount,
        },
      ],
      formDetails: {
        formName: 'ppl lounge booking',
        formStepName: 'lounge detail',
      },
    },
  });
}

/**
 * The cart's lounge product for the priced choices, as the homepage lounge card's Book Now gives it
 * (scripts/cart.js, the lounge adapter): the catalogue code, the visit's date and time at the
 * lounge, the guests, the price and its currency, and the promo code the price was given with.
 * @param {Object} lounge
 * @param {{request: Object, price: Object}} priced The price's request and the price (readPrice)
 * @returns {Object}
 */
function toCartItem(lounge, { request, price }) {
  // the start as asked: "2026-12-04 17:00:00", the lounge's local time
  const [date, clock = ''] = request.startDateTime.split(' ');
  return {
    date,
    time: clock.slice(0, 5).replace(':', ''),
    adult: String(request.guests.adult),
    children: String(request.guests.child),
    // a room service's rooms (Private Resting Area): the cart line's quantity
    quantity: request.rooms || 1,
    // (the cart checks the start is still bookable there)
    location: { timeZone: lounge.timeZone, lead: lounge.leadMinutes },
    propertyCode: lounge.code,
    propertyName: lounge.fullName,
    place: lounge.place,
    serviceCode: request.serviceCode,
    productCode: request.productCode,
    productName: price.productName,
    catalogueCode: price.catalogueCode,
    price: price.total,
    currency: price.currency,
    // the code the price service applied (readPrice: '' without one), not just any code typed
    promoCode: price.promoCode,
  };
}

/**
 * The booking panel (desktop) / form (in the phone's Book Your Visit dialog), as the source:
 * date, time, adults, children, service, service details, promo code and Get Price. Changing the
 * date or time updates the page address and calls `onSlotChange` (the services depend on the
 * start time). Get Price asks for the price of the chosen service, duration, guests and start
 * (`requestPrice`, with the page's loader up meanwhile) and shows it as the source: Subtotal,
 * the price before a discount struck through, the price, and Reserve Now instead of Get Price.
 * Any change clears it again. Reserve Now first checks, as the source's, that the cart may take a
 * lounge (a cart with an item gets the source's Checkout Cart dialog, and nothing else happens);
 * then it announces the cart's product (`property-detail:reserve`, see toCartItem): the cart
 * takes it and goes on to Book Your Visit (scripts/scripts.js CART_EVENTS);
 * `property-detail:get-price` and `property-detail:price` are announced too.
 * @param {Object} lounge
 * @param {Object} slot The chosen date and time (see chooseSlot)
 * @param {{currency: string, onSlotChange: Function, requestPrice: Function}} options
 * @returns {{panel: HTMLElement, heading: HTMLElement, form: HTMLFormElement,
 *   setServices: Function, startDateTime: Function, closeCalendar: Function}}
 */
function buildBooking(lounge, slot, {
  currency, onSlotChange, requestPrice, guests = {},
}) {
  const panel = el('section', 'property-detail-booking');
  const header = el('div', 'property-detail-booking-header');
  const heading = el('h2', 'property-detail-booking-title', translate('propertyBookVisit'));
  header.append(heading);
  const loyalty = buildLoyalty(lounge.loyalty);
  if (loyalty) header.append(loyalty);
  panel.setAttribute('aria-labelledby', 'property-detail-booking-title');
  heading.id = 'property-detail-booking-title';

  const form = el('form', 'property-detail-form');
  form.noValidate = true;
  form.addEventListener('submit', (e) => e.preventDefault());
  const fields = el('div', 'property-detail-fields');

  // date: the date as the source writes it, with the source's calendar (see buildDatePicker); a
  // day before the first bookable one can't be chosen
  const time = el('select');
  const picker = buildDatePicker({
    name: 'date',
    value: slot.date,
    min: slot.firstDay,
    format: formatDate,
  });
  const date = picker.input;

  // time: every half hour; times before the first bookable slot are unavailable
  const timeWrap = el('div', 'property-detail-time');
  time.name = 'time';
  const fillTimes = () => {
    const keep = time.value || slot.time;
    time.replaceChildren();
    for (let m = 0; m < DAY_MINUTES; m += SLOT_MINUTES) {
      const option = el('option', '', toTime(m));
      option.value = toTime(m);
      option.disabled = date.value === slot.firstDay && m < slot.earliest;
      time.append(option);
    }
    const first = [...time.options].find((o) => !o.disabled);
    const kept = [...time.options].some((o) => o.value === keep && !o.disabled);
    time.value = kept ? keep : first?.value;
  };
  fillTimes();
  time.value = slot.time;
  timeWrap.append(time, el('span', 'property-detail-time-unit', translate('propertyHours')));

  const dateField = field(translate('propertyDate'), picker.element);
  // the date's name: the label, then the date
  const dateLabel = dateField.querySelector('.property-detail-label');
  dateLabel.id = `${picker.trigger.id}-label`;
  picker.trigger.setAttribute('aria-labelledby', `${dateLabel.id} ${picker.trigger.id}`);
  fields.append(
    dateField,
    field(translate('propertyTime'), timeWrap),
    // (the address's guests, else 1 adult; held to the limits below)
    field(translate('propertyAdults'), counter('adults', translate('propertyAdults'), guests.adults ?? 1, 1)),
    field(translate('propertyChildren'), counter('children', translate('propertyChildren'), guests.children ?? 0, 0), translate('propertyChildNote')),
  );

  // the guests, as the source: at least one adult, up to two children per adult, nine in all.
  // A change that breaks a limit is pulled back to it: the changed count stops at what's left, and
  // fewer adults take children down with them (3 + 6, then 2 adults: 2 + 4)
  const adults = fields.querySelector('[name="adults"]');
  const children = fields.querySelector('[name="children"]');
  const count = (input, fallback) => {
    const n = Number.parseInt(input.value, 10);
    return Number.isFinite(n) ? n : fallback;
  };
  /**
   * Keeps the guest counts within the limits, and each field's `max` and its buttons' state too.
   * @param {string} [changed] `adults` or `children`, the count the visitor changed
   */
  // a room service's limits for the rooms chosen (see roomRule below), null for any other service
  let roomRule = () => null;
  // the most guests the rooms take (a room service's; Infinity for any other, or none given)
  let roomTotal = Infinity;
  const fixGuests = (changed) => {
    roomTotal = Infinity;
    const fit = fitGuests(count(adults, 1), count(children, 0), changed);
    let a = fit.adults;
    let c = fit.children;
    let maxA = fit.maxAdults;
    let maxC = fit.maxChildren;
    // a room service (Private Resting Area): no more guests than the rooms take (each room's
    // limits from the services data, times the rooms), pulled back as the other limits
    const room = roomRule();
    if (room) {
      const cap = (perRoom) => (perRoom ? perRoom * room.count : Infinity);
      const all = cap(room.maxGuests);
      roomTotal = all;
      a = Math.min(a, cap(room.maxAdults));
      c = Math.min(c, cap(room.maxChildren));
      if (changed === 'adults') a = Math.max(1, Math.min(a, all - c));
      c = Math.max(0, Math.min(c, all - a));
      a = Math.max(1, Math.min(a, all - c));
      maxA = Math.max(1, Math.min(maxA, cap(room.maxAdults), all - c));
      maxC = Math.max(0, Math.min(maxC, cap(room.maxChildren), all - a));
    }
    if (adults.value !== String(a)) adults.value = a;
    if (children.value !== String(c)) children.value = c;
    adults.max = maxA;
    children.max = maxC;
    // (the buttons look the same at a limit, as the source's; they're marked for screen readers)
    [[adults, a], [children, c]].forEach(([input, value]) => {
      const wrap = input.closest('.property-detail-counter');
      const off = (button, state) => button.setAttribute('aria-disabled', String(state));
      off(wrap.querySelector('.property-detail-step-minus'), value <= Number(input.min));
      off(wrap.querySelector('.property-detail-step-plus'), value >= Number(input.max));
    });
  };
  // the guests in the page address (`adult`, `children`), as the source's links carry them
  const writeGuests = () => writeParams({ adult: adults.value, children: children.value });
  [adults, children].forEach((input) => {
    // typing: fixed as it goes (a field left empty becomes the least it can be)
    input.addEventListener('input', () => { if (input.value !== '') fixGuests(input.name); });
    input.addEventListener('change', () => {
      fixGuests(input.name);
      writeGuests();
    });
  });
  fixGuests();
  // (an address's guests beyond the limits: the counts the form keeps)
  if (guests.adults != null || guests.children != null) writeGuests();

  // service and its products (e.g. Lounge → Lounge Use - 2 Hours); they come from the services
  // call for the chosen start time (see setServices), so the fields wait, disabled, until then
  const service = el('select');
  service.name = 'service';
  const product = el('select');
  product.name = 'product';
  const promo = el('input');
  promo.type = 'text';
  promo.name = 'promo';
  promo.placeholder = translate('propertyPromoPlaceholder');
  promo.autocomplete = 'off';
  // Rooms (a room service's only, e.g. Private Resting Area), after Service Details, as PPL2
  // staging's: 1 to 3, and a note under it when the guests don't fill the rooms
  const rooms = el('select');
  rooms.name = 'rooms';
  for (let n = 1; n <= ROOM_CHOICES; n += 1) {
    const option = el('option', '', String(n));
    option.value = String(n);
    rooms.append(option);
  }
  const roomsField = field(translate('propertyRooms'), rooms);
  roomsField.classList.add('property-detail-rooms');
  roomsField.hidden = true;
  const roomsNotice = el('p', 'property-detail-rooms-notice');
  roomsNotice.id = `${rooms.id}-notice`;
  roomsNotice.setAttribute('role', 'alert');
  roomsNotice.hidden = true;
  roomsField.append(roomsNotice);
  const promoField = field(translate('propertyPromo'), promo);
  const serviceFields = [
    field(translate('propertyServices'), service),
    field(translate('propertyServiceDetails'), product),
    roomsField,
    promoField,
  ];
  fields.append(...serviceFields);
  // the service's promo code rejection, under the promo code field
  const promoNotice = el('p', 'property-detail-promo-notice');
  promoNotice.setAttribute('role', 'alert');
  promoNotice.hidden = true;
  promoField.append(promoNotice);
  /**
   * Shows the promo code rejection (the code stays in the field, for the visitor to correct).
   * @param {string} text
   */
  const rejectPromo = (text) => {
    promoNotice.textContent = text;
    promoNotice.hidden = false;
  };
  // a room service's limit reached: + on Adult(s) or Child(ren) says so ("Max total person number
  // for selected service and product is 1", as PPL2 staging's), in an amber callout at the top of
  // the form; any change (−, Rooms, the service, the date…) or Get Price takes it away
  const guestsNotice = el('p', 'property-detail-guests-notice');
  guestsNotice.setAttribute('role', 'alert');
  guestsNotice.hidden = true;
  form.append(guestsNotice, fields);
  [adults, children].forEach((input) => {
    const more = input.closest('.property-detail-counter').querySelector('.property-detail-step-plus');
    // the count before the click (a capturing listener, ahead of the counter's own step): + that
    // didn't move it was at a limit
    let before = '';
    more.addEventListener('click', () => { before = input.value; }, { capture: true });
    more.addEventListener('click', () => {
      const total = count(adults, 1) + count(children, 0);
      if (input.value !== before || !roomRule() || !Number.isFinite(roomTotal)
        || total < roomTotal) return;
      guestsNotice.textContent = translate('propertyMaxGuests', { n: roomTotal });
      guestsNotice.hidden = false;
      // (seen where it is: e.g. the phone's dialog scrolled down to the guests; not moved when it
      // already shows)
      guestsNotice.scrollIntoView({ block: 'nearest' });
    });
  });

  const action = el('div', 'property-detail-action');
  // the price, announced when it arrives: Subtotal | the price before a discount | the price
  const result = el('div', 'property-detail-price');
  result.setAttribute('role', 'status');
  const total = el('div', 'property-detail-total');
  const message = el('p', 'property-detail-price-message');
  result.append(total, message);
  const button = el('button', 'property-detail-get-price', translate('propertyGetPrice'));
  button.type = 'submit';
  const reserve = el('button', 'property-detail-get-price property-detail-reserve', translate('propertyReserveNow'));
  reserve.type = 'button';
  action.append(result, button, reserve);
  form.append(action);

  let priced = null;
  let pricing = null;
  /** Back to Get Price: no price, no message, and any price request still out is dropped. */
  const clearPrice = () => {
    pricing?.abort();
    pricing = null;
    priced = null;
    total.replaceChildren();
    total.hidden = true;
    message.replaceChildren();
    message.hidden = true;
    promoNotice.replaceChildren();
    promoNotice.hidden = true;
    roomsNotice.replaceChildren();
    roomsNotice.hidden = true;
    guestsNotice.replaceChildren();
    guestsNotice.hidden = true;
    rooms.removeAttribute('aria-invalid');
    rooms.removeAttribute('aria-describedby');
    // (Get Price shows once the services and service details have loaded, see setServices)
    button.hidden = form.classList.contains('is-waiting');
    reserve.hidden = true;
    form.removeAttribute('aria-busy');
  };
  clearPrice();
  /**
   * The price as the source shows it, with Reserve Now in place of Get Price.
   * @param {Object} request
   * @param {{total: number, base: number, currency: string}} price
   */
  const showPrice = (request, price) => {
    priced = { request, price };
    const was = el('s', 'property-detail-total-was');
    // (compared to the cent: the service's prices can carry more decimals, e.g. converted ones)
    if (Math.round(price.base * 100) > Math.round(price.total * 100)) {
      was.textContent = formatPrice({ amount: price.base, currency: price.currency });
    }
    total.replaceChildren(
      el('span', 'property-detail-total-label', translate('propertySubtotal')),
      was,
      el('b', 'property-detail-total-now', formatPrice({ amount: price.total, currency: price.currency })),
    );
    total.hidden = false;
    button.hidden = true;
    reserve.hidden = false;
    form.dispatchEvent(new CustomEvent('property-detail:price', { bubbles: true, detail: priced }));
  };
  // any change to the choices clears the price, as the source
  form.addEventListener('change', clearPrice);
  form.addEventListener('input', (e) => { if (e.target.name === 'promo') clearPrice(); });
  // Reserve Now: first, as the source's (`validtoaddcart`), whether the cart may take a lounge; a
  // cart that already holds an item gets the source's Checkout Cart dialog ("Please proceed to
  // checkout before adding new item into cart."), and nothing else happens. Then the product goes
  // into the cart and the page on to Book Your Visit, as the source's. One check at a time
  let checking = false;
  reserve.addEventListener('click', async () => {
    if (!priced || checking) return;
    const chosen = priced;
    checking = true;
    let allowed = true;
    try {
      const { checkAndShow } = await import('../../scripts/mini-cart.js');
      allowed = await checkAndShow({ type: 'lounge' }, reserve);
    } catch (error) {
      // (the cart's code didn't load: Reserve Now as before)
      // eslint-disable-next-line no-console
      console.error('property-detail: the cart could not be checked', error);
    } finally {
      checking = false;
    }
    // (a change meanwhile cleared the price: nothing to reserve)
    if (!allowed || priced !== chosen) return;
    // (from the button: the cart turns it off and shows its messages over the phone's dialog)
    reserve.dispatchEvent(new CustomEvent('property-detail:reserve', {
      bubbles: true, detail: toCartItem(lounge, chosen),
    }));
    // the data layer's Reserve Now click, with the price shown
    trackReserve(lounge, form, chosen);
  });

  let services = [];
  const fillProducts = (keep) => {
    const chosen = services.find((x) => x.code === service.value) || services[0];
    product.replaceChildren(...(chosen?.products || []).map((p) => {
      const option = el('option', '', p.name);
      option.value = p.code;
      return option;
    }));
    if (keep && chosen?.products.some((p) => p.code === keep)) product.value = keep;
  };
  /**
   * The chosen service's room limits for the rooms chosen: { count, maxAdults, maxChildren,
   * maxGuests, minGuests } (per room, 0: none given), or null when the service isn't booked by the
   * room.
   * @returns {Object|null}
   */
  roomRule = () => {
    const chosenService = services.find((x) => x.code === service.value);
    const chosenProduct = chosenService?.products.find((p) => p.code === product.value);
    if (!chosenService?.rooms && !chosenProduct?.room) return null;
    return {
      maxAdults: 0,
      maxChildren: 0,
      maxGuests: 0,
      minGuests: 0,
      ...chosenProduct?.room,
      count: Math.max(1, Number.parseInt(rooms.value, 10) || 1),
    };
  };
  /** Rooms for a room service only: hidden (back to 1) for any other; the guests follow. */
  const updateRooms = () => {
    const room = !!roomRule();
    if (!room) rooms.value = '1';
    roomsField.hidden = !room || serviceFields[0].hidden;
    fixGuests();
  };
  service.addEventListener('change', () => {
    fillProducts();
    updateRooms();
  });
  product.addEventListener('change', updateRooms);
  rooms.addEventListener('change', () => fixGuests());
  // the visitor's service and service details, kept while a new list loads
  let chosen = null;
  const loading = () => {
    const option = el('option', '', translate('propertyLoading'));
    option.value = '';
    return option;
  };
  /**
   * Shows the bookable services: null while they're loading (both drop-downs say Loading…, the
   * fields are disabled, Get Price is hidden), [] when there are none (a note instead of the
   * fields and Get Price), or,
   * with `retry`, a note that they couldn't be loaded and Try again. The visitor's service and
   * service details stay chosen when the new list still has them.
   * @param {Object[]|null} list
   * @param {Function} [retry]
   */
  const setServices = (list, retry) => {
    const waiting = list === null;
    clearPrice();
    form.classList.toggle('is-waiting', waiting);
    [service, product, promo, button].forEach((control) => { control.disabled = waiting; });
    // Get Price only once the services and service details have loaded (hidden while they load;
    // with none, or when they couldn't be loaded, the whole action is hidden below)
    button.hidden = waiting;
    if (waiting && services.length) chosen = { service: service.value, product: product.value };
    services = list || [];
    if (waiting) {
      service.replaceChildren(loading());
      product.replaceChildren(loading());
    } else {
      service.replaceChildren(...services.map((x) => {
        const option = el('option', '', x.name);
        option.value = x.code;
        return option;
      }));
      if (services.some((x) => x.code === chosen?.service)) service.value = chosen.service;
      fillProducts(chosen?.product);
    }
    const none = !waiting && !services.length;
    serviceFields.forEach((f) => { f.hidden = none; });
    updateRooms();
    action.hidden = none;
    fields.querySelector('.property-detail-no-services')?.remove();
    if (!none) return;
    const note = el('div', 'property-detail-no-services');
    note.setAttribute('role', 'status');
    note.append(el('p', '', translate(retry ? 'propertyServicesError' : 'propertyNoServices')));
    if (retry) {
      const again = el('button', 'button secondary', translate('propertyRetry'));
      again.type = 'button';
      again.addEventListener('click', retry);
      note.append(again);
    }
    fields.append(note);
  };
  setServices(null);

  /** The chosen start as the services call takes it (see toStartDateTime). */
  const startDateTime = () => toStartDateTime(date.value, time.value);
  date.addEventListener('change', () => {
    fillTimes();
    writeParams({ date: date.value, time: time.value });
    onSlotChange();
  });
  time.addEventListener('change', () => {
    writeParams({ time: time.value });
    onSlotChange();
  });
  form.addEventListener('submit', async () => {
    if (form.classList.contains('is-waiting') || !service.value || !product.value) return;
    fixGuests();
    const data = new FormData(form);
    const request = {
      serviceCode: service.value,
      productCode: product.value,
      guests: {
        adult: Math.max(1, Number.parseInt(data.get('adults'), 10) || 1),
        child: Math.max(0, Number.parseInt(data.get('children'), 10) || 0),
      },
      iataCode: lounge.iata,
      currencyCode: currency,
      propertyCode: lounge.code,
      startDateTime: startDateTime(),
      promocode: promo.value.trim(),
    };
    // a room service: the rooms chosen, and the guests must fill them (each room's least, from
    // the services data), else its note and no price
    const room = roomRule();
    if (room) {
      request.rooms = room.count;
      const least = room.minGuests * room.count;
      if (request.guests.adult + request.guests.child < least) {
        clearPrice();
        roomsNotice.textContent = translate('propertyRoomsGuests', { n: least, rooms: room.count });
        roomsNotice.hidden = false;
        rooms.setAttribute('aria-invalid', 'true');
        rooms.setAttribute('aria-describedby', roomsNotice.id);
        return;
      }
    }
    form.dispatchEvent(new CustomEvent('property-detail:get-price', { bubbles: true, detail: request }));
    // the form's fields as chosen now, for the data layer once the price comes
    const formFieldsData = {
      service: service.selectedOptions[0]?.textContent.trim() || '',
      product: product.selectedOptions[0]?.textContent.trim() || '',
      date: String(data.get('date') || ''),
      time: String(data.get('time') || ''),
    };
    // the price for these choices; null until (and unless) the price service gives one
    let price = null;
    // for GA4's Get Price: the promo code's rejection, and the error shown with the service's code
    let promoMessage = '';
    let errorMessage = '';
    let errorCode = '';
    clearPrice();
    const controller = new AbortController();
    pricing = controller;
    // the page's loader while the price comes (over the booking dialog on phones)
    setLoading(true);
    form.setAttribute('aria-busy', 'true');
    try {
      // a room service: one room's price (the service prices a unit, for one guest; the rooms
      // take any other field as no room count), times the rooms, as the cart then charges them
      const asked = room ? { ...request, guests: { adult: 1, child: 0 } } : request;
      delete asked.rooms;
      price = await requestPrice(asked, controller.signal);
      if (controller.signal.aborted) return;
      if (room && room.count > 1 && !price.promoRejected) {
        const times = (amount) => (Number.isFinite(amount) ? amount * room.count : amount);
        price = {
          ...price,
          total: times(price.total),
          base: times(price.base),
          discountValue: times(price.discountValue),
          promoValue: times(price.promoValue),
        };
      }
      // a rejected promo code: only its message; no price, and Get Price stays
      if (price.promoRejected) rejectPromo(price.promoRejected);
      else showPrice(request, price);
      promoMessage = price.promoRejected;
    } catch (error) {
      if (controller.signal.aborted) return;
      // eslint-disable-next-line no-console
      console.error('property-detail: could not get the price', request, error);
      message.textContent = translate(error.unavailable ? 'propertyPriceUnavailable' : 'propertyPriceError');
      message.hidden = false;
      if (error.promoRejected) rejectPromo(error.promoRejected);
      promoMessage = error.promoRejected || '';
      // the service's own message when it gave one (e.g. "Inventory not found"), else the page's
      errorMessage = error.service?.message || message.textContent;
      errorCode = String(error.service?.errorCode || '');
      // GA4's all_error, as the price couldn't be given (e.g. BKNG049, "Past booking is not
      // allowed")
      trackAllError(errorMessage, errorCode);
    } finally {
      setLoading(false);
      if (pricing === controller) form.removeAttribute('aria-busy');
      // the data layer's Get Price click, with the price (one push a click)
      trackGetPrice(lounge, request, formFieldsData, price);
      // GA4's Get Price click, with the price, the promo code's rejection and the error
      trackGetPriceClick(lounge, request, formFieldsData, {
        price, promoMessage, errorMessage, errorCode,
      });
    }
  });
  panel.append(header, form);
  return {
    panel, heading, form, setServices, startDateTime, closeCalendar: picker.close,
  };
}

/**
 * Tags (features, services) as the source's pills (services are rows on phones; see the CSS).
 * @param {{label: string}[]} items
 * @param {'features'|'services'} kind
 * @returns {HTMLElement}
 */
function buildTags(items, kind) {
  const list = el('ul', `property-detail-tags property-detail-tags-${kind}`);
  // a space between the pills, as the source's markup (part of the gap between them)
  items.forEach((item, i) => list.append(...(i ? [' '] : []), el('li', 'property-detail-tag', item.label)));
  return list;
}

/**
 * The Details panel: the location, the phone number and the factsheet.
 * @param {Object} lounge
 * @returns {HTMLElement}
 */
function buildDetails(lounge) {
  const wrap = el('div', 'property-detail-contact');
  const part = (title, ...content) => {
    const box = el('div', 'property-detail-contact-part');
    box.append(el('p', 'property-detail-contact-title', title), ...content);
    wrap.append(box);
  };
  if (lounge.address) part(translate('propertyLocation'), el('p', '', lounge.address));
  if (lounge.phone) part(translate('propertyContact'), el('p', '', `${translate('propertyPhone')}: ${lounge.phone}`));
  // the factsheet, under both, in a new tab as the source
  if (lounge.factsheet) {
    const link = el('a', 'property-detail-factsheet', translate('propertyFactsheet'));
    link.href = lounge.factsheet;
    link.target = '_blank';
    link.rel = 'noopener';
    link.append(el('span', 'visually-hidden', translate('opensInNewTab')));
    wrap.append(link);
  }
  return wrap;
}

/**
 * The page's title, description and canonical address. The template page: from the lounge (the
 * page itself isn't indexed; its canonical keeps just the lounge, not the booking choices). A
 * lounge's own page: its authored Title and Description (page metadata) when it has them, else
 * the lounge's; its canonical is the page itself, without the address's choices (as the source).
 * @param {Object} lounge
 * @param {Node} description The lounge's description (its text becomes the page description)
 */
function setHead(lounge, description) {
  const own = !isTemplatePage();
  const authoredTitle = own && getMetadata('og:title');
  const authoredText = own && getMetadata('description');
  if (!authoredTitle) document.title = lounge.fullName;
  const text = authoredText ? '' : description.textContent.replace(/\s+/g, ' ').trim().slice(0, 160);
  const meta = (attr, name, value) => {
    let tag = document.head.querySelector(`meta[${attr}="${name}"]`);
    if (!tag) {
      tag = el('meta');
      tag.setAttribute(attr, name);
      document.head.append(tag);
    }
    tag.content = value;
  };
  if (!authoredTitle) meta('property', 'og:title', lounge.fullName);
  if (text) {
    meta('name', 'description', text);
    meta('property', 'og:description', text);
  }
  // a find page has its page image (the location's SEO image, else the default) in its head
  if (lounge.images[0] && !getMetadata('find-type')) meta('property', 'og:image', lounge.images[0].src);
  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = el('link');
    canonical.rel = 'canonical';
    document.head.append(canonical);
  }
  const url = new URL(window.location.pathname, window.location.origin);
  if (!own) url.searchParams.set('propertycode', lounge.code);
  canonical.href = url.href;
}

/**
 * A message in place of the lounge (not found, error), with Try again and a setup hint shown on
 * the preview site only.
 * @param {Element} block
 * @param {string} text
 * @param {Function|null} retry
 * @param {string} [hint]
 */
function showMessage(block, text, retry, hint) {
  const box = el('div', 'property-detail-message');
  box.setAttribute('role', 'status');
  box.append(el('p', '', text));
  if (retry) {
    const btn = el('button', 'button secondary', translate('propertyRetry'));
    btn.type = 'button';
    btn.addEventListener('click', retry);
    box.append(btn);
  }
  if (hint && isPreview()) box.append(el('p', 'property-detail-hint', hint));
  block.replaceChildren(box);
}

/**
 * The panels (The Lounge, Lounge Features, Available Services, Details, and Note / Important
 * Information when the note is shown), as an Accordion block (option detail), The Lounge, Lounge
 * Features and the note open, as the source.
 * @param {Object} lounge
 * @param {HTMLElement} description
 * @returns {Promise<HTMLElement>} the accordion's wrapper
 */
async function buildPanels(lounge, description) {
  const rows = [['lounge', translate('propertyPanelLounge'), description]];
  if (lounge.features.length) rows.push(['features', translate('propertyPanelFeatures'), buildTags(lounge.features, 'features')]);
  if (lounge.services.length) rows.push(['services', translate('propertyPanelServices'), buildTags(lounge.services, 'services')]);
  const details = buildDetails(lounge);
  if (details.children.length) rows.push(['details', translate('propertyPanelDetails'), details]);
  if (lounge.showNote) {
    const note = el('div', 'property-detail-note');
    note.append(safeHtml(lounge.note));
    rows.push(['note', translate('propertyPanelNote'), note]);
  }
  const accordion = buildBlock('accordion', rows.map(([, title, content]) => [el('p', '', title), content]));
  accordion.classList.add('detail');
  const wrapper = el('div', 'accordion-wrapper');
  wrapper.append(accordion);
  decorateBlock(accordion);
  await loadBlock(accordion);
  // each panel named by its content (property-detail-panel-services is a card on phones); some
  // open on desktop (see OPEN_PANELS)
  [...accordion.querySelectorAll(':scope > details')].forEach((item, i) => {
    if (rows[i]) item.classList.add(`property-detail-panel-${rows[i][0]}`);
    const open = OPEN_PANELS.includes(rows[i]?.[0]);
    item.dataset.desktopOpen = open;
    item.open = open;
  });
  // phones show every panel open, and their headings don't close them (see setPanelsMode)
  accordion.addEventListener('click', (e) => {
    if (accordion.classList.contains('is-static') && e.target.closest('summary')) e.preventDefault();
  });
  return wrapper;
}

/**
 * The panels on phones, as the source: every panel open, no arrows, and the headings don't open
 * or close anything (out of the tab order); on desktop, accordions again (see OPEN_PANELS).
 * @param {HTMLElement} panels The accordion's wrapper
 * @param {boolean} mobile
 */
function setPanelsMode(panels, mobile) {
  const accordion = panels.querySelector('.accordion');
  accordion.classList.toggle('is-static', mobile);
  accordion.querySelectorAll(':scope > details').forEach((item) => {
    item.open = mobile || item.dataset.desktopOpen === 'true';
    const summary = item.querySelector(':scope > summary');
    if (mobile) summary.tabIndex = -1;
    else summary.removeAttribute('tabindex');
  });
}

/**
 * The phone's bottom bar: the lowest price and Book Your Visit, which opens the booking form in
 * the site's dialog, over the Smart Traveller line.
 * @param {Object} lounge
 * @param {{heading: HTMLElement, form: HTMLFormElement}} booking
 * @returns {HTMLElement}
 */
function buildBar(lounge, booking) {
  const bar = el('div', 'property-detail-bar');
  const row = el('div', 'property-detail-bar-row');
  const price = el('p', 'property-detail-bar-price');
  if (lounge.price) price.append(el('span', '', translate('propertyPriceFrom')), ' ', el('b', '', formatPrice(lounge.price)));
  const button = el('button', 'property-detail-bar-book', translate('propertyBookVisitButton'));
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.addEventListener('click', async () => {
    const dialog = await openModal({
      key: `property-detail-${lounge.code}`,
      content: () => {
        const nodes = [el('h2', '', translate('propertyBookVisit')), booking.form];
        nodes.styles = ['property-detail-modal'];
        return nodes;
      },
      trigger: button,
    });
    // the form moves back to the panel on wider screens; bring it in again
    const body = dialog?.querySelector('.modal-body');
    if (body && !body.contains(booking.form)) body.append(booking.form);
  });
  row.append(price, button);
  bar.append(row);
  const loyalty = buildLoyalty(lounge.loyalty);
  if (loyalty) bar.append(loyalty);
  return bar;
}

/**
 * A pass property's page, as the source's: the name in the band, the breadcrumb, the description,
 * then the property's passes (a Product Passes block, raised, given the property's code and
 * airport as data attributes, in code: it asks for that property's passes); no photos, booking
 * form or panels.
 * @param {HTMLElement} block
 * @param {Object} lounge See readDetail
 */
async function renderPasses(block, lounge) {
  const band = el('div', 'property-detail-band');
  band.append(buildHero(lounge));
  const description = el('div', 'property-detail-description');
  description.append(safeHtml(lounge.description, { blocks: true }));
  const passes = buildBlock('product-passes', []);
  // a pass page has no product codes to list, only its property: Product Passes asks for that
  // property's passes by its code and airport (IATA) code instead. They're set here as data
  // attributes, not as rows, so an author can't set them: an authored Product Passes always asks
  // by its Products row
  passes.dataset.propertyCode = lounge.code;
  passes.dataset.iataCode = lounge.iata;
  passes.classList.add('raised');
  const wrapper = el('div', 'product-passes-wrapper');
  wrapper.append(passes);
  const body = el('div', 'property-detail-body');
  body.append(buildCrumbs(lounge), description, wrapper);
  block.classList.add('property-detail-passes');
  block.replaceChildren(band, body);
  decorateBlock(passes);
  await loadBlock(passes);
  setHead(lounge, safeHtml(lounge.description, { blocks: true }));
  // no booking form: the page, the airport and the property only
  trackPageLoad(lounge);
}

/**
 * Decorates the property detail block: one lounge, loaded from the detail service by the block's
 * authored `property-code` (a lounge's own page, e.g.
 * …/hong-kong-international-airport/departures-near-gate-one), else by the page address's
 * `propertycode` (the template page, /{site}/find/lounge, which serves any lounge), with the
 * address's `currency`, `adult`, `children`, `date` and `time`, as the source detail pages. An
 * authored code wins over the address's. Its only setting is the code (other rows are ignored):
 * everything else comes from the service, and the texts from the site's translations.
 * @param {HTMLElement} block The property detail block element
 */
export default async function decorate(block) {
  const params = readParams();
  const authored = readCode(block);
  block.replaceChildren();
  // the authored code wins (written first into the address, as the source's links have it); an
  // invalid one isn't replaced by the address's: nothing is asked for
  if (authored) {
    params.code = authored.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z0-9]+$/.test(params.code)) {
      showMessage(block, translate('propertyNotFound'), null, `The block's property-code "${authored}" isn't a property code (letters and digits only, e.g. PRPRTY816).`);
      return;
    }
    if (new URLSearchParams(window.location.search).get('propertycode') !== params.code) {
      writeCode(params.code);
    }
  }
  if (!/^[A-Z0-9]+$/.test(params.code)) {
    showMessage(block, translate('propertyNotFound'), null, 'Add a property-code to the block (e.g. property-code | PRPRTY816), or open this page with a lounge in the address, e.g. ?propertycode=PRPRTY814&currency=HKD.');
    return;
  }
  // the detail service needs the code and the language (the currency doesn't change its answer)
  const url = apiUrl('propertyDetail');
  url.searchParams.set('propertyCode', params.code);
  url.searchParams.set('currencyCode', params.currency || DEFAULT_CURRENCY);
  url.searchParams.set('languageCode', getApiLanguage());

  let load;
  // the Kwanko product tag went out (see render)
  let productTagged = false;
  const render = async () => {
    let lounge;
    try {
      lounge = readDetail(await fetchJson(url.href, DETAIL_TIMEOUT_MS));
    } catch (error) {
      if (error.status === 404) {
        showMessage(block, translate('propertyNotFound'), null, `Property code "${params.code}" isn't in the service.`);
        return;
      }
      // eslint-disable-next-line no-console
      console.error('property-detail: could not load', url.href, error);
      showMessage(block, translate('propertyDetailError'), () => load());
      return;
    }
    if (!lounge) {
      showMessage(block, translate('propertyNotFound'), null, `Property "${params.code}" isn't active or isn't a type this page shows.`);
      return;
    }
    // the Kwanko product page tag: the lounge's property code (once a page; the tag waits for
    // Kwanko UniJS, which loads with the other tags)
    if (!productTagged) {
      productTagged = true;
      import('../../scripts/kwanko.js').then(({ productTag }) => productTag(lounge.code));
    }
    if (lounge.passProperty && lounge.bookable) {
      await renderPasses(block, lounge);
      return;
    }
    const mobile = window.matchMedia(MOBILE);
    const slot = chooseSlot(params, lounge.timeZone, lounge.leadMinutes);
    writeParams({ date: slot.date, time: slot.time });
    const currency = params.currency || lounge.defaultCurrency || DEFAULT_CURRENCY;
    let requestServices = () => {};

    // the bookable services for a start time (a POST, with the lounge's own airport code; it takes
    // a few seconds): a newer request replaces an older one. The first one goes out now, before the
    // page is built
    let pending;
    const fetchServices = (start) => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      const request = fetchJson(apiUrl('propertyServices').href, SERVICES_TIMEOUT_MS, {
        signal: controller.signal,
        body: {
          startDateTime: start,
          propertyCode: lounge.code,
          iataCode: lounge.iata,
          currencyCode: currency,
        },
      });
      return { controller, request };
    };
    const early = lounge.bookable && lounge.iata
      ? fetchServices(toStartDateTime(slot.date, slot.time)) : null;

    const description = el('div', 'property-detail-description');
    description.append(safeHtml(lounge.description, { blocks: true }));

    const hero = buildHero(lounge);
    const band = el('div', 'property-detail-band');
    const crumbs = buildCrumbs(lounge);
    const { photos, slider } = buildGallery(lounge, mobile.matches);
    const intro = el('div', 'property-detail-intro');
    const gallery = el('div', 'property-detail-gallery');
    gallery.append(photos);
    const booking = lounge.bookable && buildBooking(lounge, slot, {
      currency,
      guests: { adults: params.adults, children: params.children },
      onSlotChange: () => requestServices(true),
      // the price of the choices: a POST; no price for them (or the service's "not available"
      // kind of error) is marked `unavailable`
      requestPrice: async (body, signal) => {
        let json;
        try {
          json = await fetchJson(apiUrl('propertyPrice').href, PRICE_TIMEOUT_MS, { body, signal });
        } catch (error) {
          if (error.service && error.service.errorCode !== '500') error.unavailable = true;
          throw error;
        }
        // a rejected promo code comes with the price without it (or with no price at all)
        const promoRejected = body.promocode ? readPromoRejection(json) : '';
        const price = readPrice(json, body.currencyCode);
        if (!price) {
          throw Object.assign(new Error('No price for these choices'), { unavailable: true, promoRejected });
        }
        return { ...price, promoRejected };
      },
    });
    const panels = await buildPanels(lounge, description);
    const content = el('div', 'property-detail-content');
    if (booking) content.append(booking.panel);
    content.append(panels);
    const main = el('div', 'property-detail-main');
    main.append(gallery, content);
    const body = el('div', 'property-detail-body');
    body.append(crumbs, main);
    block.classList.toggle('property-detail-first', lounge.first);
    block.classList.toggle('property-detail-unbookable', !booking);
    block.replaceChildren(band, intro, body);
    if (booking) {
      // the phone's bar books; the page ends with room for it, as tall as it is (no Smart
      // Traveller line: shorter)
      const bar = buildBar(lounge, booking);
      block.append(bar);
      new ResizeObserver(() => {
        block.style.setProperty('--property-detail-bar-space', `${bar.offsetHeight}px`);
      }).observe(bar);
    }

    // phones: the slider, the name and the description share the grey intro; desktop: the name in
    // the band, the photos beside the booking panel, the description in The Lounge panel
    const loungeAnswer = panels.querySelector('details .accordion-answer');
    const place = () => {
      // (the date's pop-up is desktop's; the dialog's calendar is always open)
      if (booking) booking.closeCalendar();
      if (mobile.matches) {
        intro.append(slider, hero, description);
      } else {
        band.append(hero);
        loungeAnswer?.append(description);
        if (booking && !booking.panel.contains(booking.form)) {
          booking.form.closest('dialog')?.close();
          booking.panel.append(booking.form);
        }
      }
      block.classList.toggle('is-mobile', mobile.matches);
      setPanelsMode(panels, mobile.matches);
    };
    mobile.addEventListener('change', place);
    place();
    setHead(lounge, safeHtml(lounge.description, { blocks: true }));
    if (!booking) {
      // no booking form: no services to wait for
      trackPageLoad(lounge);
      return;
    }

    // the services' answer into the booking form (an answer replaced by a newer request is dropped)
    const showServices = ({ controller, request }) => request.then((json) => {
      if (controller.signal.aborted) return;
      booking.setServices(readServices(json, lounge.serviceNames));
    }).catch((error) => {
      if (controller.signal.aborted) return;
      // eslint-disable-next-line no-console
      console.error('property-detail: could not load the services', error);
      booking.setServices([], () => requestServices(false));
    }).then(() => {
      // GA4's price search, once the answer is shown (none for an answer a newer request replaced)
      if (!controller.signal.aborted) trackPriceSearch(lounge, booking.form, request);
    });
    // asked for again, after a short pause, when the date or time changes (and on Try again)
    let timer;
    requestServices = (delayed) => {
      clearTimeout(timer);
      pending?.abort();
      if (!lounge.iata) {
        booking.setServices([]);
        return;
      }
      booking.setServices(null);
      const ask = () => showServices(fetchServices(booking.startDateTime()));
      timer = setTimeout(ask, delayed ? SERVICES_DELAY_MS : 0);
    };
    // the data layer's "page load", once the first services are shown (or there are none)
    if (early) showServices(early).then(() => trackPageLoad(lounge, booking.form));
    else {
      booking.setServices([]);
      trackPageLoad(lounge, booking.form);
    }
  };
  load = async () => {
    setLoading(true);
    try {
      await render();
    } finally {
      setLoading(false);
    }
  };
  // the page's loader stays up until the lounge is shown
  await load();
  if (getMetadata('language-code')) block.dataset.language = getMetadata('language-code');
}

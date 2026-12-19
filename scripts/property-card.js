/*
 * Property card: a property's card, as the source city pages' (styles/property-card.css): a photo
 * slider, then the details (badge, name, location, hours, icons, note, features with "+N more",
 * price, View button); parts without data are left out. A lounge already in the cart
 * (scripts/cart-state.js) is faded, can't be opened, and says so (the site's translation). For
 * the properties scripts/properties.js readProperty reads. Blocks call loadPropertyCardStyles
 * before showing cards, so they don't show unstyled.
 */
import { loadCSS } from './aem.js';
import { applyButtonAction } from './button-actions.js';
import { cartLounges, onCartChange } from './cart-state.js';
import { getLanguage, translate } from './i18n.js';
import { loungePagePath } from './lounge-index.js';
import {
  buildBadge, buildSlider, el, isPreview, propertyDetailPath, propertyDetailUrl, safeNote, toUrl,
} from './properties.js';

const VISIBLE_TAGS = 5;

let styles;
// the cart's lounges (cartLounges), read once for the page's first lounge card and again on each
// cart change (one listener for every card on the page), not once per card
let lounges;

/**
 * The cards' stylesheet (styles/property-card.css), loaded once per page.
 * @returns {Promise<void>}
 */
export function loadPropertyCardStyles() {
  styles = styles || loadCSS(`${window.hlx?.codeBasePath || ''}/styles/property-card.css`);
  return styles;
}

/**
 * Shows whether a card's lounge is in the cart: faded, its content out of reach (no link, no
 * focus, hidden from screen readers) and the message over it; else as usual. Passes aren't marked.
 * @param {HTMLElement} card A card with `data-property-code` and its message
 */
function showInCart(card) {
  const inCart = lounges.has(card.dataset.propertyCode);
  card.classList.toggle('is-in-cart', inCart);
  card.querySelector(':scope > .property-card-in-cart').hidden = !inCart;
  [...card.children].filter((part) => !part.matches('.property-card-in-cart'))
    .forEach((part) => { part.inert = inCart; });
}

/**
 * Places the open "+N more" panel as the source's tooltip: centred above the button; when that
 * doesn't fit the screen's width, at the right of the button (vertically centred), else at its
 * left. The arrow points at the button.
 * @param {HTMLElement} item The list item holding the button and the panel
 * @param {HTMLElement} toggle
 * @param {HTMLElement} panel
 */
function placePanel(item, toggle, panel) {
  const GAP = 6;
  const EDGE = 4;
  panel.style.left = '0px';
  panel.style.top = '0px';
  const viewport = document.documentElement.clientWidth;
  const t = toggle.getBoundingClientRect();
  const p = panel.getBoundingClientRect();
  const base = item.getBoundingClientRect();
  const centreX = t.left + t.width / 2;
  const centreY = t.top + t.height / 2;
  let placement = 'top';
  let left = centreX - p.width / 2;
  let top = t.top - p.height - (GAP / 4);
  if (left < EDGE || left + p.width > viewport - EDGE) {
    if (t.right + GAP + p.width <= viewport - EDGE) {
      placement = 'right';
      left = t.right + GAP;
    } else if (t.left - GAP - p.width >= EDGE) {
      placement = 'left';
      left = t.left - GAP - p.width;
    } else {
      left = Math.min(Math.max(left, EDGE), viewport - EDGE - p.width);
    }
    if (placement !== 'top') top = centreY - p.height / 2;
  }
  panel.dataset.placement = placement;
  panel.style.left = `${left - base.left}px`;
  panel.style.top = `${top - base.top}px`;
  // the arrow's position along the panel edge, at the button's centre
  panel.style.setProperty('--arrow', `${placement === 'top' ? centreX - left : centreY - top}px`);
}

/**
 * The feature tags: the first five, then a "+N more" button that shows the others.
 * @param {Object[]} features
 * @param {string} id A unique id for the other features
 * @returns {HTMLElement}
 */
function buildFeatures(features, id) {
  const list = el('ul', 'property-card-features');
  features.slice(0, VISIBLE_TAGS).forEach((f) => list.append(el('li', 'property-card-tag', f.label)));
  const rest = features.slice(VISIBLE_TAGS);
  if (rest.length) {
    const item = el('li', 'property-card-more');
    const toggle = el('button', 'property-card-tag', translate('propertyMore', { n: rest.length }));
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', id);
    const panel = el('div', 'property-card-more-panel');
    panel.id = id;
    panel.hidden = true;
    const others = el('ul');
    rest.forEach((f) => {
      const li = el('li');
      li.append(el('span', 'property-card-more-check'), f.label);
      others.append(li);
    });
    panel.append(el('p', 'property-card-more-title', translate('propertyOtherFeatures')), others);
    // shown while the pointer is over it (as the source's tooltip); a click (or Enter) pins it open
    // or closes it again; Escape closes it
    let pinned = false;
    let hovering = false;
    const set = (open) => {
      toggle.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
      if (open) placePanel(item, toggle, panel);
    };
    toggle.addEventListener('click', () => {
      pinned = !pinned;
      set(pinned || hovering);
    });
    item.addEventListener('mouseenter', () => { hovering = true; set(true); });
    item.addEventListener('mouseleave', () => { hovering = false; set(pinned); });
    item.addEventListener('focusout', (e) => {
      if (!item.contains(e.relatedTarget)) { pinned = false; set(hovering); }
    });
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !panel.hidden) {
        pinned = false;
        hovering = false;
        set(false);
        toggle.focus();
      }
    });
    item.append(toggle, panel);
    list.append(item);
  }
  return list;
}

/**
 * One property card: photos, then the details (badge, name, location, hours, icons, note,
 * features, price and View). Parts without data are left out.
 * @param {Object} property
 * @param {Object} options
 * @param {string} options.id A unique prefix for ids in the card
 * @param {boolean} [options.eager] Whether its first photo loads at once (the first card shown)
 * @param {Object|null} [options.view] The View button (see readViewButton); without it, no button
 *   and the name isn't a link
 * @param {number} [options.rank] The card's position in the list as shown (1 for the first)
 * @param {function(Object, number): void} [options.onView] Called as the View button is clicked,
 *   with the property and its rank (e.g. for analytics), before the page moves on
 * @param {function(Object, number): void} [options.onTitleClick] Called as the lounge's name (the
 *   card's title link) is clicked, with the property and its rank (e.g. for analytics), before
 *   the page moves on
 * @returns {HTMLElement}
 */
export function buildPropertyCard(property, {
  id, eager = false, view = null, rank = 1, onView, onTitleClick,
} = {}) {
  const card = el('li', 'property-card');
  if (property.first) card.classList.add('property-card-first');
  if (property.pass) card.classList.add('property-card-pass');
  const body = el('div', 'property-card-body');
  const top = el('div', 'property-card-top');
  if (property.departure) top.append(buildBadge('departure', `${id}-dep`));
  if (property.arrival) top.append(buildBadge('arrival', `${id}-arr`));
  const title = el('h3', 'property-card-title');
  // the View button and the name link to the lounge's page (none without `view`): its own page when
  // the lounge index has one (`view.index`, see scripts/lounge-index.js), else `view.base` (the
  // lounge template page)
  const detail = view ? propertyDetailUrl(property.code, {
    ...view.params,
    base: loungePagePath(view.index, property.code) || view.base,
    currency: property.price?.currency || view.params.currency,
  }) : '';
  if (detail) {
    const link = el('a', '', property.name);
    link.href = detail;
    const nameLink = applyButtonAction(link);
    // pushed as the click happens, before the page moves on
    if (onTitleClick) nameLink.addEventListener('click', () => onTitleClick(property, rank));
    title.append(nameLink);
  } else {
    title.textContent = property.name;
  }
  top.append(title);
  if (property.line) top.append(el('p', 'property-card-location', property.line));
  if (property.hours) top.append(el('p', 'property-card-hours', property.hours));
  const promoSrc = toUrl(property.promo?.image);
  if (property.icons.length || promoSrc) {
    const icons = el('div', 'property-card-icons');
    property.icons.forEach((icon) => {
      const img = el('img', 'property-card-icon');
      img.src = icon.src;
      img.alt = icon.alt;
      img.loading = 'lazy';
      icons.append(img);
    });
    if (promoSrc) {
      const img = el('img', 'property-card-promo');
      img.src = promoSrc;
      img.alt = property.promo.desc || '';
      img.loading = 'lazy';
      icons.append(img);
    }
    top.append(icons);
  }
  if (property.note) {
    const note = el('p', 'property-card-note');
    note.append(safeNote(property.note));
    if (note.textContent.trim()) top.append(note);
  }
  const bottom = el('div', 'property-card-bottom');
  if (property.features.length) bottom.append(buildFeatures(property.features, `${id}-more`));
  if (property.price || detail) {
    const action = el('div', 'property-card-action');
    if (property.price) {
      const price = el('p', 'property-card-price', `${translate('propertyFrom')} `);
      const amount = new Intl.NumberFormat(getLanguage(), {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(property.price.amount);
      price.append(el('strong', '', `${property.price.currency} ${amount}`));
      action.append(price);
    }
    if (detail) {
      const button = el('a', 'button', view.label);
      button.href = detail;
      button.setAttribute('aria-label', `${view.label} ${property.name}`);
      const wrap = el('p', 'property-card-view');
      const viewLink = applyButtonAction(button);
      // pushed as the click happens, before the page moves on
      if (onView) viewLink.addEventListener('click', () => onView(property, rank));
      wrap.append(viewLink);
      action.append(wrap);
    }
    bottom.append(action);
  }
  body.append(top, bottom);
  card.append(buildSlider(property, eager), body);
  // a lounge (not a pass) already in the cart: the message over the faded card (the lounge's name
  // first, for screen readers, which don't reach the faded card)
  if (property.code && !property.pass) {
    card.dataset.propertyCode = property.code;
    const message = el('p', 'property-card-in-cart');
    message.append(
      el('span', 'visually-hidden', `${property.name}: `),
      el('span', '', translate('propertyInCart')),
      el('span', 'property-card-in-cart-icon'),
    );
    message.setAttribute('role', 'status');
    card.append(message);
    if (!lounges) {
      lounges = cartLounges();
      onCartChange((cart) => {
        lounges = cartLounges(cart);
        document.querySelectorAll('.property-card[data-property-code]').forEach(showInCart);
      });
    }
    showInCart(card);
  }
  return card;
}

/**
 * The listing page's own choices passed on to the lounge pages: `currency` (`currencyCode` when
 * there's one, as the language and currency modal's Apply writes it), `adult`, `children`, `date`
 * and `time`, as given (the lounge page checks them).
 * @returns {Object<string, string>}
 */
export function readListingParams() {
  const page = new URLSearchParams(window.location.search);
  const read = (name) => (name === 'currency' ? page.get('currencyCode') || page.get(name) : page.get(name));
  return Object.fromEntries(['currency', 'adult', 'children', 'date', 'time']
    .map((name) => [name, (read(name) || '').trim()]).filter(([, v]) => v));
}

/**
 * The View now button's settings from its row: a link (its text is the label, its path the lounge
 * page, whatever its host) or plain text (the label; the lounge page in the page's site folder).
 * The listing page's own `currency`, `adult`, `children`, `date` and `time` are passed on to the
 * lounge pages.
 * @param {HTMLElement} value The row's value cell
 * @param {string} [blockName] The block, for the note on preview pages
 * @returns {{label: string, base: string, params: Object<string, string>}|null}
 */
export function readViewButton(value, blockName = 'property card') {
  const link = value.querySelector('a[href]');
  const label = (link || value).textContent.trim();
  if (!label) return null;
  let base = propertyDetailPath();
  if (link) {
    const href = toUrl(link.getAttribute('href'));
    const url = href ? new URL(href) : null;
    // (the lounge page by its path, whatever the link's host: the live site's isn't known here)
    if (url && url.pathname !== '/') {
      base = `${url.pathname}${url.search}`;
    } else if (isPreview()) {
      // eslint-disable-next-line no-console
      console.warn(`${blockName}: view-button links to "${href}", not a lounge page; using ${base}`);
    }
  }
  return { label, base, params: readListingParams() };
}

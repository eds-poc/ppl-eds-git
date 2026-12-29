import { createOptimizedPicture } from '../../scripts/aem.js';
import { buildButtonFromRow } from '../../scripts/buttons.js';
import {
  defaultOffersSource, fetchRows, newestFirst, readOffers, toSourceUrl,
} from '../../scripts/offers.js';

const HEADINGS = 'h1, h2, h3, h4, h5, h6';
// the source "Explore Latest Offers" button below the offer carousel
const BUTTON_DEFAULT = ['outline'];
const DRAG_THRESHOLD = 30;
// the placeholder cards while the offers load (as many as a row shows from 650px)
const PLACEHOLDERS = 2;
// the offers endpoint: a JSON address on this site (e.g. /en-uk-offers.json?limit=10000)
const JSON_ADDRESS = /\.json([?#]|$)/i;

/**
 * Creates an element with an optional class name.
 * @param {string} tag
 * @param {string} [className]
 * @returns {HTMLElement}
 */
function el(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

/**
 * An offer's image as an optimized picture, at the card's sizes. Decorative: the card's title
 * says what it is, as on the offers page.
 * @param {string} src The image's address (the offers JSON's, at its own size)
 * @param {boolean} eager
 * @returns {HTMLPictureElement}
 */
function optimize(src, eager) {
  return createOptimizedPicture(src, '', eager, [
    { media: '(width >= 650px)', width: '750' },
    { width: '500' },
  ]);
}

/**
 * Builds the text part of a card by role: the heading is the title, a paragraph holding only a
 * link is the card link, everything else is the description.
 * @param {Element} cell
 * @returns {HTMLElement}
 */
function buildBody(cell) {
  const body = el('div', 'offers-carousel-body');
  const description = el('div', 'offers-carousel-description');
  let link = null;
  [...cell.children].forEach((child) => {
    const a = child.querySelector('a[href]');
    if (child.matches(HEADINGS)) {
      child.classList.add('offers-carousel-title');
      body.append(child);
    } else if (a && child.textContent.trim() === a.textContent.trim() && !link) {
      link = child;
      child.className = 'offers-carousel-link';
    } else {
      description.append(child);
    }
  });
  if (description.children.length) body.append(description);
  if (link) body.append(link);
  return body;
}

/**
 * Builds one card from an offer's row: an image cell and a text cell.
 * @param {Element} row See offerRow
 * @param {boolean} eager
 * @returns {HTMLElement}
 */
function buildCard(row, eager) {
  const [mediaCell, textCell] = row.children;
  const card = el('div', 'offers-carousel-card');
  const { image } = mediaCell.dataset;
  if (image) {
    const media = el('div', 'offers-carousel-media');
    media.append(optimize(image, eager));
    card.append(media);
  }
  card.append(buildBody(textCell));
  return card;
}

/**
 * The authored fields, one per row (Universal Editor: Offers endpoint, Offer link text, Button
 * link and label): the endpoint is the row with a JSON address, the button the row with any
 * other link, the link text the row with plain text. Order and empty fields don't matter. Each
 * field is a row of one cell: rows of more cells or with an image (cards and buttons authored in
 * the block before its offers came from the endpoint) are left out.
 * @param {Element} block
 * @returns {{ endpoint: string, linkText: string, button: HTMLElement|null }}
 */
function readFields(block) {
  const fields = { endpoint: '', linkText: '', button: null };
  [...block.children].forEach((row) => {
    if (row.children.length !== 1 || row.querySelector('picture, img')) return;
    const cell = row.firstElementChild;
    const text = cell.textContent.trim();
    const href = cell.querySelector('a[href]')?.getAttribute('href') || '';
    if (!fields.endpoint && (JSON_ADDRESS.test(href) || JSON_ADDRESS.test(text))) {
      fields.endpoint = JSON_ADDRESS.test(href) ? href : text;
    } else if (href && !fields.button) {
      fields.button = buildButtonFromRow(row, BUTTON_DEFAULT);
    } else if (text && !fields.linkText) {
      fields.linkText = text;
    }
  });
  return fields;
}

/**
 * An offer as a card's row (an image cell, then a text cell: the title as a heading, the
 * description, the link to the offer page). Without a link text, the title links to the offer.
 * @param {Object} offer See scripts/offers.js readOffers
 * @param {string} linkText
 * @returns {HTMLElement}
 */
function offerRow(offer, linkText) {
  const row = el('div');
  const media = el('div');
  // the image's address only: an <img> with it would start loading the JSON's full-size image
  // (1200px) before the card's optimized picture replaces it (see buildCard)
  if (offer.image) media.dataset.image = offer.image;
  const text = el('div');
  const title = el('h3');
  const link = el('a');
  link.href = offer.path;
  if (linkText) {
    title.textContent = offer.title;
    link.textContent = linkText;
  } else {
    link.textContent = offer.title;
    title.append(link);
  }
  text.append(title);
  if (offer.description) {
    const description = el('p');
    description.textContent = offer.description;
    text.append(description);
  }
  if (linkText) {
    const line = el('p');
    line.append(link);
    text.append(line);
  }
  row.append(media, text);
  return row;
}

/**
 * The endpoint's homepage offers (showOnHomepage true), newest first, as card rows.
 * @param {string} url
 * @param {string} linkText
 * @returns {Promise<HTMLElement[]>}
 */
async function offerRows(url, linkText) {
  const offers = newestFirst(readOffers(await fetchRows(url)))
    .filter((offer) => offer.showOnHomepage);
  return offers.map((offer) => offerRow(offer, linkText));
}

/**
 * Builds a previous/next button.
 * @param {string} dir
 * @returns {HTMLButtonElement}
 */
function arrow(dir) {
  const btn = el('button', `offers-carousel-${dir}`);
  btn.type = 'button';
  btn.setAttribute('aria-label', dir === 'prev' ? 'Previous cards' : 'Next cards');
  return btn;
}

/**
 * Turns the card list into a looping carousel like the source (Owl: loop, one card per click,
 * 250ms slide, mouse and touch drag, no dots, no autoplay). Copies of the cards sit before and
 * after the real ones (inert and hidden from assistive tech); after a move into a copy the track
 * jumps back to the same card in the real set.
 * @param {HTMLElement} block
 * @param {HTMLElement} stage The positioned area holding the cards and the arrows
 * @param {HTMLElement} viewport
 * @param {HTMLElement} list
 */
function setupCarousel(block, stage, viewport, list) {
  const cards = [...list.children];
  const total = cards.length;
  const prev = arrow('prev');
  const next = arrow('next');
  stage.append(prev, next);

  const perView = () => parseInt(getComputedStyle(block).getPropertyValue('--oc-per-view'), 10) || 1;
  let enabled = false;
  let index = 0; // position of the first visible card in the extended list
  let items = cards;

  const offset = (i) => items[i].offsetLeft - items[0].offsetLeft;
  const place = (animate) => {
    list.classList.toggle('is-animating', !!animate);
    list.style.transform = `translateX(${-offset(index)}px)`;
  };
  // only the cards in view are interactive and announced, whether they are originals or copies
  // (after looping, a copy can be the visible card); everything else is inert and hidden
  const updateInert = () => {
    const view = perView();
    items.forEach((item, i) => {
      const shown = i >= index && i < index + view;
      item.inert = !shown;
      if (shown) item.removeAttribute('aria-hidden');
      else item.setAttribute('aria-hidden', 'true');
    });
  };

  const enable = () => {
    if (enabled) return;
    enabled = true;
    const copy = () => cards.map((card) => {
      const clone = card.cloneNode(true);
      clone.classList.add('is-clone');
      clone.setAttribute('aria-hidden', 'true');
      // (copies aren't editable: only the real card keeps the Universal Editor attributes)
      [clone, ...clone.querySelectorAll('*')].forEach((node) => {
        [...node.attributes].filter(({ name }) => /^data-(aue|richtext)-/.test(name))
          .forEach(({ name }) => node.removeAttribute(name));
      });
      return clone;
    });
    list.prepend(...copy());
    list.append(...copy());
    items = [...list.children];
    index = total;
    block.classList.add('is-carousel');
    place(false);
    updateInert();
  };
  const disable = () => {
    if (!enabled) return;
    enabled = false;
    list.querySelectorAll('.is-clone').forEach((c) => c.remove());
    items = cards;
    index = 0;
    list.style.transform = '';
    cards.forEach((c) => { c.inert = false; c.removeAttribute('aria-hidden'); });
    block.classList.remove('is-carousel');
  };
  const sync = () => (total > perView() ? enable() : disable());

  // after sliding into the copies, jump to the same card in the real set
  const normalize = () => {
    if (index >= total * 2) index -= total;
    else if (index < total) index += total;
    place(false);
    updateInert();
  };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const go = (step) => {
    if (!enabled) return;
    // fast repeated clicks: jump back to the real set first so the copies never run out
    if (index + step < 0 || index + step > items.length - perView()) {
      normalize();
      list.getBoundingClientRect(); // apply the jump before animating the step
    }
    index += step;
    if (reducedMotion.matches) {
      normalize();
      return;
    }
    place(true);
    updateInert();
  };
  list.addEventListener('transitionend', (e) => {
    if (e.target === list) normalize();
  });

  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  block.addEventListener('keydown', (e) => {
    if (!enabled || e.target.closest('.offers-carousel-viewport') === null) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
  });

  // drag with mouse or touch: the track follows the pointer, then snaps to the nearest card
  let startX = null;
  let dragged = 0;
  viewport.addEventListener('pointerdown', (e) => {
    if (!enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    startX = e.clientX;
    dragged = 0;
    list.classList.remove('is-animating');
    viewport.classList.add('is-grabbing');
  });
  viewport.addEventListener('pointermove', (e) => {
    if (startX === null) return;
    dragged = e.clientX - startX;
    if (Math.abs(dragged) > 5 && !viewport.hasPointerCapture(e.pointerId)) {
      try {
        viewport.setPointerCapture(e.pointerId);
      } catch { /* the pointer is already gone */ }
    }
    list.style.transform = `translateX(${-offset(index) + dragged}px)`;
  });
  const endDrag = () => {
    if (startX === null) return;
    startX = null;
    viewport.classList.remove('is-grabbing');
    const step = offset(index + 1) - offset(index) || 1;
    let moved = Math.round(-dragged / step);
    if (moved === 0 && Math.abs(dragged) > DRAG_THRESHOLD) moved = dragged < 0 ? 1 : -1;
    if (moved) go(moved);
    else place(true);
  };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);
  // no native image or link drag ghost while dragging the cards
  viewport.addEventListener('dragstart', (e) => e.preventDefault());
  // a drag is not a click on a card link
  viewport.addEventListener('click', (e) => {
    if (Math.abs(dragged) > 5) { e.preventDefault(); e.stopPropagation(); }
    dragged = 0;
  }, true);

  // sections stay hidden until loaded, so set up once the list has a size, and on resize
  let lastView = 0;
  new ResizeObserver(() => {
    if (!viewport.clientWidth) return;
    const view = perView();
    if (view !== lastView) {
      lastView = view;
      sync();
    }
    if (enabled) { place(false); updateInert(); }
  }).observe(viewport);
}

/**
 * A card's placeholder while the offers load: the image's place and two lines, shimmering (the
 * site's .skeleton); hidden from screen readers.
 * @returns {HTMLElement}
 */
function placeholderCard() {
  const card = el('div', 'offers-carousel-card is-placeholder');
  const body = el('div', 'offers-carousel-body');
  body.append(el('span', 'offers-carousel-bone skeleton'), el('span', 'offers-carousel-bone skeleton'));
  card.append(el('div', 'offers-carousel-media skeleton'), body);
  return card;
}

/**
 * Draws the carousel: its cards (from the offers' rows), the arrows when there's more than one,
 * and the button below them. With `placeholders`, those cards instead and no carousel yet (the
 * offers are loading).
 * @param {HTMLElement} block
 * @param {Element[]} rows The offers' rows
 * @param {HTMLElement|null} button
 * @param {{ eager: boolean, placeholders?: HTMLElement[] }} options
 */
function render(block, rows, button, { eager, placeholders }) {
  // plain containers: each card is a carousel slide (role group), which a list item can't be
  const list = el('div', 'offers-carousel-list');
  if (placeholders) {
    list.append(...placeholders);
    list.setAttribute('aria-hidden', 'true');
  } else {
    rows.forEach((row) => list.append(buildCard(row, eager && list.children.length < 2)));
  }
  // the stage keeps the source's 50px side gutters for the arrows
  const stage = el('div', 'offers-carousel-stage');
  const viewport = el('div', 'offers-carousel-viewport');
  viewport.append(list);
  stage.append(viewport);
  block.replaceChildren(stage);
  block.setAttribute('role', 'region');
  block.setAttribute('aria-roledescription', 'carousel');
  const heading = block.closest('.section')?.querySelector('.default-content-wrapper :is(h1, h2, h3)');
  block.setAttribute('aria-label', heading?.textContent.trim() || 'Offers');
  if (!placeholders) {
    [...list.children].forEach((card, i, all) => {
      card.setAttribute('role', 'group');
      card.setAttribute('aria-roledescription', 'slide');
      card.setAttribute('aria-label', `${i + 1} of ${all.length}`);
    });
    if (list.children.length > 1) setupCarousel(block, stage, viewport, list);
  }

  // the optional button, centred below the cards (source "Explore Latest Offers")
  if (button) {
    const actions = el('div', 'offers-carousel-actions');
    actions.append(button);
    block.append(actions);
  }
}

/**
 * Universal Editor only (the live site shows nothing): why no offers show, in the cards' place.
 * @param {HTMLElement} block
 * @param {string} text
 */
function showNotice(block, text) {
  if (!block.hasAttribute('data-aue-resource')) return;
  const notice = el('p', 'offers-carousel-notice');
  notice.textContent = text;
  block.querySelector('.offers-carousel-stage')?.after(notice);
}

/**
 * Decorates the offers carousel: the homepage offers (showOnHomepage) of the authored endpoint,
 * newest first, each card linking to its offer page with the authored link text, then the
 * optional button below them. The offers load in the background (the page doesn't wait for
 * them): placeholder cards hold the carousel's place meanwhile.
 * @param {Element} block The offers-carousel block element
 */
export default function decorate(block) {
  const eager = !!block.closest('main > .section:first-child');
  const { endpoint, linkText, button } = readFields(block);
  // a path or full address on this site (see scripts/offers.js), else this language site's offers
  const url = toSourceUrl(endpoint || defaultOffersSource());
  const placeholders = Array.from({ length: PLACEHOLDERS }, placeholderCard);
  render(block, [], button, { eager, placeholders });
  block.setAttribute('aria-busy', 'true');
  (url ? offerRows(url, linkText) : Promise.reject(new Error('not an address on this site')))
    .then((rows) => {
      render(block, rows, button, { eager });
      if (!rows.length) showNotice(block, `No homepage offers in ${url}`);
    })
    .catch((error) => {
      // eslint-disable-next-line no-console
      console.error(`offers-carousel: couldn't load the offers of "${endpoint || url}" (${error.message})`);
      render(block, [], button, { eager });
      showNotice(block, `The offers couldn't be loaded from ${endpoint || url} (${error.message}).`);
    })
    .finally(() => block.removeAttribute('aria-busy'));
}

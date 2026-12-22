import { createOptimizedPicture } from '../../scripts/aem.js';
import { buildButtonFromRow, readNestedButtons, styleWords } from '../../scripts/buttons.js';
import { toKey } from '../../scripts/utility.js';
import { moveInstrumentation } from '../../scripts/scripts.js';

const HEADINGS = 'h1, h2, h3, h4, h5, h6';
// the source "Explore Latest Offers" button below the offer carousel
const BUTTON_DEFAULT = ['outline'];
const DRAG_THRESHOLD = 30;
// the former settings rows (name | value), which loaded the cards from an offers index: every
// card is now authored in the block, so these rows are left out (names ignore capitals and spaces)
const OLD_SETTINGS = ['source', 'link-text'];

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
 * A row or cell that holds an image and no text.
 * @param {Element} node
 * @returns {boolean}
 */
function isImageOnly(node) {
  return !!node.querySelector('picture, img') && !node.textContent.trim();
}

/**
 * A button row as Universal Editor renders a Button item: a cell holding only a link, then a
 * cell of style words or nothing (as a row of a Buttons table).
 * @param {Element} row
 * @returns {boolean}
 */
function isButtonRow(row) {
  const [linkCell, styleCell] = row.children;
  if (row.children.length !== 2 || linkCell.querySelector(`picture, img, ${HEADINGS}`)) return false;
  const links = linkCell.querySelectorAll('a[href]');
  const style = styleCell.textContent.trim();
  return links.length === 1 && linkCell.textContent.trim() === links[0].textContent.trim()
    && !styleCell.children.length && styleWords(style).length === style.split(/[\s,]+/).filter(Boolean).length;
}

/**
 * Rebuilds an authored image as an optimized picture, keeping the authored width and height so
 * the browser reserves its space before it loads.
 * @param {HTMLImageElement} img
 * @param {boolean} eager
 * @returns {HTMLPictureElement}
 */
function optimize(img, eager) {
  const picture = createOptimizedPicture(img.src, img.alt, eager, [
    { media: '(width >= 650px)', width: '750' },
    { width: '500' },
  ]);
  const optimized = picture.querySelector('img');
  ['width', 'height'].forEach((attr) => {
    if (img.hasAttribute(attr)) optimized.setAttribute(attr, img.getAttribute(attr));
  });
  moveInstrumentation(img, optimized);
  return picture;
}

/**
 * Builds the text part of a card by role, so the look never depends on the heading level:
 * text before the first heading is the tag, a paragraph holding only a link is the card link,
 * everything else is the description.
 * @param {Element} cell
 * @returns {{tag: string, body: HTMLElement}}
 */
function buildBody(cell) {
  const body = el('div', 'carousel-cards-body');
  moveInstrumentation(cell, body);
  // Universal Editor groups the elements of a rich text in one wrapper (editor-support-rte.js):
  // read them from it. The card is rebuilt by role, so the text is edited in the card's
  // properties panel rather than in place (the wrapper and its editor attributes are dropped)
  const group = cell.children.length === 1
    && cell.firstElementChild.matches('div[data-aue-type="richtext"]') ? cell.firstElementChild : null;
  const children = [...(group || cell).children];
  const heading = children.find((c) => c.matches(HEADINGS));
  const titleIndex = heading ? children.indexOf(heading) : -1;
  const description = el('div', 'carousel-cards-description');
  let tag = '';
  let link = null;
  children.forEach((child, i) => {
    if (child === heading) {
      child.classList.add('carousel-cards-title');
      body.append(child);
    } else if (i < titleIndex) {
      tag = [tag, child.textContent.trim()].filter(Boolean).join(' ');
    } else {
      const a = child.querySelector('a[href]');
      if (a && child.textContent.trim() === a.textContent.trim() && !link) {
        link = child;
        child.className = 'carousel-cards-link';
        // a plain link gets the source "Explore Offer →" look; authored buttons stay buttons
        if (!a.classList.contains('button')) a.className = '';
      } else {
        description.append(child);
      }
    }
  });
  if (description.children.length) body.append(description);
  if (link) body.append(link);
  return { tag, body };
}

/**
 * A Universal Editor placeholder card for an item that shows nothing on the live site: a card
 * just added (no image or text yet), or a former setting row to delete. It keeps the row's
 * instrumentation so it can be selected.
 * @param {Element} row
 * @param {string} hint
 * @returns {HTMLElement}
 */
function placeholderCard(row, hint) {
  const card = el('div', 'carousel-cards-card carousel-cards-card-empty');
  moveInstrumentation(row, card);
  const media = el('div', 'carousel-cards-media');
  const text = el('p', 'carousel-cards-placeholder');
  text.textContent = hint;
  media.append(text);
  card.append(media);
  return card;
}

/**
 * Builds one card from an authored row: an image cell and a text cell, in either order. A row
 * without an image or text is skipped, except in Universal Editor (a placeholder card).
 * @param {Element} row
 * @param {boolean} eager
 * @returns {HTMLElement|null}
 */
function buildCard(row, eager) {
  const cells = [...row.children];
  const mediaCell = cells.find((c) => isImageOnly(c));
  const textCell = cells.find((c) => c !== mediaCell && c.textContent.trim());
  if (!mediaCell && !textCell) {
    // a card just added in the Universal Editor is empty: show a placeholder there so it can be
    // selected and filled in (only editor rows carry data-aue-*, the live site skips it)
    return row.hasAttribute('data-aue-resource')
      ? placeholderCard(row, 'New card: add an image and text') : null;
  }
  const card = el('div', 'carousel-cards-card');
  moveInstrumentation(row, card);
  const { tag, body } = textCell ? buildBody(textCell) : { tag: '', body: null };
  const img = mediaCell?.querySelector('img');
  if (img) {
    const media = el('div', 'carousel-cards-media');
    moveInstrumentation(mediaCell, media);
    media.append(optimize(img, eager));
    if (tag) {
      const pill = el('span', 'carousel-cards-tag');
      pill.textContent = tag;
      media.append(pill);
    }
    card.append(media);
  }
  if (body) card.append(body);
  return card;
}

/**
 * A former setting row (Source or Link text: a row of two cells whose first cell is the setting's
 * name), left out of the cards.
 * @param {Element} row
 * @returns {boolean}
 */
function isOldSetting(row) {
  const [name] = row.children;
  return row.children.length === 2 && !isImageOnly(name)
    && OLD_SETTINGS.includes(toKey(name.textContent));
}

/**
 * Builds a previous/next button.
 * @param {string} dir
 * @returns {HTMLButtonElement}
 */
function arrow(dir) {
  const btn = el('button', `carousel-cards-${dir}`);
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

  const perView = () => parseInt(getComputedStyle(block).getPropertyValue('--cc-per-view'), 10) || 1;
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
    if (!enabled || e.target.closest('.carousel-cards-viewport') === null) return;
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
 * Draws the carousel: its cards, the arrows when there's more than one, and the buttons below
 * them.
 * @param {HTMLElement} block
 * @param {HTMLElement[]} cards
 * @param {HTMLElement[]} buttons
 */
function render(block, cards, buttons) {
  // plain containers: each card is a carousel slide (role group), which a list item can't be
  const list = el('div', 'carousel-cards-list');
  list.append(...cards);
  // the stage keeps the source's 50px side gutters for the arrows
  const stage = el('div', 'carousel-cards-stage');
  const viewport = el('div', 'carousel-cards-viewport');
  viewport.append(list);
  stage.append(viewport);
  block.replaceChildren(stage);
  block.setAttribute('role', 'region');
  block.setAttribute('aria-roledescription', 'carousel');
  const heading = block.closest('.section')?.querySelector('.default-content-wrapper :is(h1, h2, h3)');
  block.setAttribute('aria-label', heading?.textContent.trim() || 'Cards');
  cards.forEach((card, i, all) => {
    card.setAttribute('role', 'group');
    card.setAttribute('aria-roledescription', 'slide');
    card.setAttribute('aria-label', `${i + 1} of ${all.length}`);
  });
  if (cards.length > 1) setupCarousel(block, stage, viewport, list);

  // optional buttons, centred below the cards (source "Explore Latest Offers")
  if (buttons.length) {
    const actions = el('div', 'carousel-cards-actions');
    actions.append(...buttons);
    block.append(actions);
  }
}

/**
 * Decorates the carousel cards block: every card is authored in the block (a Card item: image
 * and text), then the optional buttons below them (Button items, or a nested Buttons table).
 * @param {Element} block The carousel-cards block element
 */
export default function decorate(block) {
  const eager = !!block.closest('main > .section:first-child');
  const buttons = [];
  const cards = [];
  [...block.children].forEach((row) => {
    const nested = readNestedButtons(row, BUTTON_DEFAULT);
    if (nested) {
      buttons.push(...nested);
    } else if (isOldSetting(row)) {
      // (Universal Editor: shown so it can be found and deleted; the live site leaves it out)
      if (row.hasAttribute('data-aue-resource')) {
        cards.push(placeholderCard(row, 'This setting is no longer used: delete it'));
      }
    } else if (isButtonRow(row)) {
      // a Button item (Universal Editor): a link and its style words
      const button = buildButtonFromRow(row, BUTTON_DEFAULT);
      if (button) {
        moveInstrumentation(row, button);
        buttons.push(button);
      }
    } else {
      const card = buildCard(row, eager && cards.length < 2);
      if (card) cards.push(card);
    }
  });
  render(block, cards, buttons);
}

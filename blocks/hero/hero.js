import { buildBlock, decorateBlock, loadBlock } from '../../scripts/aem.js';
import { moveInstrumentation } from '../../scripts/scripts.js';
import apiUrl from '../../scripts/endpoints.js';
import { labelBareVideoLink, toVideoDialogButton } from '../../scripts/video.js';

const HEADINGS = 'h1, h2, h3, h4, h5, h6';
// the Booking Widget's scripts (option booking): fetched together, not one after another as each
// import is found (its styles aren't hinted: loadBlock fetches them alongside, and loadCSS takes
// any link to a stylesheet's address as loaded)
const BOOKING_MODULES = [
  'blocks/booking-widget/booking-widget.js',
  'blocks/booking-widget/booking-widget-lounge-card.js',
  'scripts/booking.js',
  'scripts/date-picker.js',
  'scripts/properties.js',
  'scripts/button-actions.js',
  'scripts/utility.js',
];
const BUTTONS_HEADER = /^buttons?\s*(?:\(([^)]*)\))?$/i;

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
 * Keeps the Universal Editor instrumentation of the text cell (a cell without the photo, whose
 * content moves into the new content element) on that element.
 * @param {Element[]} cells
 * @param {HTMLElement} content
 */
function moveTextInstrumentation(cells, content) {
  cells.filter((cell) => !cell.querySelector('picture'))
    .forEach((cell) => moveInstrumentation(cell, content));
}

/**
 * Builds the buttons of a nested Buttons table (same rules as the Buttons block). Option video
 * dialog (`Buttons (video dialog)`) makes every button open its link in the video popup.
 * @param {HTMLTableElement} table
 * @param {Function} readNestedButtons scripts/buttons.js's
 * @returns {HTMLElement[]}
 */
function buildNestedButtons(table, readNestedButtons) {
  const header = table.querySelector('tr')?.textContent.trim() || '';
  const videoDialog = /video[\s-]*dialog/i.test(header.match(BUTTONS_HEADER)?.[1] || '');
  if (videoDialog) table.querySelectorAll('a[href]').forEach(labelBareVideoLink);
  // readNestedButtons reads the first table it finds, so give it this one on its own
  const holder = el('div');
  holder.append(table);
  const buttons = readNestedButtons(holder) || [];
  if (videoDialog) buttons.forEach(toVideoDialogButton);
  return buttons;
}

/**
 * Decorates option video playback, the source's destination banner
 * (`.destination-banner-wrapper` on /your-destination-before-departure): a full-width photo at
 * 5:2 with a "Watch Video" button centred near the bottom. Authored in any cells: the photo, any
 * text (shown centred over the photo; a heading before the title is a smaller line above it),
 * and the buttons, as a nested Buttons (video dialog) table or lines holding only a link.
 * Missing parts are left out; without a photo the banner is maroon. The buttons' script loads
 * only here (option booking, the homepage's hero, doesn't wait for it).
 * @param {Element} block
 */
async function decorateVideoPlayback(block) {
  const { buildButton, readNestedButtons } = await import('../../scripts/buttons.js');
  const cells = [...block.querySelectorAll(':scope > div > div')];
  const picture = block.querySelector('picture');
  const content = el('div', 'hero-content');
  const actions = el('div', 'hero-actions');
  moveTextInstrumentation(cells, content);

  cells.forEach((cell) => {
    [...cell.children].forEach((node) => {
      if (node.matches('table')) {
        actions.append(...buildNestedButtons(node, readNestedButtons));
        return;
      }
      if (node.querySelector('table')) {
        node.querySelectorAll('table')
          .forEach((t) => actions.append(...buildNestedButtons(t, readNestedButtons)));
        return;
      }
      if (node.querySelector('picture') || !node.textContent.trim()) return;
      // a line holding only a link is a button
      const link = node.querySelector('a[href]');
      if (link && node.textContent.trim() === link.textContent.trim() && !node.matches(HEADINGS)) {
        const button = buildButton(link, []);
        if (button) actions.append(button);
        return;
      }
      content.append(node);
    });
  });

  // a line above the title (e.g. "Your destination before departure") is smaller
  const title = content.querySelector(HEADINGS);
  if (title) {
    title.classList.add('hero-title');
    let prev = title.previousElementSibling;
    while (prev) {
      prev.classList.add('hero-eyebrow');
      prev = prev.previousElementSibling;
    }
  }

  // the video popup is named after the banner (its title, else the photo's description), unless
  // the author gave the link a title of its own
  const name = title?.textContent.trim() || picture?.querySelector('img')?.alt.trim();
  actions.querySelectorAll('button[data-action="video"]').forEach((button) => {
    const own = button.dataset.videoTitle;
    if (name && (!own || own === button.textContent.trim())) {
      button.dataset.videoTitle = name;
    }
  });

  const media = el('div', 'hero-media');
  if (picture) media.append(picture);
  else block.classList.add('no-media');

  block.replaceChildren(media);
  if (content.children.length) block.append(content);
  if (actions.children.length) block.append(actions);
}

/**
 * Adds a resource hint to the page's head (once per address).
 * @param {string} rel e.g. modulepreload, preconnect
 * @param {string} href
 * @param {Object<string, string>} [attrs]
 */
function addHint(rel, href, attrs = {}) {
  if (document.head.querySelector(`link[rel="${rel}"][href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = rel;
  link.href = href;
  Object.entries(attrs).forEach(([name, value]) => link.setAttribute(name, value));
  document.head.append(link);
}

/**
 * Hints for option booking: the widget's scripts all at once, and a connection to
 * the booking service, which the widget calls soon after (its locations, then the lounge card).
 */
function hintBookingWidget() {
  const base = window.hlx?.codeBasePath || '';
  BOOKING_MODULES.forEach((path) => addHint('modulepreload', `${base}/${path}`));
  addHint('preconnect', apiUrl('geoLocation').origin, { crossorigin: 'anonymous' });
}

/**
 * Decorates option booking, the source homepage's hero (`.homeBanner-wrapper`): the photo, the
 * title over it, the Booking Widget under the title (option lounge-card: the chosen airport's
 * first lounge appears under the note), then any text after the title (e.g. the booking note with
 * its Group Booking link). Authored in any cells: the photo and the text; the
 * widget is added here, so it's the same one as in Book Now.
 *
 * The photo is the page's largest paint: it starts loading at once, and the hero shows without
 * waiting for the widget, which loads alongside in its kept place (see hero.css).
 * @param {Element} block
 */
function decorateBooking(block) {
  hintBookingWidget();
  const picture = block.querySelector('picture');
  // (else it would start only once the section's blocks, the widget too, are in)
  const photo = picture?.querySelector('img');
  if (photo) {
    photo.loading = 'eager';
    photo.fetchPriority = 'high';
  }
  const content = el('div', 'hero-content');
  const cells = [...block.querySelectorAll(':scope > div > div')];
  moveTextInstrumentation(cells, content);
  cells.forEach((cell) => {
    content.append(...[...cell.children].filter((node) => !node.querySelector('picture')
      && !node.matches('picture') && node.textContent.trim()));
  });
  const title = content.querySelector(HEADINGS);
  title?.classList.add('hero-title');
  const note = el('div', 'hero-note');
  // the text after the title goes under the widget
  if (title) {
    while (title.nextElementSibling) note.append(title.nextElementSibling);
  }

  const media = el('div', 'hero-media');
  if (picture) media.append(picture);
  else block.classList.add('no-media');
  const widget = buildBlock('booking-widget', '');
  // the homepage's widget shows the chosen airport's first lounge under it
  widget.classList.add('lounge-card');
  const wrapper = el('div', 'booking-widget-wrapper');
  wrapper.append(widget);
  content.append(wrapper);
  if (note.children.length) content.append(note);
  // the photo and the content, then the place for the widget's lounge card
  const frame = el('div', 'hero-frame');
  frame.append(media, content);
  const products = el('div', 'hero-products');
  products.dataset.bookingProducts = '';
  // the lounge card's place, kept from the start: it comes seconds after the hero shows (once the
  // visitor's nearest airport is known), and the page below mustn't move then. The card replaces
  // it with its own skeleton; without a card to show (no airport chosen) it goes
  const placeholder = el('div', 'hero-products-placeholder skeleton');
  placeholder.dataset.bookingProductsPlaceholder = '';
  placeholder.setAttribute('aria-hidden', 'true');
  products.append(placeholder);
  block.dataset.bookingProductsHost = '';
  block.replaceChildren(frame, products);
  decorateBlock(widget);
  loadBlock(widget);
}

/**
 * Decorates the hero block. The default hero is styled by hero.css alone; option video playback
 * builds the destination banner with its video button, option booking the homepage's hero with
 * the Booking Widget.
 * @param {Element} block The hero block element
 */
export default async function decorate(block) {
  if (block.classList.contains('video-playback')) await decorateVideoPlayback(block);
  if (block.classList.contains('booking')) decorateBooking(block);
}

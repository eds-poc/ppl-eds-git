import { getMetadata } from '../../scripts/aem.js';
import { buildForm } from '../../scripts/forms.js';
import { moveInstrumentation } from '../../scripts/scripts.js';

/*
 * The newsletter form's fields: the keys sent and the source's rules. The authoring only gives each
 * field's label, placeholder, required and error texts (see README).
 */
const FIELDS = {
  firstName: { type: 'text', key: 'firstName', settings: { rule: 'name', 'max length': 200 } },
  lastName: { type: 'text', key: 'lastName', settings: { rule: 'name', 'max length': 100 } },
  email: {
    type: 'email', key: 'email', required: true, settings: { 'max length': 200, width: 'full' },
  },
  isAgree: {
    type: 'checkbox', key: 'isAgree', required: true, settings: { 'value type': 'boolean' },
  },
};

/**
 * Universal Editor gives a field row 4 cells (Field | Label | Placeholder | Required and Error,
 * the last grouped as `yes`, then the messages): splits the last one into the Required and Error
 * cells of the authored 5-column table. Document Authoring's rows (5 cells) are left as they are.
 * @param {Element} block
 */
function toFieldColumns(block) {
  [...block.children].forEach((row) => {
    const cells = [...row.children];
    if (cells.length !== 4 || !FIELDS[cells[0].textContent.trim()]) return;
    const required = document.createElement('div');
    const first = [...cells[3].childNodes].find((node) => node.textContent.trim());
    if (first && /^yes$/i.test(first.textContent.trim())) required.append(first);
    cells[3].before(required);
  });
}

// the Text items' rows: the button name and the messages, built into the button and the messages
const TEXT_ROWS = ['submit', 'success', 'error'];

/**
 * A Universal Editor item the form shows nothing for yet (a field without a chosen field or a
 * label, a text without its text): a dashed box in the form, with the item's instrumentation, so
 * it can be selected and filled in. Only editor rows carry data-aue-*: the live site skips them.
 * @param {Element} row
 * @returns {HTMLElement}
 */
function buildPlaceholder(row) {
  const box = document.createElement('div');
  box.className = 'newsletter-placeholder';
  moveInstrumentation(row, box);
  const name = row.firstElementChild?.textContent.trim();
  if (row.dataset.aueModel === 'newsletter-text') {
    box.textContent = 'New text: choose the text and write it';
  } else if (FIELDS[name]) {
    box.textContent = `New field (${name}): add its label`;
  } else {
    box.textContent = 'New field: choose a field and add its label';
  }
  return box;
}

/**
 * Gives each Universal Editor row its place in the form: a field row's instrumentation goes on
 * its built field (rows of the same field on its built fields in turn); a row the form shows
 * nothing for (see buildPlaceholder) becomes a dashed box after the last field before it.
 * Filled text rows (the button name and messages) have no box of their own, as before.
 * @param {Element} block
 * @param {HTMLFormElement} form
 */
function placeEditorRows(block, form) {
  const used = new Set();
  let last = form.querySelector('.form-status');
  [...block.children].forEach((row) => {
    const name = row.firstElementChild?.textContent.trim();
    const field = FIELDS[name];
    const built = field && [...form.querySelectorAll(`.form-field[data-key="${field.key}"]`)]
      .find((wrap) => !used.has(wrap));
    if (built) {
      used.add(built);
      moveInstrumentation(row, built);
      last = built;
      return;
    }
    if (!row.hasAttribute('data-aue-resource')) return;
    const filledText = TEXT_ROWS.includes(name) && row.children[1]?.textContent.trim();
    if (filledText || row.dataset.aueModel === 'newsletter') return;
    const box = buildPlaceholder(row);
    if (last) last.after(box);
    else form.prepend(box);
    last = box;
  });
}

/**
 * Puts the button in the email field, as the source's arrow; its text stays as its name for
 * screen readers.
 * @param {HTMLFormElement} form
 */
function arrowInEmail(form) {
  const submit = form.querySelector('.form-submit');
  const button = submit?.querySelector('button');
  const wrap = form.querySelector('.form-field[data-key="email"] .form-control-wrap');
  if (!button || !wrap) return;
  button.className = 'newsletter-submit';
  wrap.append(button);
  submit.remove();
}

/**
 * Decorates the Newsletter block: the source's newsletter band, authored once in the footer page
 * and shown above the footer on every page. A maroon panel with the heading and copy (one-cell rows
 * before the first field) on the left and the form on the right: one authored row per field
 * (Field | Label | Placeholder | Required | Error) and the rows submit / success / error; the
 * button is an arrow in the email field. Sent to the newsletter endpoint. A page with the metadata
 * `hide-newsletter` true (the metadata sheet's column, or the page's own) has no band.
 * @param {Element} block The Newsletter block element
 */
export default function decorate(block) {
  const section = block.closest('.section');
  if (getMetadata('hide-newsletter').toLowerCase() === 'true') {
    const wrapper = block.parentElement;
    (wrapper?.classList.contains('newsletter-wrapper') ? wrapper : block).remove();
    // the section goes too when nothing but its settings is left (so the footer has no empty band)
    const rest = section ? [...section.children]
      .filter((child) => !child.matches('.section-metadata, .section-metadata-wrapper')) : [];
    if (section && !rest.length) section.remove();
    return;
  }

  // in the footer page (loaded while the page's footer is), the band goes above the dark footer,
  // out of the footer's own bands; in a page's content it stays where it's authored
  const footer = document.querySelector('body > footer');
  if (section && !block.isConnected && footer?.querySelector('.footer[data-block-status="loading"]')) {
    footer.prepend(section);
  }

  toFieldColumns(block);
  const { form, intro } = buildForm(block, {
    fields: FIELDS,
    action: 'newsletter',
    defaultWidth: 'half',
    intro: true,
  });
  // the Universal Editor's instrumentation: each field row's on its built field, and a dashed
  // box for each item with nothing to show yet
  placeEditorRows(block, form);
  arrowInEmail(form);
  const panel = document.createElement('div');
  panel.className = 'newsletter-panel';
  panel.append(...(intro ? [intro] : []), form);
  block.replaceChildren(panel);
}

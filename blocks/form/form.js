/*
 * Form: one row per field (label | type | options), one-cell rows shown as written, and a submit
 * button. The form only checks required fields; submitting fires a `form:submit` event with the
 * values. The button row's `action:` (`login`, `forgot-password`) sends the form to its API
 * (scripts/account-forms.js), the message (or the row's `success:` text) shown under the button;
 * without an action nothing is sent, so a later script can.
 */

import { CURRENCY_EVENT, getCurrency, setCurrency } from '../../scripts/currency.js';
import apiUrl from '../../scripts/endpoints.js';
import { moveInstrumentation } from '../../scripts/scripts.js';
import { fetchJson } from '../../scripts/utility.js';

// how long fetchJson waits for the currencies service before giving up (it needs one: it cancels
// the request after it); the service answers in about 0.2-2s
const CURRENCIES_TIMEOUT_MS = 10000;
// the currencies service's codes, kept for the browser session (it's asked once a session)
const CURRENCIES_KEY = 'ppl-currencies';

const FIELD_TYPES = ['text', 'email', 'password', 'tel', 'number', 'checkbox'];
let formCount = 0;

/**
 * A slug for names and ids ("Email Address" → "email-address"); '' for labels without Latin
 * letters or digits (e.g. Chinese), which get a `name:` option or a numbered name instead.
 * @param {string} text
 * @returns {string}
 */
function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/**
 * Reads the options cell: one option per line, e.g. `required: Please fill in email address.`,
 * `placeholder: name@example.com`, `outline`.
 * @param {Element} [cell]
 * @returns {Map<string, string>}
 */
function readOptions(cell) {
  const options = new Map();
  if (!cell) return options;
  const lines = cell.querySelector('p') ? [...cell.querySelectorAll('p')].map((p) => p.textContent) : cell.textContent.split('\n');
  lines.forEach((line) => {
    const text = line.trim();
    if (!text) return;
    const at = text.indexOf(':');
    const key = (at > 0 ? text.slice(0, at) : text).trim().toLowerCase();
    options.set(key, at > 0 ? text.slice(at + 1).trim() : '');
  });
  return options;
}

/**
 * Builds one field: a label and an input (or a checkbox with its label after it), plus the place
 * for its error message.
 * @param {{label: string, type: string, options: Map<string, string>, id: string, name: string}}
 *   field
 * @returns {HTMLElement}
 */
function buildField({
  label, type, options, id, name,
}) {
  const wrap = document.createElement('div');
  wrap.className = `form-field form-field-${type}`;
  const input = document.createElement('input');
  input.type = type;
  input.id = id;
  input.name = name;
  // no browser autofill on the site's forms
  input.autocomplete = 'off';
  const labelEl = document.createElement('label');
  labelEl.htmlFor = id;
  labelEl.textContent = label;
  if (type === 'checkbox') {
    input.value = 'true';
    labelEl.className = 'form-check-label';
    input.className = 'form-check-input';
    wrap.append(input, labelEl);
    return wrap;
  }
  labelEl.className = 'form-label';
  input.className = 'form-input';
  if (options.has('placeholder')) input.placeholder = options.get('placeholder');
  if (options.has('required')) {
    input.required = true;
    input.dataset.message = options.get('required') || `Please fill in ${label.toLowerCase()}.`;
  }
  wrap.append(labelEl, input);
  return wrap;
}

/**
 * The first path segment of a link ("/en-uk/about" → "en-uk"), to find the current language.
 * @param {string} href
 * @returns {string}
 */
function firstSegment(href) {
  try {
    return new URL(href, window.location.href).pathname.split('/').filter(Boolean)[0] || '';
  } catch {
    return '';
  }
}

/**
 * The choice lines of a choice cell, and its `name:` line if any (e.g. `name: currency`, for
 * labels in other languages).
 * @param {Element} [cell]
 * @returns {{lines: HTMLElement[], name: string}}
 */
function readChoiceCell(cell) {
  let name = '';
  // one choice per paragraph or line break
  const lines = (cell?.innerHTML || '').split(/<br\s*\/?>|<\/p>/i).map((html) => {
    const line = document.createElement('div');
    line.innerHTML = html;
    return line;
  }).filter((line) => {
    const m = line.textContent.trim().match(/^name\s*:\s*(.+)$/i);
    if (m && !line.querySelector('a')) { name = slug(m[1]); return false; }
    return true;
  });
  return { lines, name };
}

/**
 * Builds a choice group: its label, then one box per choice (radio buttons), three to a row. The
 * choices are the lines of column 3: text, or a link (e.g. a language and its site). The current
 * one is selected: for a group named Currency the visitor's currency, for links the one matching
 * this page's first path segment, else a choice marked "(selected)", else the first.
 * @param {{label: string, lines: HTMLElement[], id: string, name: string}} group
 * @returns {HTMLElement}
 */
function buildChoice({
  label, lines, id, name,
}) {
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'form-field form-field-choice';
  // a modal page can open on one group (e.g. /en-uk/modals/language-currency#currency)
  fieldset.dataset.modalView = name;
  fieldset.dataset.modalViewTitle = label;
  const legend = document.createElement('legend');
  legend.className = 'form-choice-label';
  legend.textContent = label;
  const list = document.createElement('ul');
  list.className = 'form-choice-list';
  const items = lines.map((line) => {
    const link = line.querySelector('a[href]');
    const raw = line.textContent.trim();
    return {
      text: raw.replace(/\s*\(selected\)\s*$/i, ''),
      marked: /\(selected\)\s*$/i.test(raw),
      href: link?.getAttribute('href') || '',
    };
  }).filter((item) => item.text);

  const current = name === 'currency' ? getCurrency() : '';
  const segment = firstSegment(window.location.href);
  const selected = items.find((item) => current && item.text.toUpperCase() === current)
    || items.find((item) => item.href && segment && firstSegment(item.href) === segment)
    || items.find((item) => item.marked)
    || items[0];

  items.forEach((item, i) => {
    const li = document.createElement('li');
    const input = document.createElement('input');
    input.type = 'radio';
    input.className = 'form-choice-input';
    input.name = name;
    input.id = `${id}-${i}`;
    input.value = item.href || item.text;
    input.checked = item === selected;
    if (item.href) input.dataset.href = item.href;
    const box = document.createElement('label');
    box.className = 'form-choice-box';
    box.htmlFor = input.id;
    box.textContent = item.text;
    box.title = item.text;
    li.append(input, box);
    list.append(li);
  });
  fieldset.append(legend, list);
  return fieldset;
}

/**
 * The currencies service's codes (the bookable ones, in its order): this session's, else asked for
 * and kept for the session.
 * @returns {Promise<string[]>}
 */
async function readCurrencies() {
  try {
    const sessionCurrencies = JSON.parse(sessionStorage.getItem(CURRENCIES_KEY) || 'null');
    if (Array.isArray(sessionCurrencies) && sessionCurrencies.length) return sessionCurrencies;
  } catch { /* nothing kept */ }
  const currencies = await fetchJson(apiUrl('currencies').href, CURRENCIES_TIMEOUT_MS);
  const codes = (Array.isArray(currencies) ? currencies : [])
    .filter((currency) => currency?.currencyCode && currency.isBooking !== false)
    .map((currency) => currency.currencyCode);
  try {
    if (codes.length) sessionStorage.setItem(CURRENCIES_KEY, JSON.stringify(codes));
  } catch { /* storage blocked: asked again on the next page */ }
  return codes;
}

/**
 * Fills the Currency group with the currencies service's codes (see readCurrencies); the
 * visitor's currency is selected, as for any Currency group (see buildChoice).
 * @param {HTMLElement} fieldset The Currency group (see buildChoice)
 * @param {{label: string, id: string, name: string}} group
 */
async function loadCurrencies(fieldset, group) {
  try {
    const lines = (await readCurrencies()).map((code) => {
      const line = document.createElement('div');
      line.textContent = code;
      return line;
    });
    const list = buildChoice({ ...group, lines }).querySelector('.form-choice-list');
    fieldset.querySelector('.form-choice-list').replaceWith(list);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('form: the currencies did not load', error);
  }
}

/**
 * Shows or clears a field's error message.
 * @param {HTMLInputElement} input
 * @param {string} message Empty to clear
 */
function setError(input, message) {
  const id = `${input.id}-error`;
  let error = document.getElementById(id);
  if (!message) {
    error?.remove();
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    return;
  }
  if (!error) {
    error = document.createElement('p');
    error.className = 'form-error';
    error.id = id;
    input.after(error);
  }
  error.textContent = message;
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', id);
}

/**
 * loads and decorates the form block
 * @param {Element} block The form block element
 */
export default function decorate(block) {
  formCount += 1;
  const used = new Set();
  // a field's name: its `name:` option, else from its label, else numbered; unique in the form
  const nameFor = (explicit, label) => {
    const base = explicit || slug(label) || 'field';
    let name = base;
    for (let n = 2; used.has(name); n += 1) name = `${base}-${n}`;
    used.add(name);
    return name;
  };
  const form = document.createElement('form');
  form.autocomplete = 'off';
  form.className = 'form-form';
  form.noValidate = true;
  let afterSubmit = false;

  [...block.children].forEach((row) => {
    const cells = [...row.children];
    if (!cells.length || !row.textContent.trim()) return;
    // a one-cell row is content, shown as written (e.g. links between the fields and the button)
    if (cells.length === 1) {
      const content = document.createElement('div');
      content.className = afterSubmit ? 'form-content form-footer' : 'form-content';
      content.append(...cells[0].childNodes);
      moveInstrumentation(row, content);
      form.append(content);
      return;
    }
    const label = cells[0].textContent.trim();
    const type = (cells[1]?.textContent.trim() || 'text').toLowerCase();
    if (type === 'choice') {
      if (!label) return;
      const { lines, name: explicit } = readChoiceCell(cells[2]);
      const name = nameFor(explicit, label);
      const group = { label, name, id: `form-${formCount}-${name}` };
      // the Currency group's choices come from the currencies service, not the page
      const fieldset = buildChoice({ ...group, lines: name === 'currency' ? [] : lines });
      moveInstrumentation(row, fieldset);
      form.append(fieldset);
      if (name === 'currency') loadCurrencies(fieldset, group);
      return;
    }
    const options = readOptions(cells[2]);
    if (type === 'submit') {
      const wrap = document.createElement('div');
      // after fields (no content in between) the button has more space above it, as the source
      const prev = form.lastElementChild;
      wrap.className = `form-submit${prev && prev.classList.contains('form-field') ? ' is-after-field' : ''}`;
      const button = document.createElement('button');
      button.type = 'submit';
      button.className = `button ${options.has('outline') ? 'secondary' : 'primary'}${options.has('large') ? ' large' : ''}`;
      if (options.has('close')) form.dataset.closeOnSubmit = 'true';
      button.textContent = label || 'Submit';
      wrap.append(button);
      moveInstrumentation(row, wrap);
      form.append(wrap);
      if (options.get('action')) {
        form.dataset.action = options.get('action').toLowerCase();
        if (options.get('success')) form.dataset.success = options.get('success');
        // the form's own message (e.g. the API's refusal), under the button
        const status = document.createElement('p');
        status.className = 'form-status';
        status.setAttribute('role', 'alert');
        status.hidden = true;
        form.append(status);
      }
      afterSubmit = true;
      return;
    }
    if (!label) return;
    const name = nameFor(options.has('name') ? slug(options.get('name')) : '', label);
    const field = buildField({
      label,
      type: FIELD_TYPES.includes(type) ? type : 'text',
      options,
      name,
      id: `form-${formCount}-${name}`,
    });
    moveInstrumentation(row, field);
    form.append(field);
  });

  // a currency applied elsewhere (e.g. another view of the same modal) is selected here too
  if (form.querySelector('.form-choice-input[name="currency"]')) {
    document.addEventListener(CURRENCY_EVENT, (e) => {
      form.querySelectorAll('.form-choice-input[name="currency"]').forEach((input) => {
        input.checked = input.value.toUpperCase() === e.detail.currency;
      });
    });
  }

  form.addEventListener('input', (e) => {
    if (e.target.matches('[aria-invalid="true"]') && e.target.value.trim()) setError(e.target, '');
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const invalid = [...form.querySelectorAll('input[required]')].filter((input) => {
      const empty = !input.value.trim();
      setError(input, empty ? input.dataset.message : '');
      return empty;
    });
    if (invalid.length) {
      invalid[0].focus();
      return;
    }
    // no submission yet: other scripts can listen for this event and send the values
    const values = Object.fromEntries(new FormData(form));
    form.dispatchEvent(new CustomEvent('form:submit', { bubbles: true, detail: { values, form } }));
    if (form.dataset.closeOnSubmit) form.closest('dialog')?.close();
    // the login and forgot password modals: sent to their API (the script loads on the first send)
    if (form.dataset.action) {
      import('../../scripts/account-forms.js').then(({ submitAction }) => submitAction(form));
    }
    // the language and currency modal: Apply opens the page in the chosen language with the
    // chosen currency, as the source (see scripts/language-currency.js)
    if (form.querySelector('.form-choice-input[name="language"], .form-choice-input[name="currency"]')) {
      import('../../scripts/language-currency.js')
        .then(({ applyLanguageAndCurrency }) => applyLanguageAndCurrency(values))
        // (if it can't load, the currency is still remembered for the visitor)
        .catch(() => { if (values.currency) setCurrency(values.currency); });
    }
  });

  // the login modal's data layer link clicks: Log In with the email and password filled in
  // ("login"), and its Forgot Password? link ("forgot password")
  if (form.dataset.action === 'login') {
    form.addEventListener('click', (e) => {
      const filled = [...form.querySelectorAll('input[type="email"], input[type="password"]')]
        .every((input) => input.value.trim());
      let eventName = '';
      if (e.target.closest('button[type="submit"]') && filled) eventName = 'login';
      else if (e.target.closest('a[href*="/modals/forgot-password"]')) eventName = 'forgot password';
      if (!eventName) return;
      import('../../scripts/adobe-datalayer.js').then(({ pushEvent }) => {
        pushEvent('web.webInteraction.linkClicks', eventName, {
          web: { webInteraction: { name: eventName, type: 'other', linkClicks: { value: 1 } } },
        });
      });
    });
  }

  block.replaceChildren(form);
}

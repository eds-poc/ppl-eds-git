/*
 * Forms: form fields, their validation and sending, shared by the form blocks (Signup Form,
 * Newsletter, Contact Form). A field is defined by a label, a type and settings (e.g.
 * `key: firstName`, `required`, `rule: name`, `width: half`). Fields are built with
 * buildField(); attachValidation() checks them as the visitor goes, validateForm() checks them all
 * (on submit) and collectValues() gives the payload, keyed by each field's `key`. linkFields()
 * makes a phone code follow the country field; resetForm() empties the form.
 * buildForm() builds a whole form from a block's authored rows (Field | Label | Placeholder |
 * Required | Error) and the block's own definition (the fields' types, keys and rules, the action,
 * the redirect), and sends it.
 * A form can have a captcha before its button (`captcha: true`, scripts/captcha.js), and its date
 * fields the site's calendar (`picker`, with the block's `datePicker`: scripts/date-picker.js).
 * Styles: styles/forms.css (the form element gets the class `form-fields`), imported by each form
 * block's CSS so it's loaded before the block shows.
 */
import { DEFAULT_SITE, getSiteFolder, translate } from './i18n.js';
import apiUrl from './endpoints.js';
import { addCaptcha, CAPTCHA_KEY } from './captcha.js';
import { trackError } from './adobe-datalayer.js';
import { trackAllError } from './gtag-datalayer.js';

const INPUT_TYPES = ['text', 'email', 'password', 'tel', 'number', 'date', 'url'];
const FIELD_TYPES = [...INPUT_TYPES, 'textarea', 'select', 'checkbox', 'checkboxes', 'country', 'phone', 'stepper'];
const CHOICE_TYPES = ['select', 'country'];
// the phone code selected once the countries are in (the option text, else its value)
const DEFAULT_PHONE_CODE = '+1 (US)';

// rule presets: `rule: name` etc.; the source's own patterns where it has them
const RULES = {
  email: { pattern: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, message: 'formEmail' },
  name: { pattern: /^[\p{L}\p{M}\s'’-]+$/u, message: 'formName' },
  // source sign up: 8 to 15 characters, at least one lower case, upper case and number
  password: {
    pattern: /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z]).*$/, minLength: 8, maxLength: 15, message: 'formPassword',
  },
  // source sign up: digits, +, - and /, at most 20
  phone: { pattern: /^[0-9+\-/\s]+$/, maxLength: 20, message: 'formPhone' },
  // numbers only (e.g. a contact number without its country code)
  digits: { pattern: /^\d+$/, message: 'formPhone' },
  // source guest checkout: a flight number's digits, at most 4 (padded to 3 with `pad: 3`)
  flight: { pattern: /^\d{1,4}$/, maxLength: 4, message: 'formFlightNumber' },
  url: { pattern: /^https?:\/\/[^\s.]+\.\S+$/i, message: 'formUrl' },
  postcode: { pattern: /^[A-Za-z0-9][A-Za-z0-9 -]{1,9}$/, message: 'formPostcode' },
};

const fields = new WeakMap();
let count = 0;
const countries = new Map();
// the countries kept for the browser session, by language (`ppl-countries:en-uk`), for a day
const COUNTRIES_KEY = 'ppl-countries';
const COUNTRIES_MAX_AGE = 24 * 60 * 60 * 1000;

/**
 * The countries kept for a language, if any and less than a day old.
 * @param {string} language
 * @returns {object[]|null}
 */
function readKeptCountries(language) {
  try {
    const kept = JSON.parse(sessionStorage.getItem(`${COUNTRIES_KEY}:${language}`));
    const recent = Date.now() - (Number(kept?.time) || 0) < COUNTRIES_MAX_AGE;
    return recent && Array.isArray(kept.items) && kept.items.length ? kept.items : null;
  } catch {
    return null;
  }
}

/**
 * Keeps a language's countries for the session (storage full or blocked: not kept).
 * @param {string} language
 * @param {object[]} items
 */
function keepCountries(language, items) {
  try {
    sessionStorage.setItem(`${COUNTRIES_KEY}:${language}`, JSON.stringify({ time: Date.now(), items }));
  } catch {
    // asked again on the next page
  }
}

/**
 * The countries with their phone codes (endpoint `countries`) in the page's language (its site
 * folder, en-uk by default), sorted by name: the ones kept for the session (a day at most), else
 * asked for and kept before use. One request per page and language; a failure (or an answer
 * without countries) isn't kept and is retried on the next call.
 * @returns {Promise<object[]>}
 */
export function getCountries() {
  const language = getSiteFolder() || DEFAULT_SITE;
  if (!countries.has(language)) {
    const kept = readKeptCountries(language);
    if (kept) {
      countries.set(language, Promise.resolve(kept));
      return countries.get(language);
    }
    const url = apiUrl('countries');
    url.searchParams.set('languageCode', language);
    const list = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`countries: HTTP ${res.status}`);
        return res.json();
      })
      .then((answer) => {
        // a list, or a list wrapped in the answer (data, countries, items)
        const items = [answer, answer?.data, answer?.countries, answer?.items].find(Array.isArray);
        if (!items?.length) {
          // eslint-disable-next-line no-console
          console.warn('countries: no countries in the answer', answer);
          throw new Error('countries: no countries');
        }
        const name = (country) => String(country.countryName);
        const sorted = [...items].sort((a, b) => name(a).localeCompare(name(b)));
        keepCountries(language, sorted);
        return sorted;
      });
    list.catch(() => { countries.delete(language); });
    countries.set(language, list);
  }
  return countries.get(language);
}

// a country's name where GetProfile spells it differently from GetCountries
const COUNTRY_ALIASES = {
  'united states': 'united states of america',
  usa: 'united states of america',
  'hong kong': 'hong kong sar china',
  macau: 'macau sar china',
  macao: 'macau sar china',
  korea: 'south korea',
  'republic of korea': 'south korea',
  'korea republic of': 'south korea',
  turkey: 'turkiye',
  'viet nam': 'vietnam',
};

/**
 * A country name for matching: lower case, no accents or punctuation ("Türkiye" → "turkiye"), and
 * the countries list's own name for a known other spelling.
 * @param {*} name
 * @returns {string}
 */
function countryKey(name) {
  const key = String(name || '').normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return COUNTRY_ALIASES[key] || key;
}

/**
 * The country (from getCountries) with a name, matched loosely (see countryKey), e.g. a member
 * profile's `countryName`; undefined when none has it.
 * @param {object[]} list
 * @param {*} name
 * @returns {object|undefined}
 */
export function findCountryByName(list, name) {
  const key = countryKey(name);
  return key ? list.find((c) => countryKey(c.countryName) === key) : undefined;
}

// lists a choice field can be filled from (`source: countries`)
const SOURCES = {
  countries: {
    load: () => getCountries(),
    value: 'countryId',
    text: 'countryName',
  },
};

/**
 * A payload key from a label ("First Name" → "firstName"); '' for labels without Latin letters.
 * @param {string} label
 * @returns {string}
 */
export function toKey(label) {
  const words = label.normalize('NFKD').replace(/[^\w\s]/g, ' ').trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('');
}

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
 * The options of an authored list (`options: Mr., Mrs., Ms.` or `Label = value` per item).
 * @param {string} text
 * @returns {{text: string, value: string}[]}
 */
function readOptions(text) {
  // a list (one option per authored line, see buildForm) or a comma-separated setting
  const items = Array.isArray(text) ? text : (text || '').split(/\s*[,;]\s*/);
  return items.map((item) => item.trim()).filter(Boolean).map((item) => {
    const [label, value] = item.split(/\s*=\s*/);
    return { text: label, value: value ?? label };
  });
}

/**
 * Fills a select with options, after its empty first option, and selects the preset one: the
 * option whose text is the preset (e.g. `+1 (US)`), else the first whose value is (e.g. `+1`).
 * @param {HTMLSelectElement} control
 * @param {{text: string, value: string}[]} options
 * @param {object} state The field state
 * @param {string} [preset] The default (the field's `default` setting unless given)
 */
function fillOptions(control, options, state, preset = state.def.settings.get('default')) {
  const chosen = preset && (options.find((o) => o.text === preset)
    || options.find((o) => o.value === preset));
  const keep = control.querySelector('option[value=""]');
  control.replaceChildren(...(keep ? [keep] : []));
  // each option's source data (e.g. a country's phone code), for linked fields
  state.data = new Map();
  options.forEach((item) => {
    const option = el('option');
    option.value = item.value;
    option.textContent = item.text;
    // the preset is also what a form reset goes back to
    if (item === chosen) option.defaultSelected = true;
    if (item.data && !state.data.has(item.value)) state.data.set(item.value, item.data);
    control.append(option);
  });
}

/**
 * Fills a choice field from its data source (countries), with a "Loading…" option meanwhile and
 * a message with a retry button if the list can't be loaded.
 * @param {object} state
 * @param {HTMLSelectElement} select
 * @param {{value: string, text: string, preset?: string}} map Which fields of the data give the
 *   value and text, and the option to select once loaded
 */
function loadSource(state, select, map) {
  const source = SOURCES[state.def.settings.get('source') || 'countries'];
  if (!source) return;
  const loading = el('option');
  loading.value = '';
  loading.textContent = translate('formLoading');
  const placeholder = select.querySelector('option[value=""]');
  select.disabled = true;
  placeholder.replaceWith(loading);
  state.wrap.querySelector('.form-load-error')?.remove();
  source.load().then((list) => {
    loading.replaceWith(placeholder);
    const options = list.map((item) => ({
      text: String(item[map.text] ?? ''), value: String(item[map.value] ?? ''), data: item,
    })).filter((o) => o.text && o.value);
    fillOptions(select, state.keep ? [...options, state.keep] : options, state, map.preset);
    select.disabled = false;
    state.loaded = true;
  }).catch((error) => {
    // eslint-disable-next-line no-console
    console.warn(`${state.def.key}: the list couldn't be loaded`, error);
    loading.textContent = translate('formLoadError');
    const retry = el('button', 'form-load-error');
    retry.type = 'button';
    retry.textContent = translate('formRetry');
    retry.addEventListener('click', () => loadSource(state, select, map));
    select.closest('.form-control-wrap, .form-phone')?.after(retry);
  });
}

let suggestCount = 0;

/**
 * A text field's suggestions (`suggestions`: the Placeholder cell's lines), as the source's guest
 * checkout airline list: the list opens under the field when the visitor goes into it, typing keeps
 * the suggestions holding what's typed (any case), choosing one fills the field; anything else
 * typed stays allowed. A combobox: ↓ ↑ move through the list, Enter chooses, Escape closes.
 * @param {HTMLElement} box The control's wrapper (the list goes under the control)
 * @param {HTMLInputElement} control
 * @param {string[]} items
 */
function attachSuggestions(box, control, items) {
  suggestCount += 1;
  const list = el('ul', 'form-suggest-list');
  list.id = `form-suggest-${suggestCount}`;
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  const options = items.map((text, i) => {
    const option = el('li', 'form-suggest-option');
    option.id = `${list.id}-${i}`;
    option.setAttribute('role', 'option');
    option.textContent = text;
    return option;
  });
  list.append(...options);
  box.classList.add('form-suggest');
  box.append(list);
  control.setAttribute('role', 'combobox');
  control.setAttribute('aria-autocomplete', 'list');
  control.setAttribute('aria-controls', list.id);
  control.setAttribute('aria-expanded', 'false');
  control.autocomplete = 'off';
  let active = -1;
  const shown = () => options.filter((o) => !o.hidden);
  const setActive = (option) => {
    options.forEach((o) => {
      o.classList.toggle('is-active', o === option);
      o.setAttribute('aria-selected', String(o === option));
    });
    active = option ? options.indexOf(option) : -1;
    if (option) {
      control.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    } else control.removeAttribute('aria-activedescendant');
  };
  const close = () => {
    list.hidden = true;
    control.setAttribute('aria-expanded', 'false');
    setActive(null);
  };
  // the suggestions holding what's typed; open when there are some
  const open = () => {
    const typed = control.value.trim().toLowerCase();
    options.forEach((o) => { o.hidden = !!typed && !o.textContent.toLowerCase().includes(typed); });
    const any = shown().length > 0;
    list.hidden = !any;
    control.setAttribute('aria-expanded', String(any));
    if (!any) setActive(null);
  };
  const choose = (option) => {
    control.value = option.textContent;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    control.dispatchEvent(new Event('change', { bubbles: true }));
    close();
  };
  control.addEventListener('focus', open);
  control.addEventListener('input', () => { setActive(null); open(); });
  control.addEventListener('keydown', (e) => {
    const visible = shown();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) open();
      if (!visible.length) return;
      const at = visible.indexOf(options[active]);
      const next = e.key === 'ArrowDown' ? Math.min(at + 1, visible.length - 1) : Math.max(at - 1, 0);
      setActive(visible[at < 0 && e.key === 'ArrowUp' ? visible.length - 1 : next]);
    } else if (e.key === 'Enter' && !list.hidden && active >= 0) {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault();
      close();
    }
  });
  // (mousedown: chosen before the field loses focus)
  list.addEventListener('mousedown', (e) => {
    const option = e.target.closest('.form-suggest-option');
    if (!option) return;
    e.preventDefault();
    choose(option);
  });
  control.addEventListener('blur', close);
}

/**
 * Builds a field's label: the authored text (or nodes, e.g. a checkbox label with links) and a
 * red * when required.
 * @param {object} def
 * @returns {HTMLLabelElement}
 */
function buildLabel(def) {
  const label = el('label', 'form-label');
  label.htmlFor = def.id;
  if (def.labelNodes?.length) label.append(...def.labelNodes);
  else label.textContent = def.label;
  if (def.settings.has('required')) {
    const star = el('span', 'form-required');
    star.setAttribute('aria-hidden', 'true');
    star.textContent = ' *';
    label.append(star);
  }
  return label;
}

/**
 * A stepper's value as shown: a time of day in minutes ("6:00 PM"), or a number with its unit
 * ("3.5 hours").
 * @param {number} value
 * @param {Map<string, string>} settings `format: time`, else `unit`
 * @returns {string}
 */
function stepperText(value, settings) {
  if (settings.get('format') === 'time') {
    const date = new Date(Date.UTC(2000, 0, 1, Math.floor(value / 60), value % 60));
    return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(date);
  }
  return [value, settings.get('unit')].filter(Boolean).join(' ');
}

/**
 * A stepper's value as sent: a time as "18:00", else the number.
 * @param {number} value
 * @param {Map<string, string>} settings
 * @returns {string}
 */
function stepperValue(value, settings) {
  if (settings.get('format') !== 'time') return String(value);
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

/**
 * Sets the attributes every text-like control shares: name, id, placeholder, autofill off, limits.
 * @param {HTMLElement} control
 * @param {object} def
 */
function setControlAttributes(control, def) {
  const { settings } = def;
  control.id = def.id;
  control.name = def.key;
  if (settings.has('placeholder')) control.placeholder = settings.get('placeholder');
  // as the default value, so a form reset goes back to it
  if (settings.has('default') && 'defaultValue' in control) control.defaultValue = settings.get('default');
  if (settings.has('readonly')) control.readOnly = true;
  if (settings.has('disabled')) control.disabled = true;
  // no browser autofill on the site's forms
  control.autocomplete = 'off';
  const rule = RULES[settings.get('rule')] || RULES[def.type];
  const max = settings.get('max length') || rule?.maxLength;
  if (max && control.matches('input:not([type="date"]):not([type="number"]), textarea')) control.maxLength = Number(max);
  // numbers only: the number keypad, and anything else typed or pasted is left out
  if (['digits', 'flight'].includes(settings.get('rule'))) {
    control.inputMode = 'numeric';
    control.addEventListener('input', () => {
      const digits = control.value.replace(/\D/g, '');
      if (digits !== control.value) control.value = digits;
    });
    // a pasted number keeps its digits up to the limit ("(852) 9876-5432" → 85298765432): only
    // the digits go in, so the brackets, spaces and dashes don't use up the maximum length
    control.addEventListener('paste', (e) => {
      const pasted = e.clipboardData?.getData('text') ?? '';
      if (!/\D/.test(pasted)) return;
      e.preventDefault();
      control.setRangeText(pasted.replace(/\D/g, ''), control.selectionStart, control.selectionEnd, 'end');
      if (control.maxLength > 0 && control.value.length > control.maxLength) {
        control.value = control.value.slice(0, control.maxLength);
      }
      control.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  // zeros before a shorter value when the visitor leaves the field (`pad: 3`: "7" → "007"), as the
  // source's flight number
  // trailing spaces taken off when the visitor leaves the field (`trim end`), as the source's
  // guest checkout names (its leading ones stay)
  if (settings.has('trim end')) {
    control.addEventListener('change', () => {
      const value = control.value.replace(/\s+$/, '');
      if (value !== control.value) control.value = value;
    });
  }
  const pad = Number(settings.get('pad'));
  if (pad > 0) {
    control.addEventListener('change', () => {
      const value = control.value.trim();
      if (value && value.length < pad && /^\d+$/.test(value)) control.value = value.padStart(pad, '0');
    });
  }
  if (settings.has('required')) control.required = true;
}

/**
 * Links a field's error text to its controls for screen readers.
 * @param {object} state
 * @param {boolean} invalid
 */
function describe(state, invalid) {
  [...state.controls, state.code, state.picker?.trigger].filter(Boolean).forEach((control) => {
    if (invalid) {
      control.setAttribute('aria-describedby', state.error.id);
      control.setAttribute('aria-invalid', 'true');
    } else {
      control.removeAttribute('aria-describedby');
      control.removeAttribute('aria-invalid');
    }
  });
}

/**
 * A date setting as YYYY-MM-DD (`today` allowed).
 * @param {string} value
 * @returns {string}
 */
function dateSetting(value) {
  return value === 'today' ? new Date().toISOString().slice(0, 10) : value;
}

/**
 * Builds one field from its definition.
 * @param {{label: string, labelNodes?: Node[], type: string, settings: Map<string, string>}} input
 *   The authored label (text, and its nodes for rich checkbox labels), type and settings
 * @param {{defaultWidth?: string}} [options]
 * @returns {HTMLElement|null} The field, or null for an unknown type without a label
 */
export function buildField({
  label, labelNodes, type: authoredType, settings,
}, { defaultWidth = 'full', datePicker } = {}) {
  count += 1;
  const type = FIELD_TYPES.includes(authoredType) ? authoredType : 'text';
  const key = settings.get('key') || toKey(label) || `field${count}`;
  const def = {
    label, labelNodes, type, settings, key, id: `form-field-${count}`,
  };
  const wrap = el('div', `form-field form-field-${type}`);
  wrap.dataset.key = key;
  const fullByDefault = ['checkbox', 'checkboxes', 'textarea'].includes(type);
  wrap.classList.add(`width-${settings.get('width') || (fullByDefault ? 'full' : defaultWidth)}`);
  if (settings.has('new row')) wrap.classList.add('new-row');
  const state = { def, wrap, controls: [] };

  if (type === 'checkbox') {
    const input = el('input', 'form-check-input');
    input.type = 'checkbox';
    setControlAttributes(input, def);
    if (settings.has('default')) input.defaultChecked = /^(true|yes|checked|on)$/i.test(settings.get('default'));
    const text = buildLabel(def);
    text.className = 'form-check-label';
    wrap.append(input, text);
    state.controls = [input];
  } else if (type === 'checkboxes') {
    // a group: its label, then one checkbox per option (authored one per line), one per line
    const group = el('div', 'form-checks');
    group.setAttribute('role', 'group');
    const name = buildLabel(def);
    name.removeAttribute('for');
    name.id = `${def.id}-label`;
    group.setAttribute('aria-labelledby', name.id);
    state.controls = readOptions(settings.get('options')).map((option, i) => {
      const line = el('div', 'form-check');
      const input = el('input', 'form-check-input');
      input.type = 'checkbox';
      input.id = `${def.id}-${i}`;
      input.name = key;
      input.autocomplete = 'off';
      input.value = option.value;
      const text = el('label', 'form-check-label');
      text.htmlFor = input.id;
      text.textContent = option.text;
      line.append(input, text);
      group.append(line);
      return input;
    });
    wrap.append(name, group);
  } else if (type === 'date' && settings.has('picker') && datePicker) {
    // the site's calendar (scripts/date-picker.js, given by the block): the date as the source
    // writes it in the form's pill, from the first day that can be chosen (`min date`, today by
    // default); its hidden input holds the value (YYYY-MM-DD), so the checks and the data are as
    // for any date
    const start = dateSetting(settings.get('min date') || 'today');
    const picker = datePicker.build({
      name: key, value: start, min: start, format: datePicker.format, prefix: 'date-picker',
    });
    picker.input.id = def.id;
    picker.trigger.classList.add('form-input');
    const name = buildLabel(def);
    name.htmlFor = picker.trigger.id;
    const box = el('div', 'form-control-wrap');
    box.append(picker.element);
    wrap.append(name, box);
    state.controls = [picker.input];
    state.picker = picker;
    // a form reset goes back to the first day
    wrap.addEventListener('reset', () => picker.update({ value: start, min: start }));
  } else if (type === 'stepper') {
    // − and + around the value, from `default` by `step` between `min` and `max` (a time goes
    // round the clock)
    const min = Number(settings.get('min') || 0);
    const max = Number(settings.get('max') || (settings.get('format') === 'time' ? 1439 : 99));
    const step = Number(settings.get('step') || 1);
    const start = Number(settings.get('default') || min);
    const box = el('div', 'form-input form-stepper');
    const shown = el('input', 'form-stepper-value');
    shown.id = def.id;
    shown.readOnly = true;
    shown.autocomplete = 'off';
    shown.setAttribute('aria-live', 'polite');
    const minus = el('button', 'form-stepper-step');
    const plus = el('button', 'form-stepper-step');
    minus.type = 'button';
    plus.type = 'button';
    minus.textContent = '-';
    plus.textContent = '+';
    minus.setAttribute('aria-label', `${label} −`);
    plus.setAttribute('aria-label', `${label} +`);
    const set = (value) => {
      state.value = value;
      shown.value = stepperText(value, settings);
    };
    const move = (by) => {
      let next = state.value + by;
      if (settings.get('format') === 'time') next = (next + 1440) % 1440;
      else next = Math.min(max, Math.max(min, next));
      set(next);
      shown.dispatchEvent(new Event('change', { bubbles: true }));
    };
    minus.addEventListener('click', () => move(-step));
    plus.addEventListener('click', () => move(step));
    // a form reset goes back to the start value
    wrap.addEventListener('reset', () => set(start));
    set(start);
    box.append(minus, shown, plus);
    wrap.append(buildLabel(def), box);
    state.controls = [shown];
  } else if (type === 'phone') {
    const box = el('div', 'form-phone');
    const code = el('select', 'form-input form-select form-phone-code');
    code.id = `${def.id}-code`;
    code.name = settings.get('prefix key') || `${key}Code`;
    code.setAttribute('aria-label', translate('formPhoneCode'));
    code.autocomplete = 'off';
    code.append(Object.assign(el('option'), { value: '', textContent: '' }));
    const number = el('input', 'form-input form-phone-number');
    number.type = 'tel';
    number.inputMode = 'tel';
    setControlAttributes(number, def);
    if (settings.has('required')) code.required = true;
    box.append(code, number);
    wrap.append(buildLabel(def), box);
    state.controls = [number];
    state.code = code;
    loadSource(state, code, {
      value: settings.get('prefix value') || 'phoneCode',
      text: settings.get('prefix text') || 'phoneCodeCountryCode',
      // the code chosen once the list is in: +1 (US) unless authored (`prefix default: +65 (SG)`,
      // `+44`), none with `prefix default: none`
      preset: settings.has('prefix default')
        ? settings.get('prefix default').replace(/^none$/i, '') : DEFAULT_PHONE_CODE,
    });
  } else {
    let control;
    if (type === 'textarea') {
      control = el('textarea', 'form-input form-textarea');
      // its height in lines of text (`rows: 12`)
      if (Number(settings.get('rows')) > 0) control.rows = Number(settings.get('rows'));
    } else if (CHOICE_TYPES.includes(type)) {
      control = el('select', 'form-input form-select');
      control.append(Object.assign(el('option'), { value: '', textContent: settings.get('placeholder') || '' }));
    } else {
      control = el('input', 'form-input');
      control.type = type;
      if (type === 'number') control.inputMode = 'numeric';
    }
    setControlAttributes(control, def);
    if (control.matches('select')) control.removeAttribute('placeholder');
    const box = el('div', 'form-control-wrap');
    box.append(control);
    wrap.append(buildLabel(def), box);
    // a text field's suggestions (e.g. the airlines): its list under it
    const suggestions = settings.get('suggestions');
    if (Array.isArray(suggestions) && suggestions.length && control.matches('input')) {
      attachSuggestions(box, control, suggestions);
    }
    state.controls = [control];
    if (type === 'select') fillOptions(control, readOptions(settings.get('options')), state);
    // `keep last option`: the authored list's last option (e.g. "Others") stays after the source's
    if (settings.has('keep last option')) state.keep = readOptions(settings.get('options')).at(-1);
    if (type === 'country' || (type === 'select' && settings.has('source'))) {
      loadSource(state, control, {
        value: settings.get('value') || 'countryId',
        text: settings.get('text') || 'countryName',
        preset: settings.get('default'),
      });
    }
  }

  const error = el('p', 'form-error');
  error.id = `${def.id}-error`;
  error.hidden = true;
  wrap.append(error);
  state.error = error;
  describe(state, false);
  fields.set(wrap, state);
  return wrap;
}

/**
 * A field's current value: text, the checked state of a checkbox, or the number of a phone field.
 * @param {object} state
 * @returns {string|boolean}
 */
function valueOf(state) {
  if (state.def.type === 'checkbox') return state.controls[0].checked;
  // the checked options, each followed by ";" (as the source sends them: "LoungeUse;Massage;")
  if (state.def.type === 'checkboxes') return state.controls.filter((c) => c.checked).map((c) => `${c.value};`).join('');
  if (state.def.type === 'stepper') return stepperValue(state.value, state.def.settings);
  return state.controls[0]?.value.trim() ?? '';
}

/**
 * The message for a failed rule: the field's `<rule> message`, else its `message`, else the
 * default text.
 * @param {object} def
 * @param {string} name The rule's setting name (e.g. `min length`)
 * @param {string} textKey The default text (i18n key)
 * @param {object} [values]
 * @returns {string}
 */
function message(def, name, textKey, values = {}) {
  return def.settings.get(`${name} message`) || def.settings.get('message')
    || translate(textKey, { label: def.label.toLowerCase(), ...values });
}

/**
 * The age in whole years on a date (YYYY-MM-DD) today.
 * @param {string} date
 * @returns {number}
 */
function ageOn(date) {
  const born = new Date(date);
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  if (now < new Date(now.getFullYear(), born.getMonth(), born.getDate())) age -= 1;
  return age;
}

/**
 * The field the visitor's form has under a key (for `match` and `required if`).
 * @param {HTMLFormElement} form
 * @param {string} key
 * @returns {object|undefined}
 */
function fieldByKey(form, key) {
  const wrap = form.querySelector(`.form-field[data-key="${CSS.escape(key)}"]`);
  return wrap && fields.get(wrap);
}

/**
 * Whether a field is required now: `required`, or `required if: otherKey = value` when that other
 * field has that value.
 * @param {object} state
 * @returns {boolean}
 */
function isRequired(state) {
  const { settings } = state.def;
  if (settings.has('required')) return true;
  const condition = settings.get('required if')?.match(/^(\S+)\s*=\s*(.+)$/);
  if (!condition) return false;
  const other = fieldByKey(state.wrap.closest('form'), condition[1]);
  return !!other && String(valueOf(other)) === condition[2].trim();
}

/**
 * Checks one field against its rules, in order: required, the type's or preset rule, length,
 * pattern, number and date limits, minimum age, and match.
 * @param {object} state
 * @returns {string} The first failing rule's message, or '' when the field is valid
 */
function check(state) {
  const { def } = state;
  const { settings, type } = def;
  const value = valueOf(state);
  const empty = value === '' || value === false;

  if (isRequired(state)) {
    // a phone number without its country code asks for the code
    if (type === 'phone' && state.code && !state.code.value && !empty) {
      return translate('formRequiredChoice', { label: translate('formPhoneCode').toLowerCase() });
    }
    if (empty) {
      if (settings.get('required')) return settings.get('required');
      if (type === 'checkbox') return translate('formRequiredCheck');
      const key = [...CHOICE_TYPES, 'checkboxes'].includes(type) ? 'formRequiredChoice' : 'formRequired';
      return translate(key, { label: def.label.toLowerCase() });
    }
  }
  if (empty || typeof value !== 'string' || ['checkboxes', 'stepper'].includes(type)) return '';

  const presetName = settings.get('rule') || (RULES[type] ? type : '');
  const preset = RULES[presetName];
  const minLength = Number(settings.get('min length') || preset?.minLength || 0);
  const maxLength = Number(settings.get('max length') || preset?.maxLength || 0);
  if (preset && minLength && value.length < minLength) return message(def, 'rule', preset.message);
  if (preset && maxLength && value.length > maxLength) return message(def, 'rule', preset.message);
  if (preset && !preset.pattern.test(value)) return message(def, 'rule', preset.message);
  if (minLength && value.length < minLength) return message(def, 'min length', 'formMinLength', { n: minLength });
  if (maxLength && value.length > maxLength) return message(def, 'max length', 'formMaxLength', { n: maxLength });
  if (settings.has('pattern')) {
    let pattern;
    try {
      pattern = new RegExp(settings.get('pattern'), 'u');
    } catch {
      pattern = null;
    }
    if (pattern && !pattern.test(value)) return message(def, 'pattern', 'formPattern');
  }
  if (type === 'number') {
    const n = Number(value);
    if (settings.has('min') && n < Number(settings.get('min'))) return message(def, 'min', 'formMin', { n: settings.get('min') });
    if (settings.has('max') && n > Number(settings.get('max'))) return message(def, 'max', 'formMax', { n: settings.get('max') });
  }
  if (type === 'date') {
    const minDate = dateSetting(settings.get('min date') || '');
    const maxDate = dateSetting(settings.get('max date') || '');
    if (minDate && value < minDate) return message(def, 'min date', 'formMinDate', { n: minDate });
    if (maxDate && value > maxDate) return message(def, 'max date', 'formMaxDate', { n: maxDate });
    const minAge = Number(settings.get('min age'));
    if (minAge && ageOn(value) < minAge) return message(def, 'min age', 'formMinAge', { n: minAge });
  }
  // a phone number with its country code: their digits together in a range (`total length: 7-15`,
  // as the source's guest checkout)
  const total = type === 'phone' && settings.get('total length')?.match(/^(\d+)\s*-\s*(\d+)$/);
  if (total && state.code) {
    const digits = state.code.value.replace(/\D/g, '').length + value.replace(/\D/g, '').length;
    if (digits < Number(total[1]) || digits > Number(total[2])) return message(def, 'total length', 'formPhone');
  }
  if (settings.has('match')) {
    const other = fieldByKey(state.wrap.closest('form'), settings.get('match'));
    if (other && valueOf(other) !== value) return message(def, 'match', 'formMatch', { label: def.label });
  }
  return '';
}

/**
 * Shows or clears a field's error.
 * @param {HTMLElement} wrap The field
 * @param {string} text The message; '' clears it
 */
export function setFieldError(wrap, text) {
  const state = fields.get(wrap);
  if (!state) return;
  state.error.textContent = text;
  state.error.hidden = !text;
  wrap.classList.toggle('has-error', !!text);
  describe(state, !!text);
}

/**
 * Makes a field required or optional while the form is in use, e.g. a list that only sometimes has
 * choices: checked with the other fields from then on (on submit and as the visitor goes). An
 * optional field's error goes.
 * @param {HTMLElement} wrap The field
 * @param {string|null} emptyMessage Its message when empty ('' for the default); null: optional
 */
export function setFieldRequired(wrap, emptyMessage) {
  const state = fields.get(wrap);
  if (!state) return;
  const required = emptyMessage !== null;
  if (required) state.def.settings.set('required', emptyMessage);
  else state.def.settings.delete('required');
  state.controls.forEach((control) => { control.required = required; });
  if (!required) setFieldError(wrap, '');
}

/**
 * Whether a field's value passes its rules, without showing anything (validateField shows the
 * message): e.g. before locking a value filled in for the visitor.
 * @param {HTMLElement} wrap
 * @returns {boolean}
 */
export function isFieldValid(wrap) {
  const state = fields.get(wrap);
  return !state || !check(state);
}

/**
 * Checks one field and shows its error.
 * @param {HTMLElement} wrap
 * @returns {boolean} Whether it's valid
 */
export function validateField(wrap) {
  const state = fields.get(wrap);
  if (!state) return true;
  const text = check(state);
  setFieldError(wrap, text);
  return !text;
}

/**
 * Checks a form's fields as the visitor goes: a field is checked when they leave it (a required
 * field left empty shows its error), and its error clears (or updates) while they type; a field
 * another one must match is rechecked too.
 * @param {HTMLFormElement} form
 * @param {{quietEmpty?: boolean}} [options] quietEmpty: an empty field left shows nothing (its
 *   message waits for the submit), as the source's guest checkout; one already in error still
 *   updates
 */
export function attachValidation(form, { quietEmpty = false } = {}) {
  form.noValidate = true;
  const wrapOf = (target) => target.closest?.('.form-field');
  // (quietEmpty: an empty field not yet in error stays quiet)
  const quiet = (wrap) => {
    if (!quietEmpty || wrap.classList.contains('has-error')) return false;
    const state = fields.get(wrap);
    const value = state ? valueOf(state) : '';
    return value === '' || value === false;
  };
  const recheck = (wrap) => {
    validateField(wrap);
    // fields that must match this one (e.g. Confirm Email), once the visitor has used them
    form.querySelectorAll('.form-field.is-touched').forEach((other) => {
      const state = fields.get(other);
      if (other !== wrap && state?.def.settings.get('match') === wrap.dataset.key) validateField(other);
    });
  };
  // leaving a field checks it, empty or not, so a required field left empty shows its error
  form.addEventListener('focusout', (e) => {
    const wrap = wrapOf(e.target);
    if (!wrap || !fields.has(wrap) || wrap.contains(e.relatedTarget)) return;
    wrap.classList.add('is-touched');
    if (quiet(wrap)) return;
    recheck(wrap);
  });
  const onChange = (e) => {
    const wrap = wrapOf(e.target);
    if (!wrap || quiet(wrap)) return;
    if (e.type === 'change') wrap.classList.add('is-touched');
    if (wrap.classList.contains('has-error') || (e.type === 'change' && wrap.classList.contains('is-touched'))) recheck(wrap);
  };
  form.addEventListener('input', onChange);
  form.addEventListener('change', onChange);
}

/**
 * Links each phone field's country code to a country field: choosing a country of residence
 * selects that country's code, which the visitor can still change on its own. The phone field
 * follows the form's first country field, or the one its `prefix follows: key` names (`none` to
 * turn it off).
 * @param {HTMLFormElement} form
 */
export function linkFields(form) {
  const states = [...form.querySelectorAll('.form-field')].map((wrap) => fields.get(wrap)).filter(Boolean);
  states.filter((s) => s.def.type === 'phone' && s.code).forEach((phone) => {
    const follows = phone.def.settings.get('prefix follows');
    if (/^(none|no)$/i.test(follows || '')) return;
    const country = follows
      ? fieldByKey(form, follows)
      : states.find((s) => s.def.type === 'country');
    const select = country?.controls[0];
    if (!select?.matches('select')) return;
    const { settings } = phone.def;
    const textKey = settings.get('prefix text') || 'phoneCodeCountryCode';
    const valueKey = settings.get('prefix value') || 'phoneCode';
    select.addEventListener('change', () => {
      const item = country.data?.get(select.value);
      if (!item) return;
      // by its text first: +1 (US) and +1 (CA) share a value
      const options = [...phone.code.options];
      const option = options.find((o) => o.textContent === String(item[textKey] ?? ''))
        || options.find((o) => o.value === String(item[valueKey] ?? ''));
      if (!option || option.selected) return;
      option.selected = true;
      phone.code.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
}

/**
 * Empties a form back to its defaults (e.g. after a successful send): the authored defaults and
 * presets (such as the +1 (US) phone code), no errors.
 * @param {HTMLFormElement} form
 */
export function resetForm(form) {
  form.reset();
  form.querySelectorAll('.form-field').forEach((wrap) => {
    wrap.dispatchEvent(new Event('reset'));
    wrap.classList.remove('is-touched');
    setFieldError(wrap, '');
  });
}

/**
 * Checks every field (on submit) and shows all errors; moves focus to the first invalid field.
 * @param {HTMLFormElement} form
 * @returns {HTMLElement[]} The invalid fields
 */
export function validateForm(form) {
  const invalid = [...form.querySelectorAll('.form-field')].filter((wrap) => {
    wrap.classList.add('is-touched');
    return !validateField(wrap);
  });
  if (invalid.length) {
    const state = fields.get(invalid[0]);
    const target = (state.def.type === 'phone' && !state.code.value ? state.code : null)
      || state.picker?.trigger || state.controls[0];
    target?.focus();
  }
  return invalid;
}

/**
 * Converts a value to a number: as written, else its digits only ("+1-441" → 1441).
 * @param {string} value
 * @returns {number|null}
 */
function toNumber(value) {
  if (value === '') return null;
  const n = Number(value);
  if (Number.isFinite(n)) return n;
  const digits = String(value).replace(/\D/g, '');
  return digits ? Number(digits) : null;
}

/**
 * Converts a field value to its `value type`: string (default), number or boolean.
 * @param {*} value
 * @param {string} [type]
 * @returns {*}
 */
function convert(value, type) {
  if (type === 'number') return toNumber(value);
  if (type === 'boolean') return typeof value === 'boolean' ? value : /^(true|yes|1|on)$/i.test(value);
  return value;
}

/**
 * The form's values, keyed by each field's `key`, in each field's `value type`. A phone field
 * gives two keys (the number and its `prefix key`); fields with `send: no` are left out.
 * @param {HTMLFormElement} form
 * @returns {object}
 */
export function collectValues(form) {
  const values = {};
  form.querySelectorAll('.form-field').forEach((wrap) => {
    const state = fields.get(wrap);
    if (!state) return;
    const { def } = state;
    if (/^(no|false)$/i.test(def.settings.get('send') || '')) return;
    const valueType = def.settings.get('value type');
    let value = valueOf(state);
    if (def.type === 'checkbox' && def.settings.has('value') && valueType !== 'boolean') {
      value = value ? def.settings.get('value') : '';
    }
    values[def.key] = convert(value, valueType);
    if (def.type === 'phone' && state.code) {
      values[state.code.name] = convert(state.code.value, def.settings.get('prefix type') || valueType);
    }
  });
  return values;
}

/**
 * A date field's calendar (a field with `picker`), e.g. to move its first day.
 * @param {HTMLElement} wrap The field
 * @returns {{update: Function, input: HTMLInputElement, trigger: HTMLButtonElement}|undefined}
 */
export function datePickerOf(wrap) {
  return fields.get(wrap)?.picker;
}

/**
 * The field elements of a form, by key (e.g. to show errors returned by an API).
 * @param {HTMLFormElement} form
 * @param {string} key
 * @returns {HTMLElement|null}
 */
export function fieldElement(form, key) {
  return form.querySelector(`.form-field[data-key="${CSS.escape(key)}"]`);
}

/* ---------------------------------------------------------------------------------------------
 * Form blocks: a form built from authored rows and a block's definition, and sent as JSON.
 * ------------------------------------------------------------------------------------------- */

const REQUIRED_WORDS = /^(yes|y|true|required|x|✓)$/i;

/**
 * The lines of an authored cell: its paragraphs or list items, or its text split at line breaks.
 * @param {Element} [cell]
 * @returns {string[]}
 */
function cellLines(cell) {
  if (!cell) return [];
  const copy = cell.cloneNode(true);
  copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  const parts = copy.querySelector('p, li') ? [...copy.querySelectorAll('p, li')] : [copy];
  return parts.flatMap((part) => part.textContent.split('\n')).map((line) => line.trim()).filter(Boolean);
}

/**
 * The nodes of a label cell, keeping its links (e.g. the Privacy Policy in a checkbox label).
 * @param {Element} cell
 * @returns {Node[]}
 */
function labelNodesOf(cell) {
  const paragraphs = cell.querySelectorAll('p');
  return [...(paragraphs.length === 1 ? paragraphs[0] : cell).childNodes];
}

/**
 * The address to post to: an endpoint name from scripts/endpoints.js (`signUp`), or a URL.
 * @param {string} action
 * @returns {URL|null}
 */
function actionUrl(action) {
  if (!action) return null;
  try {
    if (/^(https?:)?\//.test(action)) return new URL(action, window.location.href);
    return apiUrl(action);
  } catch {
    return null;
  }
}

/**
 * A page path in the visitor's language site: a page name without the language folder
 * (`sign-up-successful-page`) goes in the visitor's site folder (/zh-cn/… on a Chinese page, else
 * the default site's); /en-uk/… becomes /zh-cn/… on a Chinese page.
 * @param {string} path
 * @returns {string}
 */
function localPath(path) {
  const site = getSiteFolder() || DEFAULT_SITE;
  const url = new URL(/^(https?:)?\//.test(path) ? path : `/${site}/${path}`, window.location.href);
  const folder = getSiteFolder();
  const parts = url.pathname.split('/');
  if (url.origin === window.location.origin && folder && /^[a-z]{2}-[a-z]{2}$/.test(parts[1] || '')) {
    parts[1] = folder;
    url.pathname = parts.join('/');
  }
  return url.href;
}

let successDialogs = 0;

/**
 * The thank-you dialog after a successful send: "Thank You!" (in the page's language) over the
 * authored success message, its links kept (scripts/modal-dialog.js, loaded on first use). With
 * `options` (the definition's `successDialog` as an object): its own `title`, `static` (only its
 * close button closes it, as the source's data-bs-backdrop="static"), extra `styles` classes.
 * @param {HTMLFormElement} form
 * @param {Node[]} nodes The success row's message
 * @param {{title?: string, static?: boolean, styles?: string[]}} [options]
 */
async function showSuccessDialog(form, nodes, options = {}) {
  if (!form.dataset.successDialog) {
    successDialogs += 1;
    form.dataset.successDialog = `form-success-${successDialogs}`;
  }
  const { openModal } = await import('./modal-dialog.js');
  await openModal({
    key: form.dataset.successDialog,
    trigger: form.querySelector('button[type="submit"]'),
    content: () => {
      const title = el('h4');
      title.textContent = options.title || translate('formThankYou');
      const copies = nodes.map((node) => node.cloneNode(true));
      // a message written as plain text (no paragraph) goes in one
      let content = [title, ...copies];
      if (!copies.some((node) => node.nodeName === 'P')) {
        const text = el('p');
        text.append(...copies);
        content = [title, text];
      }
      // centred on the screen (styles/modal.css)
      content.styles = ['form-success', ...(options.styles || [])];
      if (options.static) content.static = true;
      return content;
    },
  });
}

/**
 * Shows field errors an API returned, by key: `{errors: {key: message}}` or
 * `{errors: [{field, message}]}`.
 * @param {HTMLFormElement} form
 * @param {object} data
 */
function showApiErrors(form, data) {
  const list = Array.isArray(data?.errors)
    ? data.errors.map((e) => [e.field || e.key, e.message])
    : Object.entries(data?.errors || {});
  list.forEach(([key, text]) => {
    const wrap = key && fieldElement(form, key);
    if (wrap && text) setFieldError(wrap, String(text));
  });
}

/**
 * The settings of one field: the block's definition (type, key, rules, limits…) with the authored
 * placeholder or options, required and error messages on top.
 * @param {object} field The block's definition of the field
 * @param {Element[]} cells The authored row: Field | Label | Placeholder | Required | Error
 * @returns {Map<string, *>}
 */
function fieldSettings(field, cells) {
  const settings = new Map(Object.entries(field.settings || {}).map(([k, v]) => [k, String(v)]));
  settings.set('key', field.key);
  const [, , placeholderCell, requiredCell, errorCell] = cells;
  const placeholder = cellLines(placeholderCell);
  if (field.type === 'select') {
    // dropdowns: the empty choice, then one option per line
    if (placeholder.length) settings.set('placeholder', placeholder[0]);
    if (placeholder.length > 1) settings.set('options', placeholder.slice(1));
  } else if (field.type === 'checkboxes') {
    // a group: one option per line
    settings.set('options', placeholder);
  } else if (field.type === 'stepper') {
    // a stepper: the unit after its number ("hours")
    if (placeholder.length) settings.set('unit', placeholder[0]);
  } else if (settings.has('suggestions')) {
    // a text field with suggestions: one per line (e.g. the airlines), no hint text
    settings.set('suggestions', placeholder);
  } else if (placeholder.length) {
    settings.set('placeholder', placeholder[0]);
  }
  const [emptyMessage, formatMessage] = cellLines(errorCell);
  const required = field.required || REQUIRED_WORDS.test(cellLines(requiredCell)[0] || '');
  if (required) settings.set('required', emptyMessage || '');
  if (formatMessage) settings.set(settings.has('match') ? 'match message' : 'message', formatMessage);
  return settings;
}

/**
 * Builds a form block's form: one authored row per field (Field | Label | Placeholder | Required |
 * Error), the field's name in the first cell, matched to the block's definition; one-cell rows are
 * text (before the first field, in `intro` when the definition asks for it); the rows `submit`,
 * `success` and `error` give the button text and the messages, and the row `captcha` (its Error
 * cell) the message when the captcha isn't ticked. On submit every field and the captcha are
 * checked; a valid form is posted as JSON to the definition's action and the visitor goes to its
 * redirect, or sees the success message, or the error at the top of the form.
 * @param {Element} block The block, its rows as authored
 * @param {object} definition The block's form:
 *   `fields` (by name: `{ type, key, required, settings, newColumn }`),
 *   `action`, `redirect` (a page name such as `sign-up-successful-page`, opened in the visitor's
 *   language site, or a path), `method`, `defaultWidth` ('full' or 'half'), `intro` (true: text
 *   rows before the first field go beside the form), `submit` (`{ classes, fullWidthMobile }`; its
 *   text is the authored `submit` row, else "Submit" in the visitor's language), `captcha` (true,
 *   or `{ key }` for the token's key in the data; default `h-captcha-response`), `datePicker`
 *   (`{ build, format }`: scripts/date-picker.js and the date's format, for date fields with
 *   `picker`), `onSubmit` (a function given the valid form's values and the form, instead of the
 *   action: it may answer a message to show, or a Promise of one), `payload` (a function given
 *   the values and the form, answering the request body to post instead of the values),
 *   `quietEmpty` (true: an empty field left shows no message until the submit), `successDialog`
 *   (true: after a successful send the form is emptied and the success message shows in a Thank
 *   You! dialog; or `{ title, static, styles }`: its own title, only its close button closing it,
 *   extra dialog classes)
 * @returns {{form: HTMLFormElement, intro: HTMLElement|null}}
 */
export function buildForm(block, definition) {
  const form = el('form', 'form-fields');
  form.autocomplete = 'off';
  const intro = definition.intro ? el('div', 'form-intro') : null;
  const texts = {};
  let buttonText = translate('formSubmit');

  [...block.children].forEach((row) => {
    const cells = [...row.children];
    if (!row.textContent.trim() && !row.querySelector('img, picture')) return;
    const name = cells[0]?.textContent.trim();
    const field = cells.length > 1 ? definition.fields[name] : null;
    if (!field) {
      if (cells.length > 1 && ['submit', 'success', 'error', 'captcha'].includes(name)) {
        const text = cells[name === 'captcha' ? 4 : 1]?.textContent.trim();
        if (name === 'submit' && text) buttonText = text;
        else if (text) texts[name] = text;
        // the success message's own nodes (its links kept), for a thank-you dialog
        if (name === 'success' && text) texts.successNodes = [...cells[1].childNodes];
        return;
      }
      // a line of text (a one-cell row, or a row with only its first cell filled)
      if (cells.slice(1).some((cell) => cell.textContent.trim())) return;
      const target = intro && !form.querySelector('.form-field') ? intro : el('div', 'form-content');
      target.append(...cells[0].childNodes);
      if (target !== intro) form.append(target);
      return;
    }
    const label = cells[1]?.textContent.trim();
    if (!label) return;
    const built = buildField({
      label,
      labelNodes: field.type === 'checkbox' ? labelNodesOf(cells[1]) : undefined,
      type: field.type,
      settings: fieldSettings(field, cells),
    }, { defaultWidth: definition.defaultWidth || 'full', datePicker: definition.datePicker });
    if (!built) return;
    if (field.newColumn) built.classList.add('new-column');
    form.append(built);
  });

  // the button
  const submit = el('div', 'form-submit');
  if (definition.submit?.fullWidthMobile) submit.classList.add('full-width-mobile');
  const button = el('button', ['button', ...(definition.submit?.classes || ['tertiary'])].join(' '));
  button.type = 'submit';
  button.textContent = buttonText;
  submit.append(button);

  // the form's message (e.g. the API's "An account with the given email already exists."),
  // announced, at the top of the form, with a button to close it
  const status = el('div', 'form-status');
  status.hidden = true;
  const statusText = el('p', 'form-status-text');
  statusText.setAttribute('role', 'alert');
  const statusClose = el('button', 'form-status-close');
  statusClose.type = 'button';
  statusClose.setAttribute('aria-label', translate('close'));
  status.append(statusText, statusClose);
  // the error count after a submit with errors, for screen readers
  const summary = el('p', 'visually-hidden');
  summary.setAttribute('aria-live', 'polite');
  form.prepend(status);
  form.append(summary, submit);
  // the captcha, before the button (it moves with it into the second column)
  const captcha = definition.captcha ? addCaptcha(form, { message: texts.captcha }) : null;
  if (captcha) submit.before(captcha.element);

  // a field with `newColumn`: the rows before it fill the first column, it and the rows after it
  // (and the button) the second, side by side from 768px
  const secondStart = form.querySelector(':scope > .new-column');
  if (secondStart) {
    const columns = [el('div', 'form-column'), el('div', 'form-column')];
    let column = 0;
    [...form.children].filter((child) => child !== status && child !== summary).forEach((child) => {
      if (child === secondStart) column = 1;
      columns[column].append(child);
    });
    form.classList.add('has-columns');
    summary.before(...columns);
  }

  const showStatus = (text) => {
    statusText.textContent = text;
    status.hidden = !text;
    if (text) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      status.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
    }
  };
  statusClose.addEventListener('click', () => {
    showStatus('');
    // focus moves on to the form, not back to the top of the page
    form.querySelector('input:not([type="hidden"]), select, textarea')?.focus();
  });

  let submitting = false;
  // the button stays disabled from the click until the answer (or a failed check) is in; a button
  // shown as an icon keeps its text as its name
  const setBusy = (busy, sending = false) => {
    submitting = busy;
    form.toggleAttribute('aria-busy', busy);
    button.disabled = busy;
    button.textContent = sending ? translate('formSending') : buttonText;
  };

  attachValidation(form, { quietEmpty: !!definition.quietEmpty });
  linkFields(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    // a second click (or Enter) while the first is still on its way does nothing
    if (submitting) return;
    setBusy(true);
    showStatus('');
    const invalid = validateForm(form);
    summary.textContent = invalid.length ? translate('formSummary', { n: invalid.length }) : '';
    if (invalid.length) {
      // validateForm has moved focus to the first invalid field
      setBusy(false);
      // the data layer's error: each field's message, as shown under it; and GA4's all_error, one
      // for each
      const messages = invalid.map((wrap) => fields.get(wrap).error.textContent);
      trackError(messages.map((errorMessage) => ({ errorMessage })));
      messages.forEach((errorMessage) => trackAllError(errorMessage));
      return;
    }

    const values = collectValues(form);
    if (captcha) {
      const token = captcha.check();
      if (!token) {
        setBusy(false);
        return;
      }
      values[definition.captcha.key || CAPTCHA_KEY] = token;
    }
    const before = new CustomEvent('forms:submit', { bubbles: true, cancelable: true, detail: { values, form } });
    // a block that takes the valid form itself (e.g. Checkout): its handler, nothing posted here;
    // a message it answers shows at the top of the form
    if (definition.onSubmit) {
      if (!form.dispatchEvent(before)) {
        setBusy(false);
        return;
      }
      setBusy(true, true);
      try {
        showStatus(await definition.onSubmit(values, form) || '');
      } catch {
        showStatus(texts.error || translate('formError'));
      } finally {
        setBusy(false);
      }
      return;
    }
    const url = actionUrl(definition.action);
    if (!form.dispatchEvent(before) || !url) {
      setBusy(false);
      if (!url) showStatus(texts.error || translate('formError'));
      return;
    }

    setBusy(true, true);
    try {
      const res = await fetch(url, {
        method: definition.method || 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        // the block's own request body from the values (`payload`), else the values as they are
        body: JSON.stringify(definition.payload ? definition.payload(values, form) : values),
      });
      let data = null;
      try {
        data = await res.json();
      } catch {
        // an empty or non-JSON answer
      }
      // a refusal: an HTTP error, `success: false`, or the API's own `serviceResponseCode` of 400
      // or more (it can answer 200 with a 400 inside, e.g. an email that is already registered)
      if (!res.ok || data?.success === false || Number(data?.serviceResponseCode) >= 400) {
        showApiErrors(form, data);
        // a captcha token works once
        captcha?.reset();
        // the ppg-app APIs' refusal: { error: { code, message, details: { downstreamMessage } } }
        const refusal = data?.error && typeof data.error === 'object' ? data.error : null;
        const errorMessage = data?.serviceResponseMsg || data?.message
          || refusal?.details?.downstreamMessage || refusal?.message
          || texts.error || translate('formError');
        showStatus(errorMessage);
        const code = Number(data?.serviceResponseCode) || res.status;
        form.dispatchEvent(new CustomEvent('forms:error', { bubbles: true, detail: { status: code, data, form } }));
        // the data layer's error, with the message shown
        trackError([
          {
            errorCode: String(code),
            errorMessage,
          },
        ]);
        // and GA4's all_error, with the API's own code when it gives one
        trackAllError(errorMessage, data?.errorCode || data?.serviceResponseCode
          || refusal?.details?.downstreamCode || refusal?.code || '');
        return;
      }
      form.dispatchEvent(new CustomEvent('forms:success', { bubbles: true, detail: { data, values, form } }));
      // sent: the form is emptied and its button back to normal (also when the visitor comes back);
      // a field still focused leaves first, so it isn't checked again once empty
      if (form.contains(document.activeElement)) document.activeElement.blur();
      resetForm(form);
      if (definition.redirect) {
        window.location.assign(localPath(definition.redirect));
        return;
      }
      // `successDialog`: the form stays (emptied, a fresh captcha) and a "Thank You!" dialog (or
      // the block's own, `successDialog` as an object) shows the success message
      if (definition.successDialog && texts.success) {
        captcha?.reset();
        const options = typeof definition.successDialog === 'object' ? definition.successDialog : {};
        showSuccessDialog(form, texts.successNodes, options);
        return;
      }
      if (texts.success) {
        const done = el('p', 'form-success');
        done.setAttribute('role', 'status');
        done.textContent = texts.success;
        form.replaceWith(done);
      }
    } catch {
      captcha?.reset();
      const errorMessage = translate('formNetworkError');
      showStatus(errorMessage);
      form.dispatchEvent(new CustomEvent('forms:error', { bubbles: true, detail: { status: 0, form } }));
      // the data layer's error: no answer; and GA4's all_error (no code)
      trackError([
        {
          errorCode: 'network',
          errorMessage,
        },
      ]);
      trackAllError(errorMessage);
    } finally {
      setBusy(false);
    }
  });

  return { form, intro: intro?.childNodes.length ? intro : null };
}

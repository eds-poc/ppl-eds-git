/**
 * The Property Filter block: lounges by Region, Country and City, as the source offer pages'
 * lounge widget (#offerLoungeBookingWidgetForm). The authored table: rows of name | codes,
 * `Region`, `Country`, `IATA` and `Property` (codes comma-separated), the property filter
 * service's payload (scripts/property-filter.js); the cards' `View button`;
 * and the block's texts, a row each (see TEXTS; a text left out isn't shown). The region tabs,
 * then Country and City (two selects and Search below 992px; a list of countries opening to their
 * cities from 992px), offer every region, country and city of the service's answer (region names
 * from scripts/regions.js), and the chosen city's lounges are shown; the first region, country
 * and city are chosen when the page opens, and the choice is kept in the page address
 * (?region=ep&country=it&city=fco).
 *
 * `Select Location` (Universal Editor's tag picker, the Find locations tags, lib/tags.mjs of the
 * find sync): any regions, countries, cities, airports and lounges, each tag named after its
 * location's ID; the block finds them in the language's find locations sheet (`id` column,
 * scripts/find-locations.js) and asks for their codes (a city: its airports'), then shows the
 * lounges of every one ticked (and of the Property row's codes). A tag the sheet hasn't (an
 * inactive or removed location, or one not synced yet) is left out, with a note on preview
 * pages. The sheet also names the regions, countries and cities (else the service does).
 * The Region, Country and IATA rows of older blocks are still read.
 *
 * Option `lounge-name-only` (Property Filter (lounge name only)), as the source's card and bank
 * pages (/en-uk/cmb): the same lounges, listed whole instead of chosen: "View lounges by region"
 * links, then per region its countries, per country its airports, and per airport an Accordion
 * block (option `lounges`) with an item per lounge, opening to its opening hours and location.
 * Its Country, IATA and Property rows also limit the lounges shown to theirs.
 */
import { buildBlock, decorateBlock, loadBlock } from '../../scripts/aem.js';
import { translate } from '../../scripts/i18n.js';
import {
  buildPropertyCard, loadPropertyCardStyles, readViewButton,
} from '../../scripts/property-card.js';
import { fetchFilteredProperties, hasFilters, readFilters } from '../../scripts/property-filter.js';
import {
  el, isPreview, propertyDetailUrl, toKey,
} from '../../scripts/properties.js';
import regionName, { REGION_ORDER } from '../../scripts/regions.js';
import { findLocationTree, findSheetPath, readFindLocations } from '../../scripts/find-locations.js';

// the address's parameters for the choice
const PARAMS = ['region', 'country', 'city'];

// the rows of codes: the payload's list each fills, and its row's name (names ignore capitals and
// spaces)
const CODE_ROWS = {
  region: 'Region',
  country: 'Country',
  iataCode: 'IATA',
  propertyCode: 'Property',
};

// the location tags' row (Universal Editor's `Select Location`, field `locations`)
const LOCATION_ROWS = ['Select Location', 'Locations'];

// the authored texts: the block's name for each, and its row's name (names ignore capitals and
// spaces). In `Status`, `{n}` is the number of lounges and `{city}` the city.
const TEXTS = {
  regions: 'Regions label',
  country: 'Country placeholder',
  city: 'City placeholder',
  search: 'Search label',
  countries: 'Countries label',
  services: 'Services label',
  status: 'Status',
  hours: 'Hours label',
  location: 'Location label',
  updated: 'Updated',
};
// the texts each layout uses (the lounge-name-only layout's `Regions label` is its region links'
// label; its `Updated`, e.g. "Last updated: 03 Jul 2026", shows under them, and is optional)
const LIST_TEXTS = ['regions', 'hours', 'location'];
const FILTER_TEXTS = Object.keys(TEXTS)
  .filter((key) => !['hours', 'location', 'updated'].includes(key));

// the option for the lounge-name-only layout
const LIST_OPTION = 'lounge-name-only';
// the settings rows (not texts): the cards' View button, and (Universal Editor, where the label
// and the link are two fields) the page it opens
const SETTINGS = { view: 'View button', link: 'View link' };

// the loading skeleton: how many of each part it outlines, and a card's lines, top to bottom
const SKELETON = {
  regions: 2, selects: 2, countries: 6, services: 3, cards: 2,
};
const SKELETON_CARD = ['badge', 'name', 'line', 'line', 'tags', 'price'];

// what a code looks like, per list (the others are left out, with a note on preview pages), and
// the list's name in the notes
const CODE = {
  region: [/^[A-Z]{2}$/, 'a region'],
  country: [/^[A-Z]{2}$/, 'a country'],
  // (airports have 3 letters, railway stations 4: HKKW)
  iataCode: [/^[A-Z0-9]{3,4}$/, 'an IATA'],
  propertyCode: [/^[A-Z0-9_-]+$/, 'a property'],
};

let blockCount = 0;

/**
 * Authored text, trimmed, its runs of spaces made one.
 * @param {*} value
 * @returns {string}
 */
function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * A cell's text with its lines (paragraphs, list items, line breaks) as commas.
 * @param {HTMLElement} cell
 * @returns {string}
 */
function cellText(cell) {
  const copy = cell.cloneNode(true);
  copy.querySelectorAll('br').forEach((br) => br.replaceWith(','));
  copy.querySelectorAll('p, li').forEach((line) => line.append(','));
  return copy.textContent;
}

/**
 * The View button's cell: the authored one (a link, or a label), or, when the label is plain text
 * and a `View link` row gives the page (as the Universal Editor's two fields do), a link to that
 * page with the label as its text.
 * @param {HTMLElement|undefined} label The `View button` cell
 * @param {HTMLElement|undefined} page The `View link` cell
 * @returns {HTMLElement|undefined}
 */
function viewCell(label, page) {
  if (!label || !page || label.querySelector('a[href]')) return label;
  const href = page.querySelector('a[href]')?.getAttribute('href') || clean(page.textContent);
  const text = clean(label.textContent);
  if (!href || !text) return label;
  const cell = document.createElement('div');
  const link = document.createElement('a');
  link.href = href;
  link.textContent = text;
  cell.append(link);
  return cell;
}

/**
 * Names an element for screen readers, when the text is authored.
 * @param {HTMLElement} element
 * @param {string} text
 */
function setLabel(element, text) {
  if (text) element.setAttribute('aria-label', text);
}

/**
 * The location IDs of `Select Location`'s tags: each tag's last part, as the find sync names the
 * tags (`find-locations:<region id>/<country id>/<city id>` → the city's ID); tags are separated
 * by commas, spaces or lines.
 * @param {string} value
 * @returns {string[]}
 */
export function locationIds(value) {
  return [...new Set(String(value ?? '').split(/[,;\s]+/)
    .map((tag) => tag.split(/[:/]/).pop().toLowerCase().replace(/[^a-z0-9-]/g, ''))
    .filter(Boolean))];
}

/**
 * The codes of the locations ticked, from the find locations sheet's rows: a region's and a
 * country's code, a city's airports' IATA codes, an airport's IATA code, a lounge's property code.
 * @param {string[]} ids From locationIds
 * @param {Object<string, string>[]} rows The sheet's rows (scripts/find-locations.js)
 * @returns {{codes: {region: string[], country: string[], iataCode: string[],
 *   propertyCode: string[]}, missing: string[], empty: string[]}} missing: IDs not in the
 *   sheet; empty: locations found without a code (e.g. a city with no airport shown)
 */
export function pickLocations(ids, rows) {
  const codes = {
    region: [], country: [], iataCode: [], propertyCode: [],
  };
  const missing = [];
  const empty = [];
  if (!ids.length) return { codes, missing, empty };
  const byId = new Map(rows.filter((r) => r.id).map((r) => [String(r.id).trim().toLowerCase(), r]));
  const add = (list, value) => {
    const code = clean(value).toUpperCase();
    if (code && !codes[list].includes(code)) codes[list].push(code);
    return Boolean(code);
  };
  ids.forEach((id) => {
    const row = byId.get(id);
    if (!row) {
      missing.push(id);
      return;
    }
    let found;
    if (row.type === 'region') found = add('region', row.code);
    else if (row.type === 'country') found = add('country', row.code);
    else if (row.type === 'airport') found = add('iataCode', row.iataCode);
    else if (row.type === 'lounge') found = add('propertyCode', row.propertyCode);
    else if (row.type === 'city') {
      found = rows.filter((r) => r.type === 'airport' && r.parent === row.path)
        .map((r) => add('iataCode', r.iataCode)).some(Boolean);
    }
    if (!found) empty.push(row.name || id);
  });
  return { codes, missing, empty };
}

/**
 * The names the find locations sheet gives, in the page's language: regions and countries by
 * code, cities by their airports' IATA codes; and the regions' order (the sheet's).
 * @param {Object<string, string>[]} rows
 * @returns {{region: Map<string, string>, country: Map<string, string>,
 *   city: Map<string, string>, regionOrder: string[]}}
 */
function sheetNames(rows) {
  const byPath = new Map(rows.map((r) => [r.path, r]));
  const names = {
    region: new Map(), country: new Map(), city: new Map(), regionOrder: [],
  };
  rows.forEach((row) => {
    const name = clean(row.name);
    const code = clean(row.code).toUpperCase();
    if (!name) return;
    if (row.type === 'region' && code) names.region.set(code, name);
    else if (row.type === 'country' && code && !names.country.has(code)) names.country.set(code, name);
    else if (row.type === 'airport' && row.iataCode) {
      const city = byPath.get(row.parent);
      if (city?.type === 'city' && clean(city.name)) {
        names.city.set(clean(row.iataCode).toUpperCase(), clean(city.name));
      }
    }
  });
  names.regionOrder = findLocationTree(rows, 1)
    .map((r) => clean(r.code).toUpperCase()).filter(Boolean);
  return names;
}

/**
 * The lounges of the locations ticked: those in any of the lists (the service answers whole
 * regions or countries for some codes, so its answer is wider than the choice).
 * @param {Object[]} properties
 * @param {{region: string[], country: string[], iataCode: string[], propertyCode: string[]}} lists
 * @returns {Object[]}
 */
function pickedProperties(properties, lists) {
  return properties.filter((p) => lists.region.includes(p.region)
    || lists.country.includes(p.country) || lists.iataCode.includes(p.iata)
    || lists.propertyCode.includes(p.code));
}

/**
 * The authored settings, rows of name | value (names ignore capitals and spaces):
 * - `filters`: the property filter service's payload (see scripts/property-filter.js
 *   readFilters), from the rows of codes (CODE_ROWS): a list of codes each;
 * - `locations`: the IDs of the locations ticked in `Select Location` (see locationIds);
 * - `view`: the cards' View button (`View button`: a link to the lounge page, its text the label,
 *   or plain text for the language folder's lounge page), or null for none;
 * - `text`: an authored text by its TEXTS key, `{placeholders}` filled in; '' when not authored;
 * - `notes`: what couldn't be used (codes that don't look like codes, rows not found or not
 *   known), for preview pages.
 * @param {HTMLElement} block
 * @returns {{filters: Object<string, string[]>, locations: string[], view: Object|null,
 *   text: function(string, Object=): string, notes: string[]}}
 */
export function readSettings(block) {
  const rows = [...block.children].map((row) => [...row.children]);
  const cell = (name) => rows.find((cells) => cells.length >= 2
    && toKey(cells[0].textContent) === toKey(name))?.[1];
  const notes = [];

  const lists = Object.fromEntries(Object.entries(CODE_ROWS).map(([list, name]) => {
    const value = cell(name);
    if (!value) return [list, []];
    // codes separated by commas, semicolons, spaces or lines
    const codes = readFilters({ [list]: cellText(value).split(/[,;\s]+/) })[list];
    const [pattern, what] = CODE[list];
    const wrong = codes.filter((code) => !pattern.test(code));
    if (wrong.length) notes.push(`${name}: "${wrong.join('", "')}" left out (not ${what} code)`);
    return [list, codes.filter((code) => pattern.test(code))];
  }));
  const filters = readFilters(lists);
  const locationCell = LOCATION_ROWS.map(cell).find(Boolean);
  const locations = locationCell ? locationIds(cellText(locationCell)) : [];
  if (!hasFilters(filters) && !locations.length) {
    notes.push(`no ${LOCATION_ROWS[0]} and no ${Object.values(CODE_ROWS).join(', ')} codes: at least one is needed`);
  }

  const texts = Object.fromEntries(Object.entries(TEXTS)
    .map(([key, name]) => [key, clean(cell(name)?.textContent)]));
  // a row name mistyped leaves its text out without a word: say so on preview pages
  const known = [...LOCATION_ROWS, ...Object.values(CODE_ROWS), ...Object.values(TEXTS),
    ...Object.values(SETTINGS)]
    .map(toKey);
  const used = block.classList.contains(LIST_OPTION) ? LIST_TEXTS : FILTER_TEXTS;
  const missing = used.filter((key) => !texts[key]).map((key) => TEXTS[key]);
  const unknown = rows.filter((cells) => cells.length >= 2)
    .map((cells) => clean(cells[0].textContent))
    .filter((name) => name && !known.includes(toKey(name)));
  if (missing.length || unknown.length) {
    notes.push(`rows not found (their texts aren't shown): ${missing.join(', ') || 'none'}; rows not known: ${unknown.join(', ') || 'none'}`);
  }

  const view = viewCell(cell(SETTINGS.view), cell(SETTINGS.link));
  return {
    filters,
    locations,
    view: view ? readViewButton(view, 'property-filter') : null,
    text: (key, values = {}) => (texts[key] || '')
      .replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all),
    notes,
  };
}

/**
 * What can be chosen: the regions, countries and cities of the lounges, each city with its
 * airports' codes and its lounges, all as the property filter service places them: the region by
 * its code (named by the site's translations, `region<CODE>`, else the code), the country by its
 * code and name, the city by its code (the same for a city's airports: GBLHR for Heathrow and
 * Gatwick) and name. Regions are in the authored Region row's order (the others after),
 * countries and cities by name; a city's airports start with the one its code is named after
 * (London: LHR / LGW), then by code.
 * Names from the find locations sheet come first (see sheetNames).
 * @param {Object[]} properties The lounges (scripts/property-filter.js)
 * @param {string[]} regionOrder The authored region codes
 * @param {Object} [names] From sheetNames
 * @returns {Object[]} regions: {code, name, countries: {code, name, cities: {key, name, codes,
 *   label, properties}[]}[]}
 */
function readChoices(properties, regionOrder = [], names = null) {
  const regions = new Map();
  properties.forEach((property) => {
    const { region: regionCode, country: countryCode } = property;
    if (!regionCode || !countryCode) return;
    const cityKey = property.cityCode || `${countryCode}-${toKey(property.city || property.iata)}`;
    if (!regions.has(regionCode)) {
      regions.set(regionCode, {
        code: regionCode,
        name: names?.region.get(regionCode) || regionName(regionCode) || regionCode,
        countries: new Map(),
      });
    }
    const region = regions.get(regionCode);
    if (!region.countries.has(countryCode)) {
      region.countries.set(countryCode, {
        code: countryCode,
        name: names?.country.get(countryCode) || property.countryName || countryCode,
        cities: new Map(),
      });
    }
    const country = region.countries.get(countryCode);
    if (!country.cities.has(cityKey)) {
      country.cities.set(cityKey, {
        key: cityKey,
        name: names?.city.get(property.iata) || property.city || property.iata,
        codes: [],
        properties: [],
      });
    }
    const city = country.cities.get(cityKey);
    city.properties.push(property);
    if (property.iata && !city.codes.includes(property.iata)) city.codes.push(property.iata);
  });

  const byName = (a, b) => a.name.localeCompare(b.name, document.documentElement.lang || undefined);
  // (a region not in the authored order goes after those that are)
  const rank = (code) => {
    const at = regionOrder.indexOf(code);
    return at < 0 ? regionOrder.length : at;
  };
  return [...regions.values()]
    .map((region) => ({
      ...region,
      countries: [...region.countries.values()].map((country) => ({
        ...country,
        cities: [...country.cities.values()].map((city) => {
          // (the airport the city's code is named after first: GBLHR, LHR)
          const main = (code) => (city.key.endsWith(code) ? 0 : 1);
          city.codes.sort((a, b) => main(a) - main(b) || a.localeCompare(b));
          const label = city.codes.length ? `${city.name} (${city.codes.join(' / ')})` : city.name;
          return { ...city, label };
        }).sort(byName),
      })).sort(byName),
    }))
    .sort((a, b) => rank(a.code) - rank(b.code) || byName(a, b));
}

/**
 * The choice in the page address (?region=ep&country=it&city=fco: the city by one of its airport
 * codes), else the first region, its first country and that country's first city; a code that
 * isn't offered gives the first of its level.
 * @param {Object[]} regions
 * @returns {{region: Object, country: Object, city: Object}}
 */
function readChoice(regions) {
  const params = new URLSearchParams(window.location.search);
  const want = (name) => (params.get(name) || '').trim().toUpperCase();
  const region = regions.find((r) => r.code === want('region')) || regions[0];
  const country = region.countries.find((c) => c.code === want('country')) || region.countries[0];
  const city = country.cities.find((c) => c.codes.includes(want('city'))) || country.cities[0];
  return { region, country, city };
}

/**
 * Puts the choice in the page address, without a new history entry.
 * @param {{region: Object, country: Object, city: Object}} choice
 */
function writeChoice({ region, country, city }) {
  const url = new URL(window.location.href);
  const values = [region.code, country.code, city.codes[0] || toKey(city.name)];
  PARAMS.forEach((name, i) => url.searchParams.set(name, values[i].toLowerCase()));
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
}

/**
 * The region tabs: a tablist (the arrows, Home and End move between them, choosing).
 * @param {Object[]} regions
 * @param {string} prefix
 * @param {string} label The tabs' name for screen readers (authored)
 * @param {function(Object): void} onChoose Called with the region chosen
 * @returns {{element: HTMLElement, show: function(Object): void}}
 */
function buildRegionTabs(regions, prefix, label, onChoose) {
  const list = el('div', 'property-filter-regions');
  list.setAttribute('role', 'tablist');
  setLabel(list, label);
  const tabs = regions.map((region) => {
    const tab = el('button', 'property-filter-region', region.name);
    tab.type = 'button';
    tab.id = `${prefix}-region-${toKey(region.code)}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', `${prefix}-panel`);
    tab.addEventListener('click', () => {
      if (tab.getAttribute('aria-selected') !== 'true') onChoose(region);
    });
    list.append(tab);
    return tab;
  });
  list.addEventListener('keydown', (e) => {
    const index = tabs.indexOf(document.activeElement);
    const moves = {
      ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1,
    };
    if (index < 0 || !(e.key in moves)) return;
    e.preventDefault();
    const next = (moves[e.key] + tabs.length) % tabs.length;
    tabs[next].focus();
    if (tabs[next].getAttribute('aria-selected') !== 'true') onChoose(regions[next]);
  });
  const show = (region) => tabs.forEach((tab, i) => {
    const selected = regions[i] === region;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  return { element: list, show };
}

/**
 * Below 992px: the Country and City selects and Search, as the source's. Choosing a country
 * offers its cities ("Select City" first); Search shows the chosen city (the country's first when
 * none is chosen).
 * @param {string} prefix
 * @param {function(string): string} text The authored texts (country, city, search)
 * @param {function(Object, Object|null): void} onSearch Called with the country and city
 * @returns {{element: HTMLElement, show: function(Object): void}}
 */
function buildSelects(prefix, text, onSearch) {
  const form = el('form', 'property-filter-selects');
  const select = (name) => {
    const control = el('select', `property-filter-select property-filter-select-${name}`);
    control.id = `${prefix}-${name}`;
    setLabel(control, text(name));
    return control;
  };
  const countrySelect = select('country');
  const citySelect = select('city');
  const search = el('button', 'property-filter-search');
  search.type = 'submit';
  setLabel(search, text('search'));
  const icon = el('span', 'property-filter-search-icon');
  icon.setAttribute('aria-hidden', 'true');
  search.append(icon);
  form.append(countrySelect, citySelect, search);
  let region = null;
  const option = (value, label, selected = false) => {
    const o = el('option', '', label);
    o.value = value;
    o.selected = selected;
    return o;
  };
  // the first option, "Select Country" / "Select City", when authored
  const placeholder = (name) => (text(name) ? [option('', text(name))] : []);
  const fillCities = (country, city = null) => {
    citySelect.replaceChildren(...placeholder('city'), ...(country?.cities || [])
      .map((c) => option(c.key, c.label, c === city)));
  };
  countrySelect.addEventListener('change', () => {
    fillCities(region.countries.find((c) => c.code === countrySelect.value) || null);
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const country = region.countries.find((c) => c.code === countrySelect.value);
    if (!country) return;
    onSearch(country, country.cities.find((c) => c.key === citySelect.value) || null);
  });
  const show = (choice) => {
    ({ region } = choice);
    countrySelect.replaceChildren(...placeholder('country'), ...region.countries
      .map((c) => option(c.code, c.name, c === choice.country)));
    fillCities(choice.country, choice.city);
  };
  return { element: form, show };
}

/**
 * From 992px: the region's countries, each opening to its cities; choosing a city shows it. The
 * list is built once per region: a choice in the same region only opens the chosen city's country
 * and marks the city, so the countries the visitor opened stay open and focus stays put.
 * @param {string} prefix
 * @param {string} label The list's name for screen readers (authored)
 * @param {function(Object, Object): void} onChoose Called with the country and city
 * @returns {{element: HTMLElement, show: function(Object): void}}
 */
function buildCountryList(prefix, label, onChoose) {
  const nav = el('nav', 'property-filter-countries');
  setLabel(nav, label);
  let region = null;
  let items = [];
  const expand = (item, open) => {
    item.toggle.setAttribute('aria-expanded', String(open));
    item.cities.hidden = !open;
  };
  const build = (country) => {
    const element = el('div', 'property-filter-country');
    const heading = el('h2', 'property-filter-country-title');
    const toggle = el('button', 'property-filter-country-toggle', country.name);
    toggle.type = 'button';
    const listId = `${prefix}-cities-${toKey(country.code)}`;
    toggle.setAttribute('aria-controls', listId);
    heading.append(toggle);
    const cities = el('ul', 'property-filter-cities');
    cities.id = listId;
    const links = country.cities.map((city) => {
      const li = el('li');
      const button = el('button', 'property-filter-city-link', city.label);
      button.type = 'button';
      button.addEventListener('click', () => onChoose(country, city));
      li.append(button);
      cities.append(li);
      return { city, button };
    });
    element.append(heading, cities);
    const item = {
      country, element, toggle, cities, links,
    };
    toggle.addEventListener('click', () => expand(item, toggle.getAttribute('aria-expanded') !== 'true'));
    return item;
  };
  const show = (choice) => {
    if (choice.region !== region) {
      ({ region } = choice);
      items = region.countries.map(build);
      nav.replaceChildren(...items.map((item) => item.element));
      items.forEach((item) => expand(item, false));
    }
    const chosen = items.find((item) => item.country === choice.country);
    if (chosen) expand(chosen, true);
    items.forEach((item) => item.links.forEach(({ city, button }) => {
      if (city === choice.city) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }));
  };
  return { element: nav, show };
}

/**
 * An airport's service tabs, as the source's: All, then each service its lounges offer, by the
 * service's type (servicetype: LOUNGE, SHOWER, NAPROOM) and named as the service names it in the
 * page's language (serviceDisplayName), in the order the lounges list them. Toggle buttons, the
 * chosen one pressed, showing only the cards whose lounge offers it. None when the lounges offer
 * no service.
 * @param {{property: Object, card: HTMLElement}[]} cards The airport's lounges and their cards
 * @param {string} groupLabel The tabs' name for screen readers (authored)
 * @returns {HTMLElement|null}
 */
function buildServiceTabs(cards, groupLabel) {
  const tabs = [];
  cards.forEach(({ property }) => property.services.forEach(({ key, label }) => {
    if (!tabs.some((tab) => tab.key === key)) tabs.push({ key, name: label });
  }));
  if (!tabs.length) return null;
  const offers = (property, key) => property.services.some((service) => service.key === key);
  const group = el('div', 'property-filter-services');
  group.setAttribute('role', 'group');
  setLabel(group, groupLabel);
  const buttons = [{ key: '', name: translate('propertyAll') }, ...tabs].map(({ key, name }) => {
    const button = el('button', 'property-filter-service', name);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(!key));
    button.addEventListener('click', () => {
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      cards.forEach(({ property, card }) => { card.hidden = !!key && !offers(property, key); });
    });
    return button;
  });
  group.append(...buttons);
  return group;
}

/**
 * The chosen city's lounges, by airport: its name and code, its service tabs, then
 * its cards (the shared cards, with the authored View button).
 * @param {HTMLElement} listing
 * @param {Object} city
 * @param {{view: Object|null, text: function(string): string}} settings
 * @param {string} prefix
 * @returns {string[]} The lounges' property codes, in the order shown (for the Kwanko tag)
 */
function renderListing(listing, city, { view, text }, prefix) {
  const codes = [];
  const airports = new Map();
  city.properties.forEach((p) => {
    const key = p.location.key || p.iata;
    if (!airports.has(key)) airports.set(key, { heading: p.location.heading, items: [] });
    airports.get(key).items.push(p);
  });
  let n = 0;
  listing.replaceChildren(...[...airports.values()].map((airport) => {
    const group = el('section', 'property-filter-airport');
    if (airport.heading) group.append(el('h2', 'property-filter-airport-title', airport.heading));
    const list = el('ul', 'property-filter-cards');
    const cards = airport.items
      .sort((a, b) => a.seq - b.seq || a.name.localeCompare(b.name))
      .map((property) => {
        const card = buildPropertyCard(property, {
          id: `${prefix}-card-${n}`, eager: n === 0, view, rank: n + 1,
        });
        n += 1;
        codes.push(property.code);
        return { property, card };
      });
    list.append(...cards.map(({ card }) => card));
    const tabs = buildServiceTabs(cards, text('services'));
    if (tabs) group.append(tabs);
    group.append(list);
    return group;
  }));
  return codes;
}

/**
 * The Kwanko listing tag for the lounges shown (scripts/kwanko.js: it waits for Kwanko UniJS,
 * which loads with the other tags).
 * @param {string[]} codes The property codes, in the order shown
 */
function tagListing(codes) {
  import('../../scripts/kwanko.js').then(({ listingTag }) => listingTag(codes));
}

/**
 * A message instead of the filters and lounges (nothing to show, or the lounges didn't load), with
 * Try again for a failure.
 * @param {HTMLElement} block
 * @param {string} text
 * @param {function(): void} [retry]
 */
function showMessage(block, text, retry) {
  const box = el('div', 'property-filter-message');
  box.setAttribute('role', 'status');
  box.append(el('p', '', text));
  if (retry) {
    const button = el('button', 'button', translate('propertyRetry'));
    button.type = 'button';
    button.addEventListener('click', retry);
    box.append(button);
  }
  block.replaceChildren(box);
}

/**
 * While the lounges load: a shimmering outline of the filters and two cards, in the block's own
 * layout (the selects below 992px, the countries beside the cards from 992px), so the page keeps
 * its shape and the filters take its place without a jump. Hidden from screen readers, which
 * hear the loading message instead.
 * @returns {HTMLElement[]}
 */
function buildSkeleton() {
  const bones = (n, kind, tag = 'span') => Array.from({ length: n }, () => el(tag, `property-filter-bone property-filter-bone-${kind}`));
  const outline = el('div', 'property-filter-skeleton');
  outline.setAttribute('aria-hidden', 'true');
  const regions = el('div', 'property-filter-regions');
  regions.append(...bones(SKELETON.regions, 'region'));
  const selects = el('div', 'property-filter-selects');
  selects.append(...bones(SKELETON.selects, 'select'), ...bones(1, 'search'));
  const countries = el('div', 'property-filter-countries');
  countries.append(...bones(SKELETON.countries, 'country'));
  const listing = el('div', 'property-filter-listing');
  const services = el('div', 'property-filter-services');
  services.append(...bones(SKELETON.services, 'service'));
  const cards = Array.from({ length: SKELETON.cards }, () => {
    const card = el('div', 'property-filter-skeleton-card');
    const body = el('div', 'property-filter-skeleton-body');
    body.append(...SKELETON_CARD.map((kind) => bones(1, kind)[0]));
    card.append(bones(1, 'photo', 'div')[0], body);
    return card;
  });
  listing.append(...bones(1, 'title'), services, ...cards);
  const layout = el('div', 'property-filter-layout');
  layout.append(countries, listing);
  outline.append(regions, selects, layout);
  return [outline, el('p', 'visually-hidden', translate('propertyLoading'))];
}

/* ---------- option lounge-name-only: every lounge, by region, country and airport ---------- */

/**
 * The lounges the lounge-name-only layout shows: the service's answer, limited to the authored
 * Country, IATA and Property codes (a row left out or empty limits nothing). The service answers
 * whole regions for a Region or Country row, so a card's list of lounges is its Property row.
 * @param {Object[]} properties
 * @param {{country: string[], iataCode: string[], propertyCode: string[]}} filters
 * @returns {Object[]}
 */
function narrowProperties(properties, { country, iataCode, propertyCode }) {
  const keep = (list, value) => !list.length || list.includes(value);
  return properties.filter((p) => keep(country, p.country) && keep(iataCode, p.iata)
    && keep(propertyCode, p.code));
}

/**
 * The lounge-name-only layout's tree: regions (in the authored Region row's order, else the
 * site's: CH, AS, EP, AP, IM), each named as the service names it (else the site's name); their
 * countries by name; per country its airports by name (a city's airports apart: LHR and LGW),
 * each with its heading (`Hong Kong International Airport (HKG)`) and its lounges in the
 * service's order, then by name.
 * @param {Object[]} properties
 * @param {string[]} regionOrder The authored region codes
 * @param {Object} [names] From sheetNames (its region names come first)
 * @returns {{code: string, name: string, countries: {code: string, name: string,
 *   airports: {key: string, heading: string, lounges: Object[]}[]}[]}[]}
 */
function readTree(properties, regionOrder, names = null) {
  const lang = document.documentElement.lang || undefined;
  const byText = (a, b) => a.localeCompare(b, lang);
  return readChoices(properties, regionOrder.length ? regionOrder : REGION_ORDER, names)
    .map((region) => ({
      code: region.code,
      name: names?.region.get(region.code)
        || region.countries[0]?.cities[0]?.properties[0]?.regionName || region.name,
      countries: region.countries.map((country) => {
        const airports = new Map();
        country.cities.flatMap((city) => city.properties).forEach((p) => {
          const key = p.location.key || p.iata;
          if (!airports.has(key)) {
            const heading = p.location.heading || p.location.name || p.iata;
            airports.set(key, { key, heading, lounges: [] });
          }
          airports.get(key).lounges.push(p);
        });
        return {
          code: country.code,
          name: country.name,
          airports: [...airports.values()]
            .map((airport) => ({
              ...airport,
              lounges: airport.lounges.sort((a, b) => a.seq - b.seq || byText(a.name, b.name)),
            }))
            .sort((a, b) => byText(a.heading, b.heading)),
        };
      }),
    }));
}

/**
 * An accordion item's content: the lounge's opening hours and location, each after its authored
 * label (`Hours label`, `Location label`), and the authored View button's link to its page.
 * @param {Object} property
 * @param {{view: Object|null, text: function(string): string}} settings
 * @returns {HTMLElement[]}
 */
function buildLoungeDetails(property, { view, text }) {
  const list = el('ul', 'property-filter-lounge-details');
  [['hours', property.hours], ['location', property.line]].forEach(([key, value]) => {
    if (!value) return;
    const line = el('li');
    const label = text(key);
    if (label) line.append(el('strong', '', label), ' ');
    line.append(value);
    list.append(line);
  });
  const nodes = list.children.length ? [list] : [];
  const href = view ? propertyDetailUrl(property.code, { ...view.params, base: view.base }) : '';
  if (href) {
    const link = el('a', 'property-filter-lounge-view', view.label);
    link.href = href;
    link.setAttribute('aria-label', `${view.label} ${property.name}`);
    const wrap = el('p');
    wrap.append(link);
    nodes.push(wrap);
  }
  return nodes;
}

/**
 * One airport's lounges as an Accordion block (option `lounges`): an item per lounge, its name
 * the question, its details the answer (blocks/accordion; each item opens on its own).
 * @param {{heading: string, lounges: Object[]}} airport
 * @param {Object} settings
 * @returns {{group: HTMLElement, accordion: HTMLElement}}
 */
function buildAirport(airport, settings) {
  const group = el('div', 'property-filter-list-airport');
  group.append(el('h4', 'property-filter-list-airport-title', airport.heading));
  const accordion = buildBlock('accordion', airport.lounges.map((property) => [
    el('p', '', property.name),
    { elems: buildLoungeDetails(property, settings) },
  ]));
  accordion.classList.add('lounges');
  const wrapper = el('div', 'property-filter-list-lounges');
  wrapper.append(accordion);
  group.append(wrapper);
  decorateBlock(accordion);
  return { group, accordion };
}

/**
 * A region link's click: scrolls smoothly to its region, as the source (Bootstrap's smooth
 * scrolling), at once when the visitor asks for reduced motion; the address gets the region's
 * fragment and the focus moves to its heading, as a link to it would. Other clicks (a new tab or
 * window) are the browser's.
 * @param {MouseEvent} event
 */
function scrollToRegion(event) {
  const link = event.target.closest('.property-filter-list-link');
  if (!link || event.defaultPrevented || event.button !== 0
    || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const region = document.getElementById(decodeURIComponent(link.hash.slice(1)));
  if (!region) return;
  event.preventDefault();
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  region.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  if (window.location.hash !== link.hash) window.history.pushState(null, '', link.hash);
  const heading = region.querySelector('.property-filter-list-region-title');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

/**
 * The lounge-name-only layout: the region links ("View lounges by region", `Regions label`) and the
 * authored `Updated` note, then per region (a panel, its links' target) its name, its countries
 * (two columns from 576px), and per country its airports, each with its lounges' Accordion.
 * @param {HTMLElement} block
 * @param {Object[]} tree See readTree
 * @param {Object} settings
 * @param {string} prefix
 */
async function renderTree(block, tree, settings, prefix) {
  const accordions = [];
  const label = settings.text('regions');
  const nav = el('nav', 'property-filter-list-links');
  if (label) {
    const title = el('p', 'property-filter-list-links-label', label);
    title.id = `${prefix}-links`;
    nav.setAttribute('aria-labelledby', title.id);
    nav.append(title);
  }
  const links = el('ul', 'property-filter-list-links-list');
  const regions = tree.map((region) => {
    const panel = el('section', 'property-filter-list-region');
    panel.id = `${prefix}-${toKey(region.code)}`;
    const heading = el('h2', 'property-filter-list-region-title', region.name);
    heading.id = `${panel.id}-title`;
    panel.setAttribute('aria-labelledby', heading.id);
    const countries = el('div', 'property-filter-list-countries');
    countries.append(...region.countries.map((country) => {
      const group = el('div', 'property-filter-list-country');
      group.append(el('h3', 'property-filter-list-country-title', country.name));
      country.airports.forEach((airport) => {
        const built = buildAirport(airport, settings);
        accordions.push(built.accordion);
        group.append(built.group);
      });
      return group;
    }));
    panel.append(heading, countries);
    const item = el('li');
    const link = el('a', 'property-filter-list-link', region.name);
    link.href = `#${panel.id}`;
    item.append(link);
    links.append(item);
    return panel;
  });
  nav.append(links);
  nav.addEventListener('click', scrollToRegion);
  const updated = settings.text('updated');
  const note = updated ? [el('p', 'property-filter-list-updated', updated)] : [];
  // (the Accordions decorate before they show, so the list doesn't change once shown)
  await Promise.all(accordions.map((accordion) => loadBlock(accordion)));
  block.replaceChildren(nav, ...note, ...regions);
}

/**
 * While the lounge-name-only layout loads: an outline of the region links and of a region's
 * panel (its title, a country, an airport and its lounges), hidden from screen readers (which
 * hear the loading message).
 * @returns {HTMLElement[]}
 */
function buildListSkeleton() {
  const bones = (n, kind) => Array.from({ length: n }, () => el('span', `property-filter-bone property-filter-bone-${kind}`));
  const outline = el('div', 'property-filter-skeleton');
  outline.setAttribute('aria-hidden', 'true');
  const links = el('div', 'property-filter-list-links-list');
  links.append(...bones(SKELETON.regions + 1, 'link'));
  const panel = el('div', 'property-filter-list-region');
  panel.append(...bones(1, 'title'), ...bones(1, 'country-title'), ...bones(1, 'airport-title'), ...bones(3, 'lounge'));
  outline.append(...bones(1, 'links-label'), links, panel);
  return [outline, el('p', 'visually-hidden', translate('propertyLoading'))];
}

/**
 * Loads the lounges (a skeleton meanwhile), then builds the filters and shows the chosen city's
 * lounges; a failure shows a message with Try again.
 * @param {HTMLElement} block
 * @param {Object} settings
 * @param {string} prefix
 */
async function load(block, settings, prefix) {
  const list = block.classList.contains(LIST_OPTION);
  block.setAttribute('aria-busy', 'true');
  block.replaceChildren(...(list ? buildListSkeleton() : buildSkeleton()));
  // (without their stylesheet the cards show unstyled, never the lounges unloaded; the accordion
  // list has no cards)
  const cardStyles = list ? null : loadPropertyCardStyles().catch((error) => {
    // eslint-disable-next-line no-console
    console.error('property-filter: the card styles did not load', error);
  });
  // the find locations sheet: the ticked locations' codes, and the places' names
  const rows = await readFindLocations();
  const picked = pickLocations(settings.locations, rows);
  if (isPreview()) {
    // eslint-disable-next-line no-console
    if (picked.missing.length) console.warn(`property-filter: ${LOCATION_ROWS[0]}: ${picked.missing.length} location(s) not in ${findSheetPath()} (inactive, removed or not synced yet), left out: ${picked.missing.join(', ')}`);
    // eslint-disable-next-line no-console
    if (picked.empty.length) console.warn(`property-filter: ${LOCATION_ROWS[0]}: no code for ${picked.empty.join(', ')}, left out`);
  }
  const payload = readFilters(Object.fromEntries(Object.entries(settings.filters)
    .map(([key, codes]) => [key, [...codes, ...picked.codes[key]]])));
  if (!hasFilters(payload)) {
    block.removeAttribute('aria-busy');
    showMessage(block, translate('propertyEmpty'));
    return;
  }
  const names = rows.length ? sheetNames(rows) : null;
  // the regions in the authored order, else the sheet's
  const regionOrder = payload.region.length ? payload.region : (names?.regionOrder || []);
  // with locations ticked, the lounges of any of them (and of the code rows); without, as before
  const narrow = settings.locations.length
    ? (properties) => pickedProperties(properties, payload) : null;
  let properties;
  try {
    [{ properties }] = await Promise.all([fetchFilteredProperties(payload), cardStyles]);
    if (narrow) properties = narrow(properties);
    if (list) {
      const shown = narrow ? properties : narrowProperties(properties, payload);
      const tree = readTree(shown, regionOrder, names);
      if (!tree.length) {
        showMessage(block, translate('propertyEmpty'));
        return;
      }
      await renderTree(block, tree, settings, prefix);
      // the Kwanko listing tag: every lounge listed, in the list's order
      tagListing(tree.flatMap((region) => region.countries)
        .flatMap((country) => country.airports)
        .flatMap((airport) => airport.lounges.map((lounge) => lounge.code)));
      return;
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`property-filter: the lounges didn't load (${error.kind || error.message})`, error);
    showMessage(block, translate('propertyError'), () => load(block, settings, prefix));
    return;
  } finally {
    block.removeAttribute('aria-busy');
  }
  const regions = readChoices(properties, regionOrder, names);
  if (!regions.length) {
    showMessage(block, translate('propertyEmpty'));
    return;
  }

  const panel = el('div', 'property-filter-panel');
  panel.id = `${prefix}-panel`;
  panel.setAttribute('role', 'tabpanel');
  const listing = el('div', 'property-filter-listing');
  // what the choice shows, said to screen readers (not the whole listing)
  const status = el('p', 'visually-hidden');
  status.setAttribute('role', 'status');
  let choice;
  // the Kwanko listing tag went out (once a page, for the lounges shown first)
  let tagged = false;
  // the filters (each calls apply, which shows the choice in all of them)
  const filters = {};
  const apply = (next) => {
    choice = next;
    filters.tabs.show(choice.region);
    panel.setAttribute('aria-labelledby', `${prefix}-region-${toKey(choice.region.code)}`);
    filters.selects.show(choice);
    filters.countries.show(choice);
    const codes = renderListing(listing, choice.city, settings, prefix);
    if (!tagged) {
      tagged = true;
      tagListing(codes);
    }
    status.textContent = settings.text('status', {
      n: choice.city.properties.length, city: choice.city.label,
    });
    writeChoice(choice);
    block.dataset.region = choice.region.code;
    block.dataset.city = choice.city.codes[0] || '';
  };
  filters.tabs = buildRegionTabs(regions, prefix, settings.text('regions'), (region) => apply({
    region, country: region.countries[0], city: region.countries[0].cities[0],
  }));
  filters.selects = buildSelects(prefix, settings.text, (country, city) => apply({
    region: choice.region, country, city: city || country.cities[0],
  }));
  filters.countries = buildCountryList(prefix, settings.text('countries'), (country, city) => apply({
    region: choice.region, country, city,
  }));
  const layout = el('div', 'property-filter-layout');
  layout.append(filters.countries.element, listing);
  panel.append(filters.selects.element, layout, status);
  block.replaceChildren(filters.tabs.element, panel);
  apply(readChoice(regions));
}

/**
 * Decorates the Property Filter block from its table (see readSettings). The lounges load in the
 * background: the page doesn't wait for them.
 * @param {HTMLElement} block
 */
export default function decorate(block) {
  const settings = readSettings(block);
  blockCount += 1;
  const prefix = `property-filter-${blockCount}`;
  block.replaceChildren();
  if (isPreview()) {
    // eslint-disable-next-line no-console
    settings.notes.forEach((note) => console.warn(`property-filter: ${note}`));
  }
  if (!hasFilters(settings.filters) && !settings.locations.length) {
    showMessage(block, translate('propertyEmpty'));
    return;
  }
  load(block, settings, prefix).catch((error) => {
    // eslint-disable-next-line no-console
    console.error('property-filter: could not show the lounges', error);
  });
}

/*
 * Seed data (seed/*.json) → fragments, as the Sites API creates them and as the build reads them:
 * one fragment per item in its region tree (location-* models), every language's text in that
 * language's fields. A seed item:
 *   { level, key, shared: { …Details tab fields }, text: { <seedKey>: { …its text } },
 *     active?: false, show?: { <seedKey>: false } }
 * `key` is the fragment's path below the find folder (folders, then the fragment name).
 * `seedKey` is a language's key in languages.json (`en`, `zh-cn` …). `active: false` hides the
 * item everywhere (Active); `show` hides it in those languages (their Show switch).
 */
import { fieldName, SHOW_FIELD } from './models.mjs';

// English: the language without a field suffix
const englishOf = (settings) => settings.languages.find((l) => !l.fields);

/**
 * The seed's items, all or one region's (`key` starts with the region's folder).
 * @param {{items: Object[]}} seed
 * @param {string} [region] e.g. china-regions
 * @returns {Object[]}
 */
export function seedItems(seed, region) {
  return region ? seed.items.filter((item) => item.key.startsWith(`${region}/`)) : seed.items;
}

/**
 * A fragment's field values: the shared ones, Active, and each language's text and Show.
 * @param {Object} item
 * @param {Object} settings languages.json
 * @returns {Object<string, *>}
 */
export function fragmentValues(item, settings) {
  const values = { ...item.shared, active: item.active !== false };
  settings.languages.forEach((language) => {
    const suffix = language.fields || '';
    Object.entries(item.text[language.seedKey] || {}).forEach(([name, value]) => {
      values[fieldName(name, suffix)] = value;
    });
    values[fieldName(SHOW_FIELD, suffix)] = item.show?.[language.seedKey] !== false;
  });
  return values;
}

/**
 * A fragment's title: English, like the folder titles (the translated names are in the language
 * tabs): the display name, else the SEO title, else the property code or the item's name.
 * @param {Object} item
 * @param {Object} settings languages.json
 * @returns {string}
 */
export function titleOf(item, settings) {
  const english = item.text[englishOf(settings).seedKey] || {};
  return english.displayName || english.seoTitle || item.shared.propertyCode || item.key.split('/').pop();
}

/**
 * The fragment path of each seed item below the find folder: its `key`, except where a folder
 * has that path (a country and its city both called `hong-kong`), when the name gets the level
 * added (`china-regions/hong-kong/hong-kong-country`). The build doesn't read fragment names.
 * @param {{items: Object[]}} seed
 * @returns {Map<Object, string>} item → path
 */
export function fragmentKeys(seed) {
  const folders = new Set();
  seed.items.forEach((item) => {
    const parts = item.key.split('/');
    for (let i = 1; i < parts.length; i += 1) folders.add(parts.slice(0, i).join('/'));
  });
  return new Map(seed.items.map((item) => [item, folders.has(item.key) ? `${item.key}-${item.level}` : item.key]));
}

/**
 * The fragments of a seed, as the build reads them (for a local run without Author).
 * @param {{items: Object[]}} seed
 * @param {{root: string, modelPrefix?: string, languages: Object[]}} settings
 * @param {{region?: string}} [options] one region only
 * @returns {{path: string, model: string, fields: Object}[]}
 */
export function seedFragments(seed, settings, { region = '' } = {}) {
  const keys = fragmentKeys(seed);
  const prefix = settings.modelPrefix || 'location-';
  return seedItems(seed, region).map((item) => ({
    path: `${settings.root}/${keys.get(item)}`, model: `${prefix}${item.level}`, fields: fragmentValues(item, settings),
  }));
}

/**
 * The Sites API request bodies to create a seed's fragments: folders first (parents before
 * children, English titles), then one fragment per item.
 * @param {{items: Object[]}} seed
 * @param {Object} settings languages.json
 * @param {Object<string, {id: string, fields: Object[]}>} models By level: the model's id and its
 *   field definitions (models.json, or as the API answers)
 * @param {{region?: string}} [options] one region only
 * @returns {{folders: {path: string, title: string}[], fragments: Object[]}}
 */
export function seedRequests(seed, settings, models, { region = '' } = {}) {
  const folders = new Map();
  const keys = fragmentKeys(seed);
  const items = seedItems(seed, region);
  const english = englishOf(settings).seedKey;
  items.forEach((item) => {
    // the folders on the way (a lounge's last folder is its airport's)
    const parts = item.key.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      const path = `${settings.root}/${parts.slice(0, i).join('/')}`;
      if (!folders.has(path)) folders.set(path, parts[i - 1]);
    }
  });
  items.forEach((item) => {
    const path = `${settings.root}/${item.key.split('/').slice(0, -1).join('/')}`;
    const title = item.text[english]?.displayName;
    if (item.level !== 'lounge' && folders.has(path) && title) folders.set(path, title);
  });
  const fragments = items.map((item) => {
    const model = models[item.level];
    const values = fragmentValues(item, settings);
    const parts = keys.get(item).split('/');
    return {
      title: titleOf(item, settings),
      name: parts.pop(),
      modelId: model.id,
      parentPath: `${settings.root}/${parts.join('/')}`.replace(/^\/content\/dam/, ''),
      fields: (model.fields || [])
        .filter((f) => values[f.name] !== undefined && values[f.name] !== '')
        .map((f) => ({ name: f.name, type: f.type, values: [values[f.name]] })),
    };
  });
  return {
    folders: [...folders.entries()]
      .sort(([a], [b]) => a.split('/').length - b.split('/').length || a.localeCompare(b))
      .map(([path, title]) => ({ path, title })),
    fragments,
  };
}

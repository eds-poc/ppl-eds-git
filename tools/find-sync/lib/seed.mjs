/*
 * Seed data (seed/*.json) → fragments, as the Sites API creates them and as the build reads them:
 * - `tabs`: one fragment per item in its region tree (location-* models), every language's text
 *   in that language's fields;
 * - otherwise the master and its language copies (find-* models).
 * A seed item:
 *   { level, key, shared: { …shared fields }, text: { <dam root>: { …its text } },
 *     active?: { <dam root>: false } }
 * `key` is the fragment's path below the tree (folders, then the fragment name). `active` of the
 * master's root hides the item everywhere; of another root, in that language.
 */
import { fieldName, SHOW_FIELD } from './models.mjs';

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
 * A tree fragment's field values: the shared ones, Active, and each language's text and Show.
 * @param {Object} item
 * @param {Object} settings languages.json
 * @returns {Object<string, *>}
 */
export function tabbedValues(item, settings) {
  const values = { ...item.shared, active: item.active?.[settings.master] ?? true };
  settings.languages.forEach((language) => {
    const isMaster = language.dam === settings.master;
    const suffix = language.fields || '';
    Object.entries(item.text[language.dam] || {}).forEach(([name, value]) => {
      values[fieldName(name, suffix)] = value;
    });
    values[fieldName(SHOW_FIELD, suffix)] = isMaster ? true : (item.active?.[language.dam] ?? true);
  });
  return values;
}

/**
 * The fragment path of each seed item below the language root: its `key`, except where a folder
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
 * @param {{root: string, master: string, languages: Object[]}} settings
 * @param {{tabs?: boolean, region?: string}} [options] tabs: region trees; region: one only
 * @returns {{path: string, model: string, fields: Object}[]}
 */
export function seedFragments(seed, settings, { tabs = false, region = '' } = {}) {
  const out = [];
  const keys = fragmentKeys(seed);
  const items = seedItems(seed, region);
  if (tabs) {
    const prefix = settings.modelPrefix || 'location-';
    return items.map((item) => ({
      path: `${settings.root}/${keys.get(item)}`, model: `${prefix}${item.level}`, fields: tabbedValues(item, settings),
    }));
  }
  items.forEach((item) => {
    settings.languages.forEach((language) => {
      const isMaster = language.dam === settings.master;
      const text = item.text[language.dam];
      if (!isMaster && !text) return;
      const fields = {
        ...(isMaster ? item.shared : {}),
        ...(text || {}),
        active: item.active?.[language.dam] ?? true,
      };
      out.push({ path: `${settings.root}/${language.dam}/${keys.get(item)}`, model: `find-${item.level}`, fields });
    });
  });
  return out;
}

/**
 * The Sites API request bodies to create a seed's fragments: folders first (parents before
 * children), then one fragment per item and language (with `tabs`: one per item).
 * @param {{items: Object[]}} seed
 * @param {Object} settings languages.json
 * @param {Object<string, {id: string, fields: Object[]}>} models By level: the model's id and its
 *   field definitions (models.json, or as the API answers)
 * @param {{tabs?: boolean, region?: string}} [options] tabs: region trees; region: one only
 * @returns {{folders: {path: string, title: string}[], fragments: Object[]}}
 */
export function seedRequests(seed, settings, models, { tabs = false, region = '' } = {}) {
  const folders = new Map();
  const fragments = [];
  const keys = fragmentKeys(seed);
  const items = seedItems(seed, region);
  // fragment titles: English (the master's) in every language, like the folder titles; the
  // translated names are in each copy's fields
  const titleOf = (item) => item.text[settings.master]?.displayName
    || item.text[settings.master]?.seoTitle || item.shared.propertyCode || item.key.split('/').pop();
  // the folders on the way to an item below a root (a lounge's last folder is its airport's)
  const addFolders = (root, item) => {
    const parts = item.key.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      const path = `${root}/${parts.slice(0, i).join('/')}`;
      if (!folders.has(path)) folders.set(path, parts[i - 1]);
    }
  };
  const request = (item, root, values) => {
    const model = models[item.level];
    const parts = keys.get(item).split('/');
    return {
      title: titleOf(item),
      name: parts.pop(),
      modelId: model.id,
      parentPath: `${root}/${parts.join('/')}`.replace(/^\/content\/dam/, ''),
      fields: (model.fields || [])
        .filter((f) => values[f.name] !== undefined && values[f.name] !== '')
        .map((f) => ({ name: f.name, type: f.type, values: [values[f.name]] })),
    };
  };
  const roots = tabs ? [settings.root] : settings.languages.map((l) => `${settings.root}/${l.dam}`);
  if (tabs) {
    items.forEach((item) => {
      addFolders(settings.root, item);
      fragments.push(request(item, settings.root, tabbedValues(item, settings)));
    });
  } else {
    settings.languages.forEach((language) => {
      const root = `${settings.root}/${language.dam}`;
      folders.set(root, language.dam);
      items.forEach((item) => {
        addFolders(root, item);
        const isMaster = language.dam === settings.master;
        fragments.push(request(item, root, {
          ...(isMaster ? item.shared : {}),
          ...(item.text[language.dam] || {}),
          active: item.active?.[language.dam] ?? true,
        }));
      });
    });
  }
  // folder titles: the item's English (master) display name in every language, so authors
  // find their way in any language's tree; the translated names are in the fragments
  items.forEach((item) => {
    if (item.level === 'lounge') return;
    const folderKey = item.key.split('/').slice(0, -1).join('/');
    const title = item.text[settings.master]?.displayName;
    roots.forEach((root) => {
      const path = `${root}/${folderKey}`;
      if (folders.has(path) && title) folders.set(path, title);
    });
  });
  return {
    folders: [...folders.entries()]
      .sort(([a], [b]) => a.split('/').length - b.split('/').length || a.localeCompare(b))
      .map(([path, title]) => ({ path, title })),
    fragments,
  };
}

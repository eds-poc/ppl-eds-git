/*
 * Seed data (seed/*.json) → fragments: the master and its language copies, as the Sites API
 * creates them and as the build reads them. A seed item:
 *   { level, key, shared: { …master-only fields }, text: { <dam root>: { …its text } } }
 * `key` is the fragment's path below each language root (folders, then the fragment name).
 */

/**
 * The fragments of a seed, as the build reads them (for a local run without Author).
 * @param {{items: Object[]}} seed
 * @param {{root: string, master: string, languages: Object[]}} settings
 * @returns {{path: string, model: string, fields: Object}[]}
 */
export function seedFragments(seed, settings) {
  const out = [];
  seed.items.forEach((item) => {
    settings.languages.forEach((language) => {
      const isMaster = language.dam === settings.master;
      const text = item.text[language.dam];
      if (!isMaster && !text) return;
      const fields = {
        ...(isMaster ? item.shared : {}),
        ...(text || {}),
        active: item.active?.[language.dam] ?? true,
      };
      out.push({ path: `${settings.root}/${language.dam}/${item.key}`, model: `find-${item.level}`, fields });
    });
  });
  return out;
}

/**
 * The Sites API request bodies to create a seed's fragments: folders first (parents before
 * children), then one fragment per item and language.
 * @param {{items: Object[]}} seed
 * @param {Object} settings languages.json
 * @param {Object<string, {id: string, fields: Object[]}>} models By level: the model's id and its
 *   field definitions (models.json, or as the API answers)
 * @returns {{folders: {path: string, title: string}[], fragments: Object[]}}
 */
export function seedRequests(seed, settings, models) {
  const folders = new Map();
  const fragments = [];
  const titleOf = (item, dam) => item.text[dam]?.displayName
    || item.text[settings.master]?.displayName || item.text[dam]?.seoTitle || item.shared.propertyCode || item.key.split('/').pop();
  settings.languages.forEach((language) => {
    const root = `${settings.root}/${language.dam}`;
    folders.set(root, language.dam);
    seed.items.forEach((item) => {
      const parts = item.key.split('/');
      // the folders on the way (a lounge's last folder is its airport's)
      for (let i = 1; i < parts.length; i += 1) {
        const path = `${root}/${parts.slice(0, i).join('/')}`;
        if (!folders.has(path)) folders.set(path, parts[i - 1]);
      }
      const model = models[item.level];
      const isMaster = language.dam === settings.master;
      const values = {
        ...(isMaster ? item.shared : {}),
        ...(item.text[language.dam] || {}),
        active: item.active?.[language.dam] ?? true,
      };
      const fields = (model.fields || [])
        .filter((f) => values[f.name] !== undefined && values[f.name] !== '')
        .map((f) => ({ name: f.name, type: f.type, values: [values[f.name]] }));
      fragments.push({
        title: titleOf(item, language.dam),
        name: parts[parts.length - 1],
        modelId: model.id,
        parentPath: `${root}/${parts.slice(0, -1).join('/')}`.replace(/^\/content\/dam/, ''),
        fields,
      });
    });
  });
  // folder titles: the item's display name where there is one
  seed.items.forEach((item) => {
    if (item.level === 'lounge') return;
    const folderKey = item.key.split('/').slice(0, -1).join('/');
    settings.languages.forEach((language) => {
      const path = `${settings.root}/${language.dam}/${folderKey}`;
      const title = item.text[language.dam]?.displayName;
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

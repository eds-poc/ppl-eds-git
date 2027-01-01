/*
 * The plan for importing a locations CSV (see ../README.md "Locations from a CSV"): the CSV is
 * the full list, so each location is matched with the fragment already at its place (by its
 * folders) and the fragments are created, overwritten or deleted to match. No network.
 */
import { fragmentValues, seedRequests, titleOf } from './seed.mjs';
import { fragmentsToItems, keepFields } from './csv.mjs';

// a field value as text, to compare a fragment with a CSV row
const asText = (v) => (v === undefined || v === null ? '' : String(v).trim());
const isEmpty = (v) => asText(v) === '';

/**
 * A field's values for the Sites API: empty clears it.
 * @param {*} value
 * @returns {*[]}
 */
const apiValues = (value) => (isEmpty(value) ? [] : [value]);

/**
 * What an import of CSV items would do to the fragments on Author.
 * @param {Object[]} csvItems Seed items from the CSV (csvToItems)
 * @param {Object[]} fragments The fragments on Author (with id, title and status)
 * @param {Object} settings languages.json
 * @param {Object<string, {id: string, fields: Object[]}>} models By level: id and field
 *   definitions
 * @returns {{create: Object[], update: Object[], remove: Object[], same: number,
 *   folders: {path: string, title: string}[], errors: string[]}}
 *   create: Sites API bodies (seed.mjs seedRequests); update: {fragment, item, body, changes,
 *   emptied}; remove: fragments
 */
export function importPlan(csvItems, fragments, settings, models) {
  const errors = [];
  const current = fragmentsToItems(fragments, settings);
  // a column the CSV hasn't got (e.g. seo image): its field stays as it is
  const items = keepFields(csvItems, current);
  const byKey = new Map();
  current.forEach((item) => {
    if (byKey.has(item.key)) {
      errors.push(`Two fragments for ${item.key}: ${byKey.get(item.key).fragment.path} and ${item.fragment.path}`);
    }
    byKey.set(item.key, item);
  });
  const seed = { items };
  const { folders, fragments: bodies } = seedRequests(seed, settings, models);
  const wanted = new Set(items.map((i) => i.key));
  const create = [];
  const update = [];
  let same = 0;
  items.forEach((item, i) => {
    const found = byKey.get(item.key);
    if (!found) {
      create.push(bodies[i]);
      return;
    }
    if (found.level !== item.level) {
      errors.push(`${item.key} is a ${found.level} on Author and a ${item.level} in the CSV`);
      return;
    }
    const { fields } = models[item.level];
    const values = fragmentValues(item, settings);
    const changes = [];
    const emptied = [];
    fields.forEach((f) => {
      const before = asText(found.fragment.fields[f.name]);
      const after = asText(values[f.name]);
      if (before === after) return;
      changes.push(f.name);
      if (after === '' && before !== '') emptied.push(f.name);
    });
    const title = titleOf(item, settings);
    if (title !== found.fragment.title) changes.push('title');
    if (!changes.length) {
      same += 1;
      return;
    }
    update.push({
      fragment: found.fragment,
      item,
      changes,
      emptied,
      body: {
        title,
        fields: fields.map((f) => ({
          name: f.name, type: f.type, values: apiValues(values[f.name]),
        })),
      },
    });
  });
  const remove = current.filter((item) => !wanted.has(item.key)).map((item) => item.fragment);
  remove.filter((f) => f.status && !['DRAFT', 'UNPUBLISHED'].includes(f.status)).forEach((f) => {
    errors.push(`${f.path} is ${f.status.toLowerCase()}: unpublish it before it can be deleted`);
  });
  // a new folder or fragment can't take the place of a fragment that stays
  const kept = new Set(fragments.filter((f) => !remove.includes(f)).map((f) => f.path));
  folders.forEach((f) => {
    if (kept.has(f.path)) errors.push(`The folder ${f.path} is needed, but a fragment is there`);
  });
  create.forEach((body) => {
    const path = `/content/dam${body.parentPath}/${body.name}`;
    if (kept.has(path)) errors.push(`A fragment is already at ${path}`);
  });
  return {
    create, update, remove, same, folders, errors,
  };
}

/**
 * The folders that only held deleted fragments: the deleted fragments' folders and their parents
 * below the find folder that no location needs, deepest first.
 * @param {Object[]} removed Fragments
 * @param {{path: string}[]} needed The folders the CSV needs
 * @param {string} root The find folder
 * @returns {string[]}
 */
export function unneededFolders(removed, needed, root) {
  const keep = new Set(needed.map((f) => f.path));
  const out = new Set();
  removed.forEach((f) => {
    let path = f.path.slice(0, f.path.lastIndexOf('/'));
    while (path.length > root.length && path.startsWith(`${root}/`)) {
      if (!keep.has(path)) out.add(path);
      path = path.slice(0, path.lastIndexOf('/'));
    }
  });
  return [...out].sort((a, b) => b.split('/').length - a.split('/').length || a.localeCompare(b));
}

/**
 * A short label for a location (its place) for the report.
 * @param {Object} item
 * @returns {string}
 */
export function placeLabel(item) {
  const parts = item.key.split('/');
  return `${item.level} ${(item.level === 'lounge' ? parts : parts.slice(0, -1)).join('/')}`;
}

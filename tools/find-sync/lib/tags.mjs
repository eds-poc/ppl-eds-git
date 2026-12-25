/*
 * The find location tags: one AEM tag per location, made from the location Content Fragments,
 * for the Property Filter block's tag picker (`Select Location`). No network: the plan is made
 * here, aem.mjs writes it.
 *
 * The tags mirror the fragments' tree under one namespace, `find-locations` (Region → Country →
 * City → Airport → Lounge). A tag's name is its fragment's ID (UUID), which never changes, so a
 * renamed or moved location keeps its tag; only the tag's title, description or place change.
 * Pages store tag IDs (`find-locations:<region id>/<country id>/<city id>`); the block reads
 * only the last part, the location's own ID.
 *
 * - title: the English name (else its SEO title, code or address part), with " (inactive)"
 *   when the location or one above it is switched off; one localized title per language
 *   (`jcr:title.<tagLocale>`, languages.json), that language's name or the English;
 * - description: the level, the country and the codes, e.g. "City · India · BLR";
 * - a location no longer in the fragments moves to `find-locations:retired/<id>`, titled
 *   "<name> (removed)", so pages that picked it keep a readable tag (the block skips it).
 */
import { languageFields, urlPart } from './build.mjs';

export const TAG_NAMESPACE = 'find-locations';
export const TAG_ROOT = `/content/cq:tags/${TAG_NAMESPACE}`;
export const RETIRED = 'retired';
const NAMESPACE_TITLE = 'Find locations';
const RETIRED_TITLE = 'Retired locations';
const LEVEL_NAMES = {
  region: 'Region', country: 'Country', city: 'City', airport: 'Airport', lounge: 'Lounge',
};
const text = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const isOff = (value) => value === false || /^(false|off|no|0)$/i.test(String(value ?? '').trim());

/**
 * A tag's node name from a fragment ID (lower case; only letters, digits and dashes).
 * @param {string} id
 * @returns {string}
 */
export function tagName(id) {
  return text(id).toLowerCase().replace(/[^a-z0-9-]/g, '');
}

/**
 * The location IDs in a stored tag value: each tag's last part (`find-locations:a/b/c` → c), for
 * a value given as a list or as text with tags separated by commas, spaces or lines.
 * @param {string|string[]} value
 * @returns {string[]}
 */
export function tagIds(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/[,;\s]+/);
  return [...new Set(list.map((tag) => tagName(String(tag).split(/[:/]/).pop())).filter(Boolean))];
}

/**
 * An item's name in a language: its display name, else its SEO title (without the " | …"
 * suffix), its code, its address part; a language with no text uses the English.
 * @param {Object} item From buildTree
 * @param {{fields?: string}} [language] English when left out
 * @returns {string}
 */
function nameOf(item, language = { fields: '' }) {
  const { fields } = item.fragment;
  const lang = languageFields(fields, language);
  const own = (name) => text(lang[name]) || text(fields[name]);
  return own('displayName') || own('seoTitle').replace(/\s+\|[^|]*$/, '')
    || text(fields.propertyCode) || urlPart(item);
}

/**
 * The tags the fragments call for, top down (a parent before its children).
 * @param {Object[]} roots From buildTree
 * @param {{languages: {site: string, fields?: string, tagLocale?: string}[]}} settings
 * @returns {{tags: {id: string, path: string, level: string, props: Object<string, string>}[],
 *   problems: string[]}} path: below the namespace, e.g. `<region id>/<country id>`
 */
export function desiredTags(roots, settings) {
  const tags = [];
  const problems = [];
  const visit = (item, parentPath, off, country) => {
    const id = tagName(item.fragment.id);
    if (!id) {
      problems.push(`${item.key}: the fragment has no ID, so it has no tag (and nor has anything under it)`);
      return;
    }
    const { fields } = item.fragment;
    const inactive = off || isOff(fields.active);
    const suffix = inactive ? ' (inactive)' : '';
    const path = parentPath ? `${parentPath}/${id}` : id;
    const countryName = item.level === 'country' ? nameOf(item) : country;
    const codes = {
      region: fields.regionCode,
      country: fields.countryCode,
      city: fields.cityCode,
      airport: fields.iataCode,
      lounge: fields.propertyCode,
    }[item.level];
    const description = [
      LEVEL_NAMES[item.level],
      ['city', 'airport', 'lounge'].includes(item.level) ? countryName : '',
      text(codes).toUpperCase(),
    ].filter(Boolean).join(' · ');
    const props = { 'jcr:title': `${nameOf(item)}${suffix}`, 'jcr:description': description };
    settings.languages.filter((l) => l.tagLocale).forEach((language) => {
      props[`jcr:title.${language.tagLocale}`] = `${nameOf(item, language)}${suffix}`;
    });
    tags.push({
      id, path, level: item.level, inactive, props,
    });
    item.children.forEach((child) => visit(child, path, inactive, countryName));
  };
  roots.forEach((root) => visit(root, '', false, ''));
  const seen = new Map();
  tags.forEach((tag) => {
    if (seen.has(tag.id)) problems.push(`two locations with the fragment ID ${tag.id}: ${seen.get(tag.id).path} and ${tag.path}`);
    else seen.set(tag.id, tag);
  });
  return { tags, problems };
}

/**
 * The tags under the namespace as AEM lists them (QueryBuilder hits: `jcr:path` and the
 * properties), by ID. The namespace and the retired folder themselves are left out.
 * @param {Object[]} hits
 * @returns {Map<string, {id: string, path: string, retired: boolean, props: Object}>}
 */
export function currentTags(hits) {
  const out = new Map();
  hits.forEach((hit) => {
    const full = String(hit['jcr:path'] || '');
    if (!full.startsWith(`${TAG_ROOT}/`)) return;
    const path = full.slice(TAG_ROOT.length + 1);
    if (path === RETIRED) return;
    const id = path.split('/').pop();
    out.set(id, {
      id, path, retired: path.startsWith(`${RETIRED}/`), props: hit,
    });
  });
  return out;
}

// a tag path's parent ID ('' at the top), and the path's depth
const parentId = (path) => path.split('/').slice(-2, -1)[0] || '';
const depth = (path) => path.split('/').length;
const unmark = (title) => text(title).replace(/\s+\((inactive|removed)\)$/, '');

/**
 * What to change so the tags match the fragments:
 * - `create`: new locations;
 * - `move`: a location under another parent (a tag moves with everything under it, so one whose
 *   parent stays the same moves with it and isn't listed), also a retired one that is back;
 * - `update`: titles, localized titles or description changed (`at`: its path now);
 * - `retire`: gone from the fragments: titled "(removed)" (`at`: its path now), and moved under
 *   `retired` (`to`), unless it is there already or its parent is retired with it (`to` '').
 * @param {{id: string, path: string, props: Object}[]} wanted From desiredTags
 * @param {Map<string, Object>} current From currentTags
 * @returns {{create: Object[], move: {id: string, from: string, to: string}[],
 *   update: {id: string, at: string, props: Object, changes: string[]}[],
 *   retire: {id: string, at: string, to: string, props: Object}[], same: number}}
 */
export function planTags(wanted, current) {
  const create = [];
  const move = [];
  const update = [];
  const retire = [];
  let same = 0;
  const wantedIds = new Set(wanted.map((t) => t.id));
  wanted.forEach((tag) => {
    const found = current.get(tag.id);
    if (!found) {
      create.push(tag);
      return;
    }
    // (one back from retired has the parent 'retired', or a retired parent that comes back too)
    const moves = parentId(found.path) !== parentId(tag.path);
    if (moves) move.push({ id: tag.id, from: found.path, to: tag.path });
    const changes = Object.keys(tag.props)
      .filter((k) => text(found.props[k]) !== text(tag.props[k]));
    if (changes.length) {
      update.push({
        id: tag.id, at: found.path, props: tag.props, changes,
      });
    } else if (!moves) same += 1;
  });
  const gone = [...current.values()].filter((found) => !wantedIds.has(found.id));
  const goneIds = new Set(gone.map((found) => found.id));
  gone.forEach((found) => {
    const props = { 'jcr:title': `${unmark(found.props['jcr:title'])} (removed)` };
    Object.keys(found.props).filter((k) => k.startsWith('jcr:title.')).forEach((k) => {
      props[k] = `${unmark(found.props[k])} (removed)`;
    });
    const titled = Object.keys(props).every((k) => text(found.props[k]) === props[k]);
    const to = found.retired || goneIds.has(parentId(found.path)) ? '' : `${RETIRED}/${found.id}`;
    if (titled && !to) return;
    retire.push({
      id: found.id, at: found.path, to, props: titled ? null : props,
    });
  });
  return {
    create, move, update, retire, same,
  };
}

/**
 * Makes the tags match: titles first (at the tags' paths now), then new and moved tags level by
 * level (a parent before its children), then the retired ones moved away (after anything still
 * wanted under them has moved out). Paths are followed through the moves.
 * @param {{saveTag: Function, moveTag: Function, hasTags: Function}} author From aem.mjs
 * @param {Object} plan From planTags
 * @param {string} [root] The namespace path
 * @returns {Promise<number>} The changes made
 */
export async function applyTags(author, plan, root = TAG_ROOT) {
  const moved = [];
  const now = (path) => moved.reduce((p, [from, to]) => (p === from || p.startsWith(`${from}/`)
    ? `${to}${p.slice(from.length)}` : p), path);
  let done = 0;
  const steps = [
    ...plan.retire.filter((r) => r.props).map((r) => () => author.saveTag(`${root}/${r.at}`, r.props)),
    ...plan.update.map((u) => () => author.saveTag(`${root}/${u.at}`, u.props)),
  ];
  if (plan.retire.some((r) => r.to) && !(await author.hasTags(`${root}/${RETIRED}`))) {
    steps.push(() => author.saveTag(`${root}/${RETIRED}`, { 'jcr:title': RETIRED_TITLE }));
  }
  const placed = [
    ...plan.create.map((t) => ({ to: t.path, run: () => author.saveTag(`${root}/${t.path}`, t.props) })),
    ...plan.move.map((m) => ({
      to: m.to,
      run: async () => {
        const from = now(m.from);
        await author.moveTag(`${root}/${from}`, `${root}/${m.to}`);
        moved.push([from, m.to]);
      },
    })),
  ].sort((a, b) => depth(a.to) - depth(b.to));
  steps.push(...placed.map((p) => p.run));
  plan.retire.filter((r) => r.to).forEach((r) => steps.push(async () => {
    const from = now(r.at);
    await author.moveTag(`${root}/${from}`, `${root}/${r.to}`);
    moved.push([from, r.to]);
  }));
  // eslint-disable-next-line no-restricted-syntax
  for (const step of steps) {
    // eslint-disable-next-line no-await-in-loop
    await step();
    done += 1;
  }
  return done;
}

/**
 * The whole tag tree as one JSON import body (for the first run, when the namespace isn't there):
 * the namespace, the retired folder and every tag, nested.
 * @param {{path: string, props: Object}[]} wanted From desiredTags
 * @returns {Object}
 */
export function tagTreeContent(wanted) {
  const node = (props) => ({
    'jcr:primaryType': 'cq:Tag', 'sling:resourceType': 'cq/tagging/components/tag', ...props,
  });
  const root = node({ 'jcr:title': NAMESPACE_TITLE, 'jcr:description': 'Made by the find sync from the location Content Fragments. Edits here are overwritten.' });
  root[RETIRED] = node({ 'jcr:title': RETIRED_TITLE, 'jcr:description': 'Locations no longer in the Content Fragments.' });
  wanted.forEach((tag) => {
    const parts = tag.path.split('/');
    let parent = root;
    parts.slice(0, -1).forEach((part) => { parent = parent[part]; });
    parent[parts[parts.length - 1]] = node(tag.props);
  });
  return root;
}

/**
 * The picks to look at: blocks that picked a location that is switched off (the block skips it)
 * or no longer in the fragments (its tag retired, or never made).
 * @param {{path: string, tags: string[]}[]} picks From aem.mjs findPicks
 * @param {{id: string, inactive: boolean, props: Object}[]} wanted From desiredTags
 * @returns {{page: string, id: string, title: string, why: string}[]}
 */
export function picksToCheck(picks, wanted) {
  const byId = new Map(wanted.map((t) => [t.id, t]));
  return picks.flatMap((pick) => tagIds(pick.tags).map((id) => {
    const tag = byId.get(id);
    if (!tag) {
      return {
        page: pick.path, id, title: '', why: 'not in the fragments (removed)',
      };
    }
    if (tag.inactive) {
      return {
        page: pick.path, id, title: tag.props['jcr:title'], why: 'inactive',
      };
    }
    return null;
  }).filter(Boolean));
}

/**
 * The fragments a deletion would take from blocks that picked them (for import.mjs).
 * @param {{id?: string, path: string}[]} fragments To be deleted
 * @param {{path: string, tags: string[]}[]} picks From aem.mjs findPicks
 * @returns {{fragment: string, pages: string[]}[]}
 */
export function pickedFragments(fragments, picks) {
  return fragments.map((f) => ({
    fragment: f.path,
    pages: picks.filter((p) => tagIds(p.tags).includes(tagName(f.id))).map((p) => p.path),
  })).filter((f) => f.pages.length);
}

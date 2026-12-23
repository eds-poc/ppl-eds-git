/*
 * AEM Author access for the find sync: reading the fragments (Sites API), and writing the
 * language sheets and, for seeding, folders and fragments. Sign-in: none is added here; the POC
 * environment adds the author's credentials, App Builder will pass a technical account's token
 * (`token`).
 */
import { COLUMNS, levelOf } from './build.mjs';

/**
 * A small client for one AEM Author.
 * @param {string} author e.g. https://author-p123-e456.adobeaemcloud.com
 * @param {{token?: string, log?: Function}} [options]
 */
export function authorClient(author, { token, log = () => {} } = {}) {
  const base = author.replace(/\/+$/, '');
  const auth = token ? { Authorization: `Bearer ${token}` } : {};

  async function call(path, init = {}) {
    const resp = await fetch(`${base}${path}`, { ...init, headers: { ...auth, ...(init.headers || {}) } });
    const body = await resp.text();
    if (!resp.ok) {
      throw Object.assign(new Error(`${init.method || 'GET'} ${path}: HTTP ${resp.status} ${body.slice(0, 300)}`), { status: resp.status });
    }
    try {
      return body ? JSON.parse(body) : {};
    } catch {
      return body;
    }
  }

  // a Sites API resource's current version (ETag), needed to change or delete it
  async function etagOf(path) {
    const resp = await fetch(`${base}${path}`, { headers: { ...auth, Accept: 'application/json' } });
    await resp.text();
    if (!resp.ok) throw Object.assign(new Error(`GET ${path}: HTTP ${resp.status}`), { status: resp.status });
    return resp.headers.get('etag');
  }

  // folders already checked or made in this run, so each is looked up once
  const knownFolders = new Set();
  let csrf;
  async function csrfToken() {
    if (!csrf) csrf = (await call('/libs/granite/csrf/token.json')).token;
    return csrf;
  }

  /**
   * A fragment as the build reads it: its path, its model and its field values by name (one value,
   * or a list for a multi-value field).
   */
  function toFragment(item) {
    const fields = {};
    (item.fields || []).forEach((field) => {
      const values = field.values || [];
      fields[field.name] = field.multiple ? values : values[0];
    });
    const model = item.model?.path || item.model?.name || item.model?.title || item.model?.id || '';
    return {
      path: item.path, model, title: item.title, id: item.id, status: item.status, fields,
    };
  }

  return {
    call,

    /**
     * Every fragment under a folder (all pages of the Sites API's list).
     * @param {string} folder e.g. /content/dam/ppl-eds/find
     * @returns {Promise<Object[]>}
     */
    async listFragments(folder) {
      const out = [];
      let cursor = '';
      do {
        const query = new URLSearchParams({ path: folder, limit: '50' });
        if (cursor) query.set('cursor', cursor);
        // eslint-disable-next-line no-await-in-loop
        const page = await call(`/adobe/sites/cf/fragments?${query}`, { headers: { Accept: 'application/json' } });
        (page.items || []).forEach((item) => out.push(toFragment(item)));
        cursor = page.cursor || '';
        log(`read ${out.length} fragments`);
      } while (cursor);
      return out.filter((f) => levelOf(f.model));
    },

    /**
     * Writes (creates or replaces) a sheet page: a spreadsheet page under the site folder with
     * the rows, as /data/area-of-service is built. Edge Delivery serves it as <path>.json.
     * @param {string} pagePath e.g. /content/ppl-eds-git/data/find-locations-en-uk
     * @param {string} title
     * @param {Object[]} rows
     */
    async writeSheet(pagePath, title, rows) {
      const content = {
        'jcr:primaryType': 'cq:PageContent',
        'jcr:title': title,
        'cq:template': '/libs/core/franklin/templates/spreadsheet',
        'sling:resourceType': 'core/franklin/components/spreadsheet/v1/spreadsheet',
        hideInNav: true,
        columns: COLUMNS,
      };
      rows.forEach((row, i) => {
        const node = { 'jcr:primaryType': 'nt:unstructured' };
        COLUMNS.forEach((c) => { node[c] = String(row[c] ?? ''); });
        content[`row_${String(i).padStart(3, '0')}`] = node;
      });
      const page = { 'jcr:primaryType': 'cq:Page', 'jcr:content': content };
      const parent = pagePath.slice(0, pagePath.lastIndexOf('/'));
      const name = pagePath.slice(pagePath.lastIndexOf('/') + 1);
      const form = new FormData();
      form.set(':operation', 'import');
      form.set(':contentType', 'json');
      form.set(':name', name);
      form.set(':replace', 'true');
      form.set(':replaceProperties', 'true');
      form.set(':content', JSON.stringify(page));
      await call(parent, { method: 'POST', body: form, headers: { 'CSRF-Token': await csrfToken() } });
      log(`wrote ${pagePath} (${rows.length} rows)`);
    },

    /**
     * Creates a DAM folder (and its parents) if it isn't there yet.
     * @param {string} path e.g. /content/dam/ppl-eds/find/en/asia
     * @param {string} [title]
     */
    async ensureFolder(path, title) {
      const parts = path.replace(/^\/content\/dam\/?/, '').split('/').filter(Boolean);
      let current = '/content/dam';
      for (let i = 0; i < parts.length; i += 1) {
        current = `${current}/${parts[i]}`;
        // eslint-disable-next-line no-continue
        if (knownFolders.has(current)) continue;
        // eslint-disable-next-line no-await-in-loop
        const exists = await call(`${current}.json`).then(() => true, (e) => (e.status === 404 ? false : Promise.reject(e)));
        knownFolders.add(current);
        if (!exists) {
          const form = new FormData();
          form.set('jcr:primaryType', 'sling:OrderedFolder');
          form.set('jcr:content/jcr:primaryType', 'nt:unstructured');
          form.set('jcr:content/jcr:title', i === parts.length - 1 && title ? title : parts[i]);
          // eslint-disable-next-line no-await-in-loop
          await call(current, { method: 'POST', body: form, headers: { 'CSRF-Token': await csrfToken() } });
          log(`created folder ${current}`);
        }
      }
    },

    /**
     * Adds tab placeholders to a model's form (the Sites API has no tab field type): each tab
     * goes right before the first field it holds. A tab already there is updated in place.
     * @param {string} modelPath e.g. /conf/ppl-eds-git/settings/dam/cfm/models/location-city
     * @param {{node: string, label: string, before: string}[]} tabs
     */
    async addTabs(modelPath, tabs) {
      const items = `${modelPath}/jcr:content/model/cq:dialog/content/items`;
      const existing = await call(`${items}.1.json`);
      const missing = tabs.filter((t) => !existing[t.before]).map((t) => t.before);
      if (missing.length) throw new Error(`${modelPath}: no field ${missing.join(', ')} for the tabs`);
      // eslint-disable-next-line no-restricted-syntax
      for (const tab of tabs) {
        const form = new FormData();
        form.set('jcr:primaryType', 'nt:unstructured');
        form.set('sling:resourceType', 'dam/cfm/models/editor/components/tabplaceholder');
        form.set('metaType', 'tab-placeholder');
        form.set('valueType', 'string/tab');
        form.set('fieldLabel', tab.label);
        form.set('name', 'placeholder');
        form.set('listOrder', '14');
        form.set('renderReadOnly', 'false');
        form.set('showEmptyInReadOnly', 'true');
        form.set(':order', `before ${tab.before}`);
        // eslint-disable-next-line no-await-in-loop
        await call(`${items}/${tab.node}`, { method: 'POST', body: form, headers: { 'CSRF-Token': await csrfToken() } });
        log(`tab ${tab.label} in ${modelPath.split('/').pop()}`);
      }
    },

    /**
     * Deletes a DAM folder or fragment with everything under it.
     * @param {string} path below /content/dam
     */
    async deletePath(path) {
      if (!/^\/content\/dam\/.+/.test(path)) throw new Error(`Not a DAM path: ${path}`);
      const form = new FormData();
      form.set(':operation', 'delete');
      await call(path, { method: 'POST', body: form, headers: { 'CSRF-Token': await csrfToken() } });
      log(`deleted ${path}`);
    },

    /**
     * Overwrites a fragment's title and fields (Sites API full update, against its current
     * version). Every field listed is replaced; one with no values is cleared.
     * @param {string} id
     * @param {{title: string, fields: {name: string, type: string, values: *[]}[]}} body
     */
    async updateFragment(id, body) {
      const path = `/adobe/sites/cf/fragments/${id}`;
      const etag = await etagOf(path);
      await call(path, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'If-Match': etag },
        body: JSON.stringify(body),
      });
      log(`updated ${body.title}`);
    },

    /**
     * Deletes a fragment (Sites API; only an unpublished one can be deleted).
     * @param {string} id
     * @param {string} [label] for the log
     */
    async deleteFragment(id, label = id) {
      const path = `/adobe/sites/cf/fragments/${id}`;
      const etag = await etagOf(path);
      await call(path, { method: 'DELETE', headers: { 'If-Match': etag } });
      log(`deleted ${label}`);
    },

    /**
     * A DAM folder's children (names → node), or null if the folder isn't there.
     * @param {string} path
     * @returns {Promise<Object|null>}
     */
    async folderChildren(path) {
      const node = await call(`${path}.1.json`).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!node) return null;
      return Object.fromEntries(Object.entries(node)
        .filter(([k, v]) => v && typeof v === 'object' && !['jcr:content', 'rep:policy'].includes(k)));
    },

    /**
     * Sets a DAM folder's title.
     * @param {string} path
     * @param {string} title
     */
    async setFolderTitle(path, title) {
      const form = new FormData();
      form.set('jcr:content/jcr:primaryType', 'nt:unstructured');
      form.set('jcr:content/jcr:title', title);
      await call(path, { method: 'POST', body: form, headers: { 'CSRF-Token': await csrfToken() } });
      log(`folder title ${path}: ${title}`);
    },

    /**
     * Creates a fragment (Sites API) unless one is already at that path.
     * @param {{parentPath: string, name: string, title: string, modelId: string,
     *   fields: Object[]}} fragment parentPath below /content/dam
     * @returns {Promise<boolean>} whether it was created
     */
    async createFragment(fragment) {
      const path = `/content/dam${fragment.parentPath}/${fragment.name}`;
      const found = await call(`${path}.json`).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (found && found['jcr:primaryType'] !== 'dam:Asset') {
        throw new Error(`${path} is a ${found['jcr:primaryType']}, not a fragment: pick another name`);
      }
      if (found) return false;
      await call('/adobe/sites/cf/fragments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(fragment),
      });
      log(`created ${path}`);
      return true;
    },
  };
}

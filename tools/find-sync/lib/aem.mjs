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
      path: item.path, model, title: item.title, id: item.id, fields,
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
        // eslint-disable-next-line no-await-in-loop
        const exists = await call(`${current}.json`).then(() => true, (e) => (e.status === 404 ? false : Promise.reject(e)));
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
     * Creates a fragment (Sites API) unless one is already at that path.
     * @param {{parentPath: string, name: string, title: string, modelId: string,
     *   fields: Object[]}} fragment parentPath below /content/dam
     * @returns {Promise<boolean>} whether it was created
     */
    async createFragment(fragment) {
      const path = `/content/dam${fragment.parentPath}/${fragment.name}`;
      const exists = await call(`${path}.json`).then(() => true, (e) => (e.status === 404 ? false : Promise.reject(e)));
      if (exists) return false;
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

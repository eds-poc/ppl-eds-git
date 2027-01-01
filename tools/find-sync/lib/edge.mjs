/*
 * Edge Delivery access for the find sync: the published sheets (to compare with), and the admin
 * API's preview, publish and unpublish. Sign-in: none is added here; the POC environment adds
 * it, App Builder will pass an admin API key (`token`).
 */
const ADMIN = 'https://admin.hlx.page';
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * A client for one Edge Delivery site.
 * @param {{org: string, site: string, ref: string}} site
 * @param {{token?: string, contentSourceToken?: string|function(): Promise<string>,
 *   log?: Function}} [options] contentSourceToken: an AEM Author access token (or a function
 *   giving one) sent with previews as `x-content-source-authorization`, which Edge Delivery
 *   passes on when it fetches the sheet from Author (an admin API key carries no AEM sign-in)
 */
export function edgeClient({ org, site, ref }, { token, contentSourceToken, log = () => {} } = {}) {
  const auth = token ? { Authorization: `token ${token}` } : {};
  const live = `https://${ref}--${site}--${org}.aem.live`;
  const sourceAuth = async () => {
    const value = typeof contentSourceToken === 'function' ? await contentSourceToken() : contentSourceToken;
    return value ? { 'x-content-source-authorization': `Bearer ${value}` } : {};
  };

  async function admin(method, path, body, extraHeaders = {}) {
    const resp = await fetch(`${ADMIN}${path}`, {
      method,
      headers: { ...auth, ...extraHeaders, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const textBody = await resp.text();
    if (!resp.ok && !(method === 'DELETE' && resp.status === 404)) {
      throw Object.assign(new Error(`${method} ${path}: HTTP ${resp.status} ${resp.headers.get('x-error') || textBody.slice(0, 200)}`), { status: resp.status });
    }
    try {
      return textBody ? JSON.parse(textBody) : {};
    } catch {
      return {};
    }
  }

  /**
   * Runs a bulk preview or publish job for paths and waits for it.
   * @param {'preview'|'live'} route
   * @param {string[]} paths
   * @param {boolean} [remove] Unpublish (live) or remove from preview instead
   */
  async function bulk(route, paths, remove = false) {
    if (!paths.length) return { ok: [], failed: [] };
    const job = await admin('POST', `/${route}/${org}/${site}/${ref}/*`, { paths, forceUpdate: true, ...(remove && { delete: true }) }, route === 'preview' && !remove ? await sourceAuth() : {});
    const name = job.job?.name || job.name;
    if (!name) throw new Error(`${route}: no job started`);
    const status = `/job/${org}/${site}/${ref}/${job.job?.topic || route}/${name}`;
    for (let i = 0; i < 600; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const state = await admin('GET', status);
      if (state.state === 'stopped' || state.stopTime) {
        // eslint-disable-next-line no-await-in-loop
        const details = await admin('GET', `${status}/details`);
        const resources = details.data?.resources || [];
        const done = (r) => r.status < 300 || (remove && r.status === 404);
        const ok = resources.filter(done).map((r) => r.path);
        const failed = resources.filter((r) => !ok.includes(r.path)).map((r) => `${r.path} (${r.status}${r.error ? `: ${r.error}` : ''})`);
        log(`${remove ? 'removed from' : 'done'} ${route}: ${ok.length} ok, ${failed.length} failed`);
        return { ok, failed };
      }
      if (i % 5 === 0) log(`${route} job ${name}: ${state.progress?.processed ?? 0}/${paths.length}`);
      // eslint-disable-next-line no-await-in-loop
      await sleep(2000);
    }
    throw new Error(`${route} job ${name} didn't finish`);
  }

  return {
    live,

    /**
     * The published rows of a sheet (an empty list when it isn't published yet).
     * @param {string} path e.g. /data/find-locations-en-uk
     * @returns {Promise<Object[]>}
     */
    async publishedRows(path) {
      const resp = await fetch(`${live}${path}.json?limit=10000`, { cache: 'no-store' });
      if (resp.status === 404) return [];
      if (!resp.ok) throw new Error(`${path}.json: HTTP ${resp.status}`);
      const json = await resp.json();
      return Array.isArray(json.data) ? json.data : [];
    },

    /**
     * Whether a path answers on the live site (e.g. a DAM image, which redirects to its media
     * file once published).
     * @param {string} path
     * @returns {Promise<boolean>}
     */
    async isLive(path) {
      const resp = await fetch(`${live}${path}`, { method: 'HEAD', cache: 'no-store' });
      return resp.ok;
    },

    /** Previews then publishes one path (a sheet). */
    async previewAndPublish(path) {
      await admin('POST', `/preview/${org}/${site}/${ref}${path}`, undefined, await sourceAuth());
      await admin('POST', `/live/${org}/${site}/${ref}${path}`);
      log(`previewed and published ${path}`);
    },

    /**
     * Previews then publishes pages in bulk (`goLive: false`: preview only); the failures are
     * reported, not thrown.
     */
    async publishPages(paths, { goLive = true } = {}) {
      const preview = await bulk('preview', paths);
      if (!goLive) return preview;
      const published = await bulk('live', preview.ok);
      return { ok: published.ok, failed: [...preview.failed, ...published.failed] };
    },

    /** Unpublishes pages, then removes them from preview. */
    async unpublishPages(paths) {
      const offline = await bulk('live', paths, true);
      const gone = await bulk('preview', paths, true);
      return { ok: gone.ok, failed: [...offline.failed, ...gone.failed] };
    },
  };
}

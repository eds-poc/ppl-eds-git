/*
 * One sync of every site, as the App Builder app runs it: the fragments are read once, the
 * location tags made with the first site (they are Author-wide), then each site's sheets and
 * pages (tools/find-sync/lib/run.mjs, the same code as the command line).
 */
import { authorClient } from '../../../tools/find-sync/lib/aem.mjs';
import { edgeClient } from '../../../tools/find-sync/lib/edge.mjs';
import { tokenSource } from '../../../tools/find-sync/lib/ims.mjs';
import { runSync } from '../../../tools/find-sync/lib/run.mjs';

// the run's options for each MODE input
const MODES = {
  live: {},
  'preview-only': { previewOnly: true },
  'dry-run': { dryRun: true },
};

/**
 * The Edge Delivery admin key input for a site: EDS_KEY_<SITE> (ppl-eds-git → EDS_KEY_PPL_EDS_GIT).
 * @param {string} site
 * @returns {string}
 */
export const edgeKeyName = (site) => `EDS_KEY_${site.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;

/** How many days before a key expires each run's report warns. */
export const KEY_WARN_DAYS = 30;

/**
 * When an Edge Delivery admin key expires: the `exp` of the key (a JWT), or null when it can't be
 * read. Only the expiry is read; the key isn't checked or shown.
 * @param {string} key
 * @returns {Date|null}
 */
export function keyExpiry(key) {
  try {
    const payload = JSON.parse(Buffer.from(String(key).split('.')[1], 'base64url').toString('utf8'));
    return Number.isFinite(payload.exp) ? new Date(payload.exp * 1000) : null;
  } catch {
    return null;
  }
}

/**
 * The warning for a key that expires soon (or has expired), else ''.
 * @param {string} site
 * @param {string} key
 * @param {number} [now] ms
 * @returns {string}
 */
export function keyWarning(site, key, now = Date.now()) {
  const expires = keyExpiry(key);
  if (!expires) return '';
  const days = Math.floor((expires.getTime() - now) / (24 * 60 * 60 * 1000));
  const date = expires.toISOString().slice(0, 10);
  if (days < 0) return `WARNING: the ${site} Edge Delivery key (${edgeKeyName(site)}) expired on ${date}: create a new one and deploy it`;
  if (days > KEY_WARN_DAYS) return '';
  return `WARNING: the ${site} Edge Delivery key (${edgeKeyName(site)}) expires on ${date} (in ${days} days): create a new one and deploy it`;
}

/**
 * Syncs the sites the SITES input lists (all of languages.json by default).
 * @param {Object} params The action's inputs: AEM_SERVICE_CREDENTIALS, EDS_KEY_<SITE>, SITES,
 *   MODE (live, preview-only, dry-run)
 * @param {{settings: Object, out?: function(string): void, saveBackup?: Function,
 *   clients?: {author?: Object, edge?: function(Object, string): Object}}} deps clients: test
 *   stand-ins
 * @returns {Promise<{mode: string, sites: Object[]}>}
 */
export async function syncSites(params, {
  settings, out = () => {}, saveBackup, clients = {},
}) {
  const mode = params.MODE || 'live';
  if (!MODES[mode]) throw new Error(`Unknown MODE ${mode}: live, preview-only or dry-run`);
  // SITES (FIND_SYNC_SITES in .env): e.g. "ppl-eds,ppl-eds-git"; unset (or a "$NAME" left by the
  // deploy when the .env line is missing): every site of languages.json
  const listed = /^\s*\$/.test(String(params.SITES || '')) ? '' : params.SITES;
  const sites = String(listed || Object.keys(settings.sites).join(','))
    .split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = sites.filter((s) => !settings.sites[s]);
  if (unknown.length) throw new Error(`Unknown site(s) in SITES: ${unknown.join(', ')}`);
  const missing = sites.map(edgeKeyName).filter((k) => !params[k]);
  if (!clients.author && !params.AEM_SERVICE_CREDENTIALS) missing.unshift('AEM_SERVICE_CREDENTIALS');
  if (missing.length && !clients.edge) throw new Error(`Missing inputs: ${missing.join(', ')}`);

  const log = (m) => out(`  ${m}`);
  // one AEM sign-in: for Author, and passed on with previews (Edge Delivery fetches the sheets
  // from Author with it; the admin API key carries no AEM sign-in)
  const aemToken = params.AEM_SERVICE_CREDENTIALS
    ? tokenSource(params.AEM_SERVICE_CREDENTIALS) : undefined;
  const author = clients.author || authorClient(settings.author, { token: aemToken, log });
  const done = [];
  let fragments;
  let published;
  let tagsDone = false;
  // each site on its own: one that fails (e.g. its key expired) doesn't stop the others
  // eslint-disable-next-line no-restricted-syntax
  for (const site of sites) {
    out(`\n=== ${site} (${mode}) ===`);
    const warning = clients.edge ? '' : keyWarning(site, params[edgeKeyName(site)]);
    if (warning) out(warning);
    const edge = clients.edge ? clients.edge(settings.sites[site], site)
      : edgeClient(settings.sites[site], {
        token: params[edgeKeyName(site)], contentSourceToken: aemToken, log,
      });
    try {
      // eslint-disable-next-line no-await-in-loop
      const result = await runSync({
        settings,
        siteKey: site,
        author,
        edge,
        fragments,
        published,
        // the sheets from the published fragments; the location tags are Author-wide: made with
        // the first site that gets that far; allowRemovals (by hand): no stop on big removals
        opts: {
          ...MODES[mode],
          published: true,
          tags: !tagsDone,
          allowRemovals: params.allowRemovals === true || params.allowRemovals === 'true',
        },
        out,
        saveBackup,
      });
      ({ fragments, published } = result);
      tagsDone = true;
      done.push({
        site,
        tags: result.tags,
        failed: result.failed,
        languages: result.languages,
        ...(warning && { warning }),
      });
    } catch (error) {
      out(`\nSTOPPED ${site}: ${error.message}`);
      done.push({ site, error: error.message, ...(warning && { warning }) });
    }
  }
  const stopped = done.filter((d) => d.error);
  if (stopped.length) {
    // the run counts as failed (the changes stay waiting); the sites that worked are written
    throw Object.assign(
      new Error(stopped.map((d) => `${d.site}: ${d.error}`).join('; ')),
      { sites: done },
    );
  }
  return { mode, sites: done };
}

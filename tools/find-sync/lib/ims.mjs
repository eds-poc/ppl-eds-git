/*
 * Sign-in for a technical account on AEM as a Cloud Service, with the credentials from the
 * environment's AEM Developer Console (Integrations → Create new technical account):
 * - OAuth Server-to-Server (the current type; `aem-s2s-credentials.json`): `technicalAccount`
 *   {clientId, clientSecret}, `imsEndpoint`, `scopes`. IMS gives the token for the client
 *   credentials (`/ims/token/v3`).
 * - Service credentials (JWT, deprecated by Adobe; still read): also `privateKey`, `org`, `id`,
 *   `metascopes`; a signed JWT is exchanged for the token (`/ims/exchange/jwt`).
 * The credentials may be the whole JSON, its text, or its `integration` part. No packages: Node's
 * crypto signs. Used by the App Builder app; the token is kept until 5 minutes before it expires.
 */
import { createSign } from 'node:crypto';

const base64url = (value) => Buffer.from(value).toString('base64')
  .replace(/=+$/, '').replace(/\+/g, '-')
  .replace(/\//g, '_');

const DEFAULT_IMS = 'ims-na1.adobelogin.com';

/** Scopes as a list (an array, or text split on commas or spaces). */
const scopeList = (scopes) => (Array.isArray(scopes) ? scopes : String(scopes || '').split(/[,\s]+/))
  .map((s) => String(s).trim()).filter(Boolean);

/**
 * The credentials, checked: `{type: 's2s'|'jwt', imsEndpoint, technicalAccount, ...}`.
 * @param {string|Object} credentials
 * @returns {Object}
 */
export function readCredentials(credentials) {
  let json = credentials;
  if (typeof credentials === 'string') {
    try {
      json = JSON.parse(credentials);
    } catch {
      throw new Error('The AEM credentials are not valid JSON (paste the downloaded file on one line)');
    }
  }
  const integration = json?.integration || json || {};
  const account = integration.technicalAccount || {};
  const type = integration.privateKey ? 'jwt' : 's2s';
  const missing = [];
  if (!account.clientId) missing.push('technicalAccount.clientId');
  if (!account.clientSecret) missing.push('technicalAccount.clientSecret');
  if (type === 'jwt') {
    ['org', 'id', 'metascopes'].filter((k) => !integration[k]).forEach((k) => missing.push(k));
  } else if (!scopeList(integration.scopes).length) missing.push('scopes');
  if (missing.length) throw new Error(`The AEM credentials lack ${missing.join(', ')}`);
  return { ...integration, type, imsEndpoint: integration.imsEndpoint || DEFAULT_IMS };
}

/**
 * The signed JWT IMS exchanges for an access token (JWT service credentials only).
 * @param {Object} integration From readCredentials
 * @param {number} [now] Seconds since 1970
 * @returns {string}
 */
export function signJwt(integration, now = Math.floor(Date.now() / 1000)) {
  const ims = `https://${integration.imsEndpoint}`;
  const payload = {
    exp: now + 60 * 60,
    iss: integration.org,
    sub: integration.id,
    aud: `${ims}/c/${integration.technicalAccount.clientId}`,
  };
  scopeList(integration.metascopes).forEach((scope) => { payload[`${ims}/s/${scope}`] = true; });
  const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify(payload))}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(integration.privateKey);
  return `${unsigned}.${base64url(signature)}`;
}

/**
 * The IMS request for a token: [url, form, lifetime of expires_in in ms].
 * @param {Object} integration From readCredentials
 * @returns {[string, URLSearchParams, number]}
 */
export function tokenRequest(integration) {
  const { clientId, clientSecret } = integration.technicalAccount;
  const ims = `https://${integration.imsEndpoint}`;
  if (integration.type === 'jwt') {
    const form = new URLSearchParams({
      client_id: clientId, client_secret: clientSecret, jwt_token: signJwt(integration),
    });
    // (expires_in is in milliseconds for this exchange)
    return [`${ims}/ims/exchange/jwt`, form, 1];
  }
  const form = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
    scope: scopeList(integration.scopes).join(','),
  });
  // (expires_in is in seconds here)
  return [`${ims}/ims/token/v3`, form, 1000];
}

/**
 * A function giving a valid access token for the technical account (asked again near expiry).
 * @param {string|Object} credentials The downloaded credentials
 * @param {{fetchImpl?: Function}} [options]
 * @returns {function(): Promise<string>}
 */
export function tokenSource(credentials, { fetchImpl = fetch } = {}) {
  const integration = readCredentials(credentials);
  let token = '';
  let until = 0;
  return async () => {
    if (token && Date.now() < until) return token;
    const [url, body, unit] = tokenRequest(integration);
    const resp = await fetchImpl(url, { method: 'POST', body });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json.access_token) {
      throw new Error(`IMS sign-in for the technical account failed: HTTP ${resp.status} ${json.error || ''} ${json.error_description || ''}`.trim());
    }
    token = json.access_token;
    const lifetime = json.expires_in ? Number(json.expires_in) * unit : 60 * 60 * 1000;
    until = Date.now() + lifetime - 5 * 60 * 1000;
    return token;
  };
}

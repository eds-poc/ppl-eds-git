/*
 * Sign-in for a technical account on AEM as a Cloud Service: the environment's service
 * credentials (AEM Developer Console → Integrations → Technical Accounts, a JSON with
 * `integration.technicalAccount`, `privateKey`, `org`, `id`, `metascopes`, `imsEndpoint`) give an
 * access token for Author through Adobe IMS (a signed JWT exchanged for the token). No packages:
 * Node's crypto signs. Used by the App Builder app; the token is kept until 5 minutes before it
 * expires.
 */
import { createSign } from 'node:crypto';

const base64url = (value) => Buffer.from(value).toString('base64')
  .replace(/=+$/, '').replace(/\+/g, '-')
  .replace(/\//g, '_');

/**
 * The service credentials' `integration` part (the whole JSON, its text, or the part itself).
 * @param {string|Object} credentials
 * @returns {Object}
 */
export function readCredentials(credentials) {
  const json = typeof credentials === 'string' ? JSON.parse(credentials) : credentials;
  const integration = json?.integration || json;
  const missing = ['imsEndpoint', 'org', 'id', 'privateKey', 'metascopes']
    .filter((k) => !integration?.[k]);
  if (!integration?.technicalAccount?.clientId) missing.push('technicalAccount.clientId');
  if (!integration?.technicalAccount?.clientSecret) missing.push('technicalAccount.clientSecret');
  if (missing.length) throw new Error(`The AEM service credentials lack ${missing.join(', ')}`);
  return integration;
}

/**
 * The signed JWT IMS exchanges for an access token.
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
  String(integration.metascopes).split(',').map((s) => s.trim()).filter(Boolean)
    .forEach((scope) => { payload[`${ims}/s/${scope}`] = true; });
  const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify(payload))}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(integration.privateKey);
  return `${unsigned}.${base64url(signature)}`;
}

/**
 * A function giving a valid access token for the technical account (asked again near expiry).
 * @param {string|Object} credentials The service credentials
 * @param {{fetchImpl?: Function}} [options]
 * @returns {function(): Promise<string>}
 */
export function tokenSource(credentials, { fetchImpl = fetch } = {}) {
  const integration = readCredentials(credentials);
  let token = '';
  let until = 0;
  return async () => {
    if (token && Date.now() < until) return token;
    const form = new URLSearchParams({
      client_id: integration.technicalAccount.clientId,
      client_secret: integration.technicalAccount.clientSecret,
      jwt_token: signJwt(integration),
    });
    const resp = await fetchImpl(`https://${integration.imsEndpoint}/ims/exchange/jwt`, { method: 'POST', body: form });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json.access_token) {
      throw new Error(`IMS sign-in for the technical account failed: HTTP ${resp.status} ${json.error || ''} ${json.error_description || ''}`.trim());
    }
    token = json.access_token;
    // (expires_in is in milliseconds for this exchange)
    until = Date.now() + Number(json.expires_in || 3600000) - 5 * 60 * 1000;
    return token;
  };
}

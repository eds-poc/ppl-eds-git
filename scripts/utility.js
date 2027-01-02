/*
 * Utilities: small general helpers shared by blocks and scripts (no page state), e.g. date and
 * time conversions, reading authored cells, fetching JSON with a timeout, and the logged-in
 * member's details for analytics.
 */
// (this file imports only endpoints.js, which imports nothing: auth.js imports from it, so the
// login token is read here, not there)
import apiUrl from './endpoints.js';

// where the login token (a JWT) is kept (the login modal stores it, see setToken in auth.js)
export const TOKEN_KEY = 'token';

/**
 * The stored login token, or '' (none, or no storage).
 * @returns {string}
 */
export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

/*
 * The logged-in member's details for analytics (scripts/adobe-datalayer.js): the membership number,
 * the points and the SHA-256 hashes of the email and the phone, read from GetProfile once, when the
 * visitor logs in (scripts/account-forms.js), and kept in localStorage so no page waits for the
 * API. The email and the phone themselves are never kept. They belong to the token they were read
 * with, and go when it goes (logout, an expired token: clearToken in scripts/auth.js).
 * readProfile() is the one GetProfile call: also for a page that shows the profile at once (the
 * checkout's prefill), which keeps nothing.
 */
// where the logged-in member's details are kept; they go with the token
export const MEMBER_KEY = 'ppl-member';

// how long logging in waits for the profile before the page moves on without it
const PROFILE_TIMEOUT_MS = 5000;

/**
 * Removes the member's kept details (logout, an expired token).
 */
export function forgetMember() {
  try {
    localStorage.removeItem(MEMBER_KEY);
  } catch { /* nothing kept */ }
}

/**
 * An email as Launch's `Email_LC_SHA256` identity expects it before hashing: trimmed, lowercase.
 * @param {*} email
 * @returns {string} '' without an email
 */
function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/**
 * A phone as Launch's `Phone_SHA256_E.164` identity expects it before hashing: E.164, the country
 * code and the number as digits after a "+", without the number's leading 0 (852 + "9123 4567" →
 * "+85291234567", 44 + "07700 900123" → "+447700900123").
 * @param {*} countryCode e.g. 852, "+852"
 * @param {*} phone
 * @returns {string} '' without a country code or a number
 */
function normalizePhone(countryCode, phone) {
  const code = String(countryCode ?? '').replace(/\D/g, '');
  const number = String(phone ?? '').replace(/\D/g, '').replace(/^0+/, '');
  return code && number ? `+${code}${number}` : '';
}

/**
 * Which token the details belong to: the end of its signature (unique to each token).
 * @param {string} token
 * @returns {string}
 */
function tokenKey(token) {
  return String(token).split('.')[2]?.slice(-16) || '';
}

/**
 * The member's kept details for a token, or null (none kept, or kept for another token).
 * @param {string} token
 * @returns {{stMemberId: string, currentPoints: number|undefined, hashedEmail: string,
 *   hashedPhone: string}|null}
 */
export function readMember(token) {
  try {
    const saved = JSON.parse(localStorage.getItem(MEMBER_KEY) || 'null');
    return saved && saved.key === tokenKey(token) ? saved.member : null;
  } catch {
    return null;
  }
}

/**
 * The member's profile (GetProfile) for a token, as the API answers it, for the page that asks
 * (e.g. the checkout's prefill); nothing is kept. Gives up after PROFILE_TIMEOUT_MS.
 * @param {string} token A valid login token
 * @returns {Promise<object|null>} the profile, or null (refused, an error, no answer in time)
 */
export async function readProfile(token) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROFILE_TIMEOUT_MS);
  try {
    const resp = await fetch(apiUrl('getProfile'), {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    const profile = resp.ok ? await resp.json() : null;
    if (!profile || typeof profile !== 'object' || Number(profile.serviceResponseCode) >= 400) return null;
    return profile;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The SHA-256 of a text, as lowercase hex.
 * @param {string} text
 * @returns {Promise<string>}
 */
export async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Reads the member's profile (GetProfile) with a token and keeps their details for it: called on
 * login. Gives up after PROFILE_TIMEOUT_MS; nothing is kept when the profile can't be read.
 * @param {string} token A valid login token
 * @returns {Promise<object|null>} the kept details, or null
 */
export async function storeMember(token) {
  const profile = await readProfile(token);
  if (!profile) return null;
  try {
    const email = normalizeEmail(profile.userName);
    const phone = normalizePhone(profile.countryPhoneCode, profile.phone);
    const points = Number(profile.points);
    const member = {
      stMemberId: profile.membershipID ? String(profile.membershipID) : '',
      currentPoints: profile.points === null || profile.points === undefined
        || Number.isNaN(points) ? undefined : points,
      hashedEmail: email ? await sha256(email) : '',
      hashedPhone: phone ? await sha256(phone) : '',
    };
    localStorage.setItem(MEMBER_KEY, JSON.stringify({ key: tokenKey(token), member }));
    return member;
  } catch {
    // the hashing or the storage failed (e.g. storage blocked)
    return null;
  }
}

/**
 * Whether the page is open on the AEM author instance (author-p<program>-e<env>.adobeaemcloud.com),
 * directly or in Universal Editor. Authors edit the page there, so pages that send visitors away
 * (no cart, members only, a partner's login) stay put.
 * @returns {boolean}
 */
export function isAuthorInstance() {
  const { hostname } = window.location;
  return hostname.startsWith('author-') && hostname.endsWith('.adobeaemcloud.com');
}

/**
 * Text, trimmed, its runs of spaces made one.
 * @param {*} value
 * @returns {string}
 */
export function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * An authored cell's text with its lines (paragraphs, list items, line breaks) as commas, for a
 * list written one item per line or comma-separated.
 * @param {HTMLElement} cell
 * @returns {string}
 */
export function cellText(cell) {
  const copy = cell.cloneNode(true);
  copy.querySelectorAll('br').forEach((br) => br.replaceWith(','));
  copy.querySelectorAll('p, li').forEach((line) => line.append(','));
  return copy.textContent;
}

/**
 * A date and time at a place as ISO 8601 UTC without milliseconds: 2026-11-20 at 1600 in Hong
 * Kong is "2026-11-20T08:00:00Z". Without a time zone, the browser's.
 * @param {string} date YYYY-MM-DD
 * @param {string} time HHmm
 * @param {string} [timeZone] The place's IANA time zone, e.g. Asia/Hong_Kong
 * @returns {string}
 */
export function toUtcDateTime(date, time, timeZone) {
  const [year, month, day] = date.split('-').map(Number);
  const wanted = Date.UTC(year, month - 1, day, Number(time.slice(0, 2)), Number(time.slice(2)));
  // the zone's offset from UTC at an instant (ms), from the time it shows then
  const offset = (at) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(at)).map((p) => [p.type, p.value]));
    const shown = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    return shown - at;
  };
  // (twice: the first guess can be on the other side of a daylight saving change)
  const guess = wanted - offset(wanted);
  return new Date(wanted - offset(guess)).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * The days from today at a place to a date: 0 for today, 2 for the day after tomorrow. Without a
 * time zone, today is the browser's.
 * @param {string} date YYYY-MM-DD
 * @param {string} [timeZone] The place's IANA time zone, e.g. Asia/Hong_Kong
 * @returns {number}
 */
export function daysUntil(date, timeZone) {
  // today's date at the place as YYYY-MM-DD (as en-CA writes a date)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
  const dayMs = 24 * 60 * 60 * 1000;
  return Math.round((Date.parse(date) - Date.parse(today)) / dayMs);
}

// the months as the GA4 events write a date (see toCheckInDate)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A date as the GA4 events write it: DD-MMM-YYYY (2026-11-19 → 19-Nov-2026), '' for another value.
 * @param {string} date YYYY-MM-DD
 * @returns {string}
 */
export function toCheckInDate(date) {
  const [, y, m, d] = String(date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/) || [];
  return y && MONTHS[Number(m) - 1] ? `${d}-${MONTHS[Number(m) - 1]}-${y}` : '';
}

/**
 * A stable filter key for a value: lower case, words joined by dashes.
 * @param {string} value
 * @returns {string}
 */
export function toKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Fetches JSON, giving up after `timeout` ms. With `body`, it's a POST of that object as JSON. A
 * `signal` cancels it early (e.g. a newer request replaces it). Rejects with an Error carrying
 * `status` (HTTP status, 0 for a network failure, the timeout or a cancel); an answer that isn't
 * JSON, or a 200 with the service's error object (`{ errorCode, message }`, or nested as
 * `{ error: { errorCode, message, details } }`, kept as the Error's `service`), is a failure too.
 * A POST carries the login token (see getToken in auth.js) as `Authorization: Bearer <jwt>`, when
 * there's one (a guest's goes without it).
 * @param {string} url
 * @param {number} timeout
 * @param {{body?: Object, signal?: AbortSignal}} [options]
 * @returns {Promise<Object>}
 */
export async function fetchJson(url, timeout, { body, signal } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  signal?.addEventListener('abort', () => controller.abort(), { once: true });
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      ...(body && {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(getToken() && { Authorization: `Bearer ${getToken()}` }),
        },
        body: JSON.stringify(body),
      }),
    });
    if (!resp.ok) throw Object.assign(new Error(`HTTP ${resp.status}`), { status: resp.status });
    const json = await resp.json();
    const failure = json?.errorCode ? json : json?.error && typeof json.error === 'object' && json.error;
    if (failure) {
      throw Object.assign(new Error(`${failure.errorCode || 'error'}: ${failure.message || ''}`), { status: resp.status, service: failure });
    }
    return json;
  } catch (error) {
    if (error.status === undefined) error.status = 0;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

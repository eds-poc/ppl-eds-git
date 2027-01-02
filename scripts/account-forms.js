/*
 * Account forms: the Form blocks whose button row has an `action:`, sent as JSON to their API on
 * submit (blocks/form/form.js loads this script on the first send). The button is busy until the
 * answer is in; a refusal's message shows under the button.
 * - `action: login`: `{ username, password, rememberMe }` to the Login API. A success answers the
 *   token in its `Authorization: Bearer <jwt>` response header (read from response.headers;
 *   else the body's `jwt`), and the member's `memberStatusCode`: other than 1028, the membership
 *   is inactive and the System Alert shows (scripts/member-status.js). Otherwise a `jwt` that
 *   is well formed and not expired (scripts/auth.js) logs the visitor in: the token is
 *   stored, the member's details for analytics are kept (scripts/utility.js), the data layers get
 *   the login (Adobe's "login success", GA4's `login`: trackLogin), and the page
 *   reloads, its header then logged in (or the visitor goes to the page in the
 *   address's `redirectUrl`, the members' page they came from). A refusal answers `{ error: {
 *   code, message, details: { downstreamCode, downstreamMessage } } }` (the ppg-app Login; the
 *   older `{ errorCode, message }` and `{ error }` are read too: refusalOf).
 * - `action: forgot-password`: `{ lastName, email }` to the ForgotPassword API. A refusal answers
 *   `{ resetCode: 'E…', resetMsg }` (with HTTP 200) or `{ error, fields }`; otherwise the email is
 *   sent: the fields give way to the success message (the row's `success:`, else the default).
 */
import apiUrl from './endpoints.js';
import { translate } from './i18n.js';
import { isTokenValid, redirectTarget, setToken } from './auth.js';
import { pushEvent } from './adobe-datalayer.js';
import { pushGtagEvent, trackAllError } from './gtag-datalayer.js';
import { storeMember } from './utility.js';
import { isInactiveMember, showInactiveMember } from './member-status.js';

/**
 * GA4's `login` (window.dataLayer, scripts/gtag-datalayer.js) after a successful login: how (by
 * email), the member's ST Member ID ('' without one) and their residence country's code ('' for
 * now: GetProfile gives only the country's name).
 * @param {string} userId The ST Member ID
 */
function trackLogin(userId) {
  pushGtagEvent('login', {
    method: 'email',
    user_id: userId,
    user_properties: {
      residence_country_code: '',
    },
  });
}

/**
 * Posts a form's data as JSON with its button busy, then hands the answer to `done`; a network
 * failure shows the connection message. An error shown (not a success) is also GA4's all_error,
 * with the service's code when `done` gives one.
 * @param {HTMLFormElement} form
 * @param {string} endpoint An endpoint name (scripts/endpoints.js)
 * @param {object} body
 * @param {(answer: {res: Response, data: *},
 *   show: (text: string, success?: boolean, code?: string) => void) => void} done
 * @returns {Promise<void>}
 */
function send(form, endpoint, body, done) {
  const button = form.querySelector('button[type="submit"]');
  const status = form.querySelector('.form-status');
  if (!button || button.disabled) return Promise.resolve();
  const show = (text, success = false, code = '') => {
    if (text && !success) trackAllError(text, code);
    if (!status) return;
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle('is-success', success);
  };
  const label = button.textContent;
  button.disabled = true;
  button.textContent = translate('formSending');
  show('');

  return fetch(apiUrl(endpoint), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
    .then((res) => res.json().catch(() => null).then((data) => done({ res, data }, show)))
    .catch(() => show(translate('formNetworkError')))
    .finally(() => {
      button.disabled = false;
      button.textContent = label;
    });
}

/**
 * A refusal's message and code, in either of the services' answers: `{ errorCode, message }` or
 * `{ error: 'text' }` (app_demo), or `{ error: { code, message, details: { downstreamCode,
 * downstreamMessage } } }` (ppg-app, e.g. Login: the member service's own message and code first).
 * @param {*} data The answer
 * @returns {{message: string, code: string}}
 */
function refusalOf(data) {
  const { error } = data || {};
  if (error && typeof error === 'object') {
    return {
      message: String(error.details?.downstreamMessage || error.message || ''),
      code: String(error.details?.downstreamCode || error.code || ''),
    };
  }
  return {
    message: String(data?.message || (typeof error === 'string' ? error : '') || ''),
    code: String(data?.errorCode || ''),
  };
}

/**
 * A login answer's token: its `Authorization` header (response.headers, `Bearer ` optional), else
 * the body's `jwt`, for when the browser can't read the header (it must be
 * listed in Access-Control-Expose-Headers). A successful answer with neither says so in the
 * console.
 * @param {Response} res
 * @param {*} data The answer's body
 * @returns {string}
 */
function loginTokenOf(res, data) {
  const header = (res.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const token = header || (typeof data?.jwt === 'string' ? data.jwt.trim() : '');
  if (res.ok && !token) {
    // eslint-disable-next-line no-console
    console.warn('Login: no token in the answer (neither a readable Authorization header nor jwt)');
  }
  return token;
}

/**
 * The value of the form's field of a type (by type, so whatever its label in each language).
 * @param {HTMLFormElement} form
 * @param {string} type
 * @returns {string}
 */
function valueOf(form, type) {
  return form.querySelector(`input[type="${type}"]`)?.value.trim() || '';
}

/**
 * Login: the email as `username`, the password and `rememberMe` (the Remember me checkbox, true or
 * false); logged in by a valid JWT, from the answer's
 * Authorization header (the page reloads, so the header shows the account badge).
 * @param {HTMLFormElement} form
 * @returns {Promise<void>}
 */
function login(form) {
  const password = form.querySelector('input[type="password"]');
  if (!password) return Promise.resolve();
  // Remember me (the form's one checkbox, whatever its label's language): rememberMe true / false
  const rememberMe = !!form.querySelector('input[type="checkbox"]')?.checked;
  const body = { username: valueOf(form, 'email'), password: password.value, rememberMe };
  return send(form, 'login', body, ({ res, data }, show) => {
    const token = loginTokenOf(res, data);
    if (res.ok && token && isTokenValid(token)) {
      setToken(token);
      password.value = '';
      // an inactive membership (a memberStatusCode other than 1028): the System Alert instead of
      // the logged-in page (Continue logs out again; scripts/member-status.js)
      if (isInactiveMember(data)) {
        showInactiveMember({
          token, email: valueOf(form, 'email'), trigger: form.querySelector('button[type="submit"]'),
        });
        return Promise.resolve();
      }
      // the member's details for analytics, kept before the page moves on (the button stays
      // busy meanwhile; at most a few seconds, then the page moves on without them)
      return storeMember(token).then((member) => {
        // the data layer's "login success" link click, with the member's identities kept just now
        const eventName = 'login success';
        pushEvent('web.webInteraction.linkClicks', eventName, {
          web: { webInteraction: { name: eventName, type: 'other', linkClicks: { value: 1 } } },
        });
        // the GA4 login: the ST Member ID (blank without the profile)
        trackLogin(member?.stMemberId || '');
        // back to the members' page the visitor came from (replacing the home page in the history)
        const target = redirectTarget();
        if (target) window.location.replace(target);
        else window.location.reload();
      });
    }
    // a refusal (its message), or an answer whose token is missing, broken or expired
    const refusal = refusalOf(data);
    show((!token && refusal.message) || translate('loginError'), false, refusal.code);
    return Promise.resolve();
  });
}

/**
 * Forgot password: the last name and email; on success the fields give way to the success message,
 * and the form is fresh again once the modal closes.
 * @param {HTMLFormElement} form
 * @returns {Promise<void>}
 */
function forgotPassword(form) {
  const body = { lastName: valueOf(form, 'text'), email: valueOf(form, 'email') };
  return send(form, 'forgotPassword', body, ({ res, data }, show) => {
    const refused = !res.ok || data?.error || data?.errorCode || /^E/i.test(data?.resetCode || '');
    if (refused) {
      show(
        data?.resetMsg || data?.message || data?.error || translate('formError'),
        false,
        data?.errorCode || data?.resetCode,
      );
      return;
    }
    form.classList.add('is-sent');
    show(form.dataset.success || translate('forgotPasswordSent'), true);
    form.closest('dialog')?.addEventListener('close', () => {
      form.reset();
      form.classList.remove('is-sent');
      show('');
    }, { once: true });
  });
}

const ACTIONS = { login, 'forgot-password': forgotPassword };

/**
 * Sends a form by its `action:` (data-action); an unknown action does nothing.
 * @param {HTMLFormElement} form
 * @returns {Promise<void>}
 */
// eslint-disable-next-line import/prefer-default-export
export function submitAction(form) {
  return ACTIONS[form.dataset.action]?.(form) || Promise.resolve();
}

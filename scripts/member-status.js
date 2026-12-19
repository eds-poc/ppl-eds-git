/*
 * The member's status after logging in (the Login answer's `memberStatusCode`): any code other than
 * the active one (1028) shows the source's System Alert, "Your membership is inactive.", with
 * Resend Verification Email (the ResendActivationLink API, the loader on and the button disabled
 * while it's sent; then its message under the buttons) and Continue. Continue, the close button and
 * Esc log the member out (the token cleared): an inactive member doesn't stay logged in.
 */
import apiUrl from './endpoints.js';
import { translate } from './i18n.js';
import { clearToken } from './auth.js';
import { openModal } from './modal-dialog.js';
import { hideLoader, showLoader } from './scripts.js';
import { trackAllError } from './gtag-datalayer.js';

// the Login answer's memberStatusCode of an active member
export const ACTIVE_MEMBER_STATUS = '1028';

// the source's exclamation in a circle (Font Awesome light circle-exclamation), 48px
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" focusable="false"><circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" stroke-width="3"/><path d="M24 12v16" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/><circle cx="24" cy="35" r="2.4" fill="currentColor"/></svg>';

let alerts = 0;

/**
 * Whether the Login answer's member status is not the active one (no status: active, as before).
 * @param {*} data The Login answer
 * @returns {boolean}
 */
export function isInactiveMember(data) {
  const status = data?.memberStatusCode;
  return status !== undefined && status !== null && status !== ''
    && String(status) !== ACTIVE_MEMBER_STATUS;
}

/**
 * An element with a class and text.
 * @param {string} tag
 * @param {string} className
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * The ResendActivationLink API's refusal message: `{ error: { message, details } }`, else
 * `{ message }`.
 * @param {*} data
 * @returns {{message: string, code: string}}
 */
function refusalOf(data) {
  const error = data?.error && typeof data.error === 'object' ? data.error : null;
  return {
    message: String(error?.details?.downstreamMessage || error?.message || data?.message || ''),
    code: String(error?.details?.downstreamCode || error?.code || data?.errorCode || ''),
  };
}

/**
 * Sends the verification email again: the loader on and the button disabled meanwhile; on
 * success the button stays disabled and the message shows in green, otherwise the refusal in red
 * and the button is back.
 * @param {HTMLButtonElement} button
 * @param {HTMLElement} result
 * @param {{token: string, email: string}} member
 */
async function resend(button, result, { token, email }) {
  button.disabled = true;
  result.textContent = '';
  result.classList.remove('is-success', 'is-error');
  showLoader();
  let sent = false;
  let message = '';
  let code = '';
  try {
    const res = await fetch(apiUrl('resendActivationLink'), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ mbrEmailId: email }),
    });
    const data = await res.json().catch(() => null);
    sent = res.ok && !data?.error;
    if (!sent) ({ message, code } = refusalOf(data));
  } catch {
    message = translate('formNetworkError');
  } finally {
    hideLoader();
  }
  if (sent) {
    result.textContent = translate('memberResendSent');
    result.classList.add('is-success');
    return;
  }
  result.textContent = message || translate('memberResendError');
  result.classList.add('is-error');
  trackAllError(result.textContent, code);
  button.disabled = false;
}

/**
 * Shows the System Alert for an inactive membership, the member just logged in (their token
 * stored): Resend Verification Email, or Continue (logged out). Closing it by its button or Esc
 * also logs out.
 * @param {{token: string, email: string, trigger?: HTMLElement}} member The login's token and
 *   email, and what opened it (focus goes back there)
 * @returns {Promise<HTMLDialogElement|null>}
 */
export async function showInactiveMember({ token, email, trigger }) {
  alerts += 1;
  const dialog = await openModal({
    // a new one each time: its Resend button and message start afresh
    key: `member-inactive-${alerts}`,
    trigger,
    content: () => {
      const title = el('h4', '', translate('memberAlertTitle'));
      const icon = el('div', 'member-alert-icon');
      icon.innerHTML = ICON;
      const heading = el('p', 'member-alert-heading', translate('memberInactive'));
      const text = el('p', 'member-alert-text', translate('memberInactiveText'));
      const actions = el('div', 'member-alert-actions');
      const resendButton = el('button', 'button primary', translate('memberResend'));
      resendButton.type = 'button';
      const continueButton = el('button', 'button accent', translate('memberContinue'));
      continueButton.type = 'button';
      actions.append(resendButton, continueButton);
      const result = el('p', 'member-alert-result');
      result.setAttribute('role', 'status');
      resendButton.addEventListener('click', () => resend(resendButton, result, { token, email }));
      continueButton.addEventListener('click', () => continueButton.closest('dialog')?.close());
      const content = [title, icon, heading, text, actions, result];
      // centred, its text centred (styles/modal.css)
      content.styles = ['member-alert'];
      return content;
    },
  });
  // Continue, the close button or Esc: logged out
  dialog?.addEventListener('close', () => clearToken(), { once: true });
  return dialog;
}

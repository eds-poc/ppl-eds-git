import { PAGE_VIEW, pushEvent, setPageDetails } from '../../scripts/adobe-datalayer.js';
import { buildForm } from '../../scripts/forms.js';
import prepareFormRows from '../../scripts/form-rows.js';
import { pushGtagEvent } from '../../scripts/gtag-datalayer.js';
import { sha256 } from '../../scripts/utility.js';

/*
 * The sign up form's fields: the Register API's keys and value types, and the source's rules. The
 * authoring only gives each field's label, placeholder, required and error texts (see README).
 */
const FIELDS = {
  title: { type: 'select', key: 'title' },
  firstName: {
    type: 'text', key: 'firstName', required: true, settings: { rule: 'name', 'max length': 50, 'new row': '' },
  },
  lastName: {
    type: 'text', key: 'lastName', required: true, settings: { rule: 'name', 'max length': 200 },
  },
  countryOfResidence: {
    type: 'country', key: 'countryOfResidence', required: true, settings: { value: 'countryId' },
  },
  // the code (countryPhoneCode) and the number (phone), +1 (US) to start with, following the
  // country of residence; the number: numbers only (the number keypad on phones), at most 12
  phone: {
    type: 'phone',
    key: 'phone',
    required: true,
    settings: {
      'prefix key': 'countryPhoneCode', 'prefix default': '+1 (US)', rule: 'digits', 'max length': 12,
    },
  },
  email: {
    type: 'email', key: 'email', required: true, settings: { 'max length': 200 },
  },
  confirmEmail: {
    type: 'email', key: 'confirmEmail', required: true, settings: { match: 'email', 'max length': 200 },
  },
  password: {
    type: 'password', key: 'password', required: true, settings: { rule: 'password' },
  },
  confirmPassword: {
    type: 'password', key: 'confirmPassword', required: true, settings: { match: 'password' },
  },
  isReceivePromotion: { type: 'checkbox', key: 'isReceivePromotion', settings: { 'value type': 'boolean' } },
  isAgree: {
    type: 'checkbox', key: 'isAgree', required: true, settings: { 'value type': 'boolean' },
  },
};

// the Register API's channel for this site
const CHANNEL = 'ibe-ppl';

/**
 * The Register API's body (ppg-app Register): every value as a string, the phone code's digits
 * only ("+91" → "91"), the checkboxes as "true" / "false", and `isGDPR` with the Terms &
 * Conditions and Privacy Policy acceptance.
 * @param {object} values The form's values (collectValues)
 * @returns {object}
 */
function payload(values) {
  const text = (value) => (value === undefined || value === null ? '' : String(value));
  const flag = (value) => String(value === true || value === 'true');
  return {
    email: text(values.email),
    confirmEmail: text(values.confirmEmail),
    password: text(values.password),
    confirmPassword: text(values.confirmPassword),
    firstName: text(values.firstName),
    lastName: text(values.lastName),
    title: text(values.title),
    countryOfResidence: text(values.countryOfResidence),
    countryPhoneCode: text(values.countryPhoneCode).replace(/\D/g, ''),
    phone: text(values.phone),
    isAgree: flag(values.isAgree),
    isGDPR: flag(values.isAgree),
    isReceivePromotion: flag(values.isReceivePromotion),
    channel: CHANNEL,
  };
}

/**
 * The data layer's "page load" page view for the sign up page: the page's name and site section,
 * and the form's first step.
 */
function trackPageLoad() {
  // the page's name and site section, for this event and every one after it
  const pageName = 'sign up | plaza premium lounge';
  setPageDetails({
    pageName,
    siteSection: 'signup',
  });
  const formName = 'signup';
  pushEvent(PAGE_VIEW, 'page load', {
    web: {
      webPageDetails: {
        name: pageName,
      },
    },
    _plazapremiumloungemanagementli: {
      formDetails: {
        formName,
        formStepName: `${formName} start`,
      },
    },
  });
}

/**
 * The data layer's link click for Create Account (the form's submit), as the form is sent (every
 * field valid): the form's create account step.
 */
function trackCreateAccount() {
  const eventName = 'create account';
  const formName = 'signup';
  pushEvent('web.webInteraction.linkClicks', eventName, {
    web: {
      webInteraction: {
        name: eventName,
        type: 'other',
        linkClicks: {
          value: 1,
        },
      },
    },
    _plazapremiumloungemanagementli: {
      formDetails: {
        formName,
        formStepName: `${formName} ${eventName}`,
      },
    },
  });
}

/**
 * The data layer's link click for a successful sign up (the Register API accepted it): the form's
 * success step, the sign up source and the new member's identities, when there: the answer's
 * membershipID, and the SHA-256 of its userName (the email) and phone (scripts/utility.js).
 * @param {Object} data The Register API's answer
 */
async function trackSignupSuccess(data) {
  const eventName = 'signup success';
  const email = data?.userName;
  const phone = data?.phone;
  const hashedEmail = email ? await sha256(email) : '';
  const hashedPhone = phone ? await sha256(phone) : '';
  const identities = {};
  if (data?.membershipID) identities.stMemberId = String(data.membershipID);
  if (hashedEmail) identities.hashedEmail = hashedEmail;
  if (hashedPhone) identities.hashedPhone = hashedPhone;
  const details = {
    formDetails: {
      formName: 'signup',
      formStepName: eventName,
    },
    userInfo: {
      signupSource: 'ppl',
    },
  };
  if (Object.keys(identities).length) details.identities = identities;
  pushEvent('web.webInteraction.linkClicks', eventName, {
    web: {
      webInteraction: {
        name: eventName,
        type: 'other',
        linkClicks: {
          value: 1,
        },
      },
    },
    _plazapremiumloungemanagementli: details,
  });
}

/**
 * GA4's `sign_up` (window.dataLayer, scripts/gtag-datalayer.js), once the Register API has
 * accepted the sign up: how (by email), the new Smart Traveller member's ID (the answer's
 * membershipID, '' without one) and their residence country's code (the answer's
 * residentCountryCode, '' without one).
 * @param {Object} data The Register API's answer
 */
function trackSignUp(data) {
  pushGtagEvent('sign_up', {
    method: 'email',
    user_id: data?.membershipID ? String(data.membershipID) : '',
    user_properties: {
      residence_country_code: data?.residentCountryCode || '',
    },
  });
}

/**
 * Decorates the Signup Form block: the sign up form (the source /en-uk/sign-up). One authored row
 * per field (Field | Label | Placeholder | Required | Error), one-cell rows as text, and the rows
 * submit / error. Sent to the Register API (endpoint signUp), then the confirmation page in the
 * visitor's language. Fields half width from 992px (Title alone), one column below.
 * @param {Element} block The Signup Form block element
 */
export default function decorate(block) {
  // Universal Editor's rows as Document Authoring's (see scripts/form-rows.js)
  const instrument = prepareFormRows(block, FIELDS);
  const { form } = buildForm(block, {
    fields: FIELDS,
    action: 'signUp',
    payload,
    // the confirmation page in the visitor's language site (/zh-cn/… on /zh-cn/sign-up)
    redirect: 'sign-up-successful-page',
    defaultWidth: 'half',
    submit: { classes: ['tertiary'], fullWidthMobile: true },
  });
  instrument(form);
  block.replaceChildren(form);
  // the data layer's "page load", once the form is shown
  trackPageLoad();
  // the data layer's Create Account click, as the form is sent (forms:submit: after the checks)
  form.addEventListener('forms:submit', trackCreateAccount);
  // the successful sign up, with the Register API's answer (before the next page): the Adobe data
  // layer's signup success and GA4's sign_up
  form.addEventListener('forms:success', (e) => {
    trackSignupSuccess(e.detail.data);
    trackSignUp(e.detail.data);
  });
}

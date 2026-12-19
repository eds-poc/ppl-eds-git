import { PAGE_VIEW, pushEvent, setPageDetails } from '../../scripts/adobe-datalayer.js';
import { buildForm } from '../../scripts/forms.js';
import prepareFormRows from '../../scripts/form-rows.js';

/*
 * The contact us form's fields: the keys sent and the source's rules. The authoring only gives each
 * field's label, placeholder (and the dropdowns' options), required and error texts (see README).
 */
const FIELDS = {
  // the countries (GetCountries), sent as their countryCode; the authored "Others" stays last
  location: {
    type: 'select',
    key: 'location',
    required: true,
    settings: { source: 'countries', value: 'countryCode', 'keep last option': '' },
  },
  typeOfEnquiry: { type: 'select', key: 'typeOfEnquiry', required: true },
  title: { type: 'select', key: 'title' },
  firstName: {
    type: 'text', key: 'firstName', required: true, settings: { 'max length': 200 },
  },
  lastName: {
    type: 'text', key: 'lastName', required: true, settings: { 'max length': 200 },
  },
  // the contact number: numbers only (the number keypad on phones), at most 12, no country code
  contactNumber: {
    type: 'tel', key: 'contactNumber', required: true, settings: { rule: 'digits', 'max length': 12 },
  },
  countryOfResidence: {
    type: 'country', key: 'countryOfResidence', required: true, settings: { 'value type': 'number' },
  },
  // the second column starts here
  email: {
    type: 'email', key: 'email', required: true, newColumn: true, settings: { 'max length': 200 },
  },
  bookingReference: { type: 'text', key: 'bookingReference', settings: { 'max length': 200 } },
  message: { type: 'textarea', key: 'message', settings: { rows: 12 } },
  subscribeNewsletter: { type: 'checkbox', key: 'subscribeNewsletter', settings: { 'value type': 'boolean' } },
  consent: {
    type: 'checkbox', key: 'consent', required: true, settings: { 'value type': 'boolean' },
  },
};

// the captcha token's key in the values (it goes under all three of the API's token keys)
const CAPTCHA_TOKEN = 'captchaToken';

/**
 * The contact-us API's body: the form's fields by their keys, in the form's value types (the
 * country of residence's id a number, the checkboxes true / false), `subject` the Type of Enquiry,
 * and the captcha token as `captchaToken`, `hCaptchaToken` and `h-captcha-response`.
 * @param {object} values The form's values (collectValues), with the captcha token
 * @returns {object}
 */
function payload(values) {
  const token = values[CAPTCHA_TOKEN] ?? '';
  return {
    location: values.location,
    typeOfEnquiry: values.typeOfEnquiry,
    title: values.title,
    firstName: values.firstName,
    lastName: values.lastName,
    contactNumber: values.contactNumber,
    countryOfResidence: values.countryOfResidence,
    email: values.email,
    bookingReference: values.bookingReference,
    subject: values.typeOfEnquiry,
    message: values.message,
    subscribeNewsletter: values.subscribeNewsletter,
    consent: values.consent,
    captchaToken: token,
    hCaptchaToken: token,
    'h-captcha-response': token,
  };
}

/**
 * The data layer's "page load" page view for the contact us page: the page's name and site
 * section, an empty booking ID (no booking when the page opens) and the form's first step.
 */
function trackPageLoad() {
  // the page's name and site section, for this event and every one after it
  const pageName = 'contact us';
  setPageDetails({
    pageName,
    siteSection: 'home',
  });
  pushEvent(PAGE_VIEW, 'page load', {
    web: {
      webPageDetails: {
        name: pageName,
      },
    },
    _plazapremiumloungemanagementli: {
      bookingInfo: {
        bookingId: '',
      },
      formDetails: {
        formName: pageName,
        formStepName: `${pageName} start`,
      },
    },
  });
}

/**
 * The data layer's link click for Submit, as the form is sent (every field valid and the captcha
 * ticked): an empty booking ID and the form's submit step.
 */
function trackSubmit() {
  const formName = 'contact us';
  const eventName = `${formName} submit`;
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
      bookingInfo: {
        bookingId: '',
      },
      formDetails: {
        formName,
        formStepName: eventName,
      },
    },
  });
}

/**
 * Decorates the Contact Form block: the contact us form (the source /en-uk/contact-us). One
 * authored row per field (Field | Label | Placeholder | Required | Error), one-cell rows as text,
 * and the rows submit / success / error, and captcha (its Error cell: the message when the box
 * isn't ticked). Two columns from 768px (Email Address starts the second), a captcha before the
 * button (scripts/captcha.js), sent to the contact endpoint.
 * @param {Element} block The Contact Form block element
 */
export default function decorate(block) {
  // Universal Editor's rows as Document Authoring's (see scripts/form-rows.js)
  const instrument = prepareFormRows(block, FIELDS);
  const { form } = buildForm(block, {
    fields: FIELDS,
    action: 'contact',
    payload,
    captcha: { key: CAPTCHA_TOKEN },
    // a successful send: the form emptied, and the success message in a Thank You! dialog
    successDialog: true,
    submit: { classes: ['secondary', 'large', 'full-width'] },
  });
  instrument(form);
  block.replaceChildren(form);
  // the data layer's "page load", once the form is shown
  trackPageLoad();
  // the data layer's Submit click, as the form is sent (forms:submit comes after the checks)
  form.addEventListener('forms:submit', trackSubmit);
}

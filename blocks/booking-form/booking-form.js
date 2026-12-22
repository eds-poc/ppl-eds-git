import {
  buildForm, datePickerOf, fieldElement, getCountries, setFieldError, setFieldRequired,
} from '../../scripts/forms.js';
import buildDatePicker from '../../scripts/date-picker.js';
import { formatDate } from '../../scripts/booking.js';
import { CAPTCHA_KEY } from '../../scripts/captcha.js';
import { DEFAULT_SITE, getSiteFolder, translate } from '../../scripts/i18n.js';
import prepareFormRows from '../../scripts/form-rows.js';

/*
 * The forms' fields: the keys sent and the source's rules. The authoring gives each field's label,
 * placeholder (the dropdowns' and the services' options, the stepper's unit), required and error
 * texts (see README). The fields both forms share first.
 */
const PERSON = {
  emailAddress: {
    type: 'email', key: 'emailAddress', required: true, settings: { 'max length': 200 },
  },
  title: { type: 'select', key: 'title', required: true },
  firstName: {
    type: 'text', key: 'firstName', required: true, settings: { 'max length': 200 },
  },
  lastName: {
    type: 'text', key: 'lastName', required: true, settings: { 'max length': 200 },
  },
  // numbers only (the number keypad on phones), at most 12, no country code
  contactNumber: {
    type: 'tel', key: 'contactNumber', required: true, settings: { rule: 'digits', 'max length': 12 },
  },
  // the countries (getCountries), sent as their countryCode
  locationOfService: { type: 'select', key: 'locationOfService', required: true },
  // the chosen country's areas (the area sheet), sent as their Value
  areaOfService: { type: 'select', key: 'locationOfServiceCity' },
  servicesRequired: { type: 'checkboxes', key: 'servicesRequired', required: true },
  // the second column starts here
  noOfAdults: {
    type: 'select', key: 'noOfAdults', required: true, newColumn: true, settings: { width: 'half', 'value type': 'number' },
  },
  noOfChildren: {
    type: 'select', key: 'noOfChildren', settings: { width: 'half', 'value type': 'number' },
  },
  serviceStartDate: {
    type: 'date', key: 'serviceStartDate', required: true, settings: { 'min date': 'today', picker: '' },
  },
  consent: {
    type: 'checkbox', key: 'consent', required: true, settings: { 'value type': 'boolean' },
  },
};

// a time stepper: − and + by half an hour from a start (minutes in the day)
const timeAt = (key, minutes, extra = {}) => ({
  type: 'stepper',
  key,
  settings: {
    format: 'time', step: 30, default: minutes, ...extra,
  },
});

// the areas of service: one row per area (countryCode, Value, a name per language)
const AREAS_SHEET = '/data/area-of-service.json';
let areaSheet;

/**
 * The area sheet's rows; after a failure the next call tries again.
 * @returns {Promise<object[]>}
 */
function readAreas() {
  if (!areaSheet) {
    areaSheet = fetch(AREAS_SHEET)
      .then((res) => {
        if (!res.ok) throw new Error(`${AREAS_SHEET}: HTTP ${res.status}`);
        return res.json();
      })
      .then((sheet) => (Array.isArray(sheet?.data) ? sheet.data : []));
    areaSheet.catch(() => { areaSheet = null; });
  }
  return areaSheet;
}

// an area row's country code and name (in the page's language, else English)
const codeOf = (row) => String(row.countryCode ?? '').trim().toUpperCase();
const nameOf = (row) => String(row[getSiteFolder()] || row[DEFAULT_SITE] || '').trim();
const countryCodeOf = (country) => String(country?.countryCode ?? '').trim().toUpperCase();
const countryNameOf = (country) => String(country?.countryName ?? '').trim();
const option = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });

/**
 * The group booking API's body (ppg-app groupBooking): the dropdowns' and the services' choices as
 * shown ("Hong Kong SAR, China", "Sydney (SYD)", "Lounge Use, Shower"), the title without its dot
 * ("Mr." is "Mr"), the people as numbers, the length of stay with its unit ("3.5 hours") and the
 * captcha's token.
 * @param {object} values The form's values (collectValues), with the captcha's token
 * @param {HTMLFormElement} form
 * @returns {object}
 */
function groupPayload(values, form) {
  const text = (value) => (value === undefined || value === null ? '' : String(value).trim());
  // a dropdown's choice as shown ('' without one)
  const shown = (key) => {
    const choice = fieldElement(form, key)?.querySelector('select')?.selectedOptions[0];
    return choice?.value ? choice.textContent.trim() : '';
  };
  // the ticked services' labels (the label for each box)
  const services = [...(fieldElement(form, 'servicesRequired')?.querySelectorAll('input:checked') || [])]
    .map((box) => (box.labels?.[0]?.textContent || box.value).trim());
  return {
    Title: text(values.title).replace(/\.$/, ''),
    FirstName: text(values.firstName),
    LastName: text(values.lastName),
    EmailAddress: text(values.emailAddress),
    ContactNumber: text(values.contactNumber),
    LocationOfService: shown('locationOfService'),
    LocationOfServiceCity: shown('locationOfServiceCity'),
    ServiceRequired: services.join(', '),
    NoOfAdults: Number(values.noOfAdults) || 0,
    NoOfChildren: Number(values.noOfChildren) || 0,
    ServiceStartDate: text(values.serviceStartDate),
    ServiceStartTime: text(values.serviceStartTime),
    LengthOfStay: text(values.lengthOfStay) ? `${text(values.lengthOfStay)} hours` : '',
    Remarks: text(values.remarks),
    SubscribeNewsletter: values.subscribeNewsletter === true,
    captchaToken: text(values[CAPTCHA_KEY]),
  };
}

const FORMS = {
  // option group-form, the source /en-uk/group-booking: at least 10 people, a start and a length
  // of stay; the captcha and the button under the two columns
  'group-form': {
    action: 'groupBooking',
    payload: groupPayload,
    // after a send, the form stays (emptied) and the message shows in a dialog, as the source's:
    // "Submission Successful!", only its close button closing it
    successDialog: true,
    minPeople: 10,
    fields: {
      ...PERSON,
      // from 6:00 PM; by half an hour from 3.5 to between 2 and 18 hours
      serviceStartTime: timeAt('serviceStartTime', 1080, { width: 'half' }),
      lengthOfStay: {
        type: 'stepper',
        key: 'lengthOfStay',
        settings: {
          min: 2, max: 18, step: 0.5, default: 3.5, width: 'half', 'value type': 'number',
        },
      },
      remarks: { type: 'textarea', key: 'remarks', settings: { rows: 18 } },
      subscribeNewsletter: { type: 'checkbox', key: 'subscribeNewsletter', settings: { 'value type': 'boolean' } },
    },
  },
  // the block itself, the source /en-uk/makeabooking (Lounge Booking Request): a start and an end,
  // the membership number, the private resting areas and the travel type; the captcha and the
  // button stay in the second column
  'booking-request': {
    action: 'bookingRequest',
    // once sent: the success dialog over the emptied form, as the group booking's ("Submission
    // Successful!", as the source)
    successDialog: true,
    keepCaptcha: true,
    // only the countries with areas of service (as the source)
    areasOnly: true,
    // the source's large button (44px)
    submit: ['secondary', 'large', 'full-width'],
    fields: {
      ...PERSON,
      smartTravellerMembershipNumber: {
        type: 'text', key: 'smartTravellerMembershipNumber', settings: { 'max length': 200 },
      },
      numberOfPrivateRestingAreas: { type: 'select', key: 'numberOfPrivateRestingAreas', required: true },
      travelType: { type: 'select', key: 'travelType', required: true },
      // from 10:00 AM and 11:00 AM
      serviceStartTime: timeAt('serviceStartTime', 600),
      serviceEndDate: {
        type: 'date', key: 'serviceEndDate', required: true, settings: { 'min date': 'today', picker: '' },
      },
      serviceEndTime: timeAt('serviceEndTime', 660),
      remarks: { type: 'textarea', key: 'remark', settings: { rows: 12 } },
    },
  },
};

/**
 * Decorates the Booking Form block: the lounge booking request form (the source
 * /en-uk/makeabooking), or with the option `group-form` the group booking request form (the source
 * /en-uk/group-booking). One authored row per field (Field | Label | Placeholder | Required |
 * Error), and the rows submit / success / error / captcha, as the Contact Form; the row `people`
 * (its Error cell) is the group booking's message when there are fewer than 10 people. Two columns
 * from 768px (No. of Adults starts the second); the group booking's captcha and button under them.
 * The countries come from getCountries, their areas from the data/area-of-service sheet.
 * @param {Element} block The Booking Form block element
 */
export default function decorate(block) {
  const name = block.classList.contains('group-form') ? 'group-form' : 'booking-request';
  const config = FORMS[name];
  // Universal Editor's rows as Document Authoring's (see scripts/form-rows.js)
  const instrument = prepareFormRows(block, config.fields);
  // the authored Error lines of a row (for the checks made here, not by the form)
  const errorsOf = (row) => {
    const cell = [...block.children]
      .find((r) => r.firstElementChild?.textContent.trim() === row)?.children[4];
    if (!cell) return [];
    const lines = cell.querySelectorAll('p');
    return (lines.length ? [...lines] : [cell]).map((p) => p.textContent.trim()).filter(Boolean);
  };
  const peopleMessage = errorsOf('people')[0]
    || `Please select a minimum total of ${config.minPeople} people (adults and children combined)`;
  const areaMessage = errorsOf('areaOfService')[0];
  const endMessage = errorsOf('serviceEndDate')[1]
    || 'Please select a service end date on or after the service start date';

  const { form } = buildForm(block, {
    fields: config.fields,
    action: config.action,
    // the group booking's own body (the booking request: the values as they are)
    ...(config.payload && { payload: config.payload }),
    ...(config.successDialog && {
      successDialog: {
        title: translate('formSuccessTitle'), static: true, styles: ['group-booking-success'],
      },
    }),
    captcha: true,
    // the dates on the site's calendar, from today (as the Booking Widget's)
    datePicker: { build: buildDatePicker, format: formatDate },
    submit: { classes: config.submit || ['secondary', 'full-width'] },
  });
  instrument(form);

  // the group booking's captcha and button under the two columns, side by side from 768px (as
  // the source)
  if (!config.keepCaptcha) {
    form.querySelectorAll(':scope > .form-column :is(.form-captcha, .form-submit)')
      .forEach((part) => form.querySelector(':scope > .visually-hidden').before(part));
  }

  // the countries (the lounge booking request: only those with areas); the authored list stays
  // if they can't be read
  const location = fieldElement(form, 'locationOfService')?.querySelector('select');
  if (location) {
    const areaRows = config.areasOnly ? readAreas() : [];
    Promise.all([getCountries(), areaRows]).then(([countries, rows]) => {
      const withAreas = new Set(rows.map(codeOf));
      const list = countries.filter((country) => countryCodeOf(country) && countryNameOf(country)
        && (!config.areasOnly || withAreas.has(countryCodeOf(country))));
      if (!list.length) return;
      [...location.options].slice(1).forEach((old) => old.remove());
      location.append(...list.map((c) => option(countryCodeOf(c), countryNameOf(c))));
    }).catch(() => { /* the authored list, if any, stays */ });
  }

  // the areas of the chosen country; the field asks for a choice once its list has areas (its *
  // as on the other required fields)
  const areaField = fieldElement(form, 'locationOfServiceCity');
  const area = areaField?.querySelector('select');
  const star = Object.assign(document.createElement('span'), { className: 'form-required', textContent: ' *' });
  star.setAttribute('aria-hidden', 'true');
  areaField?.querySelector('.form-label').append(star);
  // (only the latest choice fills the list, if the sheet answers after a second change)
  let choice = 0;
  location?.addEventListener('change', () => {
    choice += 1;
    const current = choice;
    [...area.options].slice(1).forEach((old) => old.remove());
    setFieldRequired(areaField, null);
    if (!location.value) return;
    readAreas().then((rows) => {
      if (current !== choice) return;
      const list = rows.filter((row) => codeOf(row) === location.value && row.Value);
      area.append(...list.map((row) => {
        const value = String(row.Value).trim();
        return option(value, nameOf(row) || value);
      }));
      // with areas, a choice is required, checked with the other fields
      if (list.length) setFieldRequired(areaField, areaMessage || '');
    }).catch(() => { /* no areas: the field stays empty and optional */ });
  });
  // the form emptied (after a send): no country, so no areas
  fieldElement(form, 'locationOfService')?.addEventListener('reset', () => {
    location.dispatchEvent(new Event('change'));
  });

  // the group booking: at least 10 people, adults and children together (as the visitor chooses,
  // and on submit)
  const adults = fieldElement(form, 'noOfAdults');
  const children = fieldElement(form, 'noOfChildren');
  const enough = () => !config.minPeople || Number(adults.querySelector('select').value || 0)
    + Number(children.querySelector('select').value || 0) >= config.minPeople;
  if (config.minPeople) {
    // after the form's own check of the field, which would clear the message (an empty No. of
    // Adults keeps its own message)
    const checkPeople = () => setTimeout(() => {
      if (!adults.querySelector('select').value) return;
      setFieldError(adults, enough() ? '' : peopleMessage);
    });
    [adults, children].forEach((wrap) => wrap.addEventListener('change', checkPeople));
    // on submit too: the form's check of every field clears it, and with the captcha not ticked
    // yet the send stops before forms:submit (below)
    form.addEventListener('submit', checkPeople);
  }

  // the booking request: the end date not before the start date (its calendar starts there, and
  // an end date before a new start moves up to it)
  const start = fieldElement(form, 'serviceStartDate')?.querySelector('input');
  const endField = fieldElement(form, 'serviceEndDate');
  const end = endField?.querySelector('input');
  const endTooEarly = () => !!(end?.value && start.value && end.value < start.value);
  if (end) {
    // after the form's own check of the field (which would clear the message)
    const checkEnd = () => setTimeout(() => {
      if (endTooEarly()) setFieldError(endField, endMessage);
    });
    start.addEventListener('change', () => {
      if (!start.value) return;
      datePickerOf(endField)?.update({
        min: start.value, value: end.value && end.value < start.value ? start.value : undefined,
      });
      checkEnd();
    });
    end.addEventListener('change', checkEnd);
  }

  form.addEventListener('forms:submit', (e) => {
    if (!enough()) setFieldError(adults, peopleMessage);
    if (endTooEarly()) setFieldError(endField, endMessage);
    const first = [!enough() && adults.querySelector('select'), endTooEarly() && end].find(Boolean);
    if (first) {
      e.preventDefault();
      first.focus();
    }
  });

  block.replaceChildren(form);
}

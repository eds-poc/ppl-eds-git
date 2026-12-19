/*
 * API endpoints: the API domains are kept here, in one place (the same for the preview and live
 * sites), and each endpoint is an absolute path on one of them. Blocks call apiUrl('<name>') and
 * add their own query parameters.
 */

const API_DOMAIN = 'https://236246-402whitedonkey-dev.adobeio-static.net';
// the booking system's APIs (they use the live site's property codes, not the ones above)
const BOOKING_API_DOMAIN = 'https://1074235-ppginternal-stage.adobeioruntime.net';

// endpoint paths on the booking API domain
const BOOKING_ENDPOINTS = {
  // the airports and stations (names, time zones, lead times) and the one nearest the visitor,
  // from their position (GET), per language
  geoLocation: '/api/v1/web/ppg-app/getGeoLocation',
  // an airport's featured lounge for a start and guests: its details (name, location line,
  // photos, features) and its products with prices, grouped by service (POST, JSON body)
  bookingWidgetProducts: '/api/v1/web/ppg-app/getbookingwidgetproducts',
  // the cart: POST (JSON: currency, products, pointOfPurchase, channel, isThirdPartyFulfilment)
  // creates a cart with the products and answers its cartId; GET ?cartId=&locale= reads it;
  // DELETE ?cartId= deletes (empties) it
  cart: '/api/v1/web/ppg-app/cart',
  // the login modal's submit (POST, JSON: username, password, rememberMe): the JWT in the answer's
  // Authorization header; the body is { memberStatusCode, membershipID }
  login: '/api/v1/web/ppg-app/Login',
  // properties for lists of regions, countries, airports and property codes (POST, JSON body;
  // languageCode in the address): every property of the regions asked for
  filteredProperties: '/api/v1/web/ppg-app/getFilteredProperties',
  // a promo code for the cart (PUT, JSON: cartId, promocode; an empty code takes it off). Its
  // answers aren't known yet: no valid code to try on stage (see docs/cart.md)
  cartPromo: '/api/v1/web/ppg-app/cart-validate-promocode',
  // the passes (products) with their prices (POST, JSON: propertyCode, iataCode, currencyCode,
  // optionally productCode, one code or a list, and startDateTime "YYYY-MM-DD HH:mm:ss"; every
  // pass without productCode)
  productPasses: '/api/v1/web/ppg-app/GetProductPasses',
  // cancelling a booking of the logged-in member (POST, JSON: orderId, cancellationReason;
  // Authorization: Bearer <jwt>)
  cancelBooking: '/api/v1/web/ppg-app/cancel-booking',
  // a cancelled booking's summary: the booking, what was paid, the fee and the refund (GET
  // ?orderId=; Authorization: Bearer <jwt>; the answer: see
  // blocks/cancel-booking-confirmation/README.md)
  cancellationSummary: '/api/v1/web/ppg-app/cancellation-summary',
  // the site's currencies (GET): [{ currencyCode, currencyName, isBooking, markupRates }], the
  // language and currency modal's Currency choices (blocks/form/form.js)
  currencies: '/api/v1/web/ppg-app/currencies',
  // the countries with their phone codes (GET ?languageCode=en-uk, zh-cn …)
  countries: '/api/v1/web/ppg-app/GetCountries',
  // the Signup Form submit (account registration; POST, JSON: blocks/signup-form payload())
  signUp: '/api/v1/web/ppg-app/Register',
  // the Contact Form submit (POST, JSON: blocks/contact-form payload(); hCaptcha's captchaToken)
  contact: '/api/v1/web/ppg-app/contact-us',
  // an inactive member's verification email sent again (POST, JSON: mbrEmailId; Authorization:
  // Bearer <jwt>; scripts/member-status.js)
  resendActivationLink: '/api/v1/web/ppg-app/ResendActivationLink',
  // the price of a service's product for a start time and guests (POST, JSON body)
  propertyPrice: '/api/v1/web/ppg-app/GetPrice',
  // the properties (lounges) of a city (GET ?cityCode=, optionally &iataCode=, &languageCode=)
  properties: '/api/v1/web/ppg-app/GetAllProperties',
  // a lounge's bookable services and their products for a start time (POST, JSON body)
  propertyServices: '/api/v1/web/ppg-app/GetServices',
  // the logged-in member's bookings (POST, JSON: languageCode, propertyTypeCode, status; the
  // login token as a Bearer token)
  bookingList: '/api/v1/web/ppg-app/GetBookingList',
  // a booking (order) of the logged-in member (POST, JSON: orderId; Authorization: Bearer <jwt>)
  getOrderDetail: '/api/v1/web/ppg-app/GetOrderDetail',
  // the Booking Form (group-form) submit: a group booking request (POST, JSON: the group form's
  // payload(), blocks/booking-form)
  groupBooking: '/api/v1/web/ppg-app/groupBooking',
  // the lounge booking request, the Make a Booking page's Booking Form (POST, JSON: the form's
  // fields by key, e.g. locationOfService, locationOfServiceCity, emailAddress, noOfAdults,
  // serviceStartDate "2026-12-10", serviceStartTime "10:00", and h-captcha-response, a fresh
  // token from the site key paired with the API's hCaptcha secret)
  bookingRequest: '/api/v1/web/ppg-app/formSubmit',
};

// endpoint paths, joined to the API domain
const ENDPOINTS = {
  // the Newsletter submit: a placeholder path until the newsletter API exists
  newsletter: '/api/v1/web/app_demo/Newsletter',
  // the forgot password modal's submit (POST, JSON: lastName, email)
  forgotPassword: '/api/v1/web/app_demo/ForgotPassword',
  // a partner page's password (POST, JSON: partnername, password); answers with a token (a JWT),
  // or 400 with a message (blocks/partner-password)
  partnerLogin: '/api/v1/web/app_demo/PartnerLogin',
  // the logged-in member's profile (GET, Authorization: Bearer <jwt>)
  getProfile: '/api/v1/web/app_demo/GetProfile',
  // the add-ons on sale for a booking's lounge and start time (POST, JSON: orderId, startDateTime,
  // propertyCode, iataCode, currencyCode; Authorization: Bearer <jwt>): a placeholder path until
  // the add-ons API exists (answer: see blocks/edit-booking/README.md)
  getAddOns: '/api/v1/web/app_demo/GetAddOns',
  propertyDetail: '/api/v1/web/app_demo/GetPropertyDetail',
  // resending a booking's confirmation (POST, JSON: orderId): a placeholder path until its API
  // exists
  resendBookingConfirmation: '/api/v1/web/app_demo/ResendBookingConfirmation',
};

/**
 * The full address of an API endpoint.
 * @param {string} name An ENDPOINTS or BOOKING_ENDPOINTS key, e.g. 'properties'
 * @returns {URL} a new URL each call, so callers can add search parameters
 */
export default function apiUrl(name) {
  const booking = Object.hasOwn(BOOKING_ENDPOINTS, name);
  const path = booking ? BOOKING_ENDPOINTS[name] : ENDPOINTS[name];
  if (!path?.startsWith('/')) throw new Error(`Unknown endpoint "${name}"`);
  return new URL(path, booking ? BOOKING_API_DOMAIN : API_DOMAIN);
}

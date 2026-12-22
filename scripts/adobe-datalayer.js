/*
 * Analytics: the Adobe Client Data Layer (`window.adobeDataLayer`) and the Adobe Launch (Tags)
 * script, whose address is the page metadata `launch-script` (set for every page in the metadata
 * sheet, e.g. the development library on the preview sites and the production one on the live
 * site). Launch brings the data layer library itself and reads the queue pushed before it loads.
 *
 * Launch reads the LATEST pushed entry with an `event`, never a merge of earlier ones, so every
 * push carries the whole payload: the event, `web` and `_plazapremiumloungemanagementli` (page,
 * device, currency, login state and, for a logged-in member, the points and identities).
 *
 * A logged-in member's points and identities are the ones kept on login (scripts/member.js), so
 * no event waits for an API. A member without them (logged in before they were kept, or the
 * profile didn't answer then) gets events without them, and they're read once in the background
 * for the next pages.
 *
 * Other scripts send events with pushEvent(), e.g. for a link click:
 *   pushEvent('web.webInteraction.linkClicks', 'link click', {
 *     web: { webInteraction: { name: 'Book Now', type: 'other', linkClicks: { value: 1 } } },
 *   });
 */
import { getMetadata, loadScript } from './aem.js';
import { isTokenValid } from './auth.js';
import { getToken } from './utility.js';
import { getCurrency } from './currency.js';
import { getLanguage, getSiteFolder } from './i18n.js';
import { readMember, storeMember } from './member.js';

export const PAGE_VIEW = 'web.webPageDetails.pageViews';
const BRAND = 'plaza premium lounge';
// the background read of a member's missing details, once a page
let storing;
// the page's name and site section set by a block (setPageDetails)
let pageDetails = {};
// the pages whose page view initDataLayer sends: the home page (/ or a site folder's: /en-uk/,
// /zh-cn/ …) and the lounge passes page (/en-uk/airport-lounge-passes)
const HOMEPAGE_PATH = /^\/([a-z]{2}-[a-z]{2}\/?)?$/;
const PASSES_PATH = /^\/[a-z]{2}-[a-z]{2}\/airport-lounge-passes\/?$/;
// the clicks the common link click sends, on every page (trackLinkClicks): every link, and the
// header menu's buttons (its top items, e.g. Locations, the Locations menu's region and country
// tabs, and the phones' drill-down items)
const LINK_CLICKS = [
  'a[href]',
  '.header-link',
  '.header-mega-tab',
  '.header-drill-item',
].join(', ');
// the links with a link click of their own (their block sends it, with more details): the common
// one leaves them out, so a click isn't sent twice
const IGNORE_BUTTON_CLICKS = [
  // the lounge listing's View Lounge ("view lounge", blocks/property-list)
  '.property-list .property-card-view a',
  // the login modal's Forgot Password? ("forgot password", blocks/form)
  'form[data-action="login"] a[href*="/modals/forgot-password"]',
  // the cart's Check Out and Edit ("checkout", scripts/mini-cart.js)
  '.mini-cart-actions .cart-button',
].join(', ');
// the home page's offers and banners (their link click is "explore offer", see trackOfferClick):
// each Tiles tile's button, each Offers Carousel offer's link and each Featured Carousel slide's
// button
const OFFER_LINKS = '.tiles .tiles-button, .offers-carousel :is(.offers-carousel-link, .offers-carousel-title) a, .featured-carousel .featured-carousel-cta a';

/**
 * A logged-in member's kept details; when there are none, they're read in the background (once a
 * page) for the next events and pages, and this event goes without them.
 * @param {string} token A valid login token
 * @returns {object|null}
 */
function memberFor(token) {
  const member = readMember(token);
  if (!member && !storing) storing = storeMember(token);
  return member;
}

/**
 * The page's name and site section: the page metadata `page-name` and `site-section` when
 * authored, else the ones a block set (setPageDetails, e.g. the lounge listing), else from the path
 * after the language folder: the home page is "homepage" in "home", /en-uk/news/some-story is
 * "news:some-story" in "news".
 * @returns {{pageName: string, siteSection: string}}
 */
function pageInfo() {
  const folder = getSiteFolder();
  const segments = window.location.pathname.replace(/\.html$/, '').split('/').filter(Boolean)
    .map((s) => s.toLowerCase());
  if (folder && segments[0] === folder) segments.shift();
  if (segments.at(-1) === 'index') segments.pop();
  const pageName = getMetadata('page-name').trim() || pageDetails.pageName
    || segments.join(':') || 'homepage';
  const siteSection = getMetadata('site-section').trim() || pageDetails.siteSection
    || segments[0] || 'home';
  return { pageName, siteSection };
}

/**
 * Sets the page's name and site section for a page type a block knows (e.g. the lounge listing:
 * "Beijing:listing" in "listing"), for every event after it; the page's own metadata `page-name`
 * and `site-section` still win.
 * @param {{pageName?: string, siteSection?: string}} details
 */
export function setPageDetails({ pageName, siteSection } = {}) {
  pageDetails = {
    pageName: (pageName || '').trim(),
    siteSection: (siteSection || '').trim(),
  };
}

/**
 * "mweb" on a phone or tablet browser, else "desktop".
 * @returns {string}
 */
function platform() {
  const mobile = navigator.userAgentData?.mobile
    ?? /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  return mobile ? 'mweb' : 'desktop';
}

/**
 * Whether a value is a plain object (not an array).
 * @param {*} value
 * @returns {boolean}
 */
function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Merges `extra` into `target`, objects by key (an event's own properties next to the base ones).
 * @param {object} target
 * @param {object} extra
 * @returns {object} target
 */
function merge(target, extra) {
  Object.entries(extra || {}).forEach(([key, value]) => {
    if (isObject(value) && isObject(target[key])) merge(target[key], value);
    else target[key] = value;
  });
  return target;
}

/**
 * The base payload for an event: the page, device, currency and login state, and for a logged-in
 * member the points and identities.
 * @param {string} event e.g. web.webPageDetails.pageViews
 * @param {string} eventName
 * @returns {object}
 */
function basePayload(event, eventName) {
  const { pageName, siteSection } = pageInfo();
  const { origin, pathname, search } = window.location;
  const token = getToken();
  const loggedIn = Boolean(token) && isTokenValid(token);
  const member = loggedIn ? memberFor(token) : null;

  const userInfo = { loginStatus: loggedIn ? 'logged-in' : 'non-logged-in' };
  if (member?.currentPoints !== undefined) userInfo.currentPoints = member.currentPoints;

  const details = {
    eventDetails: { eventName },
    pageDetails: {
      pageName,
      pageUrl: `${origin}${pathname}${search}`,
      siteSection,
      brand: BRAND,
      language: document.documentElement.lang || getLanguage(),
    },
    deviceInfo: { platform: platform() },
    bookingInfo: { paymentCurrencyCode: getCurrency() },
    userInfo,
  };
  if (member) {
    details.identities = {
      stMemberId: member.stMemberId,
      hashedEmail: member.hashedEmail,
      hashedPhone: member.hashedPhone,
    };
  }

  const webPageDetails = { pageName };
  if (event === PAGE_VIEW) webPageDetails.pageViews = { value: 1 };
  return {
    event,
    web: { webPageDetails },
    _plazapremiumloungemanagementli: details,
  };
}

/**
 * Pushes an event to the data layer with the whole payload: the base one, plus the event's own
 * properties (merged in, e.g. `{ web: { webInteraction: {...} } }`).
 * @param {string} event The event Launch listens for, e.g. web.webPageDetails.pageViews
 * @param {string} eventName The event's name in the payload
 * @param {object} [extra] More properties for this event
 * @returns {object} the pushed payload
 */
export function pushEvent(event, eventName, extra) {
  const payload = merge(basePayload(event, eventName), extra);
  window.adobeDataLayer = window.adobeDataLayer || [];
  window.adobeDataLayer.push(payload);
  return payload;
}

/**
 * The data layer's link click for errors, in the site section "home": an error page (the Status
 * Page block's 404 and 500), a form's send that failed, or a form's fields in error on submit
 * (scripts/forms.js), one item each.
 * @param {{errorCode?: string, errorMessage: string}[]} errors e.g. [{ errorCode: '404',
 *   errorMessage: 'Page Not Found' }], or a form's [{ errorMessage: 'Please fill first name' }, …]
 */
export function trackError(errors) {
  const eventName = 'error';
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
      pageDetails: {
        siteSection: 'home',
      },
      errors,
    },
  });
}

/**
 * A text's id as the offer details give it: its base64 (btoa) of its UTF-8, so any text works
 * ("Online Exclusive Offer" → "T25saW5lIEV4Y2x1c2l2ZSBPZmZlcg==", as btoa; "Legend™" too).
 * @param {string} text
 * @returns {string}
 */
function toOfferId(text) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

/**
 * The data layer's link click for an offer or banner on the home page ("explore offer"): a Tiles
 * tile's button (the offer: its title, e.g. "Online Exclusive Offer"; the banner: its subtitle,
 * e.g. "Book online, enjoy more for less", also the offer's name), or a Offers Carousel offer's
 * link or a Featured Carousel slide's button (its title for both). The ids are the texts' base64
 * (see toOfferId).
 * @param {Element} link The clicked link (see OFFER_LINKS)
 */
function trackOfferClick(link) {
  const eventName = 'explore offer';
  const text = (selector) => link.closest('.tiles-tile, .offers-carousel-card, .featured-carousel-slide')
    ?.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim() || '';
  const offerText = text('.tiles-title, .offers-carousel-title, .featured-carousel-title');
  const bannerText = text('.tiles-subtitle') || offerText;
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
      offerDetails: {
        offerId: offerText ? toOfferId(offerText) : '',
        offerName: bannerText,
        bannerId: bannerText ? toOfferId(bannerText) : '',
        bannerName: bannerText,
      },
    },
  });
}

/**
 * Sends, on every page, a link click for each click on a link or a header menu button (see
 * LINK_CLICKS), except the links with a link click of their own (see IGNORE_BUTTON_CLICKS), named
 * after the link: its label, else its text, else its image's alt text, lowercase ("explore latest
 * offers", "facebook").
 */
function trackLinkClicks() {
  document.addEventListener('click', (e) => {
    const link = e.target.closest(LINK_CLICKS);
    if (!link || link.matches(IGNORE_BUTTON_CLICKS)) return;
    // the home page's offers and banners: their own link click instead
    if (HOMEPAGE_PATH.test(window.location.pathname) && link.matches(OFFER_LINKS)) {
      trackOfferClick(link);
      return;
    }
    const linkName = [link.getAttribute('aria-label'), link.textContent, link.querySelector('img')?.alt]
      .map((text) => (text || '').replace(/\s+/g, ' ').trim())
      .find(Boolean);
    if (!linkName) return;
    const eventName = linkName.toLowerCase();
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
    });
  });
}

/**
 * Starts analytics on a page: the page view ("page load", on the home page and the lounge passes
 * page; the lounge listing's is the property-list block's), the links' clicks (on every page),
 * then the Launch script from the metadata `launch-script` (an https address; without one, the
 * data layer is still filled).
 */
export default function initDataLayer() {
  window.adobeDataLayer = window.adobeDataLayer || [];
  const { pathname } = window.location;
  if (HOMEPAGE_PATH.test(pathname) || PASSES_PATH.test(pathname)) pushEvent(PAGE_VIEW, 'page load');
  trackLinkClicks();

  const src = getMetadata('launch-script').trim();
  if (!src) return;
  try {
    if (new URL(src).protocol !== 'https:') return;
  } catch {
    return;
  }
  loadScript(src, { async: '' }).catch(() => {
    // eslint-disable-next-line no-console
    console.warn('Launch script failed to load', src);
  });
}

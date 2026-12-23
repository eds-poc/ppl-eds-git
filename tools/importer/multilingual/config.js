/*
 * The importer's settings: the site, its languages and the conventions the English EDS pages
 * already follow. Nothing here is a translation: every text the importer writes comes from the
 * live page. Adding a language is a row in LANGUAGES.
 */

// the live site the pages come from
export const LIVE_ORIGIN = 'https://www.plazapremiumlounge.com';

// where the pages' content is downloaded from (download-pages.mjs): staging, with its login, while
// Cloudflare refuses downloads from live. Once live allows them: LIVE_ORIGIN
export const CONTENT_ORIGIN = 'https://www.ppl2-stg.plazapremiumlounge.com';
// export const CONTENT_ORIGIN = LIVE_ORIGIN;

// every address of the site: pages can come from live or staging, and a link to any of these is a
// site link (relative on EDS), so no staging address ends up on a page
export const SITE_ORIGINS = [
  LIVE_ORIGIN,
  CONTENT_ORIGIN,
  'https://plazapremiumlounge.com',
  'https://ppl2-stg.plazapremiumlounge.com',
];

// the EDS preview the English reference pages are read from (tools/importer/build-references.mjs)
export const EDS_PREVIEW_ORIGIN = 'https://main--ppl-eds--eds-poc.aem.page';

// where the pages and their images go in AEM (paths.json): a page's images in a folder of its path
// without the language (e.g. /content/dam/ppl-eds-git/about-us), which its languages share
export const AEM_SITE = '/content/ppl-eds';
export const AEM_IMAGES = '/content/dam/ppl-eds';

// the language every page takes its structure from
export const REFERENCE_LANGUAGE = 'en-uk';

/*
 * One row a language: its folder (the same on the live site and on EDS, as scripts/i18n.js SITES),
 * the live page's <html lang> (checked, so a page served in another language is caught) and the
 * block variants it authors differently from English (`{ 'cards icon-list': 'cards icon-grid' }`:
 * the English block and its variants → the ones this language uses). There are no translated EDS
 * pages yet, so every language follows English for now.
 */
export const LANGUAGES = {
  'en-uk': { folder: 'en-uk', htmlLang: ['en', 'en-gb'], variants: {} },
  'zh-cn': { folder: 'zh-cn', htmlLang: ['zh-hans', 'zh-cn'], variants: {} },
  'zh-hk': { folder: 'zh-hk', htmlLang: ['zh-hant', 'zh-hk'], variants: {} },
  'ja-jp': { folder: 'ja-jp', htmlLang: ['ja', 'ja-jp'], variants: {} },
  'pt-br': { folder: 'pt-br', htmlLang: ['pt-br', 'pt'], variants: {} },
};

/*
 * Pages whose path differs between languages: live path (without the language folder) → the
 * English EDS path (without the language folder). Empty: every page has the same path in each
 * language (e.g. /zh-cn/frequently-asked-questions ↔ /en-uk/frequently-asked-questions).
 */
export const PAGE_MAP = {};

/*
 * Link conventions of the English EDS pages, compared with their live pages (en-uk FAQ,
 * 2026-12-22):
 * - the live booking pop-up (`data-bs-target="#bookingPopout"`) is `#book-now` on EDS
 * - a site link without a language folder (`/contact-us/`) gets the page's folder, without the
 *   trailing slash (`/en-uk/contact-us`)
 * - links lose their `<strong>` and `target`
 * Every change is listed in the page's Remarks.
 */
export const MODAL_LINKS = { '#bookingPopout': '#book-now' };

// the live page's parts that are never content (site header, footer, pop-ups, widgets)
export const LIVE_CHROME = [
  'header', 'footer', 'nav', 'script', 'style', 'noscript', 'iframe', 'link',
  '.wsmenucontainer > :not(.pageWrapper)', '.newsletter-wrapper', '.modal', '.ui-datepicker',
  '#onetrust-consent-sdk', '.ra-festive',
];

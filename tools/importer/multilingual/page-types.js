/*
 * The page types the importer knows, each with its reusable rules. A page's address picks its
 * type, for every language; what is on the live page then shows whether it really is such a page.
 *
 * - `url`: the live path(s), without the language folder: a page, or a folder with everything
 *   below it (`/offers/*`). A page counts before a folder, a longer folder before a shorter one.
 * - `livePage`: what every live page of this type has (CSS selectors). A page without one of them
 *   is reported: its layout may be another one.
 * - `reference`: the English EDS page the blocks and layout come from, when no reference is given
 *   and EDS has no English page of the same path: a page (`/offers/st-benefits`), or a folder
 *   (`/offers/*`), whose most common layout is used. Left out: only the page of the same path.
 * - `pages`: single pages whose English page has another path (live path → English path).
 *
 * How a block is filled from the live page is in mappers.js (a function per block, for all types).
 * To add a type: `npm run import:list <file.csv> -- --check` shows what its pages have and need.
 * Once a page of it is right in AEM, keep it as the type's example:
 * `npm run import <page> -- --approve`.
 */
const PAGE_TYPES = {
  faq: {
    url: '/frequently-asked-questions',
    livePage: ['section.faq', '.filter .dropdown', '.accordion'],
  },
  'about-us': {
    url: '/about-us',
    livePage: ['section.about', '.featured-card', '.accordion'],
  },
  entertainment: {
    url: '/plaza-premium-group-entertainment',
    livePage: ['.title-wrapper', '.newsListing'],
  },
  policy: {
    url: ['/data-privacy-and-security-policy', '/terms-and-conditions', '/website-terms-of-use'],
    livePage: ['section.pageTitle'],
  },
  offer: {
    url: '/offers/*',
    livePage: ['section.offer', '.fr-view'],
    reference: '/offers/*',
    pages: { '/offers/welcome-to-the-art-of-travel': '/offers/art-of-travel' },
  },
  news: {
    url: '/news/*',
    livePage: ['section.news', '.news-content, .fr-view'],
    reference: '/news/*',
  },
};

export default PAGE_TYPES;

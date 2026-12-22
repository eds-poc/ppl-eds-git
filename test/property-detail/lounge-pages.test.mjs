// Lounges' own pages (e.g. /en-uk/finds/…/hong-kong-international-airport/departures-near-gate-one)
// and the lounge index (one sheet, /lounge-index.json: propertycode, pagename): the Property Detail
// block's authored property-code (it wins over the address's; the block doesn't read the index), its
// address (propertycode, currency, adult, children, date, time), the page head, and the Property List cards' View links to these pages
// (no authored view-button row: the site's label, the index's page, else the template). The pages and the index are
// the workspace's (content/…), served at their real addresses; the services are the stage's own.
// Usage: node lounge-pages.test.mjs [width]
import { readFileSync } from 'node:fs';
import { PW, UA } from '../booking-widget/harness.mjs';

const { chromium } = await import(PW);
const HOST = process.env.BW_HOST || 'http://localhost:3000';
const CONTENT = new URL('../../content/', import.meta.url);
const INDEX = readFileSync(new URL('lounge-index.json', CONTENT), 'utf8');
const AIRPORT = '/en-uk/finds/china-regions/hong-kong/hong-kong/hong-kong-international-airport';
const GATE1 = `${AIRPORT}/departures-near-gate-one`;
const widths = process.argv[2] ? [Number(process.argv[2])] : [1440, 375];
const THIRD = /googletagmanager|adobedtm|netcore|facebook|stackadapt|yimg|hansel|consentag\.eu|ctnsnet|bing|denomatic|affilired|lkh\.plaza|cookielaw|hcaptcha|zdassets/;
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`); };
// a day a week ahead in Hong Kong, at 18:00
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong' }).format(new Date(Date.now() + 7 * 864e5));

/** A page, with the lounge index and the workspace's lounge pages served at their addresses. */
async function open(width, path, { index = true, code = '' } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, userAgent: UA });
  page.setDefaultTimeout(30000);
  page.errors = [];
  page.services = [];
  page.details = [];
  page.indexAsked = false;
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('request', (r) => {
    if (/GetServices/.test(r.url()) && r.method() === 'POST') page.services.push(JSON.parse(r.postData() || '{}'));
    if (/GetPropertyDetail/.test(r.url())) page.details.push(new URL(r.url()).searchParams.get('propertyCode'));
    if (new URL(r.url()).pathname === '/lounge-index.json') page.indexAsked = true;
  });
  await page.route(THIRD, (r) => r.abort());
  await page.route((url) => url.pathname === '/lounge-index.json', (r) => (index
    ? r.fulfill({ status: 200, contentType: 'application/json', body: INDEX })
    : r.fulfill({ status: 404, body: '' })));
  // the workspace's lounge pages at their real addresses (the local preview serves them at /content/),
  // with `code` added as the block's property-code row (none: the page as in the workspace)
  await page.route((url) => url.pathname.startsWith(`${AIRPORT}/`), async (r) => {
    const url = new URL(r.request().url());
    const resp = await r.fetch({ url: `${HOST}/content${url.pathname}` });
    let body = await resp.text();
    // (the first property-code row is the block's: one added first wins over any authored)
    if (code) body = body.replace('<div class="property-detail">', `<div class="property-detail"><div><div>property-code</div><div>${code}</div></div>`);
    return r.fulfill({ response: resp, body, headers: { ...resp.headers(), 'content-type': 'text/html' } });
  });
  await page.goto(`${HOST}${path}`, { waitUntil: 'load', timeout: 60000 });
  // (a lounge's name or message, or the listing's cards or message, has text)
  await page.waitForFunction(() => [...document.querySelectorAll('.property-detail h1, .property-detail .property-detail-message, .property-list .property-list-cards, .property-list .property-list-message')]
    .some((n) => n.textContent.trim()), null, { timeout: 60000 });
  // the stage property service sometimes takes 12–40 s (the listing gives up after 8 s): its own
  // Try again, up to twice, as a visitor would
  for (let i = 0; i < 2; i += 1) {
    const retry = page.locator('.property-list .property-list-message button');
    // eslint-disable-next-line no-await-in-loop
    if (!await retry.count()) break;
    // eslint-disable-next-line no-await-in-loop
    await retry.first().click();
    // eslint-disable-next-line no-await-in-loop
    // (the cards, else the next message after the service's 8 s)
    await page.waitForSelector('.property-list .property-list-cards', { timeout: 45000 }).catch(() => {});
  }
  await page.waitForTimeout(1500);
  return page;
}

const detail = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(s);
  return {
    name: q('.property-detail h1')?.textContent.replace(/\s+/g, ' ').trim() || '',
    message: q('.property-detail .property-detail-message')?.textContent.trim() || '',
    adults: q('.property-detail [name="adults"], dialog [name="adults"]')?.value,
    children: q('.property-detail [name="children"], dialog [name="children"]')?.value,
    search: window.location.search,
    title: document.title,
    description: q('meta[name="description"]')?.content || '',
    canonical: q('link[rel="canonical"]')?.href || '',
  };
});
const param = (search, name) => new URLSearchParams(search).get(name);

for (const width of widths) {
  /* eslint-disable no-await-in-loop */
  // 1. the live-style address: every parameter used
  let page = await open(width, `${GATE1}?propertycode=PRPRTY816&currency=MYR&adult=1&children=1&date=${DAY}&time=1800`);
  let s = await detail(page);
  check(`${width} Gate 1 page with live's address: the Gate 1 lounge`, /Near Gate 1, Departures/.test(s.name), JSON.stringify(s));
  check(`${width} adult=1&children=1: 1 adult and 1 child in the form`, s.adults === '1' && s.children === '1', JSON.stringify([s.adults, s.children]));
  check(`${width} date and time kept (${DAY} 18:00), currency MYR to the services`, param(s.search, 'date') === DAY && param(s.search, 'time') === '1800' && page.services[0]?.currencyCode === 'MYR' && page.services[0]?.startDateTime === `${DAY} 18:00:00`, JSON.stringify([s.search, page.services[0]]));
  check(`${width} the page's own head: authored title and description, canonical = the page without the address's choices`, s.title === 'Plaza Premium Lounge (Near Gate 1, Departures)' && /Book your Hong Kong Airport lounge access/.test(s.description) && s.canonical === `${HOST}${GATE1}`, JSON.stringify([s.title, s.description.slice(0, 40), s.canonical]));
  // a guest change goes back into the address
  await page.evaluate(() => {
    const input = document.querySelector('.property-detail [name="adults"], dialog [name="adults"]');
    input.closest('.property-detail-counter').querySelector('.property-detail-step-plus').click();
  });
  await page.waitForTimeout(300);
  s = await detail(page);
  check(`${width} + adult: 2 adults, adult=2&children=1 in the address`, s.adults === '2' && param(s.search, 'adult') === '2' && param(s.search, 'children') === '1', JSON.stringify([s.adults, s.search]));
  check(`${width} no page errors (live's address)`, !page.errors.length, page.errors.join(' | '));
  await page.close();

  // 2. guests beyond the limits: held to them (9 in all, two children per adult), written back
  page = await open(width, `${GATE1}?propertycode=PRPRTY816&adult=20&children=9`);
  s = await detail(page);
  const a = Number(s.adults);
  const c = Number(s.children);
  check(`${width} adult=20&children=9: held to the limits (at most 9, children ≤ 2 × adults), the address follows`, a + c <= 9 && a >= 1 && c <= 2 * a && param(s.search, 'adult') === s.adults && param(s.search, 'children') === s.children, JSON.stringify([s.adults, s.children, s.search]));
  await page.close();

  // 3. no code in the address: the block's authored property-code, written first into the address
  page = await open(width, `${GATE1}?currency=HKD`, { code: 'PRPRTY816' });
  s = await detail(page);
  check(`${width} authored PRPRTY816, no propertycode: asked for PRPRTY816, put first in the address; the lounge shown`, page.details.at(-1) === 'PRPRTY816' && s.search.startsWith('?propertycode=PRPRTY816&currency=HKD') && /Near Gate 1/.test(s.name), JSON.stringify([page.details, s.search, s.name]));
  await page.close();
  page = await open(width, `${AIRPORT}/plaza-premium-first`, { code: 'prprty815' });
  s = await detail(page);
  check(`${width} plaza-premium-first, authored prprty815, no query: PRPRTY815 (Plaza Premium First, Gate 1 East Hall)`, param(s.search, 'propertycode') === 'PRPRTY815' && /Plaza Premium First/.test(s.name) && s.title === 'Plaza Premium First (Near Gate 1, East Hall)', JSON.stringify([s.search, s.name, s.title]));
  await page.close();
  // the authored code wins over the address's
  page = await open(width, `${GATE1}?propertycode=PRPRTY814&currency=HKD`, { code: 'PRPRTY816' });
  s = await detail(page);
  check(`${width} authored PRPRTY816 with ?propertycode=PRPRTY814: PRPRTY816 asked and shown, the address follows`, JSON.stringify(page.details) === '["PRPRTY816"]' && /Near Gate 1/.test(s.name) && param(s.search, 'propertycode') === 'PRPRTY816' && param(s.search, 'currency') === 'HKD', JSON.stringify([page.details, s.search, s.name]));
  await page.close();
  // an authored value that isn't a code: nothing asked (not the address's code either)
  page = await open(width, `${GATE1}?propertycode=PRPRTY814`, { code: 'PR-816' });
  s = await detail(page);
  check(`${width} authored "PR-816" (not a code): the not-available message, nothing asked`, /isn.t available/i.test(s.message) && !s.name && !page.details.length, JSON.stringify([s.message, page.details]));
  await page.close();

  // 4. no authored code and no code in the address: "This lounge isn't available.", nothing asked,
  // and the index isn't read (even when there is one)
  page = await open(width, GATE1);
  s = await detail(page);
  check(`${width} no code (block or address): the not-available message, no detail request, no lounge index read`, /isn.t available/i.test(s.message) && !s.name && !page.details.length && !page.indexAsked, JSON.stringify([s.message, page.details, page.indexAsked]));
  await page.close();

  // 5. the template page: as before (title from the lounge, canonical with the code)
  page = await open(width, '/en-uk/find/lounge?propertycode=PRPRTY816&currency=HKD');
  s = await detail(page);
  check(`${width} template /en-uk/find/lounge: the lounge's title, canonical with propertycode, guests 1 + 0`, /Near Gate 1/.test(s.title) && s.canonical === `${HOST}/en-uk/find/lounge?propertycode=PRPRTY816` && s.adults === '1' && s.children === '0', JSON.stringify([s.title, s.canonical, s.adults, s.children]));
  check(`${width} template: no guests in the address unless chosen`, !param(s.search, 'adult') && !param(s.search, 'children'), s.search);
  await page.close();

  // 6. the airport listing's View links: a lounge with its own page → that page, with the
  // listing's choices; one without → the template page
  page = await open(width, `${AIRPORT}?adult=2&children=1&date=${DAY}&time=1730`);
  const links = await page.evaluate(() => [...document.querySelectorAll('.property-list-cards > li')]
    .map((li) => li.querySelector('a[href*="propertycode"]')?.getAttribute('href') || ''));
  const labels = await page.evaluate(() => [...document.querySelectorAll('.property-list-cards > li a.button')].map((x) => x.textContent.trim()));
  check(`${width} airport page: every card has a View button (the site's label, no authored row)`, labels.length === links.length && links.length > 0 && labels.every((l) => l === 'View') && links.every(Boolean), JSON.stringify([labels.length, links.length, [...new Set(labels)]]));
  const own = links.find((h) => h.includes('PRPRTY816')) || '';
  // (a lounge the index gives no page: any card linking to the template)
  const other = links.find((h) => h.startsWith('/en-uk/find/lounge?')) || '';
  check(`${width} airport page: Gate 1's card → its own page, with currency, adult, children, date and time`, own === `${GATE1}?propertycode=PRPRTY816&currency=HKD&adult=2&children=1&date=${DAY}&time=1730`, own);
  check(`${width} airport page: a lounge without a page → the template page, with the same choices`, /^\/en-uk\/find\/lounge\?propertycode=PRPRTY\d+&/.test(other) && other.includes('adult=2&children=1'), other);
  check(`${width} airport page: all 5 HKG lounges with pages link to them`, ['PRPRTY813', 'PRPRTY814', 'PRPRTY815', 'PRPRTY816', 'PRPRTY817'].every((code) => links.some((h) => h.startsWith(`${AIRPORT}/`) && h.includes(`propertycode=${code}&`))), JSON.stringify(links));
  await page.close();

  // 7. another language: the same sheet gives the lounge's page in its own folder (pt-br: "Ver")
  page = await open(width, '/pt-br/find/china-regions/hong-kong/hong-kong');
  const pt = await page.evaluate(() => [...document.querySelectorAll('.property-list-cards > li')]
    .map((li) => [li.querySelector('a.button')?.textContent.trim(), li.querySelector('a.button')?.getAttribute('href') || '']));
  const ptGate1 = pt.find(([, h]) => h.includes('PRPRTY816'))?.[1] || '';
  check(`${width} pt-br city page: "Ver", Gate 1 → /pt-br/finds/…/departures-near-gate-one`, pt.length > 0 && pt.every(([l]) => l === 'Ver') && ptGate1.startsWith(`${AIRPORT.replace('/en-uk/', '/pt-br/')}/departures-near-gate-one?propertycode=PRPRTY816`), JSON.stringify([pt.length, ptGate1]));
  await page.close();
  /* eslint-enable no-await-in-loop */
}
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);

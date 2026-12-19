// Property List's optional `iata-code` row (an airport listing page), on the local Hong Kong city page
// (/en-uk/find/china-regions/hong-kong/hong-kong) with GetAllProperties routed to the stage service's
// real answer for HKHKG (ppg-app, fixtures/: 12 HKG lounges, 1 HKKW rail station lounge, 1 pass). As
// the service, the route answers an iataCode with that airport's lounges only (no pass). The row is
// added to the page's block for the airport cases.
// Usage: node iata-code.test.mjs [width]
import { readFileSync } from 'node:fs';
import { PW, UA } from '../booking-widget/harness.mjs';

const { chromium } = await import(PW);
const HOST = process.env.BW_HOST || 'http://localhost:3000';
const PATH = '/en-uk/find/china-regions/hong-kong/hong-kong';
const CITY = JSON.parse(readFileSync(new URL('./fixtures/getallproperties-hkhkg.json', import.meta.url), 'utf8'));
const widths = process.argv[2] ? [Number(process.argv[2])] : [1440, 375];
const THIRD = /googletagmanager|adobedtm|netcore|facebook|stackadapt|yimg|hansel|consentag\.eu|ctnsnet|bing|denomatic|affilired|lkh\.plaza|cookielaw|hcaptcha|zdassets/;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`); };

/**
 * The page, with an `iata-code` row added to the block (none: the city page as authored), and the
 * service's requests.
 */
async function open(width, { iata = null, query = '' } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, userAgent: UA });
  page.setDefaultTimeout(20000);
  page.errors = [];
  page.asked = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.route(THIRD, (r) => r.abort());
  await page.route(/GetAllProperties/, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const params = new URL(r.request().url()).searchParams;
    page.asked.push(params);
    const askedIata = (params.get('iataCode') || '').toUpperCase();
    const items = askedIata ? CITY.items.filter((i) => i.iataCode === askedIata && i.propertyTypeCode === 'LOUNGE') : CITY.items;
    return r.fulfill({
      status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ...CITY, count: items.length, items }),
    });
  });
  if (iata !== null) {
    await page.route((url) => url.pathname === PATH, async (r) => {
      const resp = await r.fetch();
      const body = (await resp.text()).replace('<div class="property-list">', `<div class="property-list"><div><div>iata-code</div><div>${iata}</div></div>`);
      return r.fulfill({ response: resp, body, headers: { ...resp.headers(), 'content-type': 'text/html' } });
    });
  }
  await page.goto(`${HOST}${PATH}${query}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('.property-list .property-list-results > *', { timeout: 30000 });
  await page.waitForTimeout(800);
  return page;
}

const state = (page) => page.evaluate(() => {
  const b = document.querySelector('.property-list');
  return {
    headings: [...b.querySelectorAll('.property-list-heading')].map((h) => h.textContent.trim()),
    cards: b.querySelectorAll('.property-list-cards > li').length,
    // (the Filters dialog is inside the block on phones)
    airportFilter: b.querySelectorAll('input[data-group="airport"]').length,
    serviceFilter: !!b.querySelector('input[data-group="service"]'),
    message: b.querySelector('.property-list-message')?.textContent.trim() || '',
  };
});

for (const width of widths) {
  /* eslint-disable no-await-in-loop */
  // 1. the city page as authored: the whole city, the Airport / Rail Station filter
  let page = await open(width);
  const city = await state(page);
  const cityAsked = page.asked.at(-1);
  check(`${width} city page (no row): 14 cards in HKG and HKKW groups, the Airport filter (2 options), no iataCode asked`, city.headings.some((h) => /HKG/.test(h)) && city.headings.some((h) => /Kowloon|HKKW/i.test(h)) && city.cards === 14 && city.airportFilter === 2 && !cityAsked.has('iataCode') && cityAsked.get('cityCode') === 'HKHKG', JSON.stringify([city, [...cityAsked]]));
  check(`${width} city page: no page errors`, !page.errors.length, page.errors.join(' | '));
  await page.close();
  const kowloon = city.headings.find((h) => /Kowloon|HKKW/i.test(h));

  // 2. iata-code HKG: Hong Kong International Airport only, then the city's pass (as the source's
  // airport page), so the whole city is asked for
  page = await open(width, { iata: 'HKG' });
  let s = await state(page);
  let asked = page.asked.at(-1);
  check(`${width} iata-code HKG: the whole city asked (cityCode HKHKG, no iataCode: that answer has no pass)`, !asked.has('iataCode') && asked.get('cityCode') === 'HKHKG', JSON.stringify([...asked]));
  check(`${width} iata-code HKG: the 12 HKG lounges and the city's pass (13); no Kowloon station; no Airport filter; Service Type kept`, !s.headings.includes(kowloon) && s.headings.some((h) => /HKG/.test(h)) && s.cards === city.cards - 1 && s.airportFilter === 0 && s.serviceFilter, JSON.stringify(s));
  check(`${width} iata-code HKG: no page errors`, !page.errors.length, page.errors.join(' | '));
  await page.close();

  // 3. iata-code hkkw (lower case, a station): its one lounge, then the pass
  page = await open(width, { iata: ' hkkw ' });
  s = await state(page);
  asked = page.asked.at(-1);
  check(`${width} iata-code " hkkw ": read as HKKW; the station's lounge and the pass only`, !asked.has('iataCode') && JSON.stringify(s.headings.filter((h) => h !== kowloon && !/pass/i.test(h))) === '[]' && s.headings.includes(kowloon) && s.cards === 2 && s.airportFilter === 0, JSON.stringify([s, asked.get('iataCode')]));
  await page.close();

  // 4. the authored code wins over the page address's ?airport=
  page = await open(width, { iata: 'HKG', query: '?airport=HKKW' });
  s = await state(page);
  asked = page.asked.at(-1);
  check(`${width} iata-code HKG with ?airport=HKKW: the address doesn't change it (no iataCode asked; HKG shown)`, !asked.has('iataCode') && !s.headings.includes(kowloon) && s.headings.some((h) => /HKG/.test(h)), JSON.stringify([s.headings, asked.get('iataCode')]));
  await page.close();

  // 5. a code with no lounge in the city: "No lounges found." (the pass alone isn't a listing)
  page = await open(width, { iata: 'PEK' });
  s = await state(page);
  check(`${width} iata-code PEK (none in Hong Kong): "No lounges found.", no cards`, /No lounges found/.test(s.message) && s.cards === 0, JSON.stringify(s));
  await page.close();

  // 6. not a code: ignored, the whole city (as the city page)
  page = await open(width, { iata: 'H K-G!' });
  s = await state(page);
  asked = page.asked.at(-1);
  check(`${width} iata-code "H K-G!" (not a code): ignored, the whole city, no iataCode asked`, !asked.has('iataCode') && s.cards === city.cards && s.airportFilter === 2, JSON.stringify([s.cards, s.airportFilter, [...asked]]));
  await page.close();

  // 7. the city page with ?airport=HKG (the home page search's link): as before (the service's
  // HKG answer: its 12 lounges, no pass)
  page = await open(width, { query: '?airport=HKG' });
  s = await state(page);
  asked = page.asked.at(-1);
  check(`${width} city page with ?airport=HKG: as before (iataCode=HKG asked, the 12 HKG lounges)`, asked.get('iataCode') === 'HKG' && s.cards === 12 && !s.headings.includes(kowloon), JSON.stringify([s.cards, s.headings, asked.get('iataCode')]));
  await page.close();
  /* eslint-enable no-await-in-loop */
}
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);

// Property Detail: a room service's Rooms (Private Resting Area, as PPL2 staging's), on the local
// /en-uk/find/lounge page for Heathrow T2 (PRPRTY943). The services and price calls are routed with
// the stage's real answers (fixtures/), plus a Lounge service beside Private Resting Area for the
// switch; the cart is routed (a POST answers a cart id, the GET a line as posted).
// Usage: node rooms.test.mjs [width]
import { readFileSync } from 'node:fs';
import { PW, UA } from '../booking-widget/harness.mjs';

const { chromium } = await import(PW);
const HOST = process.env.BW_HOST || 'http://localhost:3000';
const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const SERVICES = fixture('getservices-prprty943.json');
const PRICE = fixture('getprice-prprty943.json');
const UNIT = Number(PRICE.items[0].prices[0].totalPrice);
const THIRD = /googletagmanager|adobedtm|netcore|facebook|stackadapt|yimg|hansel|consentag\.eu|ctnsnet|bing|denomatic|affilired|lkh\.plaza|cookielaw|hcaptcha/;
const widths = process.argv[2] ? [Number(process.argv[2])] : [1440, 375];
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`); };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const json = (body) => ({
  status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body),
});
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(Date.now() + 3 * 864e5));

/** The page, its booking form (in the phone's dialog), and the calls it made. */
async function open(width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, userAgent: UA });
  page.setDefaultTimeout(30000);
  page.errors = [];
  page.prices = [];
  page.carts = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.route(THIRD, (r) => r.abort());
  await page.route(/GetServices/, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const answer = structuredClone(SERVICES);
    const [pra] = answer.items;
    answer.items.unshift({
      ...pra,
      serviceCode: 'SRVC1619',
      serviceName: 'Lounge',
      serviceDisplayName: 'Lounge',
      serviceType: 'LOUNGE',
      basedOn: 'Per Person',
      sequence: 1,
      availableProducts: [{
        productCode: 'PRD9999', displayName: 'Lounge Use - 2 Hours', durationInMinutes: '120', duration: '2 hours',
      }],
    });
    return r.fulfill(json(answer));
  });
  await page.route(/GetPrice/, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(r.request().postData());
    page.prices.push(body);
    // (as the stage: one guest per unit for the room service)
    const room = body.serviceCode === 'SRVC1621';
    const guests = body.guests.adult + body.guests.child;
    return r.fulfill(json(room && guests > 1 ? { count: 0, entity: 'products', items: [] } : PRICE));
  });
  await page.route(/ppg-app\/(cart|bookingcart)/, (r) => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (req.method() === 'POST') {
      page.carts.push(JSON.parse(req.postData()));
      return r.fulfill(json({ cartId: 'CRT_TEST' }));
    }
    const posted = page.carts.at(-1)?.products?.[0];
    return r.fulfill(json({
      cartId: 'CRT_TEST',
      currency: 'HKD',
      products: posted ? [{
        ...posted, productType: 'Regular', propertyTypeCode: 'LOUNGE', cartItemId: 'CRT_ITM_1',
      }] : [],
    }));
  });
  await page.goto(`${HOST}/en-uk/find/lounge?propertycode=PRPRTY943&currency=HKD&date=${day}&time=1100`, { waitUntil: 'load', timeout: 60000 });
  await page.locator('.cookie-consent button').first().click({ timeout: 5000 }).catch(() => {});
  if (width < 768) {
    await page.locator('.property-detail-bar-book').click();
    await page.waitForSelector('dialog.property-detail-modal[open]');
    page.F = 'dialog.property-detail-modal[open] .property-detail-form';
  } else page.F = '.property-detail-form';
  await page.waitForFunction((f) => {
    const s = document.querySelector(`${f} select[name="service"]`);
    return s && !s.disabled && s.options[0]?.value;
  }, page.F, { timeout: 60000 });
  return page;
}

const state = (page) => page.evaluate((f) => {
  const q = (s) => document.querySelector(`${f} ${s}`);
  const notice = q('.property-detail-rooms-notice');
  return {
    service: q('select[name="service"]').selectedOptions[0]?.textContent,
    rooms: q('.property-detail-rooms').hidden ? 'hidden' : q('select[name="rooms"]').value,
    options: [...q('select[name="rooms"]').options].map((o) => o.value).join(','),
    adults: +q('[name="adults"]').value,
    children: +q('[name="children"]').value,
    maxA: +q('[name="adults"]').max,
    maxC: +q('[name="children"]').max,
    notice: notice.hidden ? '' : notice.textContent,
    invalid: q('select[name="rooms"]').getAttribute('aria-invalid'),
    price: q('.property-detail-total')?.hidden ? '' : q('.property-detail-total-now')?.textContent,
    order: [...document.querySelectorAll(`${f} .property-detail-field`)].filter((x) => !x.hidden)
      .map((x) => x.querySelector('.property-detail-label')?.firstChild?.textContent.trim()),
  };
}, page.F);

for (const width of widths) {
  // eslint-disable-next-line no-await-in-loop
  const page = await open(width);
  const { F } = page;
  const plus = (name) => page.locator(`${F} [name="${name}"]`).locator('xpath=..').locator('.property-detail-step-plus').click({ force: true });
  const minus = (name) => page.locator(`${F} [name="${name}"]`).locator('xpath=..').locator('.property-detail-step-minus').click({ force: true });
  const choose = (name, value) => page.locator(`${F} select[name="${name}"]`).selectOption(value);
  const getPrice = async () => {
    await page.locator(`${F} .property-detail-get-price:not(.property-detail-reserve)`).click();
    await page.waitForFunction((f) => !document.querySelector(f).getAttribute('aria-busy'), F);
    await page.waitForTimeout(400);
  };
  /* eslint-disable no-await-in-loop */
  let s = await state(page);
  check(`${width} Lounge: no Rooms, the usual limits (9 guests, 2 children per adult)`, s.service === 'Lounge' && s.rooms === 'hidden' && s.maxA === 9 && s.maxC === 2 && !s.order.includes('Rooms'), JSON.stringify(s));
  await choose('service', { label: 'Private Resting Area' });
  s = await state(page);
  check(`${width} Private Resting Area: Rooms after Service Details (1, 2, 3; 1 chosen), 1 guest a room`, s.rooms === '1' && s.options === '1,2,3' && JSON.stringify(s.order.slice(4)) === JSON.stringify(['Services', 'Service Details', 'Rooms', 'Promo Code']) && s.maxA === 1 && s.maxC === 0, JSON.stringify(s));
  await plus('adults');
  await plus('children');
  s = await state(page);
  check(`${width} 1 room: + adult and + child pulled back (1 adult, 0 children)`, s.adults === 1 && s.children === 0, JSON.stringify(s));
  await choose('rooms', '2');
  await plus('adults');
  await plus('children');
  s = await state(page);
  check(`${width} 2 rooms: 2 adults, then no child (2 guests)`, s.adults === 2 && s.children === 0 && s.maxA === 2 && s.maxC === 0, JSON.stringify(s));
  await choose('rooms', '3');
  await plus('children');
  s = await state(page);
  check(`${width} 3 rooms: 2 adults + 1 child`, s.adults === 2 && s.children === 1 && s.maxC === 1, JSON.stringify(s));
  await getPrice();
  s = await state(page);
  const asked = page.prices.at(-1);
  check(`${width} Get Price, 3 rooms: one unit asked (1 adult), the price × 3`, asked?.serviceCode === 'SRVC1621' && asked.guests.adult === 1 && asked.guests.child === 0 && !('rooms' in asked) && s.price === `HKD ${(UNIT * 3).toFixed(2)}`, JSON.stringify([asked, s.price]));
  await choose('rooms', '1');
  s = await state(page);
  check(`${width} fewer rooms: the guests pulled back to 1 adult, the price cleared`, s.adults === 1 && s.children === 0 && !s.price, JSON.stringify(s));
  await choose('rooms', '3');
  const before = page.prices.length;
  await getPrice();
  s = await state(page);
  check(`${width} 3 rooms, 1 guest: the note, Rooms marked, no price asked`, s.notice === 'Please choose at least 3 guest(s) for 3 room(s).' && s.invalid === 'true' && page.prices.length === before && !s.price, JSON.stringify(s));
  await plus('adults');
  s = await state(page);
  check(`${width} a change clears the note`, !s.notice && !s.invalid, JSON.stringify(s));
  await minus('adults');
  // Reserve Now, 2 rooms with 2 adults: the cart line's quantity 2
  await choose('rooms', '2');
  await plus('adults');
  await getPrice();
  await page.locator(`${F} .property-detail-reserve`).click();
  await page.waitForTimeout(3000);
  const product = page.carts.at(-1)?.products?.[0];
  check(`${width} Reserve Now, 2 rooms: the cart's product quantity 2, 2 adults`, product?.quantity === 2 && product.guestsCount?.adult === '2', JSON.stringify(product));
  await page.close();
  // the switch: Rooms 2 → Lounge (hidden, back to 1, the usual limits) → Private Resting Area
  const p2 = await open(width);
  page.F = p2.F;
  await p2.locator(`${p2.F} select[name="service"]`).selectOption({ label: 'Private Resting Area' });
  await p2.locator(`${p2.F} select[name="rooms"]`).selectOption('2');
  await p2.locator(`${p2.F} [name="adults"]`).locator('xpath=..').locator('.property-detail-step-plus').click({ force: true });
  await p2.locator(`${p2.F} select[name="service"]`).selectOption({ label: 'Lounge' });
  s = await state(p2);
  const hiddenValue = await p2.locator(`${p2.F} select[name="rooms"]`).inputValue();
  check(`${width} switch to Lounge: Rooms hidden and back to 1, the usual limits, 2 adults kept`, s.rooms === 'hidden' && hiddenValue === '1' && s.adults === 2 && s.maxA === 9, JSON.stringify([s, hiddenValue]));
  await p2.locator(`${p2.F} .property-detail-get-price:not(.property-detail-reserve)`).click();
  await p2.waitForTimeout(1500);
  check(`${width} Lounge's Get Price: its guests as chosen, no rooms`, p2.prices.at(-1)?.guests.adult === 2 && !('rooms' in p2.prices.at(-1)), JSON.stringify(p2.prices.at(-1)));
  await p2.locator(`${p2.F} select[name="service"]`).selectOption({ label: 'Private Resting Area' });
  s = await state(p2);
  check(`${width} back to Private Resting Area: 1 room, 1 adult`, s.rooms === '1' && s.adults === 1, JSON.stringify(s));
  check(`${width} no page errors`, !p2.errors.length && !page.errors.length, [...page.errors, ...p2.errors].join(' | '));
  await p2.close();
  // + at the room limit: the amber callout at the top of the form ("Max total person number for
  // selected service and product is {n}", n = 1 a room), the count kept; − or a change takes it away
  const p3 = await open(width);
  const G = p3.F;
  const plus3 = (name) => p3.locator(`${G} [name="${name}"]`).locator('xpath=..').locator('.property-detail-step-plus').click({ force: true });
  const choose3 = (name, value) => p3.locator(`${G} select[name="${name}"]`).selectOption(value);
  const minus3 = (name) => p3.locator(`${G} [name="${name}"]`).locator('xpath=..').locator('.property-detail-step-minus').click({ force: true });
  const notice = () => p3.evaluate((f) => {
    const n = document.querySelector(`${f} .property-detail-guests-notice`);
    return n.hidden ? '' : n.textContent;
  }, G);
  const counts = () => p3.evaluate((f) => `${document.querySelector(`${f} [name="adults"]`).value}+${document.querySelector(`${f} [name="children"]`).value}`, G);
  const max = (n) => `Max total person number for selected service and product is ${n}`;
  await p3.locator(`${G} select[name="service"]`).selectOption({ label: 'Private Resting Area' });
  check(`${width} no callout to start with`, await notice() === '', await notice());
  await plus3('adults');
  check(`${width} 1 room, + adult at the limit: "${max(1)}", still 1 adult`, await notice() === max(1) && await counts() === '1+0', JSON.stringify([await notice(), await counts()]));
  const look = await p3.evaluate((f) => {
    const n = document.querySelector(`${f} .property-detail-guests-notice`);
    const c = getComputedStyle(n);
    const i = getComputedStyle(n, '::before');
    const r = n.getBoundingClientRect();
    const fields = document.querySelector(`${f} .property-detail-fields .property-detail-field`).getBoundingClientRect();
    const first = n.parentElement.firstElementChild === n;
    return {
      first, role: n.getAttribute('role'), font: c.fontSize, lh: c.lineHeight, color: c.color, bg: c.backgroundColor, border: c.borderTop, radius: c.borderRadius, padding: c.padding, align: c.justifyContent, icon: `${i.width}/${i.height}/${i.backgroundColor}/${i.color}`, beyond: Math.round(fields.x - r.x), inView: r.top >= 0 && r.bottom <= window.innerHeight,
    };
  }, G);
  check(`${width} the callout: first in the form, an alert, 16px/24px, #92400e on #fffbeb, 1px #f5ca45, 4px round, 2px 10px, centred, a 16px "!", 12px beyond the fields (phones: their width), in view`, look.first && look.role === 'alert' && look.font === '16px' && look.lh === '24px' && look.color === 'rgb(146, 64, 14)' && look.bg === 'rgb(255, 251, 235)' && look.border === '1px solid rgb(245, 202, 69)' && look.radius === '4px' && look.padding === '2px 10px' && look.align === 'center' && look.icon === '16px/16px/rgb(146, 64, 14)/rgb(255, 255, 255)' && look.beyond === (width < 768 ? 0 : 12) && look.inView, JSON.stringify(look));
  await choose3('rooms', '2');
  check(`${width} Rooms changed: the callout gone`, await notice() === '', await notice());
  await plus3('adults');
  check(`${width} 2 rooms, + adult under the limit: 2 adults, no callout`, await notice() === '' && await counts() === '2+0', JSON.stringify([await notice(), await counts()]));
  await plus3('children');
  check(`${width} 2 rooms, + child at the limit: "${max(2)}"`, await notice() === max(2) && await counts() === '2+0', JSON.stringify([await notice(), await counts()]));
  await minus3('adults');
  check(`${width} − adult: the callout gone, 1 adult`, await notice() === '' && await counts() === '1+0', JSON.stringify([await notice(), await counts()]));
  await choose3('rooms', '3');
  await plus3('adults');
  await plus3('children');
  await plus3('adults');
  check(`${width} 3 rooms, 2 adults + 1 child, + adult: "${max(3)}"`, await notice() === max(3) && await counts() === '2+1', JSON.stringify([await notice(), await counts()]));
  await p3.locator(`${G} .property-detail-get-price:not(.property-detail-reserve)`).click();
  await p3.waitForTimeout(800);
  check(`${width} Get Price: the callout gone`, await notice() === '', await notice());
  await p3.locator(`${G} select[name="service"]`).selectOption({ label: 'Lounge' });
  for (let i = 0; i < 9; i += 1) await plus3('adults');
  check(`${width} Lounge at its own limit (9 guests: 8 adults + the child kept): + says nothing, as before`, await notice() === '' && await counts() === '8+1', JSON.stringify([await notice(), await counts()]));
  check(`${width} no page errors (the callout's page)`, !p3.errors.length, p3.errors.join(' | '));
  await p3.close();
  /* eslint-enable no-await-in-loop */
}
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);

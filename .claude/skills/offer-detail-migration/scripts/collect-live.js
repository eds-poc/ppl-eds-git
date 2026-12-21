/* eslint-disable no-await-in-loop */
// Collects live offer detail pages for build-offers.mjs. The live site blocks plain downloads
// (Cloudflare), so this runs in a browser tab already open on https://www.plazapremiumlounge.com
// (same-origin fetch + DOMParser). Run it with the browser's evaluate tool, once per output and
// language:
//
//   collectLive(LOCALE, PATHS)  -> save as migration-work/offers-src/<locale>/live.json
//   collectCssJs(LOCALE, PATHS) -> save as migration-work/offers-src/<locale>/live-css-js.json
//
// LOCALE is the live site's language folder (e.g. 'en-uk', 'zh-cn'); PATHS are the page paths
// below /<LOCALE>/offers/ as the live site writes them (e.g. 'vino-volo-dining-pass',
// '2x_rewards_hsbc/elevate_your_winter_travel').

const offers = (locale) => `/${locale}/offers/`;
const parse = async (url) => new DOMParser().parseFromString(await (await fetch(url)).text(), 'text/html');

// banner, heading, .fr-view HTML, title, description, keywords and whether a lounge widget is there
// eslint-disable-next-line no-unused-vars
async function collectLive(locale, paths) {
  const out = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const path of paths) {
    const d = await parse(offers(locale) + path);
    const bg = d.querySelector('.pagebannerImg')?.getAttribute('style') || '';
    const h2 = d.querySelector('.title-wrapper h2');
    out.push({
      path,
      title: d.querySelector('title')?.textContent.trim(),
      description: d.querySelector('meta[name=description]')?.getAttribute('content') || '',
      ogImage: d.querySelector('meta[property="og:image"]')?.getAttribute('content') || '',
      banner: (bg.match(/url\((['"]?)(.+?)\1\)/) || [])[2] || '',
      h2: h2?.textContent.trim(),
      h2html: h2?.innerHTML.trim(),
      frs: [...d.querySelectorAll('.fr-view')].map((f) => f.innerHTML),
      widget: !!d.querySelector('section.offer-place-wrapper'),
      keywords: d.querySelector('meta[name=keywords]')?.getAttribute('content') || '',
    });
  }
  return JSON.stringify(out);
}

// the page's own CSS (head <style> not on the offers listing page) and scripts (inline <script>
// directly in <body>, outside .fr-view and the lounge widget, not on the listing page, no
// tracking or form tokens). build-offers.mjs also drops a script found on 3+ pages (site code).
// eslint-disable-next-line no-unused-vars
async function collectCssJs(locale, paths) {
  const norm = (t) => t.replace(/\s+/g, ' ').trim();
  const base = await parse(offers(locale).replace(/\/$/, ''));
  const baseStyles = new Set([...base.querySelectorAll('style')].map((s) => norm(s.textContent)));
  const baseScripts = new Set([...base.querySelectorAll('script')].map((s) => norm(s.textContent)));
  const out = {};
  // eslint-disable-next-line no-restricted-syntax
  for (const path of paths) {
    const d = await parse(offers(locale) + path);
    const css = [...d.querySelectorAll('style')]
      .filter((s) => !baseStyles.has(norm(s.textContent)) && !s.closest('.fr-view'))
      .map((s) => s.textContent);
    const js = [...d.querySelectorAll('body script')]
      .filter((s) => !s.src && !s.closest('.fr-view') && !s.closest('section.offer-place-wrapper')
        && s.parentElement.tagName === 'BODY'
        && !baseScripts.has(norm(s.textContent))
        && !/__RequestVerificationToken|adobeDataLayer/.test(s.textContent))
      .map((s) => s.textContent);
    out[path] = { css, js };
  }
  return JSON.stringify(out);
}

// live text, image and link counts of the .fr-view content, to compare with the migrated page
// eslint-disable-next-line no-unused-vars
function liveStats(livePages) {
  const out = {};
  livePages.forEach((p) => {
    let txt = '';
    let imgs = 0;
    let links = 0;
    p.frs.forEach((h) => {
      const r = new DOMParser().parseFromString(`<body>${h}</body>`, 'text/html').body;
      r.querySelectorAll('style,script').forEach((s) => s.remove());
      txt += r.textContent.replace(/\u00a0/g, ' ').replace(/\s+/g, '');
      imgs += r.querySelectorAll('img').length;
      links += r.querySelectorAll('a[href]').length;
    });
    out[p.path] = {
      len: txt.length, imgs, links, h2: p.h2,
    };
  });
  return JSON.stringify(out);
}

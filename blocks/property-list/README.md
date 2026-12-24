# Property List: authoring guide

A city's lounges, loaded live from the Plaza Premium properties service, as the source city pages
(e.g. `/en-uk/find/china-regions/hong-kong/hong-kong`):
- **Filters:** a sidebar with Airport / Rail Station, Service Type and Features (a **Filters**
  button on phones).
- **Cards:** grouped by airport or station. Each card has a photo slider, the lounge's name,
  location, opening hours, features, price and a **View** button to the lounge's page.

## Table: two columns, a setting per row

| Property List | |
| --- | --- |
| city-code | HKHKG |
| iata-code | HKG |

Give **a city code, an IATA code or both** (at least one).

- **city-code**: the code the properties service uses for the city, e.g. `HKHKG`
  (Hong Kong) or `SGSIN` (Singapore). Capitals don't matter.
- **iata-code**: makes the block an **airport listing** (one airport's page, e.g.
  `/en-uk/find/china-regions/hong-kong/hong-kong/hong-kong-international-airport`). The code of
  one airport or station, e.g. `HKG` (Hong Kong International Airport) or `HKKW` (the West
  Kowloon rail station). Capitals don't matter.
  - **With the city's `city-code` too:** that airport's lounges, then the city's passes, as the
    source's airport pages (e.g. Hong Kong International Airport: its lounges, then Plaza Premium
    Lounge Pass). The block asks the service for the whole city and keeps that airport's lounges
    itself: the service's answer for one airport (`iataCode`) leaves the city's passes out.
  - **On its own (no `city-code`):** the service's answer for that airport (`iataCode`): its
    lounges, without the city's passes.
  - Either way the Airport / Rail Station filter isn't shown (there's one); Service Type and
    Features stay.
  - An airport in the page address (`?airport=…`) doesn't change it.
  - A code with no lounge (in the city) shows "No lounges found." (the preview site says which
    code). A value that isn't a code (letters and digits only) is ignored (the preview site's
    browser console says so): with a `city-code` the whole city shows; without one, "No lounges
    found." and nothing is asked for.
  - **Leave the row out** for a city page: the whole city, as before.
- **No View button row:** every card has its **View** button (the site's label, as the source:
  View, 查看, 表示, Ver), linking to the lounge's page from the lounge index (see Lounge page
  links below). A `view-button` row left on a page from before is ignored.
- Setting names ignore capitals and spaces (`City code` works too). A table with just one value
  (the city code) also works.
- Everything else comes from the service or the site settings:
  - photos, names, locations, hours, features, prices
  - the location groups and the filter options
- **Page heading:** put the page's heading and any intro above the block, as normal page content.
- **A lounge already in the cart:** its card is faded with "This Lounge is already in your cart"
  (and a check) over it, as the source's, and it can't be opened: its name and View button can't be
  clicked or reached with the keyboard. Any booking at the lounge counts (whatever the product, date
  or guests); passes don't. It follows the cart as it changes, in other tabs too. Nothing to
  author: the message is the site's, in each language.

## Where the rest comes from

| What | From |
| --- | --- |
| The service address | Code, not content: `scripts/endpoints.js` keeps the API domain (the same for preview and live) and the `properties` endpoint path |
| What's asked for | The block's `cityCode`; on a city page, the airport chosen in the page address (`?airport=KUL`) as `iataCode`, on the first list on a page and when one airport is chosen (the service then answers that airport's lounges only, without the passes); the `languageCode` (below). An airport page with both codes asks for the whole city (`cityCode` only) and keeps that airport's lounges and the city's passes itself; an airport page with `iata-code` alone asks for `iataCode` only. With neither code nothing is asked (the service would answer every property) |
| The language of the data | The page's language folder: `/en-uk/` → `en`; `/zh-cn/`, `/zh-hk/`, `/pt-br/`, `/ja-jp/` → the same code. Pages outside a language folder: `en`. Page metadata `language-code` overrides it |
| Interface text ("Filters", "+5 more", messages) | The site's translations, by page language |
| The cards (their parts and look) | Code: `scripts/property-card.js` and `styles/property-card.css` |
| Which properties show | Active lounges, grouped by location, then passes (gift cards) at the end. Other kinds (e.g. airport dining, external partners) aren't shown |
| Green look | Plaza Premium First lounges (by the brand in the lounge's name, in each language: Plaza Premium First, 环亚优逸庭, 環亞優逸庭, プラザプレミアムファースト); every other card is maroon |

## Lounge page links

The **View** button and the lounge's name link to the lounge's **own page** from the language's
**find locations sheet**, else from the **lounge index**, else to the lounge template page of the
page's language folder (`/en-uk/find/lounge`), with the lounge's details added.

- **The find locations sheet** (first): `/data/find-locations-<language>` (e.g.
  `/data/find-locations-en-uk`), written by the location sync from the location content fragments
  (see `tools/find-sync/README.md`). Its `lounge` rows give the lounge's `propertyCode` and the
  `path` of its page, e.g. `/en-uk/find/china-regions/hong-kong/hong-kong/hong-kong-international-airport/departures-near-gate-one`.
  A lounge switched off in that language is not in the sheet, so it falls back to the next source.
- **The lounge index:** one sheet for the site, `/lounge-index` (read as `/lounge-index.json`),
  one row a lounge: `propertycode` (e.g. `PRPRTY816`) and `pagename`, its page's path **without a
  language folder** (e.g.
  `/finds/china-regions/hong-kong/hong-kong/hong-kong-international-airport/departures-near-gate-one`).
  A sheet from before, with `url` instead of `pagename`, still works.
- **Every language** adds its own folder: on an `/en-uk/` page that lounge links to
  `/en-uk/finds/…/departures-near-gate-one`, on a `/pt-br/` page to `/pt-br/finds/…`. (A path
  written with a language folder works too: the page's own folder replaces it.)
- A lounge not in the sheet (or the sheet missing) links to the template page.

The details added:

| Parameter | Value | When |
| --- | --- | --- |
| `propertycode` | The lounge's code from the service, e.g. `PRPRTY814` (the lounge page reads it) | Always. A lounge without a valid code gets no button and no name link |
| `currency` | The currency of the lounge's prices, e.g. `HKD`; else the listing page's own `currency` | When known (the lounge page uses USD otherwise) |
| `adult`, `children` | Copied from the listing page's own address (counts, e.g. the home page search's `adult=2&children=1`) | Only when the listing address has them; otherwise the lounge page starts at 1 adult |
| `date`, `time` | Copied from the listing page's own address (`YYYY-MM-DD`, `HHmm`) | Only when the listing address has valid ones; otherwise the lounge page picks today and the next half hour at the lounge |

For example, on `/en-uk/finds/china-regions/hong-kong/hong-kong/hong-kong-international-airport?adult=2&children=1&date=2026-12-18&time=1730`,
the Gate 1 lounge links to
`/en-uk/finds/…/hong-kong-international-airport/departures-near-gate-one?propertycode=PRPRTY816&currency=HKD&adult=2&children=1&date=2026-12-18&time=1730`,
and a lounge without a page to `/en-uk/find/lounge?propertycode=PRPRTY1318&currency=HKD&adult=2&children=1&date=2026-12-18&time=1730`.

## Breadcrumb (automatic)

The page's first Property List shows a breadcrumb above the filters and cards, as the source city
pages: **Home < Lounges in Hong Kong SAR, China**. Nothing to author.

- **The country** is the API's first lounge's `countryName`, in the page's language (as the API
  gives it, e.g. 中国香港特别行政区 on /zh-cn/).
- **Wording** per language, as the source: Lounges in {country} · {country}机场贵宾室 ·
  {country}機場貴賓室 · {country}のラウンジ · Salas VIP em {country}. Neither item is a link, as on
  the source.
- **Without a country** (no lounges, a missing or empty `countryName`, or the service failing):
  **Home** alone; Try again brings the country with the lounges.
- **Look:** the Breadcrumb block's (`breadcrumb.css`, loaded by the block), 30px above the filters
  and cards; on phones under the Filters button.
- Only the first Property List on a page has it; later ones don't repeat it.

## Filters (for visitors)

- **Groups:**
  - **Airport / Rail Station:** the locations in the city.
  - **Service Type:** e.g. Lounge, Shower, with All to clear the choice.
  - **Features:** e.g. Wi-Fi, Bar, VIP Room.
  - Options come from the data, without duplicates. A group with a single option is hidden.
- **Combining:** ticking several options in a group shows the properties that match any of them.
  The groups apply together.
- **Behaviour:**
  - Results change instantly, without reloading.
  - The choice is kept in the page address (e.g. `?airport=hkg&feature=wi-fi`), so a filtered
    view can be shared.
  - **Clear** resets every group.

## Messages

| Situation | Visitors see | On the preview site, authors also see |
| --- | --- | --- |
| Loading | The site's page loader (the same as on every page load), until the lounges are shown | |
| Neither a city nor an IATA code in the block (nothing is asked for) | "No lounges found." | A hint to add a city or IATA code |
| Unknown city or airport, or nothing to show | "No lounges found." | The code that returned nothing |
| No property matches the filters | "No lounges match these filters." and Clear | |
| The service is unavailable or slow (20 seconds; languages other than English can take about 10) | "We couldn't load the lounges." and Try again | |

Missing details are simply left out of a card, e.g. no price line or no hours. A property without
photos shows a plain panel.

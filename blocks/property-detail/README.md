# Property Detail: authoring guide

One lounge (or pass), loaded live from the Plaza Premium property detail service, as the source
lounge pages (e.g. Plaza Premium Lounge, Near Gate 60, Hong Kong). One template page per language
folder serves every lounge: `/en-uk/find/lounge`, `/zh-cn/find/lounge`, `/zh-hk/find/lounge`,
`/ja-jp/find/lounge`, `/pt-br/find/lounge`. The address picks the lounge:

`/en-uk/find/lounge?propertycode=PRPRTY814&currency=HKD&date=2026-10-21&time=1600`

A lounge can also have **a page of its own**, under its airport, as the source's lounge pages
(e.g. `/en-uk/finds/china-regions/hong-kong/hong-kong/hong-kong-international-airport/departures-near-gate-one`):
the same block, with the lounge's code authored in it (`property-code`), and the same address
choices (`?currency=MYR&adult=1&children=1&date=2026-12-17&time=1800`). See
[A lounge's own page](#a-lounges-own-page).

- **Desktop:**
  - a grey title band: the name, location and opening hours
  - a breadcrumb: Lounges (back to the listing the visitor came from) < the lounge
  - the first four photos beside the **Book your visit** panel; as on the source, the foot of the
    photo column fades to light grey until the pointer is over the photos
  - the panels: The Lounge, Lounge Features, Available Services, Details, and Note / Important
    Information when the note shows (an [Accordion](../accordion/README.md) with the `detail`
    option; The Lounge, Lounge Features and the note open)
- **Phones:**
  - a grey intro: a photo slider, the Departures/Arrivals badge, the name, location, hours and
    description
  - the panels, all shown open as on the source (no arrows; the headings don't open or close them)
  - a bar fixed at the bottom (as tall as its content: shorter without a Smart Traveller line): the lowest price, **Book your visit** (the booking form in a
    pop-up) and the Smart Traveller line
- **Plaza Premium First** lounges are green instead of maroon.
- **Photo gallery** (`scripts/gallery.js`, as the source's Fancybox): a photo (desktop) or a tap
  on the slider (phones) opens all the lounge's photos at that one, over a dark backdrop.
  - The toolbar: the counter ("2 / 7"), then zoom (+ to the photo's full size, − back; a click on the photo
    zooms too, and a zoomed photo can be dragged), slideshow (a photo every 3 seconds with a
    progress bar, looping; the button pauses it), full screen (where the browser allows it),
    thumbnails (shows or hides the strip at the foot) and close.
  - Previous and next at the sides, looping; the photo's name as its caption, as the source.
  - Keys as the source: the arrow keys and Page Up/Down move, Escape (or Delete) closes. Drag or
    swipe sideways to move, down to close. The focus returns to the photo that opened it.

## Pass properties

A property of passes (`propertyTypeCode` `GFTCRD`) that's active (`status` `Active`), e.g.
`?propertycode=PRPRTY1312`, shows its passes instead of the booking form, as the source's pass
pages (e.g. Plaza Premium Lounge Pass, Hong Kong):

- **Desktop:** the grey title band (the name and location) and the breadcrumb; **phones:** neither,
  as the source.
- The description, full width.
- The property's passes: a [Product Passes](../product-passes/README.md) block with the `raised`
  option (3 cards per row on desktop, 2 from 576px, 1 on phones), asked for that property's
  passes (its code and airport code, given by this block: nothing to author), in the visitor's
  currency. Learn more and Add to Cart as
  on any pass card.
- No photos, booking form, Book your visit bar or panels, and no services or price requests; the
  address keeps no date or time.

## What the service decides

| Shown | When (from the property's details) |
| --- | --- |
| The page | `status` `Active`, and `propertyTypeCode` `LOUNGE`, `GFTCRD`, `EXTNL` (an external partner's service) or `ARPRTDNG` (airport dining) |
| The booking form and the phone's Book your visit bar | `isTecoEnabled` `true` and `status` `Active`. Otherwise neither, and no services or price requests: on desktop the panels start level with the photos (e.g. Allways Airport Meet & Greet, Orlando) |
| Note / Important Information, the last panel | The `note` has text and `propertyTypeCode` is `EXTNL` or `ARPRTDNG` (a lounge's note isn't shown). Its title is the site's text in the page's language (Note / Important Information, 注意 / 重要資訊, …: `propertyPanelNote` in `scripts/i18n.js`) |

## Table: one setting, the property code

| Property Detail | |
| --- | --- |
| property-code | PRPRTY816 |

- **property-code:** the lounge (or pass property) the page shows, e.g. `PRPRTY816`, on a
  lounge's own page. In Universal Editor: the block's **Property code** field. Capitals don't
  matter; the name ignores capitals, spaces and dashes (`Property Code` works too).
  - **It wins over the address:** a `?propertycode=` in the page address (e.g. a Property List
    card's link) doesn't change the lounge; the page writes the authored code into the address.
  - **Leave it empty on the template page** (`/{lang}/find/lounge`): there the address picks the
    lounge.
  - A value that isn't a code (letters and digits only, e.g. `PR-816`): "This lounge isn't
    available.", and nothing is asked for (the address's code isn't used instead).
- Everything else comes from the service, and the texts (panel titles, buttons, messages) from
  the site's translations (`scripts/i18n.js`). Rows left on a page from before (e.g.
  `Note title`, `signup-button`) are ignored.
- Make the template page **noindex** (page metadata Robots). The block sets the page title,
  description, share image and canonical address from the lounge.

## A lounge's own page

- **The page:** the same Property Detail block, with the lounge's `property-code`, under its
  airport page, e.g.
  `…/hong-kong-international-airport/departures-near-gate-one`. Add the page metadata **Title**
  and **Description** (e.g. the source page's): the block keeps them (on the template page it
  sets them from the lounge). Its canonical address is the page itself, without the address's
  choices, as the source.
- **Its lounge:** the block's `property-code` (see [the table](#table-one-setting-the-property-code)),
  written first into the address. It works however the page is opened (a listing card, a shared
  link, a search engine). A page whose block has no `property-code` takes the address's
  `propertycode`, as the template page; with neither: "This lounge isn't available.".
- **The lounge index** (`/lounge-index`, one row a lounge: `propertycode` and `pagename`) is the
  [Property List](../property-list/README.md#lounge-page-links)'s: its cards link each lounge to
  its own page from it. This block doesn't read it: list a new lounge page in the sheet for the
  cards to link to it, **and** author its `property-code` in the block.

## The page address

| Parameter | Meaning | When missing or wrong |
| --- | --- | --- |
| `propertycode` | The lounge, e.g. `PRPRTY814`, when the block has no `property-code` (the template page); an authored code wins | "This lounge isn't available." |
| `currency` | Sent to the services, e.g. `HKD` (the "from" prices come in the lounge's own currency) | The lounge's own currency |
| `adult` | The adults, e.g. `1` (held to the guest limits below) | 1 |
| `children` | The children, e.g. `1` (held to the guest limits below) | 0 |
| `date` | The booking date, `YYYY-MM-DD` | The first bookable day at the lounge; an earlier date moves to it |
| `time` | The booking time, `HHmm` on the half hour | The first bookable time; an earlier one moves on |

The first bookable time is the half hour after now plus the lounge's booking lead time (from the
service, e.g. 1 hour: at 12:32 the first time is 14:00), as the source. Earlier times are disabled.

The page writes the date and time it shows back into the address (no reload), so a link can be
shared; the guests too, once they're in the address or changed (e.g. `adult=20&children=9`
becomes the counts the form keeps). Lounge cards in the [Property List](../property-list/README.md) link here.

## Booking panel

- **Fields:** date, time ("hrs"), adults, children, service and service details, and a promo
  code.
- **Guests,** as the source: at least 1 adult, up to two children per adult, 9 guests in all.
  The + and − buttons stop at the limits (they look the same, as the source's). Fewer adults
  take the children down with them (3 adults + 6 children, then 2 adults: 2 + 4). A typed count
  is held to the limits as it's typed, and an emptied field goes back to the least it can be.
- **Date:** the source's calendar (`scripts/date-picker.js`, shared with the [Booking Widget](../booking-widget/README.md)): one month, previous and next, days before
  the first bookable one faded and unavailable, no last day. On desktop it pops up under the date
  (with a "Date" title and close) and closes on a pick, Escape, close or a click outside; in the
  phone's Book Your Visit dialog it's always open under the date. Month names, weekdays and the
  first day of the week follow the page language, as the source (Sunday first in English, Monday
  in the others). Keyboard: the arrow keys move a day or a week, Home/End to the week's start or
  end, Page Up/Down a month (with Shift, a year), Enter or Space choose. A new date updates the
  address's `date` (and `time` when the earliest times move it), keeping its other parameters, and
  asks for that day's services.
- **Services and service details** (e.g. Lounge → Lounge Use - 2 Hours) come from the services
  service for the chosen start time. The page doesn't wait for them: the request goes out as soon
  as the lounge's details arrive, and until the answer (a few seconds) both drop-downs say
  "Loading…" and the fields are disabled. Changing the date or time asks again (the drop-downs say
  "Loading…" meanwhile), keeping the visitor's choice when it's still offered. Durations are listed shortest first. Service names follow the page language;
  the durations' names are English only (the service has no translations).
- **Rooms** (a service booked by the room, e.g. Private Resting Area: the services data's
  `serviceType` NAPROOM), as PPL2 staging's: a Rooms drop-down (1, 2 or 3, 1 chosen) after
  Service Details. Any other service hides it and sets it back to 1.
  - **The guests** fit the rooms, from the product's own limits (`additionalParams`: `maxAdults`,
    `maxChildrens`, `maxOccupancy`, `minOccupancy`, each per room, times the rooms). For Private
    Resting Area (Double) – 3 Hours (1 guest a room): 1 room takes 1 adult, 2 rooms 2 guests, 3
    rooms 3, with at least one adult. The + buttons stop there, and fewer rooms take the guests
    down with them.
  - **+ at the rooms' limit** (Adult(s) or Child(ren)): "Max total person number for selected
    service and product is 1" (the rooms' most: 1, 2 or 3), as PPL2 staging's, in the amber
    callout at the top of the form (the promo code notice's look, 16px; a little wider than the
    fields from 768px). The count stays; −, another Rooms, service, product, date or time, or Get
    Price take it away. Other services keep their silent limits.
  - **Too few guests** for the rooms (each room's `minOccupancy`): Get Price shows "Please choose
    at least 3 guest(s) for 3 room(s)." under Rooms, and asks for no price.
  - **The price:** the price service prices one room (a unit, for one guest; it takes no room
    count), so Get Price asks for one room and shows it times the rooms. Reserve Now puts the
    rooms in the cart as the line's quantity (the cart charges a unit times the quantity).
- **Get Price** asks the price service for the chosen service, duration, guests, start and promo
  code, and shows the price as the source: "Subtotal", the price before a discount struck through
  (when there's one), and the price, with **Reserve Now** in place of Get Price. Any change to the
  choices clears it again. **Reserve Now** first checks the cart, as the source's (`validtoaddcart`):
  when the cart already holds an item (a lounge or passes), the source's **Checkout Cart** dialog
  shows ("Please proceed to checkout before adding new item into cart.", View Cart opens the mini
  cart; on phones over the Book Your Visit dialog), and the cart doesn't change. Otherwise, as the
  source's, the lounge goes into the cart (the chosen product, date, time and guests, at the
  price shown; a promo code the price was given with goes onto the cart too) behind the site's
  loader, and the page goes on to **Book Your Visit** (`/{lang}/book-your-visit`; no mini cart).
  A failed add shows "Unable to add to cart." and the page stays (on phones over the Book Your
  Visit dialog). The page announces the cart's product as `property-detail:reserve`
  (`property-detail:get-price` and `property-detail:price` are announced too). When the service rejects the promo code
  (`isPromoRejected` on any item of its answer), its message shows under the promo code field
  (e.g. "No campaign found with given promocode"); the code stays in the field to be corrected,
  no price is shown and the button stays Get Price. Typing in the field hides the message.
- **No services:** a lounge without bookable services at that time (e.g. a rail lounge in the
  test data) shows a note instead of the service fields and Get Price. If the services can't be
  loaded, the note says so, with Try again.

## Where the rest comes from

| What | From |
| --- | --- |
| The service addresses | Code, not content: `scripts/endpoints.js` (the `propertyDetail` endpoint, a GET, and `propertyServices`, a POST with the start time, the lounge and its airport code, and the currency, and `propertyPrice`, a POST with the choices) |
| The language of the data | The page's language folder (as the Property List); page metadata `language-code` overrides it |
| Labels ("Date", "Get Price", panel names, "Lounge in {city}") | The site's translations, by page language, in the source pages' wording |
| Details panel | The lounge's address and phone number, and its factsheet (the service's `factsheetLink`, a PDF opening in a new tab; none, no link); the service's email addresses aren't shown |

## Messages

| Situation | Visitors see | On the preview site, authors also see |
| --- | --- | --- |
| Loading | The site's page loader until the lounge is shown (the service can take several seconds), and again while Get Price asks for the price (over the booking dialog on phones) | |
| No `property-code` in the block and no `propertycode` in the address (nothing is asked for) | "This lounge isn't available." | A hint to add the `property-code`, or an example address |
| The block's `property-code` isn't a code (nothing is asked for) | "This lounge isn't available." | The value authored |
| Unknown or inactive lounge | "This lounge isn't available." | The code that wasn't found |
| The service is unavailable or slow (15 seconds) | "We couldn't load this lounge." and Try again | |
| The services can't be loaded (an error, or 30 seconds) | "We couldn't load the services." and Try again, in the booking panel | |
| No bookable services at that time | "Online booking isn't available for this lounge." in the booking panel | |
| The promo code was rejected | The service's message in a yellow box under the promo code field; the code stays, no price, Get Price stays ("This promo code isn't valid." when the service gives no text) | |
| No price for the choices (not available then, or outside opening hours) | "This option isn't available at the selected time." above Get Price | |
| The price can't be had (an error, or 30 seconds) | "We couldn't get the price. Please try again." above Get Price | |

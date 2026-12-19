# Property Detail tests (dev only)

Browser checks for the lounge detail template (`blocks/property-detail`). Not served: `.hlxignore`
lists `test/*`. Same setup as `test/booking-widget` (its harness): the local preview, or `BW_HOST`;
`PLAYWRIGHT`.

`node rooms.test.mjs [width]` — a room service's Rooms (Private Resting Area, as PPL2 staging's), on
`/en-uk/find/lounge?propertycode=PRPRTY943` (Heathrow T2), at 1440 and 375 (the phone's Book Your
Visit dialog); 25 checks a width. The services and price calls are routed with the stage's real
answers (`fixtures/`), with a Lounge service added for the switch; the cart is routed.
- Lounge: no Rooms, the usual guest limits.
- Private Resting Area: Rooms 1–3 after Service Details; 1 guest a room (1, 2, 3 rooms), the
  limits pulled back, fewer rooms taking the guests down.
- Get Price: one room asked, the price times the rooms; too few guests: the note, no price asked.
- Reserve Now with 2 rooms: the cart's product quantity 2.
- Switching to Lounge and back: Rooms hidden and back to 1, each service's limits.
- + at the room limit (1, 2, 3 rooms): "Max total person number for selected service and product is
  {n}" in the amber callout at the top of the form (its look checked), the count kept; − , Rooms or
  Get Price take it away; Lounge at its own limit says nothing.

`node lounge-pages.test.mjs [width]`: lounges' own pages and the lounge index (17 checks a width,
at 1440 and 375). The workspace's pages (`content/en-uk/finds/…/hong-kong-international-airport/*`)
and index (`content/lounge-index.json`) are served at their real addresses; the services are the
stage's own. The stage property service sometimes takes 12–60 s for a request (the listing gives
up after 8 s: "We couldn't load the lounges"), so the test presses the listing's Try again, up to
twice, as a visitor would.
- Live's address on the Gate 1 page (`?propertycode=PRPRTY816&currency=MYR&adult=1&children=1&
  date=…&time=1800`): the lounge, 1 adult + 1 child, the date and time, MYR to the services; the
  authored title and description; the canonical without the choices; + adult writes `adult=2`.
- `adult=20&children=9`: held to the limits, the address follows.
- No `propertycode`: the index's code, put first in the address (Gate 1, Plaza Premium First).
- No code and no index: "This lounge isn't available.".
- The template page: as before (the lounge's title, the canonical with the code, 1 + 0 guests).
- The finds airport page's View buttons (no authored row; "View" on every card): the 5 HKG lounges
  link to their own pages with the listing's currency, adult, children, date and time; a lounge
  without a page links to the template.
- The pt-br Hong Kong city page: "Ver", and Gate 1 links to `/pt-br/finds/…/departures-near-gate-one`.

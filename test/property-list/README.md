# Property List tests (dev only)

Browser checks for the Property List block (`blocks/property-list`). Not served: `.hlxignore` lists
`test/*`. Same setup as `test/booking-widget` (its harness): the local preview, or `BW_HOST`;
`PLAYWRIGHT`.

`node iata-code.test.mjs [width]`: the optional `iata-code` row (an airport listing page), 10 checks
a width at 1440 and 375, on the local Hong Kong city page. GetAllProperties is routed to the test
service's real answer for HKHKG (`fixtures/getallproperties-hkhkg.json`, 2026-12-11: 12 HKG lounges,
1 HKKW rail station lounge, 1 pass), which, as the test service does, ignores `iataCode`. The row is
added to the page's block for the airport cases.

- The city page as authored: 14 cards in the HKG and HKKW groups, the Airport filter, no `iataCode`
  asked; no page errors.
- `HKG`: `iataCode=HKG` asked with the city code; only the HKG lounges and the city's pass; no
  Airport filter (Service Type kept); no page errors.
- `" hkkw "`: read as HKKW; the station's lounge and the pass.
- `HKG` with `?airport=HKKW` in the address: the authored code wins.
- `PEK` (no lounge in Hong Kong): "No lounges found.".
- Not a code (`H K-G!`): ignored, the whole city.
- The city page with `?airport=HKG` (the home page search's link): as before.

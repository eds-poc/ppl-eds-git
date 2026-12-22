# Offers Carousel

A carousel of offer cards loaded from an offers JSON (an Edge Delivery query index), with an
optional button below it (source: the home page's "Explore Latest Offers" section).

## Authoring (Universal Editor)

The block has three settings in its properties panel; the cards themselves aren't authored.

| Field | What it does |
| --- | --- |
| **Offers endpoint** | The offers JSON on the page's own site: a path such as `/en-uk-offers.json?limit=10000`, or a full address on the same site. Empty: this language site's offers (`/en-uk-offers.json` on an en-uk page). |
| **Offer link text** | The link on each card to its offer page, e.g. `Explore Offer`. The link's address comes from the offer's `path` in the JSON. Empty: the card's title is the link. |
| **Button link** / **Button label** | The optional button below the cards, e.g. `Explore Latest Offers` linking to the offers page. Styled as an outline button. |

## Which offers show

- The offers whose `showOnHomepage` column is `true`, newest first (the `date` column, else
  `lastModified`).
- Each card shows the offer's `image`, `title`, `description` and the offer link.
- While the offers load, two placeholder cards hold their place.
- With more than one card, arrows, swipe and the keyboard move through the cards (one card per
  view below 650px, two from 650px).

## When no offers show

- On the live site the cards area stays empty, and the browser console says why.
- In the Universal Editor, a dashed notice shows instead: the endpoint couldn't be loaded (and why),
  or it has no homepage offers.

### Endpoints on another site

Only an endpoint on the page's own site is read. A full address on another site (e.g.
`https://aem-dev.plazapremiumlounge.com/en-uk-offers.json` on an aem.page or author page) shows the
notice "not an address on this site". Use the path form instead: it's read from whichever site
the page is on.

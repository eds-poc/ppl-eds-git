# Quick Buy: authoring guide

A row of lounge passes to buy, as the source Lounge Passes page's quick buy ("The Smart
Traveller's Choice"). The page names the passes, their tags and their Best for lines; everything
else (the image, name, price, price per visit, points and details) comes from the passes service,
so it's always current.

## Table: an optional header row, the service's codes, then one row per pass, 2 columns

| Quick Buy | |
| --- | --- |
| ## The Smart Traveller's Choice<br>Discover unparalleled service and seamless worldwide access with our curated Global Passes | |
| propertycode | PRPRTY1235 |
| iata-code | HKG |
| PRD3705 | Easy Start<br>- One for departure, one for return<br>- Ideal for a single round-trip holiday |
| PRD3696 | Most Popular<br>- Admit up to 4 companions in one visit<br>- Or split across two separate trips<br>- Or gift individual lounge vouchers to friends |
| PRD3695 | Best Value<br>- Up to 10 guests admitted per visit<br>- … |

- **Header row (optional):** a heading and an intro line, shown centred above the passes. Leave
  its second cell empty.
- **`propertycode` and `iata-code` rows (required):** the property code and airport (IATA)
  code the passes service is asked with, e.g. `propertycode | PRPRTY1235` and `iata-code | HKG`.
  Letters and digits only; the key's case, spaces and dashes don't matter (`Property Code` works
  too). They can go anywhere in the table. The page metadata isn't used for these.
- **Column 1:** the pass's product code (e.g. `PRD3705`). Passes appear in the order you write
  them.
- **Column 2:** the tag on the card (the first line, e.g. `Most Popular`; leave it out for no
  tag), then a bulleted list of what the pass is best for. "Best for" is added above the list
  (in the page language); without a list, the card has no Best for part.
- Don't type names, prices or points: they come from the service.

## What visitors see

- **A white panel** with the header and one card per pass: 1 per row on phones, 2 from 768px, 3
  from 992px (the site's breakpoints).
- **Each card:** the tag, the pass image, the name, the price and the price per visit (e.g.
  "USD 99.00 (USD 49.50/Visit)"), the Smart Traveller points ("+150 ST Points", ST as its icon),
  the Best for lines, **Learn more** and **Add to Cart**.
- **Price:** the pass's regular rate (a pass can have several; member and partner rates are
  passed over), the first one still in stock.
- **While the passes load** (the service takes a few seconds), the cards show the tags and Best
  for lines, with quiet bars for the rest; nothing moves when the passes arrive.
- **Loading:** one call to the passes service brings all the passes (it takes one product code
  per call, and its whole list answers as fast as one code); a code the list doesn't have is
  asked for on its own. The list is kept for the visitor's session (about 15KB, for 30 minutes),
  so a page seen again shows its passes at once while a fresh list is fetched; a changed price
  then replaces the kept one. If that refresh fails, the kept passes stay.
- **Learn more** opens the pass's details in a pop-up, as the source: the image, name, where it's
  valid, the price and points, the description from the service, and Add to Cart.
- **Add to Cart** announces the choice (a `quick-buy:add-to-cart` event with the product code, the
  catalogue code the source's cart uses, the name and the price). The cart takes it as a pass (see
  [docs/cart.md](../../docs/cart.md)). While the pass is in the cart, its buttons read **Add More**
  (adding one more).
- **`?selectedPassID=<product code>`** in the page address puts that pass into the cart once the
  passes are in (see docs/cart.md).

## Not authored here

| What | From |
| --- | --- |
| The service | `scripts/endpoints.js` (`productPasses`, a POST with a JSON body of the property code, airport code, currency and product code) |
| Currency | The visitor's currency, as on the rest of the site (the address's `currencyCode` or `currency`, e.g. `?currencyCode=HKD`, then the one applied this session, then the one for their location; else USD) |
| Names, descriptions | The service's, in English (it has no translations) |

## Messages

| Situation | Visitors see | On the preview site, authors also see |
| --- | --- | --- |
| The `propertycode` or `iata-code` row is missing or not valid | Nothing (the block is hidden) | Which row is missing or wrong |
| A product code isn't in the service, or has no price | The other passes | Which code was left out |
| No pass could be shown | Nothing | Why |
| The service doesn't answer | "We couldn't load the passes." with Try again | |

## In Universal Editor

- **Adding a pass with +:** the new pass starts empty and shows as a dashed card saying "New pass: add a product code (e.g. PRD3705), then its tag and Best for list." Select it and fill in the Product code and Tag and Best for fields.
- **Every pass keeps a card in the editor**, so you can always select it: a pass whose code isn't in the passes service, or isn't a valid code, shows as a dashed card with a note saying why, instead of being left out. The same messages as on the preview site show below the passes.
- On the live site nothing changes: passes that can't be shown are left out, as in the table above.

# Product Passes: authoring guide

A grid of lounge passes to buy, as the passes on the source offer pages (e.g. the Canada pass
offer, `/en-uk/offers/ppl-pass-canada`). The page lists the passes' product codes; the passes and
everything on them (the image, name, location, price, points and locations) come from the passes
service, so they're always current.

## Table: the product codes, 2 columns

| Product Passes | |
| --- | --- |
| Products | PRD3696, PRD3654 |
| Empty message | No passes are available right now. |

- **Products:** the passes' product codes (e.g. `PRD3696`), separated by commas (or one per line).
  The passes service is asked for those products only (its `productCode` list, in the visitor's
  currency); the passes shown are the ones it answers, in its order. Keep the row; left empty,
  the request has no product codes, and the block shows every pass the service answers.
- No property or airport code: the block doesn't ask with them. A `propertycode` or `iata-code`
  row left from before is ignored (a row not known, see Messages).
- **Empty message** (optional): shown when the service answers no passes. Without it, nothing is
  shown then.
- Row names ignore capitals and spaces.

### Option

- **raised:** rounder cards (24px corners), a shadow all round and the rows closer together (20px),
  as the passes on the source's pass property pages.

## What visitors see

- **Cards** (1 per row on phones, 2 from 576px, 3 from 768px):
  - the pass's image;
  - its name, with its first location under it, beside the price ("USD 129.00") and the Smart
    Traveller points ("+150 ST Points");
  - a dashed line, then every location the pass is valid at, as a tag;
  - **Learn more**, which opens the pass's details in a pop-up (the image, name, where it's valid,
    price, points, description and Add to Cart);
  - **Add To Cart** at the foot of the card (a row's buttons line up). The cart takes the pass (a
    `product-passes:add-to-cart` event, see [docs/cart.md](../../docs/cart.md)); while the pass is
    in the cart, its buttons read **Add More**.
- **While the passes load** (the service takes a few seconds), three placeholder cards. The list
  is kept for the visitor's session, so a page seen again shows its passes at once while a fresh
  list is asked for.
- **Price:** each pass's regular rate (not a member or partner rate), in the visitor's currency.
- **`?selectedPassID=<product code>`** in the page address puts that pass into the cart once the
  passes are in (see docs/cart.md).

## Not authored here

| What | From |
| --- | --- |
| The service | `scripts/endpoints.js` (`productPasses`, a POST with a JSON body of the product codes and the currency) |
| Currency | The visitor's currency, as on the rest of the site (the address's `currencyCode` or `currency`, e.g. `?currencyCode=HKD`, then the one applied this session, then the one for their location; else USD) |
| Names, locations, descriptions | The service's, in English |
| Learn more, Add to Cart, the pop-up | `scripts/passes.js` and `styles/passes.css` |

## Messages

| Situation | Visitors see | On the preview site, authors also see |
| --- | --- | --- |
| A row the block doesn't know, a missing `Products` or `Empty message` row, or a code that isn't a product code | The passes | A note in the browser console |
| The service answers no passes | The Empty message, if authored | |
| The service doesn't answer | "We couldn't load the passes." with Try again | |

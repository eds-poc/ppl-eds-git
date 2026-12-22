# Carousel Cards: authoring guide

A looping row of cards, as in the homepage offers carousel: an image, a title, a short description (up to 2 lines are shown) and a link. On phones one card is shown at a time; from 650px wide, two. Arrows on the sides move one card at a time, cards can be swiped or dragged, and the row loops back to the first card after the last. With fewer cards than fit, the cards just sit side by side without arrows.

## Table: one row per card, 2 cells

| Carousel Cards |  |
| --- | --- |
| *image* | #### Offer title<br>Short description…<br>[Explore Offer](/en-uk/offers/…) |
| *image* | … |

- **Image cell:** the card image. Landscape images work best; they're shown at 5:3.
- **Text cell, top to bottom:**
  - **Tag (optional):** a short line before the title, e.g. `New`, shown as a small pill on the image. (The homepage offers carousel doesn't show one.)
  - **Title:** any heading level. It always looks the same, so pick the level that fits the page.
  - **Description:** any text. Only the first 2 lines are shown, ending with "…".
  - **Link:** a paragraph with just a link becomes "Explore Offer →". Make it **bold** or *italic* to show it as a button instead.
- **Order of cells** doesn't matter. Empty rows are skipped.

## Optional buttons below the cards

Add a row with a small **Buttons** table inside, written like a Buttons block, to show buttons centred below the cards (as "Explore Latest Offers" on the homepage):

| Buttons |
| --- |
| [Explore Latest Offers](/en-uk/offers) |

- Without options, buttons are the outline style, as on the homepage. Use `Buttons (primary)` or a style cell per button (`tint`, `large`, …) to change it; see the Buttons block guide.
- What a button does comes from its link: pages navigate, `#book-now` opens the Book Now modal, other websites open in a new tab.

## Authoring in Universal Editor

Everything the carousel shows is authored in the block itself: the cards come from nowhere else.
Select the Carousel Cards block and use **+** to add:

- **Card:** one per card.
  - **Image** and **Alt:** the card image and its description.
  - **Text:** in this order, all optional except the title: a tag line (e.g. `New`), the title as
    a heading, the description, and a paragraph with just a link (e.g. "Explore Offer").
  - Edit the image and text in the card's properties panel: select the card on the page (or in
    the content tree). The text can't be edited in place, as the card is rebuilt from it.
  - A new card starts empty and shows as a dashed "New card: add an image and text" card, so you
    can select it and fill it in. A card left without an image or text is not shown on the live
    site.
- **Button:** a button centred below the cards (e.g. "Explore Latest Offers"): its **Link**,
  **Label** and **Style** (empty: outline).

Cards show in the order of the items; drag them in the content tree to reorder.

### Former settings

The block used to load its cards from an offers index, with **Setting** items (`Source`,
`Link text`). That option is gone: such items are not shown on the live site, and in Universal
Editor they show as a dashed "This setting is no longer used: delete it" card. Delete them and add
the cards as Card items instead.

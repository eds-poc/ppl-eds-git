# Columns

Content side by side. The plain block puts each cell of a row in its own column (stacked on
mobile, side by side from 900px). Add the **media-image** option for an evenly sized image grid,
such as logos.

## Default

| Columns            |                    |
|--------------------|--------------------|
| Text, image, …     | Text, image, …     |

A cell that holds only an image is shown first on mobile.

## Option: boxed

Each column becomes a white box with a thin grey border and rounded corners, as the source FAQ
help cards ("Still need help?" / "Book with us today"). Use it for short help or contact cards.

| Columns (boxed)                                                      |                                                       |
|----------------------------------------------------------------------|-------------------------------------------------------|
| Visit our Contact Centre to get in touch with a member of our team.<br>[Still need help?](/en-uk/contact-us) | Ready to book you next destination before departure?<br>[Book with us today](#book-now) |

- **One cell per box**, in a single row. Write the text, then the link on its own line; the link
  shows in bold black (not as a button, so don't make it bold).
- Stacked on mobile (15px apart), side by side from 768px (24px apart, all boxes the same height).
  Text is 16px on mobile, 20px from 768px.
- The section starts 50px below the content above it, at every width.

## Text-image variation

A text column and a narrower image column, as the source About page ("The Company") and landing pages
(e.g. "How to Connect to WiFi"). The column holding only an image is the narrow one (5 of 12) and
the other column the wide one (7 of 12), whichever side the image is on. On mobile the columns
stack in the order you wrote them; from 768px they sit side by side.

| Columns (text-image, vertical-center, stack-on-tablet, text-large) |                |
|-----------------------------------------------|----------------|
| ## The Company<br>Text…<br>*image*             | *image*        |

| Columns (text-image, halves-on-mobile, text-medium, row-spacing) |                 |
|------------------------------------------------|-----------------|
| ### Elevate your Travels…<br>Text…<br>**[Join Smart Traveller Today](…)** | *image* |
| *image*                                         | Step 1:<br>Text… |

- **Each row is a pair of columns.** Put the image first or second; it decides the order, not the
  widths. Without an image-only column, the second column is the narrow one.
- **Images** keep their own size (never wider than their column). An image on its own in a column
  is aligned to the column's outer edge: left in the first column, right in the second.
- **An image after text** in the same column sits 50px below it.

### Options

Add any of them after `text-image`, e.g. `Columns (text-image, vertical-center, text-large)`.

| Option | Effect | Source example |
| --- | --- | --- |
| `vertical-center` | Columns centred vertically (default: aligned to the top) | About, The Company |
| `stack-on-tablet` | Stay stacked until 992px | About, The Company |
| `halves-on-mobile` | Side by side as two halves from 576px (7/5 from 768px) | WiFi page |
| `text-large` | Text 16px on mobile, 20px from 768px | About, The Company |
| `text-medium` | Text 18px | WiFi page |
| `row-spacing` | Landing page spacing: 30px below an image-only column, 40px between rows, text up to 700px wide, and 50px between an image and the text after it from 992px | WiFi page |

For the source landing pages' narrower page width, use Section Metadata `style` = `fixed-width`.

**Gold accent:** in a text-image heading, italic words show in the source landing pages' gold,
upright (e.g. "Elevate your Travels with *Smart Traveller*").

## Option: social

The source landing pages' "Travel Smart, Travel Better" band (WiFi pages): centred text beside a
photo of a person. One row of two cells: the text, then the photo.

| Columns (social) |                 |
|------------------|-----------------|
| ## Travel Smart, Travel Better<br>Tag us when you travel…<br>[:facebook: Plaza Premium Lounge](https://www.facebook.com/plazapremiumlounge)<br>[:instagram: PlazaPremiumLounge](https://www.instagram.com/plazapremiumlounge/)<br>#ppgsmarttraveller<br>#travelsmarttravelbetter | *photo* |

- **Text cell:** the heading (Heading 2, plum, 26px), a paragraph of text, then one line per
  social link (start the link text with the network's icon, e.g. `:facebook:`, 30px) and one line
  per hashtag.
- **Mobile first:** on phones the text comes first, the photo centred below it (250px wide, 300px
  from 576px). From 768px the photo sits at the bottom left (360px wide; the band's full height
  from 992px) and the text starts at 40% of the band; the links and the hashtags sit side by side
  in a centred 530px row (links on the left, lines without a link on the right).
- **Last on the page:** the band ends the page content, with the Newsletter right under it and no
  space between them. As on the source, the bottom of the photo is under the Newsletter, so 50px
  (30px from 768px) of it is cut off: use a photo whose subject stands at least that high.
- **Space above:** the band starts 20px below the content of the section above, at every width
  (as the source How to Connect to WiFi page). Add `space-above`, i.e. `Columns (social,
  space-above)`, for 40px (the source Connected to WiFi page).
- **Links:** maroon, light grey on hover and keyboard focus, without an underline (the icons stay
  as they are).
- Use Section Metadata `style` = `fixed-width`, as the rest of the landing page.

## Media-image variation

A centred grid of evenly sized image cards, for partner or brand logos, airlines, awards or any
other set of small images. Each card is white with rounded corners, the image fits inside it
(max 125 × 100px), and the card grows slightly on hover. Built from the source "Our Brands" /
"Our Services" sections.

| Columns (media-image) |                    |                    |
|-----------------------|--------------------|--------------------|
| *image*               | *image*            | *image*            |
| *image*               | *image*            |                    |

- **One cell per image.** The image alt text is the name (e.g. "Plaza Premium First").
- **Link (optional):** select the image and add a link to it; no separate link text is needed.
  The whole card becomes the link, with the alt text as its name and tooltip. Pages on this site
  open in the same tab, other websites in a new tab. (A link written under the image in the same
  cell also works.)
- **Rows don't matter:** use as many rows and cells as you like; empty cells and cells without an
  image are skipped. The layout comes from the screen size: 1 image per row on small phones, 2 from
  576px, 3 from 768px, up to 850px wide. A short last row is centred.
- **Adding a logo in Universal Editor:** select the Columns block and raise **Columns** or **Rows**
  in the properties panel. Each new column starts empty and shows as a dashed "New column: add an
  image" card, so you can select it and use **+** to add an Image (and a Button for the link).
  Clicking a logo selects its Image; the Column and Button are in the content tree. A column left
  without an image is not shown on the live site.
- **Heading and section look:** put the heading (e.g. "Our Brands") above the block as normal text,
  and use Section Metadata `background` = `grey` and `title-position` = `center`, as on the source.

### Option: slider

`Columns (media-image, slider)`: below 768px the images become a looping, swipeable row with dots
(cards 250px wide, 300px from 520px), as on the source homepage. From 768px it is the grid again.

- Swipe or drag to move; the dots go straight to an image; arrow keys work when an image is
  focused.
- With reduced motion the slider jumps instead of sliding.
- A single image, or images that all fit on screen, stay still with no dots.

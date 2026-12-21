# Featured Carousel: authoring guide

A maroon feature card with text and an image side by side. With one slide it's a single card. With two or more it becomes a carousel that changes slide every 5 seconds and loops. It has previous/next arrows and one dot per slide (the current slide's dot is wider and white). It pauses while the pointer or keyboard focus is on it, and doesn't move on its own for visitors who turned on reduced motion. On mobile (below 576px) the card spans the full width and the text and image stack.

## Table: optional background row, then one row per slide

| Featured Carousel |  |
| --- | --- |
| *background image* |  |
| *eyebrow, title, text, link* | *image* |
| *eyebrow, title, text, link* | *image* |

- **Background (optional):** if the first row holds only an image, that image becomes the card background. Leave this row out for a plain maroon card. A block with a single row is always treated as a slide.
- **Text cell, top to bottom:**
  - **Eyebrow (optional):** a short line above the title, e.g. "SKYTRAX 2026". It can also be a logo image, shown 400px wide on every screen (as on the original site).
  - **Title:** any heading level. It looks the same whether it's H2, H3 or H4, so pick the level that fits the page outline.
  - **Subtitle (optional):** a line right below the title that is all **bold**.
  - **Text:** any number of paragraphs.
  - **Link (optional):** a paragraph with just a link becomes the white outline button.
- **Image cell:** the slide image. It can be an animated GIF, which stays animated.
- **Order of cells** doesn't matter. A slide without an image shows the text full width.
- **One row = one card, more rows = carousel.** No setting needed.
- **Adding a slide in Universal Editor:** a new slide starts empty and shows as a dashed "New slide: add text and an image" placeholder, so you can select it and fill in its fields. New slides go at the end, and the carousel moves to a slide as soon as you add it. After any other change it stays on the slide you were on, and selecting a slide in the content tree brings it into view. The carousel doesn't play automatically in the editor. A slide left without text and an image is not shown on the live site.

## Options

Add these to the block name, e.g. `Featured Carousel (image-narrow, rounded, text-first, text-large)`. They can be combined.

| Option | Effect | Used on |
| --- | --- | --- |
| *(none)* | Equal text and image columns. On mobile the image is on top, edge to edge. | Home |
| `image-narrow` | Wider text column (7/12), narrower image (5/12), from 768px | About us |
| `image-inset` | Portrait image at a fixed height (220px on mobile, growing with the screen up to 550px), centred. Extra space above the button | Your destination before departure |
| `rounded` | Rounded image corners | About us |
| `text-first` | On mobile the text is shown above the image | About us |
| `text-large` | Larger, light body text (20px from 768px), more space under the title, extra space after the text, text centred in its column | About us |

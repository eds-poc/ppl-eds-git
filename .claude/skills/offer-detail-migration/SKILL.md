---
name: offer-detail-migration
description: Migrate Plaza Premium Lounge offer detail pages (www.plazapremiumlounge.com/<locale>/offers/..., any language: en-uk, zh-cn, ...) from the live site to Universal Editor (XWalk) on AEM Author, reusing the existing Image, Title, Embed Code, Product Passes and Property Filter blocks. Use when the user asks to migrate, re-migrate or add offer detail pages, or to fix their Embed Code, images or links. Not for other page types or for creating new blocks.
---

# Offer Detail Page Migration (live site → UE)

Offer pages on the live site are authored as free HTML (`.fr-view`) plus page-specific CSS and
scripts. They move to Universal Editor with **existing blocks only**. No new blocks or models.

## Languages

The site has several languages (en-uk, zh-cn and others), each in its own folder: pages at
`<site>/<locale>/offers/...`, images at `/content/dam/ppl-eds/<locale>/offers/...`. **Nothing in
the scripts is tied to one language.** Every script takes the language (`<locale>`), and the config
writes paths with a `{locale}` placeholder. Work one language at a time, with its own folder
`migration-work/offers-src/<locale>/` (collected data and config). Ask which languages to migrate
when the user doesn't say. The en-uk offers migrated first keep their data in
`migration-work/offers-src/` (pass `--src migration-work/offers-src` for them).

## Page layout in UE

| Section | Block | Content |
|---|---|---|
| `section` (only if the live page has a banner) | Image (`image-block`, classes `offer-banner`, `border-rounded`) | banner from `.pagebannerImg` background, alt = the page heading |
| next section, style `inset` | Title (`title-block`, class `text-lg`, `h2`) | the `.title-wrapper h2` text |
| same section | Embed Code (`embed-code`, item type `html`) | page CSS `<style>` + 1st `.fr-view` HTML + page `<script>` |
| same section (optional) | 2nd Embed Code | 2nd `.fr-view` (usually terms and conditions); empty ones are left out |
| last section (optional) | Product Passes (key-value: `products`, `empty-message`) or Property Filter (key-value: `iata`/`region`/`country`/`property` + labels) | pages with a pass or lounge widget |
| page properties | | title, description, keywords (list); for the offers list: tag, showonhomepage, published-date, image (card picture of a page without a banner) |

## Scripts (`scripts/`)

| Script | Does |
|---|---|
| `collect-live.js` | browser functions `collectLive(locale, paths)`, `collectCssJs(locale, paths)`, `liveStats` that collect the live pages |
| `build-offers.mjs` | `map`: image URL → DAM path list; `build`: JCR XML + local preview copies |
| `offers-config.example.json` | site paths, DAM base, Property Filter labels, file renames, and per page: `passes`, `filter`, `links` (the en-uk example, with `{locale}` in paths) |
| `xml2json-offers.py` | XML → Sling import JSON (one file per page, `~` = sub-folder) |
| `upload-asset.sh` | direct binary upload of one file to the DAM (multi-part for large files) |
| `create-pages.sh` | creates pages (and empty parent pages) with Sling import, never replaces |
| `update-embed-code.py` | `--check` compares, otherwise updates only Embed Code on existing pages and reads it back |
| `verify-author.py` | compares Author's delivery output (`/bin/franklin.delivery/...`) with the import JSON |
| `set-page-props.py` | `--check` compares, otherwise sets the offers-list page properties (typed: Boolean, Date) from the XML |

Author scripts take `AUTHOR=<author host>`. Get it from the site configuration
(`contentSourceUrl` from `https://admin.hlx.page/sidekick/{org}/{site}/main/config.json`), never
from `fstab.yaml`. Credentials are injected automatically: never ask for or pass a token.

## Workflow

### 1. Collect the live pages (local only)
1. Get the language and the page paths below `/<locale>/offers/`, exactly as the live site
   writes them (underscores included). The same offer can have a different path in another language.
2. The live site blocks plain downloads (Cloudflare 403), so open `https://www.plazapremiumlounge.com/<locale>/offers`
   in the browser. Run `collectLive(LOCALE, PATHS)` and `collectCssJs(LOCALE, PATHS)` from
   `collect-live.js` (paste the functions into the evaluate call) and save the results as
   `migration-work/offers-src/<locale>/live.json` and `live-css-js.json`. Then run
   `liveStats(<live.json data>)` and save `live-stats.json` there.
   If the live site's language code differs from the site's folder, ask which one to use.
3. Note the widget pages (`widget: true`, or a Product Passes listing on the page) and read how
   the matching DA page authors them, if the user gives one.

### 2. Configure
Copy `offers-config.example.json` to `migration-work/offers-src/<locale>/offers-config.json`. Keep
`{locale}` in paths (it becomes the language). Translate `filterLabels` and `empty-message` into
the page language, using the labels the live page shows. Then set, per page:
- `list`: the page's place in the offers list: `tag` (category, e.g. "Limited Time"; commas for more
  than one), `showOnHomepage` (true), `date` (`2026-10-12`, the Latest/Oldest order) and `image`
  (a file in the page's DAM folder, for a page without a banner: its hero image). Ask the user
  for tags and dates the source doesn't have.
- `passes`: `products` (comma-separated product codes) and `empty-message`. **The pass service
  is on staging, so live product codes may not exist there.** Check them and ask the user which codes to use.
- `filter`: the lounge widget's codes (`iata`, `region`, `country` or `property`). The labels come from `filterLabels`.
- `links`: `[start of link as written, new start]` for links without the language folder. Write the
  new start as `/{locale}/...`, using the address the live site redirects to (check it in that
  language), and keep the other parameters. Change only the links the user agrees to.
- `renamedFiles`: a file whose extension doesn't match its content (found in step 3), mapped to its correct name.

### 3. Images (local only)
1. `node <skill>/scripts/build-offers.mjs map --locale <locale>` (reads `migration-work/offers-src/<locale>/`)
   lists `live URL<TAB>DAM path`. These are images on `getContentAsset` and `img.plazapremiumlounge.com`.
   Third-party icons and fonts stay external, and URLs inside script data aren't moved.
2. Download them with `curl -A 'Mozilla/5.0'` (images download directly) into a new folder under
   `/tmp`, keeping the DAM path. Check each file with `file`:
   - Empty files are failed downloads. Don't upload them; report them.
   - A wrong extension (e.g. an `.svg` that is a PNG) goes into `renamedFiles`. Re-run `map`.
3. Mirror the files under `content/content/dam/...` so the local preview shows them.

### 4. Build and check locally
1. `node <skill>/scripts/build-offers.mjs build --locale <locale>`
   writes `content/<locale>/offers/<page>.plain.html` and `migration-work/jcr-content/<locale>/offers/<page>.xml`.
   Page names get hyphens instead of underscores.
2. Run the model check: `node <excat-content-import>/scripts/check-xwalk-jcr.mjs --no-write-root <plain.html files>`.
3. Check the local preview (see Verification).

### 5. AEM Author (only when the user's message explicitly asks)
1. **Re-run `build`** right before converting: the model check rewrites `migration-work/jcr-content`.
2. `python3 -I <skill>/scripts/xml2json-offers.py migration-work/jcr-content/<locale>/offers /tmp/<new folder> <locale>`.
3. Create DAM folders (`POST /api/assets/<path>` with `{"class":"assetFolder",...}`), then run
   `upload-asset.sh` per file. Check sizes with querybuilder (`dam:size`).
4. `create-pages.sh /tmp/<json folder> <locale>`. Existing pages are reported, not replaced. To
   change one, run `update-embed-code.py <json folder> <locale> --check`, then without `--check`.
5. `set-page-props.py migration-work/jcr-content/<locale>/offers <locale> --check`, then without
   `--check`: sets tag, homepage flag, date and image (the import can't type a date).
6. `verify-author.py <json folder> $AUTHOR/bin/franklin.delivery/<org>/<site>/main/<locale>/offers/`.

### 6. Edge Delivery preview (only when explicitly asked)
- Preview every page **and every DAM file**:
  `POST https://admin.hlx.page/preview/<org>/<site>/main/<path>`. After that, a DAM address
  redirects (301) to its `media_<hash>` file, so image and CSS references work.
- **Never publish live** unless the user asks for it in that message. The offer appears in the
  offers list only once it is published (`POST https://admin.hlx.page/live/<org>/<site>/main/<path>`).
  Then check `/<locale>-offers.json` lists it.

## Offers list and index

- The listing page `<site>/<locale>/offers` has a Title (Compact, h2) and an **Offer List** block
  with Source and Page size empty. It then reads its language's index `/<locale>-offers.json`
  (10 offers a page).
- The index is one per language: en-uk, zh-cn, zh-hk, ja-jp and pt-br. Each includes
  `/<locale>/offers/**`, and its columns are title, description, image (og:image), tag, date
  (`published-date`), showOnHomepage and lastModified.
- This site reads the index setup from the **site configuration**
  (`https://admin.hlx.page/config/<org>/sites/<site>/content/query.yaml`). `helix-query.yaml`
  is kept the same as it. Change both, the configuration only on the user's explicit request,
  and add a new language there before migrating its offers.
- **Indexes fill on publish (live) only.** A previewed offer is not listed until it is published,
  and publishing needs the user's explicit request.
- Every published page below `/<locale>/offers/` is listed, folder pages too (e.g.
  `/<locale>/offers/2x-rewards-hsbc`). Give one a title, description and image before
  publishing it, or keep it unpublished.
- Offers without a `date` sort by their last change on Author (on top under Latest).

## Rules learned

- **Embed Code is stored as an escaped `<pre>`.** Author's delivery strips the tags from field
  values: raw `<style>`, `<script>`, `<div class>` and inline `style` reach Edge Delivery as plain
  text only. A rich text field does the same (tested 2026-12-20 on `/content/ppl-eds-git/drafts/embed-code-test`).
  The generator stores `<pre>escaped code</pre>`; `embed-code.js` reads `pre.textContent`, line
  breaks included, so `//` comments in scripts still work. Author drops a `<code>` inside the
  `<pre>`, so use `<pre>` alone. Never store raw HTML, and don't suggest rich text for code.
- **Page CSS and scripts.** A page's own CSS sits in a head `<style>` and its script in a
  body-level `<script>`, both outside `.fr-view`. A script found on 3+ pages is site code and is left out.
- **No underscores in page names.** Edge Delivery normalizes the name to hyphens and asks Author
  for the hyphenated page, which fails with a 404. DAM folders and files can keep underscores.
- **Lounge widget.** The live site's lounge widget becomes a Property Filter in its own section
  below the content. A "Reserve your visit"-style heading in the HTML stays where it was, with
  the filter below it.
- **Local preview.** Product Passes calls the staging pass service. Check that its products show.

## Authors: editing Embed Code

The Embed Code item's **Code or address** field in Universal Editor shows these steps as its
help text. Tell authors the same when they ask how to change offer code:

1. Keep the code inside `<pre>` … `</pre>`, which is already there on migrated pages.
2. Write every `&` as `&amp;` and every `<` as `&lt;` (`>` may stay). For example:
   `<pre>&lt;style&gt;.offer { color: red; }&lt;/style&gt;&lt;div class="offer"&gt;Hi&lt;/div&gt;</pre>`.
   To paste new code, escape it first, e.g. with any "HTML escape" tool.
3. Line breaks are kept. CSS, HTML and the page's script can all go in one item, in that order.
4. Without the `<pre>`, or unescaped, AEM removes the tags, styles and scripts.
5. A file address (`.js`, `.css`, or a page for an iframe) needs no `<pre>`.

## Safety

- Writing to Author, the DAM or Edge Delivery preview needs the user's explicit request in their
  current message. If the guard blocks a call, don't retry or work around it. Give the user the
  exact wording to send, e.g. "Upload the offer images to the AEM Author DAM and create the offer
  pages on AEM Author, then preview the pages and their images on Edge Delivery".
- Pages are created with `:replace=false`. Check existing values before updating (`--check`).
- Never delete or move Author pages without the user's agreement (renames use `:operation=move`).
- Temporary files go under `/tmp`, never in `content/`.

## Verification

- **Local preview** (`/content/<locale>/offers/<page>`), per page against `live-stats.json`:
  - Embed text length, image count and link count match live.
  - No broken images, and the page's `<style>` is applied.
  - All blocks are `loaded`, the heading matches, and the widget renders rows (passes or lounges).
  - Layout height is roughly the live height.
- **Author**: `verify-author.py` gives every page `title=ok desc=ok code=ok banner=ok`, plus widget rows.
- **Edge Delivery preview**: the same checks as local, plus no page errors. Images load
  through the `media_` redirect.

## Report

Tell the user:
- Which pages changed, and where: local, Author, DAM, Edge Delivery preview (live is never touched).
- Known differences: links to pages that aren't migrated yet, dead links on the live site,
  large images, substituted product codes, and an empty widget slot under a heading.

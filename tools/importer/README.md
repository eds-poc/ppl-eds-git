# Multilingual import script (AEM Importer)

Use the [command line](#importing-pages) for routine imports: it creates an AEM package with the
pages and their images, plus a CSV report. Use the [AEM Importer screen](#importing-with-the-aem-importer-screen)
to preview the transformation or import a [browser snapshot](#browser-snapshot-fallback).
Both workflows use the same transform. Neither installs the package or publishes pages.

| Input or setting | What it controls |
| --- | --- |
| Localized source page | Text, images, links, and metadata. The importer does not translate or fill gaps with text from the reference. |
| EDS reference page | Section order and settings (such as style and Section Id), blocks, and variants. Found by itself unless you give one: see [Page types and reference pages](#page-types-and-reference-pages). |
| AEM destination | The Sites and DAM roots in the package. Changing the reference URL does not change those roots. |

## Files

| File | What it is |
| --- | --- |
| `import.js` | The import script (the importer's `transform`) |
| `multilingual/config.js` | Source and reference origins, AEM destination roots, languages, and site conventions |
| `multilingual/references.js` | **Generated:** the English pages' structures. Don't edit by hand |
| `multilingual/resolver.js` | Page Resolver: the language, the EDS path, the English reference; refuses a live 404 or the home page shown in its place |
| `multilingual/live.js` | The live pages: content area, link and image clean-up, other live pages through the importer's proxy |
| `multilingual/snapshots.js` | Local snapshot manifests, source validation, category loading and captured assets |
| `import-pages.mjs` | **The command:** live page addresses in, an AEM package out (below) |
| `download-pages.mjs` | Downloads pages with their dropdown options and images; `import-pages.mjs` runs it |
| `aem-package.mjs` | Completes the package: the pages' images, as finished AEM assets, and its version |
| `csv.mjs` | Reads and writes the CSV files |
| `aem-content.mjs` | Keeps what the AEM conversion would lose, and reads its result back to check it |
| `capture-snapshot.js` | Human-run browser capture helper for public rendered pages and images |
| `multilingual/page-types.js` | The page types: which pages, what they have, and where their layout comes from |
| `check.mjs`, `approved.mjs` | The check before an import; the approved example of each page type |
| `multilingual/mappers.js` | Block Mapper: one function per block (Title, Dropdown, Accordion, Columns, Cards, Featured Carousel and text outside blocks so far) |
| `multilingual/authoring.js` | The block tables, section breaks, Section Metadata and Metadata |
| `multilingual/validate.js` | Validator: structure, content, authoring |
| `build-references.mjs` | Builds `references.js` from the English EDS pages (read only) |
| `merge-reports.mjs` | Merges importer reports into one mapping sheet |

## Importing pages

One page, by its full address. Its layout comes from the English EDS page with the same path
(`/en-uk/about-us` here):

```
npm run import https://www.plazapremiumlounge.com/pt-br/about-us
```

To use a different reference, give its full HTTPS `.aem.page` or `.aem.live` URL after the source URL.
It can be on another EDS site. The new page still uses the source page's path (`/pt-br/about-us`).

```
npm run import https://www.plazapremiumlounge.com/pt-br/about-us https://main--ppl-eds--aem-plazapremiumloungemanagementli.aem.page/en-uk/about-plaza
```

Several pages in one package, from a CSV file (example: `pages.example.csv`):

```
npm run import:list ../pages.csv
```

| Column | Value |
| --- | --- |
| Live Page URL | The live page to import: its content |
| EDS Reference Page URL | Optional. The EDS page (`.aem.page` or `.aem.live`) it takes its sections, blocks and variants from. Any page, in any language; several live pages can share one. Left empty: see below |

Other columns are ignored. Mistakes in the file are listed by row and
nothing is imported until they're fixed. A reference page that is missing or empty leaves only its
own pages out.

### Check first, for new sets of pages

```
npm run import:list ../pages.csv -- --check
```

Makes no package: it says what an import would need. The pages are downloaded as for an import, which
then reuses them (pages without a layout: three of each folder). The groups:

| Group | Meaning |
| --- | --- |
| Ready | Everything has a place. Some may still need a review |
| Known type, but something is different | The live page lacks a part its type has, or content has no place |
| Known type, but no English page to take the layout from | Preview that page on EDS, or give a reference URL |
| New type | No page type or layout fits, or a block has no rule yet: the blocks, what the live page has, and the type it looks like |
| Can't be imported | Not on the live site, already on EDS, or a download failed |

The list is also in `output/check/report.csv`.

### Page types and reference pages

[`multilingual/page-types.js`](./multilingual/page-types.js) has the page types the importer knows,
with their reusable rules:

```js
offer: {
  url: '/offers/*', // the live pages, in every language
  livePage: ['section.offer', '.fr-view'], // what such a page has: one without it is reported
  reference: '/offers/*', // the layout for pages without an English page of their own
  pages: { '/offers/welcome-to-the-art-of-travel': '/offers/art-of-travel' },
},
```

A page without a reference URL gets the first of these:

1. the English page its type's `pages` has for it
2. the English EDS page with the same path
3. when EDS has no such page (or it's empty), its type's `reference`

Paths have no language folder. `/*` covers everything below the folder, and the longest folder that
fits counts. From an EDS folder, the importer takes its most common layout, from the first page by
name that has it; its pages are read on each run, so new English pages count too. To use one certain
page, name it: `reference: '/offers/st-benefits'`.

The report's **Reference Source** says which of these it was. When nothing fits, or EDS can't be
read, the page isn't imported.

### Incomplete pages

A page is **Incomplete** when the importer has no rule for one of its blocks, when more than 10% of
the live page's text has no place, or when the conversion to AEM lost something. It isn't in the
package, unless you add `-- --include-incomplete`.

### Examples of each page type

`test/approved/` has one page of each type, with its live page, layout and AEM content. After any
change to the importer:

```
node --test tools/importer/test/approved.test.mjs
```

imports them again, without contacting any site, and compares. When a page of a new type is right in
AEM, or a difference is what you want, keep it as the type's example:
`npm run import <live page URL> -- --approve`.

Run these commands from the repository root after installing the project's npm dependencies.
`--refresh` re-downloads the source pages and images. Pass it after npm's `--`, for example
`npm run import:list ../pages.csv -- --refresh`. Use `--set <name>` to select a different local
download folder under `bd-snapshots/` (default: `staging`).

1. **Checks the destinations and reads the reference layouts.** The CLI refuses an existing English
   page on the configured EDS preview and any destination with the same path as its reference.
   It reads each reference's `.plain.html` before downloading the source content.
2. **Downloads the localized pages, dropdown options, and images.** Complete downloads are reused
   unless you pass `--refresh`. Reference layouts are read again on every run.
3. **Builds the AEM pages.** The transform fills the reference layout with localized content. The CLI
   converts it using the local component definitions, models, and filters, then checks the result
   for lost or misplaced settings, text, headings, and images.
4. **Writes the results** to `tools/importer/output/<package>/`: a ZIP with the pages and their
   images, and `report.csv`. The folder and ZIP are named after the page and its language
   (`about-us_pt-br`), or, for several pages, the first one in the package and the number of others
   (`about-us_and_other_3_pages`). A run with the same name replaces the previous local output. If no
   pages were built, only the report is written.

### Source downloads

The CLI downloads from `CONTENT_ORIGIN` in [`multilingual/config.js`](./multilingual/config.js),
currently staging. The public URL identifies the page, but staging content can differ from live.
Compare before publishing. The actual source URL and capture time are recorded in **Remarks**.

Staging uses Basic authentication from `../ppl-staging-headers.json`, outside the repository.
To use a different file, pass `--headers <file>` after npm's `--`. The file needs an `Authorization`
key with a `Basic …` value. The header is sent only to the configured content origin. Requests run
one at a time and stop if that origin refuses access. Agree scripted downloads with the staging team.

### Package destination and installation

By default, the CLI package targets `/content/ppl-eds` for pages and `/content/dam/ppl-eds` for
images: the `ppl-eds` site of `aem-plazapremiumloungemanagementli`, which the default reference
pages come from too. To build for a different AEM site, such as `ppl-eds-git`:

1. If you want that site's layout, give its reference URL on the command line or in the CSV.
2. Set `AEM_SITE` and `AEM_IMAGES` in [`multilingual/config.js`](./multilingual/config.js) to the
   target's actual roots, for example `/content/ppl-eds-git` and `/content/dam/ppl-eds-git` if those are
   the configured paths. Set `EDS_PREVIEW_ORIGIN` to the target's preview origin so that default
   references and the existing-English-page check use that site. There is no `--target` option.
3. Verify that the local component definitions, models, and filters match the target site. The
   reference URL supplies only the layout, not the component configuration. Before installing,
   check the ZIP's `META-INF/vault/filter.xml` for the expected page and asset paths.

Then, in the intended AEM environment:

1. Install the ZIP. **It replaces the included pages, including any edits made in AEM.** The CLI
   prints the package version and size so you can identify the right ZIP in Package Manager.
2. Check the pages in Universal Editor, starting with **Needs Review**. If an image doesn't appear
   in Assets or the editor, use **Reprocess Assets** on its folder. The CLI includes originals, asset
   metadata, and thumbnails where it can generate them.
3. Preview again after the images are in DAM, then publish only after reviewing the pages. Make
   sure the DAM root is listed in `includes` in the target site's deployed `paths.json` so EDS can
   deliver the images.

### Shared images

The CLI uses one DAM folder for the language versions of a page (for example,
`/content/dam/ppl-eds/about-us`). Within the same download set, identical image bytes get the
same name even if the source URLs differ. Different bytes get different names. This is not
deduplication across all DAM folders.

The CLI does not look up existing assets in AEM, so it can include an image again in a later ZIP.
If the generated path is the same, the page references that path and installation merges into
that asset path rather than deleting the asset first or creating another copy. Other assets in
the folder are not touched.

CLI tests use synthetic pages: `node --test tools/importer/test/import-pages.test.mjs`.

## Importing with the AEM Importer screen

The command-line workflow does not need the screen. Direct imports in the screen depend on the
source allowing its proxy to load the page. If the preview shows a challenge or HTTP 403, use the
CLI with approved staging access, or use the local snapshot workflow below for authorized public
content.

1. **The English reference** must be in `multilingual/references.js`. It holds
   `/en-uk/frequently-asked-questions` and `/en-uk/about-us` now. For another page, preview it on EDS, then:
   ```
   node tools/importer/build-references.mjs --add /en-uk/<page>
   ```
   (Without `--add`, the file holds only the pages given.) Run it again whenever the English page's
   structure changes.
2. From the repository root, run `aem import` with the AEM CLI. Open the URL it prints
   (`http://localhost:3001` by default), select **XWalk**, and use `tools/importer/import.js`.
3. Give it the live URLs, any language, e.g.
   `https://www.plazapremiumlounge.com/zh-cn/frequently-asked-questions`.
   - Import each page **once, by its own URL**. Pages whose sections come from a dropdown's
     options (the FAQ's `?faqId=158`, …) read those live pages themselves.
4. Check the preview and report. Use **Save as JCR Package** and enter the intended Sites and DAM
   roots. The screen's export provides DAM references and an `asset-mapping.json` file, not bundled
   DAM assets. Upload the images to the mapped paths separately.

## Browser-snapshot fallback

Use this explicit mode when the source rejects the importer's proxy. It does not solve or bypass
Cloudflare challenges: an authorized human first opens the public content normally in their browser.
Snapshot imports never fall back to live document requests.

### Capture the pages

1. Use desktop Chrome or Edge. Create a capture-set folder, for example
   `tools/importer/bd-snapshots/faq-zh-cn/`. Captures are ignored by Git and excluded from EDS delivery;
   do not move them to a public folder or commit them.
2. Open the **default live FAQ URL without `faqId`**, with the page fully loaded. Scroll through it
   so its content images are available. Only capture public, non-personalized content: never capture
   an account, booking, checkout, login page, credentials or other sensitive information.
   A shared login modal outside `.contentWrapper` is not captured and does not block the public FAQ;
   password controls inside the captured content still stop capture.
3. Open `tools/importer/capture-snapshot.js` locally, review it, and paste its contents into the live
   page's browser DevTools Console (or a DevTools Snippet). The script adds a capture button.
4. Click **Capture page and dropdown options** and select the capture-set folder from step 1 (not
   its `pages` or `assets` subfolders). The helper saves sanitized HTML, required raster images, and
   `manifest.json`. It does not export cookies or browser storage.
   On a page with a dropdown, each option is a page of its own on the live site (`?faqId=158`, …):
   the helper reads each one from the same browser session, one at a time, and saves it too. It
   only follows the dropdown's links to the same page, and stops asking if the site refuses.
5. Check the result: **Saved 7 of 7 page(s)** for the current FAQ. Any option not saved is listed
   with the reason. Open that option's page, run the helper there, and select the **same folder**:
   on an option's page it saves that page only.
6. Recapturing a URL replaces its manifest entry, keeping other captures. Do not capture to the
   same folder concurrently from multiple tabs. Refresh all related captures together after source
   content changes; the report records capture times.

The folder will contain:

```text
faq-zh-cn/
  manifest.json
  pages/<URL-derived-id>.html
  assets/<URL-derived-id>.png
```

The manifest maps original live URLs, **including query parameters**, to local HTML files, capture
times, discovered category URLs, and captured asset files. Do not hand-edit these mappings.

**Image limitations:** PNG, JPEG, WebP, GIF and AVIF are supported. Images must be readable through
ordinary browser `fetch` and decodable; cross-origin image restrictions are respected. SVG,
data-URL images, denied downloads and invalid images fail the capture explicitly. Obtain an
approved accessible raster asset/source export before retrying. HTML alone is not an offline
asset archive. A failed capture does not add a successful manifest entry.

### Import the capture set

1. Prepare the English reference and start `aem import` as described in the
   [screen workflow](#importing-with-the-aem-importer-screen).
2. In the importer, select **XWalk**, use `tools/importer/import.js`, and disable **Enable JavaScript**.
   Scripts, event handlers and external styles are removed during capture; a restrictive policy also
   prevents source scripts from running when the saved page is opened.
3. Enter the **local snapshot URL printed for the default page**. Use the port of your running
   importer if it differs from the default, for example:

   ```text
   http://localhost:3001/tools/importer/bd-snapshots/faq-zh-cn/pages/<default-page-id>.html
   ```

   Do not submit the live URL in snapshot mode: it would still encounter the original 403 before
   transformation. Do not import category snapshots individually. The importer loads them itself.
4. Inspect the preview and report. The output path and **Live Page URL** use the original live URL,
   not the local file name. Every source's capture time is listed in **Remarks**.
   Missing category captures produce **Needs Review**; missing main-page assets, invalid manifests,
   wrong-language pages and challenge snapshots stop the import. Additional unmapped category text
   is reported, excluding repeated title/filter/help content already taken from the main page.
5. Export the JCR package and upload the images separately as described in the screen workflow.
6. Install the package through the approved AEM workflow, review in Universal Editor, then preview
   and publish through EDS. Check all dropdown categories, links and images. Package generation
   does not itself install or publish content.

Resolve missing categories, captures, or images before publishing. Snapshot reports can be merged
with other reports using the command below.

### Snapshot tests

With `aem import` running, open:

```text
http://localhost:3001/tools/importer/test/snapshots.html
```

The browser tests use synthetic public-page fixtures and an in-memory capture directory. They cover
capture/recapture, category discovery, sanitized HTML, failed image downloads, local-only loading,
manifest validation, content validation, and the real bundled XWalk converter and package generator.
No AEM installation or publication is performed by these tests.

Run lint for the affected JavaScript:

```sh
npx --no-install eslint tools/importer/import.js tools/importer/multilingual/snapshots.js tools/importer/capture-snapshot.js tools/importer/test/snapshots.test.js
```

## The report: the mapping sheet

The CLI writes one report row per requested page. The screen returns a report row for each page
it builds and shows pages it cannot build as failures.

| Column | Value |
| --- | --- |
| Language | e.g. `zh-cn` |
| EDS Reference Page URL | The EDS page its structure comes from |
| Reference Source | CLI only: `Given`, `Same path`, or the page type it came from |
| Live Page URL | The public URL identifying the source page in the CLI; the original source URL in the screen's transform report |
| EDS Page URL | The destination path, such as `/pt-br/about-us` |
| Import Status | **Imported**: no issue detected. **Needs Review**: the page is in the package, but check Remarks. **Incomplete**: content is missing, so it's left out of the package (see above). **Not Imported**: the page couldn't be made. |
| Page Type | The page's type in `page-types.js`, if any |
| Missing Blocks | Blocks of the layout the importer has no rule for |
| Structural Validation | Pass / Fail: the reference blocks were mapped using known blocks and variants |
| Content Validation | Pass / Fail: the transform checks for unmapped source content and reference text that should not appear |
| Remarks | Problems and notes, such as conversion issues, changed links, different item counts, and capture times |

The CLI exits nonzero if any page is **Not Imported** or **Incomplete**, even if it created a ZIP for other pages.
An exit code of zero can still include **Needs Review** rows. Check both the status and the remarks;
for example, a conversion issue can require review even when the transform's validation columns pass.

To keep one sheet across runs, merge CSV or JSON reports:
```
node tools/importer/merge-reports.mjs migration-work/import-mapping.csv <report.csv-or-json> [<more-reports> …]
```
A later row replaces an earlier one with the same EDS destination path. Rows without a destination
path are skipped. Keep a separate sheet per target site if their destination paths overlap.

## What the script does with the content

- **Links:** site links become relative, and get the page's language folder when the live link
  has none (`/contact-us/` → `/zh-cn/contact-us`); the live booking pop-up becomes `#book-now`;
  bold inside links, `target`, classes and styles go. These are the English EDS pages' own conventions.
  A link to another language (e.g. a zh-cn answer linking to `/en-uk/…`) stays, as the live page
  has it, and is listed in Remarks.
- **Email addresses** Cloudflare hides in the page (`[email protected]`) are put back.
- **Images** use local files during a snapshot import. The exported AEM pages reference DAM paths,
  not those local files.
- **Metadata:** Title and Description from the live page, as the English pages have them. Image
  from the live page's share image, except the site's default one.
- **Dropdown sections:** a section whose Section Id is one of the dropdown's options takes its
  content from the live page that option links to (`?faqId=158`); `default` from the page itself.
  An option the live page doesn't have leaves its section without content (Needs Review).
- **Different numbers of items** (e.g. 3 source questions where the reference has 8): the source page's
  items, all of them, in its order; noted in Remarks.
- **Text-only sections** (e.g. the policy pages): where a section of the reference page has no
  blocks, all of the live section's text comes in, in its order, however many paragraphs the
  reference has. Tables aren't supported there: they are reported.
- **Offers' and news stories' text (Embed Code):** the page's own HTML goes in as code, as on the English
  pages, with its styles, frames and scripts; links change as above. The site shows this code as it
  is, so the site's images in it need to be published in AEM Assets too (the page is Needs Review
  and names them). Scripts are only kept by `npm run import`, not by browser snapshots, which also
  leave out styles and frames.
- **Missing images:** an image the source site itself doesn't have (404), or without an address, is
  left out and listed in Remarks; the first also makes the page Needs Review. One that can't be
  downloaded for another reason leaves the page out, and the next run asks for it again.
- **Product Passes:** the product codes are the reference page's, as the live page's HTML has none.
  Its Empty message stays empty: write it in AEM.
- **Lettered lists:** AEM's text only has lists numbered 1, 2, 3, so the items of a list counting
  a, b, c become paragraphs starting with "a. ", "b. ", as the live page shows them.
- **Unmapped content:** the importer reports significant source text or media it detects outside
  the mapped blocks instead of guessing where to put it. Check the source against the preview
  before publishing.

## Adding to it

- **A language:** a row in `LANGUAGES` (`config.js`): its folder, the live page's `<html lang>`
  values, and `variants: {}`.
- **A language's own variant:** `variants: { 'columns boxed': 'columns text-large' }` (English
  block and variants → that language's). The validator checks the variant exists in the block's
  model.
- **A page type, or a page with a different path in another language:** `page-types.js`, see
  [Page types and reference pages](#page-types-and-reference-pages).
- **A block without a rule:** the page is Incomplete ("no rule yet for"). Add a function to
  `mappers.js` under the block's class name, reading the live site's markup for it. It's shared by
  every language and page type. Then run the examples' test, and approve a page of the new type.
- **Simple blocks need none:** empty blocks (Divider) are kept as they are; in blocks that are a list
  of settings (Property Filter), codes, numbers and links come from the reference page, and texts stay
  empty and are listed to write in AEM.

## Known limits

- **Blocks:** mappers exist for Title, Dropdown, Accordion, Columns, Cards (a listing), Featured
  Carousel (one slide), Image (a banner), Embed Code, Product Passes and text outside blocks (the
  FAQ, About us, Entertainment, policy, offer and news pages). Other page types need their blocks' mappers
  first: until then their blocks are reported.
- **Variants:** the language-specific overrides are currently empty, so imports use the
  reference page's variants.

# Multilingual import script (AEM Importer)

One import script for every language of the site. You run it in the **AEM Importer**
(`aem import`); the importer builds the pages. For each live page
`https://www.plazapremiumlounge.com/<lang>/<page>` it makes the EDS page `/<lang>/<page>` from:

| Reference | Gives |
| --- | --- |
| The English EDS page `/en-uk/<page>` | **The structure:** sections and their settings (style, Section Id), blocks and variants, in order |
| The live page in that language | **The content:** text, images, links and metadata, in the live page's order. Nothing is translated and no English text is used |
| The language's own block variants (`multilingual/config.js` `LANGUAGES[…].variants`) | **A different variant** where a language authors a block differently. Empty for now: no translated EDS pages exist yet |

## Files

| File | What it is |
| --- | --- |
| `import.js` | The import script (the importer's `transform`) |
| `multilingual/config.js` | The live site, the languages, the page map, the English pages' link conventions, what isn't content on live pages |
| `multilingual/references.js` | **Generated:** the English pages' structures. Don't edit by hand |
| `multilingual/resolver.js` | Page Resolver: the language, the EDS path, the English reference; refuses a live 404 or the home page shown in its place |
| `multilingual/live.js` | The live pages: content area, link and image clean-up, other live pages through the importer's proxy |
| `multilingual/snapshots.js` | Local snapshot manifests, source validation, category loading and captured assets |
| `import-pages.mjs` | **The command:** live page addresses in, an AEM package out (below) |
| `download-pages.mjs` | Downloads pages with their dropdown options and images; `import-pages.mjs` runs it |
| `aem-package.mjs` | Completes the package: the pages' images, as finished AEM assets, and its version |
| `aem-content.mjs` | Keeps what the AEM conversion would lose, and reads its result back to check it |
| `capture-snapshot.js` | Human-run browser capture helper for public rendered pages and images |
| `multilingual/mappers.js` | Block Mapper: one function per block (Title, Dropdown, Accordion, Columns, Cards, Featured Carousel and text outside blocks so far) |
| `multilingual/authoring.js` | The block tables, section breaks, Section Metadata and Metadata |
| `multilingual/validate.js` | Validator: structure, content, authoring |
| `build-references.mjs` | Builds `references.js` from the English EDS pages (read only) |
| `merge-reports.mjs` | Merges importer reports into one mapping sheet |

## Importing pages

One page, by its full address:

```
npm run import https://www.plazapremiumlounge.com/pt-br/about-us
```

Several pages in one package, from a text file with one address a line:

```
npm run import:list ../urls.txt
```

Add `-- --refresh` at the end to download the pages again. For each page it:

1. **Downloads** the page, its dropdown options and its images to `bd-snapshots/staging/`. A page
   downloaded before is reused, without `--refresh`.
2. **Reads the structure** from the English EDS page (`/en-uk/<page>` on `EDS_PREVIEW_ORIGIN`), now.
3. **Fills it** with the downloaded page's content (`import.js`) and converts it to AEM content, then
   reads that back: a setting, text, heading or image that is lost or misplaced is reported.
4. **Writes** `output/<package>/`: the package (`.zip`), with the pages and their images, and `report.csv`
   (columns below).
   It's named after the page and its languages (`about-us_pt-br_zh-cn`), and replaces the earlier one
   of that name; different pages together are `<number>-pages_<UTC time>`.

Then, in AEM:

1. Install the package. **It replaces the pages in it**, with any changes made to them in AEM. Its
   images are added to `/content/dam/ppl-eds-git/<page>`, which the page's languages share; other images
   there aren't touched. Each package has a version of its own (printed, as is its size): check that
   Package Manager shows that one.
2. **Preview or publish the pages again after installing**: AEM adds an image to a page on the site
   only when the image is in Assets at that moment. Until then the site shows a broken one or a link.
3. The images come as finished assets (id, thumbnails, details, processed state), as AEM doesn't
   process images that arrive in a package. If one still doesn't show in Assets or in the editor,
   select its folder in Assets and choose **Reprocess Assets**.
4. Check the pages in Universal Editor and preview before publishing, first the ones marked
   **Needs Review**. A page **Not Imported** isn't in the package. English pages never are: they're
   the reference, and the package would replace them.

**The image folder must be in `includes` in `paths.json`** (on the site's `main` branch): AEM sends
only those paths to the site.

**Where the content comes from:** `CONTENT_ORIGIN` (`multilingual/config.js`), staging for now:
Cloudflare refuses downloads from the live site (HTTP 403). The page's path is the same there, but
its content can differ from live: compare before publishing. Each page's source and time are in its
Remarks. Once live allows the downloads, set `CONTENT_ORIGIN` to `LIVE_ORIGIN`.

**Staging's login** (Basic) is read from `../ppl-staging-headers.json`, outside the repository
(`--headers <file>` for another): `{ "Authorization": "Basic <base64 of user:password>" }`. It's sent
to staging only. Requests go one at a time, and stop when the site refuses one. Agree scripted
downloads with the staging team.

Tests, on made-up pages: `node --test tools/importer/test/import-pages.test.mjs`

## Importing with the AEM Importer's own screen

Not needed for the command above. The screen (`aem import`) can't load live or staging addresses:
Cloudflare answers its requests with HTTP 403. Use the command.

1. **The English reference** must be in `multilingual/references.js`. It holds
   `/en-uk/frequently-asked-questions` and `/en-uk/about-us` now. For another page, preview it on EDS, then:
   ```
   node tools/importer/build-references.mjs --add /en-uk/<page>
   ```
   (Without `--add`, the file holds only the pages given.) Run it again whenever the English page's
   structure changes.
2. Start the importer from the project: `aem import` (it opens the AEM Importer on
   `http://localhost:3001`). Use the import script `tools/importer/import.js` (the default).
3. Give it the live URLs, any language, e.g.
   `https://www.plazapremiumlounge.com/zh-cn/frequently-asked-questions`.
   - Import each page **once, by its own URL**. Pages whose sections come from a dropdown's
     options (the FAQ's `?faqId=158`, …) read those live pages themselves.
4. Check the importer's report (below), then let the importer write the pages as you normally
   would for this project (it's a Universal Editor/XWalk project: the block tables follow
   `component-models.json`).

**First run: check the live site lets the importer in.** The live site blocks requests that don't
come from a browser (Cloudflare, HTTP 403). The importer loads pages through its own proxy, so try
one URL first. If its preview shows "Just a moment…" or a 403, the site can't be imported
directly: use the command above, or the browser-snapshot fallback below.

## Browser-snapshot fallback

Use this explicit mode when the source rejects the importer's proxy. It does not solve or bypass
Cloudflare challenges: an authorized human first opens the public content normally in their browser.
Live imports continue to work as before. Snapshot imports never fall back to live document requests.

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

1. Run `aem import` from the repository root.
2. In the importer, select **XWalk**, use `tools/importer/import.js`, and disable **Enable JavaScript**.
   Scripts, event handlers and external styles are removed during capture; a restrictive policy also
   prevents source scripts from running when the saved page is opened.
3. Enter the **local snapshot URL printed for the default page**. Replace `<set>` with the capture-set
   folder name, for example:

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
5. Select **Save as JCR Package**, with content path `/content/ppl-eds-git` and asset path
   `/content/dam/ppl-eds-git`. The package refers to the images in DAM but doesn't hold them: upload them
   to the paths in `asset-mapping.json`.
6. Install the package through the approved AEM workflow, review in Universal Editor, then preview
   and publish through EDS. Check all dropdown categories, links and images. Package generation
   does not itself install or publish content.

An unrecognized category, a missing capture, or an inaccessible image must be resolved rather than
treating **Needs Review** as a successful complete migration. Original live import reports are
unchanged. Snapshot provenance uses the existing Remarks column and works with `merge-reports.mjs`.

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

Each imported page has one report row, in the importer's report:

| Column | Value |
| --- | --- |
| Language | e.g. `zh-cn` |
| English EDS URL | The structural reference used |
| Live Page URL | The page imported |
| EDS Page URL | The page it becomes |
| Import Status | **Imported**: every check passed. **Needs Review**: the page was built, but something in Remarks needs a look |
| Structural Validation | Pass / Fail: the English blocks, in order, with the site's own blocks and variants only |
| Content Validation | Pass / Fail: all content from the live page, no English text it doesn't have, nothing on it left out |
| Remarks | Each problem, then each change: URL changes, link changes, item counts that differ from English, links to another language, variants a language uses |

**Pages that aren't imported** appear in the importer as failed, with the reason (they have no
row): not one of the site's languages, no English reference in `references.js`, the live page is a
"not found" page, or the live site shows another page in its place (e.g. `/pt-br/about-us` shows
the pt-br home page: its canonical is `/pt-br`).

To keep one sheet across runs, save each report as CSV and merge it:
```
node tools/importer/merge-reports.mjs migration-work/import-mapping.csv <report.csv> [<report.csv> …]
```
A page imported again replaces its earlier row.

## What the script does with the content

- **Links:** site links become relative, and get the page's language folder when the live link
  has none (`/contact-us/` → `/zh-cn/contact-us`); the live booking pop-up becomes `#book-now`;
  `<strong>`, `target`, classes and styles go. These are the English EDS pages' own conventions.
  A link to another language (e.g. a zh-cn answer linking to `/en-uk/…`) stays, as the live page
  has it, and is listed in Remarks.
- **Email addresses** Cloudflare hides in the page (`[email protected]`) are put back.
- **Images** keep their live address: the importer downloads them.
- **Metadata:** Title and Description from the live page, as the English pages have them. Image
  from the live page's share image, except the site's default one.
- **Dropdown sections:** a section whose Section Id is one of the dropdown's options takes its
  content from the live page that option links to (`?faqId=158`); `default` from the page itself.
  An option the live page doesn't have leaves its section without content (Needs Review).
- **Different numbers of items** (e.g. 3 live questions where English has 8): the live page's
  items, all of them, in its order; noted in Remarks.
- **Live content with no place** in the English structure: listed in Remarks (Needs Review),
  never dropped silently or squeezed into another block.

## Adding to it

- **A language:** a row in `LANGUAGES` (`config.js`): its folder, the live page's `<html lang>`
  values, and `variants: {}`.
- **A language's own variant:** `variants: { 'columns boxed': 'columns text-large' }` (English
  block and variants → that language's). The validator checks the variant exists in the block's
  model.
- **A page with a different path in another language:** `PAGE_MAP` (`config.js`), live path →
  English path, both without the language folder.
- **A block the mappers don't know yet:** the page is marked Needs Review ("no mapper"). Add a
  function to `mappers.js` under the block's class name, reading the live site's markup for it.
  It's shared by every language.

## Known limits

- **Blocks:** mappers exist for Title, Dropdown, Accordion, Columns, Cards (a listing), Featured
  Carousel (one slide) and text outside blocks (the FAQ, About us and Entertainment pages). Other page types need their blocks' mappers
  first: until then their blocks are reported.
- **References:** only English pages on the EDS preview can be references
  (`build-references.mjs` reports the others).
- **Cloudflare:** see "First run" above.
- **No translated EDS pages** exist yet, so every language follows English's variants until its
  `variants` are set.

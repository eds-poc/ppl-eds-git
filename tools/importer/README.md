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
| `multilingual/mappers.js` | Block Mapper: one function per block (Title, Dropdown, Accordion, Columns so far) |
| `multilingual/authoring.js` | The block tables, section breaks, Section Metadata and Metadata |
| `multilingual/validate.js` | Validator: structure, content, authoring |
| `build-references.mjs` | Builds `references.js` from the English EDS pages (read only) |
| `merge-reports.mjs` | Merges importer reports into one mapping sheet |

## Running an import

1. **The English reference** must be in `multilingual/references.js`. It holds
   `/en-uk/frequently-asked-questions` now. For another page, preview it on EDS, then:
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
directly: ask for the importer to be allowed through, or ask for the snapshot fallback (saving the
live pages from a browser for the importer to load).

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

- **Blocks:** mappers exist for Title, Dropdown, Accordion and Columns (the FAQ page). Other page
  types need their blocks' mappers first. English default content (text outside blocks) isn't
  mapped yet: it's reported.
- **References:** only English pages on the EDS preview can be references
  (`build-references.mjs` reports the others).
- **Cloudflare:** see "First run" above.
- **No translated EDS pages** exist yet, so every language follows English's variants until its
  `variants` are set.

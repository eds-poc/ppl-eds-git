# Find sync (POC)

The find pages (city, airport and lounge) and the header's Locations menu are built from
**Content Fragments** on AEM Author, with no Author page for any of them:

```
Content Fragments  ──sync──▶  /data/find-locations-<lang> sheet  ──JSON2HTML──▶  find pages
(master + copies)             (one per language, published)      ──header──────▶  Locations menu
                                                                 ──lounge links─▶  Property List cards
```

- **Addresses:** `/{lang}/find/<region>/<country>/<city>/<airport>/<lounge>`. Regions and
  countries are in the address but have no page.
- **POC scope:** `/content/ppl-eds-git` and the `ppl-eds-git` Edge Delivery site only.
  `/content/ppl-eds` follows at the end (`--site ppl-eds`, see "Final step").
- **Later:** the same `lib/` code moves to an App Builder action triggered when a fragment is
  published.

## Files

| File | What it is |
| --- | --- |
| `languages.json` | Settings: Author host, DAM root, master language, sheet path, the two sites, and one line per language |
| `models.json` | The five fragment models (`find-region` … `find-lounge`), as a Sites API request body |
| `seed/trial.json` | The trial data (48 items × 5 languages), from the live properties service, navs and pages |
| `seed.mjs` | Creates the models, folders and fragments of a seed file on Author (once) |
| `sync.mjs` | Fragments → sheets → preview and publish (each sync) |
| `lib/build.mjs` | The build: tree, Active rules, rows, diff (no network; reused by App Builder) |
| `lib/aem.mjs`, `lib/edge.mjs`, `lib/seed.mjs` | Author calls, Edge Delivery admin calls, seed → fragments |
| `../../templates/find.html` | The JSON2HTML page template (served from the code repo) |

`tools/find-sync/` is in `.hlxignore`, so none of it is served on the site; `templates/` is.

## Content Fragments (author guide)

### Where they are

```
/content/dam/ppl-eds/find/            linked to the models in /conf/ppl-eds-git (cq:conf)
  en/                                 master (English): structure, codes, global Active
    china-regions/
      china-regions                   find-region
      mainland-china/
        mainland-china                find-country
        beijing/
          beijing                     find-city
          beijing-capital-international-airport/
            beijing-capital-international-airport   find-airport
            v2-china-eastern          find-lounge
            joyloyintdept3e           find-lounge
  zh-cn/  zh-hk/  ja-jp/  pt-br/      language copies: the same folders, that language's text
```

- **Folder names are the address** for regions, countries and cities. Airports and lounges use
  their `pageName`. Each item's parent is the folder it is in: an item fragment sits in its own
  folder, and a lounge sits in its airport's folder.
- **Master versus copies:**
  - In the **master** (`en`): codes, `pageName`, icon, order, and the global **Active**, plus the
    English text.
  - In each **copy**: that language's text (display name, SEO title, description, keywords) and
    that language's **Active**. Codes in a copy are ignored, so they can't drift.

### Fields

| Model | Master (shared) | Each language | Notes |
| --- | --- | --- | --- |
| `find-region` | Region code, Order | Display name | |
| `find-country` | Country code, Order | Display name | |
| `find-city` | City code (e.g. `HKHKG`), Icon, Order | Display name, SEO title, SEO description | No SEO title: the language's "Lounges in {name}" (`cityTitle`) |
| `find-airport` | IATA code, pageName, Order | Display name, SEO title, SEO description | pageName: lower case, digits and hyphens |
| `find-lounge` | Property code (`PRPRTY…`), pageName, Order | Display name (optional), SEO title, SEO description, SEO keywords | The page's lounge name and details come from the properties service |

Every model also has **Active** (on by default).

### Switching items off (Active)

- **Master Active off:** the item is hidden in **every** language.
- **A copy's Active off:** hidden in **that** language only.
- Either way, everything under it is hidden too, it leaves that language's menu, and its pages
  are **unpublished** at the next sync. Switching it back on republishes them.

### Order

Lower numbers come first; items without an order follow, sorted by name in the page's language.

### Missing language copies

Each language has a `missing` rule in `languages.json` for items with no copy yet (e.g. a lounge
just added to the master):

| Rule | Effect |
| --- | --- |
| `fallback` (all five today) | Shown with the master's English text |
| `hide` | Not shown in that language until its copy exists |

### Getting changes on the site

Edits to fragments show on the site after a **sync**. During the POC, ask for it in the chat,
for example:

> Sync the find pages: update the /data/find-locations sheets on AEM Author, then preview and publish them and the find pages

Every sync starts with a dry run that lists, for each language, the pages to add, change and
remove.

## The language sheets

One sheet per language, `/data/find-locations-<lang>` (a spreadsheet page under the site's `data`
folder on Author, like `/data/area-of-service`), with one row per item shown in that language:

| Column | Value |
| --- | --- |
| `type` | `region`, `country`, `city`, `airport` or `lounge` |
| `path` | The page address, e.g. `/en-uk/find/china-regions/hong-kong/hong-kong` |
| `parent` | The parent's `path` (empty for regions) |
| `name` | Display name, else the SEO title without its " \| Plaza Premium Lounge" ending, else the property code |
| `code` | Region or country code |
| `iataCode`, `cityCode`, `propertyCode` | Airport, city and lounge codes (airport rows get their city's code too) |
| `icon` | City badge: `railway-lounge` or `airport-dining` |
| `title`, `description`, `keywords` | SEO text (cities and airports fall back to `cityTitle` / `airportTitle`) |
| `order` | From the master |

Read by: JSON2HTML (page rows, matched on `path`), the header (menu), and
`scripts/lounge-index.js` (lounge rows, for Property List links).

## Commands

All of these run in the repo; nothing runs on its own. Every command that isn't a dry run or a
local test **writes to AEM Author and/or publishes**, so it's only run on an explicit request.

```sh
# once: models, folders and fragments from the seed (fragments already there are left alone)
node tools/find-sync/seed.mjs --dry-run
node tools/find-sync/seed.mjs [--seed tools/find-sync/seed/trial.json]

# each sync
node tools/find-sync/sync.mjs --dry-run           # what would change, nothing written
node tools/find-sync/sync.mjs                     # write the sheets, publish the changes
node tools/find-sync/sync.mjs --all               # also re-publish every page (template change)
node tools/find-sync/sync.mjs --lang zh-cn        # one language
node tools/find-sync/sync.mjs --site ppl-eds      # the other site (final step)

# local test, no network writes: fragments from a file, sheets to a folder
node tools/find-sync/sync.mjs --fragments fragments.json --out /tmp/sheets
```

A sync, per language:

1. Reads the master and the copies from Author (Sites API) and builds the rows.
2. Compares them with the **published** sheet.
3. Writes the sheet on Author, then previews and publishes it.
4. Previews and publishes the pages that are new or changed (JSON2HTML builds each one).
5. Unpublishes, and removes from preview, the addresses no longer in the sheet.

## Admin setup (org admin, once per site)

The overlay and the JSON2HTML entries are site configuration changes only an org admin can make.

1. **Overlay** in the site configuration's content settings (`ppl-eds-git`):
   ```json
   "overlay": { "url": "https://json2html.adobeaem.workers.dev/eds-poc/ppl-eds-git/main", "type": "markup" }
   ```
2. **JSON2HTML settings** for `eds-poc/ppl-eds-git/main`: one entry per language, all with the
   same template:
   ```json
   [
     { "path": "/en-uk/find/",
       "endpoint": "https://main--ppl-eds-git--eds-poc.aem.live/data/find-locations-en-uk.json?limit=10000",
       "arrayKey": "data", "pathKey": "path", "template": "/templates/find.html" },
     { "path": "/zh-cn/find/",
       "endpoint": "https://main--ppl-eds-git--eds-poc.aem.live/data/find-locations-zh-cn.json?limit=10000",
       "arrayKey": "data", "pathKey": "path", "template": "/templates/find.html" }
   ]
   ```
   plus the same for `/zh-hk/find/`, `/ja-jp/find/` and `/pt-br/find/`. The sheets are public, so
   JSON2HTML needs no Author sign-in.
3. **Nav pages:** in each language's nav, the Locations line's list becomes one link to that
   language's sheet, e.g. `[Locations](/data/find-locations-en-uk)` (see the header README;
   `#levels=4` adds airports).

## Page template (`templates/find.html`)

One template for every language. The row's codes choose the variant:

- **Lounge** (`propertyCode`): Property Detail with `property-code`.
- **Airport** (`iataCode`): Property List with `city-code` and `iata-code`.
- **City:** Property List with `city-code`.
- **Every page:** metadata with the title, description and keywords (when filled in), plus
  `property-code` on lounge pages and `find-type`.

As on the source pages, the page holds the block alone: the block shows the breadcrumb, the names
and the lounges from the properties service (so the template has no heading of its own). A change
to the template reaches existing pages only after a sync with `--all`.

## Adding a language (e.g. `fr-fr`)

1. Create the `fr-fr` language copies of `/content/dam/ppl-eds/find/en/` (Create Language Copy or a
   translation project).
2. Add one line to `languages.json`:
   `{ "site": "fr-fr", "dam": "fr-fr", "missing": "fallback", "cityTitle": "Salons à {name}", "airportTitle": "{name}" }`
3. The site's own setup for a new language, as for any page (site folder, nav, `scripts/i18n.js`).
4. Org admin: one more JSON2HTML entry for `/fr-fr/find/`.
5. The `fr-fr` nav's Locations line links to `/data/find-locations-fr-fr`.
6. Sync with `--lang fr-fr --all`.

The models and the template don't change.

## Final step: `/content/ppl-eds`

Once everything works on ppl-eds-git, and only on request: update the `/content/ppl-eds` nav
pages, sync with `--site ppl-eds` (sheets under `/content/ppl-eds/data/`, published on
`aem-plazapremiumloungemanagementli/ppl-eds`), make sure this code has reached that site's repo,
and have that site's admin add its overlay and JSON2HTML entries (endpoints on its own
`.aem.live` sheets). The fragments are shared (`/content/dam/ppl-eds/`), so they aren't copied.

## Limits (POC)

- **Translation refresh and Active:** check in the trial that updating a copy from the master
  keeps the copy's own Active. If it doesn't, the per-language switch moves to a field translation
  leaves alone.
- **Models not yet validated on Author:** `models.json` is checked against the Sites API spec; it
  is created on Author by `seed.mjs` on request.
- **Existing pages at the same addresses:** once an address is previewed again, the JSON2HTML
  version wins. The old `/finds/` lounge pages stay; redirects are a separate decision.
- **Universal Editor:** the sheet isn't readable there, so the editor shows any authored Locations
  list instead of the generated one.

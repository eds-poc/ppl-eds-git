# Find sync on App Builder

The find sync (`tools/find-sync`) running on its own in Adobe App Builder: when a location
Content Fragment is **published, unpublished or deleted** on AEM Author, the sites' find sheets,
find pages, Locations menus and the location tags (Property Filter's Select Location) follow,
with no one running the sync. Saving a fragment (or the editor's autosave) starts nothing:
**publish = go live**, as for pages.

```
AEM Author ──fragment event──▶ fragment-event ──starts──▶ sync ──▶ tags, 10 sheets, find pages
(location fragment             (find folder only;          (waits 30 s for more publishes,
 published/unpublished/         queues the change)          then each site; again if
 deleted)                                                   more came meanwhile)
```

The same app also adds a **Locations CSV** button to the AEM Content Fragments console, so
authors can change or add locations in bulk from a CSV file (see "Locations CSV in the Content
Fragments console").

## What reaches the sites: published fragments only

| Fragment status on Author | What the sync uses for the sheets and pages |
| --- | --- |
| **Published** | its content |
| **Modified** (edited since its publish) | the version AEM saved when it was last published: the edits wait for the next publish |
| **New / Draft / Unpublished** | nothing: the location (and everything under it) isn't on the sites |

- **The levels above must be published too:** a lounge shows only when its airport, city,
  country and region are published (otherwise `problem: … no airport fragment …; left out`).
  Publish a new branch top down, or the folder with **Manage Publication** (children included).
- **Active / Show** still work as before, on the published content: switch Active off and
  **publish** to take a location off the sites; or **unpublish** it.
- **The location tags** (the authors' Select Location picker) come from every **saved**
  fragment, so a location can be picked before it's published (the block shows it once it is).
- **Deleting:** AEM asks to unpublish a published fragment first; the unpublish is what takes it
  off the sites.
- **Safety stop:** a run that would remove more than **20%** of a language's locations stops
  before writing anything (`Stopped: the run would remove more than 20% … (are the fragments
  published?)`). If that is meant (a region taken off): `aio rt action invoke find-sync/sync -p
  force true -p allowRemovals true`.
- **Nothing to change, nothing written:** a sheet that is already as wanted is not written,
  previewed or published again; such a run takes seconds.

## How it runs

- **The same code as the command line:** `tools/find-sync/lib/run.mjs` does the run;
  `node tools/find-sync/sync.mjs` stays for big jobs (`--all` after a page template change, a
  first full publish) and for a dry run by hand.
- **One run at a time:** publishes made while a run is going are taken by that run (one more
  round). Publishing 20 fragments (or a folder) gives one sync, about 30 seconds after the last.
- **Each site on its own:** the sites in `FIND_SYNC_SITES` (ppl-eds; ppl-eds-git for now, it's
  temporary), one after the other; the fragments are read once, the location tags (shared by the
  sites) made with the first. A site that fails (e.g. its key expired) doesn't stop the others:
  they are synced, and the run counts as failed (`STOPPED <site>: …`).
- **A failed run** (Author or Edge Delivery down) keeps its changes waiting: the next fragment
  event, or a run started by hand, syncs them.
- **Kept:** each run's report (`find-sync/runs/<run>.txt`) and the tag backups
  (`find-sync/tags-backup/…`) in the app's file storage; the last run's summary in its state
  (`find-sync.last-run`).

## Files

| File | What it is |
| --- | --- |
| `app.config.yaml` | The two actions, their inputs, and the AEM event registration |
| `actions/fragment-event/index.js` | Called by I/O Events: filters the event, queues it, starts `sync` |
| `actions/sync/index.js` | One run: the queue (`lib/queue.mjs`), then both sites (`lib/sites.mjs`) |
| `lib/queue.mjs` | Changes waiting, the lock, the quiet moment, more rounds, failures |
| `lib/sites.mjs` | Both sites with one fragment read: sign-in, Edge Delivery keys, MODE |
| `lib/settings.mjs` | `tools/find-sync/languages.json`, bundled with the actions |
| `src/aem-cf-console-admin-1/ext.config.yaml` | The Content Fragments console extension: its dialog and its two actions |
| `src/aem-cf-console-admin-1/actions/csv/index.js` | The dialog's calls (web action, signed-in callers only): start a job, its status, a download link |
| `src/aem-cf-console-admin-1/actions/csv-job/index.js` | One CSV job in the background, as the author; a long import goes on in a next run |
| `src/aem-cf-console-admin-1/web-src/` | The button and the dialog (React Spectrum) |
| `lib/csv-jobs.mjs` | The CSV jobs: export, check, import (update only), status and files |
| `test.mjs` | Local tests with stand-ins (no network): `node app-builder/find-sync/test.mjs` |

The sign-in for Author is `tools/find-sync/lib/ims.mjs` (AEM technical account → IMS token).

## Setup (once; admins)

Nothing here is in the repo or in chat: the keys go into the App Builder workspace's settings
(`.env` when deploying) or Adobe Developer Console only.

1. **App Builder project** (Adobe Developer Console, org admin or developer with App Builder):
   - Create a project from the **App Builder** template, with **Stage** and **Production**
     workspaces.
   - Add **I/O Management API** to the workspaces (the deploy uses it to register the events).
2. **AEM events** for the Author environment (p243461-e2407510):
   - AEM Eventing must be on for the environment (Cloud Manager, or Adobe support).
   - In the project, add an **Events** registration with the **AEM Sites** events provider of that
     Author environment. `app.config.yaml` registers these event types for the
     `find-sync/fragment-event` action: `aem.sites.contentFragment.published`, `.unpublished`,
     `.deleted` (check the names the provider lists in Console, e.g. "Content Fragment
     Published"; adjust `event_codes` if they differ). Created and Modified are not used.
3. **AEM technical account** (Cloud Manager → the Author environment's **⋯** → Developer
   Console → **Integrations** → **Create new technical account** → **OAuth Server-to-Server
   (S2S)** → **Create**): **Download credentials** (`aem-s2s-credentials.json`; the client
   secret is shown only once). The app signs in with its client ID, client secret and scopes
   (IMS client credentials). Older JWT service credentials are read too.
   - Access (Adobe Admin Console → Products → **AEM as a Cloud Service** → the Author
     environment): add the technical account's email (`…@techacct.adobe.com`, in the
     credentials) to a product profile, e.g. a new `PPL Find Sync`. The profile becomes an AEM
     group on Author after the account's first sign-in (the first dry run).
   - On Author (Tools → Security → Permissions), give that group: read
     `/content/dam/ppl-eds/find` (the fragments; queries), read and write
     `/content/ppl-eds-git/data` and `/content/ppl-eds/data` (the sheets), and create, change and
     move tags under `/content/cq:tags/find-locations`.
4. **Edge Delivery admin keys**, one per site, with the publish role (org admin, admin API
   `…/config/<org>/sites/<site>/apiKeys.json`): `ppl-eds-git` (org eds-poc) and `ppl-eds`
   (org aem-plazapremiumloungemanagementli).
   - A key carries no AEM sign-in, and Edge Delivery fetches the sheets from Author when they
     are previewed. So the app sends the technical account's AEM token with each preview
     (`x-content-source-authorization`), and Edge Delivery passes it on to Author. Without it the
     preview fails: `Unable to fetch '/data/…json' from 'markup': (401)`.
   - Keys expire a year after they're made: see "Replacing an Edge Delivery key" below.
5. **The workspace's settings**: the values below, in `.env` (see "The `.env` values").

## The `.env` values

`aio app use <downloaded workspace file>` (run in this folder) writes `.env` and `.aio` with the
workspace's own settings (`AIO_RUNTIME_*` and others): leave those as they are. Add the six lines
below at the end. `.env` is ignored by git (`.gitignore`): it never goes to GitHub, chat, email
or tickets. A deploy (`aio app deploy`) is what passes the values to the app: after changing one,
deploy again. Each workspace (Stage, Production) has its own `.env` values and deploy.

```
AEM_SERVICE_CREDENTIALS='{"imsEndpoint":"ims-na1.adobelogin.com","technicalAccount":{"clientId":"…","clientSecret":"…"},"scopes":["…"]}'
EDS_KEY_PPL_EDS_GIT=…
EDS_KEY_PPL_EDS=…
FIND_SYNC_MODE=dry-run
FIND_SYNC_SITES=ppl-eds,ppl-eds-git
AIO_EVENTS_PROVIDERMETADATA_TO_PROVIDER_MAPPING=aem:…
```

### `AEM_SERVICE_CREDENTIALS`: the AEM technical account

The app's sign-in to AEM Author (reading the fragments, writing the sheets and tags) and, passed
on by Edge Delivery, to fetch the sheets when they are previewed.

1. **Cloud Manager** → the program (243461) → the **Author** environment (2407510) → **⋯** →
   **Developer Console**.
2. **Integrations** tab → **Create new technical account** → **OAuth Server-to-Server (S2S)** →
   **Create**.
3. In "Save your client secret": **Download credentials**. This is `aem-s2s-credentials.json`;
   the client secret can't be shown again (if it's lost, delete the credential and create a new
   one).
4. Put the file's JSON **on one line**, inside **single quotes**:
   `AEM_SERVICE_CREDENTIALS='{ … }'`. The whole file works; the app needs only
   `technicalAccount.clientId`, `technicalAccount.clientSecret`, `scopes` (a list, as in the file)
   and `imsEndpoint` (`ims-na1.adobelogin.com` when missing), so the short form above works too.
   Older JWT service credentials (with `privateKey`) are read as well.
5. Access: see step 3 of "Setup" (the account's email `…@techacct.adobe.com`, from the file,
   on the **PPL Find Sync** product profile; that group's permissions on Author).

Wrong or cut-short values show in the run report as an IMS sign-in failure (`invalid_client`,
`invalid_scope`) or `The AEM credentials lack …` / `are not valid JSON`.

### `EDS_KEY_PPL_EDS_GIT` and `EDS_KEY_PPL_EDS`: the Edge Delivery admin keys

The app's sign-in to Edge Delivery (preview, publish and unpublish the sheets and find pages), one
key per site, role **publish**. The setting's name is `EDS_KEY_` + the site in capitals with `_`
for `-` (ppl-eds-git → `EDS_KEY_PPL_EDS_GIT`).

| Setting | Site | Org | Admin URL |
| --- | --- | --- | --- |
| `EDS_KEY_PPL_EDS_GIT` | ppl-eds-git | eds-poc | `https://admin.hlx.page/config/eds-poc/sites/ppl-eds-git/apiKeys.json` |
| `EDS_KEY_PPL_EDS` | ppl-eds | aem-plazapremiumloungemanagementli | `https://admin.hlx.page/config/aem-plazapremiumloungemanagementli/sites/ppl-eds/apiKeys.json` |

1. Sign in with an account that has the **admin** role on the site: open the site's preview
   (`https://main--ppl-eds-git--eds-poc.aem.page/` or
   `https://main--ppl-eds--aem-plazapremiumloungemanagementli.aem.page/`) and sign in with the
   AEM Sidekick.
2. Open the Admin Edit tool, `https://tools.aem.live/tools/admin-edit/index.html`: Method
   `POST`, the site's Admin URL, Body
   `{ "description": "Find sync (App Builder)", "roles": ["publish"] }`, **Send**.
3. The answer's `value` is the key, shown **only once**: put it after the `=` of that site's line
   (the whole value, no quotes, no spaces). Note its `id` and `expiration` (a year later).
4. Check: Method `GET`, the same Admin URL lists the key (by id and description, without its
   value).

A wrong key shows as `STOPPED: POST /preview/…: HTTP 401` (not accepted) or `403` (not the
publish role, or another site's key). Keys expire: see "Replacing an Edge Delivery key".

### `FIND_SYNC_MODE`: what a run writes

| Value | What a run does |
| --- | --- |
| `dry-run` | Reads everything and reports what would change; writes nothing (Author, preview, live). Use it first, and after big changes to the setup. |
| `preview-only` | Writes the tags and sheets on Author, publishes the sheets live, **previews** new and changed find pages (not live) and unpublishes removed ones: for checking pages on `.aem.page` first. |
| `live` | Everything: tags, sheets (live) and find pages previewed and published live, removed pages unpublished. The normal setting. |

Any other value stops the run (`Unknown MODE`). Always set the line (don't rely on a default).
To switch, change the line and deploy again.

### `FIND_SYNC_SITES`: which sites a run syncs

The Edge Delivery sites, in order, separated by commas: `ppl-eds,ppl-eds-git` while ppl-eds-git
exists (ppl-eds first: it's the lasting site), `ppl-eds` once ppl-eds-git is removed (see
"Removing ppl-eds-git"). Names as in `tools/find-sync/languages.json` (`sites`); each listed site
needs its `EDS_KEY_<SITE>` line, unlisted sites need none. Without the line every site of
`languages.json` is synced. A name that isn't there stops the run (`Unknown site(s) in SITES`).
Change the line and deploy again.

### `AIO_EVENTS_PROVIDERMETADATA_TO_PROVIDER_MAPPING`: which AEM sends the events

`app.config.yaml` registers the fragment events with the provider type `aem`; this line tells
the deploy which AEM events provider that is: **this Author environment's**. Format
`aem:<provider id>`, no spaces or quotes.

1. AEM Eventing must be on for author-p243461-e2407510, and the **AEM Sites** events added to
   the workspace (step 2 of "Setup").
2. In this folder, after `aio app use`: `aio event provider list`.
3. Take the **ID** of the row whose label names **AEM Sites** and **author-p243461-e2407510** (not
   another environment or program). It's a UUID, e.g. `3f8c2a71-9b4e-4d0a-8c15-6e2f9a7b1d44`.
   (It isn't secret.)
4. `AIO_EVENTS_PROVIDERMETADATA_TO_PROVIDER_MAPPING=aem:3f8c2a71-9b4e-4d0a-8c15-6e2f9a7b1d44`.

No AEM row in the list means AEM Eventing isn't on yet, or the AEM Sites events weren't added to
this workspace. After the deploy, the workspace's event registration in Developer Console sends to
`find-sync/fragment-event`; its **Debug Tracing** tab shows each event and its delivery.

## Deploy and first runs

1. From this folder, with the App Builder CLI signed in to the workspace (`aio app use`):
   `npm install`, then `aio app deploy`. The deploy bundles the actions with the shared code from
   `tools/find-sync` and registers the events.
2. **Dry run:** with `FIND_SYNC_MODE=dry-run` (see "The `.env` values"), publish a location
   fragment on Author. The sync's report (`aio rt activation logs`, or `find-sync/runs/…` in the file storage) shows what would
   change. Nothing is written. It should match `node tools/find-sync/sync.mjs --dry-run`.
3. **Live:** set `FIND_SYNC_MODE=live` and deploy again. From then on, published fragment
   changes sync on their own; the manual sync is only needed for the big jobs above.
4. **By hand:** `aio rt action invoke find-sync/sync -p force true` runs a sync now, even with no
   changes waiting.

## Locations CSV in the Content Fragments console

### For authors

To find and edit one location instead, filter the console by level (Model, or Exclude sub-folder
items): see `tools/find-sync/README.md`, "Finding a location in the console".

In the **Content Fragments console** (Experience Cloud → AEM → Content Fragments), the
**Locations CSV** button above the list opens a dialog:

1. **Download the locations (CSV)**: every location as a CSV, one row per location (the columns
   are in `tools/find-sync/README.md`, "Locations from a CSV"; `seo image` holds each city's,
   airport's and lounge's SEO image path).
2. Open it in Excel. **Keep only the rows to change or add** (or all of them), edit them, and save
   with **File → Save As → "CSV UTF-8 (Comma delimited)"**. A new lounge only needs its own row
   when its airport is already there. An **empty cell clears** its field.
3. **Choose a CSV file…**, then **Check the file**. Nothing is written. The dialog lists the
   problems with their row numbers (fix them, save, choose the file again), or what would be
   created and changed (field by field), and what the find pages would show in each language.
4. **Import N changes**: the fragments are saved as **drafts**, as you; a backup of every fragment
   is kept first, and Author is checked against the file afterwards.
5. **Publish** the listed fragments (select them, Publish; or Manage Publication on the folder).
   The find pages then update on their own (see "What reaches the sites").

- **Nothing is deleted** from the dialog: a location with no row stays as it is. To take one off
  the sites, switch Active off and publish it, or unpublish it.
- **Your AEM permissions apply:** the import runs with your sign-in; the fragments show you as
  the last editor.
- **If the fragments change between the check and the import** (someone edits one of the rows'
  fragments, or another import runs), the import stops without writing anything: check the file
  again. One import runs at a time.
- **Downloads** (the CSV, the report, the backup): when a job has finished, **Save …** saves the
  file from the dialog. If your browser doesn't save it, copy the link shown under the buttons into
  a new browser tab (each link works for 30 minutes). The jobs and their files are kept 30 days.

### How it works

```
dialog ──csv (web action)──▶ job saved (state), CSV saved (files) ──starts──▶ csv-job
  ▲                                                                            │ as the author:
  └────────────── status every 3 s ◀── state: progress, summary ◀──────────────┘ reads / writes Author
```

- **The same code as the command line** (`tools/find-sync/lib/import-run.mjs`): the check is
  `import.mjs --update-only --dry-run`, the import is `import.mjs --update-only`.
- **Sign-in:** the dialog sends the author's own Adobe sign-in (the console gives it to the
  extension); `require-adobe-auth` lets only signed-in callers in. It goes with the job and is not
  kept. No technical account and no key is used for the CSV.
- **The import re-checks first:** it plans the import again and goes ahead only if it gives the
  same writes, with the same changed fields, as the check the author saw.
- **Long imports** (hundreds of rows): a run writes for 7 minutes, then starts the next run to go
  on from there (I/O Runtime stops an action after 10 minutes).
- **Only on this AEM:** an approved extension shows in every AEM environment of the
  organisation; the button registers only when the console is connected to the Author in
  `tools/find-sync/languages.json` (`author`).

### Setting it up (developers and admins, once)

1. **Deploy** as for the sync (`npm install`, then `aio app deploy` from this folder, on the Stage
   workspace first). The deploy now also builds the dialog and lists the extension point
   `aem/cf-console-admin/1`.
2. **Try it on Stage** before publishing it: open the Content Fragments console with the Stage
   dialog's address added (the deploy prints it, `https://<namespace>.adobeio-static.net/index.html`):

   ```
   https://experience.adobe.com/?devMode=true&ext=<that address>&repo=author-p243461-e2407510.adobeaemcloud.com#/@<ims-org>/aem/cf/admin/
   ```

   The **Locations CSV** button shows only in that browser tab. Download, then check a small CSV
   (a check writes nothing); import a one-row change and publish it.
3. **Production:** `aio app use -w Production`, `aio app deploy`, then in Developer Console
   (Production workspace) **Submit for approval**. An org admin approves it in **Exchange → My
   Exchange → Experience Cloud Apps → Pending review**. The button then shows for every author of
   the organisation in the Content Fragments console of this Author. (A published extension can't
   be deployed to Production again until it is revoked and resubmitted.)

## Replacing an Edge Delivery key

The admin keys expire **a year after they're made** (the first ones on 2027-12-25). From 30 days
before, each run's report starts that site with
`WARNING: the <site> Edge Delivery key (EDS_KEY_…) expires on <date> (in N days)`. An expired key
stops that site's run (`STOPPED <site>: … HTTP 401`, the activation shows as failed); the other
site still syncs, the live site keeps its last published data, and the changes wait for the next run.
Replace a key a week or two before it expires; nothing needs to stop meanwhile.

| Site | Org | Setting in `.env` | Admin URL |
| --- | --- | --- | --- |
| ppl-eds-git | eds-poc | `EDS_KEY_PPL_EDS_GIT` | `https://admin.hlx.page/config/eds-poc/sites/ppl-eds-git/apiKeys.json` |
| ppl-eds | aem-plazapremiumloungemanagementli | `EDS_KEY_PPL_EDS` | `https://admin.hlx.page/config/aem-plazapremiumloungemanagementli/sites/ppl-eds/apiKeys.json` |

1. **Sign in** with an account that has the **admin** role on that site: open the site's preview
   (e.g. `https://main--ppl-eds--aem-plazapremiumloungemanagementli.aem.page/`) and sign in with
   the AEM Sidekick.
2. **List the keys** to note the old one: open the Admin Edit tool
   (`https://tools.aem.live/tools/admin-edit/index.html`), Method `GET`, the site's Admin URL,
   **Send**. Note the `id` and `created` of the key(s) described "Find sync (App Builder)".
3. **Create the new key:** Method `POST`, the same Admin URL, Body

   ```json
   { "description": "Find sync (App Builder) <year>", "roles": ["publish"] }
   ```

   **Send**. The answer's `value` is the key: it is shown **only once**. Copy it straight into
   the `.env` line of that site (e.g. `EDS_KEY_PPL_EDS=<value>`, no quotes, the whole value) or a
   password manager. Never in chat, email, tickets or the repo.
4. **Deploy:** from this folder, with the workspace selected (`aio app use`, Stage first, then
   Production): `aio app deploy`. The deploy is what passes the new key to the app; changing
   `.env` alone does nothing.
5. **Check:** `aio rt action invoke find-sync/sync -p force true`, then
   `aio rt activation logs <its ID>`: the site's part ends without `STOPPED`, and the warning is
   gone.
6. **Delete the old key:** Method `DELETE`, Admin URL
   `…/sites/<site>/apiKeys/<id of the old key>.json`, **Send**; then the `GET` of step 2 lists
   only the new one. Delete only keys you know were made for the find sync (ask the site's admin
   about others).

If a key gets out (pasted, committed, shared), do the same at once: a new key, deploy, delete the
leaked one.

## Switching from "on save" to "on publish" (once)

Until 2026-12-25 the app synced on every save, from the saved content; almost no fragment was
ever published (921 of 923 were drafts). Before the switch goes live:

1. **Clean test edits** in the fragments (they go live with the publish), e.g. a "Test …" display
   name or a "test seo" SEO title.
2. **Publish every location fragment:** Assets → `/content/dam/ppl-eds/find` → **Manage
   Publication** → Publish, with all children. (Fragments on AEM Publish aren't served to
   visitors here; Edge Delivery shows the sites.)
3. **Dry run:** `node tools/find-sync/sync.mjs --dry-run --site ppl-eds`: `923 saved; 923
   published`, and 0 new / changed / removed in every language.
4. **Deploy** this version (`aio app deploy`): the event registration changes to Published,
   Unpublished, Deleted. In Developer Console, check the registration lists those events.
5. **Check:** publish one fragment after a small change; about a minute later the change is on
   the find page and the run's log shows it.

If the app runs before step 2 is done, the safety stop keeps the sites as they are (every run
stops with `are the fragments published?`).

## Removing ppl-eds-git

ppl-eds-git (and `EDS_KEY_PPL_EDS_GIT`) is temporary; ppl-eds stays. When ppl-eds-git goes:

1. **The app** (each workspace, Stage then Production): in `.env`, set `FIND_SYNC_SITES=ppl-eds`
   and delete the `EDS_KEY_PPL_EDS_GIT` line; `aio app deploy`. Check with
   `aio rt action invoke find-sync/sync -p force true` and its log: only `=== ppl-eds (live) ===`,
   no `STOPPED`. The location tags are then made with ppl-eds (nothing else changes for it).
2. **Its Edge Delivery keys:** in the Admin Edit tool, `GET`
   `https://admin.hlx.page/config/eds-poc/sites/ppl-eds-git/apiKeys.json`, then `DELETE`
   `…/apiKeys/<id>.json` for each "Find sync (App Builder)" key (or they go with the site).
3. **Author:** the **PPL Find Sync** group's rights on `/content/ppl-eds-git` and
   `/content/ppl-eds-git/data` can be removed (Tools → Security → Permissions), or go with the
   folder.
4. **The code** (a PR, when convenient): remove the `ppl-eds-git` entry from `sites` in
   `tools/find-sync/languages.json`, set the command line's default site to ppl-eds
   (`site: 'ppl-eds-git'` in `tools/find-sync/sync.mjs`; `tools/find-sync/README.md` mentions it
   too), and remove its rows from the tables in this file.

Until step 1, a removed ppl-eds-git (or its key) only stops ppl-eds-git's part of each run:
ppl-eds keeps syncing, but every run shows as failed.

## Limits

- **10 minutes a run** (I/O Runtime). A run for a few changed locations takes 1–3 minutes;
  republishing every page (`--all`, ~3,500 pages) stays a command-line job.
- **The lock** is App Builder state, not a strict lock: two runs starting at the same second
  could both run. A sync is safe to run twice (the second finds nothing to change).
- **Events not delivered** (provider down, app not deployed) are not replayed by the app: run a
  sync by hand after such a gap, or `sync.mjs --dry-run` to see what is missing.
- **Only published content goes live** (see the top): an edit shows after its fragment (and the
  levels above it) are published. The command line does the same (`--saved` for the old way).
- **The CSV import** (the console's Locations CSV, or `tools/find-sync/import.mjs`) writes saved
  content only: after an import, publish the changed fragments (Manage Publication on the
  folder). The console imports update only; deleting through a full CSV stays a command-line job
  (a published fragment must be unpublished before it can be deleted).
- **The CSV file** can be up to 8 MB (today's 923 locations are about 0.7 MB).

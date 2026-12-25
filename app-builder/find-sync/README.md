# Find sync on App Builder

The find sync (`tools/find-sync`) running on its own in Adobe App Builder: when a location
Content Fragment is created, changed or deleted on AEM Author, both sites' find sheets, find pages,
Locations menus and the location tags (Property Filter's Select Location) follow, with no one
running the sync.

```
AEM Author ──fragment event──▶ fragment-event ──starts──▶ sync ──▶ tags, 10 sheets, find pages
(location fragment             (find folder only;          (waits 30 s for more saves,
 created/changed/deleted)       queues the change)          then both sites; again if
                                                            more changes came meanwhile)
```

- **The same code as the command line:** `tools/find-sync/lib/run.mjs` does the run;
  `node tools/find-sync/sync.mjs` stays for big jobs (`--all` after a page template change, a
  first full publish) and for a dry run by hand.
- **One run at a time:** changes saved while a run is going are taken by that run (one more
  round). Authors saving 20 fragments in a row get one sync, about 30 seconds after the last save.
- **Both sites:** `ppl-eds-git` (with the location tags, which are shared by both sites) then
  `ppl-eds`; the fragments are read once.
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
     `find-sync/fragment-event` action: `aem.sites.contentFragment.created`, `.modified`,
     `.deleted` (check the names the provider lists in Console; adjust `event_codes` if they
     differ).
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
5. **The workspace's settings** (the deploy reads them from `.env`, never committed):

   | Name | Value |
   | --- | --- |
   | `AEM_SERVICE_CREDENTIALS` | The technical account's downloaded credentials (`aem-s2s-credentials.json`), on one line |
   | `EDS_KEY_PPL_EDS_GIT` | The `ppl-eds-git` admin key |
   | `EDS_KEY_PPL_EDS` | The `ppl-eds` admin key |
   | `FIND_SYNC_MODE` | `dry-run` first; then `live` (or `preview-only`: pages previewed, not live) |

## Deploy and first runs

1. From this folder, with the App Builder CLI signed in to the workspace (`aio app use`):
   `npm install`, then `aio app deploy`. The deploy bundles the actions with the shared code from
   `tools/find-sync` and registers the events.
2. **Dry run:** with `FIND_SYNC_MODE=dry-run`, change a location fragment on Author. The sync's
   report (`aio rt activation logs`, or `find-sync/runs/…` in the file storage) shows what would
   change. Nothing is written. It should match `node tools/find-sync/sync.mjs --dry-run`.
3. **Live:** set `FIND_SYNC_MODE=live` and deploy again. From then on, fragment changes sync
   on their own; the manual sync is only needed for the big jobs above.
4. **By hand:** `aio rt action invoke find-sync/sync -p force true` runs a sync now, even with no
   changes waiting.

## Replacing an Edge Delivery key

The admin keys expire **a year after they're made** (the first ones on 2027-12-25). From 30 days
before, each run's report starts that site with
`WARNING: the <site> Edge Delivery key (EDS_KEY_…) expires on <date> (in N days)`. An expired key
stops that site's run (`STOPPED: … HTTP 401`, the activation shows as failed); the other site
still syncs, the live site keeps its last published data, and the changes wait for the next run.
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

## Limits

- **10 minutes a run** (I/O Runtime). A run for a few changed locations takes 1–3 minutes;
  republishing every page (`--all`, ~3,500 pages) stays a command-line job.
- **The lock** is App Builder state, not a strict lock: two runs starting at the same second
  could both run. A sync is safe to run twice (the second finds nothing to change).
- **Events not delivered** (provider down, app not deployed) are not replayed by the app: run a
  sync by hand after such a gap, or `sync.mjs --dry-run` to see what is missing.
- Fragments still don't need publishing on Author; the events come on save.

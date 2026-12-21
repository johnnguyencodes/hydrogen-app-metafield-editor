# hydrogen-app-metafield-editor

The content for johnnguyen.codes lives here as Markdown files in `content/`. This repo is
the source of truth for that content. A push sends it to the Shopify store as metaobjects,
product fields, and uploaded image files. The storefront
([hydrogen-react-router-app](https://github.com/johnnguyencodes/hydrogen-react-router-app))
never reads this repo. It reads what push wrote to Shopify, through the Storefront API.

The tool is local only: a set of `npm run` commands plus a small web app on
`http://localhost:4321` (the uploader and the gallery).

## Contents

- [Setup](#setup)
- [How content flows](#how-content-flows)
- [Adding photos: prepare-images and the Upload tab](#adding-photos-prepare-images-and-the-upload-tab)
- [Gallery tab](#gallery-tab)
- [Content files](#content-files)
- [Commands](#commands)
- [.sync/state.json](#syncstatejson)
- [Repo layout](#repo-layout)
- [Known gaps](#known-gaps)

## Setup

- **Node:** 24, pinned in `.nvmrc` (`nvm use`) and in `engines` (`>=24 <25`) in
  `package.json`.
- **Install:** `npm install`. `sharp` downloads a native binary for your platform.
- **`.env`:** copy `.env.example` to `.env` and fill it in. Never commit `.env`. It is
  already in `.gitignore` (`.env` and `.env.*`, with an exception for `.env.example`).

| Variable | Used by | What it is |
| --- | --- | --- |
| `SHOPIFY_STORE_DOMAIN` | `src/lib/admin.ts` | The store's `*.myshopify.com` domain |
| `SHOPIFY_ACCESS_TOKEN` | `src/lib/admin.ts` | Admin API access token of a custom app |
| `UPLOADER_PORT` | `src/uploader/server.ts` | Optional. Overrides port 4321 |

The token comes from a custom app in the Shopify admin, using the Admin API. It needs
these scopes:

- `read_files`, `write_files`: push uploads photos to Shopify Files.
- `read_products`, `write_products`: plants are products. Push updates them, but never
  creates or deletes them.
- `read_metaobjects`, `write_metaobjects`: photos, gear, journal entries, and posts.
- `read_metaobject_definitions`, `write_metaobject_definitions`: `npm run definitions`.

Every Admin request goes to `https://<SHOPIFY_STORE_DOMAIN>/admin/api/2026-10/graphql.json`.
The version is `API_VERSION` in `src/lib/admin.ts`.

## How content flows

```mermaid
flowchart TD
    scans["Film negative scans<br/>JPEG / TIFF in media/inbox"]
    prepare["npm run prepare-images<br/>webp, long edge 4096, quality 85"]
    ready["media/ready/*.webp<br/>originals moved to media/done"]
    upload["Upload tab, localhost:4321<br/>assign date, gear or plant,<br/>alt, aperture, shutter"]
    content["content/*.md<br/>source of truth, in git"]
    hand["Edit Markdown by hand"]
    gallery["Gallery tab edit mode"]
    preview["Push preview<br/>npm run push, or Preview push button"]
    apply["Push apply<br/>npm run push -- --apply, or Apply to Shopify"]
    files["Shopify Files<br/>new photos' webp"]
    objects["Shopify metaobjects<br/>and product fields"]
    state[".sync/state.json"]
    git["Gallery only: git commit<br/>content/ + .sync/state.json, git push"]
    storefront["Storefront repo, hosted on Oxygen<br/>reads via Storefront API"]

    scans --> prepare --> ready --> upload
    upload -- writes --> content
    hand --> content
    gallery -- writes --> content
    content --> preview --> apply
    apply -- uploads first --> files
    apply -- then writes --> objects
    apply -- records GIDs and hashes --> state
    apply --> git
    objects --> storefront
    files --> storefront
```

Notes on the diagram:

- The uploader does not talk to Shopify. It only writes Markdown files. The webp is
  uploaded to Shopify Files during `push --apply`. Upload happens before any metaobject is
  written, and if one upload fails, nothing else is written.
- Push writes metaobjects in a fixed order: photos, gear (camera bodies, lenses, film
  stocks, film formats), plant journal entries, plant products, posts.
- The storefront step lives in the other repo. This repo has no deploy step.

## Adding photos: prepare-images and the Upload tab

### 1. Convert the scans

Put JPEG or TIFF files in `media/inbox/`, then run:

```sh
npm run prepare-images
```

For each file (`src/media/prepare.ts`):

- It writes `media/ready/<name>.webp`. The image is auto-rotated, resized so the long
  edge is at most 4096 px (never enlarged), and saved as webp quality 85.
- It moves the original to `media/done/<name>` (a move, not a copy).
- It skips any other file type. If `ready/<name>.webp` or `done/<name>` already exists,
  it leaves the file in the inbox and reports an error.

`media/` is in `.gitignore`. **Nothing backs up the originals.** `media/done/` is the
only copy, so back it up yourself.

### 2. Assign them in the Upload tab

```sh
npm run uploader
# uploader on http://localhost:4321
```

The server listens on 127.0.0.1 only. It refuses requests whose Host header is not
`localhost` or `127.0.0.1`. To use another port, set `UPLOADER_PORT=5000 npm run uploader`.

The Upload tab lists every `media/ready/*.webp` that no photo file uses as its `source`
yet. Select photos (shift-click selects a range), then fill in the panel:

- **Shared for the whole batch:** date, and kind.
  - **Photography** needs a camera, lens, film, and format. The lens list puts lenses for
    the chosen camera's `mount` first.
  - **Plant** needs a plant and a placement. "carousel" appends the photos to the plant's
    `carousel:`. "journal" appends them to that date's journal entry; if you pick
    "New date...", it creates the entry. A new entry's `title` is its date (the page has
    no title field).
- **Per photo:** alt text, aperture, and shutter.
  - Aperture and shutter are dropdowns of standard values (`f/1.4`–`f/32`,
    `1/8000`–`8s`). "Other..." accepts a typed value, which the server checks.
  - Typed values are normalized to `f/<n>` and `1/<n>` or `<n>s`. There is no bulb
    option.
  - The "Set ... for all selected" buttons copy one value onto each selected photo.
- **No EXIF prefill:** these are film negative scans, so their EXIF describes the scanner,
  not the shot. Aperture and shutter are always typed by hand, and the uploader never
  reads EXIF. (`prepare-images` still prints the scan's EXIF in its log line.)

Save checks the whole batch first and writes nothing if anything is invalid. Otherwise
it writes one file per photo, `content/photos/<YYYY>/photo-<YYYY-MM-DD>-<NNN>.md`, with
`source: media/ready/<file>.webp`. `NNN` is the lowest unused 3-digit number for that
date (001–999). Saving never pushes. Run a push afterwards (see below).

## Gallery tab

The second tab in the same app shows every photo in `content/photos/`, read fresh from
disk on every request.

- **Filters** (applied on the server):
  - Where the photo is used: gear pages, blog posts (plants section), photo journal
    (photography section), plant journals, plant carousels, unused.
  - Plant, gear, a date range (from / to), and a handle search.
  - Reset clears all filters.
- **Images:** a photo that is not pushed yet (its `source` is `media/ready/...`) shows the
  local thumbnail from `/media/thumbs/` (480 px). Once push has recorded its Shopify
  Files URL in `.sync/state.json`, the gallery shows that URL instead. Push never rewrites
  `source`. The choice is `galleryImageUrl` in `src/uploader/galleryImage.ts`. Photos
  with a URL `source` show that URL. The page adds `?width=360` for cards and
  `?width=1600` for the lightbox.
- **Lightbox:** click a photo to see it large, with previous / next / close.
- **Edit mode:** select photos (click, shift-click, or "Select all shown").
  - Fields you can edit: alt text, aperture, shutter, the four gear fields (photography
    photos), and plant (plant photos). A shared field shows "mixed" when the selected
    photos differ. Gear is skipped for plant photos, and plant is skipped for
    photography photos.
  - **The date is read-only**, because it is part of the handle
    (`photo-2025-10-25-006`) and the handle is the photo's identity in Shopify.
  - Changes save as you make them, straight into the `.md` files. Each save checks every
    change first and writes nothing if any is invalid. Saving never pushes.
- **Push to Shopify** box:
  - **Preview push** shows the plan (create / update / skip / refuse / conflict / error,
    with diffs). It changes nothing.
  - **Apply to Shopify** only becomes available after a clean preview. "Clean" means at
    least one create or update, and no refusals, conflicts, or errors. It also needs that
    `content/` and `.sync/state.json` have not changed since the preview. Apply then:
    runs the push, `git add`s and `git commit`s only `content/` and `.sync/state.json`
    (message `Push from gallery: N updates`, one line per entity), and runs `git push`.
    If the push to Shopify fails partway, it still commits whatever state.json recorded.
  - Both buttons refuse to run when:
    - the checkout is not on `main`;
    - `git fetch origin` fails;
    - the branch is behind `origin/main`.
  - Preview warns, and Apply refuses, if there are uncommitted changes outside
    `content/` and `.sync/`.
  - The button never passes `--force`, `--adopt`, or `--delete`. Use the CLI for those.
  - To undo a pushed change, put the old values back and push again. Do not `git revert`
    `.sync/state.json`.

## Content files

Each file is YAML frontmatter plus an optional Markdown body. The parsers in
`src/content/` validate every field with zod and reject unknown keys. They report every
error at once as `<path>: <field>: <message>`. Handles are lowercase `a-z`, `0-9`, and
`-`. Dates are `YYYY-MM-DD` and must be real calendar dates. Every photo handle
referenced anywhere must exist in `content/photos/`.

### Photos: `content/photos/<YYYY>/<handle>.md` (metaobject `photo`)

```yaml
---
handle: photo-2025-10-25-006
kind: photography
date: 2025-10-25
source: https://cdn.shopify.com/s/files/1/.../photography--2025-10-25--006--....webp?v=1777303938
alt: ""
camera: nikon-d850
lens: sigma-105mm-f28-os-hsm-macro
film: 45mp
format: full-frame
iso: "200"
aperture: f/8
shutter: 1/100
---
```

- `handle` must be `photo-YYYY-MM-DD-NNN`, and its date must equal `date`.
- `kind: photography` requires `camera`, `lens`, `film`, and `format` (gear handles),
  and forbids `plant`.
- `kind: plant` requires `plant` (a product handle) and forbids the gear fields:

  ```yaml
  ---
  handle: photo-2025-08-19-006
  kind: plant
  date: 2025-08-19
  source: https://cdn.shopify.com/s/files/1/.../plants--ariocarpus-fissuratus--2025-08-19--carousel--002.webp?v=1756592423
  alt: ""
  plant: ariocarpus-fissuratus
  ---
  ```

- `source` is either a URL (photos that are already in Shopify) or
  `media/ready/<file>.webp` (written by the uploader). Push uploads only a
  `media/ready/...` file, and only while the photo has no image in Shopify yet.
- `iso`, `aperture` (`f/<n>`), and `shutter` (`1/<n>` or `<n>s`) are optional.

### Plants: `content/plants/<handle>/index.md` (an existing Shopify product)

```yaml
---
handle: euphorbia-obesa
title: Euphorbia obesa
status: active
llifle: https://www.llifle.com/Encyclopedia/
watering: X days
acquisition:
  method: Purchased from
  store: ShopCactism @ Etsy
  url: https://www.etsy.com/shop/ShopCactism?ref=yr_purchases
  date: 2024-10-13
measurements:
  - date: 2025-01-01
    height: xx cm
    width: xx cm
    pot: x.x" plastic pot
carousel:
  - photo-2025-08-24-024
  - photo-2025-08-24-025
---
<p class="p1"><strong>Overview</strong>...</p>
```

- `handle` must equal the folder name, and a product with that handle must already exist.
  Push never creates or deletes products.
- Push writes these product fields:
  - `title`;
  - `descriptionHtml`, from the body;
  - `status` (`active`, `draft`, or `archived`);
  - `seo.meta-description`, from `seo_description`;
  - the `plant.*` metafields: `watering-frequency`, `llifle-database-link`,
    `acquisition`, `measurement`, `carousel`, and `journal_entries`.

### Journal entries: `content/plants/<plant>/journal/<YYYY-MM-DD>[-N].md` (metaobject `plant_journal_entry`)

```yaml
---
date: 2024-10-20
title: Lorem ipsum dolor sit amet
photos:
  - photo-2024-10-20-002
  - photo-2024-10-20-003
---
<p>Lorem ipsum dolor sit amet, ...</p>
```

- The handle is `<plant>-<filename stem>`. For example,
  `euphorbia-obesa/journal/2024-10-20.md` is `euphorbia-obesa-2024-10-20`.
- The filename date must match `date`. For two entries on the same day, use `-2`, `-3`,
  and so on.
- Push also fills the plant's `plant.journal_entries` list, newest first.

### Gear: `content/gear/<handle>.md` (metaobjects `camerabody`, `lens`, `filmstock`, `filmformat`)

```yaml
---
handle: nikkor-50mm-f18-ais
type: lens
display_name: Nikkor 50mm f/1.8 AI-S
date: 2025-10-25
summary: This is about the Nikkor 50mm f/1.8 AI-S lens.
main_photo: photo-2025-10-25-011
mount: Nikon F
---
```

- `type` is one of `camerabody`, `lens`, `filmstock`, or `filmformat`.
- `display_name` and `date` are required. `summary`, `main_photo`, `sort_order`
  (an integer), and the body (rendered to `body_html`) are optional.
- **`mount` is editor-only.** Push never sends it. The uploader and gallery use it to
  list a camera's lenses first in the lens dropdown. Gear without a mount is grouped
  under "Other".

Film stocks use the same file shape:

```yaml
---
handle: ilford-hp5-plus-400
type: filmstock
display_name: Ilford HP5 Plus 400
date: 2026-12-20
summary: Ilford HP5 Plus is a black-and-white film with a speed of ISO 400.
---
```

### Posts: `content/posts/<slug>.md` (metaobject `post`)

```yaml
---
title: "My first two rolls that I developed and scanned myself."
slug: first-two-rolls
section: photography
date: 2025-10-04
excerpt: "Description about my experiences shooting, developing, and scanning my first two rolls of film."
hero: photo-2025-10-04-001
tags:
  - nikonF2
  - pentax17
redirect_from:
  - /photography/20251004
seo_description: "Description about my experiences shooting, developing, and scanning my first two rolls of film."
---

::masonry
photo-2025-10-05-007 third
photo-2025-10-05-006 third
photo-2025-10-04-001 third
::
```

- `slug` is the handle.
- `section` is `photography` or `plants`.
- `title`, `date`, `excerpt`, and `hero` are required.
- `tags`, `redirect_from` (each starting with `/`), `seo_description`, and `draft` are
  optional.

The body is Markdown, plus layout blocks that open with a `::name` line and close with a
line that is just `::`. Everything outside a block becomes a text block.

| Block | Syntax |
| --- | --- |
| Single photo | `::photo <handle>` |
| Two side by side | `::two-up <handle> <handle>` |
| Masonry | `::masonry`, then one `<handle> <preset>` per line, then `::` |
| Rows | `::rows`, then groups of handles separated by blank lines, then `::` |

Masonry presets are `full`, `half`, `third`, `two-thirds`, `center-half`,
`center-two-thirds`, `small-third`, and `small-quarter` (`MASONRY_PRESETS` in
`schema/definitions.ts`). The storefront mirrors this list in
`app/lib/masonryPresets.ts`, so a new preset has to be added in both repos.

In a rows group, an optional first line `mobile: 1+2` sets how the group's photos split
into rows on mobile. The numbers must add up to the group's photo count. No real post
uses rows yet. This example comes from the test fixture
`src/content/__fixtures__/posts-rows/posts/rows.md`:

```text
::rows
mobile: 1+1
photo-2025-11-13-002
photo-2025-11-13-003
::
```

### Drafts

Posts take `draft: true` (the default is `false`). A draft is pushed with metaobject
status `DRAFT`. The post definition is publishable, so the Storefront API only returns
`ACTIVE` entries. Example: `content/posts/soil.md`.

```yaml
---
title: "Soil"
slug: soil
section: plants
date: 2020-05-05
excerpt: "I explan the soil composition of my plants"
hero: photo-2025-08-24-100
tags:
  - Care Guide
seo_description: "I explan the soil composition of my plants"
draft: true
---
```

Plants use `status: draft` instead, which sets the product's status.

## Commands

Options go after `--`, for example `npm run push -- --apply`.

| Command | What it does |
| --- | --- |
| `npm run prepare-images` | `media/inbox` → `media/ready` (webp) + `media/done` (originals) |
| `npm run uploader` | Upload and Gallery tabs on `http://localhost:4321` |
| `npm run push` | Preview: what push would change in Shopify. Writes nothing |
| `npm run pull` | Show what changed in Shopify since the last sync. Never writes content files |
| `npm run definitions` | Preview the metaobject and product-metafield definitions against the store |
| `npm test` | `vitest run`: every `src/**/*.test.ts` and `scripts/**/*.test.ts` |
| `npm run build` | `tsc -b`, the typecheck. It also emits into `dist/`, which is gitignored |
| `npm run lint` | ESLint (`eslint.config.mjs`: typescript-eslint recommended, Node globals, Prettier-compatible) |
| `npm run cleanup-old-fields` | One-off script that deletes the old pre-migration fields. Preview unless `--apply` |

### push

`npm run push` loads and validates all of `content/`, reads the matching entities from
Shopify, and compares three things for each entity: the file, Shopify, and
`.sync/state.json`. It prints a plan, where each entity is one of:

- `create`: a new file that is not in Shopify yet.
- `update`: you changed the file since the last sync, and Shopify did not change.
- `skip`: nothing changed.
- `refuse`: someone changed it in the Shopify admin since the last sync. Run `pull`.
- `conflict`: both the file and Shopify changed.
- `adopt-needed`: it is in Shopify but not in state.json. Use `--adopt`.
- `orphan`: the file was deleted but state.json still tracks it.
- `error`: the file is invalid, a referenced product is missing, or an image file is
  missing or is not `.webp`.

The preview also lists the images it would upload, with their sizes.

| Flag | Effect |
| --- | --- |
| `--apply` | Write to Shopify. If any item is an `error`, applies nothing |
| `--adopt` | Record `adopt-needed` entities in state.json. Use it for things that already exist in Shopify |
| `--only <handle or type:handle>` | Limit the run to one entity |
| `--force` | Also overwrite `refuse` and `conflict` items with the file's version (with `--apply`) |
| `--delete` | With `--apply`, delete orphaned metaobjects. Never deletes products. Without `--force`, refuses if the admin changed the entry |

`--adopt` writes state.json even without `--apply`. After each write, push reads the
entity back and records it in state.json immediately, so an interrupted run can resume.
Push runs from the CLI do **not** commit anything. Commit `content/` and
`.sync/state.json` yourself.

### pull

`npm run pull` never sends a mutation and never writes `content/`. It shows what changed
in Shopify, and what was deleted there, compared with state.json, diffed against your
files. To bring a change in, edit your file to match, then accept it:

- `npm run pull -- --accept <handle | type:handle | all>`: records Shopify's current
  version in state.json. It refuses if your file still differs.
- `npm run pull -- --accept <...> --keep-local`: accepts anyway, but keeps your file, so
  the next push overwrites Shopify with it.

### definitions

`npm run definitions` reads the live schema and prints what it would create or update
for the definitions in `schema/definitions.ts`:

- the `photo`, gear, `plant_journal_entry`, and `post` metaobject definitions;
- the `plant.journal_entries` and `plant.carousel` product metafield definitions.

It also warns about duplicate gear handles. `npm run definitions -- --apply` applies the
plan. It never deletes a definition.

## .sync/state.json

This is push and pull's memory of the last sync. It is committed to git. It has one entry
per entity, keyed `<type>:<handle>`:

```json
"camerabody:nikon-d850": {
  "gid": "gid://shopify/Metaobject/...",
  "localHash": "<sha256 of the file's version at last sync>",
  "remoteHash": "<sha256 of Shopify's version at last sync>"
}
```

Photos can also have `file: { id, url, width, height }` for their uploaded image.

- An empty `localHash` means "push this again". A `localHash` of `remote-only` means the
  entity was adopted from the admin and has no content file.
- Without this file, push cannot tell your edits apart from admin edits. Every existing
  entity would then show up as `adopt-needed`.
- Don't edit it by hand, and don't revert it with git. Fix things by changing content
  and pushing, or with `pull --accept`.

## Repo layout

```text
content/          the content (see Content files)
.sync/state.json  sync state (see above)
schema/           definitions.ts: metaobject/metafield schema and masonry presets
src/content/      parsers and validation for content/
src/mappers/      content <-> Shopify field mapping, one per type
src/sync/         push and pull engines
src/media/        prepare-images and Shopify file upload
src/uploader/     the localhost:4321 server and its single page (public/index.html)
src/lib/          Admin API client, definitions plan/apply, Markdown rendering
scripts/cleanup/  the one-off old-field cleanup
scratch/          loose old files, not used by any command
media/            local images (gitignored): inbox/, ready/, done/, thumbs/
```

## Known gaps

- **No CI.** This repo has no GitHub Actions or any other checks. "Green" means
  `npm test`, `npm run build` (`tsc -b`), and `npm run lint` all pass locally.
- **Lint warnings left on purpose.** `no-explicit-any` is a warning, not an error, in
  `scripts/cleanup/runOldFields.ts`, `scripts/cleanup/runOldFields.test.ts`, and
  `src/sync/testShop.ts` (untyped Admin API fakes). Type them, then remove the override
  block in `eslint.config.mjs`.
- **The uploader page's inline script is not linted.** ESLint does not read
  `src/uploader/public/index.html`.

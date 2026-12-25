# Brian Busch Portfolio

A static GitHub Pages site for Brian Busch's geospatial applications and GIS engineering work. The site uses plain HTML, CSS, and JavaScript. It has no build step. The site serves its own copy of the Inter font from `assets/fonts/`. The videos and the two Subway note models load from the owner's Cloudflare R2 bucket at `assets.dustandstarlight.com`. Large 3D binary assets for `projects/grosvenor-arch/`, `projects/zion-subway/` and `projects/grand-wash-flood/` load from the owner's Cloudflare R2 bucket.

The live site is at <https://buschbrian.github.io/>.

## Preview the site

Run this command from the repository root:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000/`.

## Site structure

Each page is an `index.html` file in its own folder.

- Homepage: `index.html`
- Projects: `projects/index.html`
- Notes index: `notes/index.html`
- Notes: `notes/<slug>/index.html`, one folder for each article
- About: `about/index.html`
- Involvement: `involvement/index.html`
- Page not found: `404.html`
- Western Water Dashboard system atlas: `projects/western-water-dashboard-atlas/`
- Grosvenor Arch 3D scene: `projects/grosvenor-arch/` (large binary splat and terrain files load from Cloudflare R2)
- Grand Wash flood 3D scene: `projects/grand-wash-flood/` (page data loads from Cloudflare R2; `pipeline/README.md` covers setup on another computer, and see [the build notes](docs/grand-wash-flood-2026-12-23.md))
- The Subway 3D scene: `projects/zion-subway/` (uses the Spark copy in `projects/grosvenor-arch/`; the streamed model loads from Cloudflare R2, and the full model in nine parts is the fallback)
- 30 Day Map Challenge explorer: `projects/30-day-map-challenge-explorer/`. `scripts/map-challenge-explorer/pack.py` packs its largest data files and `web/packed.js` unpacks them. See [the notes](docs/explorer-data-2026-12-23.md). Each live day is one file in `web/days/`. See [how the newer days were added](docs/explorer-new-days-2026-12-23.md).
- Beneath, the page of the earthquake series: `projects/beneath/`. It leads to the five maps and the plate globe, and `scripts/beneath/locator.py` draws its map from their data. `assets/js/beneath/places.css` and `places.js` style and close the menu of maps in each header. The links in that menu are written into each page.
- Beneath Japan 3D map: `projects/beneath-japan/`. `japan.mjs` runs the page, `scene.mjs` and `shaders.mjs` draw the block, `story.mjs` holds the chapters and `data.mjs` loads the files. `prepare.py` and then `prepare_layers.py` build the data. `fetch_events.py` and `prepare_events.py` add the USGS shaking, population and fault slip files, `prepare_tsunami.py` runs the 2011 tsunami model, and `prepare_cards.py` adds the eruptions and place names. See the build notes for [the USGS layers](docs/beneath-japan-usgs-2026-12-22.md) and [the volcanoes and cards](docs/beneath-japan-volcanoes-2026-12-22.md). Three.js loads from the explorer folder.
- The Narrows 3D scene: `projects/zion-narrows-3d/`. `viewer.js` runs the page and `scene.js` draws the canyon, with one file each for the rock, water, leaves, stones, lidar points and sun chart. The scripts in `pipeline/` make the data. The large files load from Cloudflare R2. See [the build notes](docs/zion-narrows-3d-2026-12-23.md).
- 3D map scenes: nine folders in `projects/`, one for each scene. Each page loads the explorer code and data, and `data-day` selects the scene. The page styles are in `explorer.css` in the explorer folder.
- Beneath Eastern Indonesia 3D map: `projects/beneath-eastern-indonesia/`. It shares its code with Beneath the Solomon Sea, Beneath Tonga and Beneath Alaska: `assets/js/beneath/` draws the four maps and `scripts/beneath/` builds their data. `region.mjs` holds what belongs to the place, and `story.mjs` has the chapters. See [the build notes](docs/beneath-eastern-indonesia-2026-12-22.md).
- Beneath the Solomon Sea 3D map: `projects/beneath-solomon-sea/`. See [the build notes](docs/beneath-solomon-sea-2026-12-22.md).
- Beneath Tonga 3D map: `projects/beneath-tonga/`. Its window crosses longitude 180. See [the build notes](docs/beneath-tonga-2026-12-22.md).
- Beneath Alaska 3D map: `projects/beneath-alaska/`. It uses a map projection, smaller earthquakes, mapped faults and three earthquakes from before 2000. See [the build notes](docs/beneath-alaska-2026-12-22.md).
- Where the plates went 3D globe: `projects/where-the-plates-went/`. `plates.mjs` draws the globe, `story.mjs` has the chapters and `plates.bin` holds the packed plate model. The scripts in `scripts/where-the-plates-went/` build and check the data. See [the build notes](docs/where-the-plates-went-2026-12-22.md).
- Four rivers 3D scene: `projects/four-rivers/`. `app.js` runs the page, `scene.js` and `shaders.js` draw it, and `rivers.js` holds the text and colors. It shares the terrain and grid code of the Lake Bonneville map. `pipeline/fetch.py` and then `pipeline/build.py` make the data. See [the build notes](docs/four-rivers-3d-2026-12-23.md).
- Twelve lighthouses on Lake Bonneville 3D scene: `projects/bonneville-lighthouses/`. `app.js` runs the page, `shade.js` draws the ground, water and sky, and `site.js` draws the ground close to each lighthouse. The scene is developed outside this repository and copied in, so change `page.css` here and the rest at the source. See [the build notes](docs/bonneville-lighthouses-2026-12-23.md).
- Lake Mead and Lake Powell 3D scene: `projects/two-lakes/`. `app.js` runs the page, `scene.js` and `shaders.js` draw it, `model.js` reads the daily record and `places.js` holds the text and close-ups. The two whole lakes come from the western reservoirs scene, and the terrain code from the Lake Bonneville map. `pipeline/build.py` makes the levels and the close-ups. See [the build notes](docs/two-lakes-3d-2026-12-23.md).
- San Rafael Swell 3D scene: `projects/san-rafael-swell/`. `app.js` runs the page, `scene.js` and `shaders.js` draw it, `model.js` reads the data and `places.js` holds the text and colors. It shares the terrain and grid code of the Lake Bonneville map. `pipeline/fetch.py`, `ground.py`, `fold.py` and then `build.py` make the data. See [the build notes](docs/san-rafael-swell-3d-2026-12-23.md).
- Canyon Overlook Trail 3D scene: `projects/canyon-overlook-3d/`. `viewer.js` runs the page, `scene.js` and `shaders.js` draw it, and `walk.js` works out what the eye sees. `pipeline/fetch.py`, `sight.py` and then `build.py` make the data, which loads from Cloudflare R2. See [the build notes](docs/canyon-overlook-3d-2026-12-23.md).
- Exposure around Moab 3D scene: `projects/moab-exposure/`. `viewer.js` runs the page, `scene.js` and `shaders.js` draw it, and `model.js` does the measuring. `pipeline/fetch.py` and then `pipeline/build.py` make the data, which loads from Cloudflare R2. See [the build notes](docs/moab-exposure-2026-12-23.md).
- Thirty-three fire seasons 3D scene: `projects/wildfire-starts/`. `viewer.js` runs the page, `scene.js` and `shaders.js` draw it, and `model.js` reads the data. `pipeline/fetch.py` and then `pipeline/build.py` make the data. The large files load from Cloudflare R2. See [the build notes](docs/wildfire-starts-2026-12-23.md).
- A block of drought 3D scene: `projects/drought-block/`. `viewer.js` runs the page, `scene.js`, `block.js` and `shaders.js` draw it, and `model.js` reads the data. `pipeline/fetch.py` and then `pipeline/build.py` make the data. See [the build notes](docs/drought-block-2026-12-23.md).
- Styles: `assets/css/site.css`
- Navigation: `assets/js/site.js`
- Image viewer: `assets/js/image-viewer.mjs` and `assets/js/image-geometry.mjs`
- The Lines Moved Too: `notes/the-lines-moved-too/`. Its maps load Three.js from the explorer folder. See [Population history pages](#population-history-pages).
- Map animations: in Cloudflare R2. `scripts/media/files.json` lists them, and `scripts/media/bucket.py` checks, downloads and adds them. Captions stay in `assets/video/`.
- Fixed figure data: `assets/data/map-challenge-2026.json`

Responsive WebP images are in `assets/images/r/`. The original JPG files in `assets/images/` are the fallback images.

These files help search engines and feed readers:

- `sitemap.xml`: edit it by hand when you add or remove a public page.
- `robots.txt`: points to the sitemap.
- `feed.xml`: a workflow writes this file. See [Feed](#feed).

A page with `<meta name="robots" content="noindex">` is a draft or a snapshot. Do not add it to `sitemap.xml` or `notes/index.html`. The feed script skips it.

## Feed

`scripts/build-feed.mjs` writes `feed.xml` from the notes. The **Build the feed** workflow runs the script on each push to `master` that changes a note. The workflow then commits the new `feed.xml`. To set the position of a note in the feed, add its slug to the `ORDER` list in the script.

## System atlas

`scripts/publish-atlas.mjs` copies a dated snapshot of the Western Water Dashboard diagrams into `projects/western-water-dashboard-atlas/`. Run it by hand:

```sh
node scripts/publish-atlas.mjs [path-to-archify-out-directory]
```

The generated diagram files have their own html-validate exemption in `diagrams/.htmlvalidate.json`. Do not use that exemption for a hand-written page.

## Population history pages

Two Python scripts write the files in `notes/the-lines-moved-too/`. They read the Population History Atlas, which is a private repository. Do not edit the two `index.html` files there by hand. Edit `story.tmpl`, `findings.json` or `build_pages.py` in `scripts/population-history/`, and run the script again.

```sh
python scripts/population-history/build_data.py --atlas <atlas> --out notes/the-lines-moved-too --cache <folder>
python scripts/population-history/build_pages.py --paper <folder with paper.html and paper.pdf> --source <atlas>/paper --out notes/the-lines-moved-too
```

Decisions of December 16, 2026:

- The paper is the text of October 15, 2026. The page builder stops if a word changes.
- The data files hold public data only. Values from IPUMS NHGIS are shown as images, charts and the tables of the paper.
- Both pages have the same short statement about the use of AI. It is in `build_pages.py`.

The poster images and the share card are screenshots of the 3D map. The scripts do not make them.

## Check a change

Run these commands:

```sh
node --check assets/js/site.js
node --check assets/js/image-viewer.mjs
node --test tests/*.test.mjs
npx --yes html-validate@11.6.2 "**/*.html"
git diff --check
```

Check all changed links and image paths. Test interface changes with a keyboard and at the widths in `CONTRIBUTING.md`.

The **Validate site** workflow checks JavaScript syntax, image geometry and HTML on each pull request.

Install the pre-commit hooks once in each clone:

```sh
pre-commit install
```

The hooks scan staged changes for secrets, private keys, and large files. The **Hooks** workflow runs the same hooks and a full-history secret scan.

## Language standard

Use the ASD-STE100-aligned house style in `docs/language-style.md`. This rule applies to site copy, documentation, commits, issues, and pull requests.

The repository does not claim full ASD-STE100 conformance. Full conformance requires the official Issue 9 rules and controlled dictionary.

## Publish

GitHub Pages publishes the files from the root of the `master` branch. The `.nojekyll` file disables Jekyll processing.

## Planning files

- `CONTENT-BACKLOG.md`: content work that needs more facts or an owner decision.
- `docs/interview-questions.md`: questions for the owner that unblock the backlog.

## Contribute

Read `AGENTS.md` and `CONTRIBUTING.md` before you make a change.

## Homepage selection

On November 3, 2026, Brian selected four subjects for the homepage: the 2025
and 2026 Esri finalist maps, the current 30 Day Map Challenge, and Western
Water Dashboard. Other work remains on Projects. Notes is a reading index
for methods, experiments, and lessons.

When posting a challenge map, add its tile first in the homepage hero and
make it the large tile. Mark its day in the month strip as posted, and update
the posted counts. Add its entry and day link on Projects, then its entry on
Notes. The homepage uses a dated collection label so it remains
accurate after November.

## Image viewer and challenge reading

The image viewer uses a native dialog and JavaScript modules. It needs no
framework, external service or build step. The geometry module has Node tests
for fit, zoom anchoring, pan limits, resizing, overview bounds and pinch input.

The viewer shows the existing preview while it loads the original image. A
`data-full` attribute can override the source. Image links in figure captions
use the same viewer. Modified clicks keep the link's normal browser behavior.
The download link saves the original image without opening another window.

Fit image shows the whole image. Read labels shows it at its original pixel
size. The percentage measures image pixels against CSS pixels, so 100% means
one image pixel per CSS pixel. Dragging and ordinary scrolling move the image.
Pinching and Ctrl or Command with scrolling zoom around the pointer. Double-click
or double-tap switches between fit and original size. The overview shows the
visible region and lets a reader choose another area.

Arrow keys pan a zoomed image. At fit, left and right switch images. Page Up
and Page Down also switch images. The 0 key fits the image; 1 shows original
size. Escape closes the viewer and returns focus to the trigger. Native dialog
focus handling keeps the underlying page inactive while the viewer is open.
Opening motion respects the reduced-motion preference.

On 2026 challenge notes, navigation uses the existing challenge links. This
keeps previous and next links in step with the published pages. Map details
and code excerpts are collapsed after JavaScript loads. The original HTML,
images, links and code remain available when JavaScript is unavailable.
The collection uses consistent image frames that show each map in full.

For browser verification, check portrait and landscape images, figure-caption
links, fit and original size, keyboard focus, resize while zoomed, gallery
navigation, failed image loading and retry. Check 320, 768, 1024 and 1440 CSS
pixels. Touch emulation does not replace testing on an actual iOS or Android
device.

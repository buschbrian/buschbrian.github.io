# Twelve lighthouses the lake never had, December 23, 2026

This note covers [the 3D scene](/projects/bonneville-lighthouses/) of twelve imagined lighthouses around Lake Bonneville. The scene is developed outside this repository. This page is a copy of what it needs at run time.

## Decisions

- **Imagined, and said so.** The page, both cards and the picture descriptions say that the lighthouses are imagined. The buildings follow the published sizes and the photographs of Utah temples and meetinghouses. The page calls them studies, not survey drawings. The sources are in the README of the scene's own repository.
- **Life size.** Each lighthouse is as large as the building it follows, from 54 to 214 feet tall, and stands on USGS terrain. A visitor can zoom from the whole lake down to the doors. The whole-lake view stretches the land five times, and the page says that too.
- **Two switches.** *Real locations* moves the buildings from their imagined hilltops to where they stand today, and *Lake* drains the lake or brings it back. The switches work together in any mix, and the building on screen goes along. The ward house follows a common type, not one building, so it has no real location. `?places=real` and `?lake=off` open the page with a switch already flipped.
- **Loaded when asked for.** The files for the two switches come to about 16 MB. The page loads only `places.json` at the start and fetches the rest when a visitor needs it: 0.6 to 1.1 MB for the first flip of a switch, about 1.5 MB for each real location, and 0.2 to 0.6 MB for the photograph of a hilltop.
- **A picture, not a survey.** The ground colors, brush and stones are drawn. Some present-day roads and cuts remain in the elevation data.
- **One copy of three.js.** The page uses the copy in `projects/30-day-map-challenge-explorer/three/` through an import map, as the Lake Bonneville page does. `GLTFLoader`, `DRACOLoader`, `BufferGeometryUtils` and `SkeletonUtils` from the same release are now there too.
- **Page styles apart from scene styles.** `style.css` is the scene's own file. `page.css` holds what the portfolio page adds: the link back, the About panel on small screens, the loading line and the picture that stands in without WebGL.
- **No script for the loading line.** `app.js` sets colors on the `html` element when the lake is ready to draw, and `page.css` hides the line when it sees them.
- **A low, wide title.** From 701 pixels up, the title and caption run on one line each, so they stay above the names on the lake and on the horizon.

## Bring in a new version of the scene

Paths on the left are in the `lake/` folder of the source. Paths on the right are in `projects/bonneville-lighthouses/`, unless they start with `three/examples/`, which is in `projects/30-day-map-challenge-explorer/`.

| Source | Here | Change |
|---|---|---|
| `app.js`, `site.js` | same names | Import paths, below |
| `town.js`, `shade.js`, `style.css` | same names | None |
| `data/`, `models/`, `fonts/` | same names | None |
| `three/draco/` | `three/draco/` | None |
| `three/loaders/*.js` | `three/examples/jsm/loaders/` | None |
| `three/utils/*.js` | `three/examples/jsm/utils/` | None |
| `three/three.*.js`, `three/controls/` | Not copied | The shared copy is the same release |
| `index.html` | `index.html` | Written for this site. Bring over new text and controls by hand |

In `app.js` and `site.js`:

```sh
sed -i '' -e 's#"./three/loaders/#"three/addons/loaders/#' -e 's#"./three/controls/#"three/addons/controls/#' -e 's#"./three/utils/#"three/addons/utils/#' app.js site.js
```

`app.js` looks for these in `index.html`: `#c`, `#labels`, `#sub`, `#scale`, `#bar`, `#play`, `#clock`, `#t`, `#near`, `#home`, `#err`, `#switches`, `#real`, `#lake`, and the `data-t` and `data-v` buttons. The text of `#sub` is also the caption for the whole-lake view.

`.gitattributes` marks the data, model and font files as binary. Without that, Git can take a file such as `surface.u16` for text and change its line endings.

## Make the card image again

1. Serve the repository and open `/projects/bonneville-lighthouses/?t=18.45&at=Antelope%20Island` in a 1440 x 900 window at a device pixel ratio of 2, with reduced motion on. Reduced motion keeps the beam still and the resolution full.
2. When the lighthouse shows, run this in the console. It hides the controls and moves the camera closer.

   ```js
   document.head.insertAdjacentHTML("beforeend", "<style>main > :not(canvas) { display: none !important; }</style>");
   const { cam, ctl } = lake;
   cam.position.sub(ctl.target).multiplyScalar(0.92).add(ctl.target);
   ctl.target.y += 0.004;
   cam.position.y -= 0.004;
   ctl.update();
   ```

3. Save a PNG screenshot as `shot.png`, 2880 x 1800, and run these commands from the repository root.

   ```sh
   ffmpeg -y -i shot.png -vf "scale=1440:900:flags=lanczos" -q:v 3 -pix_fmt yuvj420p assets/images/bonneville-lighthouses-card.jpg
   ffmpeg -y -i shot.png -vf "scale=1440:900:flags=lanczos" card.png
   for w in 480 960 1440; do cwebp -q 80 -resize $w 0 card.png -o assets/images/r/bonneville-lighthouses-card-$w.webp; done
   rm card.png
   ```

If the view changes, change the picture description too. It is in `index.html` twice, and once each in `3d/index.html` and `projects/index.html`.

## Not done

- The home page has no card for this scene. Its Lake Bonneville card links here.
- The files are in the repository, not in Cloudflare R2. The repository is already past the 1 GB that GitHub states for Pages.

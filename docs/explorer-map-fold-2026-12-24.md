# Folded maps in the 30-day explorer, December 24, 2026

The 30 posted maps used to stand as flat cards over a dark West, and a portal opened in a card to reach its scene. They now stand folded on a pale paper relief. A map unfolds, lies down and gives way to its 3D scene, and folds up again on the way back.

![Day 8 opens from the West into Great Salt Lake, and Day 27 rises from its sheet](screenshots/explorer-map-fold.jpg)

## How it works

- **Opening a map.** Press a map, or drag it open by hand. A drag that stops early lets it fold back. A press while a map is moving makes it move faster, and Escape folds it up before it reaches its scene.
- **The 10 maps without a scene.** They open to be read. "Fold it up" or Escape puts them back.
- **From one day to the next.** The next map opens on a table laid over the day you leave. The gates in Days 5, 6, 14 and 25 are folded maps that open from where they stand.
- **Reduced motion.** Maps open and close at once, and the West does not unfold at the start.
- **A scene that fails to load.** From the West, the map stays open to be read. From another scene, it folds up again and you stay in that scene. A message says which day did not open.

## The paper

`scripts/map-challenge-explorer/fold_paper.mjs` simulates one sheet as it opens and lies down. The creases are Koryo Miura's map fold. The result is `assets/paper.bin`, 0.43 MB, and every map plays it in its vertex shader (`web/paper.js`). Playing it adds no simulation in the browser, and it can run backward or follow a finger. `web/hub.js` holds the West, the folded maps and the camera over them.

## Prints that line up with their scenes

In 13 days the printed map lies where its scene is, so a lake or a river on the paper becomes the one in 3D. Day 27 has an exact fit, and its land rises from the sheet. The other 12 are fitted from places marked on both the print and the scene. The fits are in `PRINTS` in `web/explore.js`.

| Day | Largest miss, as a share of the sheet's height |
|---|---|
| 4, 5, 22, 24 | 0.3% |
| 10, 13, 28 | 0.8% |
| 1, 8, 20 | 2.1% |
| 26 | 2.8% |
| 25 | 5.9%, because the print is in perspective |

The other seven scenes (Days 3, 6, 11, 14, 17, 19 and 21) are not on their prints as a map seen from above, or they rearrange it. There the middle of the print goes to the middle of the first view.

## Speed

On a MacBook Pro at 1440 by 900, opening and closing ten of the days held 60 frames a second. The first time a day opens, one to three frames take 50 to 230 ms, mostly at the start, while the paper has barely moved. The page downloads `paper.bin` in addition to what it loaded before. The seven single-scene pages do not.

## Credits

The folding paper draws on two pieces from Day 1 of Codevember 2026, "Fold". Land that rises away from every crease comes from Adam Chernick (github.com/acher249/codevember-2026), and creases that are small bends come from Ulyanique (github.com/Ulyanique/codevember-2026-3). The lens in Days 6, 20 and 22 still uses the contour oval in `web/portal.js`, after Adam Chernick's portals.

## Not changed

The 62-second film on the projects page still shows the dark West and the portals.

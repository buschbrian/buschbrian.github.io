# Volcanoes and cards in Beneath Japan, December 22, 2026

This note records the decisions and checks behind the eruptions, the volcano cards and the longer earthquake cards in [Beneath Japan](/projects/beneath-japan/).

## Decisions

- **Two names where the list uses an old caldera.** The Smithsonian files Sakurajima under Aira and Usu under Toya. Six volcanoes get the familiar name first and the list name in parentheses. The familiar name also appears in the Smithsonian's own summary of each one.
- **Links, not pictures.** The card links to the Smithsonian page. Its photos have their own copyright, so none are copied here.
- **Smoke is a symbol.** Its height follows the volcanic explosivity index. It moves with the timeline and stands still when the timeline does, so a still map does not keep drawing.
- **Eruptions fade while the years play.** One month passes in about a tenth of a second, and many eruptions lasted a day.
- **No link between earthquakes and eruptions.** They share the timeline, and the notes say that the map does not connect them.
- **Distance to a plate is straight up or down,** to the nearest plate top in Slab2, rounded to 5 km. It is left out for smaller earthquakes at exactly 10, 33 or 35 km, which are default depths.
- **The panels keep their size.** Chapter text still fits above the longer card without scrolling at 1440 by 900. The card text went from 13 to 12.5 pixels, and the Tohoku, wave and Kumamoto chapters lost a few words. The number of people in the Kumamoto shaking is now only on the card.

## Results of the checks

| Check | Result |
|---|---|
| Volcanoes on the map | 98, of which 87 have a confirmed eruption in the last 11,700 years |
| Eruptions from 2000 through 2025 | 64 at 16 volcanoes, two of them still going in November 2026 |
| Start or end not known to the day | 10 of the 64 |
| Catalog places against the packed earthquakes | All 12,311 match in position, depth and magnitude |
| Places that are only a region | 1,788, and 5 more with no place |
| Depth assigned by an analyst | 138 of the 276 earthquakes of magnitude 6 or more. Another 47 have no depth type for the depth shown |
| Fault diagrams against the USGS nodal planes | All 240 agree. The lowest correlation is 0.94 |
| Frame time while the years play | Median 18 ms, the same as the page before this change |

## Data traps

- An eruption without an end date is not still going. Only the `>` mark on the end year says that. Reading a blank as "still going" gave 74 eruptions at 20 volcanoes.
- Where only the month or the year is known, the list gives the middle of it and an uncertainty in days. July 2 with 182 days means the year alone. The script drops the parts that are not known.
- Tenchozan is filed under dated eruptions, but its only eruption in the list is marked uncertain. Its card says so.
- Several volcanoes reached their highest rating more than once. The card says "the latest" for those.
- Older rows of the USGS catalog have lost the long vowels in town names, such as `?yama` for Ōyama. Newer rows repair about a third of them. The rest are in the script, checked against GeoNames by name and distance.
- Five well-known earthquakes have a title where the place should be. Their cards leave the place out.

## Rebuild

`prepare_cards.py` in `projects/beneath-japan/` takes the same working folder as the other scripts. It downloads the eruption list and the catalog tables if they are missing, and writes `volcanoes.json`, `places.json` and `places.bin`. It also reads the Smithsonian volcano list and the USGS event files that `prepare_layers.py` uses. The notes on the page repeat a few of these counts, so check them after a rebuild.

## Not done

- Firefox and Safari were not tested.
- The 30-second film on [the videos page](/projects/beneath-japan/videos/) is older and shows none of this. The overview was replaced later the same day and shows the eruptions. See [its note](beneath-japan-film-2026-12-22.md).

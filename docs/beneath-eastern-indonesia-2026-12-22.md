# Beneath Eastern Indonesia, December 22, 2026

This note records the decisions and checks behind [Beneath Eastern Indonesia](/projects/beneath-eastern-indonesia/). The page starts from the code of [Beneath Japan](/projects/beneath-japan/).

## Decisions

- **Why this area.** Slab2 has six slabs in the window. The Molucca Sea plate sinks east and west at once, and the Australian plate is bent around the Banda Sea. USGS describes the first as the only example of its kind.
- **One settings file.** `region.mjs` holds the window, floor, plates, colors and volcanic arcs. The page imports it and the Python scripts read the same text, so everything after `export default` has to stay plain JSON.
- **Any number of plates.** The Japan shader had one texture for each of two plates. Here each plate is a layer in one texture array, and the cut face loops over them. The rest of the page builds its plate list from `region.mjs`.
- **A deeper block.** The floor is at 700 km, because the Molucca Sea plate reaches 674 km in Slab2.
- **Packed terrain.** Heights are stored as the error of a guess from their neighbors, as in Lake Bonneville. The file is about 713 KB with gzip.
- **Plate names.** Slab2 names slabs after places. The names on the map follow USGS event summaries and Bird (2003). Slab2 calls the Molucca Sea slab Halmahera.
- **No tsunami.** The 2018 Palu tsunami is named in the text and is not modeled.
- **No casualty figures and US units first,** as in Beneath Japan.
- **UTC only.** The window covers several time zones, so the card has no local time.

## Results of the checks

| Check | Result |
|---|---|
| Earthquakes of magnitude 4.5 or more | 16,113 reviewed, 863 of them at 300 km or deeper |
| Earthquakes of magnitude 6 or more | 307, of which 238 have a ShakeMap, 132 have a PAGER estimate, 302 have a moment tensor and 14 have a usable fault model |
| Earthquakes below 70 km that are within 50 km of a slab top | 59% of 6,298 |
| Molucca Sea plate at 2.5° N | Crest 38 km down, 637 km in the west, 252 km in the east |
| Australian plate at 128° E | 334 km down at 5.8° S, and within 10 km of the surface at both ends |
| Direction of the ShakeMap grids | The coastline fits as read in 84 maps and upside down in none. The other 160 have too little coast to tell |
| Highest USGS intensity on land against the packed grid | Median 0.18 lower in the grid, at most 1.89 lower |
| Volcanoes | 50, with 73 eruptions at 19 of them from 2000 through 2025 |

## Data traps

- The catalog query also returns `nc21364840`, an unreviewed record of magnitude 3.4. `prepare.py` leaves it out.
- The published maximum intensity of `usp000f34b` and `us1000hzjp` is far below the USGS grid for the same earthquake (5.1 against 6.3, and 4.0 against 7.0). `prepare_events.py` uses the grid when it is more than 1 higher.
- Sources disagree about Palu. The catalog depth is 20 km and the fault model starts at 10 km. The patches of the fault model that slipped most span about 230 km, while USGS cites about 150 km from satellite images. The page uses 150 km.
- PAGER counts can rest on an older ShakeMap than the one USGS now prefers. For Palu the counts are from November 2018 and a map that peaked at 9.2, and the 2020 map on the page peaks at 8.4. In nine earthquakes PAGER counts people one class or more above the ShakeMap maximum.
- Fault models differ in length. The one for 2009 in West Papua, `usp000gs2d`, runs to 77 seconds, so the clock ends at 100, in `slip` in `region.mjs`.
- The Smithsonian dates Tambora's largest eruption from 1812, when it began. The peak was in April 1815, and the text gives both.
- Slab2 gives the Molucca Sea slab a constant thickness of 100 km.

## Rebuild

The scripts are in `scripts/beneath/`, and each one takes the page folder, `projects/beneath-eastern-indonesia`, as its first argument. DATA is a working folder outside the repository, SLAB2 is the unpacked Slab2 release and PB2002 holds the Bird (2003) GeoJSON files.

1. `fetch_sources.py PLACE DATA` downloads the catalog, volcano list, relief and event details.
2. `prepare.py PLACE DATA SLAB2`
3. `prepare_layers.py PLACE DATA SLAB2 PB2002`
4. `fetch_events.py PLACE DATA` and then `prepare_events.py PLACE DATA`
5. `prepare_cards.py PLACE DATA`

## Not done

- Beneath Japan has its own copy of the drawing code. This page and Beneath the Solomon Sea share the code in `assets/js/beneath/`, which started from `beneath-japan-volcanoes` at commit `f767c27`.
- The home page does not list this map.

# Faster loading for Grand Wash, the Narrows and the Wasatch, December 24, 2026

These scenes waited for all of their files before they showed anything. They now open on small files and load the rest while the visitor looks around.

## Time to the first 3D view

| Scene | Before | Now | First download, before | First download, now |
|---|---|---|---|---|
| Grand Wash, in the canyon | 37.2 s | 9.8 s | 26 MB | 2.9 MB |
| The Narrows, from above | 22.9 s | 3.6 s | 20 MB | 4 MB |
| The Narrows, start of the way down to the river | 22.9 s | 18.4 s | 20 MB | 18 MB |
| Wasatch avalanche paths, last file | 12.1 s | 8.0 s | 11.2 MB | 7.8 MB |

These are single runs against a local copy of the site, with the large files from the public bucket, in Chrome with a 412 by 915 phone screen, its "Fast 4G" setting and a processor slowed four times. For Grand Wash and the Narrows, the time starts at a tap two seconds after the page loaded. The Wasatch page has no start button, so its time starts when the page does. No real phone was tested.

## What changed

- **Grand Wash.** The ground, flood level and photo distances are packed as differences between neighbors and kept in `projects/grand-wash-flood/data/`. The ground beside the visitor, its shade and the flood level are exact copies. The distant ground is within 1 cm, and the photo distances are within 0.01 percent. The 20 rock, ground and air photos open from small copies, and the sharp ones replace them over about 20 seconds on this connection. The trailhead's plant list loads with the trailhead.
- **The Narrows.** The view from above opens on a rough copy of the canyon with 110,000 triangles, off by up to about 2 m. The way down to the river still waits for the full rock, and a line on the screen counts the megabytes. The view from above can be turned while it loads, and a place chosen then is where the way down ends.
- **Wasatch.** Phones use the half-size pictures that the page already had for older graphics chips. The sun view needs 3.8 MB more on a phone instead of 10.8 MB.
- **Code before the tap.** Grand Wash and the Narrows fetch their code once the page has loaded, unless the browser asks to save data.

Nothing in the bucket changed. `pack_first.py` in each `pipeline/` folder makes the small files.

## Limits

- Most of the 10 seconds left in Grand Wash is work on the phone, building the walls, stones and water, and not the download.
- The whole Narrows download is about 2 MB larger, because the rough copy and the small pictures come first. The Grand Wash canyon downloads about 10 MB less in all, because its grids are packed.
- Lake Bonneville was left alone. It already opens on small pictures, and its 10 MB of ground, shoreline and flood grids are packed.

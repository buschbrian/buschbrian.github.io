# Where Utah gets dark, December 21, 2026

This note records the decisions and checks behind [the 3D scene](/projects/where-utah-gets-dark/), [the story page](/notes/where-utah-gets-dark/), the print and the film.

## Decisions

- **Glow model.** The amount of glow comes from Duriscoe and others (2018), with a radius of 300 km. The input is a 12-month median of VIIRS night lights, July 2024 to June 2025. The Falchi 2016 atlas and the Lorenz maps are not used, because their terms do not fit this site.
- **No list of the darkest parks.** Below one tenth of the natural sky, only 45% of the test places are within a factor of two. The model cannot put those places in order.
- **No change over time.** The satellite does not see blue light well. A change to white LED lamps can look like a drop in light.
- **Town shares are modeled.** Each page that shows a share says so. No one has measured them.
- **What is illustration.** The height, shape and color of each glow are partly a choice. The scene, the print, the film and the story page all say this.
- **Places.** The 28 places follow the Utah Office of Tourism list. Each location was checked again. Two points on the 2024 map, North Fork Park and Steinaker, were about 7 km from the right location. The 2024 map is not changed.
- **Viewpoints near cliffs.** At Timpanogos Cave and Rainbow Bridge, cliffs hide about 90% of the glow. The scene faces open sky there and says that a short walk changes the view.
- **Photo checks that failed stay on the page.** The story page lists the frames that did not match and the frames that could not be used.
- **Film.** The film is silent. It was rendered at 3840 by 2160. The page plays a 1600 by 900 copy, and since December 22 the 4K file is kept outside the repository.

## Results of the checks

| Check | Result |
|---|---|
| Model against National Park Service nights, 95 places | 73% within a factor of two, typical ratio 0.81, correlation of logs 0.94 |
| The same check, 22 places below one tenth of the natural sky | 45% within a factor of two |
| Largest misses | Burr Trail, 0.01 modeled and 0.08 measured. Dead Horse Point, 0.11 modeled and 0.02 measured |
| Star positions in the scene against the ephem library | Within 0.008 degrees |
| Glow of Page, Arizona, from Sunrise Point | 141.7 degrees modeled, 142.0 degrees in the photo |
| Film | 2,280 frames, no black frame outside the opening and closing fades |

The 21 nights that the authors used to fit the model are not in the first two rows.

## Rebuild

The scripts are in `projects/where-utah-gets-dark/pipeline/`. They read and write a working folder outside the repository. Set `UTAH_DARK` to its path.

1. `lights.py`, `glow.py` and `validate.py` make the light data, the numbers for each place and the test against measurements.
2. `skyline.py` and `scene_data.py` make the files in `data/` for the scene.
3. `tone.py`, `relief.py`, `furniture.py` and `print.jsx` make the print in Illustrator.
4. `photo_check.py`, `find_camera.py`, `photo_skyline.py` and `compare_photos.py` check the photos. `figures.py` draws the two charts.
5. `film_data.py` and `film.js` make the film frames. The page that runs `film.js` and the small server that saves the frames stay in the working folder.

The print files and the full-quality film are too large for the repository. They are also in the working folder.

## Open items

- Confirm the terms of the night lights before this work goes public. The AWS registry page for World Bank Light Every Night links to CC BY 4.0, but the label on that link says ODbL. Both allow public use with credit, and the story page gives credit. ODbL also has share-alike terms for a database made from the data.
- The White Rim frames need the location of the campsite. The stars match, but the skyline did not show where the camera stood.
- Kodachrome Basin is on the 2024 map but not on the current list.

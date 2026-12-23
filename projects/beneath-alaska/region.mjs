// Everything that is particular to this place, apart from the chapters in story.mjs. The page and the
// scripts in /scripts/beneath/ both read this file, so all of it below has to stay plain JSON.
// The map is drawn in an equal-area projection, so its window is a rectangle in kilometers around
// 58.25 degrees north, 156 degrees west. Places below are plain longitude and latitude.
export default {
  "name": "Alaska",
  "window": [-171, -141, 51, 65.5],
  "projection": "laea",
  "least": 2.5,
  "floor": 330,
  "relief": 6,
  "years": [2000, 2026],
  "terrain": [763, 701],
  "texture": [3200, 2940],
  "breaks": [30, 60, 100, 150],
  "ramp": [0, 15, 45, 80, 125, 190],
  "plates": [
    { "key": "pacific", "name": "Pacific plate", "slabs": ["alu"], "color": "#3a93d0", "ocean": ["PA"], "oceanDepth": 40 }
  ],
  "arcs": {
    "Alaska Peninsula Volcanic Arc": ["alu"],
    "Aleutian Ridge Volcanic Arc": ["alu"]
  },
  "faults": "mp141/shapefiles/mp141-qflt-line-alaska.shp",
  "volcanoNames": {},
  "townNames": {},
  "countries": ["Alaska"],
  "history": ["official19381110201849000_35", "official19460401122901_30", "official19640328033616_30"],
  "featured": "ak002e435qpj",
  "earthquakes": {
    "official19640328033616_30": "1964 Great Alaska earthquake",
    "official19460401122901_30": "1946 Aleutian Islands earthquake",
    "official19381110201849000_35": "1938 Alaska Peninsula earthquake",
    "ak0219neiszm": "2021 Chignik earthquake",
    "ak002e435qpj": "2002 Denali Fault earthquake",
    "ak018fcnsk91": "2018 Anchorage earthquake",
    "us2000cmy3": "2018 Gulf of Alaska earthquake",
    "us7000asvb": "2020 Perryville earthquake",
    "us6000c9hg": "2020 Sand Point earthquake",
    "us7000kg30": "2023 Sand Point earthquake",
    "us7000qd1y": "2025 Sand Point earthquake",
    "ak01613v15nv": "2016 Iniskin earthquake"
  },
  "period": { "key": "denali", "year": 2002, "month": 11, "day": 3, "days": 31, "seconds": 20, "ticks": { "3": "3 Nov.", "10": "10 Nov.", "17": "17", "24": "24", "31": "1 Dec." } },
  "slip": { "shown": 120, "end": 200, "rate": 12 },
  "section": [-152, 60.2, 110],
  "view": { "out": 1290, "cutOff": 1080, "map": [1720, 1860], "cut": [1100, 2000], "opening": 1800 },
  "labels": {
    "sea": [["Gulf of Alaska", -145.8, 56.6], ["Bering Sea", -168.5, 58.3], ["Bristol Bay", -159.6, 57.7], ["Pacific Ocean", -156, 52.6]],
    "feature": [["Aleutian Trench", -155.5, 55.1], ["Denali", -151.0, 63.07]],
    "city": [["Anchorage", -149.9, 61.22], ["Fairbanks", -147.72, 64.84], ["Kodiak", -152.41, 57.79], ["Valdez", -146.35, 61.13], ["Sand Point", -160.5, 55.34], ["Unalaska", -166.53, 53.87], ["Bethel", -161.76, 60.79], ["Nome", -165.41, 64.5]],
    "land": [["Alaska Peninsula", -157.6, 56.75], ["Alaska Range", -147.0, 63.55]]
  },
  "plateLabels": [["pacific", "alu", -154, 59.5, 80]]
}

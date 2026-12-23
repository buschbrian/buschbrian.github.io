// Everything that is particular to this place, apart from the chapters in story.mjs. The page and the
// scripts in /scripts/beneath/ both read this file, so all of it below has to stay plain JSON.
// Longitudes count on past 180, so 185 is 175 degrees west.
export default {
  "name": "Tonga",
  "window": [176, 192, -26, -13],
  "floor": 800,
  "relief": 6,
  "years": [2000, 2026],
  "terrain": [729, 629],
  "texture": [3200, 2758],
  "plates": [
    { "key": "pacific", "name": "Pacific plate", "slabs": ["ker"], "color": "#3a93d0", "ocean": ["PA"], "oceanDepth": 40 }
  ],
  "arcs": {
    "Tofua Volcanic Arc": ["ker"],
    "Northern Kermadec Volcanic Arc": ["ker"]
  },
  "volcanoNames": {},
  "townNames": { "Ta`?, American Samoa": "Ta‘ū, American Samoa", "Ta": "Ta‘ū, American Samoa" },
  "countries": ["Tonga", "Fiji", "Samoa", "American Samoa", "Wallis and Futuna"],
  "featured": "us1000gcii",
  "earthquakes": {
    "us1000gcii": "2018 Fiji earthquake",
    "usp000h1ys": "2009 Samoa earthquake",
    "usp000eg5g": "2006 Tonga earthquake",
    "us2000h9e2": "Fiji, 18 days after the largest",
    "usp000ba6g": "Deep earthquake south of Fiji",
    "usp000ba6m": "South of Fiji, seven minutes later",
    "usp000fbdp": "The deepest earthquake on this map"
  },
  "period": { "key": "fiji", "year": 2018, "month": 8, "day": 19, "days": 31, "seconds": 20, "ticks": { "19": "19 Aug.", "26": "26 Aug.", "33": "2 Sept.", "40": "9", "47": "16" } },
  "slip": { "shown": 30, "end": 100, "rate": 5 },
  "section": [182, -20, 90],
  "view": { "out": 1250, "cutOff": 1040, "map": [1540, 1830], "cut": [1300, 2100], "opening": 1700 },
  "labels": {
    "sea": [["South Fiji Basin", 177.6, -24.6], ["Lau Basin", 183.6, -18.9], ["Pacific Ocean", 189.4, -20.5], ["Koro Sea", 180.1, -18.2]],
    "feature": [["Tonga Trench", 187.0, -20.6], ["Horizon Deep", 185.25, -23.27]],
    "city": [["Suva", 178.44, -18.14], ["Nuku‘alofa", 184.8, -21.14], ["Neiafu", 186.02, -18.65], ["Apia", 188.24, -13.83], ["Pago Pago", 189.3, -14.28]],
    "land": [["Viti Levu", 177.9, -17.7], ["Vanua Levu", 179.3, -16.6]]
  },
  "plateLabels": [["pacific", "ker", 182.6, -21.5, 250]]
}

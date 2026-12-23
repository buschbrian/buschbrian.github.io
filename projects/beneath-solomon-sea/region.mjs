// Everything that is particular to this place, apart from the chapters in story.mjs. The page and the
// scripts in /scripts/beneath/ both read this file, so all of it below has to stay plain JSON.
export default {
  "name": "Solomon Sea",
  "window": [144, 163, -12, -2],
  "floor": 700,
  "relief": 6,
  "years": [2000, 2026],
  "terrain": [910, 483],
  "texture": [3200, 1697],
  "plates": [
    { "key": "solomon", "name": "Solomon Sea slab", "slabs": ["sol"], "color": "#3fae8e", "ocean": ["SS", "WL", "AU"], "oceanDepth": 40 }
  ],
  "solid": { "slab": "sol", "seam": 100 },
  "arcs": {
    "Bismarck Volcanic Arc": ["sol"],
    "Bougainville Volcanic Arc": ["sol"]
  },
  "volcanoNames": {},
  "countries": ["Papua New Guinea", "Solomon Islands"],
  "featured": "usp000f83m",
  "earthquakes": {
    "usp000a3qq": "2000 New Ireland earthquake",
    "usp000a3sp": "Solomon Sea, 3 hours after the New Ireland earthquake",
    "usp000a45f": "South of New Britain, a day and a half later",
    "usp000f83m": "2007 Solomon Islands earthquake",
    "us200081v8": "Inside the slab, east of New Britain",
    "us10007uph": "2017 Bougainville earthquake"
  },
  "period": { "key": "2007", "year": 2007, "month": 4, "day": 1, "days": 31, "seconds": 20, "ticks": { "1": "1 Apr.", "8": "8 Apr.", "15": "15", "22": "22", "29": "29" } },
  "slip": { "shown": 95, "end": 100, "rate": 13 },
  "section": [152, -5, 0],
  "view": { "out": 1300, "cutOff": 1040, "map": [1500, 2300], "cut": [1420, 2450], "opening": 1500 },
  "labels": {
    "sea": [["Solomon Sea", 152.6, -8.0], ["Bismarck Sea", 148.8, -3.7], ["Pacific Ocean", 158.0, -4.4], ["Coral Sea", 154.6, -11.3]],
    "feature": [["New Britain Trench", 151.6, -6.6], ["Woodlark Basin", 154.8, -9.9]],
    "city": [["Lae", 147.0, -6.73], ["Madang", 145.79, -5.22], ["Rabaul", 152.16, -4.2], ["Kimbe", 150.14, -5.55], ["Arawa", 155.57, -6.23], ["Gizo", 156.84, -8.1], ["Honiara", 159.96, -9.43], ["Kirakira", 161.92, -10.45], ["Port Moresby", 147.18, -9.44], ["Lorengau", 147.27, -2.02]],
    "land": [["New Britain", 151.0, -5.7], ["New Ireland", 152.3, -3.4], ["Bougainville", 155.2, -6.1], ["New Guinea", 145.6, -7.2], ["Guadalcanal", 160.2, -9.65]]
  },
  "plateLabels": [["solomon", "sol", 150.5, -5.0, 200]]
}

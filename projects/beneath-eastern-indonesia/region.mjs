// Everything that is particular to this place, apart from the chapters in story.mjs. The page and the
// scripts in /scripts/beneath/ both read this file, so all of it below has to stay plain JSON.
export default {
  "name": "Eastern Indonesia",
  "window": [117, 134, -12, 7],
  "floor": 700,
  "relief": 6,
  "years": [2000, 2026],
  "terrain": [820, 921],
  "texture": [2800, 3144],
  "plates": [
    { "key": "molucca", "name": "Molucca Sea plate", "slabs": ["hal"], "color": "#3a93d0", "ocean": null },
    { "key": "australia", "name": "Australian plate", "slabs": ["sum"], "color": "#3fae8e", "ocean": ["AU"] },
    { "key": "philippine", "name": "Philippine Sea plate", "slabs": ["phi"], "color": "#8b7fe0", "ocean": ["PS"] },
    { "key": "celebes", "name": "Celebes Sea floor", "slabs": ["sul", "cot"], "color": "#a3ad4e", "ocean": null },
    { "key": "guinea", "name": "New Guinea slab", "slabs": ["png"], "color": "#8fa3b5", "ocean": null }
  ],
  "arcs": {
    "Halmahera Volcanic Arc": ["hal"],
    "Sangihe Volcanic Arc": ["hal"],
    "Sunda Volcanic Arc": ["sum"],
    "Inner Banda Volcanic Arc": ["sum"]
  },
  "volcanoNames": {
    "Colo": ["Una Una", "Una Una"],
    "Kie Besi": ["Makian", "Makian"],
    "Kie Matubu": ["Tidore", "Tidore"],
    "Paluweh": ["Rokatenda", "Rokatenda"],
    "Tara, Batu": ["Batu Tara", "Batu Tara"],
    "Sano, Wai": ["Wai Sano", "Wai Sano"]
  },
  "countries": ["Indonesia"],
  "featured": "us1000h3p4",
  "earthquakes": {
    "us1000h3p4": "2018 Palu earthquake",
    "usp000hgmh": "Deep earthquake under the Moro Gulf",
    "usp000hgmd": "Moro Gulf, 43 minutes before the largest",
    "usp000hgmq": "Moro Gulf, 24 minutes after the largest",
    "us7000j36j": "Banda Sea, near Tanimbar",
    "us6000gc2a": "2021 Flores Sea earthquake",
    "usp000gs2d": "2009 West Papua earthquake",
    "us60006bjl": "Molucca Sea"
  },
  "period": { "key": "palu", "year": 2018, "month": 9, "day": 27, "days": 31, "seconds": 20, "ticks": { "27": "27 Sept.", "34": "4 Oct.", "41": "11", "48": "18", "55": "25" } },
  "slip": { "shown": 45, "end": 100, "rate": 7 },
  "section": [126, 2, 90],
  "view": { "out": 1450, "cutOff": 1040, "map": [2220, 2060], "cut": [1420, 2450], "opening": 2000 },
  "labels": {
    "sea": [["Celebes Sea", 122.0, 3.6], ["Banda Sea", 126.6, -5.6], ["Flores Sea", 120.6, -7.4], ["Timor Sea", 126.2, -11.0], ["Pacific Ocean", 131.8, 4.0], ["Makassar Strait", 118.2, -1.9], ["Molucca Sea", 126.0, 0.3], ["Indian Ocean", 118.8, -11.2]],
    "feature": [["Philippine Trench", 127.5, 6.2], ["Timor Trough", 128.9, -9.3], ["Seram Trough", 130.6, -2.6], ["Weber Deep", 131.2, -5.9]],
    "city": [["Palu", 119.87, -0.9], ["Makassar", 119.42, -5.14], ["Manado", 124.84, 1.49], ["Ternate", 127.38, 0.79], ["Ambon", 128.18, -3.70], ["Dili", 125.57, -8.56], ["General Santos", 125.17, 6.11], ["Sorong", 131.25, -0.88], ["Kupang", 123.6, -10.17], ["Kendari", 122.51, -3.98]],
    "land": [["Sulawesi", 121.0, -2.4], ["Halmahera", 128.15, 0.75], ["Seram", 129.4, -3.1], ["Timor", 124.7, -9.4], ["Flores", 121.3, -8.65]]
  },
  "plateLabels": [["molucca", "hal", 122.4, 3.4, 300], ["australia", "sum", 125.4, -6.3, 250], ["philippine", "phi", 127.6, 4.6, 80], ["celebes", "sul", 121.2, 0.2, 100], ["celebes", "cot", 124.6, 6.2, 80]]
}

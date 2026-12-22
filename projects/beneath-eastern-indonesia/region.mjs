// Everything that is particular to this place. The page and the prepare scripts both read this file,
// so everything after the first line of code has to stay plain JSON.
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
    { "key": "australia", "name": "Australian plate", "slabs": ["sum"], "color": "#3fae8e", "ocean": "AU" },
    { "key": "philippine", "name": "Philippine Sea plate", "slabs": ["phi"], "color": "#8b7fe0", "ocean": "PS" },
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
  }
}

// Where the buttons go, and what the page says there. x and y are meters east and south of the viewpoint.
// turn is the compass bearing of the view, dist the distance to the place in meters and hour the time of day it starts with.
export const SHEETS = [
  { id: "east", name: "East", turn: 125, hour: 16, text: "The first sheet looks east and south, past Shiva Temple, with the San Francisco Peaks at its right edge. The Smithsonian Libraries take the two small figures on the ledge for Holmes at work and Dutton beside him." },
  { id: "south", name: "South", turn: 205, hour: 10.5, text: "The second sheet looks across the river to the South Rim. The long wall on the right, with its arched hollows, is the Redwall Limestone." },
  { id: "west", name: "West", turn: 298, hour: 14, text: "The third sheet looks down the canyon. The low mountains on the skyline are about 50 miles away, near Mount Trumbull." }
];

export const PLACES = [
  { id: "shiva", name: "Shiva Temple", hour: 15.5, at: "Shiva Temple", view: { turn: 96, pitch: -13, dist: 4600, up: -260 }, text: "A flat-topped piece of the rim, cut off from the plateau and more than five miles from the point. The same layers run through it, a little higher than they are here." },
  { id: "isis", name: "Isis Temple", hour: 15.5, at: "Isis Temple", view: { turn: 118, pitch: -12, dist: 3300, up: -260 }, text: "On the first sheet this temple stands behind the nearer buttes. It is the summit that fits worst: Holmes drew it almost two degrees to the left of its true direction." },
  { id: "redwall", name: "Redwall", hour: 10, spot: [-1500, 2700], view: { turn: 292, pitch: -12, dist: 2600, up: 0 }, text: "The Redwall Limestone makes the tallest single cliff here, roughly 500 to 600 feet high. The gray rock is stained red by the layers above it." },
  { id: "river", name: "The river", hour: 13.5, spot: [-300, 6900], view: { turn: 116, pitch: -15, dist: 2700, up: 60 }, text: "The Colorado River runs about 5,000 feet below the point, in a gorge of much older rock. From the point only a short stretch of it shows, to the south." },
  { id: "huethawali", name: "Mount Huethawali", hour: 10, at: "Mount Huethawali", view: { turn: 262, pitch: -12, dist: 3200, up: -140 }, text: "The small peak on the platform across the river is on the third sheet, left of the center. It still has a layer of the pale Coconino Sandstone near its top." },
  { id: "above", name: "From above", hour: 15.5, spot: [600, 4600], view: { turn: 168, pitch: -31, dist: 11500, up: 0 }, text: "The view from high over the Kaibab Plateau. Point Sublime is the end of the long finger of rim near the bottom." }
];

export const LABELS = [
  { name: "Shiva Temple" }, { name: "Isis Temple" }, { name: "Osiris Temple" }, { name: "Confucius Temple" }, { name: "Mencius Temple" }, { name: "Dragon Head" }, { name: "Humphreys Peak", reach: 120000 }, { name: "Kendrick Peak", reach: 120000 },
  { name: "Bill Williams Mountain", reach: 120000 }, { name: "Mount Trumbull", reach: 120000 }, { name: "Mount Floyd", reach: 120000 }, { name: "Marsh Butte" }, { name: "Geikie Peak" }, { name: "Pollux Temple" }, { name: "Castor Temple" }, { name: "Scorpion Ridge" },
  { name: "Sagittarius Ridge" }, { name: "Mount Huethawali" }, { name: "Fossil Mountain" }, { name: "Fan Island" }, { name: "Steamboat Mountain" }, { name: "Havasupai Point" }, { name: "Point Sublime", spot: [0, -40], reach: 14000 }
];

// Where the buttons go, and what the page says there. x and y are meters east and south of the viewpoint.
// turn is the compass bearing of the view and dist the distance to the place in meters.
export const PLACES = [
  { id: "crest", name: "Holmes’s view", text: "W. H. Holmes drew this view from a ridge south of the Virgin River for an atlas published in 1882. This version is drawn live from lidar and elevation data, so you can turn around in it or fly into it." },
  { id: "butte", name: "Smithsonian Butte", at: "Smithsonian Butte", view: { turn: -66, pitch: -7, dist: 1750, up: -110 }, text: "The spire at the left edge of the plate is less than two miles from where Holmes worked. The dots on its lower slopes are junipers and pinyons, each one placed where lidar found it." },
  { id: "temple", name: "West Temple", at: "The West Temple", view: { turn: -28, pitch: -8, dist: 5600, up: -330 }, text: "Holmes’s caption starts here, with “the western temple” at the center of the picture. It is more than eight miles from his ridge, and he still drew its ledges in the right order." },
  { id: "canyon", name: "Zion Canyon", spot: [7200, -13600], view: { turn: 24, pitch: -13, dist: 4600, up: 160 }, text: "On the plate this is a gap to the right of the West Temple, which the caption calls “the Mukuntuweap Fork or Little Zion Valley.” The river is the North Fork of the Virgin." },
  { id: "crags", name: "Eagle Crags", at: "Eagle Crags", view: { turn: 78, pitch: -11, dist: 2700, up: -120 }, text: "These towers stand between the ridge and the mouth of the canyon, a little over three miles out. From Holmes’s spot they sit low against the cliffs behind them." },
  { id: "above", name: "From above", spot: [2600, -8200], view: { turn: 10, pitch: -21, dist: 15500, up: 0 }, text: "The view from high over the ridge. The plate could only show what faces the crest. Here the same pen draws the back sides too." }
];

export const LABELS = [
  { name: "Smithsonian Butte" }, { name: "West Temple", at: "The West Temple", old: "“the western temple”" }, { name: "East Temple", at: "The East Temple", old: "“the eastern temple”" },
  { name: "Zion Canyon", spot: [8300, -15300], old: "“Little Zion Valley”", up: 10 }, { name: "Eagle Crags" }, { name: "The Watchman", reach: 9000 }, { name: "Bridge Mountain", reach: 9000 },
  { name: "Mount Kinesava", reach: 9000 }, { name: "Altar of Sacrifice", reach: 8000 }, { name: "Johnson Mountain", reach: 9000 }, { name: "Springdale", reach: 12000 }, { name: "Rockville", reach: 12000 }, { name: "Grafton", reach: 9000 },
  { name: "The Great White Throne", reach: 9000 }, { name: "Angels Landing", reach: 9000 }, { name: "Canaan Mountain", reach: 9000 }
];

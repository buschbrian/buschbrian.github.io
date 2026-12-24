// The words and the pace of the walk. Distances are in meters from the trailhead, and bearings are in degrees from north.
export const STOPS = [["Trailhead", 0], ["Window to the west", 545, "Window"], ["The rim", 769.5, "Rim"]];
export const TEXTS = [
  [0, "The trail starts by the east end of the Zion-Mount Carmel Tunnel. Rock hides almost everything."],
  [195, "The walls close in. At the tightest place, less than a hundredth of the view at the rim is in sight."],
  [300, "The trail follows the rock, still with very little in view."],
  [505, "A gap opens a window to the west, toward the West Temple and the Sundial."],
  [707, "The rock closes in again, just before the end."],
  [754, "The canyon opens below. Nearly half of all the ground seen on the walk comes into view in these last 50 feet."],
];
export const LOOKS = [
  { from: 520, to: 570, bearing: 268, tilt: 1 },
  { from: 757, to: 900, bearing: 264, tilt: -7 },
];
export const pace = (s) => s > 750 ? 3 : 12;

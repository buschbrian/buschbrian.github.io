// Rock colors, places and words. Colors follow the real rock where it helps, and keep neighbors apart.
export const ROCK = [
  ["Permian rocks", "b9a797", "sandstone and limestone, the oldest rock on the map"],
  ["Moenkopi", "a3583d", "brown tidal mud and sand"],
  ["Chinle", "8f7a92", "river mud and ash, with petrified wood"],
  ["Wingate", "cf6f42", "old dunes that now stand as red cliffs"],
  ["Kayenta", "9f4a4a", "river sandstone in ledges"],
  ["Navajo", "f3d68f", "pale dunes from a great desert"],
  ["Carmel", "c9916f", "limestone, mud and gypsum of a shallow sea"],
  ["Entrada", "dd8350", "soft red sandstone and silt, the rock of Goblin Valley"],
  ["Curtis and Summerville", "a5a883", "green sea sand under thin brown beds"],
  ["Morrison", "9db7ad", "river sand and colored mud, known for dinosaurs"],
  ["Cedar Mountain and Dakota", "c3b04f", "conglomerate, mud and sandstone"],
  ["Lower Mancos and Ferron", "8b98a3", "sea mud with a wedge of delta sand"],
  ["Upper Mancos", "66788a", "gray mud from an inland sea"],
  ["Mesaverde", "d9a86c", "sandstone and coal of the plateau cliffs"],
  ["North Horn and Flagstaff", "c9a9a3", "river and lake beds, the youngest layers here"],
  ["Loose sand and gravel", "ebe7dd", "a thin cover over the rock"],
  ["Dikes and sills", "40363a", "dark rock that rose as magma"],
  ["Water", "7fa3b0", ""],
];
export const RAMP = "f0e1c2 ecd6b1 e6c799 dfb487 d2a57c c2997d b49883 a99e8c a3a695 b2b6a7 c3c6bb";

// x runs east and y south, in meters from the northwest corner. turn is the direction the camera looks.
export const PLACES = [
  { id: "swell", name: "The Swell", title: "San Rafael Swell",
    text: "The Swell is a dome of rock with its top worn away. The layers rise from every side toward the middle, and the oldest ones show where the most is gone." },
  { id: "reef", name: "The Reef", title: "San Rafael Reef", x: 77200, y: 44500, view: { turn: -48, pitch: 21, dist: 13 },
    text: "On the east side the layers bend sharply down into the desert. The hard sandstones tilt steeply here, and in one place geologists measured beds tipped past vertical." },
  { id: "temple", name: "Temple Mountain", title: "Temple Mountain", x: 57700, y: 65400, view: { turn: 12, pitch: 24, dist: 9.5 },
    text: "A block of Wingate Sandstone left standing inside the Reef. The same red rock once ran unbroken over the middle of the Swell." },
  { id: "goblin", name: "Goblin Valley", title: "Goblin Valley", x: 56300, y: 79300, view: { turn: -8, pitch: 25, dist: 10 },
    text: "Goblin Valley sits outside the Reef, where younger rock is still in place. The goblins are Entrada Sandstone. On the crest of the Swell that layer is gone." },
  { id: "wedge", name: "The Wedge", title: "The Wedge", x: 53400, y: 19000, view: { turn: 24, pitch: 26, dist: 11 },
    text: "The San Rafael River has cut the Little Grand Canyon through the north end of the dome, from Carmel beds on the rim down into the Chinle." },
  { id: "sinbad", name: "Head of Sinbad", title: "Head of Sinbad", x: 48000, y: 47800, view: { turn: 20, pitch: 25, dist: 12 },
    text: "Close to the top of the dome. Sandstone hills capped with Wingate stand on a floor of older, softer rock, and about 6,000 feet of layers are missing overhead." },
  { id: "molen", name: "Molen Reef", title: "Molen Reef", x: 17900, y: 43000, view: { turn: -62, pitch: 23, dist: 12 },
    text: "On the west side the dome slopes away gently. Each hard layer makes a long ridge with a cliff toward the Swell, and the Ferron Sandstone makes this one." },
];
export const LABELS = [
  ["Castle Dale", 28400, 7400, "town"], ["Ferron", 18560, 20500, "town"],
  ["Head of Sinbad", 47994, 47794, "peak", "7,129 ft"], ["Temple Mountain", 57594, 65331, "peak", "6,759 ft"], ["Mexican Mountain", 75844, 30019, "peak", "6,389 ft"],
  ["San Rafael Reef", 74900, 52500, "area"], ["Molen Reef", 17544, 43394, "area"], ["The Wedge", 52531, 15781, "area"], ["Goblin Valley", 55932, 80190, "area"],
];

export function story(time) {
  if (time < 1) return ["Laid down", "About 250 to 80 million years ago", "Dunes, rivers, tidal flats and seas leave one nearly level layer on top of another."];
  if (time < 2) return ["Bent", "Between about 80 and 55 million years ago", "Squeezing deep in the crust pushes the layers up into a lopsided dome, steep on the east side."];
  if (time < 3) return ["Worn away", "During and after the bending", "Water takes the top of the dome first, so older rock shows in rings around the middle."];
  return ["Today", "", ""];
}

// Map positions are UTM meters: zone 12 for Lake Powell and zone 11 for Lake Mead.
export const LOOKS = {
  both: { wide: [0, 52], tall: [0, 58] },
  powell: { wide: [-32, 42], tall: [52, 48] },
  mead: { wide: [4, 42], tall: [78, 48] }
};
export const LAKES = {
  mead: { name: "Lake Mead", short: "Mead", label: ["Lake Mead", 735000, 3990000, "lake"] },
  powell: { name: "Lake Powell", short: "Powell", label: ["Lake Powell", 497000, 4128000, "lake"] }
};
// More names than the western reservoirs scene has. From the USGS names database.
export const MORE = {
  mead: [["Pearce Ferry", 769950, 4001059, "town"], ["South Cove", 761289, 3997764, "town"], ["Callville Bay", 706398, 4001792, "water"], ["Overton", 728538, 4047244, "town"]],
  powell: [["Lone Rock", 452370, 4098057, "town"], ["Castle Rock", 459462, 4096689, "range"], ["Halls Crossing", 525391, 4145598, "town"], ["Dirty Devil River", 553424, 4193973, "water"]]
};
// slope: a path from low ground to high ground, where the page writes the year of each line.
// Its points are shares of the close-up from the left and from the top.
// middle: how far to move the view from the center of the close-up, in km.
export const CLOSE = {
  wahweap: { name: "Wahweap Bay", look: { turn: -28, pitch: 40, dist: 27 }, middle: [-.4, -.4], slope: [[0.188, 0.234], [0.133, 0.195], [0.078, 0.148], [0.016, 0.094]],
    text: "The wide bay above Glen Canyon Dam. The low ground around Castle Rock joins two arms of the lake only when the water is high." },
  bullfrog: { name: "Bullfrog", look: { turn: 24, pitch: 38, dist: 25 }, middle: [-1.6, -1.6], slope: [[0.375, 0.320], [0.300, 0.170], [0.191, 0.009]],
    text: "Two long bays with gentle slopes, so a small drop in the lake bares a lot of ground." },
  hite: { name: "Hite", look: { turn: 10, pitch: 40, dist: 25 }, middle: [.4, -.6], slope: [[0.269, 0.653], [0.312, 0.617], [0.391, 0.602], [0.469, 0.620], [0.503, 0.487], [0.594, 0.352], [0.633, 0.234], [0.675, 0.094]],
    text: "The upper end of Lake Powell. The lake has pulled back down the canyon and left a flat floor of mud and sand." },
  boulder: { name: "Boulder Basin", look: { turn: -14, pitch: 38, dist: 26 }, middle: [.7, 1.1], slope: [[0.602, 0.734], [0.497, 0.722], [0.419, 0.700]],
    text: "The part of Lake Mead nearest Las Vegas, behind Hoover Dam." },
  overton: { name: "St. Thomas", look: { turn: 8, pitch: 38, dist: 26 }, middle: [0, -.6], slope: [[0.509, 0.841], [0.594, 0.625], [0.606, 0.469], [0.609, 0.383], [0.516, 0.312], [0.391, 0.188], [0.188, 0.013]],
    text: "The north end of the Overton Arm. The town of St. Thomas stood here until the lake covered it in 1938. Its site is dry again." },
  pearce: { name: "Pearce Ferry", look: { turn: -24, pitch: 40, dist: 26 }, middle: [.6, -1], slope: [[0.184, 0.352], [0.198, 0.302], [0.184, 0.258], [0.148, 0.219]],
    text: "Where the Colorado River leaves the Grand Canyon. The lake once reached far into the canyon at the upper right." }
};

// The guided tour. Each step runs from one day to another. The numbers come from the daily record,
// and tests/two-lakes.test.mjs checks them.
export const STEPS = [
  { view: "mead", days: ["1935-02-02", "1941-07-30"], seconds: 9, title: "A new lake, 1935 to 1941",
    text: "The record starts as Lake Mead begins to fill behind Hoover Dam. In six and a half years the water rises 550 feet." },
  { view: "both", days: ["1963-03-01", "1965-01-15"], seconds: 9, title: "A second lake upstream",
    text: "Lake Powell starts to fill in 1963 and holds back the river. Lake Mead drops more than 100 feet by the end of 1964." },
  { view: "both", days: ["1965-01-15", "1983-07-24"], seconds: 9, title: "Both lakes at their highest",
    text: "It takes until 1983. The two lakes peak ten days apart that July, and neither has been as high since." },
  { view: "powell", close: "bullfrog", days: ["1999-07-01", "2005-04-08"], seconds: 9, title: "1999 to 2005",
    text: "Lake Powell falls 139 feet between July 1999 and April 2005. Each line on the ground is the highest shore of a year that the lake has not come back to." },
  { view: "mead", close: "overton", days: ["2000-01-01", "2026-10-22"], seconds: 11, title: "The north end of Lake Mead",
    text: "The water reached the townsite of St. Thomas in June 1938. As the Overton Arm drains from the top down, most of the site comes out of the lake for good in 2003." },
  { view: "both", days: ["2023-04-13", "2026-10-31"], seconds: 9, title: "New lows in 2026",
    text: "A wet 2023 lifts both lakes, but not for long. In fall 2026 Lake Mead is at its lowest since April 1937, and Lake Powell at its lowest since May 1968." }
];

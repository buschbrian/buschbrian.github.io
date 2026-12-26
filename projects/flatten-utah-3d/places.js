// The steps between the ground and the paper, in the colors of the Day 22 posters: teal where a mapped mile is short, brown where it is long.
export const CLASSES = ["0b4a45", "2c7a70", "4d9f94", "8cc0b6", "e6dcc8", "dcb888", "c18b45", "95602a", "573611"];
export const KEY = ["−4", "−2", "−1", "−½", "+½", "+1", "+2", "+4"];

export const SYSTEMS = {
  utm: { count: 1, sheets: "sheet", name: "UTM zone 12N", year: "Worldwide grid",
    text: "One sheet covers all of Utah and much of its neighbors. It runs far below the mountains in the middle and comes out above the desert in the west." },
  spc83: { count: 3, sheets: "sheets", name: "State Plane 1983", year: "In use now",
    text: "Three narrower sheets, one for each group of counties. They bend much less, but they were made for sea level, and Utah is a mile up." },
  state: { count: 1, sheets: "sheet", name: "2022 statewide zone", year: "Draft",
    text: "One sheet again, now raised so that it runs through the land and not under it. Half of Utah is within a foot per mile." },
  regional: { count: 11, sheets: "sheets", name: "2022 regional zones", year: "Draft",
    text: "Eleven sheets, each set near the height of its own basins and ranges. Only the high peaks and the deep canyons stand far from the paper." },
  local: { count: 79, sheets: "sheets", name: "2022 low-distortion zones", year: "Draft",
    text: "Small sheets for particular places, most of them named for a highway. Many of them lean, so the paper climbs with the land. Select one to see it up close." }
};
export const KIND = { TM: "Transverse Mercator", LC1: "Lambert conformal conic", OMC: "Oblique Mercator" };
export const BOULDER = "SR12 Boulder-Roundup Flat Summit";

// The names in the state's data run words and numbers together. These read as roads and places.
export const readable = name => name.replaceAll("-", "–").replace(/\b(SR|US)(\d+)/g, "$1-$2").replace("Interstate ", "I-").replace(/\bJct\b/g, "Junction");

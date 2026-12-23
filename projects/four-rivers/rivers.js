// What the page says about each river, its colors from the Day 26 posters, and the opening view.
// Colors run from the river (first) to 30 feet above it (last), in even steps of the key.
// Towns are meters east and south of the northwest corner. Turn is the compass direction the camera faces.
export const rivers = {
  sevier: {
    name: "Sevier River", where: "Leamington to past Lynndyl, Utah", poster: "sevier-river-relative-elevation-4x5",
    text: "The Sevier comes out of its canyon near Leamington and turns toward Delta. Its old bends and the leveled fields beside it sit only a few feet above the water. All of this ground was once under Lake Bonneville.",
    link: ["/projects/lake-bonneville/", "See Lake Bonneville in 3D"],
    ramp: "e4e5a9 e7c38a e89f6d e67a57 dc5754 c53e62 a6316e 862674 671c75 491070 290e57 0e0b2a 000002",
    towns: [["Leamington", 14741, 2917], ["Lynndyl", 6462, 4116]], turn: 28, pitch: 40
  },
  musselshell: {
    name: "Musselshell River", where: "Below Mosby, Montana", poster: "musselshell-river-relative-elevation",
    text: "The Musselshell folds about 27 miles of river into 11 straight ones. Cut-off loops line both sides of the channel, and the land between them steps down as the river moves across its valley.",
    ramp: "eaeac6 dde5ad ccdea2 b5d5a5 8ac4a9 61b5ae 3ba6b2 2590b1 1b76a9 1e579a 1f3e8e 192977 091c55",
    towns: [], turn: 338, pitch: 35
  },
  sacramento: {
    name: "Sacramento River", where: "Below Hamilton City, California", poster: "sacramento-river-relative-elevation",
    text: "The Sacramento falls just 37 feet in 20 miles here. The pale loops beside it are places the river has been, and the braid of small channels to the east is almost as low as the river itself.",
    ramp: "d5e7e6 b0d2d4 8cbfc6 6fadbe 5897b6 4785af 3b6fa7 38599c 38468b 33346c 27254c 16162e 040513",
    towns: [["Ord Bend", 2400, 12341]], turn: 340, pitch: 38
  },
  snake: {
    name: "Little Snake River", where: "Near Baggs, Wyoming, and along the Colorado line", poster: "little-snake-river-relative-elevation",
    text: "The Little Snake is the steepest of the four and falls 193 feet in 30 miles. Because it drops so fast, an ordinary elevation map hides nearly all of its old channels.",
    ramp: "cde644 cccc36 c6b329 c19b20 ba8618 b16f11 a75b10 994714 8a3719 77291f 602021 481a1d 301116",
    towns: [["Baggs", 16046, 2390]], turn: 12, pitch: 38
  }
};

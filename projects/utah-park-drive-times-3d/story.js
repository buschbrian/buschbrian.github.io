// The guided story: six views, about 45 seconds. Shares come from the posted figures, so the words can't drift from them.
import { percent } from "./words.js";

export function beats(land) {
  const at = m => percent(land.share(m)[4]);
  return [
    { seconds: 7, hours: false, minutes: 0, view: "all", text: "Utah’s five national parks are in the south and east of the state, and most Utahns live in the north, along the Wasatch Front." },
    { seconds: 8, hours: true, minutes: 0, view: "all", text: "Here driving time replaces elevation. The higher the land stands, the longer it takes to reach the farthest of the five parks. Each step up is 15 minutes." },
    { seconds: 9, hours: true, minutes: 195, sweep: 6, view: "all", text: "As the clock runs, land turns yellow where all five parks are in reach. The first places are between Richfield and Salina, at 2 h 45 min." },
    { seconds: 8, hours: true, minutes: 240, sweep: 3, view: "front", text: `At 4 h, ${at(240)} of Utahns can reach all five. The yellow covers most of Utah Valley, around Provo, and stops short of the Salt Lake Valley.` },
    { seconds: 8, hours: true, minutes: 270, sweep: 2.5, view: "front", text: `By 4 h 30 min it is ${at(270)}. The yellow has climbed two more steps and covers Salt Lake City and most of its valley.` },
    { seconds: 5, hours: true, minutes: 270, view: "all", text: "Change the drive time, pick one park, or find a town to see its five drives." }
  ];
}

// Runs the beats on a timer, or one at a time with next() when still() is true. act(beat, i) shows one, done() ends it.
export function player(list, { act, done, still = () => false, later = setTimeout, cancel = clearTimeout }) {
  let i = -1, timer = 0;
  const show = n => {
    cancel(timer);
    if (n >= list.length) { i = -1; return done(true); }
    i = n;
    act(list[n], n);
    if (!still()) timer = later(() => show(n + 1), list[n].seconds * 1000);
  };
  return {
    get on() { return i >= 0; },
    play: () => show(0),
    next: () => show(i + 1),
    stop() { if (i < 0) return; cancel(timer); i = -1; done(false); }
  };
}

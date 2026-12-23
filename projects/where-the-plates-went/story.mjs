// The chapters. Each has a title, a text, a camera position and a stretch of time.
// Numbers the model holds are worked out when the page loads. The rest come from measure.py.
const fmt = n => n.toLocaleString("en-US");
const near = (v, step) => fmt(Math.round(v / step) * step);
export const both = (km, step = 10) => near(km / 1.609344, step) + " mi (" + near(km, step) + " km)";
const yearly = mm => (mm / 25.4).toFixed(1) + " in (" + Math.round(mm) + " mm)";

const NEW_YORK = [-74, 40.7], CASABLANCA = [-7.6, 33.6], RECIFE = [-35, -8], DOUALA = [9.7, 4], MUMBAI = [72.9, 19.1], DELHI = [77, 28];
// Time under the surface, in million years: the middle slab below Virginia, and the range below Nagpur.
const VIRGINIA = 101, NAGPUR = [59, 154];
export const SLAB2 = { half: 133, southAmerica: 214 }, FLOOR = { half: 55, old: 180, share: 99 };

export function buildStory({ away, latitude, moved, collision, depth }) {
  const steps = [...Array(126).keys()].map(k => 250 - 2 * k), parted = (a, b) => steps.find(t => away(a, b, t) > away(a, b, 220) + 60 && t < 220);
  const speeds = steps.filter(t => t >= 10 && t <= 90).map(t => moved(DELHI, t, t - 10) / 10);
  return [
    {
      key: "start", title: "One continent comes apart", from: 220, to: 0, view: [-15, 15, 4.4], clear: 0.05, fade: [150, 100, 0.68],
      text: "About 220 million years ago nearly all land was joined in one continent, Pangaea. It is drawn with today's coastlines, so the pieces are easy to recognize as they drift apart. New ocean floor forms along the orange lines. Old floor sinks into the Earth along the white lines with teeth. As the surface clears, the blue sheets show where that floor went."
    },
    {
      key: "atlantic", title: "An ocean opens", from: 210, to: 0, view: [-32, 14, 4.4], clear: 0.03, pace: 12,
      text: "In this model North America starts to pull away from Africa about " + parted(NEW_YORK, CASABLANCA) + " million years ago. New York and Casablanca were about " + both(away(NEW_YORK, CASABLANCA, 220)) + " apart before that. They are " + both(away(NEW_YORK, CASABLANCA, 0)) + " apart now, and the gap is still growing. The South Atlantic opens later. Recife in Brazil and Douala in Cameroon stay side by side until about " + parted(RECIFE, DOUALA) + " million years ago. The floor is palest where it is youngest, next to the ridge."
    },
    {
      key: "tethys", title: "The ocean that closed", from: 150, to: 50, view: [72, 4, 4.2], clear: 0.62,
      text: "The Tethys Ocean lay between Asia and the southern continents. Its floor went down along the southern edge of Asia, and very little of it is left at the surface. India then moved north over the sunken floor. By today, slabs that went under " + NAGPUR[1] + " to " + NAGPUR[0] + " million years ago hang from about " + both(depth(NAGPUR[0])) + " to " + both(depth(NAGPUR[1])) + " below Nagpur, in central India. A 1999 study of earthquake waves also found sunken Tethys floor under India."
    },
    {
      key: "india", title: "India meets Asia", from: 80, to: 0, view: [76, 12, 3.8], clear: 0.04, pace: 6,
      text: "Seventy million years ago Mumbai lay at " + Math.abs(Math.round(latitude(MUMBAI, 70))) + "° south. At its fastest here, India moved about " + yearly(Math.max(...speeds)) + " a year. Over the last 10 million years it was " + yearly(speeds.at(-1)) + ". The pink line marks continent pressing on continent, and it stays in place north of India from about " + collision + " million years ago. Published dates for the first contact run from about 59 to 40 million years ago. The outlines keep their shape here, so they leave a dark gap at first and overlap later. The real crust was squeezed and thickened into the Himalaya and Tibet."
    },
    {
      key: "farallon", title: "A plate under North America", from: 120, to: 0, view: [-78, 24, 4], clear: 0.8, only: true,
      text: "Only one plate's sunken floor is shown here. The Farallon plate was the floor of the eastern Pacific, and it went down along the western side of the Americas. Smaller pieces of it are left at the surface, among them the Juan de Fuca, Cocos and Nazca plates. Slabs here sink 0.5 in (13 mm) a year in the deep mantle. At that speed, floor that went under " + VIRGINIA + " million years ago is now about " + both(depth(VIRGINIA)) + " below Virginia. A 1997 study of earthquake waves found a cold slab crossing the deep mantle in that region and linked it to this plate."
    },
    {
      key: "floor", title: "A young ocean floor", from: 0, to: 0, view: [-28, 2, 4.4], clear: 0,
      text: "The oldest rocks on land formed about 4 billion years ago. The ocean floor is much younger. Half of it is less than " + FLOOR.half + " million years old and more than " + FLOOR.share + "% is less than " + FLOOR.old + " million, according to the age map for this model. Almost everything older has gone down at a trench. The Atlantic has few trenches, so the bands of age on the two sides of its ridge still match."
    },
    {
      key: "today", title: "Still on the way down", from: 0, to: 0, view: [165, 12, 4.4], clear: 0.92,
      text: "These slabs have not reached the core yet at the speed used here. Pale blue went under recently and purple long ago. Gray is the least certain. All of it is inferred from where the trenches stood, but the upper part can be checked. Slab2, a USGS model, maps slabs from earthquakes and other measurements. Half of the area it maps at " + both(100) + " or deeper lies within " + both(SLAB2.half, 1) + " of a slab drawn here. In South America the typical gap is " + both(SLAB2.southAmerica, 1) + ", because the plate there goes down at a gentler slope."
    }
  ];
}

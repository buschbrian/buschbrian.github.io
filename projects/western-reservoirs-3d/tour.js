// The guided tour. Each step has a view, a stretch of months, a camera and a few words.
// look gives the camera from the stage: a home view, or a place on the map with a distance.
// about names the reservoir or region that the chart follows. Without it, the chart shows them all.
const spot = (x, y, dist, turn, pitch, up = 20) => () => ({ x, y: up, z: -y, dist, turn, pitch });
export const STEPS = [
  { view: "reservoirs", month: [0, 0], seconds: 6.5, look: s => s.home(),
    title: "405 reservoirs, one scale", text: "The size of each glass cylinder is what a reservoir can hold. The water in it is what it held in November 2025." },
  { view: "reservoirs", month: [0, 6], seconds: 10, look: s => ({ ...s.home(), turn: 2 }),
    title: "Winter and spring fill the West", text: "Combined storage rises from 52% in November to 60% in May. Most of the gain is in California and the Northwest." },
  { view: "reservoirs", month: [6, 10], seconds: 11, look: spot(-800, 10, 900, -24, 33),
    about: "California", title: "Summer draws California down", text: "Shasta Lake and Lake Oroville each end September about 1.6 million acre-feet below their spring peak." },
  { view: "reservoirs", month: [5, 10], seconds: 9, look: spot(-20, 330, 620, 10, 30),
    about: "American Falls Reservoir", title: "One summer on the Snake River", text: "American Falls Reservoir goes from 81% full in April to 4% in September. Its water irrigates farms on the Snake River Plain." },
  { view: "reservoirs", month: [10, 10], seconds: 9, look: spot(-70, -385, 820, -8, 27, 45),
    title: "The two largest are mostly empty", text: "Lake Mead is 24% full and Lake Powell is 20%, as shares of listed capacity. About half of all the empty space on this map is in these two cylinders." },
  { view: "powell", month: [0, 10], seconds: 13, look: s => s.home(),
    title: "Inside Lake Powell", text: "The orange ground would be under water if the lake were full. The level drops 27 feet from November to September." },
  { view: "powell", month: [10, 10], seconds: 10, look: s => s.close(),
    title: "27 feet to spare", text: "In September the lake averages 3,517 feet. Below about 3,490 feet, Glen Canyon Dam can no longer count on making power." },
  { view: "regions", month: [10, 10], seconds: 9, look: s => s.home(1),
    title: "Five river regions", text: "Now the water moves together. The two Colorado River regions have the most empty space, and each is about 30% full." },
  { view: "all", month: [6, 10], seconds: 12, look: s => s.home(2),
    title: "All of it in one tank", text: "In May the 388 reservoirs with full records held enough to cover all of Utah 1.8 feet deep. By September it was 1.4 feet." }
];

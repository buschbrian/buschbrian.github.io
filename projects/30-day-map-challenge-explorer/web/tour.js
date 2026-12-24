// Guided tours for the 3D map explorer, driven through explore.js's small tour API.

const HOLD_MS = 7000;
const PAUSED_CAPTION = "Paused · press T to resume";
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"]);

const TOURS = [
  {
    id: "follow-the-water",
    name: "Follow the water",
    blurb: "Utah streams to old river bends, Great Salt Lake and Western reservoirs.",
    steps: [
      {
        day: 24,
        caption: "Follow the dots showing which way water runs along Utah's streams, coloured by where their water ends up and widened by mean annual flow.",
      },
      {
        day: 26,
        caption: "Watch the water rise on the Sevier River and fill its old bends from the channel outward. It shows height above the river, not a flood forecast.",
      },
      {
        day: 8,
        caption: "Look at the pale wash marking ground up to 4,205 ft around today's North and South Arms, where causeways, rail and dikes act as walls.",
      },
      {
        day: 1,
        caption: "Each glass cylinder holds what one reservoir can hold, and the water in it is what was stored that month.",
      },
    ],
  },
  {
    id: "inside-zion",
    name: "Inside Zion",
    blurb: "Holmes's 1882 panorama, true-scale viewshed and lidar in Zion, then the light on the way to the Subway and an 80-second walk through it.",
    steps: [
      {
        day: 6,
        caption: "Stand at Dutton's 1882 crest station to look across the Virgin River toward the West and East Temples, drawn from 3DEP terrain after W. H. Holmes's plate.",
      },
      {
        day: 5,
        caption: "Look at the highlighted bare-earth terrain in sight from the orange pin along the trail, shown at true vertical scale on the 10 m DEM and 1 m rim lidar.",
      },
      {
        day: 14,
        caption: "Look down into the Narrows rendered from lidar points at true scale, coloured by height above the river with trees and shrubs set apart.",
      },
      {
        day: 17,
        caption: "Follow the walk up the Left Fork on November 12. The creek was in shade all the way in, and the sun reached it on the way out.",
      },
      {
        day: 25,
        caption: "Follow the camera path through 986,045 splats rebuilt from an 80-second walk up the canyon, where time along the recording is the only measure.",
      },
    ],
  },
  {
    id: "dry-years",
    name: "Dry years",
    blurb: "Drought in the West since 2000 and 33 years of Utah wildfire starts.",
    steps: [
      {
        day: 3,
        caption: "Each layer of this block is one week of the U.S. Drought Monitor, with the oldest at the bottom, so a long drought is a tall shape.",
      },
      {
        day: 4,
        caption: "Every light is a wildfire start, yellow for natural causes and red for people. Each one rises as the years pass, so height is time.",
      },
    ],
  },
  {
    id: "sound-smell-feeling",
    name: "Sound, smell, feeling",
    blurb: "Decibels in five national parks, plants on the Grand Staircase and cliff edges near Moab.",
    steps: [
      {
        day: 11,
        caption: "The bright ground is where people add the most sound. In Bryce Canyon it follows the park road.",
      },
      {
        day: 19,
        caption: "The lit band is 200 feet of the climb from Kanab to Bryce Canyon. The plants and their smells change from one band to the next.",
      },
      {
        day: 28,
        caption: "Every glowing rim is ground that falls at least 164 feet within 164 feet.",
      },
    ],
  },
  {
    id: "measuring-utah",
    name: "Measuring Utah",
    blurb: "Map projections, forty years of land cover, and Wasatch ski runs.",
    steps: [
      {
        day: 22,
        caption: "Look through the carried lens to compare SPCS2022 zones on the ground against another system, shaded by how many feet per mile a map mile runs shorter or longer than a ground mile.",
      },
      {
        day: 20,
        caption: "Look across Utah's 10-mile hexagons raised to mean elevation at 8x, each rimmed by its most common land cover and centred on its rarest.",
      },
      {
        day: 21,
        caption: "Look at the ski runs and lift lines draped over 14 Utah resorts on 10 m terrain at 3x vertical, coloured by rating or by steepest 100 m pitch.",
      },
    ],
  },
];

const nextFrame = typeof requestAnimationFrame === "function"
  ? (fn) => requestAnimationFrame(fn)
  : (fn) => setTimeout(fn, 16);
const cancelFrame = typeof cancelAnimationFrame === "function"
  ? (id) => cancelAnimationFrame(id)
  : (id) => clearTimeout(id);

export function createTours(api) {
  const list = TOURS.map(({ id, name, blurb }) => ({ id, name, blurb }));

  let activeTour = null;
  let stepIndex = 0;
  let phase = "idle";
  let paused = false;
  let runToken = 0;
  let timerId = null;
  let rafId = null;
  let cancelWait = null;
  let unsubscribe = null;
  let holdStart = 0;
  let holdRemaining = HOLD_MS;

  function clearAsync() {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (rafId !== null) {
      cancelFrame(rafId);
      rafId = null;
    }
    if (cancelWait) {
      const done = cancelWait;
      cancelWait = null;
      done(false);
    }
  }

  function teardown() {
    runToken += 1;
    clearAsync();
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    activeTour = null;
    stepIndex = 0;
    phase = "idle";
    paused = false;
    holdStart = 0;
    holdRemaining = HOLD_MS;
  }

  function waitUntilSettled(token) {
    if (token !== runToken) return Promise.resolve(false);
    if (!api.flying()) return Promise.resolve(true);
    return new Promise((resolve) => {
      cancelWait = resolve;
      function check() {
        rafId = null;
        if (token !== runToken) {
          cancelWait = null;
          resolve(false);
          return;
        }
        if (!api.flying()) {
          cancelWait = null;
          resolve(true);
          return;
        }
        rafId = nextFrame(check);
      }
      rafId = nextFrame(check);
    });
  }

  function waitOneFrame(token) {
    if (token !== runToken) return Promise.resolve(false);
    return new Promise((resolve) => {
      cancelWait = resolve;
      rafId = nextFrame(() => {
        rafId = null;
        cancelWait = null;
        resolve(token === runToken);
      });
    });
  }

  function waitMs(ms, token) {
    if (token !== runToken) return Promise.resolve(false);
    if (ms <= 0) return Promise.resolve(true);
    return new Promise((resolve) => {
      cancelWait = resolve;
      timerId = setTimeout(() => {
        timerId = null;
        cancelWait = null;
        resolve(token === runToken);
      }, ms);
    });
  }

  async function travelToDay(dayNumber, token) {
    if (!(await waitUntilSettled(token))) return false;
    if (token !== runToken) return false;

    api.caption(null);
    const current = api.active();
    if (current === api.hub) {
      const portal = api.cardPortal(dayNumber);
      if (portal) {
        api.go(portal);
        // Unbuilt card portals start ensureWorld() before flight begins.
        if (!api.flying() && api.active()?.day?.day !== dayNumber) {
          await api.ensureWorld(dayNumber);
          if (token !== runToken) return false;
          if (!api.flying() && api.active()?.day?.day !== dayNumber) {
            if (!(await waitOneFrame(token))) return false;
          }
        }
      } else {
        const world = await api.ensureWorld(dayNumber);
        if (token !== runToken) return false;
        api.openIris(world, world.view);
      }
    } else if (current?.day?.day === dayNumber) {
      if (current.view) api.flyTo(current.view, 1.2);
    } else {
      const world = await api.ensureWorld(dayNumber);
      if (token !== runToken) return false;
      api.openIris(world, world.view);
    }

    return waitUntilSettled(token);
  }

  async function runTour(token) {
    try {
      while (activeTour && stepIndex < activeTour.steps.length) {
        if (token !== runToken) return;
        const step = activeTour.steps[stepIndex];

        if (phase !== "hold" || api.active()?.day?.day !== step.day) {
          phase = "travel";
          holdRemaining = HOLD_MS;
          const arrived = await travelToDay(step.day, token);
          if (!arrived || token !== runToken) return;
        } else {
          const settled = await waitUntilSettled(token);
          if (!settled || token !== runToken) return;
        }
        // an earlier visit, or a pause, may have left the day in another state than the caption describes
        await api.active()?.tour?.();
        if (token !== runToken) return;

        phase = "hold";
        api.caption(step.caption);
        holdStart = Date.now();
        const waited = await waitMs(holdRemaining, token);
        if (!waited || token !== runToken) return;

        stepIndex += 1;
        phase = "travel";
        holdRemaining = HOLD_MS;
      }

      if (!activeTour || token !== runToken) return;
      if (!(await waitUntilSettled(token))) return;
      if (!activeTour || token !== runToken) return;

      const lastDay = activeTour.steps[activeTour.steps.length - 1].day;
      const lastShot = api.days?.[lastDay - 1]?.shot;
      // Clear tour state before waterReturn so the hub HUD reflects running() === false.
      teardown();
      api.caption(null);
      if (lastShot) api.waterReturn(lastShot);
    } catch (err) {
      if (token === runToken) stop();
      console.warn("tour stopped:", err);
    }
  }

  function pause() {
    if (!activeTour || paused) return;
    if (phase === "hold") {
      holdRemaining = Math.max(0, holdRemaining - (Date.now() - holdStart));
    }
    paused = true;
    runToken += 1;
    clearAsync();
    api.caption(PAUSED_CAPTION);
  }

  function resume() {
    if (!activeTour || !paused) return;
    paused = false;
    runToken += 1;
    runTour(runToken);
  }

  function handleInput(e) {
    if (!activeTour) return;
    if (e && (e.type === "keydown" || typeof e.key === "string")) {
      if (e.key === "Escape") {
        stop();
        return;
      }
      if (MODIFIERS.has(e.key)) return;
      if ((e.key === "t" || e.key === "T") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.repeat) return;
        if (paused) resume();
        else pause();
        return;
      }
    }
    if (!paused) pause();
  }

  function start(id) {
    const tour = TOURS.find((t) => t.id === id);
    if (!tour) return;
    stop();
    activeTour = tour;
    stepIndex = 0;
    phase = "travel";
    paused = false;
    holdRemaining = HOLD_MS;
    unsubscribe = api.onUserInput(handleInput);
    runToken += 1;
    runTour(runToken);
  }

  function stop() {
    teardown();
    api.caption(null);
  }

  function running() {
    return activeTour !== null;
  }

  return { list, start, stop, running };
}

export default createTours;

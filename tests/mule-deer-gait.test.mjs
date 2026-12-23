import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { B, LEGS } from "../projects/mule-deer-migration/body.js";
import { HALT, STRIDE, heed, herdRig, lookUp, mind } from "../projects/mule-deer-migration/gait.js";

const STEPS = 200;
const read = (name) => readFileSync(new URL("../projects/mule-deer-migration/" + name, import.meta.url), "utf8");

// The deer walks in a straight line over land(x, z). Returns how far each hoof strays while it is on the ground.
function walk(land) {
  const rig = herdRig(1),
    worst = { slide: 0, height: 0, stretch: 0 },
    down = [null, null, null, null];
  for (let i = 0; i < STEPS * 2; i++) {
    const phase = i / STEPS,
      x0 = phase * STRIDE,
      y0 = land(x0, 0);
    rig.pose(0, { phase, a: 0, ground: (x, z) => land(x0 + x, z) - y0 });
    rig.hooves[0].forEach(([x, , z, y], leg) => {
      const at = (((phase - [0.22, 0.72, 0, 0.5][leg]) % 1) + 1) % 1;
      // the middle of the time on the ground, while the hoof is flat
      if (at < 0.06 || at > 0.44) return (down[leg] = null);
      down[leg] ??= x0 + x;
      worst.slide = Math.max(worst.slide, Math.abs(x0 + x - down[leg]));
      worst.height = Math.max(worst.height, Math.abs(y + y0 - land(x0 + x, z)));
    });
  }
  return worst;
}

test("The hooves of a walking deer stay where they land", () => {
  for (const [name, land] of [
    ["flat ground", () => 0],
    ["a side slope", (x, z) => z * 0.25],
    ["rough ground", (x, z) => 0.04 * Math.sin(x * 2.1) * Math.cos(z * 9)],
  ]) {
    const { slide, height } = walk(land);
    assert.ok(slide < 0.02, `${name}: a hoof slides ${(slide * 100).toFixed(1)} cm`);
    assert.ok(height < 0.02, `${name}: a hoof is ${(height * 100).toFixed(1)} cm off the ground`);
  }
});

// The scene's own stop at the highway: from a walk to a stand in 1.2 seconds, at 30 frames a second
function stop(start) {
  const rig = herdRig(1),
    dt = 1 / 30,
    down = [null, null, null, null];
  let phase = start,
    x0 = 0,
    slide = 0;
  for (let i = 0; i < 120; i++) {
    const u = Math.min(1, Math.max(0, (i * dt - 0.8) / 1.2)),
      still = u * u * (3 - 2 * u);
    x0 += dt * 1.02 * (1 - still);
    phase += dt * ((1.02 / STRIDE) * (1 - still) + 0.15 * still);
    rig.pose(0, { phase, a: 0, b: 1, mix: still, ...mind(i * dt, 0, 3, 0, still) });
    rig.hooves[0].forEach(([x, , z, y], leg) => {
      // on the ground and flat, not rolling onto or off its toe
      if (y > 0.001) return (down[leg] = null);
      down[leg] ??= [x0 + x, z];
      slide = Math.max(slide, Math.hypot(x0 + x - down[leg][0], z - down[leg][1]));
    });
  }
  return { slide, high: Math.max(...rig.hooves[0].map((p) => p[3])) };
}

test("A deer that stops finishes its step and does not slide", () => {
  for (let i = 0; i < 12; i++) {
    const { slide, high } = stop(i / 12);
    assert.ok(slide < 0.02, `stopping at ${i}/12 of a stride: a hoof slides ${(slide * 100).toFixed(1)} cm`);
    assert.ok(high < 0.01, `stopping at ${i}/12 of a stride: a hoof stays ${(high * 100).toFixed(1)} cm in the air`);
  }
});

test("No joint of the leg jumps during the walk", () => {
  const rig = herdRig(1),
    bones = LEGS.flatMap(([n]) => [1, 2, 3, 4].map((i) => B[n + i])),
    turns = [];
  for (let i = 0; i < 122; i++) {
    rig.pose(0, { phase: i / 120, a: 0 });
    turns.push(bones.map((b) => (Math.atan2(rig.data[b * 12 + 4], rig.data[b * 12]) * 180) / Math.PI));
  }
  for (let i = 2; i < turns.length; i++)
    bones.forEach((_, j) => {
      const jerk = Math.abs(turns[i][j] - 2 * turns[i - 1][j] + turns[i - 2][j]);
      assert.ok(jerk < 6, `a joint jerks by ${jerk.toFixed(1)} degrees at ${(i / 120).toFixed(2)} of a stride`);
    });
});

// where a point of the resting deer goes with one bone, and the turn of that bone seen from the side
const spot = (rig, bone, x, y, z = 0) => [0, 4, 8].map((r) => rig.data.slice(B[bone] * 12 + r, B[bone] * 12 + r + 4).reduce((a, v, i) => a + v * [x, y, z, 1][i], 0));
const turn = (rig, bone) => (Math.atan2(rig.data[B[bone] * 12 + 4], rig.data[B[bone] * 12]) * 180) / Math.PI;
const stride = (read, n = 120) => {
  const rig = herdRig(1);
  return Array.from({ length: n }, (_, i) => (rig.pose(0, { phase: i / n, a: 0 }), read(rig)));
};
const at = (list, best) => list.indexOf(best(...list)) / list.length;

test("The loin joins the ribs to the hips through the whole walk", () => {
  const gaps = stride((rig) => [
    Math.hypot(...spot(rig, "loin", 0.04, 0.8).map((v, i) => v - spot(rig, "chest", 0.04, 0.8)[i])),
    Math.hypot(...spot(rig, "loin", -0.13, 0.8).map((v, i) => v - spot(rig, "pelvis", -0.13, 0.8)[i])),
  ]).flat();
  assert.ok(Math.max(...gaps) < 0.012, `a joint of the back opens ${(Math.max(...gaps) * 100).toFixed(1)} cm`);
});

test("The body leans over the legs that carry it", () => {
  const hips = stride((rig) => spot(rig, "pelvis", -0.3, 0.8)[2]),
    chest = stride((rig) => spot(rig, "chest", 0.2, 0.8)[2]);
  // the left hind leg stands from 0 to 0.64 of the stride and the left foreleg from 0.22 to 0.86
  const hip = at(hips, Math.max),
    front = at(chest, Math.max);
  assert.ok(hip > 0.12 && hip < 0.52, `the hips lean left at ${hip.toFixed(2)}`);
  assert.ok(front > 0.38 && front < 0.7, `the chest leans left at ${front.toFixed(2)}`);
});

test("A foreleg stays straight and gives at the fetlock under weight, then folds at the knee", () => {
  const knee = stride((rig) => turn(rig, "FL3") - turn(rig, "FL2")),
    fetlock = stride((rig) => turn(rig, "FL4") - turn(rig, "FL3")),
    down = (list) => list.filter((_, i) => (i / 120 + 0.78) % 1 > 0.05 && (i / 120 + 0.78) % 1 < 0.5);
  assert.ok(Math.max(...knee) < 6, `the knee bends back ${Math.max(...knee).toFixed(1)} degrees`);
  assert.ok(Math.min(...down(knee)) > -10, "the knee stays straight under the body");
  assert.ok(Math.min(...knee) < -55, "the knee folds as the leg swings");
  assert.ok(Math.max(...down(fetlock)) > 5, "the fetlock gives under the weight");
});

// each deer in turn: it walks for five seconds and stops, or grazes and looks up
const life = (who, grazing, each) => {
  const rig = herdRig(1);
  let phase = 0.3;
  for (let i = 0; i < 40 * 60; i++) {
    const clock = i / 60,
      u = Math.min(1, Math.max(0, (clock - 5) / 1.2)),
      still = u * u * (3 - 2 * u);
    if (grazing) {
      const up = lookUp(clock, who);
      each(rig, clock, rig.pose(0, { phase: HALT, a: 3, b: 0, mix: up, ...mind(clock, who, 1, 1 - up, 0, 1) }));
    } else {
      const m = mind(clock, who, 1, 0, still);
      phase = (phase + (1.085 * (1 - still) + m.idle) / 60) % 1;
      each(rig, clock, rig.pose(0, { phase, a: 0, b: 1, mix: still, ...m }));
    }
  }
};

test("Nothing jumps as a deer walks, stops, stands, grazes and looks up", () => {
  const parts = { head: [0.7, 1.05, 60], jaw: [0.77, 0.98, 60], chest: [0.2, 0.9, 12], loin: [-0.04, 0.9, 12], pelvis: [-0.35, 0.85, 12], tail2: [-0.55, 0.65, 90] };
  for (let who = 0; who < 4; who++)
    for (const grazing of [false, true]) {
      const last = {};
      life(who, grazing, (rig, clock) => {
        for (const [bone, [x, y, most]] of Object.entries(parts)) {
          const p = spot(rig, bone, x, y),
            [q, v] = last[bone] || [],
            w = q && p.map((e, i) => (e - q[i]) * 60);
          if (v) {
            const pull = Math.hypot(...w.map((e, i) => (e - v[i]) * 60));
            assert.ok(pull < most, `deer ${who} jerks its ${bone} at ${clock.toFixed(2)} s: ${pull.toFixed(0)} m/s2`);
          }
          last[bone] = [p, w];
        }
      });
    }
});

test("A standing deer shifts its weight and keeps its hooves where they are", () => {
  for (let who = 0; who < 4; who++) {
    let first = null,
      slide = 0;
    const lean = [];
    life(who, false, (rig, clock) => {
      if (clock < 8) return;
      first ??= rig.hooves[0].map((p) => [...p]);
      rig.hooves[0].forEach((p, i) => (slide = Math.max(slide, Math.hypot(p[0] - first[i][0], p[1] - first[i][1], p[2] - first[i][2]))));
      lean.push(spot(rig, "pelvis", -0.3, 0.8)[2]);
    });
    assert.ok(slide < 0.004, `deer ${who} drags a hoof ${(slide * 100).toFixed(1)} cm`);
    assert.ok(Math.max(...lean) - Math.min(...lean) > 0.008, `deer ${who} never shifts its weight`);
  }
});

test("A grazing deer chews with pauses and keeps its nose off the ground", () => {
  for (let who = 0; who < 4; who++) {
    let nose = 9,
      open = 0,
      shut = 0,
      quiet = 0;
    life(who, true, (rig) => {
      nose = Math.min(nose, spot(rig, "jaw", 0.775, 0.967)[1], spot(rig, "head", 0.8, 0.99)[1]);
      const gape = turn(rig, "head") - turn(rig, "jaw");
      gape > 1 ? (open++, (shut = 0)) : (quiet = Math.max(quiet, ++shut));
    });
    assert.ok(nose > 0.15, `deer ${who} puts its nose ${nose.toFixed(2)} m from the ground`);
    assert.ok(open > 400, `deer ${who} chews`);
    assert.ok(quiet > 45, `deer ${who} never pauses`);
  }
});

test("No two deer move in step", () => {
  const track = (who, key) => Array.from({ length: 600 }, (_, i) => key(mind(i / 5, who, 1, 0, 1)));
  for (const [name, key] of [
    ["lean", (m) => m.shift],
    ["ears", (m) => m.ears[0]],
    ["tail", (m) => m.tail],
    ["look", (m) => m.look[0]],
  ]) {
    const all = [0, 1, 2, 3].map((who) => {
      const list = track(who, key),
        mean = list.reduce((a, v) => a + v, 0) / list.length,
        size = Math.hypot(...list.map((v) => v - mean));
      return list.map((v) => (v - mean) / size);
    });
    for (let a = 0; a < 4; a++)
      for (let b = 0; b < a; b++) {
        const same = all[a].reduce((sum, v, i) => sum + v * all[b][i], 0);
        assert.ok(same < 0.5, `deer ${a} and ${b} share their ${name}: ${same.toFixed(2)}`);
      }
  }
});

test("The head is highest as a forefoot lands and lowest as the body passes over it", () => {
  const head = stride((rig) => spot(rig, "head", 0.65, 1.1)[1]).slice(0, 60);
  assert.ok(Math.abs(at(head, Math.max) / 2 - 0.27) < 0.06, `highest at ${(at(head, Math.max) / 2).toFixed(2)}`);
  assert.ok(Math.abs(at(head, Math.min) / 2 - 0.04) < 0.06, `lowest at ${(at(head, Math.min) / 2).toFixed(2)}`);
});

test("A walk or a graze drawn from its phase alone closes its loop", () => {
  const rig = herdRig(33),
    row = (i) => [...rig.data.slice(i * rig.width * 4, (i + 1) * rig.width * 4)],
    step = (p, q) => Math.max(...p.map((v, i) => Math.abs(v - q[i])));
  for (const a of [0, 2]) {
    for (let i = 0; i < 33; i++) rig.pose(i, { phase: i / 32, a });
    const rows = Array.from({ length: 33 }, (_, i) => row(i));
    assert.ok(rows.flat().every(Number.isFinite), "every number is finite");
    assert.ok(step(rows[0], rows[32]) < 1e-6, "phase 1 is phase 0");
    const steps = rows.slice(1).map((r, i) => step(r, rows[i]));
    assert.ok(steps[31] < Math.max(...steps.slice(0, 31)) * 1.01, "the last step is no larger than the others");
  }
});

test("The hind leg swings through without lifting its stifle up the flank", () => {
  const hip = stride((rig) => turn(rig, "HL1") - turn(rig, "pelvis")),
    toe = stride((rig) => rig.hooves[0][2][1]);
  assert.ok(Math.max(...hip) < 34, `the hip flexes ${Math.max(...hip).toFixed(0)} degrees`);
  assert.ok(Math.max(...toe) > 0.075, "the hoof clears the ground");
});

test("a deer that looks at the camera turns away smoothly as the camera passes behind it", () => {
  for (let who = 0; who < 4; who++)
    for (let clock = 0; clock < 40; clock += 0.5) {
      let last = null;
      for (let seen = 1.2; seen < 3.14; seen += 0.01) {
        const yaw = mind(clock, who, seen).look[0];
        if (last !== null) assert.ok(Math.abs(yaw - last) < 0.05, `deer ${who} at ${clock} s`);
        last = yaw;
      }
    }
});

test("a deer's head does not jump when the camera moves fast", () => {
  const dt = 1 / 60;
  for (let who = 0; who < 4; who++)
    for (let clock = 0; clock < 40; clock += 0.5)
      for (const way of [-1, 1]) {
        // the camera swings halfway round the deer in a twentieth of a second
        let at = heed(undefined, 0, dt),
          last = mind(clock, who, at).look[0];
        for (let k = 1; k < 300; k++) {
          at = heed(at, way * Math.min(3, k), dt);
          const yaw = mind(clock, who, at).look[0];
          assert.ok(Math.abs(yaw - last) < 0.07, `deer ${who} at ${clock} s turns ${Math.abs(yaw - last)}`);
          last = yaw;
        }
        assert.ok(Math.abs(at - way * 3) < 1e-6, "it catches up");
      }
});

test("hairs that share a pixel can also be cut in the viewer", () => {
  // three.js fades diffuseColor at a cut when alpha to coverage is on, so a shader of our own has to declare it first
  const code = read("deer.js"),
    at = code.indexOf("#include <clipping_planes_fragment>");
  assert.ok(at > 0 && code.includes("alphaToCoverage = true"));
  assert.ok(code.slice(0, at).includes("vec4 diffuseColor ="));
});

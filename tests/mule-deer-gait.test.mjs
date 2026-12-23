import assert from "node:assert/strict";
import test from "node:test";
import { B, LEGS } from "../projects/mule-deer-migration/body.js";
import { STRIDE, herdRig, mind } from "../projects/mule-deer-migration/gait.js";

const STEPS = 200;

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

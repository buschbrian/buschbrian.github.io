import assert from "node:assert/strict";
import test from "node:test";
import { STRIDE, herdRig } from "../projects/mule-deer-migration/gait.js";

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

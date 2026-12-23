// Moving along the trail: walking, looking round, and the named places to stop.
import * as THREE from "three";
export function makeTrailWalk({ T, cam, ctl }) {
  // stand-in: stand on the trail at a distance and look down it. OrbitControls does the rest
  let s = 0;
  const go = (d) => {
    s = Math.min(T.line.length, Math.max(0, d));
    const p = T.line.at(s),
      z = Math.max(p.z, T.levelAt(p.x, p.y)) + 1.7;
    cam.position.set(p.x, z, -p.y);
    ctl.target.set(p.x + p.dx * 20, z, -(p.y + p.dy * 20));
    ctl.update();
  };
  go(0);
  return { go, where: () => s, set() {}, step() {} };
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { loopClip, medianPower, noiseGain, roadNoise } from "../projects/park-sound/listen.mjs";

const read = name => readFileSync(new URL("../projects/park-sound/" + name, import.meta.url));
const json = name => JSON.parse(read(name));
const figures = JSON.parse(readFileSync(new URL("../assets/data/day-11-figures.json", import.meta.url))).parks;
const near = (a, b, limit, note) => assert.ok(Math.abs(a - b) <= limit, note + ": " + a + " is not " + b);

test("Added noise raises the median level of the clip by the modeled rise", () => {
  const rate = 44100;
  // Uneven bursts over a low floor, like birdsong.
  const song = Float32Array.from({ length: rate * 10 }, (_, i) =>
    0.05 * Math.sin(i * 0.43) * Math.abs(Math.sin(i / 9000)) ** 6 + 0.001 * Math.sin(i * 0.2));
  const clip = loopClip(song, rate), noise = roadNoise(rate);
  const clipPower = medianPower(clip, rate), noisePower = medianPower(noise, rate);
  assert.equal(noiseGain(0, clipPower, noisePower), 0);
  for (const rise of [1, 3, 6, 11.4]) {
    const gain = noiseGain(rise, clipPower, noisePower);
    const mix = clip.map((v, i) => v + gain * noise[i % noise.length]);
    near(10 * Math.log10(medianPower(mix, rate) / clipPower), rise, 0.4, rise + " dB");
  }
});

test("The noise repeats without a seam", () => {
  const noise = roadNoise(44100, 1), steps = noise.slice(1).map((v, i) => Math.abs(v - noise[i]));
  assert.ok(Math.abs(noise[0] - noise.at(-1)) <= Math.max(...steps));
});

for (const code of ["ZION", "BRCA", "ARCH", "CARE", "CANY"]) {
  const park = read(code + "-f32.bin");
  const w = park.readUInt16LE(0), h = park.readUInt16LE(2);

  test("The surrounding cells fill the rest of the " + code + " grid", () => {
    const around = gunzipSync(read(code + "-around.bin")), outside = w * h - figures[code].cells;
    assert.equal(around.length, 8 * outside);
    for (let i = 0; i < outside; i++) assert.ok(around.readFloatLE(4 * (i + outside)) >= around.readFloatLE(4 * i));
  });

  test("Every " + code + " stop, label and road sits on the terrain block", () => {
    const { stops, labels, roads } = json(code + "-context.json");
    const points = [...stops, ...labels].map(p => p.at);
    for (const { path } of roads) for (let i = 0; i < path.length; i += 2) points.push(path.slice(i, i + 2));
    for (const [x, y] of points) assert.ok(x >= 0 && y >= 0 && x <= w * 96 && y <= h * 96, x + "," + y);
    assert.equal(new Set(stops.map(s => s.name)).size, stops.length);
  });
}

test("The park spreads agree with the published Day 11 figures", () => {
  const { step, parks } = json("spread.json");
  for (const [code, shares] of Object.entries(parks)) {
    near(shares.reduce((a, b) => a + b), 1, 0.0002, code);
    for (const [level, share] of Object.entries(figures[code].share_at_or_above)) {
      near(shares.slice(level / step).reduce((a, b) => a + b, 0), share, 0.0002, code + " at " + level + " dB");
    }
  }
});

// Play a natural recording, then add steady noise at a cell's modeled rise.
// The model reports L50, the level exceeded half the time. Steady noise adds about the same energy to
// every moment, so it raises the clip's median level by the rise.

const CLIP_LEVEL = -38; // dB relative to full scale. Leaves room for a 14 dB rise.

// A-weighting as four high-pass and two low-pass stages. The usual 1 kHz gain is left out,
// because only the difference between two weighted signals matters here.
export function aWeight(samples, rate) {
  const out = Float32Array.from(samples);
  const stage = (hz, high) => {
    const k = Math.tan(Math.PI * hz / rate), b = (high ? 1 : k) / (1 + k), a = (k - 1) / (k + 1);
    let x1 = 0, y1 = 0;
    for (let i = 0; i < out.length; i++) {
      const x = out[i];
      y1 = b * (high ? x - x1 : x + x1) - a * y1;
      x1 = x;
      out[i] = y1;
    }
  };
  for (const hz of [20.6, 20.6, 107.7, 737.9]) stage(hz, true);
  for (const hz of [12194, 12194]) stage(hz, false);
  return out;
}

// Median A-weighted power over eighth-second windows.
export function medianPower(samples, rate) {
  const weighted = aWeight(samples, rate), size = Math.round(rate / 8), powers = [];
  for (let start = size; start + size <= weighted.length; start += size) {
    let sum = 0;
    for (let i = start; i < start + size; i++) sum += weighted[i] ** 2;
    powers.push(sum / size);
  }
  powers.sort((a, b) => a - b);
  const mid = powers.length >> 1;
  return powers.length % 2 ? powers[mid] : (powers[mid - 1] + powers[mid]) / 2;
}

// Fade the last second of a clip into its first second, so it can repeat without a click.
export function loopClip(samples, rate) {
  const fade = Math.round(rate), size = samples.length - fade, out = samples.slice(0, size);
  for (let i = 0; i < fade; i++) {
    const t = i / fade * Math.PI / 2;
    out[i] = samples[i] * Math.sin(t) + samples[size + i] * Math.cos(t);
  }
  return out;
}

// Steady low noise shaped like a distant road. The filters run twice over the same input,
// so the second pass starts where it ends and repeats without a seam.
export function roadNoise(rate, seconds = 7) {
  const size = Math.round(rate * seconds), out = new Float32Array(size);
  const low = 1 - Math.exp(-2 * Math.PI * 900 / rate), cut = 1 - Math.exp(-2 * Math.PI * 70 / rate);
  let b0 = 0, b1 = 0, b2 = 0, l1 = 0, l2 = 0, base = 0;
  for (let pass = 0; pass < 2; pass++) {
    let seed = 11;
    for (let i = 0; i < size; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 2147483648 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      l1 += low * (b0 + b1 + b2 + white * 0.1848 - l1);
      l2 += low * (l1 - l2);
      base += cut * (l2 - base);
      out[i] = l2 - base;
    }
  }
  return out;
}

export const noiseGain = (rise, clipPower, noisePower) =>
  Math.sqrt(Math.max(0, 10 ** (rise / 10) - 1) * clipPower / noisePower);

// Call this from a click, because browsers only allow sound after one.
export async function createListener(url) {
  const context = new AudioContext();
  const output = context.createGain(), noise = context.createGain();
  output.gain.value = noise.gain.value = 0;
  output.connect(context.destination);
  noise.connect(output);
  const loop = (samples, target) => {
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(target);
    source.start();
  };
  const response = await fetch(url);
  if (!response.ok) throw Error("Sound clip returned " + response.status);
  const clip = loopClip((await context.decodeAudioData(await response.arrayBuffer())).getChannelData(0), context.sampleRate);
  const road = roadNoise(context.sampleRate);
  const clipPower = medianPower(clip, context.sampleRate), noisePower = medianPower(road, context.sampleRate);
  loop(clip, output);
  loop(road, noise);
  const level = Math.sqrt(10 ** (CLIP_LEVEL / 10) / clipPower);
  return {
    async play() {
      await context.resume();
      output.gain.setTargetAtTime(level, context.currentTime, 0.25);
    },
    pause() {
      output.gain.setTargetAtTime(0, context.currentTime, 0.06);
      setTimeout(() => { if (output.gain.value < level / 20) context.suspend(); }, 400);
    },
    setRise(rise) {
      noise.gain.setTargetAtTime(noiseGain(rise, clipPower, noisePower), context.currentTime, 0.09);
    }
  };
}

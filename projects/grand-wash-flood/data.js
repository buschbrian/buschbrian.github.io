import * as THREE from "three";
// What the canyon needs to open is in data/, packed by pipeline/pack_first.py. The rest is here:
// The files are too large for the repository, so they load from the site's Cloudflare R2 bucket.
// On a local server, add ?local to the address to load the working copies in local/web/ instead.
export const VERSION = "v3";
const local =
  ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("local");
export const BASE = local
  ? new URL("./local/web/", import.meta.url).href
  : `https://pub-e65a81073d974c6a9353c7b1c332b5e9.r2.dev/grand-wash-flood/${VERSION}/`;
export const DATA = BASE + "data/";
export const HOME = new URL("./data/", import.meta.url).href;

export async function get(file) {
  const answer = await fetch(DATA + file);
  if (!answer.ok) throw new Error(file + " did not load");
  return answer;
}
export const buffer = (file) => get(file).then((r) => r.arrayBuffer());
export const unzip = (file) =>
  get(file).then((r) => new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());

// A grid from data/, or from another scene's folder. tail goes after the file name. Each number is stored as its difference from those to the left and above, low bytes first and then high bytes.
export async function packed(name, row, Type = Uint16Array, home = HOME, tail = "") {
  const answer = await fetch(home + name + ".gz" + tail);
  if (!answer.ok) throw new Error(name + " did not load");
  const d = new Uint8Array(await new Response(answer.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()),
    wide = Type === Uint16Array,
    n = wide ? d.length / 2 : d.length,
    out = new Type(n);
  for (let k = 0, run = 0; k < n; k++) {
    if (k % row === 0) run = 0;
    const v = wide ? d[k] | (d[n + k] << 8) : d[k];
    run += (v >>> 1) ^ -(v & 1);
    out[k] = run + (k < row ? 0 : out[k - row]);
  }
  return out;
}

// Pictures of one size as the layers of a single texture
export async function layers(pics) {
  const n = pics[0].image.width,
    c = document.createElement("canvas"),
    d = new Uint8Array(n * n * 4 * pics.length);
  c.width = c.height = n;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.translate(0, n);
  x.scale(1, -1);
  for (const [i, t] of pics.entries()) {
    x.drawImage(t.image, 0, 0, n, n);
    d.set(x.getImageData(0, 0, n, n).data, i * n * n * 4);
    await new Promise((go) => setTimeout(go)); // lets a frame be drawn in between
  }
  const t = new THREE.DataArrayTexture(d, n, n, pics.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return { value: t };
}

// Puts a new picture into a texture that is already in use
export function swap(old, next) {
  old.dispose();
  old.image = next.image;
  old.needsUpdate = true;
}

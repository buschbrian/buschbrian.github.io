// Loads and unpacks the scene's files. pipeline/codec.py packs them.
// Numbers are stored as the difference from the one before, folded so that small changes stay small, low bytes first and then high bytes.
// The large files are in the site's Cloudflare R2 bucket. On a local server, add ?local to use the copies in local/web/.
const VERSION = "v1", HOME = new URL("data/", import.meta.url);
const LARGE = ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname) && new URLSearchParams(location.search).has("local")
  ? new URL("local/web/", import.meta.url) : `https://pub-e65a81073d974c6a9353c7b1c332b5e9.r2.dev/zion-narrows-3d/${VERSION}/`;
export const address = (name) => new URL(name, /^(block|near|leaf|dots\d*\.bin|photo\.|far\.(bin|webp))/.test(name) ? LARGE : HOME).href;

export async function bytes(name, onBytes) {
  const reply = await fetch(address(name));
  if (!reply.ok) throw new Error(name + " did not load (" + reply.status + ")");
  let body = reply.body;
  if (onBytes) body = body.pipeThrough(new TransformStream({ transform(part, out) { onBytes(part.length); out.enqueue(part); } }));
  if (name.endsWith(".gz")) body = body.pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(body).arrayBuffer());
}
// A part that fails is asked for again, so its failure is held back for a few seconds.
export const part = (name) => bytes(name).catch((error) => new Promise((_, fail) => setTimeout(fail, 4000, error)));
export const json = async (name) => {
  const reply = await fetch(address(name));
  if (!reply.ok) throw new Error(name + " did not load (" + reply.status + ")");
  return reply.json();
};

// Puts a new picture into a texture that is already in use.
export function swap(old, next) {
  old.dispose();
  old.image = next.image;
  old.needsUpdate = true;
}

export class Reader {
  constructor(data, at = 0) { this.data = data; this.at = at; }
  u16(n, parts, out = new Uint16Array(n * parts), stride = parts, offset = 0) {
    const { data } = this;
    let low = this.at, high = this.at + n * parts;
    for (let c = 0; c < parts; c++) {
      let v = 0;
      for (let i = 0, o = c + offset; i < n; i++, o += stride) {
        const d = data[low++] | data[high++] << 8;
        out[o] = v = v + (d >>> 1 ^ -(d & 1)) & 65535;
      }
    }
    this.at = high;
    return out;
  }
  u8(n, parts, out = new Uint8Array(n * parts), stride = parts, offset = 0) {
    const { data } = this;
    let p = this.at;
    for (let c = 0; c < parts; c++) {
      let v = 0;
      for (let i = 0, o = c + offset; i < n; i++, o += stride) {
        const d = data[p++];
        out[o] = v = v + (d >>> 1 ^ -(d & 1)) & 255;
      }
    }
    this.at = p;
    return out;
  }
  plain(n, parts, out = new Uint8Array(n * parts), stride = parts, offset = 0) {
    for (let c = 0; c < parts; c++) for (let i = 0, o = c + offset; i < n; i++, o += stride) out[o] = this.data[this.at++];
    return out;
  }
  // Corners of triangles, each counted back from the newest point used so far.
  corners(n) {
    const { data } = this, a = this.at, out = new Uint32Array(n * 3);
    let top = 0;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) {
        const p = a + c * n + i, v = top - (data[p] | data[p + 3 * n] << 8 | data[p + 6 * n] << 16);
        out[i * 3 + c] = v;
        if (v === top) top++;
      }
    }
    this.at = a + 9 * n;
    return out;
  }
}

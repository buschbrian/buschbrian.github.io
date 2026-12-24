// Fetches one terrain tile or one photo and gets it ready to draw, away from the page's own thread.
const SIDE = 512, canvas = new OffscreenCanvas(SIDE, SIDE), pen = canvas.getContext("2d", { willReadFrequently: true });

// The corners of the drawn mesh lie between four heights. Past the edge of the tile the slope is carried on.
// The outer ring repeats the edge, for the skirt that hides the cracks between tiles.
function corners(z, cells) {
  const side = cells + 3, step = SIDE / cells, out = new Float32Array(side * side);
  let low = Infinity, high = -Infinity;
  for (let r = 0, i = 0; r < side; r++) for (let c = 0; c < side; c++, i++) {
    const h = Math.min(Math.max(c - 1, 0), cells) * step - .5, v = Math.min(Math.max(r - 1, 0), cells) * step - .5;
    const a = Math.min(Math.max(Math.floor(h), 0), SIDE - 2), b = Math.min(Math.max(Math.floor(v), 0), SIDE - 2), u = h - a, w = v - b, k = b * SIDE + a;
    out[i] = (z[k] * (1 - u) + z[k + 1] * u) * (1 - w) + (z[k + SIDE] * (1 - u) + z[k + SIDE + 1] * u) * w;
    low = Math.min(low, out[i]);
    high = Math.max(high, out[i]);
  }
  return { mesh: out, low, high };
}

async function terrain({ url, cell, cells }) {
  const answer = await fetch(url);
  if (answer.status === 404) return [{ missing: true }];
  if (!answer.ok) throw new Error(`Terrain ${answer.status}`);
  const image = await createImageBitmap(await answer.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  pen.drawImage(image, 0, 0);
  image.close();
  const { data } = pen.getImageData(0, 0, SIDE, SIDE), z = new Float32Array(SIDE * SIDE);
  for (let i = 0, k = 0; i < z.length; i++, k += 4) z[i] = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768;
  if (!cells) return [{ z }, [z.buffer]];
  const lean = new Uint8Array(SIDE * SIDE * 2);
  // The root of the slope keeps gentle ground smooth in one byte. 4 is a slope of 76 degrees.
  const pack = v => Math.round(127.5 + 127 * Math.sign(v) * Math.sqrt(Math.min(1, Math.abs(v) / 4)));
  for (let r = 0, i = 0; r < SIDE; r++) {
    const up = r ? SIDE : 0, down = r < SIDE - 1 ? SIDE : 0;
    for (let c = 0; c < SIDE; c++, i++) {
      const west = c ? 1 : 0, east = c < SIDE - 1 ? 1 : 0;
      lean[2 * i] = pack((z[i + east] - z[i - west]) / ((east + west) * cell));
      lean[2 * i + 1] = pack((z[i - up] - z[i + down]) / ((up + down) / SIDE * cell));
    }
  }
  const shape = corners(z, cells);
  return [{ z, lean, ...shape }, [z.buffer, lean.buffer, shape.mesh.buffer]];
}

// One picture put together from the map tiles that cover a terrain tile.
async function photo({ urls }) {
  const n = Math.sqrt(urls.length), sheet = new OffscreenCanvas(256 * n, 256 * n), brush = sheet.getContext("2d");
  let found = 0;
  await Promise.all(urls.map(async (url, i) => {
    const answer = await fetch(url).catch(() => null);
    if (!answer?.ok) return;
    const image = await createImageBitmap(await answer.blob()).catch(() => null);
    if (!image) return;
    brush.drawImage(image, 256 * (i % n), 256 * Math.floor(i / n));
    image.close();
    found++;
  }));
  if (!found) return [{ missing: true }];
  const picture = sheet.transferToImageBitmap();
  return [{ picture }, [picture]];
}

onmessage = async ({ data }) => {
  try {
    const [result, moved = []] = await (data.urls ? photo(data) : terrain(data));
    postMessage({ id: data.id, ...result }, moved);
  } catch (error) {
    postMessage({ id: data.id, error: String(error) });
  }
};

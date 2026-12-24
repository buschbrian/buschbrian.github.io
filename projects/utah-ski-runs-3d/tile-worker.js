// Fetches one terrain tile and turns its colors into heights and slopes, away from the page's own thread.
const SIDE = 512, canvas = new OffscreenCanvas(SIDE, SIDE), pen = canvas.getContext("2d", { willReadFrequently: true });

onmessage = async ({ data: { id, url, cell } }) => {
  try {
    const answer = await fetch(url);
    if (answer.status === 404) return postMessage({ id, missing: true });
    if (!answer.ok) throw new Error(`Terrain ${answer.status}`);
    const image = await createImageBitmap(await answer.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    pen.drawImage(image, 0, 0);
    image.close();
    const { data } = pen.getImageData(0, 0, SIDE, SIDE), z = new Float32Array(SIDE * SIDE), lean = new Uint8Array(SIDE * SIDE * 2);
    for (let i = 0, k = 0; i < z.length; i++, k += 4) z[i] = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768;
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
    postMessage({ id, z, lean }, [z.buffer, lean.buffer]);
  } catch (error) {
    postMessage({ id, error: String(error) });
  }
};

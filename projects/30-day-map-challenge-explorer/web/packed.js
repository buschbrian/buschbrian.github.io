// Unpacks the large data files that scripts/map-challenge-explorer/pack.py makes, back to the arrays the days read.
//
// A file is "PACK", the length of a JSON header, the header, and then one block of bytes per field. Numbers are kept
// as the difference from a neighbor, with their high bytes together and their low bytes together, because gzip
// shrinks those best.
const TYPES = { u1: Uint8Array, u2: Uint16Array, f4: Float32Array };

export const isPacked = (data) => data.byteLength > 8 && new DataView(data).getUint32(0) === 0x5041434b;

export function unpack(data) {
  const size = new DataView(data).getUint32(4, true), bytes = new Uint8Array(data);
  const { n, groups, fields } = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + size)));
  const order = groups && shuffle(n, groups);
  const out = new ArrayBuffer(fields.reduce((sum, f) => sum + n * f.comps * TYPES[f.type].BYTES_PER_ELEMENT, 0));
  let from = 8 + size, to = 0;
  for (const { type, comps, planes, lo, step, cols, delta } of fields) {
    const values = new TYPES[type](out, to, n * comps);
    const row = cols && new Int32Array(cols);   // the row above, in a grid
    for (let c = 0; c < comps; c++) {
      let last = 0;
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (let p = 0; p < planes; p++) v = (v << 8) | bytes[from + p * n + i];
        if (delta) {
          v = (v >>> 1) ^ -(v & 1);
          if (cols) {
            const x = i % cols;
            last = x ? last + v : v;   // the running change along this row
            v = row[x] += last;
          } else v = last += v;
        }
        values[(order ? order[i] : i) * comps + c] = step ? lo + v * step : v;
      }
      from += planes * n;
    }
    to += values.byteLength;
  }
  return out;
}

// Points are stored next to their neighbors. The page draws only the first part of a group when it is far away, so
// each group goes back to a random order, which is the same every time.
function shuffle(n, groups) {
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  let seed = 1;
  for (let g = 0; g + 1 < groups.length; g++) {
    for (let i = groups[g + 1] - 1, first = groups[g]; i > first; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = first + Math.floor(seed / 4294967296 * (i - first + 1)), kept = order[i];
      order[i] = order[j]; order[j] = kept;
    }
  }
  return order;
}

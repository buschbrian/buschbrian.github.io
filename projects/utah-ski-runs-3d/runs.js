// Opens data/runs.json and data/runs.bin. pipeline/pack.mjs describes the format.
// Each run becomes an object with the columns of the file, and `lines`: one { points, slopes, offs } for each part.
// points are [x, y] in local metres, slopes are degrees, and an off angle is null on nearly level ground.
export function openRuns({ columns, resorts }, buffer) {
  const at = columns.indexOf("parts"), counts = resorts.flatMap(r => r.runs.flatMap(row => row[at]));
  const points = counts.reduce((n, c) => n + c[0], 0), samples = counts.reduce((n, c) => n + c[1], 0);
  const xy = new Int16Array(buffer, 0, points * 2), slope = new Uint8Array(buffer, points * 4, samples), off = new Uint8Array(buffer, points * 4 + samples, samples);
  let p = 0, s = 0;
  return resorts.map(resort => ({
    ...resort,
    runs: resort.runs.map(row => {
      const { parts, ...run } = Object.fromEntries(columns.map((name, i) => [name, row[i]]));
      run.lines = parts.map(([n, m]) => {
        const line = {
          points: Array.from({ length: n }, (_, i) => [xy[(p + i) * 2] / 2, xy[(p + i) * 2 + 1] / 2]),
          slopes: Array.from(slope.subarray(s, s + m), v => v / 2),
          offs: Array.from(off.subarray(s, s + m), v => v === 255 ? null : v),
        };
        p += n; s += m;
        return line;
      });
      return run;
    }),
  }));
}

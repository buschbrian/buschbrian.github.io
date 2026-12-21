// Star and Sun positions for a time and place. Angles are in degrees and times are in milliseconds.
const RAD = Math.PI / 180;
const DAY = 86400000;

// Rotation from star catalog directions (J2000) to the sky at one place: x east, y up, z south.
// The nine values are in row order.
export function skyMatrix(ms, lat, lon) {
  const days = ms / DAY + 2440587.5 - 2451545;
  const t = days / 36525;
  const arc = RAD / 3600;
  const zeta = (2306.2181 * t + 0.30188 * t * t) * arc;
  const z = (2306.2181 * t + 1.09468 * t * t) * arc;
  const theta = (2004.3109 * t - 0.42665 * t * t) * arc;
  const [cz, sz, ct, st, cx, sx] = [Math.cos(z), Math.sin(z), Math.cos(theta), Math.sin(theta), Math.cos(zeta), Math.sin(zeta)];
  const p = [
    [cz * ct * cx - sz * sx, -cz * ct * sx - sz * cx, -cz * st],
    [sz * ct * cx + cz * sx, -sz * ct * sx + cz * cx, -sz * st],
    [st * cx, -st * sx, ct],
  ];
  const turn = (280.46061837 + 360.98564736629 * days + 0.000387933 * t * t + lon) * RAD;
  const [cl, sl, cp, sp] = [Math.cos(turn), Math.sin(turn), Math.cos(lat * RAD), Math.sin(lat * RAD)];
  const south = [cl, sl, 0];
  const east = [-sl, cl, 0];
  const rows = [east, [cp * south[0], cp * south[1], sp], [sp * south[0], sp * south[1], -cp]];
  return rows.flatMap((r) => [0, 1, 2].map((c) => r[0] * p[0][c] + r[1] * p[1][c] + r[2] * p[2][c]));
}

export function horizontal(matrix, ra, dec) {
  const v = [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];
  const [x, y, z] = [0, 3, 6].map((r) => matrix[r] * v[0] + matrix[r + 1] * v[1] + matrix[r + 2] * v[2]);
  return { azimuth: (Math.atan2(x, -z) / RAD + 360) % 360, altitude: Math.asin(Math.max(-1, Math.min(1, y))) / RAD };
}

export function sunAltitude(ms, lat, lon) {
  const n = ms / DAY + 2440587.5 - 2451545;
  const g = (357.528 + 0.9856003 * n) * RAD;
  const l = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.0000004 * n) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const h = (280.46061837 + 360.98564736629 * n + lon) * RAD - ra;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(h)) / RAD;
}

const clock = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

// Milliseconds that Mountain Time is ahead of UTC at a time. The value is negative.
function mountainOffset(ms) {
  const p = Object.fromEntries(clock.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

export function fromMountain(date, hour = 0, minute = 0) {
  const [y, m, d] = date.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, hour, minute);
  return wall - mountainOffset(wall - mountainOffset(wall));
}

// The fully dark part of the night that starts on a date: the Sun is 18 degrees or more below the horizon.
export function darkHours(date, lat, lon) {
  const noon = fromMountain(date, 12);
  const cross = (a, b) => {
    const dark = sunAltitude(b, lat, lon) < -18;
    for (let i = 0; i < 24; i++) {
      const m = (a + b) / 2;
      if (sunAltitude(m, lat, lon) < -18 === dark) b = m;
      else a = m;
    }
    return b;
  };
  let start = null, end = null;
  for (let t = noon; t < noon + DAY && end === null; t += 600000) {
    const now = sunAltitude(t, lat, lon) < -18, next = sunAltitude(t + 600000, lat, lon) < -18;
    if (!now && next) start = cross(t, t + 600000);
    if (now && !next) end = cross(t, t + 600000);
  }
  return { start, end };
}

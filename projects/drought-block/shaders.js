// The block is a box of numbers: east, south and time. A ray walks through it until the drought is as bad as the chosen class.
// Every point here is in the block's own space, with the middle of the floor at zero, so the page and the explorer can share it.
const common = /* glsl */`
precision highp sampler3D;
uniform sampler3D uVol, uCover, uBlocks;
uniform sampler2D uEdge;
uniform vec3 uSize, uSun, uSunInk, uSkyInk, uBounce, uCell, uBlockCell;
uniform float uIso, uCut, uSeed, uSoft, uSheen;
uniform vec3 uInks[5];

vec3 place(vec3 p) { return vec3(p.x / uSize.x + 0.5, p.z / uSize.z + 0.5, p.y / uSize.y); }
float level(vec3 p) { return textureLod(uVol, place(p), 0.0).r * 5.0; }
float edgeAt(vec2 p) { return textureLod(uEdge, p / uSize.xz + 0.5, 0.0).r; }
// Interleaved gradient noise spreads the error of a few samples evenly, and the seed moves it for each frame that is averaged.
// Where one frame has to do, PLAIN gives every pixel the same samples, which is smoother than noise.
#ifdef PLAIN
float grain(vec2 p, float k) { return k == 2.0 ? 0.0 : 0.5; }
#else
float grain(vec2 p, float k) { return fract(52.9829189 * fract(dot(p + 5.588238 * (uSeed + k * 17.0), vec2(0.06711056, 0.00583715)))); }
#endif

// Share of the space near a point that is at the chosen class or worse and below the cut.
float cover(vec3 p, float lod) {
  if (p.y < 0.0 || p.y > uCut) return 0.0;
  vec3 q = place(p);
  if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 0.0;
  vec4 c = textureLod(uCover, q, lod);
  float t = clamp(uIso - 1.5, 0.0, 3.0);
  return t < 1.0 ? mix(c.r, c.g, t) : t < 2.0 ? mix(c.g, c.b, t - 1.0) : mix(c.b, c.a, t - 2.0);
}
void frame(vec3 n, out vec3 a, out vec3 b) { a = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0))); b = cross(n, a); }

float sunlight(vec3 p, vec3 n, vec2 xy) {
  vec3 a, b;
  frame(uSun, a, b);
  float turn = 6.2832 * grain(xy, 1.0), wide = sqrt(grain(xy, 2.0)) * uSoft;
  vec3 d = normalize(uSun + (a * cos(turn) + b * sin(turn)) * wide);
  float s = 1.6 + 1.4 * grain(xy, 3.0), step = 1.7, dark = 0.0;
  for (int i = 0; i < SUN_STEPS; i++) {
    vec3 q = p + n * 0.9 + d * s;
    if (q.y > uCut || dark > 5.0) break;
    dark += cover(q, clamp(log2(step / 2.4), 0.0, 3.0)) * step * 0.55;
    s += step;
    step *= 1.17;
  }
  return exp(-dark);
}
float openSky(vec3 p, vec3 n, vec2 xy) {
  vec3 a, b;
  frame(n, a, b);
  float dark = 0.0, turn = 6.2832 * grain(xy, 4.0);
  for (int i = 0; i < SKY_RAYS; i++) {
    float k = turn + 6.2832 * float(i) / float(SKY_RAYS), up = 0.35 + 0.6 * fract(float(i) * 0.618 + grain(xy, 5.0));
    vec3 d = normalize(n * up + (a * cos(k) + b * sin(k)) * sqrt(1.0 - up * up));
    float s = 1.5 + grain(xy, 6.0), thick = 0.0;
    for (int j = 0; j < 5; j++) { thick += cover(p + n * 0.7 + d * s, float(j) * 0.8) * s * 0.42; s *= 1.9; }
    dark += 1.0 - exp(-thick);
  }
  return 1.0 - dark / float(SKY_RAYS);
}
vec3 inkOf(float v) { int i = int(clamp(floor(v - 0.5), 0.0, 4.0)); return uInks[i]; }
// Light on a matte surface. Dark corners keep some of the surface's own color, as they do in a real object.
vec3 lit(vec3 ink, vec3 p, vec3 n, vec2 xy) {
  float sun = max(0.0, dot(n, uSun));
  if (sun > 0.0) sun *= sunlight(p, n, xy);
  float sky = openSky(p, n, xy);
  vec3 deep = max(vec3(sky), ((sky * (2.0404 * ink - 0.3324) + (-4.7951 * ink + 0.6417)) * sky + (2.7552 * ink + 0.6903)) * sky);
  return ink * (uSunInk * sun + mix(uBounce, uSkyInk, 0.5 + 0.5 * n.y) * deep) + uSheen * ink.r * uSunInk * sun;
}
`;

export const blockVertex = /* glsl */`
varying vec3 vAt;
varying vec3 vEye;
void main() {
  vAt = position;
  vEye = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const blockFragment = /* glsl */`
${common}
uniform mat4 projectionMatrix, modelViewMatrix;
uniform float uPick, uLine, uYear, uFirst, uPixel;
varying vec3 vAt;
varying vec3 vEye;

bool solid(vec3 p) { return p.y < uCut && p.y > 0.0 && edgeAt(p.xz) > 0.0 && level(p) >= uIso; }

void main() {
  vec3 d = normalize(vAt - vEye), o = vEye, inv = 1.0 / (d + vec3(equal(d, vec3(0.0))) * 1e-6);
  vec3 lo = vec3(-0.5 * uSize.x, 0.0, -0.5 * uSize.z), hi = vec3(0.5 * uSize.x, uCut, 0.5 * uSize.z);
  vec3 a = (lo - o) * inv, b = (hi - o) * inv, near = min(a, b), far = max(a, b);
  float t = max(max(near.x, near.y), max(near.z, 0.0)), end = min(far.x, min(far.y, far.z)) - 1e-3;
  if (end <= t) discard;
  float flat_ = max(1e-4, length(d.xz)), stride = min(uCell.x * 0.7 / flat_, uCell.y * 0.7 / max(1e-4, abs(d.y))), last = t;
  bool hit = false;
  t += 1e-3;
  float shake = grain(gl_FragCoord.xy, 0.0);
  for (int i = 0; i < STEPS; i++) {
    if (t > end) break;
    vec3 p = o + d * t;
    float e = edgeAt(p.xz);
    if (e < 0.0) { last = t; t += max(0.12, -e * 0.96) / flat_; continue; }
    vec3 q = place(p), cell = floor(q * uSize.xzy / uBlockCell.xzy);
    if (texelFetch(uBlocks, ivec3(cell), 0).r * 5.0 < uIso) {
      vec3 c = vec3(cell.x, cell.z, cell.y) * uBlockCell + vec3(-0.5 * uSize.x, 0.0, -0.5 * uSize.z), w = max((c - o) * inv, (c + uBlockCell - o) * inv);
      float out_ = min(w.x, min(w.y, w.z)), safe = t + max(0.12, e) / flat_;
      last = t;
      t = max(t, min(out_, max(safe, t + stride))) + 2e-3;
      continue;
    }
    float v = level(p);
    if (v >= uIso) { hit = true; break; }
    last = t;
#ifdef PLAIN
    t += stride * (v > uIso - 0.2 ? 0.2 : 0.6); // slower where a thin sheet may be close
#else
    t += stride * (0.8 + 0.4 * fract(shake + float(i) * 0.618));
#endif
  }
  if (!hit) discard;
  float from = last, to = t;
  for (int i = 0; i < 7; i++) { float m = 0.5 * (from + to); if (solid(o + d * m)) to = m; else from = m; }
  vec3 p = o + d * to;
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5 + (p.y > uCut - 0.05 ? 4e-5 : 0.0), 0.0, 1.0); // the drawn map lies on top of the cut
  if (uPick > 0.5) { gl_FragColor = vec4(p, 1.0); return; }

  // The outside of the drought is smooth. Where the block itself ends, the face is a clean cut that shows every class inside.
  vec3 c = uCell * vec3(1.0, 1.4, 1.0), n = vec3(level(p - vec3(c.x, 0, 0)) - level(p + vec3(c.x, 0, 0)), (level(p - vec3(0, c.y, 0)) - level(p + vec3(0, c.y, 0))) * c.x / c.y, level(p - vec3(0, 0, c.z)) - level(p + vec3(0, 0, c.z)));
  n = normalize(n + 1e-5 * -d);
  float e = edgeAt(p.xz), wall = 0.0, v = level(p);
  if (p.y > uCut - 0.04) { n = vec3(0.0, 1.0, 0.0); wall = 1.0; }
  else if (p.y < 0.04) { n = vec3(0.0, -1.0, 0.0); wall = 1.0; }
  else if (e < 0.12 && v > uIso + 0.02) {
    vec2 g = vec2(edgeAt(p.xz + vec2(0.5, 0.0)) - edgeAt(p.xz - vec2(0.5, 0.0)), edgeAt(p.xz + vec2(0.0, 0.5)) - edgeAt(p.xz - vec2(0.0, 0.5)));
    n = normalize(vec3(-g.x, 0.0, -g.y) - d * 1e-4);
    wall = 1.0;
  }
  if (dot(n, d) > 0.0) n = normalize(n - d * (dot(n, d) + 0.02));
  vec3 ink = vec3(0.0);
  if (wall > 0.5) ink = inkOf(v + 0.02);
  else {
    // A little of what lies under the surface shows through, so a dark core reads from outside.
    float sum = 0.0, w = 1.0;
    vec3 into = normalize(d - n);
    for (int i = 0; i < 6; i++) {
      vec3 q = p + into * (0.7 + float(i) * 1.15);
      if (!solid(q)) break;
      ink += inkOf(max(uIso, level(q)) + 0.02) * w; sum += w; w *= 0.74;
    }
    ink = sum > 0.0 ? ink / sum : inkOf(uIso + 0.02);
  }
  // A fine line at each January 1, and a stronger one every five years.
  float size = distance(p, o) * uPixel, years = (p.y - uFirst) / uYear, slope = sqrt(max(0.02, 1.0 - n.y * n.y));
  float away = abs(years - round(years)) * uYear / slope, five = step(abs(mod(round(years) + 0.5, 5.0) - 0.5), 0.1);
  float line = (1.0 - smoothstep(0.4, 1.3, away / size)) * clamp(uYear * 0.11 / size, 0.0, 1.0) * step(0.2, slope);
  ink *= 1.0 - uLine * line * mix(0.42, 0.80, five);
  vec3 col = lit(ink, p, n, gl_FragCoord.xy);
  // A soft window of light, low on the surface like satin.
  vec3 r = reflect(d, n);
  float fresnel = 0.035 + 0.5 * pow(1.0 - max(0.0, dot(n, -d)), 5.0);
  col += fresnel * smoothstep(0.05, 0.95, dot(r, normalize(uSun + vec3(0.0, 0.35, 0.0)))) * uSunInk * 0.55 * (0.3 + 0.7 * wall);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export const flatVertex = /* glsl */`
varying vec3 vAt;
void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const floorFragment = /* glsl */`
${common}
uniform vec3 uPaper, uLand;
uniform float uPick, uReach;
varying vec3 vAt;
void main() {
  if (uPick > 0.5) { gl_FragColor = vec4(vAt, 1.0); return; }
  float e = edgeAt(vAt.xz), wide = max(0.05, fwidth(e));
  vec2 q = abs(vAt.xz) / (uSize.xz * 0.5);
  if (max(q.x, q.y) > 1.0) e = -1.0;
  vec3 ink = mix(uPaper, uLand, smoothstep(-wide, wide, e));
  vec3 p = vec3(vAt.x, 0.02, vAt.z), n = vec3(0.0, 1.0, 0.0);
  float sun = sunlight(p, n, gl_FragCoord.xy), sky = openSky(p, n, gl_FragCoord.xy);
  vec3 open_ = uSunInk * uSun.y + uSkyInk, light = uSunInk * uSun.y * sun + uSkyInk * sky;
  float far = smoothstep(uReach * 0.35, uReach, length(vAt.xz));
  gl_FragColor = vec4(mix(ink * light / open_, uPaper, far), 1.0);
  #include <colorspace_fragment>
}`;

// The face of the cut. It reads the 2 km map of one week and rounds the corners between cells, so the drawn edges stay crisp.
export const plateFragment = /* glsl */`
${common}
uniform sampler2D uWeek;
uniform vec2 uGrid;
uniform float uPick, uBare, uFaint;
uniform vec3 uLand;
varying vec3 vAt;
void main() {
  float e = edgeAt(vAt.xz);
  if (e < 0.0) discard;
  if (uPick > 0.5) { gl_FragColor = vec4(vAt, 1.0); return; }
  vec2 uv = (vAt.xz / uSize.xz + 0.5) * uGrid - 0.5, f = fract(uv);
  ivec2 i = ivec2(floor(uv)), top = ivec2(uGrid) - 1;
  vec4 v = 255.0 * vec4(texelFetch(uWeek, clamp(i, ivec2(0), top), 0).r, texelFetch(uWeek, clamp(i + ivec2(1, 0), ivec2(0), top), 0).r, texelFetch(uWeek, clamp(i + ivec2(0, 1), ivec2(0), top), 0).r, texelFetch(uWeek, clamp(i + ivec2(1, 1), ivec2(0), top), 0).r);
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  float soft = clamp(max(fwidth(uv.x), fwidth(uv.y)) * 0.6, 0.02, 0.5);
  vec3 ink = uLand;
  float alpha = uBare;
  for (int k = 0; k < 5; k++) {
    float s = smoothstep(0.5 - soft, 0.5 + soft, dot(w, step(float(k) + 0.5, v)));
    ink = mix(ink, uInks[k], s);
    alpha = mix(alpha, float(k) + 1.5 > uIso ? 1.0 : uFaint, s);
  }
  gl_FragColor = vec4(ink, alpha); // flat color, so the map matches its key
  #include <colorspace_fragment>
}`;

// The core sample: one place in every week, as a slim square column.
export const coreFragment = /* glsl */`
uniform sampler2D uCore;
uniform vec3 uInks[5], uLand;
uniform float uTop, uCut, uWeeks;
varying vec3 vAt;
varying vec3 vSide;
void main() {
  if (vAt.y > uCut) discard;
  float v = 255.0 * texelFetch(uCore, ivec2(int(clamp(vAt.y / uTop * uWeeks, 0.0, uWeeks - 1.0)), 0), 0).r;
  vec3 ink = v < 0.5 ? uLand : uInks[int(v - 0.5)];
  gl_FragColor = vec4(ink * (0.86 + 0.3 * vSide.x + 0.16 * vSide.y), 1.0);
  #include <colorspace_fragment>
}`;
export const coreVertex = /* glsl */`
uniform vec3 uAt;
uniform float uHalf;
varying vec3 vAt;
varying vec3 vSide;
void main() { vAt = vec3(uAt.x + position.x * uHalf, position.y, uAt.z + position.z * uHalf); vSide = abs(normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(vAt, 1.0); }`;

export const quadVertex = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const blendFragment = /* glsl */`uniform sampler2D uNew, uOld; uniform float uShare; varying vec2 vUv; void main() { gl_FragColor = mix(texture2D(uOld, vUv), texture2D(uNew, vUv), uShare); }`;
export const showFragment = /* glsl */`
uniform sampler2D uPicture;
varying vec2 vUv;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 c = max(vec3(0.0), texture2D(uPicture, vUv).rgb);
  c = mix(c, 1.0 - exp(-(c - 0.8) * 5.0) * 0.2, step(0.8, c)); // bright light bends toward white instead of clipping
  c = min(c, vec3(1.0));
  vec2 q = vUv - 0.5;
  c *= 1.0 - 0.10 * smoothstep(0.35, 0.85, length(q));
  gl_FragColor = sRGBTransferOETF(vec4(c, 1.0));
  gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
}`;

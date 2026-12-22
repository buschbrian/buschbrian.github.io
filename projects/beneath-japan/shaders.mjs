// GLSL for the Beneath Japan scene.
//
// How it fits together: every object stores plain map data (position, depth below sea level)
// and the vertex shaders turn that into a place in the scene. The lift, the depth scale and the
// cut are uniforms, which are values shared by all shaders. Changing one number moves every
// object on the graphics card, and no geometry is built again.

// Shared by all shaders. BOX is the map window in km: west, north, east, south.
export const common = (box, floor) => `
uniform sampler2D uElev;
uniform vec2 uElevSize;
uniform float uRelief, uScale, uLift, uLand;
uniform vec4 uCut; // normal x, normal z, offset, on
uniform vec4 uFront; // the same for a cut through the lifted surface only
const vec4 BOX = vec4(${box.map(v => v.toFixed(3)).join(", ")});
const float FLOOR = ${floor.toFixed(1)};

vec2 mapUv(vec2 xz) { return (xz - BOX.xy) / (BOX.zw - BOX.xy); }

// Height of the land or seafloor in km. The texel centers sit on the grid nodes.
float elevation(vec2 xz) {
  vec2 t = clamp(mapUv(xz), 0.0, 1.0);
  return texture2D(uElev, (t * (uElevSize - 1.0) + 0.5) / uElevSize).r;
}

// Scene height of a point at depth d. The surface is exaggerated and the depth is not, so the
// first 100 km ease from one scale to the other. Shallow points stay under the seafloor.
float warpY(float e, float d) {
  float below = max(d + e, 0.5);
  float w = clamp(1.0 - below / 100.0, 0.0, 1.0);
  return -(below - e) * uScale + e * (uRelief - uScale) * w;
}

// The reverse: true depth below sea level for a scene height.
float depthAt(float e, float y) {
  float below = (e * uRelief - y) / (uScale + e * (uRelief - uScale) / 100.0);
  if (below > 100.0) below = e - y / uScale;
  return below - e;
}

bool cutAway(vec2 xz) { return uCut.w > 0.5 && dot(uCut.xy, xz) > uCut.z; }
bool sheetAway(vec2 xz) { return cutAway(xz) || (uFront.w > 0.5 && dot(uFront.xy, xz) > uFront.z); }
`;

// Only fragment shaders can compare neighboring pixels, so this part is separate.
export const pixels = `
// An antialiased line where v is a whole number. fwidth is the change of v across one pixel.
float lineAt(float v, float width) {
  float w = max(fwidth(v), 1e-6);
  // Lines closer together than a few pixels fade out, or they flicker.
  return (1.0 - smoothstep(width - 0.5, width + 0.5, abs(fract(v - 0.5) - 0.5) / w)) * (1.0 - smoothstep(0.12, 0.35, w));
}
`;

const finish = `
  #include <colorspace_fragment>
`;

// Land and seafloor. Light is baked into the texture by prepare_layers.py.
export const surfaceVertex = `
varying vec3 vWorld;
varying float vE;
varying vec2 vUv;
void main() {
  vE = position.y;
  vWorld = vec3(position.x, vE * uRelief + uLift, position.z);
  vec2 m = mapUv(position.xz);
  vUv = vec2(m.x, 1.0 - m.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;
// The sea is the painted seafloor with a water surface shaded on top. The seafloor sets the blue.
// The ripples are only texture: they show no real waves.
const sea = `
float hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// The slope of a smooth random surface.
vec2 slope(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = hash2(i), b = hash2(i + vec2(1, 0)), c = hash2(i + vec2(0, 1)), d = hash2(i + vec2(1, 1));
  return du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx);
}
// Ripples of one size, longer across the wind than along it. They fade out before they get
// smaller than a few pixels, or they would flicker.
vec2 ripples(vec2 xz, float size, float turn, float pixel) {
  vec2 wind = vec2(cos(turn), sin(turn)), across = vec2(-wind.y, wind.x);
  vec2 g = slope(vec2(dot(xz, wind), dot(xz, across) * 0.38) / size);
  return (wind * g.x + across * g.y * 0.38) * (1.0 - smoothstep(0.12, 0.45, pixel / size));
}
vec3 water(vec3 floorColor, vec3 at, float e, vec3 view) {
  float pixel = length(fwidth(at.xz));
  vec2 g = ripples(at.xz, 64.0, 0.62, pixel) * 0.40 + ripples(at.xz, 27.0, 0.45, pixel) * 0.34 + ripples(at.xz, 11.0, 0.80, pixel) * 0.24 + ripples(at.xz, 4.5, 0.30, pixel) * 0.18;
  vec3 n = normalize(vec3(-g.x * 0.16, 1.0, -g.y * 0.16));
  // Richer blues, with clearer and greener water over the shelves.
  vec3 color = max(mix(vec3(dot(floorColor, vec3(0.21, 0.72, 0.07))), floorColor, 1.22), 0.0);
  color = mix(color, vec3(0.075, 0.420, 0.440), 0.34 * exp(e / 0.12));
  color *= 1.0 + (g.x * 0.8 + g.y * 0.6) * 0.36;
  // At a low angle water mirrors the sky.
  float mirror = pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 4.0);
  color = mix(color, vec3(0.10, 0.27, 0.40), mirror * 0.45);
  // Sunlight from the northwest, like the light on the land.
  vec3 middle = normalize(normalize(vec3(-0.58, 0.62, -0.46)) + view);
  float glint = max(dot(n, middle), 0.0);
  color += vec3(0.38, 0.66, 0.80) * (pow(glint, 40.0) * 0.030 + pow(glint, 300.0) * 0.110);
  // Pale water along the shore.
  return mix(color, vec3(0.50, 0.74, 0.74), 0.42 * exp(e / 0.018));
}
`;
// Shaking on the ground, from a ShakeMap grid of the selected earthquake. The classes are the steps
// of the intensity scale, IV to IX, and a thin line marks each edge. A code in the grid stands for
// 1 + (code + 0.5) / 24. At sea there is nobody to feel it, so only the lines go there.
const shaking = `
uniform sampler2D uShake;
uniform vec4 uShakeBox; // x and z of the first texel, x and z of the last
uniform vec2 uShakeSize;
uniform float uShakeOn;
uniform vec3 uShakeRamp[6];
vec3 shaken(vec3 color, vec2 xz, float e) {
  vec2 t = (xz - uShakeBox.xy) / (uShakeBox.zw - uShakeBox.xy);
  vec2 rim = min(t, 1.0 - t) * uShakeSize;
  float inside = smoothstep(0.0, 4.0, min(rim.x, rim.y));
  float level = 1.0 + (texture2D(uShake, (clamp(t, 0.0, 1.0) * (uShakeSize - 1.0) + 0.5) / uShakeSize).r * 255.0 + 0.5) / 24.0;
  float w = max(fwidth(level), 1e-5), at = level + 0.5, k = clamp(floor(at), 3.0, 10.0);
  // The color of a class, blended over one pixel at its edge.
  vec3 low = uShakeRamp[int(clamp(k - 5.0, 0.0, 5.0))], high = uShakeRamp[int(clamp(k - 4.0, 0.0, 5.0))];
  float up = smoothstep(-0.7, 0.7, (at - k) / w), cover = k < 3.5 ? 0.0 : k < 4.5 ? up : 1.0;
  vec3 tint = k < 4.5 ? high : mix(low, high, up);
  float light = dot(color, vec3(0.30, 0.59, 0.11));
  float land = smoothstep(-0.02, 0.02, e);
  // The rest of the land turns gray, so that all color on it is shaking.
  color = mix(color, vec3(0.92, 0.97, 1.0) * light * 0.80, land * uShakeOn * 0.85);
  vec3 painted = tint * (0.40 + 1.25 * light);
  color = mix(color, painted, cover * land * inside * uShakeOn * 0.86);
  float line = lineAt(at, 0.7) * step(3.9, at) * inside * uShakeOn;
  return mix(color, mix(tint * 0.9 + 0.12, vec3(0.10, 0.05, 0.05), land), line * mix(0.70, 0.55, land));
}
`;
export const surfaceFragment = `
uniform sampler2D uRelMap;
uniform float uDim;
varying vec3 vWorld;
varying float vE;
varying vec2 vUv;
` + sea + shaking + `
void main() {
  if (sheetAway(vWorld.xz) || uLand < 0.02) discard;
  float coast = 1.0 - smoothstep(0.4, 1.5, abs(vE) / max(fwidth(vE), 1e-6));
  vec3 color;
  if (gl_FrontFacing) {
    color = texture2D(uRelMap, vUv).rgb;
    if (vE < 0.0) color = water(color, vWorld, vE, normalize(cameraPosition - vWorld));
    if (uShakeOn > 0.0) color = shaken(color, vWorld.xz, vE);
    color = mix(color, vec3(0.86, 0.92, 0.90), coast * 0.35);
    color *= uDim;
  } else {
    color = mix(vec3(0.010, 0.020, 0.030), vec3(0.030, 0.045, 0.055), step(0.0, vE));
    color = mix(color, vec3(0.45, 0.62, 0.68), coast * 0.8);
  }
  gl_FragColor = vec4(color, uLand);` + finish + `}`;

// The 2011 tsunami from prepare_tsunami.py: a second sea surface over the painted one. Each layer
// of the texture is one moment. It holds the square root of the height, so low waves keep their
// detail. uTall is the scene height in km of one meter of water, so the waves are far too tall.
const tsunami = `
uniform highp sampler2DArray uWave;
uniform vec4 uWaveSize; // columns, rows, frames, height of the highest code in m
uniform float uFrame, uTall;
float frameAt(vec2 m, float layer) {
  float v = (texture(uWave, vec3(m, layer)).r * 255.0 - 127.5) / 127.0;
  return sign(v) * v * v * uWaveSize.w;
}
float waveAt(vec2 m) {
  float f = clamp(uFrame, 0.0, uWaveSize.z - 1.0), a = floor(f);
  return mix(frameAt(m, a), frameAt(m, min(a + 1.0, uWaveSize.z - 1.0)), f - a);
}
`;
export const waveVertex = tsunami + `
varying vec3 vWorld;
varying vec2 vSlope;
varying float vH;
void main() {
  vec2 m = mapUv(position.xz), cell = 1.0 / uWaveSize.xy, size = (BOX.zw - BOX.xy) * cell;
  vH = waveAt(m);
  vSlope = vec2(waveAt(m + vec2(cell.x, 0.0)) - waveAt(m - vec2(cell.x, 0.0)), waveAt(m + vec2(0.0, cell.y)) - waveAt(m - vec2(0.0, cell.y))) / (2.0 * size) * uTall;
  // At the edge of the map the water returns to sea level, or it would hang in the air there.
  vec2 rim = min(position.xz - BOX.xy, BOX.zw - position.xz);
  vWorld = vec3(position.x, vH * uTall * smoothstep(0.0, 14.0, min(rim.x, rim.y)) + uLift, position.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;
export const waveFragment = `
uniform vec3 uWaveRamp[5]; // lowest, low, level, high, highest
varying vec3 vWorld;
varying vec2 vSlope;
varying float vH;
void main() {
  if (sheetAway(vWorld.xz) || uLand < 0.02 || elevation(vWorld.xz) > 0.0) discard;
  // The colors run with the square root of the height and are full at 4 m.
  float s = sign(vH) * sqrt(min(abs(vH) / 4.0, 1.0)), at = (s + 1.0) * 2.0;
  vec3 color = uWaveRamp[0];
  for (int i = 1; i < 5; i++) color = mix(color, uWaveRamp[i], clamp(at - float(i - 1), 0.0, 1.0));
  vec3 n = normalize(vec3(-vSlope.x, 1.0, -vSlope.y)), view = normalize(cameraPosition - vWorld);
  float sun = clamp(dot(n, normalize(vec3(-0.58, 0.62, -0.46))), 0.0, 1.0) / 0.64;
  color *= 0.55 + 0.45 * sun;
  float glint = max(dot(n, normalize(normalize(vec3(-0.58, 0.62, -0.46)) + view)), 0.0);
  color += vec3(0.60, 0.80, 0.86) * pow(glint, 60.0) * 0.22 * smoothstep(0.1, 0.5, abs(s));
  gl_FragColor = vec4(color, mix(0.05, 0.94, smoothstep(0.10, 0.62, abs(s))) * uLand);` + finish + `}`;

// The cut edge of the surface sheet: a thin band that gives the lifted land some body.
export const rimVertex = `
uniform vec2 uA, uB;
varying vec2 vXZ;
varying float vT;
varying float vE;
void main() {
  vXZ = mix(uA, uB, position.x);
  vE = elevation(vXZ);
  vT = position.y;
  float y = vE * uRelief + uLift - (1.0 - vT) * 11.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(vXZ.x, y, vXZ.y, 1.0);
}`;
export const rimFragment = `
uniform float uSide;
varying vec2 vXZ;
varying float vT;
varying float vE;
void main() {
  if ((uSide > 0.5 && sheetAway(vXZ)) || uLand < 0.02) discard;
  vec3 color = mix(vec3(0.050, 0.065, 0.080), vec3(0.24, 0.20, 0.15), smoothstep(-0.4, 0.1, vE));
  color = mix(color * 0.45, color, vT);
  color = mix(color, vec3(0.80, 0.80, 0.74), smoothstep(0.90, 0.97, vT) * 0.55);
  gl_FragColor = vec4(color, uLand);` + finish + `}`;

// The cut face and the far walls of the block. The face reads the plate textures at each pixel,
// so the plates are filled in correctly for any cut direction.
export const faceVertex = `
uniform vec2 uA, uB;
varying vec3 vWorld;
varying float vRun;
void main() {
  vec2 xz = mix(uA, uB, position.x);
  vRun = position.x * distance(uA, uB);
  float top = max(elevation(xz) * uRelief, 0.0);
  vWorld = vec3(xz.x, mix(-FLOOR * uScale, top, position.y), xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;
export const faceFragment = `
uniform sampler2D uPac, uPhs;
uniform vec2 uPlateSize;
uniform vec3 uPacColor, uPhsColor;
uniform float uSide, uFill, uPlates, uWater;
varying vec3 vWorld;
varying float vRun;

vec4 plate(sampler2D map, float d, float px, vec3 tint) {
  vec2 m = mapUv(vWorld.xz);
  vec4 p = texture2D(map, (vec2(m.x, 1.0 - m.y) * (uPlateSize - 1.0) + 0.5) / uPlateSize);
  float inside = smoothstep(-px, px, d - p.x) * smoothstep(-px, px, p.y - d) * smoothstep(0.42, 0.58, p.z);
  float t = clamp((d - p.x) / max(p.y - p.x, 1.0), 0.0, 1.0);
  vec3 color = mix(tint * 0.95, tint * 0.22, sqrt(t));
  float rim = 1.0 - smoothstep(1.0, 2.4, abs(d - p.x) / px);
  color = mix(color, tint * 1.5 + 0.25, rim);
  // Slab2 stops at the trench. Past it the plate is hatched, because that part is a sketch.
  float hatch = smoothstep(0.35, 0.65, abs(fract((vRun + vWorld.y) / 26.0) - 0.5) * 2.0);
  float sketch = 1.0 - smoothstep(0.35, 0.65, p.w);
  float alpha = mix(0.94, 0.20 + 0.30 * hatch, sketch);
  return vec4(color, inside * max(alpha, rim * 0.9));
}

void main() {
  if (uSide > 0.5 && cutAway(vWorld.xz)) discard;
  float e = elevation(vWorld.xz);
  vec4 result;
  float depth = depthAt(e, vWorld.y);
  float px = max(fwidth(depth), 1e-4);
  if (vWorld.y > e * uRelief) {
    if (vWorld.y > 0.0 || uWater < 0.01) discard;
    float line = 1.0 - smoothstep(0.6, 1.8, abs(vWorld.y) / max(fwidth(vWorld.y), 1e-6));
    vec3 sea = mix(vec3(0.050, 0.250, 0.340), vec3(0.012, 0.060, 0.125), smoothstep(0.0, 45.0, -vWorld.y));
    result = vec4(mix(sea, vec3(0.45, 0.68, 0.76), line), (0.62 + 0.30 * line) * uWater);
  } else {
    vec3 earth = mix(vec3(0.085, 0.068, 0.056), vec3(0.030, 0.026, 0.030), smoothstep(0.0, 45.0, depth));
    earth = mix(earth, vec3(0.012, 0.013, 0.020), smoothstep(45.0, 620.0, depth));
    result = vec4(earth, uFill);
    if (uPlates > 0.0 && uSide < 0.5) {
      vec4 a = plate(uPac, depth, px, uPacColor);
      vec4 b = plate(uPhs, depth, px, uPhsColor);
      result = mix(result, vec4(a.rgb, 1.0), a.a * uPlates);
      result = mix(result, vec4(b.rgb, 1.0), b.a * uPlates);
    }
    float grid = max(lineAt(depth / 100.0, 0.55) * step(50.0, depth), lineAt(vRun / 200.0, 0.55) * smoothstep(60.0, 100.0, depth));
    result = mix(result, vec4(0.42, 0.52, 0.58, 1.0), grid * mix(0.20, 0.16, uSide));
  }
  gl_FragColor = result;` + finish + `}`;

// A sinking plate as a solid: top, bottom and edge share one shader.
export const plateVertex = `
attribute float aDepth, aCover, aSure;
attribute vec2 aSlope;
varying vec3 vWorld, vNormal;
varying float vDepth, vCover, vSure;
void main() {
  float e = elevation(position.xz);
  vWorld = vec3(position.x, warpY(e, aDepth), position.z);
  vDepth = aDepth;
  vCover = aCover;
  vSure = aSure;
  vNormal = vec3(aSlope.x * uScale, 1.0, aSlope.y * uScale);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;
export const plateFragment = `
uniform vec3 uTint;
uniform float uPart, uOpacity; // part: 0 top, 1 bottom, 2 edge
varying vec3 vWorld, vNormal;
varying float vDepth, vCover, vSure;
void main() {
  if (vCover < 0.5 || cutAway(vWorld.xz)) discard;
  // The plate grid is coarser than the seafloor, so its triangles can cross a steep trench wall.
  if (uLift < 2.0 && uLand > 0.5 && vWorld.y > elevation(vWorld.xz) * uRelief - 1.0) discard;
  vec3 view = normalize(cameraPosition - vWorld);
  vec3 n = uPart > 1.5 ? normalize(cross(dFdx(vWorld), dFdy(vWorld))) : normalize(vNormal);
  if (dot(n, view) < 0.0) n = -n;
  float light = 0.35 + 0.75 * clamp(dot(n, normalize(vec3(-0.55, 0.70, -0.25))), 0.0, 1.0);
  float glance = pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 2.5);
  vec3 color = uTint * light + vec3(0.30, 0.45, 0.52) * glance * 0.35;
  float alpha = uPart < 0.5 ? 0.50 : uPart < 1.5 ? 0.22 : 0.40;
  alpha += glance * 0.25;
  if (uPart < 0.5) {
    float minor = lineAt(vDepth / 50.0, 0.6), major = lineAt(vDepth / 100.0, 1.0);
    float line = max(minor * 0.45, major * 0.95) * step(20.0, vDepth) * vSure;
    color = mix(color, uTint * 0.6 + vec3(0.50, 0.58, 0.62), line);
    alpha = mix(alpha, 0.95, line);
  }
  alpha *= mix(0.30, 1.0, smoothstep(0.1, 0.9, vSure)) * uOpacity;
  gl_FragColor = vec4(color, alpha);` + finish + `}`;

// Earthquakes. Each is one point that the fragment shader shades as a ball, which is far
// cheaper than 12,311 sphere meshes and looks round at any zoom.
export const quakeVertex = `
attribute float aMag, aTime, aClass;
uniform float uT0, uT1, uGlow, uPx, uMinPx, uMinMag, uPass, uSlice, uMute, uGrow;
uniform vec3 uPick; // time and magnitude of the earthquake that stays bright when the others are dark, and its size
uniform vec2 uGlass; // time and magnitude of the earthquake drawn as clear glass, in a pass of its own
uniform vec3 uRamp[6];
uniform float uOn[5], uDepth[6];
varying vec3 vColor;
varying float vHot, vR, vViewZ, vPx, vSeed;
void main() {
  vec2 xz = position.xz;
  float behind = uCut.z - dot(uCut.xy, xz);
  bool near = uCut.w < 0.5 || behind < uSlice;
  int k = int(aClass + 0.5);
  bool hide = aTime < uT0 || aTime > uT1 || aMag < uMinMag || uOn[k] < 0.5 || (uCut.w > 0.5 && behind < 0.0)
    || (uPass < 0.5 && near) || (uPass > 0.5 && uPass < 1.5 && !near);
  vHot = uGlow > 0.0 ? exp((aTime - uT1) / uGlow) : 0.0;
  bool halo = uPass > 2.5 && uPass < 3.5, glass = aTime == uGlass.x && aMag == uGlass.y;
  if (halo ? vHot < 0.03 : glass != (uPass > 3.5)) hide = true;
  if (hide) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec4 mv = viewMatrix * vec4(xz.x, warpY(elevation(xz), position.y), xz.y, 1.0);
  // Radius in km. It grows 1.7 times for each step of one in magnitude.
  float r = 3.2 * pow(10.0, 0.235 * (aMag - 4.5)) * uGrow * (1.0 + 1.3 * vHot);
  bool picked = aTime == uPick.x && aMag == uPick.y;
  if (picked) r *= uPick.z;
  else if (uMute > 0.0 && uPick.z < 1.0) r *= 0.55;
  float pixel = -mv.z / uPx;
  r = max(r, uMinPx * pixel);
  if (halo) r *= 3.2;
  vR = r;
  vViewZ = mv.z;
  // The color changes smoothly with depth, so the slope of a plate also shows inside a cluster.
  vColor = uRamp[0];
  for (int i = 1; i < 6; i++) vColor = mix(vColor, uRamp[i], clamp((position.y - uDepth[i - 1]) / (uDepth[i] - uDepth[i - 1]), 0.0, 1.0));
  if (uCut.w > 0.5) vColor *= mix(1.0, 0.45, smoothstep(uSlice, 700.0, behind));
  // Behind the fault types the earthquakes are only context: dark, with no grain or highlight.
  float mute = picked ? 0.0 : uMute;
  vColor = mix(vColor, vec3(0.030, 0.045, 0.058), mute);
  vPx = r / pixel * (1.0 - mute);
  vSeed = fract(position.x * 0.137 + position.z * 0.071) * 40.0;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = 2.0 * r / pixel;
}`;
// Light for the balls. n points out of the ball toward the viewer's side, in camera axes, so the
// key light stays at the upper left of the screen from every angle.
const light = `
float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float grain(vec3 p) { return noise(p) * 0.6 + noise(p * 2.7) * 0.28 + noise(p * 6.1) * 0.12; }

vec3 shadeBall(vec3 base, vec3 n, float px, float seed) {
  // Big balls get a fine stone grain. It is fixed to the map, so it turns with the block.
  float close = smoothstep(9.0, 26.0, px);
  if (close > 0.0) {
    vec3 at = (vec4(n, 0.0) * viewMatrix).xyz * 3.4 + seed;
    float g = grain(at), e = 0.07;
    vec3 slope = vec3(grain(at + vec3(e, 0, 0)), grain(at + vec3(0, e, 0)), grain(at + vec3(0, 0, e))) - g;
    slope = (viewMatrix * vec4(slope / e, 0.0)).xyz;
    n = normalize(n - (slope - n * dot(slope, n)) * 0.10 * close);
    base *= mix(1.0, 0.80 + 0.40 * g, close);
  }
  float key = clamp(dot(n, normalize(vec3(-0.45, 0.72, 0.55))) * 0.88 + 0.12, 0.0, 1.0);
  float sky = 0.5 + 0.5 * n.y;
  // Shadows keep their color: a darker, richer version of the base instead of gray.
  vec3 color = mix(base * (0.20 + 0.22 * base), base * 1.34, key) * (0.62 + 0.38 * sky);
  // A thin dark edge keeps balls apart where they overlap.
  float edge = 1.0 - n.z;
  color *= 1.0 - 0.62 * smoothstep(0.52, 0.94, edge) * smoothstep(1.6, 4.0, px);
  // Blue light from the plates and the deep on the lower right.
  color += vec3(0.020, 0.075, 0.120) * pow(edge, 2.0) * clamp(dot(n, vec3(0.62, -0.68, 0.38)), 0.0, 1.0);
  float shine = clamp(dot(n, normalize(vec3(-0.29, 0.47, 0.83))), 0.0, 1.0);
  color += (pow(shine, 70.0) * 0.42 + pow(shine, 14.0) * 0.07) * mix(base, vec3(1.0, 0.90, 0.74), 0.60) * smoothstep(2.0, 7.0, px);
  return color;
}
`;
const ball = `
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  p.y = -p.y;
  float rr = dot(p, p);
  if (rr > 1.0) discard;
  vec3 n = vec3(p, sqrt(1.0 - rr));
  // Write the depth of the ball, not of the flat point, so balls cut into each other.
  float vz = vViewZ + (n.z + NUDGE) * vR;
  gl_FragDepth = 0.5 + 0.5 * (projectionMatrix[2][2] * vz + projectionMatrix[3][2]) / -vz;
  float cover = clamp((1.0 - sqrt(rr)) / max(fwidth(sqrt(rr)), 1e-4), 0.0, 1.0);
`;
// uGhost above zero draws the balls a second time, faintly, over something that covers them.
export const quakeFragment = `
#define NUDGE (uGhost > 0.0 ? 0.03 : 0.0)
uniform mat4 projectionMatrix;
uniform float uGhost;
varying vec3 vColor;
varying float vHot, vR, vViewZ, vPx, vSeed;
` + light + `
void main() {` + ball + `
  vec3 color = shadeBall(vColor, n, vPx, vSeed);
  color = mix(color, vec3(1.0, 0.97, 0.90), vHot * 0.75);
  gl_FragColor = vec4(color, cover * (uGhost > 0.0 ? uGhost : 1.0));` + finish + `}`;
// The ball at the start of a great fault, as clear glass. The rim keeps its size in view, and the slip
// and the smaller earthquakes show through the middle.
export const glassFragment = `
#define NUDGE 0.0
uniform mat4 projectionMatrix;
varying vec3 vColor;
varying float vHot, vR, vViewZ, vPx, vSeed;
` + light + `
void main() {` + ball + `
  vec3 color = shadeBall(vColor * 1.25, vec3(n.xy, max(n.z, 0.5)), vPx, vSeed);
  gl_FragColor = vec4(color, cover * mix(0.10, 0.85, pow(rr, 3.0)));` + finish + `}`;
export const haloFragment = `
varying vec3 vColor;
varying float vHot, vR, vViewZ;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  if (r > 1.0) discard;
  gl_FragColor = vec4(mix(vColor, vec3(1.0, 0.9, 0.7), 0.4), pow(1.0 - r, 2.6) * vHot * 0.55);` + finish + `}`;

// Focal mechanisms. The moment tensor gives the direction of the first push at every point on a
// ball around the earthquake, so the pattern is correct from any camera.
export const mechVertex = `
attribute float aMag, aTime, aKind;
attribute vec3 aDiag, aOff;
uniform float uT0, uT1, uPx, uMinMag, uGrow;
uniform vec3 uKinds[4];
varying vec3 vColor, vDiag, vOff;
varying float vR, vViewZ, vPx;
void main() {
  vec2 xz = position.xz;
  if (aTime < uT0 || aTime > uT1 || aMag < uMinMag || cutAway(xz)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec4 mv = viewMatrix * vec4(xz.x, warpY(elevation(xz), position.y), xz.y, 1.0);
  float pixel = -mv.z / uPx;
  vR = max(5.6 * pow(10.0, 0.235 * (aMag - 4.5)) * uGrow, 4.0 * pixel);
  vViewZ = mv.z;
  vPx = vR / pixel;
  vColor = uKinds[int(aKind + 0.5)];
  vDiag = aDiag;
  vOff = aOff;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = 2.0 * vR / pixel;
}`;
export const mechFragment = `
#define NUDGE 0.0
uniform mat4 projectionMatrix;
varying vec3 vColor, vDiag, vOff;
varying float vR, vViewZ, vPx;
` + light + `
void main() {` + ball + `
  vec3 w = (vec4(n, 0.0) * viewMatrix).xyz; // view direction back to map axes
  float push = dot(vDiag, w * w) + 2.0 * (vOff.x * w.x * w.y + vOff.y * w.y * w.z + vOff.z * w.x * w.z);
  float out1 = smoothstep(-1.0, 1.0, push / max(fwidth(push), 1e-4));
  vec3 color = shadeBall(mix(vec3(0.74, 0.75, 0.72), vColor, out1), n, min(vPx, 9.0), 0.0);
  gl_FragColor = vec4(color, cover);` + finish + `}`;

// A rupture: fault patches that light up when the slip model says they moved.
export const ruptureVertex = `
attribute float aSlip, aStart, aRise;
uniform float uClock;
varying float vSlip, vFront;
varying vec2 vXZ;
varying vec3 vAt;
void main() {
  vXZ = position.xz;
  float t = clamp((uClock - aStart) / max(aRise, 1.0), 0.0, 1.0);
  vSlip = aSlip * t;
  vFront = uClock > aStart ? exp((aStart - uClock) / 9.0) : 0.0;
  vAt = vec3(vXZ.x, warpY(elevation(vXZ), position.y) + 2.0, vXZ.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
}`;
export const ruptureFragment = `
uniform vec3 uSlipLow, uSlipMid, uSlipHigh;
uniform float uSlipMax, uFade, uOver;
varying float vSlip, vFront;
varying vec2 vXZ;
varying vec3 vAt;
// True if the line from the camera to the fault passes through the land or sea surface. A small
// fault is drawn over the earthquakes around it, without the depth test, so it has to ask.
bool roofed() {
  if (uLand < 0.5) return false;
  float y = uLift;
  vec2 xz = vAt.xz;
  for (int i = 0; i < 3; i++) {
    float t = (y - vAt.y) / (cameraPosition.y - vAt.y);
    if (t <= 0.0 || t >= 1.0) return false;
    xz = mix(vAt.xz, cameraPosition.xz, t);
    y = uLift + elevation(xz) * uRelief;
  }
  return all(greaterThan(xz, BOX.xy)) && all(lessThan(xz, BOX.zw)) && !sheetAway(xz);
}
void main() {
  if (cutAway(vXZ) || (uOver > 0.5 && roofed())) discard;
  float s = clamp(vSlip / uSlipMax, 0.0, 1.0);
  vec3 color = s < 0.5 ? mix(uSlipLow, uSlipMid, s * 2.0) : mix(uSlipMid, uSlipHigh, s * 2.0 - 1.0);
  color = mix(color, vec3(1.0), vFront * 0.35);
  gl_FragColor = vec4(color, clamp(smoothstep(0.0, 0.08, s) * 0.92 + vFront * 0.35, 0.0, 0.95) * uFade);` + finish + `}`;

// Volcanoes. One mountain is drawn many times, each turned by its own angle. The foot follows the
// ground, so a cone sits in the hills instead of on top of them. The cones are symbols, not to scale.
const place = `
attribute vec3 iAt; // x, z, turn
attribute vec3 iNow; // erupting from 0 to 1, height of the smoke, erupted since 2000
uniform float uFlat, uReach;
const float SIZE = 0.75; // of the mountain that scene.mjs builds
vec2 turned(vec2 v) { return vec2(cos(iAt.z) * v.x - sin(iAt.z) * v.y, sin(iAt.z) * v.x + cos(iAt.z) * v.y); }
bool gone() {
  float past = dot(uCut.xy, iAt.xy) - uCut.z;
  return uCut.w > 0.5 && uFlat < 0.5 && (past > 0.0 || past < -uReach);
}
`;
export const volcanoVertex = place + `
attribute float aHot;
varying vec3 vN, vAt, vNow;
varying float vUp, vHot;
void main() {
  if (gone()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vNow = iNow;
  vUp = clamp(position.y / 19.0, 0.0, 1.0);
  vHot = aHot;
  vAt = position + iAt.z * 9.0;
  vec3 at;
  if (uFlat > 0.5) {
    // From straight above a cone is a circle, like an earthquake. On the map it lies down.
    at = vec3(iAt.x + position.x, elevation(iAt.xy) * uRelief + 20.0 + position.z * 0.4, iAt.y + 11.0 - position.y);
    vN = normalize(vec3(normal.x * 0.45, 1.0, -normal.y));
  } else {
    vec2 xz = iAt.xy + turned(position.xz) * SIZE;
    float ground = mix(elevation(xz), elevation(iAt.xy), smoothstep(0.0, 0.45, vUp)) * uRelief;
    at = vec3(xz.x, (ground + uLift) * uLand + position.y * SIZE + 0.3, xz.y);
    vec2 side = turned(normal.xz);
    vN = normalize(vec3(side.x, normal.y, side.y));
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;
export const volcanoFragment = `
uniform float uFlat;
varying vec3 vN, vAt, vNow;
varying float vUp, vHot;
` + light + `
void main() {
  float g = grain(vAt * 0.42), fine = grain(vAt * 1.3 + 7.0);
  vec3 n = normalize(vN + (vec3(g, fine, g * fine) - 0.35) * 0.35);
  // The same northwest light as the baked relief.
  float sun = clamp(dot(n, normalize(vec3(-0.58, 0.62, -0.46))) * 0.9 + 0.1, 0.0, 1.0);
  float sky = 0.5 + 0.5 * n.y;
  vec3 rock = mix(vec3(0.050, 0.038, 0.040), vec3(0.155, 0.108, 0.092), g);
  // Quiet volcanoes are gray rock. The ones that erupted since 2000 have a red upper half.
  float recent = max(vNow.x, vNow.z);
  rock = mix(rock * vec3(0.92, 1.12, 1.26), rock, recent);
  rock = mix(rock, vec3(0.340, 0.056, 0.030), smoothstep(0.30, 0.80, vUp + (g - 0.5) * 0.45) * recent);
  // A second, weaker light from the viewer's upper left keeps the shaded side readable.
  float fill = clamp(dot(normalize((viewMatrix * vec4(n, 0.0)).xyz), normalize(vec3(-0.62, 0.45, 0.42))), 0.0, 1.0);
  vec3 color = rock * (vec3(0.26, 0.32, 0.40) * sky + vec3(3.3, 3.0, 2.6) * sun * sun + vec3(1.9, 1.7, 1.6) * fill * fill);
  // Glow in the crater, on its rim and in a few streaks below it, only during an eruption.
  float lava = vNow.x * max(vHot, smoothstep(0.62, 0.86, fine + (vUp - 0.92) * 0.9) * smoothstep(0.45, 0.95, vUp) * 0.6);
  color = mix(color, mix(vec3(0.95, 0.10, 0.015), vec3(1.0, 0.52, 0.12), vHot * vHot), lava);
  // On the map the symbols are only a few pixels high, so they get plain, strong colors.
  if (uFlat > 0.5) {
    vec3 top = mix(mix(vec3(0.42, 0.46, 0.48), vec3(0.62, 0.045, 0.02), recent), vec3(1.0, 0.36, 0.05), vNow.x);
    color = mix(vec3(0.035, 0.022, 0.022), top, smoothstep(0.30, 0.72, vUp));
  }
  gl_FragColor = vec4(color, 1.0);` + finish + `}`;

// Soft shade on the ground around the foot, a little longer on the side away from the light.
export const footVertex = place + `
varying float vEdge;
void main() {
  if (gone() || uFlat > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vEdge = position.y;
  vec2 xz = iAt.xy + (position.xz + vec2(0.62, 0.50) * position.y * 7.0) * SIZE;
  gl_Position = projectionMatrix * viewMatrix * vec4(xz.x, (elevation(xz) * uRelief + uLift) * uLand + 0.8, xz.y, 1.0);
}`;
export const footFragment = `
varying float vEdge;
void main() {
  gl_FragColor = vec4(0.012, 0.016, 0.022, pow(1.0 - vEdge, 1.6) * 0.62 * uLand);` + finish + `}`;

// Smoke over an erupting volcano: one upright sheet that always faces the camera. It is a symbol, and
// its height stands for the explosivity index. It moves with the slider, so a still map stays still.
export const smokeVertex = place + `
varying vec2 vAt;
varying float vOn, vSeed;
void main() {
  if (gone() || iNow.x < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vAt = position.xy;
  vOn = iNow.x;
  vSeed = iAt.z;
  float tall = iNow.y * (0.55 + 0.45 * iNow.x);
  vec3 side = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * position.x * tall * 0.42;
  vec3 at = uFlat > 0.5
    ? vec3(iAt.x, elevation(iAt.xy) * uRelief + 24.0, iAt.y - 7.0 - position.y * tall) + vec3(side.x, 0.0, 0.0)
    : vec3(iAt.x, (elevation(iAt.xy) * uRelief + uLift) * uLand + 18.0 * SIZE + position.y * tall, iAt.y) + side;
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;
export const smokeFragment = `
uniform float uDrift;
varying vec2 vAt; // -1 to 1 across, 0 to 1 up
varying float vOn, vSeed;
` + light + `
void main() {
  vec3 p = vec3(vAt.x * 2.6, vAt.y * 4.2 - uDrift, vSeed);
  float puff = grain(p), fine = grain(p * 2.3 + 4.0);
  // A narrow column that opens into a round head.
  float cap = max(vAt.y - 0.52, 0.0) / 0.46;
  float wide = mix(0.10, 0.72, smoothstep(0.0, 0.70, vAt.y)) * sqrt(max(1.0 - cap * cap, 0.0));
  float body = 1.0 - smoothstep(0.45, 1.0, abs(vAt.x) / max(wide, 0.01) + (puff - 0.5) * 0.9);
  float sun = clamp(0.62 - vAt.x * 0.45 + (fine - 0.5) * 0.9 + vAt.y * 0.15, 0.0, 1.0);
  vec3 color = mix(vec3(0.150, 0.142, 0.142), vec3(0.80, 0.77, 0.73), sun);
  color = mix(color, vec3(1.0, 0.30, 0.05), pow(1.0 - vAt.y, 9.0) * 0.85);
  gl_FragColor = vec4(color, body * vOn * 0.90 * (1.0 - 0.35 * vAt.y));` + finish + `}`;

// Coastline and a faint fill at sea level. They stay behind when the land is lifted, cut or hidden.
export const traceVertex = `
varying vec2 vXZ;
void main() {
  vXZ = position.xz;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
export const traceFragment = `
uniform float uTrace, uGone, uLine;
varying vec2 vXZ;
void main() {
  float strength = cutAway(vXZ) ? uGone : uTrace;
  float alpha = (uLine > 0.5 ? 0.62 : smoothstep(-0.03, 0.03, elevation(vXZ)) * 0.075) * strength;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vec3(0.62, 0.78, 0.82), alpha);` + finish + `}`;

// Lines and ribbons that follow the surface. aDepth below zero means "on the surface".
export const drapeVertex = `
attribute float aDepth;
uniform float uRaise;
varying vec2 vXZ;
varying float vOnTop;
void main() {
  vOnTop = aDepth < 0.0 ? 1.0 : 0.0;
  vXZ = position.xz;
  float e = elevation(vXZ);
  if (aDepth < 0.0) {
    // Rest on the highest ground nearby, or steep trench walls poke through the ribbon.
    e = max(e, max(max(elevation(vXZ + vec2(9.0, 0.0)), elevation(vXZ - vec2(9.0, 0.0))), max(elevation(vXZ + vec2(0.0, 9.0)), elevation(vXZ - vec2(0.0, 9.0)))));
  }
  float y = aDepth < 0.0 ? (e * uRelief + uLift) * uLand + uRaise : warpY(e, aDepth);
  gl_Position = projectionMatrix * viewMatrix * vec4(vXZ.x, y, vXZ.y, 1.0);
}`;
export const drapeFragment = `
uniform vec3 uTint;
uniform float uOpacity;
varying vec2 vXZ;
varying float vOnTop;
void main() {
  if (cutAway(vXZ) || (vOnTop > 0.99 && sheetAway(vXZ))) discard;
  gl_FragColor = vec4(uTint, uOpacity);` + finish + `}`;

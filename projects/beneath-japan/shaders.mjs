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
export const surfaceFragment = `
uniform sampler2D uRelMap;
uniform float uDim;
varying vec3 vWorld;
varying float vE;
varying vec2 vUv;
void main() {
  if (cutAway(vWorld.xz) || uLand < 0.02) discard;
  float coast = 1.0 - smoothstep(0.4, 1.5, abs(vE) / max(fwidth(vE), 1e-6));
  vec3 color;
  if (gl_FrontFacing) {
    color = texture2D(uRelMap, vUv).rgb;
    vec3 view = normalize(cameraPosition - vWorld);
    // Open water reflects more sky at a low angle.
    float glance = pow(1.0 - clamp(view.y, 0.0, 1.0), 4.0) * smoothstep(0.0, -0.05, vE);
    color = mix(color, vec3(0.16, 0.30, 0.40), glance * 0.35);
    color = mix(color, vec3(0.86, 0.92, 0.90), coast * 0.35);
    color *= uDim;
  } else {
    color = mix(vec3(0.010, 0.020, 0.030), vec3(0.030, 0.045, 0.055), step(0.0, vE));
    color = mix(color, vec3(0.45, 0.62, 0.68), coast * 0.8);
  }
  gl_FragColor = vec4(color, uLand);` + finish + `}`;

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
  if ((uSide > 0.5 && cutAway(vXZ)) || uLand < 0.02) discard;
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
    result = vec4(mix(vec3(0.035, 0.16, 0.25), vec3(0.45, 0.68, 0.76), line), (0.55 + 0.35 * line) * uWater);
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
uniform vec3 uRamp[5];
uniform float uOn[5];
varying vec3 vColor;
varying float vHot, vR, vViewZ;
void main() {
  vec2 xz = position.xz;
  float behind = uCut.z - dot(uCut.xy, xz);
  bool near = uCut.w < 0.5 || behind < uSlice;
  int k = int(aClass + 0.5);
  bool hide = aTime < uT0 || aTime > uT1 || aMag < uMinMag || uOn[k] < 0.5 || (uCut.w > 0.5 && behind < 0.0)
    || (uPass < 0.5 && near) || (uPass > 0.5 && uPass < 1.5 && !near);
  vHot = uGlow > 0.0 ? exp((aTime - uT1) / uGlow) : 0.0;
  if (uPass > 2.5 && vHot < 0.03) hide = true;
  if (hide) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec4 mv = viewMatrix * vec4(xz.x, warpY(elevation(xz), position.y), xz.y, 1.0);
  // Radius in km. It grows 1.7 times for each step of one in magnitude.
  float r = 3.2 * pow(10.0, 0.235 * (aMag - 4.5)) * uGrow * (1.0 + 1.3 * vHot);
  float pixel = -mv.z / uPx;
  r = max(r, uMinPx * pixel);
  if (uPass > 2.5) r *= 3.2;
  vR = r;
  vViewZ = mv.z;
  vColor = uRamp[k];
  if (uCut.w > 0.5) vColor *= mix(1.0, 0.45, smoothstep(uSlice, 700.0, behind));
  vColor = mix(vColor, vec3(0.05, 0.06, 0.07), uMute);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = 2.0 * r / pixel;
}`;
const ball = `
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  p.y = -p.y;
  float rr = dot(p, p);
  if (rr > 1.0) discard;
  vec3 n = vec3(p, sqrt(1.0 - rr));
  // Write the depth of the ball, not of the flat point, so balls cut into each other.
  float vz = vViewZ + n.z * vR;
  gl_FragDepth = 0.5 + 0.5 * (projectionMatrix[2][2] * vz + projectionMatrix[3][2]) / -vz;
  float cover = clamp((1.0 - sqrt(rr)) / max(fwidth(sqrt(rr)), 1e-4), 0.0, 1.0);
  float diffuse = clamp(dot(n, normalize(vec3(-0.45, 0.72, 0.55))), 0.0, 1.0);
  float shine = pow(clamp(dot(n, normalize(vec3(-0.30, 0.48, 0.90))), 0.0, 1.0), 24.0);
`;
export const quakeFragment = `
uniform mat4 projectionMatrix;
uniform float uGhost;
varying vec3 vColor;
varying float vHot, vR, vViewZ;
void main() {` + ball + `
  vec3 color = vColor * (0.42 + 1.05 * diffuse) + shine * 0.16;
  color = mix(color, vec3(1.0, 0.97, 0.90), vHot * 0.75);
  gl_FragColor = vec4(color, uGhost > 0.0 ? uGhost : cover);` + finish + `}`;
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
varying float vR, vViewZ;
void main() {
  vec2 xz = position.xz;
  if (aTime < uT0 || aTime > uT1 || aMag < uMinMag || cutAway(xz)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec4 mv = viewMatrix * vec4(xz.x, warpY(elevation(xz), position.y), xz.y, 1.0);
  float pixel = -mv.z / uPx;
  vR = max(5.6 * pow(10.0, 0.235 * (aMag - 4.5)) * uGrow, 4.0 * pixel);
  vViewZ = mv.z;
  vColor = uKinds[int(aKind + 0.5)];
  vDiag = aDiag;
  vOff = aOff;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = 2.0 * vR / pixel;
}`;
export const mechFragment = `
uniform mat4 projectionMatrix;
varying vec3 vColor, vDiag, vOff;
varying float vR, vViewZ;
void main() {` + ball + `
  vec3 w = (vec4(n, 0.0) * viewMatrix).xyz; // view direction back to map axes
  float push = dot(vDiag, w * w) + 2.0 * (vOff.x * w.x * w.y + vOff.y * w.y * w.z + vOff.z * w.x * w.z);
  float out1 = smoothstep(-1.0, 1.0, push / max(fwidth(push), 1e-4));
  vec3 color = mix(vec3(0.86, 0.87, 0.84), vColor, out1) * (0.34 + 0.80 * diffuse) + shine * 0.12;
  gl_FragColor = vec4(color, cover);` + finish + `}`;

// The 2011 Tohoku rupture: fault patches that light up when the slip model says they moved.
export const ruptureVertex = `
attribute float aSlip, aStart, aRise;
uniform float uClock;
varying float vSlip, vFront;
varying vec2 vXZ;
void main() {
  vXZ = position.xz;
  float t = clamp((uClock - aStart) / max(aRise, 1.0), 0.0, 1.0);
  vSlip = aSlip * t;
  vFront = uClock > aStart ? exp((aStart - uClock) / 9.0) : 0.0;
  vec3 at = vec3(vXZ.x, warpY(elevation(vXZ), position.y) + 2.0, vXZ.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;
export const ruptureFragment = `
uniform vec3 uSlipLow, uSlipMid, uSlipHigh;
uniform float uSlipMax, uFade;
varying float vSlip, vFront;
varying vec2 vXZ;
void main() {
  if (cutAway(vXZ)) discard;
  float s = clamp(vSlip / uSlipMax, 0.0, 1.0);
  vec3 color = s < 0.5 ? mix(uSlipLow, uSlipMid, s * 2.0) : mix(uSlipMid, uSlipHigh, s * 2.0 - 1.0);
  color = mix(color, vec3(1.0), vFront * 0.35);
  gl_FragColor = vec4(color, clamp(smoothstep(0.0, 0.08, s) * 0.92 + vFront * 0.35, 0.0, 0.95) * uFade);` + finish + `}`;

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
void main() {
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
void main() {
  if (cutAway(vXZ)) discard;
  gl_FragColor = vec4(uTint, uOpacity);` + finish + `}`;

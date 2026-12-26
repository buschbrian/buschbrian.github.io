// Positions in these shaders are km from the northwest corner of the grid: x east, y up, z south.
const common = `
uniform sampler2D uA, uB, uGround;
uniform vec2 uSize;
uniform float uMix, uShape, uBase, uRise, uTall, uLow, uFront;

vec2 field(vec2 p) {
  vec2 f = textureLod(uA, p / uSize, 0.).rg;
  return uMix > 0. ? mix(f, textureLod(uB, p / uSize, 0.).rg, uMix) : f;
}
float ringOf(float f) { return floor(clamp(f, 1., 20.) + .5); }
float tread(float ring) { return max(.04, ring - uBase) * uRise; }
float real(vec2 p) { return max(0., textureLod(uGround, p / uSize, 0.).r - uLow) * uTall; }
float surface(vec2 p) {
  float s = 0.;
  if (uShape > 0.) { vec2 f = field(p); s = f.y > 0. ? tread(ringOf(f.x)) : 0.; }
  return uShape < 1. ? mix(real(p), s, uShape) : s;
}`;

export const screenVertex = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

export const landFragment = `
uniform sampler2D uPeakA, uPeakB, uPeakGround, uCounts, uLines, uGlow;
uniform mat4 uInverse, uForward;
uniform vec3 uCorner, uSun, uRamp[5], uPark, uParks[5];
uniform vec2 uOrigins[5];
uniform float uTop, uPixel, uSheet, uSheetOn, uAll, uLineReach, uLeast, uCrowd;
varying vec2 vUv;
${common}

float peak(ivec2 c, int l) {
  float s = 0.;
  if (uShape > 0.) {
    vec2 m = texelFetch(uPeakA, c, l).rg;
    if (uMix > 0.) m = mix(m, texelFetch(uPeakB, c, l).rg, uMix);
    s = m.y > 0. ? tread(ringOf(m.x)) : 0.;
  }
  return uShape < 1. ? mix(max(0., texelFetch(uPeakGround, c, l).r - uLow) * uTall, s, uShape) : s;
}

// Follow a ray through the air in the largest squares that hold nothing as high as the ray.
bool march(vec3 o, vec3 d, float t, float far, int most, bool fine, out float hit) {
  int l = 4;
  vec2 way = step(0., d.xz), inv = 1. / d.xz;
  for (int i = 0; i < most; i++) {
    if (t >= far) return false;
    vec3 p = o + d * t;
    float size = float(1 << l);
    vec2 cell = floor(p.xz / size), gap = ((cell + way) * size - p.xz) * inv;
    float next = min(t + max(min(gap.x, gap.y), 0.) + 2e-3, far), high = peak(ivec2(cell), l);
    if (min(p.y, o.y + d.y * next) > high) { t = next; if (l < 5) l++; continue; }
    if (p.y > high && d.y < 0.) { t = max(t, (high - o.y) / d.y); if (l > 0) { l--; continue; } }
    if (l > 0) { l--; continue; }
    float a = t, b = t;
    bool found = false;
    for (int k = 1; k <= 4; k++) {
      b = mix(t, next, float(k) * .25);
      vec3 q = o + d * b;
      if (q.y < surface(q.xz)) { found = true; break; }
      a = b;
    }
    if (found) {
      if (fine) for (int k = 0; k < 8; k++) {
        float m = (a + b) * .5;
        vec3 q = o + d * m;
        if (q.y < surface(q.xz)) b = m; else a = m;
      }
      hit = b;
      return true;
    }
    t = next;
    l = 1;
  }
  return false;
}

vec3 backdrop(vec2 v) {
  float d = length((v - vec2(.5, .56)) * vec2(1.05, 1.));
  return mix(vec3(.058, .072, .108), vec3(.022, .027, .043), smoothstep(.05, .85, d));
}
float stroke(float code, float wide, float px) {
  wide = max(wide, uLeast / px);
  float d = (1. - code) * uLineReach / px;
  return code > 0. ? clamp(wide * .5 + .5 - d, 0., 1.) : 0.;
}

void main() {
  vec4 a = uInverse * vec4(vUv * 2. - 1., -1., 1.), b = uInverse * vec4(vUv * 2. - 1., 1., 1.);
  vec3 o = a.xyz / a.w, d = normalize(b.xyz / b.w - o);
  o -= uCorner;
  d += vec3(1e-6, 1e-7, 1e-6) * (1. - abs(sign(d)));
  vec3 back = backdrop(vUv), color = back;
  gl_FragDepth = 1.;
  vec3 t0 = -o / d, t1 = (vec3(uSize.x, uTop, uSize.y) - o) / d, near3 = min(t0, t1), far3 = max(t0, t1);
  float enter = max(max(near3.x, near3.y), max(near3.z, 0.)), leave = min(far3.x, min(far3.y, far3.z)), t = leave;
  bool boxed = leave > enter;
  if (boxed) {
    bool land = march(o, d, enter + 1e-3, leave, 150, true, t);
    bool plate = !land && d.y < 0. && far3.y <= min(far3.x, far3.z);
    if (land || plate) {
      if (plate) t = leave;
      vec3 p = o + d * t;
      float px = max(t * uPixel, .002), fade = smoothstep(0., 110., min(p.x, uSize.x - p.x)) * smoothstep(0., 45., p.z) * smoothstep(0., 110., uSize.y - p.z);
      fade *= mix(1., 1. - smoothstep(.5, 1., length((p.xz - uSize * vec2(.5, .5)) / (uSize * vec2(.58, .62)))), uShape);
      vec4 g = texture(uGround, p.xz / uSize);
      vec2 f = field(p.xz);
      const float e = .6;
      vec2 fx = field(p.xz + vec2(e, 0.)) - field(p.xz - vec2(e, 0.)), fz = field(p.xz + vec2(0., e)) - field(p.xz - vec2(0., e));
      vec2 slope = vec2(fx.x, fz.x) / (2. * e), fall = vec2(fx.y, fz.y) / (2. * e);
      float ring = ringOf(f.x), steep = max(length(slope), 1e-4), top = plate ? 0. : surface(p.xz);
      bool inside = f.y > 0., wall = land && p.y < top - .03 * uRise, cut = false, outside = !wall && !inside;
      float quiet = outside ? uShape : 0.;
      vec3 n = vec3(0., 1., 0.);
      if (wall) {
        vec2 before = (o + d * (t - .12)).xz;
        cut = f.y < .3 || field(before).y <= 0. || before.x < 0. || before.y < 0. || before.x > uSize.x || before.y > uSize.y;
        vec2 down = cut ? -fall : -slope;
        n = normalize(vec3(down.x, 0., down.y) + vec3(1e-5, 0., 0.));
      }
      // Real relief: true slopes in the real shape, painted light on the steps.
      float bold = mix(uTall * .8, 6., uShape);
      vec3 hill = normalize(vec3(-g.g * bold, 1., -g.b * bold));
      float key = max(dot(hill, uSun), 0.) / uSun.y, relief = clamp(mix(1., key, .8), .25, 1.7) * (1. + clamp(g.a * .55, -.3, .3));

      float hit, sun = 1.;
      if (wall && dot(n, uSun) <= 0.) sun = 0.;
      else if (march(vec3(p.x, max(p.y, 0.), p.z) + n * .06 + vec3(0., .02, 0.), uSun, .02, min(260., (uTop - p.y) / uSun.y), 48, false, hit)) sun = 0.;

      // Soft light is weaker in corners and at the foot of a wall.
      float around = mix(textureLod(uA, p.xz / uSize, 2.5).r, textureLod(uB, p.xz / uSize, 2.5).r, uMix), wide = mix(textureLod(uA, p.xz / uSize, 4.6).r, textureLod(uB, p.xz / uSize, 4.6).r, uMix);
      float open = 1. - clamp((around - ring) * .22 + (wide - ring) * .07, 0., .62) * uShape;
      float lower = (f.x - ring + .5) / steep, upper = (ring + .5 - f.x) / steep; // km to the edge of this step and to the next wall
      if (ring < 20.) open *= 1. - .5 * uShape * exp(-max(upper, 0.) / 1.1);

      float lit = clamp(uFront - ring + 1., 0., 1.) * float(inside);
      vec3 dark = vec3(.052, .062, .088), base = dark, one = dark, five = dark;
      float near = (ring - 1.) / 19.;
      one = mix(dark, mix(mix(mix(uPark, vec3(1., .94, .86), .5), mix(uPark, vec3(dot(uPark, vec3(.3, .6, .1))), .2) * .56, smoothstep(0., .4, near)), mix(uPark * .12, vec3(.03, .045, .1), .5), smoothstep(.3, 1.05, near)), lit);
      // At the end of the land, take the color from a little farther in.
      vec2 s = p.xz + (inside ? normalize(fall + 1e-5) * max(0., 2.6 - f.y) : vec2(0.));
      vec4 c = texture(uCounts, s / uSize);
      vec4 cx = texture(uCounts, (s + vec2(e, 0.)) / uSize) - texture(uCounts, (s - vec2(e, 0.)) / uSize), cz = texture(uCounts, (s + vec2(0., e)) / uSize) - texture(uCounts, (s - vec2(0., e)) / uSize);
      vec4 has = clamp(.5 + (uFront + .5 - c) / (sqrt(cx * cx + cz * cz) / (2. * e) * px + .02), 0., 1.);
      five = mix(five, uRamp[0] * .5, has.x); five = mix(five, uRamp[1] * .46, has.y); five = mix(five, uRamp[2] * .4, has.z); five = mix(five, uRamp[3] * .36, has.w);
      five = mix(five, mix(uRamp[4] * .8, vec3(.5, .2, .03), .8 * pow(clamp((uFront - ring) / 8., 0., 1.), .7)), lit);
      base = mix(one, five, uAll);
      float glow = lit;

      vec3 warm = vec3(1.06, .97, .84), cool = vec3(.62, .78, 1.05);
      vec3 body;
      if (wall) {
        float key = max(dot(n, uSun), 0.) * sun, high = p.y / uRise + uBase, foot = 1.;
        if (cut) {
          // The cut face: one course for each 15 minutes and a stronger line for each hour.
          float course = high - floor(high), line = min(course, 1. - course) * uRise / px, hour = abs(high / 4. - floor(high / 4. + .5)) * 4. * uRise / px;
          float j = floor(high) + 1.;
          vec3 stone = mix(vec3(.078, .084, .108), vec3(.056, .062, .084), mod(j, 2.));
          stone = mix(stone, base, .22);
          stone *= 1. - .5 * uShape * (1. - smoothstep(0., 1., line)) * clamp(uRise / px / 6., 0., 1.);
          stone += vec3(.05, .055, .065) * uShape * (1. - smoothstep(.4, 1.4, hour));
          body = stone * (warm * key * 1.25 + cool * (.4 + .35 * max(n.z, 0.)));
          foot = mix(.45, 1., smoothstep(0., 14., p.y));
        } else {
          float within = clamp((top - p.y) / uRise, 0., 1.);
          body = base * (warm * key * .85 + cool * (.2 + .16 * max(n.z, 0.) + .08 * max(-n.x, 0.)));
          foot = mix(1., .62, within);
        }
        body *= foot;
      } else {
        float strength = (sun * .82 + .02) * relief, soft = mix(.5, .3, uShape) * open * mix(1., relief, .55);
        body = base * (warm * strength + cool * soft) * mix(.75, 1., open);
        // The cut edge of a step catches the light.
        if (inside && land && ring > 1.) body += (base * .5 + .012) * uShape * (1. - smoothstep(.3, 1.3, lower / px)) * clamp(uRise / px * .25, 0., 1.);
        if (outside) body = mix(body, mix(vec3(.0085, .0105, .017), vec3(.02, .024, .037), clamp(relief * .55, 0., 1.)) * (sun * .6 + .5) * mix(1., .45 + .55 * smoothstep(-2., 14., -f.y), uShape), uShape);
      }

      vec4 q = texture(uLines, p.xz / uSize) * (cut ? 0. : 1.);
      if (wall && !cut) {
        // A line that runs along a wall would paint all of it. Only a line that crosses it stays.
        vec2 side = vec2(-n.z, n.x) * .5;
        vec4 change = max(abs(texture(uLines, (p.xz + side) / uSize) - q), abs(texture(uLines, (p.xz - side) / uSize) - q)) * uLineReach / .5;
        q *= smoothstep(vec4(.35), vec4(.7), change);
      }
      float roads = max(stroke(q.r, 1.5, px) * .5, stroke(q.g, .9, px) * .22), state = stroke(q.b, 1.7 - .5 * quiet, px);
      vec3 ink = mix(vec3(.5, .55, .66), vec3(1., .95, .86), glow);
      body = mix(body, ink * .55, roads * (1. - .6 * quiet) * (wall ? .5 : 1.));
      body = mix(body, vec3(.8, .85, .95) * (.7 - .48 * quiet), state * .85);
      if (q.a > 0.) {
        vec3 paint = uParks[0];
        float best = 1e9;
        for (int k = 0; k < 5; k++) { float m = distance(p.xz, uOrigins[k]); if (m < best) { best = m; paint = uParks[k]; } }
        body = mix(body, paint, stroke(q.a, 1.6, px) * .85);
      }
      body += vec3(1., .66, .3) * texture(uGlow, p.xz / uSize).r * lit * uCrowd * (wall ? .3 : .55);
      body = body / (1. + max(max(body.r, max(body.g, body.b)) - .8, 0.) * .6);
      color = mix(back, sqrt(max(body, 0.)), outside ? fade : 1.);

      if (wall && uSheetOn > 0. && p.y < uSheet) color += vec3(.95, .85, .62) * uSheetOn * .35 * exp(-(uSheet - p.y) / max(px * 1.6, .12));
      vec4 clip = uForward * vec4(p + uCorner, 1.);
      gl_FragDepth = clamp(clip.z / clip.w * .5 + .5, 0., 1.);
    } else t = 1e9;
  }

  // The sheet of light. It is only drawn over land that it has reached, and its edge is the front.
  float ts = (uSheet - o.y) / d.y;
  if (boxed && uSheetOn > 0. && ts > 0. && ts < t + .02) {
    vec2 p = o.xz + d.xz * ts;
    if (p.x > 0. && p.y > 0. && p.x < uSize.x && p.y < uSize.y) {
      vec2 f = field(p);
      float px = max(ts * uPixel, .002), level = uSheet / uRise + uBase, next = floor(level) + .5;
      if (f.y > 0. && f.x < next) {
        const float e = .6;
        vec2 fx = field(p + vec2(e, 0.)) - field(p - vec2(e, 0.)), fz = field(p + vec2(0., e)) - field(p - vec2(0., e));
        float away = min((next - f.x) / max(length(vec2(fx.x, fz.x)) / (2. * e), 1e-4), f.y / max(length(vec2(fx.y, fz.y)) / (2. * e), .2));
        float flat1 = pow(1. - abs(d.y), 3.);
        vec3 light = mix(vec3(1., .9, .68), vec3(.8, .9, 1.), .25);
        color = mix(color, light, uSheetOn * (.065 + .2 * flat1));
        float line = 1. - smoothstep(.7, 1.7, away / px), halo = exp(-away / max(px * 5., 1.2));
        color += light * uSheetOn * (line * .75 + halo * .16);
      }
    }
  }
  gl_FragColor = vec4(min(color, 1.), 1.);
}`;

// One averaged picture on the canvas.
export const copyFragment = `
uniform sampler2D uFrame;
uniform vec2 uPart;
uniform float uAlpha;
varying vec2 vUv;
void main() { gl_FragColor = vec4(texture(uFrame, vUv * uPart).rgb, uAlpha); }`;
export const showFragment = `
uniform sampler2D uFrame;
uniform vec2 uPart;
varying vec2 vUv;
void main() {
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
  gl_FragColor = vec4(texture(uFrame, vUv * uPart).rgb + grain / 255., 1.);
}`;

export const crowdVertex = `
uniform vec3 uCorner;
uniform float uDot;
attribute float aChance;
varying vec3 vColor;
varying float vSoft;
${common}
void main() {
  vec2 p = position.xz, f = field(p);
  float ring = ringOf(f.x), lit = f.y > 0. ? clamp((uFront - ring + 1.) * 1.6 - aChance * .6, 0., 1.) : 0.;
  gl_Position = projectionMatrix * viewMatrix * vec4(vec3(p.x, surface(p) + .12, p.y) + uCorner, 1.);
  gl_Position.z -= .0004 * gl_Position.w;
  gl_PointSize = uDot * mix(1., 2., lit) * (.8 + .4 * aChance);
  vColor = mix(vec3(.46, .54, .68), vec3(1., .9, .7), lit);
  vSoft = lit;
}`;
export const crowdFragment = `
uniform float uDotOn;
varying vec3 vColor;
varying float vSoft;
void main() {
  float d = length(gl_PointCoord - .5) * 2.;
  if (d > 1.) discard;
  float a = mix(1. - smoothstep(.6, 1., d), exp(-d * d * 7.) + .16 * (1. - d), vSoft);
  a *= mix(.5, 1., vSoft) * uDotOn;
  gl_FragColor = vec4(vColor * a, a * mix(1., .82, vSoft));
}`;

// A line with an even width on the screen. aFrom and aTo hold x, z, the part of the way, and a height above the land in km.
export const lineVertex = `
uniform vec3 uCorner;
uniform vec2 uScreen;
uniform float uWide, uShift, uLift, uHigh, uLane;
attribute vec4 aFrom, aTo, aSide;
varying float vPart, vSide;
${common}
vec4 at(vec4 s, vec2 side) {
  mat4 view = projectionMatrix * viewMatrix;
  // Lanes are beside each other with an even distance on the screen. Each keeps the height of the road itself.
  vec3 p = vec3(s.x, surface(s.xy) + uLift + s.w * uHigh, s.y) + uCorner;
  if (uShift != 0.) p.xz += side * uShift * uLane * (view * vec4(p, 1.)).w;
  return view * vec4(p, 1.);
}
void main() {
  vec4 a = at(aFrom, aSide.xy), b = at(aTo, aSide.zw), c = mix(a, b, position.x);
  vec2 along = (b.xy / b.w - a.xy / a.w) * uScreen, dir = length(along) > 1e-4 ? normalize(along) : vec2(1., 0.), side = vec2(-dir.y, dir.x);
  vPart = mix(aFrom.z, aTo.z, position.x);
  vSide = position.y;
  c.xy += (side * position.y * (uWide * .5 + 1.6) + dir * (position.x - .5) * .8) / uScreen * 2. * c.w;
  // Draw as if a little nearer to the camera, so a lane shows over the step beside its road.
  float away = max(c.w - 1.2 - 2.6 * abs(uShift) * uLane * c.w, c.w * .5);
  c.z = c.w * (projectionMatrix[3][2] / away - projectionMatrix[2][2]);
  if (a.w < .1 || b.w < .1) c = vec4(0., 0., 2., 1.);
  gl_Position = c;
}`;
export const lineFragment = `
uniform vec3 uColor;
uniform float uWide, uAlpha, uHead, uLight, uFadeUp;
varying float vPart, vSide;
void main() {
  if (vPart > uHead) discard;
  // A dark rim keeps the line clear of a step with a similar color.
  float near = (1. - abs(vSide)) * (uWide * .5 + 1.6), edge = clamp(near - .8, 0., 1.), rim = clamp(near, 0., 1.) * .5 * (1. - uFadeUp), tail = vPart < uLight ? exp((vPart - uLight) * 34.) : 0.;
  vec3 c = mix(uColor, vec3(1.), max(tail * .85, uFadeUp * (1. - vPart) * .7));
  gl_FragColor = vec4(mix(vec3(.03, .035, .055), c, edge), max(edge, rim) * uAlpha * mix(1., 1. - vPart, uFadeUp));
}`;

export const markVertex = `
uniform vec3 uCorner;
uniform float uSizePx, uLift;
attribute vec3 aColor;
attribute float aStrong;
varying vec3 vColor;
varying float vStrong;
${common}
void main() {
  gl_Position = projectionMatrix * viewMatrix * vec4(vec3(position.x, surface(position.xz) + uLift, position.z) + uCorner, 1.);
  gl_Position.z -= .002 * gl_Position.w;
  gl_PointSize = uSizePx * mix(.7, 1., aStrong);
  vColor = aColor;
  vStrong = aStrong;
}`;
export const markFragment = `
uniform float uAlpha;
varying vec3 vColor;
varying float vStrong;
void main() {
  float d = length(gl_PointCoord - .5) * 2., w = fwidth(d);
  float disc = 1. - smoothstep(.4 - w, .4, d), ring = (1. - smoothstep(.8 - w, .8, d)) * smoothstep(.58 - w, .58, d), dark = 1. - smoothstep(.98 - w, .98, d);
  float ink = disc + ring;
  gl_FragColor = vec4(mix(vec3(.03, .035, .055), mix(vColor, vec3(1.), disc * .8 + ring * .2), ink), max(ink, dark * .6) * mix(.45, 1., vStrong) * uAlpha);
}`;

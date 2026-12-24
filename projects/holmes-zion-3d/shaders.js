// The drawing is made in two steps. First each surface writes what a pen and two tint stones would
// put on it: strokes that hang down the slope, bedding lines on steep faces, shade. Then the press
// adds outlines where one thing stands in front of another and lays the inks on paper.

const noise = `
float hash(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1)), f.x), f.y); }
float hash3(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise3(vec3 p){ vec3 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1)), f.x), f.y), f.z); }
`;

// The camera. uBend 1 rolls the view out like the plate: equal steps across are equal bearings and
// equal steps down are equal angles. uBend 0 is an ordinary camera.
const project = `
uniform vec3 uEye; uniform vec2 uTurn, uHalf, uJitter; uniform float uBend, uLift;
const float FAR = 90000.;
vec4 project(vec3 w){
  vec3 d = w - uEye;
  float r = max(length(d.xz), 1e-3), sy = sin(uTurn.x), cy = cos(uTurn.x), sp = sin(uTurn.y), cp = cos(uTurn.y);
  d.y -= .87 * r * r / 12742000. * uLift;
  float ahead = d.x * sy - d.z * cy, side = d.x * cy + d.z * sy;
  vec3 v = vec3(side, d.y * cp - ahead * sp, ahead * cp + d.y * sp);
  if (uBend > 0.) v = mix(v, vec3(atan(side, ahead), atan(d.y, r) - uTurn.y, 1.) * r, uBend);
  float z = log2(1. + max(v.z, 1e-4)) / log2(1. + FAR) * 2. - 1.;
  return vec4(v.xy / uHalf + uJitter * v.z, z * v.z, v.z);
}
bool behind(vec3 w){ vec3 d = w - uEye; return uBend > .01 && d.x * sin(uTurn.x) - d.z * cos(uTurn.x) < -.25 * length(d.xz); }
`;

const LEVELS = [0, 1, 2, 3, 4];
const ground = `
${LEVELS.map(i => `uniform highp sampler2D uH${i}, uN${i};`).join("\n")}
uniform vec4 uBox[5]; uniform float uCell[5];
float within(vec2 p, int i){ vec4 b = uBox[i]; vec2 a = p - b.xy, c = b.xy + b.zw - p; return clamp(min(min(a.x, a.y), min(c.x, c.y)) / (uCell[i] * 40.), 0., 1.); }
// Height above the eye at true scale. cell is the width of detail to keep, in meters.
float heightAt(vec2 p, float cell){
  float h = 0., left = 1., w;
  ${LEVELS.map(i => `w = ${i === 4 ? "1." : `within(p, ${i})`};
  if (w > 0. && left > 0.) { h += left * w * textureLod(uH${i}, (p - uBox[${i}].xy) / uBox[${i}].zw, max(0., log2(cell / uCell[${i}]))).r; left *= 1. - w; }`).join("\n  ")}
  return h;
}`;

export const landVertex = `
in vec4 aNode; out vec3 vWorld; out float vHigh;
${project}${ground}
void main(){
  float cell = aNode.z / 64.;
  vec2 at = position.xy, p = aNode.xy + at * cell;
  float d = distance(uEye, vec3(p.x, heightAt(p, cell) * uLift, p.y));
  float k = smoothstep(.72, .96, d / aNode.w);
  p -= fract(at * .5) * 2. * cell * k;
  vHigh = heightAt(p, cell * (1. + k));
  vWorld = vec3(p.x, vHigh * uLift, p.y);
  gl_Position = project(vWorld);
}`;

const outputs = `layout(location = 0) out vec4 oMark; layout(location = 1) out vec4 oShape;`;

export const landFragment = `
precision highp float; precision highp sampler2D;
in vec3 vWorld; in float vHigh; ${outputs}
uniform vec3 uSun; uniform float uPixel, uSplit, uPhoto, uAngle; uniform sampler2D uAerial, ${LEVELS.map(i => `uS${i}`).join(", ")};
${noise}${project}${ground}
vec2 slopeAt(vec2 p, vec2 gx, vec2 gy, float blur){
  vec2 s = vec2(0.), t; float left = 1., w;
  ${LEVELS.map(i => `w = ${i === 4 ? "1." : `within(p, ${i})`};
  if (w > 0. && left > 0.) { t = textureGrad(uN${i}, (p - uBox[${i}].xy) / uBox[${i}].zw, gx * blur / uBox[${i}].zw, gy * blur / uBox[${i}].zw).rg * 2. - 1.; s += left * w * sign(t) * t * t * 4.; left *= 1. - w; }`).join("\n  ")}
  return s;
}
float sunlit(vec2 p){
  float s = 0., left = 1., w;
  ${LEVELS.map(i => `w = ${i === 4 ? "1." : `within(p, ${i})`};
  if (w > 0. && left > 0.) { s += left * w * textureLod(uS${i}, (p - uBox[${i}].xy) / uBox[${i}].zw, 0.).r; left *= 1. - w; }`).join("\n  ")}
  return s;
}
// Pen strokes that hang down a face. u runs along the face and z down it.
float hang(float u, float fu, float z, float fz, float gap, float len, float density, float width, float salt){
  float want = log2(max(fu, 1e-4) * gap * uPixel), k = floor(want), U = exp2(k), id = floor(u / U);
  float B = exp2(floor(log2(max(fz, 1e-4) * len * uPixel)));
  float seed = hash(vec2(id, k + salt)), down = z / B + seed * 9., band = floor(down), part = 1. - fract(down);
  float x = fract(u / U) - .5 - (seed - .5) * .5 - (noise(vec2(id * 3.7, z / B * 3.)) - .5) * .34;
  float keep = mod(id, 2.) < .5 ? 1. : 1. - smoothstep(.35, .95, want - k);
  float on = smoothstep(-.04, .04, density - hash(vec2(id + salt, band * 1.7)));
  float w = width * uPixel * smoothstep(0., .1, part) * (1. - smoothstep(.45, 1., part) * .75) * keep;
  return on * keep * clamp(w * .5 + .5 - abs(x) * U / fu, 0., 1.);
}
void main(){
  if (behind(vWorld)) discard;
  vec2 p = vWorld.xz, gx = dFdx(p), gy = dFdy(p);
  vec3 away = vWorld - uEye; float d = length(away), foot = d * uAngle;
  float data = mix(uCell[4], uCell[3], within(p, 3)); data = mix(data, uCell[2], within(p, 2)); data = mix(data, uCell[1], within(p, 1)); data = mix(data, uCell[0], within(p, 0));
  // The lie of the land around a point, wide enough that the pen keeps its direction.
  float e = max(foot * 9. * uPixel, data * 2.2); vec2 ex = vec2(e, 0.);
  vec2 soft = vec2(heightAt(p + ex, e * .7) - heightAt(p - ex, e * .7), heightAt(p + ex.yx, e * .7) - heightAt(p - ex.yx, e * .7)) / (2. * e);
  vec2 s = slopeAt(p, gx, gy, 1.);
  vec3 n = normalize(vec3(-s.x, 1., -s.y));
  float steep = length(s), z = vHigh;
  float sun = max(dot(n, uSun), 0.) * sunlit(p);
  // Ground that stands above its surroundings is lighter; gullies and the feet of walls are darker.
  float wide = max(10., d * .006), high = clamp((z - heightAt(p, wide * 6.)) / (wide * 3.), -1., 1.);
  float id = 1.;
  oShape = vec4(log(d), id, n.xz);
  if (uPhoto > .5 && gl_FragCoord.x > uSplit) {
    vec2 q = (p - uBox[3].xy) / uBox[3].zw; vec3 rock = texture(uAerial, q).rgb;
    rock = mix(vec3(.55, .47, .39), rock, within(p, 3)); rock *= rock;
    vec3 c = rock * (vec3(1.5, 1.32, 1.1) * sun * 1.5 + vec3(.42, .52, .7) * (.55 + .4 * n.y + .25 * high));
    c = mix(c, vec3(.50, .61, .74), 1. - exp(-d / 60000.));
    oMark = vec4(sqrt(1. - exp(-c * 1.5)), 2.);
    return;
  }
  // Clouds put soft patches of shade on open ground, as Holmes did. These are drawn, not observed.
  float cloud = smoothstep(.45, .58, noise(p / 1700. + 7.3) * .65 + noise(p / 520. + 2.1) * .35) * (1. - smoothstep(.5, 1., steep));
  cloud = max(cloud * smoothstep(300., 1200., length(p)), 1. - smoothstep(60., 260., length(p) + 60. * noise(p / 40.)));
  float light = sun * 1.25 + high * .16 + (noise(p / (foot * 40. + 2.)) - .5) * .05;
  float shade = 1. - smoothstep(.40, .70, light);
  float olive = max(shade, cloud * .85), pale = 1. - smoothstep(.62, .95, light) * (1. - cloud);
  float dark = clamp(1. - light, 0., 1.);

  // Rims and gullies: where the ground bends sharply up or down.
  float g = max(foot * 2. * uPixel, data * 1.8); vec2 dx = vec2(g, 0.);
  float bend = (heightAt(p + dx, g) + heightAt(p - dx, g) + heightAt(p + dx.yx, g) + heightAt(p - dx.yx, g) - 4. * heightAt(p, g)) / g;
  float gully = smoothstep(.28, .95, bend) * smoothstep(.12, .4, steep + length(soft)), rim = smoothstep(.35, 1.1, -bend), thin = smoothstep(.45, 1., foot * 2. * uPixel / (data * 1.8));
  dark = clamp(dark + gully * .4 + rim * .12, 0., 1.);
  // Strokes run across the face in one of eight directions, the nearest to its own.
  float a = steep > .02 ? atan(soft.y, soft.x) : 0., turn = floor(a / .3926991 + .5) * .3926991;
  vec2 along = vec2(-sin(turn), cos(turn));
  float u = dot(p, along), salt = mod(turn / .3926991 + 16., 8.);
  // Meters covered by one pixel along the face and down it, seen from here.
  vec3 view = away / d, over = vec3(along.x, 0., along.y); float lean = max(length(soft), .08) * uLift, hyp = sqrt(1. + lean * lean);
  vec3 fall = vec3(cos(a), lean, sin(a)) / hyp;
  float fu = foot / max(length(over - view * dot(over, view)), .12), fz = foot * lean / hyp / uLift / max(length(fall - view * dot(fall, view)), .12);
  float cliff = smoothstep(.62, 1.15, steep), talus = smoothstep(.16, .42, steep) * (1. - cliff);
  float far = smoothstep(9000., 32000., d), ink = 0., tall = 1. - smoothstep(3. / uPixel, 8. / uPixel, fz);
  if (cliff > .01) {
    ink = max(ink, hang(u, fu, z, fz, 4.4, 26., cliff * mix(.26, 1.05, dark), mix(.8, 1.55, dark), salt));
    ink = max(ink, hang(u, fu, z, fz, 11., 64., cliff * .55, 1.35, salt + 9.) * tall);
    // Beds: contour lines, broken where the pen lifts.
    float want = log2(max(fz, 1e-3) * 13. * uPixel), k = floor(want), I = exp2(k) * 1.25, zz = z + (noise(vec2(u / (fu * 60. * uPixel + 1.), k)) - .5) * I * .5;
    float row = floor(zz / I + .5), keep = mod(row, 2.) < .5 ? 1. : 1. - smoothstep(.3, .9, want - k);
    float lift = smoothstep(.5, .66, noise(vec2(u / exp2(floor(log2(fu * 46. * uPixel))), row * 7.1)));
    ink = max(ink, tall * cliff * lift * keep * clamp(.45 * uPixel + .5 - abs(zz - row * I) / fz, 0., 1.) * mix(.45, .9, dark));
  }
  if (talus > .01) ink = max(ink, hang(u, fu, z, fz, 6.5, 30., talus * mix(.14, .85, dark * dark) * mix(1., .6, cloud), mix(.7, 1.1, dark), salt + 3.));
  // Level ground: a few short marks for brush.
  float open = 1. - smoothstep(.1, .3, steep);
  if (open > .01 && d > 420.) {
    float size = exp2(floor(log2(foot * 9. * uPixel + 2.))), low = max(abs(dot(n, view)), .02);
    vec2 w = mat2(.82, .57, -.57, .82) * p / size, c = floor(w), o = vec2(hash(c), hash(c + 31.7)) - .5, q = (w - (c + .5 + o * .9)) * size * mat2(.82, .57, -.57, .82);
    vec2 across = normalize(vec2(-away.z, away.x)); float grove = smoothstep(.46, .72, noise(p / 330.) * .6 + noise(p / 90.) * .4);
    // Seen at a low angle the marks would crowd into bars, so fewer are drawn.
    float on = step(hash(c + 11.3), (.03 + .42 * grove) * clamp(size * low / (foot * uPixel * 5.), 0., 1.)), len = mix(1.2, 2.8, hash(c + 5.)) * uPixel;
    vec2 at = vec2(dot(q, across) / foot, dot(q, vec2(-across.y, across.x)) * low / foot);
    ink = max(ink, on * open * clamp(.6 * uPixel + .5 - abs(at.y - .14 * at.x * at.x / uPixel / len), 0., 1.) * clamp(len + .5 - abs(at.x), 0., 1.));
  }
  // From far off a gully is one line. Up close, and on cliffs, it is only a place for more strokes.
  ink = max(ink, gully * .9 * thin * (1. - cliff) * smoothstep(.22, .5, noise(vec2(u, z) / (foot * 26. * uPixel))));
  ink *= mix(1., .5, far);
  olive *= mix(1., .62, far);
  oMark = vec4(ink, olive, pale, 1.);
}`;

// How much of the sun reaches each cell of a grid. Walk toward the sun and see how closely the land
// comes to the line. This runs once for each place of the sun.
export const shadow = `
precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 color; uniform vec3 uSun; uniform int uLevel;
${ground}
void main(){
  vec4 b = uBox[uLevel]; float cell = uCell[uLevel], open = 1.; vec2 p = b.xy + vUv * b.zw;
  float z = heightAt(p, cell), t = max(cell * 1.6, 3.), rise = uSun.y / max(length(uSun.xz), .001); vec2 way = normalize(uSun.xz);
  for (int i = 0; i < 34; i++) {
    float gap = z + t * rise - heightAt(p + way * t, max(cell, t * .025));
    open = min(open, .5 + gap / (t * .035 + cell * .6));
    if (open <= 0. || t > 16000.) break;
    t *= 1.3;
  }
  color = vec4(clamp(open, 0., 1.));
}`;

export const waterVertex = `in vec3 aNext; in float aSide; out vec3 vWorld; ${project}${ground}
void main(){
  vec2 way = normalize(aNext.xy - position.xy + 1e-4), p = position.xy + vec2(-way.y, way.x) * aSide * max(7., distance(position.xy, uEye.xz) * .0009);
  vWorld = vec3(p.x, (heightAt(position.xy, 10.) + 2. + distance(position.xy, uEye.xz) * .0006) * uLift, p.y);
  gl_Position = project(vWorld);
}`;
export const waterFragment = `precision highp float; in vec3 vWorld; ${outputs} uniform float uSplit, uPhoto; ${project}
void main(){ if (behind(vWorld)) discard; oShape = vec4(log(distance(vWorld, uEye)), 1., 0., 0.); oMark = uPhoto > .5 && gl_FragCoord.x > uSplit ? vec4(.40, .46, .44, 2.) : vec4(0., 0., 0., 1.5); }`;

export const plantVertex = `
in vec4 aPlace; in vec4 aSize; in float aWood; out vec3 vWorld, vLocal, vNormal; out float vWood, vSeed;
${project}
void main(){
  float t = aSize.z * 6.2832, c = cos(t), s = sin(t); mat2 m = mat2(c, s, -s, c);
  vec3 q = position, scale = vec3(aSize.y, aSize.x, aSize.y); q *= scale;
  vec3 n = normal / scale; q.xz = m * q.xz; n.xz = m * n.xz;
  vLocal = position * scale + aSize.z * 40.; vNormal = normalize(n); vWood = aWood; vSeed = aSize.z;
  vWorld = vec3(aPlace.x, aPlace.y * uLift, aPlace.z) + q;
  gl_Position = project(vWorld);
}`;
export const plantFragment = `
precision highp float; in vec3 vWorld, vLocal, vNormal; in float vWood, vSeed; ${outputs}
uniform vec3 uSun; uniform float uPixel, uSplit, uPhoto, uFine; ${noise}${project}
float tufts(vec3 g, float light){
  vec3 base = floor(g - .5), near_ = vec3(9.); float best = 9., pick = 0.;
  for (int i = 0; i < 8; i++) {
    vec3 c = base + vec3(i & 1, (i >> 1) & 1, i >> 2), h = fract(sin(vec3(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(269.5, 183.3, 246.1)), dot(c, vec3(113.5, 271.9, 124.6)))) * 43758.5453), v = g - c - .2 - h * .6;
    float s = dot(v, v);
    if (s < best) { best = s; near_ = v; pick = h.x; }
  }
  float r = sqrt(best), top = dot(near_ / max(r, .01), normalize(uSun + vec3(0., .9, 0.)));
  // The rim under the ball, wider in the shade, with a ragged edge.
  float rag = (noise3(g * 4.) - .5) * 1.1, dark = r * 1.5 - top * .62 + rag + (.5 - light) * 1.15 + (pick - .5) * .35;
  return smoothstep(.62, .74, dark);
}
void main(){
  if (behind(vWorld)) discard;
  vec3 away = vWorld - uEye, n = normalize(vNormal); float d = length(away), face = -dot(n, away) / d;
  float px = max(length(dFdx(vLocal)), length(dFdy(vLocal)));
  float tuft = noise3(vLocal * 9.) * .5 + noise3(vLocal * 27.) * .5;
  if (vWood < .05 && uFine > .5 && face < .62 * smoothstep(.38, .72, tuft)) discard;
  float light = dot(n, uSun) * .62 + n.y * .22 + .30 + (tuft - .5) * .7;
  oShape = vec4(log(d), 2. + vSeed + floor(vWood * 4.) * .13, n.xz * .3);
  if (uPhoto > .5 && gl_FragCoord.x > uSplit) {
    vec3 c = vWood > .5 ? vec3(.30, .24, .19) : mix(vec3(.10, .14, .07), vec3(.30, .35, .19), clamp(light, 0., 1.));
    oMark = vec4(mix(c, vec3(.62, .70, .80), 1. - exp(-d / 42000.)), 2.); return;
  }
  float ink;
  if (vWood > .5) {
    float grain = abs(fract(atan(n.z, n.x) * 3.2 + noise3(vLocal * vec3(3., 1.2, 3.)) * 2.4) - .5);
    ink = max(smoothstep(.30, .42, grain), 1. - smoothstep(.1, .5, light));
  } else if (vWood > .05) {
    // One spray, dark or light as a whole.
    ink = smoothstep(-.03, .03, (vWood - .1) / .3 - .12 - light * .78);
  } else if (uFine > .5) {
    // Each tuft is a small ball with a dark underside, at about one size on the page. In the shade the dark
    // parts grow until they meet.
    float size = log2(1. / (px * 9. * uPixel)), step_ = floor(size), part = smoothstep(.35, .65, size - step_);
    ink = mix(tufts(vLocal * exp2(step_), light), tufts(vLocal * exp2(step_ + 1.), light), part);
  } else ink = mix(.95, .30, smoothstep(.15, .8, light));
  oMark = vec4(ink, 1., 1., 1.);
}`;

export const flat = `out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

export const press = `
precision highp float; precision highp sampler2D;
in vec2 vUv; out vec4 color;
uniform sampler2D uMark, uShape, uPlate, uSky; uniform vec2 uSize, uTurn, uHalf; uniform vec4 uFrame; uniform vec3 uStones, uSun;
uniform float uPixel, uBend, uSplit, uUsePlate, uPhoto, uLine, uDrawn, uTint;
${noise}
const vec3 PAPER = vec3(.992, .925, .765), BUFF = vec3(.925, .795, .545), OLIVE = vec3(.600, .492, .290), INK = vec3(.105, .078, .048);
vec2 ray(vec2 uv){ // bearing and angle above level, in radians
  vec2 q = (uv * 2. - 1.) * uHalf; float cp = cos(uTurn.y), sp = sin(uTurn.y);
  vec3 v = vec3(q.x, q.y * cp + sp, cp - q.y * sp);
  vec2 plain = vec2(atan(v.x, v.z), atan(v.y, length(v.xz))), rolled = vec2(q.x, q.y + uTurn.y);
  return mix(plain, rolled, uBend) + vec2(uTurn.x, 0.);
}
float near(vec2 uv){ vec4 m = texture(uMark, uv); return m.a < .25 ? 0. : exp(-texture(uShape, uv).x); }
void main(){
  vec2 px = 1. / uSize, at = gl_FragCoord.xy / uPixel;
  // A hand is never quite steady.
  vec2 uv = vUv + (vec2(noise(at / 9.), noise(at / 9. + 40.)) - .5) * px * uPixel * 1.1;
  uv = (floor(uv * uSize) + .5) * px; // whole pixels, so that no point is compared with itself
  vec4 mark = texture(uMark, uv), shape = texture(uShape, uv); vec2 look = ray(vUv);
  if (gl_FragCoord.x < uSplit && uUsePlate > .5) {
    vec2 q = vec2((look.x - uFrame.x) / (uFrame.y - uFrame.x), (look.y - uFrame.w) / (uFrame.z - uFrame.w));
    color = vec4(q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1. ? PAPER : texture(uPlate, q).rgb, 1.); return;
  }
  bool photo = uPhoto > .5 && gl_FragCoord.x > uSplit;
  vec3 dir = vec3(sin(look.x) * cos(look.y), sin(look.y), -cos(look.x) * cos(look.y));
  if (photo) {
    vec3 sky = mix(vec3(.80, .86, .90), vec3(.36, .54, .76), smoothstep(0., .6, look.y));
    color = vec4(mark.a > .25 ? mark.rgb : sky, 1.); return;
  }
  float grain = noise(at / .8) * .65 + noise(at / 1.9 + 9.) * .35, ink = 0., olive, pale;
  if (mark.a < .25) {
    // Sky: the dark tint thins to nothing at the horizon and is wiped away for clouds.
    vec3 q = dir / (abs(dir.y) + .22); float e = clamp(look.y / .55, 0., 1.);
    float bank = noise3(q * vec3(1.4, 4., 2.2) + 3.) * .42 + noise3(q * vec3(3.6, 11., 6.)) * .26 + noise3(q * vec3(9., 30., 15.)) * .19 + noise3(q * vec3(22., 70., 38.)) * .13;
    float cloud = smoothstep(.50, .80, bank) * smoothstep(.10, .24, look.y);
    olive = smoothstep(.0, .8, e) * .84 * (1. - cloud * .72); pale = smoothstep(-.02, .22, look.y) * (1. - cloud * .5);
  } else {
    ink = mark.r; olive = mark.g; pale = mark.b;
    if (mark.a > 1.25 && mark.a < 1.75) { ink = 0.; olive = 0.; pale = 0.; }
  }
  // Outlines: 1/distance changes evenly across a flat surface, so a step much larger than the one before it is an edge.
  float c = near(uv), weight = c > 0. ? mix(.62, 1.25, smoothstep(.0002, .012, c)) : 0., edge = 0.;
  if (c > 0.) {
    vec2 o = px * max(1., floor(uPixel * weight + .5));
    float l = near(uv - vec2(o.x, 0)), r = near(uv + vec2(o.x, 0)), b = near(uv - vec2(0, o.y)), t = near(uv + vec2(0, o.y));
    float h = c - min(l, r) - 2.6 * max(max(l, r) - c, 0.), v = c - min(b, t) - 2.6 * max(max(b, t) - c, 0.);
    float jump = max(h, v) / c, id = 0.;
    for (int i = 0; i < 4; i++) { vec2 s = i < 2 ? vec2(float(i) * 2. - 1., 0) : vec2(0, float(i) * 2. - 5.); id = max(id, step(.02, abs(texture(uShape, uv + o * s).y - shape.y)) * step(near(uv + o * s), c)); }
    edge = max(smoothstep(.006, .03, jump), id * step(1.5, shape.y) * smoothstep(120., 40., 1. / c)) * mix(.72, 1., smoothstep(.00003, .0002, c));
  }
  // The drawing appears from the skyline forward.
  float far = c > 0. ? -log(c) : 11.5, shown = smoothstep(uDrawn, uDrawn + .5, far + (noise(at / 60.) - .5) * .9);
  ink = max(ink, edge) * shown;
  // Lithographic crayon: tint breaks up on the grain of the stone.
  float o = clamp(olive * uTint, 0., 1.) * uStones.y; o = clamp(o * (.88 + .24 * smoothstep(.25, .75, grain)), 0., 1.) * smoothstep(.0, .35, o + grain * .18);
  float buff = clamp(pale * uTint, 0., 1.) * uStones.z * (.86 + .22 * grain);
  vec3 page = PAPER * mix(vec3(1.), BUFF / PAPER, buff) ; page *= mix(vec3(1.), OLIVE / BUFF, o);
  page = mix(page, INK, ink * uStones.x * (.9 + .1 * grain));
  if (uLine > .5) { float y = texture(uSky, vec2((look.x - uFrame.x) / (uFrame.y - uFrame.x), .5)).r;
    if (look.x > uFrame.x && look.x < uFrame.y) page = mix(page, vec3(.70, .16, .08), clamp(1.1 * uPixel + .5 - abs(look.y - y) / (uHalf.y * 2. * px.y), 0., 1.)); }
  color = vec4(page, 1.);
}`;

export const show = `precision highp float; in vec2 vUv; out vec4 color; uniform sampler2D uPage; void main(){ color = vec4(texture(uPage, vUv).rgb, 1.); }`;
export const lay = `precision highp float; in vec2 vUv; out vec4 color; uniform sampler2D uPage; uniform float uShare; void main(){ color = vec4(texture(uPage, vUv).rgb, uShare); }`;

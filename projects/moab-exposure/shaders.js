// Shaders for the Moab scene. Heights come from up to four nested grids: 0 far, 1 region, 2 around the edge, 3 at the edge.
const GRIDS = `
uniform highp sampler2D uH0, uH1, uH2, uH3;
uniform vec4 uL[4]; // left, top, step and margin of each grid
uniform vec2 uN[4]; // columns and rows
uniform float uOn;  // 1 when grids 2 and 3 are loaded
float inside(int i, vec2 p) {
  vec2 a = p - uL[i].xy, b = uL[i].xy + uN[i] * uL[i].z - p;
  return smoothstep(0., uL[i].w, min(min(a.x, a.y), min(b.x, b.y)));
}
`;

export const HEIGHT = GRIDS + `
float cells(highp sampler2D t, vec2 uv, int lod) {
  ivec2 s = textureSize(t, lod);
  vec2 p = clamp(uv * vec2(s) - .5, vec2(0.), vec2(s) - 1.001);
  ivec2 i = ivec2(p); vec2 f = p - vec2(i);
  return mix(mix(texelFetch(t, i, lod).r, texelFetch(t, i + ivec2(1, 0), lod).r, f.x),
    mix(texelFetch(t, i + ivec2(0, 1), lod).r, texelFetch(t, i + ivec2(1, 1), lod).r, f.x), f.y);
}
float grid(highp sampler2D t, int i, vec2 p, float span) {
  vec2 uv = (p - uL[i].xy) / (uN[i] * uL[i].z);
  float lod = clamp(log2(span / uL[i].z), 0., 7.);
  int k = int(lod); float f = lod - float(k);
  float h = cells(t, uv, k);
  return f > .001 ? mix(h, cells(t, uv, k + 1), f) : h;
}
float ground(vec2 p, float span) {
  float w3 = uOn * inside(3, p), w2 = uOn * inside(2, p), w1 = inside(1, p), h = 0.;
  if (w3 >= 1.) return grid(uH3, 3, p, span);
  if (w2 < 1.) { if (w1 < 1.) h = grid(uH0, 0, p, span); if (w1 > 0.) h = mix(h, grid(uH1, 1, p, span), w1); }
  if (w2 > 0.) h = mix(h, grid(uH2, 2, p, span), w2);
  return w3 > 0. ? mix(h, grid(uH3, 3, p, span), w3) : h;
}
`;

// Sky color toward a direction. The colors come from the Sun's height in scene.js.
export const SKY = `
uniform vec3 uZenith, uHorizon, uWarm, uSun, uSunColor;
vec3 skyColor(vec3 d) {
  float up = max(d.y, 0.);
  float toward = clamp(dot(normalize(vec3(d.x, 0., d.z) + 1e-5), normalize(vec3(uSun.x, 0., uSun.z) + 1e-5)) * .5 + .5, 0., 1.);
  vec3 low = mix(uHorizon, uWarm, pow(toward, 2.4));
  return mix(uZenith, low, exp(-up * mix(9., 4.6, toward)));
}
`;

export const FULL = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

// One texture for each grid: slope east, slope south, share of open sky, and drop in meters / 255.
export const surfaceFragment = `
uniform highp sampler2D uH; uniform sampler2D uSky, uDrop; uniform vec2 uCells; uniform float uStep, uHasDrop;
varying vec2 vUv;
float h(vec2 o) { return texelFetch(uH, ivec2(clamp(floor(vUv * uCells) + o, vec2(0.), uCells - 1.)), 0).r; }
void main() {
  vec2 g = vec2(h(vec2(1., 0.)) - h(vec2(-1., 0.)), h(vec2(0., 1.)) - h(vec2(0., -1.))) / (2. * uStep);
  vec3 n = normalize(vec3(-g.x, 1., -g.y));
  vec2 flip = vec2(vUv.x, 1. - vUv.y);
  gl_FragColor = vec4(n.x, n.z, uHasDrop > .5 ? texture2D(uSky, flip).r : 1., uHasDrop > .5 ? texture2D(uDrop, flip).r : 0.);
}`;

// How much of the Sun each cell of a grid sees. It runs only when the Sun moves.
export const shadowFragment = HEIGHT + `
uniform vec3 uSun; uniform vec4 uRect; uniform float uCell;
varying vec2 vUv;
void main() {
  vec2 p = uRect.xy + vUv * uRect.zw;
  float y = ground(p, uCell) + uCell * .35, lit = 1., t = uCell * 1.2;
  if (uSun.y < -.02) { gl_FragColor = vec4(0.); return; }
  for (int i = 0; i < 110; i++) {
    vec3 q = vec3(p.x, y, p.y) + uSun * t;
    float gap = q.y - ground(q.xz, max(uCell, t * .012));
    lit = min(lit, .5 + gap / (t * .012 + uCell * .25));
    if (lit <= 0. || q.y > 3950. || t > 60000.) break;
    t += max(uCell * .8, t * .055);
  }
  gl_FragColor = vec4(smoothstep(0., 1., clamp(lit, 0., 1.)));
}`;

// Relief too small for the lidar: bumps up to about 15 cm, and a rim that wanders by half a meter instead of running
// straight from point to point. It is drawn, not measured, and it fades out 180 m from the eye.
const RELIEF = `
uniform sampler2D uNoise;
vec2 wander(vec2 p) { return (textureLod(uNoise, p / 9.7, 4.6).rg - .5) * 1.7; } // smooth, or the lip turns into spikes
float relief(vec2 p) {
  float slab = textureLod(uNoise, p / 13., 1.5).r;
  float step1 = smoothstep(.47, .50, slab) + smoothstep(.60, .625, slab);
  return step1 * .09 + (textureLod(uNoise, p / 3.1, 4.).g - .5) * .14 + (textureLod(uNoise, p / 1.1, 4.).r - .5) * .03;
}
`;

export const landVertex = HEIGHT + RELIEF + `
attribute vec4 aNode; // x and z of the corner, width, and the distance where this size of square ends
uniform float uBase;
varying vec3 vWorld; varying vec2 vAt;
void main() {
  vec2 p = aNode.xy + position.xy / 64. * aNode.z;
  float away = length(vec3(p.x - cameraPosition.x, cameraPosition.y - uBase, p.y - cameraPosition.z));
  float melt = clamp((away / aNode.w - .78) / .20, 0., 1.);
  p -= fract(position.xy * .5) * 2. * aNode.z / 64. * melt;
  float fine = uOn * smoothstep(180., 50., away);
  vAt = p + (fine > 0. ? wander(p) * fine : vec2(0.));
  vWorld = vec3(p.x, ground(vAt, aNode.z / 64. * exp2(melt)) + (fine > 0. ? relief(p) * fine : 0.), p.y);
  vec3 q = vWorld;
  vec2 far = p - cameraPosition.xz;
  q.y -= dot(far, far) / 14600000.; // the Earth curves away, and air bends light part of the way back
  gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.);
}`;

export const landFragment = GRIDS + SKY + RELIEF + `
uniform sampler2D uS0, uS1, uS2, uS3, uG0, uG1, uG2, uG3, uD1, uD2, uD3;
uniform float uGlow, uDay, uAir, uMapView, uTime, uLight;
uniform vec3 uAmbient;
uniform vec4 uPick; // x, z, radius and strength of the measuring circle
varying vec3 vWorld; varying vec2 vAt;
vec2 at(int i, vec2 p) { vec2 v = (p - uL[i].xy) / (uN[i] * uL[i].z); return v; }
vec4 noise(vec2 p) { return texture2D(uNoise, p); }
vec3 linear(vec3 c) { return c * c * (c * .305 + .682) + c * .0125; }
// Dark red at the smallest drop on the map, then orange, then cream.
vec3 ember(float m) {
  float t = clamp((m - 50.) / 100., 0., 1.);
  vec3 c = mix(vec3(.17, .018, .003), vec3(.86, .20, .030), smoothstep(0., .5, t));
  return mix(c, vec3(1.12, .74, .40), smoothstep(.42, 1., t));
}
// Stones: how far inside the nearest one, a number for it, and the way its side faces.
vec4 stones(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec4 o = vec4(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), h = i + g; vec3 q = fract(vec3(h.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); q = fract((q.xxy + q.yzz) * q.zyx);
    float size = .07 + .30 * q.z * q.z * q.z; vec2 d = (g + .2 + .6 * q.xy - f) * mat2(1., .4 * q.x, -.4 * q.y, 1.);
    float k = 1. - length(d) / size;
    if (k > o.x) o = vec4(k, q.x, -d / size);
  }
  return o;
}
void main() {
  vec2 p = vAt, w0 = vWorld.xz;
  float dist = distance(cameraPosition, vWorld);
  float w1 = inside(1, p), w2 = uOn * inside(2, p), w3 = uOn * inside(3, p);
  vec4 s = texture2D(uS0, at(0, p)); vec3 g = texture2D(uG0, vec2(at(0, p).x, 1. - at(0, p).y)).rgb; float sun = 1.;
  vec2 q = at(1, p); s = mix(s, texture2D(uS1, q), w1); g = mix(g, texture2D(uG1, vec2(q.x, 1. - q.y)).rgb, w1); sun = mix(sun, texture2D(uD1, q).r, w1);
  q = at(2, p); s = mix(s, texture2D(uS2, q), w2); g = mix(g, texture2D(uG2, vec2(q.x, 1. - q.y)).rgb, w2); sun = mix(sun, texture2D(uD2, q).r, w2);
  q = at(3, p); vec4 s3 = texture2D(uS3, q); vec4 s3b = textureLod(uS3, q, 2.);
  float wall = smoothstep(.45, .8, length(s3b.xy)) * w3; s3.xyz = mix(s3.xyz, s3b.xyz, wall * .8); s = mix(s, s3, w3); g = mix(g, texture2D(uG3, vec2(q.x, 1. - q.y)).rgb, w3); sun = mix(sun, mix(texture2D(uD3, q).r, textureLod(uD3, at(3, p + s3b.xy * 2.2), 1.6).r, wall), w3);
  vec3 n = normalize(vec3(s.x, sqrt(max(.0004, 1. - s.x * s.x - s.y * s.y)), s.y));

  g = linear(g);
  float lum = dot(g, vec3(.3, .6, .1));
  g = mix(vec3(lum), g, 1.25) * vec3(1.10, .97, .86);
  float near = smoothstep(260., 12., dist), close = smoothstep(70., 9., dist);
  float steep = smoothstep(.80, .52, n.y);

  // Rock on the walls. An aerial photograph sees almost nothing of a cliff, so this part is drawn: upright joints,
  // dark varnish running down from the rim, and thin level beds.
  float turn = smoothstep(.35, .65, abs(n.x) / (abs(n.x) + abs(n.z) + 1e-4));
  vec4 a1 = mix(noise(vec2(p.x, vWorld.y * .085) / 61.), noise(vec2(p.y, vWorld.y * .085) / 61.), turn);
  vec4 a2 = mix(noise(vec2(p.x, vWorld.y * .16) / 14.3 + .37), noise(vec2(p.y, vWorld.y * .16) / 14.3 + .37), turn);
  vec4 a3 = mix(noise(vec2(p.x, vWorld.y * .7) / 5.1), noise(vec2(p.y, vWorld.y * .7) / 5.1), turn);
  float bed = noise(vec2(p.x * .0011 + p.y * .0009, vWorld.y / 23.)).g, bed2 = noise(vec2(.3 + p.x * .002, vWorld.y / 5.3)).b;
  float varnish = smoothstep(.44, .72, a1.r * .62 + a2.g * .38);
  float joint = smoothstep(.60, .72, a2.r) * .55 + smoothstep(.62, .74, a1.b) * .45;
  float beds = smoothstep(.45, .75, noise(vec2(p.x + p.y, vWorld.y * 2.) / 410.).r);
  vec3 rock = mix(vec3(.45, .175, .090), vec3(.56, .285, .165), smoothstep(.3, .75, a1.g * .7 + bed * .3));
  rock = mix(rock, vec3(.155, .055, .036), varnish * .72);
  rock *= (1. - .55 * joint) * (.82 + .36 * a3.g) * (1. + (bed2 - .5) * .34 * beds);
  rock = mix(rock, rock * (.4 + lum * 3.2), .35);

  // Close to the eye the photograph is too coarse, so slickrock, cracks, sand and stones are drawn over it.
  vec4 f1 = noise(w0 / 3.7), f2 = noise(w0.yx / .83 + .21), f3 = noise(w0 / 19.), f4 = noise(w0 / .31);
  float slab = noise(w0 / 13.).r, bare = smoothstep(.42, .50, slab);
  g *= 1. + near * ((f1.g - .5) * .5 + (f2.r - .5) * .45 + (f3.g - .5) * .35);
  // Past the 1 m grid the slopes are smooth, so a little texture stands in for gullies and talus.
  float mid = (1. - w3) * smoothstep(4200., 700., dist); vec4 m1 = noise(w0 / 613.), m2 = noise(mat2(.8, .6, -.6, .8) * w0 / 211.);
  g *= 1. + mid * ((m1.a - .5) * .55 + (m2.a - .5) * .5);
  vec3 bump = vec3(0.);
  if (close > 0.) {
    float lam = noise(vec2(dot(w0, vec2(.8, .6)) / 1.3 + f1.r * .5, dot(w0, vec2(-.6, .8)) / 40.)).b;
    vec3 slick = mix(vec3(.30, .150, .088), vec3(.40, .235, .150), lam) * (.72 + .5 * f1.g) * (.86 + .28 * f4.r);
    slick = mix(slick, vec3(.13, .075, .055), smoothstep(.60, .74, noise(w0 / 5.3 + .4).b) * .6); // desert varnish and lichen
    vec3 sand = vec3(.31, .140, .072) * (.80 + .4 * f2.g) * (.88 + .24 * f4.g);
    vec3 made = mix(sand, slick, bare);
    float cw = max(.010, fwidth(f3.b) * 1.2), crack = (1. - smoothstep(cw * .4, cw * 1.6, abs(noise(w0 / 17.).b - .5))) * bare;
    made *= 1. - .5 * crack;
    float lip = smoothstep(.455, .475, slab) * smoothstep(.50, .485, slab);
    made *= 1. - .16 * lip;
    vec2 rough = (f4.rb - .5) * .16; vec4 s1 = stones(w0 / .42 + rough), s2 = stones(w0 / .15 + 7. + rough);
    float few = smoothstep(.45, .62, f1.b) * (1. - .75 * bare), k1 = step(.6, fract(s1.y * 7.)) * few, k2 = few * smoothstep(14., 5., dist);
    float o1 = smoothstep(0., .16, s1.x) * k1, o2 = smoothstep(0., .2, s2.x) * k2;
    made = mix(made, vec3(.33, .18, .115) * (.55 + .8 * fract(s2.y * 5.)), o2 * .8);
    made = mix(made, mix(vec3(.28, .125, .070), vec3(.44, .31, .225), fract(s1.y * 3.)) * (.7 + .5 * f4.g), o1);
    made *= 1. - .45 * (smoothstep(0., .5, stones(w0 / .42 + rough + normalize(uSun.xz + 1e-4) * .07).x) * k1) * (1. - o1); // the shade a stone throws
    g = mix(g, made * mix(1., clamp(lum / .28, .45, 1.5), .55), close * .92);
    float e = max(.03, dist * .004), r0 = relief(w0);
    bump = vec3(r0 - relief(w0 + vec2(e, 0.)), 0., r0 - relief(w0 + vec2(0., e))) / e * .55;
    bump.xz += (s1.zw * o1 * 1.1 + s2.zw * o2 * (1. - o1) * .9);
    bump.xz += (f4.gb - .5) * .3 * smoothstep(16., 3., dist);
  }
  vec3 c = mix(g, rock, steep);

  // Small slopes for the light to catch.
  vec3 side = normalize(vec3(n.z, 0., -n.x) + 1e-5);
  float push = (a2.r - .5) * .9 + (a1.b - .5) * .8 + (a3.r - .5) * .55;
  vec3 bent = n + steep * (side * push + vec3(0., (bed2 - .5) * .55 * beds, 0.));
  bent += (1. - steep) * near * vec3(f1.r - .5 + (f2.g - .5) * .8, 0., f1.b - .5 + (f2.b - .5) * .8) * mix(.55, .16, close);
  bent += (1. - steep) * mid * vec3(m1.a - .5 + (m2.b - .5) * .7, 0., m1.b - .5 + (m2.a - .5) * .7) * .7;
  bent = normalize(bent + bump * close * (1. - steep));

  float open = s.z * (1. - steep * joint * .5);
  float direct = max(dot(bent, uSun), 0.) * sun * smoothstep(-.012, .03, uSun.y);
  vec3 flatSun = normalize(vec3(uSun.x, .22, uSun.z));
  vec3 light = uSunColor * direct + uAmbient * open * (.55 + .45 * bent.y) + uWarm * open * pow(max(dot(bent, flatSun) * .5 + .5, 0.), 3.) * .62;
  light += vec3(.5, .2, .1) * dot(uSunColor + uAmbient, vec3(.33)) * (1. - bent.y) * .10; // light off the red ground
  c *= light * uLight * (1. - .52 * uMapView); // the overview is dark, like the posted map, so the rims read first

  // The measure: how far the ground falls within 50 m of here. It shines only where a person could stand.
  float drop = s.w * 255.;
  // From high up a rim is thinner than a pixel. A sharper copy of the grid keeps its true value instead of an average with flat ground.
  if (uMapView > 0.) drop = mix(drop, max(drop, texture2D(uS1, at(1, p), -2.).w * 255.), uMapView * w1);
  float far = mix(1., .42, smoothstep(900., 5200., dist) * (1. - uMapView)) * (.05 + .47 * smoothstep(7., 75., dist) + .48 * smoothstep(150., 1300., dist)); // close by, the rock shows through
  float shown = smoothstep(49., 51., drop) * (1. - w3 * smoothstep(.62, .5, n.y));
  vec3 fire = ember(drop) * shown * far * uGlow * (1. + 1.1 * uMapView);
  c = mix(c, c * .35, shown * uGlow * .8 * far) + fire * (.62 + .55 * smoothstep(.0, .35, lum) + .5 * (f1.g - .5) * near) * (.75 + .25 * open);

  // The circle under the pointer.
  float r = distance(p, uPick.xy), px = max(fwidth(r), .02);
  c += vec3(.55, .78, 1.) * uPick.w * (1. - smoothstep(px * .8, px * 2., abs(r - uPick.z))) * .38;

  vec3 v = normalize(vWorld - cameraPosition);
  float air = 1. - exp(-pow(dist * uAir, 1.15));
  vec3 haze = skyColor(normalize(vec3(v.x, max(v.y, 0.) + .015, v.z)));
  c = mix(c, haze, air * (1. - .86 * uMapView));
  float edge = (1. - w1) * uMapView; // the poster ends where the 30 m grid ends
  gl_FragColor = vec4(mix(c, uZenith * .35, edge), 1.);
}`;

export const skyVertex = `varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }`;
export const skyFragment = SKY + `
uniform float uMapView; varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir), c = skyColor(d);
  float near = dot(d, uSun);
  c += uSunColor * (smoothstep(.99995, .99998, near) * 14. + pow(max(near, 0.), 900.) * .35 + pow(max(near, 0.), 40.) * .05) * smoothstep(-.02, .01, uSun.y);
  gl_FragColor = vec4(mix(c, uZenith * .35, uMapView), 1.);
}`;

export const starVertex = `attribute vec2 look; uniform mat3 uToSky; uniform float uScale, uDark; varying vec3 vColor;
void main() {
  vec3 d = uToSky * position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(d, 1.);
  gl_Position = p.xyww;
  float limit = mix(-2., 6.4, uDark), seen = smoothstep(-.3, 1.2, limit - look.x) * smoothstep(.0, .14, d.y);
  float flux = pow(2.512, -look.x);
  gl_PointSize = uScale * clamp(1.8 + 3.2 * pow(flux, .30), 1.8, 11.);
  vec3 tint = mix(vec3(.72, .82, 1.), vec3(1., .78, .55), clamp((look.y + .2) / 1.7, 0., 1.));
  vColor = tint * clamp(.10 + .9 * pow(flux, .42), 0., 1.5) * seen;
  if (seen <= 0.) gl_Position = vec4(2., 2., 2., 1.);
}`;
export const starFragment = `varying vec3 vColor; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vColor * exp(-r * r * 4.) * smoothstep(1., .7, r), 1.); }`;

// Glow around bright pixels, in five sizes.
export const brightFragment = `uniform sampler2D uMap; varying vec2 vUv; void main() { vec3 c = min(texture2D(uMap, vUv).rgb, vec3(6.)); float m = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(.55, 1.5, m), 1.); }`;
export const shrinkFragment = `uniform sampler2D uMap; uniform vec2 uPx; varying vec2 vUv; void main() { vec3 c = vec3(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(uMap, vUv + vec2(x, y) * uPx).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); gl_FragColor = vec4(c / 16., 1.); }`;
export const growFragment = `uniform sampler2D uMap, uAdd; uniform vec2 uPx; varying vec2 vUv; void main() { vec3 c = vec3(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(uMap, vUv + vec2(x, y) * uPx).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); gl_FragColor = vec4(c / 16. * .85 + texture2D(uAdd, vUv).rgb, 1.); }`;
export const finalFragment = `uniform sampler2D uMap, uBloom; uniform float uFade; varying vec2 vUv;
vec3 film(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main() {
  vec3 c = texture2D(uMap, vUv).rgb + texture2D(uBloom, vUv).rgb * .13;
  vec2 e = vUv - .5; c *= 1. - dot(e, e) * .42;
  c = film(c * .92) * uFade;
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
  gl_FragColor = vec4(c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255., 1.);
}`;

// Plants from the deer scene, lit like the ground.
export const plantVertex = `
attribute vec4 aSpot; // x, y, z and turn
attribute vec3 aSize; // across, up and shade
uniform sampler2D uD3; uniform vec4 uNear; varying vec2 vUvs; varying vec3 vTint, vWorldAt; varying vec3 vN; varying float vSunny;
void main() {
  float a = sin(aSpot.w), b = cos(aSpot.w); mat3 turn = mat3(b, 0., -a, 0., 1., 0., a, 0., b);
  vec3 q = turn * (position * vec3(aSize.x, aSize.y, aSize.x)) + aSpot.xyz;
  vN = normalize(turn * (normal / vec3(aSize.x, aSize.y, aSize.x)));
  vUvs = uv; vTint = color * aSize.z; vWorldAt = q;
  vSunny = textureLod(uD3, (aSpot.xz - uNear.xy) / uNear.zw, 0.).r * mix(.45, 1., clamp(position.y * 1.3, 0., 1.));
  gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.);
}`;
export const plantFragment = SKY + `
uniform sampler2D uTwigs; uniform vec3 uAmbient; uniform float uAir; varying vec2 vUvs; varying vec3 vTint, vWorldAt; varying vec3 vN; varying float vSunny;
void main() {
  bool wood = vUvs.x < .0012 && vUvs.y < .0022;
  vec4 t = wood ? vec4(1.) : texture2D(uTwigs, vUvs);
  if (t.a < .38) discard;
  vec3 n = normalize(vN), c = t.rgb * vTint;
  float d = dot(n, uSun);
  vec3 flatSun = normalize(vec3(uSun.x, .22, uSun.z));
  vec3 light = uSunColor * max(d * .7 + .3, 0.) * vSunny * smoothstep(-.012, .03, uSun.y) + uAmbient * (.6 + .4 * n.y) + uWarm * pow(dot(n, flatSun) * .5 + .5, 3.) * .5;
  c *= light;
  vec3 v = vWorldAt - cameraPosition; float dist = length(v); v /= dist;
  c = mix(c, skyColor(normalize(vec3(v.x, max(v.y, 0.) + .015, v.z))), 1. - exp(-pow(dist * uAir, 1.15)));
  gl_FragColor = vec4(c, 1.);
}`;

// Shader parts that the rock, the river and the leaves share. Scene axes: x east, y up, z south, in meters.
export const NOISE = /* glsl */`
uniform sampler2D uNoise;
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Smooth noise. One texel holds the four corners of its square, so one look is enough and the mix is exact.
vec4 corners(vec2 i) { return texelFetch(uNoise, ivec2(i) & 255, 0); }
float gn(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); vec4 q = corners(i); return mix(mix(q.x, q.y, f.x), mix(q.z, q.w, f.x), f.y); }
vec3 gnd(vec2 p) { // the value and its slope
  vec2 i = floor(p), f = p - i, u = f * f * (3. - 2. * f), d = 6. * f * (1. - f); vec4 q = corners(i); float k = q.x - q.y - q.z + q.w;
  return vec3(mix(mix(q.x, q.y, u.x), mix(q.z, q.w, u.x), u.y), d * vec2(q.y - q.x + k * u.y, q.z - q.x + k * u.x)); }
float gn3(vec3 p) { float i = floor(p.y), f = p.y - i; f = f * f * (3. - 2. * f); vec2 q = p.xz + i * vec2(37., 17.), c = floor(q), g = q - c; g = g * g * (3. - 2. * g);
  vec4 t = mix(corners(c), corners(c + vec2(37., 17.)), f); return mix(mix(t.x, t.y, g.x), mix(t.z, t.w, g.x), g.y); }
`;

// Direct sun with a soft edge. The edge widens with the distance to the rim that casts the shadow, as the sun is half a degree wide.
export const SHADE = /* glsl */`
#ifdef FLAT
#define LOOK 3
#define EDGE 4
#else
#define LOOK 7
#define EDGE 12
#endif
uniform vec3 uSun, uSunCol, uSkyCol, uRockGlow;
uniform highp sampler2D uShade0, uShade1;
uniform mat4 uShadeM0, uShadeM1;
uniform vec4 uShadeK; // meters across and deep, for the near and the far shadow map
uniform float uTime;
// The rock low in the canyon is more stained than the color used for the stored light, so its glow is a little weaker and less orange.
vec3 tame(vec3 g) { return mix(vec3(dot(g, vec3(.3, .55, .15))), g, .64) * .90; }
float blueish(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float shadeIn(highp sampler2D map, vec3 q, float across, float deep, float spin, float least) {
  float seen = 0., n = 0., grow = 3.2 / across; vec2 texel = 1. / vec2(textureSize(map, 0));
  for (int i = 0; i < LOOK; i++) { float a = float(i) * 2.399963 + spin, r = sqrt((float(i) + .5) / float(LOOK)) * grow; float d = textureLod(map, q.xy + vec2(cos(a), sin(a)) * r, 0.).r; if (d < q.z) { seen += d; n++; } }
  if (n < .5) return 1.;
  float wide = clamp((q.z - seen / n) * deep * .0052, least, 3.2) / across, lit = 0.;
  for (int i = 0; i < EDGE; i++) { float a = float(i) * 2.399963 + spin * 1.7, r = sqrt((float(i) + .5) / float(EDGE)) * wide; lit += step(q.z, textureLod(map, q.xy + vec2(cos(a), sin(a)) * r, 0.).r); }
  return lit / float(EDGE);
}
`;
export const LIGHT = SHADE + /* glsl */`
float sunlit(vec3 p, vec3 n) {
  if (uSunCol.r < .001) return 0.;
  float spin = blueish(gl_FragCoord.xy) * 6.2832, lean = 1. - max(0., dot(n, uSun));
  vec3 q = (uShadeM0 * vec4(p + n * (.10 + .25 * lean), 1.)).xyz * .5 + .5;
  vec2 e = abs(q.xy - .5);
  if (max(e.x, e.y) < .47) return shadeIn(uShade0, vec3(q.xy, q.z - .0001), uShadeK.x, uShadeK.y, spin, uShadeK.x / 1800.);
  q = (uShadeM1 * vec4(p + n * (.7 + 1.3 * lean), 1.)).xyz * .5 + .5;
  e = abs(q.xy - .5);
  if (max(e.x, e.y) > .5) return 1.;
  return shadeIn(uShade1, vec3(q.xy, q.z - .0002), uShadeK.z, uShadeK.w, spin, uShadeK.z / 2600.);
}
`;

// Bounced sunlight: 15 weights and a brightness for each point, mixed with this moment's colors.
export const BOUNCE = /* glsl */`
uniform vec3 uC[16];
uniform float uScale;
vec3 bounced(vec4 a, vec4 b, vec4 c, vec4 d) {
  vec3 s = uC[0] + uC[1] * a.x + uC[2] * a.y + uC[3] * a.z + uC[4] * a.w + uC[5] * b.x + uC[6] * b.y + uC[7] * b.z + uC[8] * b.w
    + uC[9] * c.x + uC[10] * c.y + uC[11] * c.z + uC[12] * c.w + uC[13] * d.x + uC[14] * d.y + uC[15] * d.z;
  return max(s, 0.) * d.w * d.w * uScale;
}
`;

export const HAZE = /* glsl */`
uniform vec4 uHaze; // color and how thick
uniform vec4 uScan; // where the laser sweep is, and how far it has gone
uniform vec3 uEye;
vec3 haze(vec3 c, float d) { return mix(uHaze.rgb, c, exp(-d * uHaze.w)); }
`;

export const OCT = /* glsl */`
vec3 oct(vec2 e) { e = e * 2. - 1.; vec3 n = vec3(e, 1. - abs(e.x) - abs(e.y)); if (n.z < 0.) n.xy = (1. - abs(n.yx)) * vec2(n.x >= 0. ? 1. : -1., n.y >= 0. ? 1. : -1.); n = normalize(n); return vec3(n.x, n.z, -n.y); }
`;

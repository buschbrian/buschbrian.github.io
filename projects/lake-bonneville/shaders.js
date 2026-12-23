// GLSL for the Lake Bonneville scene.
//
// Two kinds of small program run on the graphics card. A vertex shader decides where each corner
// of the mesh goes. A fragment shader decides the color of each pixel. Both read the same grids,
// which are stored as textures: the ground, the lake plane, the uplift and the baked light.
// Moving through time changes a few numbers called uniforms. No geometry is built again.
//
// World units are kilometers: x runs east, y up and z south. Heights are drawn at three times
// their true size, so y = (meters - 1278) * 0.003.

export const RELIEF = .003;
export const DATUM = 1278;
// Heights are stored as half floats, which are most exact near zero. 1290 m is near the playas,
// where a few centimeters move a shoreline by kilometers.
export const ZERO = 1290;

const n = value => Number(value).toFixed(4);
// Colors are written as on a paint chip and turned into light, because light adds up and paint does not.
const paint = hex => "vec3(" + [16, 8, 0].map(shift => {
  const c = (hex >> shift & 255) / 255;
  return n(c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
}).join(",") + ")";

// Shared by every shader in the scene.
export const common = info => `
uniform sampler2D uGround, uWest, uJoin;
uniform highp sampler3D uUplift;
uniform float uLevel, uStage, uRise, uRaise, uCrop;
const vec2 GRID = vec2(${n(info.cols)}, ${n(info.rows)});
const vec2 SIZE = vec2(${n(info.cols * info.cell)}, ${n(info.rows * info.cell)});
const vec2 LIFTS = vec2(${n(info.nx)}, ${n(info.ny)});
const vec4 WEST = vec4(${info.frames.west.map(n).join(",")}); // x, z of the northwest corner, then the size
const vec4 RING = vec4(${info.frames.ring.map(n).join(",")});
const vec4 ROUTE = vec4(${info.frames.route.map(n).join(",")});

vec2 basinUv(vec2 xz) { return xz / SIZE + .5; }
// Ground covered by one step on screen, in km. It picks which of the smaller copies to read.
float span = .27;
float copy(float cell) { return max(log2(span / cell), 0.); }
// 1 inside a frame and 0 outside, with a soft edge that is \`soft\` kilometers wide.
float within(vec2 uv, vec2 size, float soft) {
  vec2 edge = min(uv, 1. - uv) * size;
  return smoothstep(0., soft, min(edge.x, edge.y));
}
// Ground height in meters: the 270 m model grid in the basin and a 1 km grid beyond it.
float groundM(vec2 xz) {
  float far = textureLod(uWest, (xz - WEST.xy) / WEST.zw, copy(1.08)).r;
  vec2 uv = basinUv(xz);
  float inside = within(uv, SIZE, 14.);
  return inside > 0. ? mix(far, textureLod(uGround, uv, copy(.27)).r + ${n(ZERO)}, inside) : far;
}
// How far the land has risen since a lake pressed it down, in meters. stage 0 is the smallest
// lake in the model and 1 is the highstand.
float upliftM(vec2 xz, float stage) {
  vec2 g = clamp((basinUv(xz) * GRID - .5) / (GRID - 1.), 0., 1.);
  return texture(uUplift, vec3((g * (LIFTS - 1.) + .5) / LIFTS, stage)).r;
}
// The lake surface as it would sit on today's land. It bows up where the lake was heaviest.
float surfaceM(vec2 xz) { return uLevel + upliftM(xz, uStage); }
// True where water at the current level can reach. A deep valley behind a ridge stays dry.
bool reached(vec2 xz) {
  vec2 uv = basinUv(xz);
  return within(uv, SIZE, .3) > 0. && textureLod(uJoin, uv, copy(.27)).r + ${n(ZERO)} <= uLevel + .02;
}
float toY(float meters) { return (meters - ${n(DATUM)}) * ${RELIEF}; }
`;

// Sky, haze and the last step from light to screen color.
export const air = `
uniform float uHaze;
uniform vec2 uView;
const vec3 SUN = normalize(vec3(-.7071, .8391, -.7071)); // northwest, 40 degrees up, as in relief.py
const vec3 HORIZON = ${paint(0xc9d3d8)};
const vec3 ZENITH = ${paint(0x3f6485)};

vec3 sky(vec3 ray) {
  float up = clamp(ray.y, 0., 1.);
  vec3 color = mix(HORIZON, ZENITH, pow(up, .55));
  float near = max(dot(normalize(ray.xz + 1e-5), normalize(SUN.xz)), 0.);
  return color + vec3(.24, .16, .07) * pow(near, 5.) * pow(1. - up, 3.);
}
// Distant land fades into the sky. uHaze is the distance where that begins.
vec3 aerial(vec3 color, vec3 ray, float km) {
  float clear = exp(-max(km - uHaze, 0.) * .00085);
  return mix(sky(vec3(ray.x, max(ray.y, 0.), ray.z)), color, clear);
}
// Film-like curve: bright values roll off softly instead of clipping to white.
vec3 develop(vec3 c) {
  c *= .92;
  c = clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), 0., 1.);
  c = pow(c, vec3(1. / 2.2));
  // A tiny random step per pixel hides bands in smooth areas such as the sky.
  return c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
}
`;

// Smooth random slopes, used for ripples and for the rush of the flood.
const ripples = `
float hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 noised(vec2 p) { // value, then its slope
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f), du = 6. * f * (1. - f);
  float a = hash2(i), b = hash2(i + vec2(1, 0)), c = hash2(i + vec2(0, 1)), d = hash2(i + vec2(1, 1));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
    du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}
// Ripples are texture, not measured waves. Each size fades out before it gets smaller than a
// few pixels, or it would flicker. The sizes are far larger than real waves, like brush marks.
vec2 swell(vec2 xz, float size, float turn, float drift, float pixel) {
  float show = 1. - smoothstep(.10, .42, pixel / size);
  if (show <= 0.) return vec2(0.);
  vec2 wind = vec2(cos(turn), sin(turn)), across = vec2(-wind.y, wind.x);
  vec2 g = noised(vec2(dot(xz, wind) + uTime * drift, dot(xz, across) * .42) / size).yz;
  return (wind * g.x + across * g.y * .42) * show;
}
`;

export const landVertex = info => common(info) + `
attribute vec4 aNode; // x and z of the corner, width, and the distance where this size of tile ends
varying vec3 vWorld;
void main() {
  // One 64 by 64 patch is drawn hundreds of times. Near tiles are small and far tiles are large.
  vec2 xz = aNode.xy + position.xy / 64. * aNode.z;
  float away = distance(cameraPosition, vec3(xz.x, 0., xz.y));
  // Before a tile hands over to one of twice the size, every second corner slides onto its
  // neighbor. At the border both meshes are the same, so there are no cracks and no pops.
  float melt = clamp((away / aNode.w - .78) / .20, 0., 1.);
  xz -= fract(position.xy * .5) * 2. * aNode.z / 64. * melt;
  span = aNode.z / 64. * exp2(melt);
  float h = groundM(xz);
  if (uRise < .01 && reached(xz)) h = max(h, surfaceM(xz));
  vWorld = vec3(xz.x, toY(h), xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld + vec3(0., uRaise, 0.), 1.);
}`;

export const landFragment = info => common(info) + `
uniform sampler2D uPlane, uDetail, uLightBasin, uLightRing, uLightWest, uRoute, uFlood, uShadow;
uniform float uTime, uPeak, uSpill, uLines, uToday, uShadowOn, uBow;
uniform vec4 uOld;  // lake planes of the four named shorelines
uniform vec4 uSeen; // 1 when the lake has already left that shoreline
varying vec3 vWorld;
` + air + ripples + `
// Light baked by relief.py: 90 m cells in the basin, 360 m around it and 1 km beyond.
float lightAt(vec2 xz) {
  float light = texture2D(uLightWest, (xz - WEST.xy) / WEST.zw).r;
  vec2 ring = (xz - RING.xy) / RING.zw, uv = basinUv(xz);
  light = mix(light, texture2D(uLightRing, ring).r, within(ring, RING.zw, 70.));
  return mix(light, texture2D(uLightBasin, uv).r, within(uv, SIZE, 9.));
}
// Death Valley, the Salton Trough and the Delta islands lie below sea level but are not sea.
bool drained(vec2 xz) {
  vec4 a = vec4(xz - vec2(-330., 708.), vec2(-238., 869.) - xz), b = vec4(xz - vec2(-398., 377.), vec2(-352., 473.) - xz),
    c = vec4(xz - vec2(-794., 166.), vec2(-752., 231.) - xz);
  return all(greaterThan(a, vec4(0.))) || all(greaterThan(b, vec4(0.))) || all(greaterThan(c, vec4(0.)));
}
float detailM(vec2 uv) { return (texture2D(uDetail, uv).r * 255. - 128.) * .5; }

vec3 landColor(vec2 xz, float h, float slope, float north) {
  // Colors follow height alone: salt flat, desert, sage, forest, rock and snow.
  vec3 c = mix(${paint(0x93997f)}, ${paint(0xbcae92)}, smoothstep(0., 900., h));
  c = mix(c, ${paint(0xe0d8c8)}, smoothstep(900., 1290., h));
  c = mix(c, ${paint(0xccbda3)}, smoothstep(1300., 1480., h));
  c = mix(c, ${paint(0xafa58a)}, smoothstep(1480., 1850., h));
  c = mix(c, ${paint(0x868f76)}, smoothstep(1850., 2350., h + north * 170.));
  c = mix(c, ${paint(0x647a6b)}, smoothstep(2300., 2850., h + north * 190.));
  c = mix(c, ${paint(0x989c98)}, smoothstep(2950., 3300., h));
  c = mix(c, ${paint(0xf2f4f4)}, smoothstep(3150., 3650., h - slope * 180.));
  // Steep ground shows more rock.
  return mix(c, ${paint(0x93806f)}, smoothstep(.10, .55, slope) * .40 * (1. - smoothstep(3000., 3300., h)));
}
// Shade turns blue because it is lit by the sky. Sunlit slopes turn warm.
vec3 lit(vec3 color, float light) {
  vec3 shade = mix(vec3(.105, .140, .225), vec3(.94, .92, .87), smoothstep(.03, .64, light) * (.35 + 1.08 * light));
  return color * (shade + max(light - .60, 0.) * vec3(2.0, 1.8, 1.4));
}
// A line about \`width\` pixels wide where v is zero. fwidth is the change of v across one pixel.
float lineAt(float v, float width) {
  return 1. - smoothstep(width * .5 - .5, width * .5 + .7, abs(v) / max(fwidth(v), 1e-5));
}

void main() {
  vec2 xz = vWorld.xz, uv = basinUv(xz);
  vec3 ray = normalize(vWorld + vec3(0., uRaise, 0.) - cameraPosition);
  float km = distance(vWorld + vec3(0., uRaise, 0.), cameraPosition);
  float basin = within(uv, SIZE, .3);
  // The land outside the model dissolves from the far edge inward when the block is lifted.
  if (uCrop > 0. && basin <= 0.) {
    vec2 out2 = max(abs(xz) - SIZE * .5, 0.);
    if (length(out2) > (1. - uCrop) * 1500. - 1.) discard;
  }
  // Read the derivatives before any branch. They are undefined inside one.
  vec2 across = dFdx(xz), along_ = dFdy(xz);
  float pixel = max(length(across), length(along_));
  span = sqrt(max(abs(across.x * along_.y - across.y * along_.x), 1e-9));

  float h = groundM(xz), step_ = max(.4, pixel);
  vec2 fall = vec2(groundM(xz + vec2(step_, 0.)) - h, groundM(xz + vec2(0., step_)) - h) / (step_ * 1000.);
  float slope = length(fall), north = clamp(fall.y * 4., -1., 1.);
  float light = lightAt(xz);

  // The lake plane that would touch this ground. Its zero crossings are shorelines.
  float sharp = basin > 0. ? detailM(uv) * (1. - smoothstep(.12, .4, span)) : 0.;
  float plane = basin > 0. ? textureLod(uPlane, uv, copy(.27)).r + ${n(ZERO)} + sharp : 9999.;
  float join = basin > 0. ? textureLod(uJoin, uv, copy(.27)).r + ${n(ZERO)} : 9999.;
  float over = uLevel - plane; // above zero: under water
  float edge = max(fwidth(plane), 1e-4);
  bool wet = uRise < .01 && basin > 0. && join <= uLevel + .02;

  vec3 color = landColor(xz, h + sharp, slope, north);
  bool sea = h < 1. && !drained(xz);
  if (sea) color = mix(${paint(0x5f8794)}, ${paint(0x24465c)}, smoothstep(0., -2500., h));
  // Ground that the lake has left behind is paler: silt and salt over the old lake bed.
  float bared = basin * step(join, uPeak + .02) * smoothstep(-1., 3., uPeak - plane) * step(uRise, .5);
  color = mix(color, ${paint(0xeae0ca)}, bared * .46 * (1. - smoothstep(.12, .5, slope)));
  color = lit(color, light);
  if (sea) color *= .8 + .4 * light;

  // The four old shorelines, drawn where the water once stood. The land has risen since,
  // so one shoreline is no longer level.
  if (uLines > 0. && basin > 0. && uRise < .5) {
    vec4 near = 1. - smoothstep(vec4(.40), vec4(1.40), abs(vec4(plane) - uOld) / edge);
    near *= uSeen * step(vec4(join), uOld + .02) * step(vec4(uLevel + .3), uOld);
    // Lines closer together than a few pixels would merge into a smear, so steep ground shows fewer.
    near *= 1. - smoothstep(vec4(30.), vec4(90.), vec4(edge)) * vec4(1., 0., .6, 1.);
    vec3 high = mix(${paint(0xc2492a)}, mix(${paint(0xf4e7c4)}, ${paint(0xb5341a)}, clamp(upliftM(xz, 1.) / 80., 0., 1.)), uBow);
    color = mix(color, ${paint(0xfff6e2)}, max(near.x * .55, max(near.z * .85, near.w * .6)) * uLines);
    color = mix(color, high, near.y * uLines);
  }

  if (wet) {
    float cover = smoothstep(-.75, .75, over / edge);
    if (cover > 0.) {
      float top = surfaceM(xz), depth = max(top - h - sharp, 0.);
      // Ripples tilt the surface a little. They are strongest near the camera.
      vec2 g = swell(xz, 46., .62, .55, pixel) * .55 + swell(xz, 17., .35, .34, pixel) * .42
        + swell(xz, 6., .85, .20, pixel) * .32 + swell(xz, 1.9, .5, .10, pixel) * .28 + swell(xz, .55, .7, .05, pixel) * .24;
      float calm = 1. - exp(-depth / 9.);
      vec3 up = normalize(vec3(-g.x * .036 * calm, 1., -g.y * .036 * calm));
      // Look through the surface: bend the ray, follow it to the lake bed and read the light there.
      vec3 down = refract(ray, up, .752);
      vec2 bed = xz + down.xz / max(-down.y, .35) * depth * ${RELIEF};
      float bedLight = lightAt(bed);
      float deep = max(mix(depth, top - groundM(bed), smoothstep(0., 6., depth)), 0.);
      float path = deep * (.5 + .5 / max(-down.y, .4));
      // Water swallows red first and blue last, so the bed turns green, then blue, then dark.
      vec3 through = exp(-path * vec3(.085, .026, .017));
      vec3 floor_ = lit(${paint(0xd9d2b4)}, bedLight) * .82;
      vec3 body = mix(${paint(0x3f959b)}, ${paint(0x1c5877)}, 1. - exp(-deep / 75.));
      body = mix(body, ${paint(0x123c58)}, smoothstep(140., 330., deep));
      // Drowned ranges stay faintly visible at any depth, as on a sea chart.
      body *= .34 + 1.10 * smoothstep(.08, .82, bedLight);
      vec3 water = floor_ * through + body * (1. - through);
      float facing = max(dot(up, -ray), 0.);
      // Rough water seen at a low angle reflects far less than a flat mirror would.
      float mirror = .02 + .42 * pow(1. - facing, 4.);
      water = mix(water, sky(reflect(ray, up)) * .92, mirror);
      vec3 between = normalize(SUN - ray);
      float glint = max(dot(up, between), 0.);
      water += vec3(1., .93, .80) * (pow(glint, 900.) * .10 + pow(glint, 60.) * .008) * calm;
      water *= 1. + (g.x * .7 + g.y * .5) * .085 * calm;
      // Pale shallows and a thin bright waterline.
      water = mix(water, ${paint(0xd6ece4)}, .50 * exp(-depth / 1.1));
      water = mix(water, ${paint(0xf4faf3)}, .55 * (1. - smoothstep(.2, 1.5, abs(over) / edge)) * (1. - .6 * smoothstep(.3, 1.2, span)));
      // Great Salt Lake as it is now, traced on the old lake above it.
      if (uToday > 0.) water = mix(water, ${paint(0xdff2f2)}, uToday * lineAt(plane - 1278.2, 1.5) * step(join, 1279.) * step(1284., uLevel));
      color = mix(color, water, cover);
    }
  }

  // The flood north of Red Rock Pass. The route and its width are illustrative.
  if (uSpill >= 0. && uRise < .01) {
    vec2 r = (xz - ROUTE.xy) / ROUTE.zw;
    if (all(greaterThan(r, vec2(0.))) && all(lessThan(r, vec2(1.)))) {
      float at_ = copy(.09);
      vec2 d = textureLod(uRoute, r, at_).rg, texel = 4. / vec2(1080., 1380.);
      float along = d.r, wide = d.g;
      vec2 way = vec2(textureLod(uRoute, r + vec2(texel.x, 0.), at_).r - textureLod(uRoute, r - vec2(texel.x, 0.), at_).r,
        textureLod(uRoute, r + vec2(0., texel.y), at_).r - textureLod(uRoute, r - vec2(0., texel.y), at_).r);
      way = dot(way, way) > 1e-7 ? normalize(way) : vec2(0., -1.);
      vec2 side = vec2(-way.y, way.x);
      // Two copies of the foam slide downstream and take turns, so the stretch never shows.
      float t = uTime * .32, a = fract(t), b = fract(t + .5), foam = 0.;
      vec2 at = vec2(dot(xz, way), dot(xz, side) * 2.6);
      foam += noised((at - vec2(a * 5., 0.)) / 1.7).x * (1. - abs(2. * a - 1.));
      foam += noised((at - vec2(b * 5., 0.) + 31.) / 1.7).x * (1. - abs(2. * b - 1.));
      foam = foam * .65 + .35 * noised((at - vec2(uTime * 4., 0.)) / .62).x;
      foam = mix(foam, .45, smoothstep(.12, .45, pixel / .62)); // too small to see from far away
      // The wave arrives, fills the valley and starts to drain while the lake is still falling.
      vec2 low = textureLod(uFlood, r, at_).rg;
      float ahead = uSpill * 1.35 - low.r, front = smoothstep(-.02, .03, ahead);
      float stage = smoothstep(-.02, .16, ahead) * (1. - .45 * smoothstep(.45, 1.1, ahead)) * smoothstep(0., .05, 1. - low.r);
      float under = stage * .95 - low.g, bank = clamp(fwidth(low.g), .004, .06); // the edge of the frame has no true slope
      float fills = front * smoothstep(-.5, .8, under / bank);
      float line = max(smoothstep(.16, .40, wide) * smoothstep(along - .05, along + .03, uSpill * 1.35), smoothstep(.62, .86, wide) * .85); // a thin line shows the way first
      float body = max(line, fills);
      vec3 flood = mix(${paint(0x5fa9ad)}, ${paint(0x1c5c86)}, smoothstep(0., .62, max(under, smoothstep(.55, .95, wide) * .5)));
      flood = mix(flood, ${paint(0xeaf6f2)}, smoothstep(.55, .88, foam) * mix(.26, .72, smoothstep(.35, .8, wide)) * front);
      flood = mix(flood, ${paint(0xf6fbf8)}, (1. - smoothstep(.0, .06, ahead)) * front * .8);
      flood = mix(flood, ${paint(0xf0f8f3)}, (1. - smoothstep(.4, 2.2, abs(under) / bank)) * fills * .6);
      flood = mix(flood, ${paint(0xe5f3ee)}, (1. - smoothstep(.30, .60, wide)) * .55 * (1. - fills));
      color = mix(color, flood * (.68 + .46 * light), body * (wet ? 1. - smoothstep(-.75, .75, over / edge) : 1.));
    }
  }

  // Shadow of the time solid on the land around it.
  if (uShadowOn > 0.) {
    vec2 s = (xz - vWorld.y * SUN.xz / SUN.y + vec2(144., 280.)) / vec2(620., 890.);
    if (all(greaterThan(s, vec2(0.))) && all(lessThan(s, vec2(1.)))) {
      vec2 px = 1. / vec2(textureSize(uShadow, 0));
      float dark = texture2D(uShadow, s).r * .4 + .15 * (texture2D(uShadow, s + px).r + texture2D(uShadow, s - px).r
        + texture2D(uShadow, s + vec2(px.x, -px.y)).r + texture2D(uShadow, s + vec2(-px.x, px.y)).r);
      color *= mix(vec3(1.), vec3(.52, .58, .70), dark * uShadowOn);
    }
  }
  color = aerial(color, ray, km);
  // The outer edge of the 1 km grid melts into the horizon.
  color = mix(sky(vec3(ray.x, max(ray.y, 0.), ray.z)), color, within((xz - WEST.xy) / WEST.zw, WEST.zw, 260.));
  gl_FragColor = vec4(develop(color), 1.);
}`;

// The crust under the lake. Its height is the modeled sag, stretched so that 80 m is visible.
export const crustVertex = info => common(info) + `
uniform float uSag;
varying vec3 vWorld;
varying float vDown;
void main() {
  vec2 xz = (uv - .5) * vec2(1., -1.) * SIZE;
  vDown = upliftM(xz, uStage);
  vWorld = vec3(xz.x, -9. - vDown * uSag, xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;
export const crustFragment = info => common(info) + `
uniform sampler2D uPlane;
varying vec3 vWorld;
varying float vDown;
` + air + `
float contour(float v, float width) {
  float w = max(fwidth(v), 1e-5);
  return (1. - smoothstep(width * .5 - .5, width * .5 + .7, abs(fract(v - .5) - .5) / w)) * (1. - smoothstep(.15, .4, w));
}
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 ray = normalize(vWorld - cameraPosition);
  if (dot(n, ray) > 0.) n = -n;
  float down = clamp(vDown / 80., 0., 1.);
  vec3 color = mix(${paint(0xe9dfc9)}, ${paint(0xd9a066)}, smoothstep(0., .42, down));
  color = mix(color, ${paint(0xa8401f)}, smoothstep(.36, 1., down));
  color *= .34 + .82 * max(dot(n, SUN), 0.);
  // The footprint of the lake that is doing the pressing.
  vec2 uv = basinUv(vWorld.xz);
  span = 1.2;
  float over = uLevel - textureLod(uPlane, uv, copy(.27)).r - ${n(ZERO)};
  bool wet = textureLod(uJoin, uv, copy(.27)).r + ${n(ZERO)} <= uLevel + .02;
  float shore = max(fwidth(over), 1e-4);
  if (wet) color = mix(color, ${paint(0x1d4a68)}, .16 * smoothstep(-.7, .7, over / shore) + .5 * (1. - smoothstep(.3, 1.6, abs(over) / shore)));
  color = mix(color, ${paint(0x3a2a20)}, max(contour(vDown / 10., 1.1) * .42, contour(vDown / 50., 2.) * .75) * step(1., abs(vDown)));
  gl_FragColor = vec4(develop(aerial(color, ray, distance(vWorld, cameraPosition))), 1.);
}`;

// The four cut sides of the lifted block.
export const rimVertex = info => common(info) + `
attribute vec3 aSide; // position on the edge, then 1 at the top and 0 at the bottom
varying float vTop, vH;
varying vec3 vWorld;
void main() {
  vec2 xz = (aSide.xy - .5) * SIZE * .9985;
  vH = groundM(xz);
  vTop = aSide.z;
  vWorld = vec3(xz.x, mix(-7., toY(vH), vTop) + uRaise, xz.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;
export const rimFragment = `
varying float vTop, vH;
varying vec3 vWorld;
` + air + `
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 color = mix(${paint(0x4b3a30)}, ${paint(0xa98a68)}, smoothstep(.2, 1., vTop));
  color *= .55 + .55 * abs(dot(n, normalize(vec3(-.5, .1, .8))));
  gl_FragColor = vec4(develop(aerial(color, normalize(vWorld - cameraPosition), distance(vWorld, cameraPosition))), 1.);
}`;

export const skyVertex = `
uniform mat4 uUnproject;
varying vec3 vRay;
void main() {
  vRay = (vec4((uUnproject * vec4(position.xy, 1., 1.)).xyz, 0.) * viewMatrix).xyz;
  gl_Position = vec4(position.xy, 1., 1.);
}`;
export const skyFragment = `
varying vec3 vRay;
` + air + `
void main() { gl_FragColor = vec4(develop(sky(normalize(vRay))), 1.); }`;

// A depth pole at the selected place, marked every 50 m.
export const poleVertex = `
varying float vH;
varying vec3 vN, vWorld;
uniform float uTop;
void main() {
  vH = position.y * uTop;
  vN = normalize(mat3(modelMatrix) * vec3(position.x, 0., position.z));
  vWorld = (modelMatrix * vec4(position, 1.)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}`;
export const poleFragment = `
uniform float uNow;
varying float vH;
varying vec3 vN, vWorld;
` + air + `
void main() {
  bool band = mod(vH, 100.) < 50.;
  vec3 color = band ? ${paint(0xc2492a)} : ${paint(0xfbf4e6)};
  if (vH < uNow) color = mix(color, ${paint(0x1d6f92)}, .45);
  color *= .50 + .62 * max(dot(normalize(vN), SUN), 0.);
  gl_FragColor = vec4(develop(color), 1.);
}`;

// Highways at wildlife crossings: road, guardrail, deer fence and the way under the road, in meters. With no other sizes
// given this is US 89 at the East New crossing. Its steel arch is 15 ft 7 in wide, 8 ft 6 in high and 52 ft long (Cramer and
// Hamlin 2019, UDOT report UT-19.19). In the lidar the fill beside the mouths falls 1 m in 1.45 and passes through the ends
// of a crown 52 ft long, so the arch is cut to that slope and its feet reach farther out. The fence is UDOT's Type G
// (drawings FG 1A and 2A). The rest is judged from photos, and no photo is used here. The three crossings of US 191 south
// of Monticello are built from the same parts, with sizes from Cramer (2019, UDOT report). The concrete one is in box.js.
import * as THREE from "three";
import { SUN, rock } from "./land.js";
import { rnd } from "./twigs.js";
import { BARRIER, SPLIT, barrier, concrete, culvert, dig } from "./box.js";
const { abs, sin, cos, min, max, hypot, floor, ceil, round, sqrt, atan2, PI } = Math,
  V3 = THREE.Vector3,
  up = new V3(0, 1, 0);
export const cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  mix = (a, b, t) => a + (b - a) * t,
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  num = (v) => v.toFixed(5);

// the road, by distance from its center line
const LANE = 3.7,
  PAVED = 5.3,
  EDGE = 6.6,
  // the middle of the road above the ground it lies on, so that the gravel at its sides clears the ground too
  THICK = 0.15,
  // the arch: how far its ends lean back for each meter of height, and its 6 by 2 in corrugations
  BEVEL = 1.45,
  PITCH = 0.1524,
  DEEP = 0.0254,
  // the collar stands this far out from the fill
  PROUD = 0.16,
  // guardrail: the back of the beam from the center line, its middle above the ground, post spacing
  RAIL = 5.95,
  RAIL_Y = 0.594,
  RAIL_GAP = 1.905,
  RAIL_LONG = 45.72,
  // fence: 44 in of wire, a 3 in overlap, 44 in of wire, and posts 4 in taller. That adds up to UDOT's 7 ft 11 in
  WIRE = 1.194,
  LAP = 0.0762,
  FABRIC = 2 * WIRE - LAP,
  POST = FABRIC + 0.1016,
  GAP = 3.048,
  BRACE = 120,
  STAY = 0.1524;

// light that reaches the inside of the arch: low sky and sunlit dirt, over pi
export const BOUNCE = "vec3(.35, .325, .31)";
export const NOISE = `
  float rh(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float rn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(rh(i),rh(i+vec2(1,0)),f.x),mix(rh(i+vec2(0,1)),rh(i+vec2(1,1)),f.x),f.y);}
  // the share of a pixel w wide that a line from a to b covers
  float span(float x,float w,float a,float b){return clamp((min(x+.5*w,b)-max(x-.5*w,a))/w,0.,1.);}
  `;

// The shape of the crossing as seen along it. length is its length at the top, and bevel how far each end leans back per
// meter of height. An "arch" is one circle through both feet and the crown. A "pipe" is as wide as span at its middle, draws
// in to a dirt floor 0.9 as wide and has no concrete at its ends. The report gives only the size of the old culvert at
// milepost 66.7, so a steel pipe arch is a guess. A "box" is square. collar is how far the concrete round an arch reaches
// past its feet, at the bottom and at the top, and straw how much matting is left on the fill
function curve({ x, z, ax, az, floor: y, rise = 2.59, span = 4.75, length = 15.85, kind = "arch", bevel, collar, straw = 1 }) {
  const k = hypot(ax, az) || 1,
    pipe = kind === "pipe",
    box = kind === "box",
    half = (span / 2) * (pipe ? 0.9 : 1),
    R = box ? sqrt((span * rise) / PI) : pipe ? span / 2 : (half * half + rise * rise) / (2 * rise),
    c = rise - R,
    // below its middle a pipe is this tall
    low = pipe ? c / sqrt(1 - 0.81) : R,
    lean = box ? 0 : (bevel ?? BEVEL),
    [ux, uz] = [ax / k, az / k];
  return {
    x,
    z,
    y,
    ux,
    uz,
    kind,
    collar,
    straw,
    half,
    rise,
    R,
    c,
    low,
    bevel: lean,
    // the fill follows the slope of the ends this far past the feet
    rim: collar ? collar[0] + 0.15 : 0.65,
    // from the middle to the feet, and to the ends of the crown
    long: length / 2 + lean * rise,
    crown: length / 2,
    // meters along the barrel and across it
    to: (px, pz) => [(px - x) * ux + (pz - z) * uz, (pz - z) * ux - (px - x) * uz],
    at: (a, b) => [x + ux * a - uz * b, z + uz * a + ux * b],
  };
}

// Prepares the ground's shader for the crossing: no ground across the mouths, less light under the road, the wash's own
// color on the floor of the arch, and straw matting and grit on the fill
export function crossingGround(shader, arch) {
  if (!arch) return;
  const o = curve(arch),
    box = o.kind === "box",
    // where walls bulge past the feet, the ground is cut to the bulge
    inner = box
      ? `q.y<${num(o.rise)}&&abs(q.z)<${num(o.half)}`
      : o.R - o.half < 0.02
        ? `abs(q.z)<${num(o.half)}&&q.y<${num(o.c)}+sqrt(max(0.,${num(o.R * o.R)}-q.z*q.z))`
        : `length(vec2(q.z,max(q.y-${num(o.c)},(q.y-${num(o.c)})*${num(o.R / o.low)})))<${num(o.R)}`,
    // the old culvert has a floor of poured concrete, with dirt tracked over it
    poured =
      o.kind === "pipe"
        ? `      if (vO.z > 0.) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .315, .29) * (.78 + .4 * gn(aq.xz * vec2(1.7, 6.))), (1. - smoothstep(-.5, .2, gone)) * smoothstep(.72, .4, gn(aq.xz * .9) * .6 + gn(aq.xz * 4.) * .4));\n`
        : "",
    put = (part, name, code) => (shader[part] = shader[part].replace(`#include <${name}>`, code));
  shader.vertexShader = "attribute vec3 other;varying vec3 vO;\n" + shader.vertexShader;
  put("vertexShader", "project_vertex", "vO=other;\n#include <project_vertex>");
  shader.fragmentShader =
    `varying vec3 vO; float matted = 0.;
    vec3 along_(vec3 p){vec2 d=p.xz-vec2(${num(o.x)},${num(o.z)});return vec3(dot(d,vec2(${num(o.ux)},${num(o.uz)})),p.y-(${num(o.y)}),dot(d,vec2(${num(-o.uz)},${num(o.ux)})));}
    bool under(vec3 q){return ${inner}&&abs(q.x)<${num(o.long)};}
    ` +
    (box ? SPLIT(o) : "") +
    GLOOM(o) +
    shader.fragmentShader;
  put("fragmentShader", "map_fragment", "vec3 aq=along_(vW);if(vO.z<=0.&&under(aq))discard;" + (box ? "if(vO.z<-.5&&(vO.z<-1.5)!=behind(aq))discard;" : "") + "\n#include <map_fragment>\nif(vO.z>0.)diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(map,vO.xy).rgb*diffuse,vO.z);");
  put(
    "fragmentShader",
    "alphamap_fragment",
    (box
      ? `if (vO.z < 0.) {
      // bare red dirt where the ground was moved, and gravel behind the walls and on the way in
      float g_ = gn(aq.xz * .55) * .5 + gn(aq.xz * 2.3) * .3 + gn(aq.xz * 9.) * .2, lum = dot(diffuseColor.rgb, vec3(.3, .59, .11));
      float stone_ = smoothstep(.42, .62, g_ + (vO.z < -1.5 ? .3 : .16 * (1. - smoothstep(4., 7., abs(aq.z)))));
      if (vO.z > -1.5) stone_ *= smoothstep(.3, 5., abs(aq.x) - ${num(o.long)} + (g_ - .5) * 5.);
      diffuseColor.rgb = mix(diffuseColor.rgb, (lum * .62 + .045) * mix(vec3(1.4, .92, .72), vec3(1.2, 1.02, .86), stone_) * (.8 + .4 * g_), .85 * vO.x);
    }
    `
      : "") +
      `{
      vec3 up_ = normalize(vNormal) * mat3(viewMatrix);
      matted = smoothstep(.955, .90, up_.y) * (1. - smoothstep(13., 17., abs(aq.x))) * (1. - smoothstep(26., 40., abs(aq.z)));
      if (matted > 0. && vO.z <= 0.) {
        float s = aq.y * 1.76, px = max(fwidth(s), fwidth(aq.z)), lum = dot(diffuseColor.rgb, vec3(.3, .59, .11));
        // the mat shows where the soil has washed off it: straw held by a net
        float bare = smoothstep(.36, .62, gn(vec2(aq.z * .55, s * .9) + 11.) * .6 + gn(vec2(aq.z * 2.1, s * 2.7)) * .4);
        float straw = gn(vec2(aq.z * 13., s * 95.)) * .5 + gn(vec2(aq.z * 41. + s * 30., s * 60.)) * .5, grit = gn(aq.zy * vec2(38., 66.)) * .6 + gn(aq.zy * vec2(90., 150.)) * .4;
        vec2 net = abs(fract(vec2(aq.z, s) / .045 + (gn(vec2(aq.z, s) * 6.) - .5) * .7) - .5) * .045;
        float thread = (1. - smoothstep(.0, .0035 + px, min(net.x, net.y))) * (1. - smoothstep(.006, .02, px)), near_ = 1. - smoothstep(.01, .05, px);
        vec3 mat_ = vec3(1.04, .97, .82) * (lum * .5 + .085) * mix(1., .42 + 1.15 * straw, near_) * (1. - .35 * thread);
        vec3 soil_ = diffuseColor.rgb * mix(1., .55 + .9 * grit, near_) * (.9 + .25 * gn(vec2(aq.z * 1.9, s * .35)));
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(soil_, mat_, bare * ${num(0.75 * o.straw)}), matted);
        matted *= mix(.7, .95, bare);
      }
      // trodden red dirt under the road, carried a few meters out of each mouth
      float gone = abs(aq.x) - ${num(o.long)}, red_ = mix(.5, 1., smoothstep(0., -3.2, gone)) * (1. - smoothstep(0., 4.5, gone)) * (1. - smoothstep(${num(o.half - 0.9)}, ${num(o.half + 0.7)}, abs(aq.z) + .5 * step(vO.z, 0.)) * step(vO.z, 0.));
      if (red_ > 0. && (gone > 0. || vO.z > 0.)) {
        float lum = dot(diffuseColor.rgb, vec3(.3, .59, .11));
        diffuseColor.rgb = mix(diffuseColor.rgb, (lum * .8 + .035) * vec3(1.42, .93, .73) * (.86 + .28 * gn(aq.xz * 1.3)), red_);
      }
${poured}      if (vO.z > 0.) {
        // wisps of dry grass
        float px = max(fwidth(aq.x), fwidth(aq.z));
        float wisp = 0.;
        for (int i = 0; i < 4; i++) {
          vec2 g = aq.xz / .15 + float(i) * 3.7, c = floor(g), l = fract(g) - .5;
          float h = gh(c + float(i) * 17.), an = 6.2831853 * gh(c + 5.3);
          l = mat2(cos(an), sin(an), -sin(an), cos(an)) * (l - (h - .5) * .3);
          wisp = max(wisp, step(.45, h) * (1. - smoothstep(.006, .014 + px / .15, abs(l.y + l.x * l.x * (h - .7) * .7))) * (1. - smoothstep(.3, .42, abs(l.x))));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.5, .4, .26), .6 * wisp * smoothstep(.52, .8, gn(aq.xz * .9 + 3.) * .7 + .3 * gn(aq.xz * 5.)) * (1. - smoothstep(.015, .05, px)));
      }
    }
    #include <alphamap_fragment>`,
  );
  put("fragmentShader", "emissivemap_fragment", "normal=normalize(mix(normal,normalize(vNormal),vO.z>0.?.35:matted*.85));\n#include <emissivemap_fragment>");
  put(
    "fragmentShader",
    "aomap_fragment",
    `if (under(aq)) {
      float day = mouth(aq.x) + mouth(-aq.x), wall = smoothstep(.0, .5, ${num(o.half)} - abs(aq.z)), out_ = smoothstep(-3., 0., abs(aq.x) - ${num(o.long)});
      reflectedLight.indirectDiffuse = mix(diffuseColor.rgb * ${BOUNCE} * (.8 + 1.3 * min(day, .8)) * mix(.62, 1., wall), reflectedLight.indirectDiffuse, out_);
    }`,
  );
}

export function geometry(parts, index) {
  const g = new THREE.BufferGeometry();
  for (const [name, list, n] of parts) g.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
  if (index) g.setIndex(index);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
// several boxes and pipes as one
function fuse(list) {
  const P = [],
    N = [],
    U = [],
    I = [];
  for (const g of list) {
    const n = P.length / 3;
    P.push(...g.attributes.position.array);
    N.push(...g.attributes.normal.array);
    U.push(...g.attributes.uv.array);
    for (const i of g.index.array) I.push(i + n);
  }
  return geometry(
    [
      ["position", P, 3],
      ["normal", N, 3],
      ["uv", U, 2],
    ],
    I,
  );
}
// swap named parts of a three.js material's shader
export function patch(m, key, uniforms, vertex, fragment) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    for (const [where, parts] of [
      ["vertexShader", vertex],
      ["fragmentShader", fragment],
    ]) {
      for (const [name, code] of Object.entries(parts))
        if (name !== "head") s[where] = s[where].replace(`#include <${name}>`, code);
      s[where] = (parts.head || "") + s[where];
    }
  };
  m.customProgramCacheKey = () => "road-" + key;
  return m;
}
const PLACE = { head: "varying vec3 vP;\n", begin_vertex: "#include <begin_vertex>\nvP=position;" };

// a tile of packed stones: the way each faces, its tone and its height
function chips(n = 512, cells = 80) {
  const h = new Float32Array(n * n),
    t = new Float32Array(n * n),
    out = new Uint8Array(4 * n * n),
    X = [],
    Y = [],
    T = [];
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++) {
      X.push(i + rnd(i, j, 201));
      Y.push(j + rnd(i, j, 202));
      T.push(rnd(i, j, 203));
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * cells,
        y = ((j + 0.5) / n) * cells,
        a = floor(x),
        b = floor(y);
      let d1 = 9,
        d2 = 9,
        id = 0;
      for (let q = -1; q < 2; q++)
        for (let p = -1; p < 2; p++) {
          const u = (a + p + cells) % cells,
            v = (b + q + cells) % cells,
            k = v * cells + u,
            d = hypot(X[k] - u + a + p - x, Y[k] - v + b + q - y);
          if (d < d1) [d2, d1, id] = [d1, d, k];
          else if (d < d2) d2 = d;
        }
      h[j * n + i] = cl((d2 - d1) * 1.7) ** 0.6 * (0.55 + 0.45 * T[id]);
      t[j * n + i] = T[id];
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i,
        dx = h[j * n + ((i + 1) % n)] - h[j * n + ((i + n - 1) % n)],
        dy = h[((j + 1) % n) * n + i] - h[((j + n - 1) % n) * n + i];
      out.set([128 + 110 * cl(dx, -1, 1), 128 + 110 * cl(dy, -1, 1), 255 * t[k], 255 * h[k]], 4 * k);
    }
  const m = new THREE.DataTexture(out, n, n, THREE.RGBAFormat);
  m.wrapS = m.wrapT = THREE.RepeatWrapping;
  m.generateMipmaps = true;
  m.minFilter = THREE.LinearMipmapLinearFilter;
  m.magFilter = THREE.LinearFilter;
  m.anisotropy = 16;
  m.needsUpdate = true;
  return m;
}

// The road, guardrail, fence and arch, added to group. line is the road's center line, moved sideways by shift meters
// along (-dz, dx), which is +z for a line that runs along +x. gy(x, z) is the height of the bare ground, with the fill.
// Returns
//   stand(x, z)      what a deer stands on: the land, or the floor of the arch
//   covers(x, z)     whether ground() replaces the meter of ground around this point
//   ground(uv)       that piece of ground and the floor of the arch as one shape, for the ground's own material. uv(x, z)
//                    gives the place in the ground's picture
//   wire(x, z)       distance to the nearest fence, up to 3 m, and 0 in front of the mouths
//   gloom(x, z)      how much sky light reaches a place: 1 in the open, about 0.7 in the middle of the arch. The true
//                    figure is under 0.1, which would show as black
// Options, in meters: rail is the length of the guardrail, 0 for none, and post the color of its timber. The fence stands
// setback from the center line and comes in to a stretch over each mouth that reaches bay to each side, with a pipe along
// its top if bar is set. wings adds two fences that open out from the mouth: { to: [x, z], long, wide }, on the side that
// faces to, long meters out and moving wide meters aside for each of them. How far they ran is not in the report. skirt
// keeps the gravel solid down to the ground where the road stands above it
export function highway(
  group,
  { line, gy, arch, shift = 0, setback = 24, wind = { value: 0 }, rail = RAIL_LONG, post = "#4f4a46", bay = 4.572, bar = false, wings, skirt = false },
) {
  const tube = arch && curve(arch),
    dress = tube && dressing(tube, gy),
    land = dress ? dress.land : gy,
    chip = { value: chips() },
    view = { value: 900 },
    way = follow(line, land, tube, shift),
    size = new THREE.Vector2(),
    add = (o, order = 0) => {
      o.renderOrder = order;
      group.add(o);
      return o;
    };
  add(pavement(way, chip, skirt), -0.6).onBeforeRender = (r) => {
    view.value = r.getDrawingBufferSize(size).y;
  };
  if (tube) {
    const box = tube.kind === "box",
      stone = box && concrete(tube),
      gap = box ? BARRIER : 0;
    if (rail) {
      add(beams(way, beamMaterial(), rail, gap));
      add(railPosts(way, rail, gap, post));
    }
    if (box) add(barrier(way, stone));
    const space = new THREE.Group();
    space.matrixAutoUpdate = false;
    space.matrix
      .makeBasis(new V3(tube.ux, 0, tube.uz), up, new V3(-tube.uz, 0, tube.ux))
      .setPosition(tube.x, tube.y, tube.z);
    group.add(space);
    space.add(box ? culvert(tube, dress.dug, stone) : barrel(tube));
    if (tube.kind === "arch") space.add(collars(tube));
    space.add(stones(tube));
    // drawn first, as it hides the road and the fill from inside
    for (const o of space.children) o.renderOrder = -1;
  }
  const lines = [-1, 1].map((s) => fenceLine(way, s, setback, tube, dress?.crest, land, bay, bar)),
    posts = lines.flatMap((l) => l.posts);
  if (tube && wings) {
    const [s, crest] = [wings.to[0] * tube.ux + wings.to[1] * tube.uz > 0 ? 1 : -1, dress.crest + 0.05];
    for (const e of [-1, 1]) {
      const run = [0, 1].map((f) => tube.at(s * (crest + f * wings.long), e * (bay + f * wings.long * wings.wide))),
        l = { posts: plant([run], e * s, land), side: e * s };
      lines.push(l);
      posts.push(...l.posts);
    }
  }
  add(steelPosts(posts, view));
  add(pipes(posts, view, land));
  const wire = wireMaterial(),
    dim = wireMaterial(true);
  for (const l of lines) add(fabric(l, wire), 1);
  for (const l of lines) add(wireShade(l, dim, land, tube, dress?.dug), -0.4);
  const [straw, weeds] = caught(lines, land, wind);
  add(straw);
  add(weeds);
  // bays of the fence by the 4 m square they pass through
  const bays = new Map(),
    key = (x, z) => floor(x / 4) * 4096 + floor(z / 4);
  for (const p of posts)
    if (p.next !== p)
      for (const f of [0, 0.5, 1])
        for (let i = -1; i < 2; i++)
          for (let j = -1; j < 2; j++) {
            const k = key(mix(p.x, p.next.x, f) + 4 * i, mix(p.z, p.next.z, f) + 4 * j);
            if (!bays.has(k)) bays.set(k, new Set());
            bays.get(k).add(p);
          }
  return {
    stand: dress ? dress.stand : gy,
    covers: dress ? dress.covers : () => false,
    ground: dress?.ground,
    wire(x, z) {
      if (tube) {
        const [a, b] = tube.to(x, z);
        if (abs(b) < tube.half + 1 && abs(a) < tube.long + (dress.dug ? 5 : 1.5)) return 0;
        if (dress.dug && !dress.dug.clear(abs(a), abs(b))) return 0;
      }
      let d = 3;
      for (const p of bays.get(key(x, z)) || []) {
        const ux = p.next.x - p.x,
          uz = p.next.z - p.z,
          f = cl(((x - p.x) * ux + (z - p.z) * uz) / (ux * ux + uz * uz || 1));
        d = min(d, hypot(x - p.x - ux * f, z - p.z - uz * f));
      }
      return d;
    },
    gloom(x, z) {
      if (!tube) return 1;
      const [a, b] = tube.to(x, z);
      return abs(b) > tube.half || abs(a) > tube.long + 3 ? 1 : min(1, 0.7 + 1.0 * (open(tube, a) + open(tube, -a)));
    },
  };
}

// The lidar rounds off the fill. Around the mouths the ground is set to the slope of the concrete, just behind it, and the
// wash runs level to the arch's feet. In front of a mouth and 5 m to each side it eases back into the lidar
function dressing(o, gy) {
  const dug = o.kind === "box" && dig(o, gy),
    deck = gy(o.x, o.z) - o.y,
    crest = dug ? dug.crest : o.long - o.bevel * deck,
    how = (a, b) => (1 - sm(o.half + o.rim, o.half + o.rim + 1.75, b)) * (1 - sm(o.long + 0.4, o.long + 3.4, a)) * sm(crest - 1.4, crest - 0.4, a),
    land = dug
      ? dug.land
      : (x, z) => {
          const [u, v] = o.to(x, z),
            a = abs(u),
            w = how(a, abs(v)),
            y = gy(x, z);
          return w ? mix(y, o.y + cl((o.long - a) / o.bevel - 0.09, 0, deck), w) : y;
        },
    inside = (a, b) => abs(b) < o.half + 0.05 && abs(a) < o.long,
    lie = (a, b) => bed(o, a, cl(b, -o.half, o.half)) * sm(0, 0.8, o.long - abs(a)),
    covers = dug
      ? dug.covers
      : (x, z) => {
          const [a, b] = o.to(floor(x) + 0.5, floor(z) + 0.5);
          return abs(a) < o.long + 4.2 && abs(b) < o.half + o.rim + 2.55;
        };
  return {
    dug,
    crest,
    land,
    covers,
    stand(x, z) {
      const [a, b] = o.to(x, z);
      return inside(a, b) ? o.y + lie(a, b) : land(x, z);
    },
    ground(uv) {
      const P = [],
        N = [],
        U = [],
        O = [],
        I = [],
        put = (x, y, z, n, own, far = [0, 0, 0]) => {
          P.push(x, y, z);
          N.push(...n);
          U.push(...own);
          O.push(...far);
        },
        slope = (f, x, z, e) => {
          const dx = f(x - e, z) - f(x + e, z),
            dz = f(x, z - e) - f(x, z + e),
            l = hypot(dx, 2 * e, dz);
          return [dx / l, (2 * e) / l, dz / l];
        },
        // each meter of the lidar grid becomes 6 by 6 squares, so its edges still meet the ground around it
        n = dug ? 4 : 6,
        far = ceil(o.long + (dug ? 26 : 6));
      for (const [height, keep, tag] of dug ? dug.pieces : [[land, covers]])
        for (let i = floor(o.x) - far; i <= o.x + far; i++)
          for (let j = floor(o.z) - far; j <= o.z + far; j++) {
            if (!keep(i, j)) continue;
            const first = P.length / 3;
            for (let q = 0; q <= n; q++)
              for (let p = 0; p <= n; p++) {
                const x = i + p / n,
                  z = j + q / n,
                  [a, b] = o.to(x, z);
                put(x, height(x, z), z, slope(height, x, z, dug ? 0.35 : mix(1, 0.2, how(abs(a), abs(b)))), uv(x, z), tag?.(a, b));
                if (p && q) {
                  const k = first + q * (n + 1) + p;
                  I.push(k - n - 2, k - 1, k - n - 1, k - n - 1, k - 1, k);
                }
              }
          }
      // the floor takes its color from the wash in front of each mouth, and slips under the ground there
      const first = P.length / 3,
        len = 110,
        wide = 22,
        out = o.long + 0.5,
        // at a box the wash starts beyond the old fill
        wash = o.long + (dug ? 12 : 0),
        floor_ = (x, z) => {
          const [a, b] = o.to(x, z);
          return lie(a, b);
        };
      for (let i = 0; i <= len; i++)
        for (let j = 0; j <= wide; j++) {
          const a = mix(-out, out, i / len),
            b = mix(-o.half - 0.04, o.half + 0.04, j / wide),
            [x, z] = o.at(a, b),
            from = (s) => uv(...o.at(s * (wash + cl((o.long - abs(a)) * 0.6, -0.5, 2.2)), b)),
            s = a < 0 ? -1 : 1,
            t = 0.5 - 0.5 * sm(0, 7, abs(a));
          put(x, o.y + lie(a, b) - 0.03 * sm(o.long - 0.05, out, abs(a)), z, slope(floor_, x, z, 0.15), from(s), [...from(-s), max(t, 0.001)]);
          if (i && j) {
            const k = first + i * (wide + 1) + j;
            I.push(k - wide - 2, k - wide - 1, k - 1, k - 1, k - wide - 1, k);
          }
        }
      return geometry(
        [
          ["position", P, 3],
          ["normal", N, 3],
          ["uv", U, 2],
          ["other", O, 3],
        ],
        I,
      );
    },
  };
}
// the share of the view one mouth fills
const open = (o, a) => {
  const d = o.crown + 1.2 - a;
  return 0.5 - (0.5 * d) / hypot(d, o.R * 0.85);
};

// ---- the road
function follow(line, gy, tube, shift) {
  const step = 2,
    raw = [];
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]],
      n = max(1, round(hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) raw.push([mix(a[0], b[0], k / n), mix(a[1], b[1], k / n)]);
  }
  raw.push(line[line.length - 1]);
  const last = raw.length - 1,
    slide = (list, r, f) =>
      list.map((_, i) => {
        const k = min(r, i, last - i);
        return f(list.slice(i - k, i + k + 1));
      }),
    mean = (l) => l.reduce((a, b) => a + b, 0) / l.length,
    ease = (list, r) => slide(slide(list, r, mean), r, mean),
    // round off the corners of the mapped line
    xs = ease(
      raw.map((p) => p[0]),
      4,
    ),
    zs = ease(
      raw.map((p) => p[1]),
      4,
    ),
    P = xs.map((x, i) => {
      const a = max(0, i - 1),
        b = min(last, i + 1),
        dx = xs[b] - xs[a],
        dz = zs[b] - zs[a],
        l = hypot(dx, dz) || 1;
      return { x: x - (dz / l) * shift, z: zs[i] + (dx / l) * shift, nx: -dz / l, nz: dx / l, u: 0, y: 0 };
    }),
    mid = tube || { x: 0, z: 0 };
  // u is 0 beside the arch
  for (let i = 1; i <= last; i++) P[i].u = P[i - 1].u + hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
  let zero = 0,
    best = 1e18;
  for (let i = 0; i < last; i++) {
    const [p, q] = [P[i], P[i + 1]],
      dx = q.x - p.x,
      dz = q.z - p.z,
      f = cl(((mid.x - p.x) * dx + (mid.z - p.z) * dz) / (dx * dx + dz * dz || 1)),
      d = hypot(p.x + dx * f - mid.x, p.z + dz * f - mid.z);
    if (d < best) [best, zero] = [d, mix(p.u, q.u, f)];
  }
  for (const p of P) p.u -= zero;
  // an even grade that never dips under the ground
  const g = P.map((p) => max(...[-6.5, -4, 0, 4, 6.5].map((o) => gy(p.x + p.nx * o, p.z + p.nz * o)))),
    even = ease(g, 8),
    lift = slide(
      slide(
        g.map((v, i) => v - even[i]),
        3,
        (l) => max(...l),
      ),
      3,
      mean,
    );
  P.forEach((p, i) => (p.y = even[i] + lift[i] + THICK));
  const at = (u, off = 0) => {
    let lo = 0,
      hi = last;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      P[m].u <= u ? (lo = m) : (hi = m);
    }
    const [p, q] = [P[lo], P[hi]],
      f = cl((u - p.u) / (q.u - p.u || 1)),
      m = (k) => mix(p[k], q[k], f),
      w = abs(off);
    return [m("x") + m("nx") * off, m("y") - 0.015 * min(w, PAVED) - 0.03 * max(0, w - PAVED), m("z") + m("nz") * off];
  };
  return { P, at, gy, from: P[0].u, to: P[last].u, tube };
}

function pavement({ P, at, gy, tube }, chip, skirt) {
  const cols = [-9, -EDGE, -PAVED, -LANE, -1.8, 0, 1.8, LANE, PAVED, EDGE, 9],
    A = [],
    U = [],
    I = [],
    held = tube?.kind === "pipe" ? [2.6, 4.6] : [4.5, 9];
  let n = 0,
    seen = -1e9;
  P.forEach((p, i) => {
    const gap = abs(p.u) < 160 ? 1.9 : abs(p.u) < 500 ? 5.9 : 11.9;
    if (p.u - seen < gap && i < P.length - 1) return;
    seen = p.u;
    for (const c of cols) {
      let off = c,
        solid = 0,
        [x, y, z] = at(p.u, c);
      if (skirt && abs(c) >= EDGE) {
        const [ex, ey, ez] = at(p.u, Math.sign(c) * EDGE);
        solid = sm(0.12, 0.3, ey - gy(ex, ez));
      }
      if (abs(c) === EDGE) y = cl(gy(x, z) + 0.04, y - 0.3, y);
      if (abs(c) > EDGE) {
        // the shoulder runs down into the ground, but over the arch it stops where the fill falls away
        const [ex, ey, ez] = at(p.u, Math.sign(c) * EDGE),
          free = tube && tube.kind !== "box" ? sm(...held, abs(p.u)) : 1,
          drop = max(0, ey - gy(ex, ez)),
          // it has to end behind the walls of a box
          reach = tube?.kind === "box" && abs(p.u) < 14 ? 1 : 4;
        off = Math.sign(c) * (EDGE + mix(0.38, cl(0.7 + 1.7 * drop, 0.7, reach), free));
        [x, , z] = at(p.u, off);
        y = min(ey - 0.03, max(gy(x, z), ey - mix(0.5, 9, free)) - 0.06);
      }
      A.push(x, y, z);
      U.push(p.u, solid ? mix(off, Math.sign(c) * (EDGE - 0.4), solid) : off);
    }
    if (n) {
      const w = cols.length;
      for (let k = 0; k < w - 1; k++) {
        const a = (n - 1) * w + k,
          b = a + w;
        I.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    n++;
  });
  const g = geometry(
    [
      ["position", A, 3],
      ["uv", U, 2],
    ],
    I,
  );
  if (g.attributes.normal.getY(5) < 0) {
    g.index.array.reverse();
    g.computeVertexNormals();
  }
  const m = patch(
    new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0, transparent: true }),
    "deck",
    { chip },
    { head: "varying vec3 vP;varying vec2 vR;\n", begin_vertex: "#include <begin_vertex>\nvP=position;vR=uv;" },
    {
      head: "varying vec3 vP;varying vec2 vR;uniform sampler2D chip;vec2 dent;\n" + NOISE,
      color_fragment: `
        vec2 g0 = vP.xz; float u = vR.x, o = vR.y, w = abs(o), pu = max(1e-4, fwidth(u)), po = max(1e-4, fwidth(o));
        vec4 c1 = texture2D(chip, g0 / .82), c2 = texture2D(chip, vec2(g0.x * .8 + g0.y * .6, g0.y * .8 - g0.x * .6) / 2.3), c3 = texture2D(chip, g0.yx / 2.9 + .3);
        float big = rn(vec2(u * .07, o * .5)) * .5 + rn(vec2(u * .31, o * 1.3) + 7.) * .3 + rn(g0 * 2.1) * .2;
        // chip seal: pale and dark stones in tar, worn darker and smoother where the wheels run
        float lane = w - ${num(LANE / 2)}, wheel = exp(-pow((abs(lane) - .86) / .34, 2.)), oil = exp(-pow(lane / .3, 2.));
        vec3 tar = mix(vec3(.104, .105, .112), vec3(.148, .147, .150), big);
        tar *= mix(.5, 1.42, c1.a) * mix(.72, 1.34, c1.b) * mix(.86, 1.14, c2.b);
        tar *= 1. - .17 * wheel - .1 * oil;
        // cracks across the road, sealed or full of dust, and one along the joint between the lanes
        {
          float k = floor(u / 9. + .5), near = 0., dust = 0.;
          float x = u - k * 9. - (rh(vec2(k, 3.)) - .5) * 5.5, wob = (rn(vec2(o * 1.1, k * 7.)) - .5) * .3 + (rn(vec2(o * 5., k * 3.)) - .5) * .06;
          float half_ = mix(.012, .03, rn(vec2(o * 2.3, k + 9.))), from = mix(-5.4, 1.5, step(.55, rh(vec2(k, 5.)))), to = from < 0. && rh(vec2(k, 6.)) > .4 ? 5.4 : .4 + 2. * from;
          float across = step(from, o) * step(o, max(to, from + 3.));
          near = span(x - wob, pu, -half_ * 1.6, half_ * 1.6) * across;
          dust = span(x - wob - .006, pu, -half_ * .45, half_ * .45) * across * smoothstep(.2, .7, rn(vec2(o * 3., k)));
          float j = o - .22 - (rn(vec2(u * .35, 2.)) - .5) * .12;
          near = max(near, span(j, po, -.022, .022) * smoothstep(.42, .55, rn(vec2(u * .05, 5.))));
          tar = mix(tar, vec3(.036, .035, .037) * (.7 + .6 * c2.a), near * .85);
          tar = mix(tar, vec3(.27, .24, .21), dust * .75);
        }
        // paint, thinner on top of the tall stones
        float worn = smoothstep(.16, .56, rn(vec2(u * 1.7, o * 9.)) * .5 + .24 + .35 * c1.a - .22 * smoothstep(.5, .8, rn(vec2(u * .4, o * 3. + 40.))));
        float dash = span(mod(u + 1.5, 12.192), pu, 0., 3.048) * span(o, po, -.055, .055), side = span(w, po, ${num(LANE - 0.055)}, ${num(LANE + 0.055)});
        vec3 grime = vec3(.75 + .35 * c1.a) * (.88 + .2 * big);
        tar = mix(tar, vec3(.60, .375, .10) * grime, dash * worn * .92);
        tar = mix(tar, vec3(.60, .59, .56) * grime, side * worn * .95);
        // gravel, with the crumbled edge of the asphalt and blown dirt
        float edge = ${num(PAVED)} + (rn(vec2(u * 1.3, sign(o) * 5.)) - .5) * .34 + (rn(vec2(u * 6., sign(o) * 9.)) - .5) * .1;
        float loose = smoothstep(-.03 - po, .05 + po, w - edge), blown = smoothstep(.85, 0., edge - w) * smoothstep(.35, .75, rn(g0 * 1.6) * .7 + .3 * c3.b);
        vec3 stone = mix(vec3(.235, .155, .108), vec3(.33, .262, .205), c3.b) * mix(.42, 1.25, c3.a) * (.8 + .4 * big);
        diffuseColor.rgb = mix(mix(tar, vec3(.27, .19, .14) * (.7 + .5 * c1.a), blown * .5), stone, loose);
        diffuseColor.a = 1. - smoothstep(${num(EDGE - 0.15)}, ${num(EDGE + 0.55)}, w + (rn(g0 * 2.7) - .5) * .5) * .999;
        dent = mix((c1.xy * 2. - 1.) * .55 * (1. - .35 * wheel), (c3.xy * 2. - 1.) * .95, loose) * (1. - .6 * max(dash, side) * worn);`,
      normal_fragment_maps:
        "normal = normalize(normal - dent.x * viewMatrix[0].xyz - dent.y * viewMatrix[2].xyz);",
    },
  );
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  return mesh;
}

// ---- guardrail
const PROFILE = (() => {
  const half = [
    [0, 0],
    [0.013, 0.001],
    [0.024, 0.008],
    [0.069, 0.075],
    [0.08, 0.082],
    [0.1, 0.083],
    [0.112, 0.077],
    [0.149, 0.027],
    [0.156, 0.03],
  ];
  return [...half.slice(1).map(([y, d]) => [-y, d])].reverse().concat(half);
})();
// gap is half the length of a barrier in the middle, which the beams overlap by half a meter
function beams({ at }, material, rail, gap) {
  const P = [],
    N = [],
    U = [],
    I = [],
    w = PROFILE.length;
  const long = gap ? rail / 2 - gap + 0.5 : rail,
    n = round(long / 0.9525);
  for (const s of [-1, 1]) {
    for (const mid of gap ? [(long - rail) / 2, (rail - long) / 2] : [0]) {
      const first = P.length / 3;
      for (let i = 0; i <= n; i++) {
        const u = mid + (i / n - 0.5) * long,
          end = max(0, abs(u) - rail / 2 + 7.6) / 7.6,
          off = RAIL + 0.35 * end * end,
          [, y] = at(u, s * RAIL),
          [bx, , bz] = at(u, 0),
          [cx, , cz] = at(u, s);
        PROFILE.forEach(([py, d], k) => {
          const [x, , z] = at(u, s * (off - d)),
            a = PROFILE[max(0, k - 1)],
            b = PROFILE[min(w - 1, k + 1)],
            l = hypot(b[0] - a[0], b[1] - a[1]);
          P.push(x, y + RAIL_Y + py, z);
          // toward the road, turned by the slope of the W
          const t = -(b[0] - a[0]) / l;
          N.push((cx - bx) * t, -(b[1] - a[1]) / l, (cz - bz) * t);
          U.push(u, py);
        });
        if (i)
          for (let k = 0; k < w - 1; k++) {
            const a = first + (i - 1) * w + k,
              b = a + w;
            I.push(...(s > 0 ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, a + 1, b, b + 1]));
          }
      }
    }
    // a blunt steel head on each end, and a plate where the beam is bolted to a barrier
    for (const [u, shoe] of [[-rail / 2], [rail / 2], ...(gap ? [[0.4 - gap, 1], [gap - 0.4, 1]] : [])]) {
      const off = s * (shoe ? RAIL - 0.04 : RAIL + 0.3),
        [x, y, z] = at(u, off),
        [x2, , z2] = at(u + 1, off),
        g = shoe ? new THREE.BoxGeometry(0.5, 0.34, 0.1) : new THREE.BoxGeometry(0.42, 0.46, 0.2);
      g.applyMatrix4(new THREE.Matrix4().makeRotationY(atan2(z - z2, x2 - x)).setPosition(x, y + RAIL_Y, z));
      const k = P.length / 3;
      P.push(...g.attributes.position.array);
      N.push(...g.attributes.normal.array);
      for (let i = 0; i < 24; i++) U.push(0, shoe ? 0.22 : 9);
      for (const i of g.index.array) I.push(i + k);
    }
  }
  const o = new THREE.Mesh(
    geometry(
      [
        ["position", P, 3],
        ["normal", N, 3],
        ["uv", U, 2],
      ],
      I,
    ),
    material,
  );
  o.castShadow = o.receiveShadow = true;
  return o;
}
function beamMaterial() {
  return patch(
    new THREE.MeshStandardMaterial({ color: "#a9adae", roughness: 0.46, metalness: 0.45, side: THREE.DoubleSide }),
    "beam",
    {},
    { head: "varying vec2 vR;\n", begin_vertex: "#include <begin_vertex>\nvR=uv;" },
    {
      head: "varying vec2 vR;\n" + NOISE,
      color_fragment: `
        float u = vR.x, y = vR.y, spangle = rn(vec2(u * 34., y * 60.)), wash_ = rn(vec2(u * 3.1, y * 2.)), lapped = mod(u + 1.1, 3.81), bolt = 0., pw = fwidth(u) + fwidth(y);
        diffuseColor.rgb *= .8 + .16 * spangle + .16 * wash_;
        // beams lap every 12.5 ft with eight bolts, and one bolt holds each block
        if (y < 1. && pw < .03) {
          float a = mod(u + ${num(RAIL_GAP / 2)}, ${num(RAIL_GAP)}) - ${num(RAIL_GAP / 2)};
          float d = length(vec2(a, y));
          for (int i = 0; i < 2; i++) for (int j = 0; j < 2; j++) d = min(d, length(vec2(abs(lapped - .15 - float(i) * .21), abs(abs(y) - (j == 0 ? .046 : .125)))));
          bolt = smoothstep(.017 + pw, .013, d);
          diffuseColor.rgb *= 1. - .45 * smoothstep(.026 + pw, .017, d) + .4 * bolt;
          diffuseColor.rgb *= 1. - .55 * smoothstep(.006 + pw, .002, abs(lapped - .01));
        }
        if (y > 1.) diffuseColor.rgb *= vec3(.3, .29, .28);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.23, .14, .09), .4 * smoothstep(.68, .86, rn(vec2(u * 1.3, y * 9. + 3.)) * .6 + .4 * rn(vec2(u * 17., y * 40.))) * step(y, 1.));`,
    },
  );
}
function railPosts({ at }, rail, gap, color) {
  const n = round(rail / RAIL_GAP),
    spots = Array.from({ length: n + 1 }, (_, i) => (i - n / 2) * RAIL_GAP).filter((u) => !gap || abs(u) > gap + 0.2),
    g = fuse([
      new THREE.BoxGeometry(0.15, 1.04, 0.2).translate(0, 0.32, 0),
      new THREE.BoxGeometry(0.15, 0.36, 0.2).translate(0, RAIL_Y, -0.201),
    ]),
    m = patch(new THREE.MeshLambertMaterial({ color }), "timber", {}, PLACE_IN, {
      head: "varying vec3 vP;varying float vS;\n" + NOISE,
      color_fragment: `
        float a = rn(vec2((vP.x + vP.z) * 70. + vS, vP.y * 3.)), b = rn(vec2((vP.x - vP.z) * 23. + vS, vP.y * 1.3)), c = smoothstep(.12, .0, abs(rn(vec2((vP.x + vP.z) * 26. + vS * 3., vP.y * 1.1)) - .5));
        diffuseColor.rgb *= (.62 + .5 * a) * (.7 + .5 * b) * (1. - .5 * c * step(.6, b)) * mix(.75, 1.05, smoothstep(0., .5, vP.y)) * (.8 + .4 * fract(vS * 7.3));`,
    }),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler();
  // the rail stiffens toward a barrier
  if (gap) for (const u of [...spots]) if (abs(u) < gap + 5) spots.push(u + (u > 0 ? RAIL_GAP : -RAIL_GAP) / 2);
  const o = new THREE.InstancedMesh(g, m, 2 * spots.length);
  let k = 0;
  for (const s of [-1, 1])
    spots.forEach((u, i) => {
      const end = max(0, abs(u) - rail / 2 + 7.6) / 7.6,
        [x, y, z] = at(u, s * (RAIL + 0.3 + 0.35 * end * end)),
        [x0, , z0] = at(u, 0);
      E.set(0.03 * (rnd(i, s, 211) - 0.5), atan2(x - x0, z - z0) + 0.05 * (rnd(i, s, 212) - 0.5), 0.03 * (rnd(i, s, 213) - 0.5));
      M.compose(new V3(x, y + 0.03 * (rnd(i, s, 214) - 0.5), z), Q.setFromEuler(E), new V3(1, 1, 1));
      o.setMatrixAt(k++, M);
    });
  o.castShadow = o.receiveShadow = true;
  return o;
}
const PLACE_IN = {
  head: "varying vec3 vP;varying float vS;\n",
  begin_vertex: "#include <begin_vertex>\nvP=position;vS=0.;\n#ifdef USE_INSTANCING\nvS=fract(dot(instanceMatrix[3].xyz,vec3(1.37,2.11,1.73)))*20.;\n#endif\n",
};

// ---- fence: where it runs, and a post every 10 ft
function fenceLine(way, side, setback, tube, crest, gy, bay, bar) {
  const runs = [[]],
    corner = (p) => {
      runs[runs.length - 1].push(p);
      runs.push([p]);
    },
    put = (u) => {
      const [x, , z] = way.at(u, side * setback);
      return [x, z];
    };
  if (tube) {
    // in from both sides to a stretch right above the mouth, 30 ft long unless bay says otherwise
    const reach = bay + (setback - crest) * 1.65,
      [ax, , az] = way.at(0, side),
      [bx, , bz] = way.at(0, 0),
      [cx, , cz] = way.at(1, 0),
      out = (ax - bx) * tube.ux + (az - bz) * tube.uz > 0 ? 1 : -1,
      along = (cz - bz) * tube.ux - (cx - bx) * tube.uz > 0 ? 1 : -1;
    for (let u = way.from; u < -reach - 1; u += 4) runs[0].push(put(u));
    corner(put(-reach));
    for (const b of [-bay, bay]) corner(tube.at(out * (crest + 0.05), along * b));
    corner(put(reach));
    for (let u = reach + 4; u < way.to; u += 4) runs[runs.length - 1].push(put(u));
  } else for (let u = way.from; u < way.to; u += 4) runs[0].push(put(u));
  const posts = plant(runs, side, gy);
  if (tube && bar) for (const p of posts) p.bar = p.run === 2 || p.next.run === 2;
  return { posts, side };
}
// posts along each run, with a pipe and braces at its ends
function plant(runs, side, gy) {
  const posts = [];
  let gone = 0;
  runs.forEach((run, r) => {
    const len = [0];
    for (let i = 1; i < run.length; i++) len.push(len[i - 1] + hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]));
    const total = len[len.length - 1];
    if (!(total > 1)) return;
    const n = max(1, ceil(total / GAP - 0.05)),
      every = ceil(BRACE / GAP);
    let i = 0;
    for (let k = r && posts.length ? 1 : 0; k <= n; k++) {
      const d = (k / n) * total;
      while (i < len.length - 2 && len[i + 1] < d) i++;
      const f = (d - len[i]) / (len[i + 1] - len[i] || 1),
        x = mix(run[i][0], run[i + 1][0], f),
        z = mix(run[i][1], run[i + 1][1], f),
        id = posts.length,
        bend = k === n && r < runs.length - 1,
        brace = bend || k === 0 || k % every === every >> 1;
      const y = gy(x, z);
      posts.push({
        x,
        y,
        z,
        u: gone + d,
        brace,
        pipe: brace || rnd(id, side, 221) > 0.955,
        // lean along the fence and across it, and how far it stands proud
        la: 0.05 * (rnd(id, side, 222) - 0.5),
        lb: 0.06 * (rnd(id, side, 223) - 0.5),
        tall: (rnd(id, side, 224) - 0.5) * 0.05,
        r: rnd(id, side, 225),
        side,
        run: r,
      });
    }
    gone += total;
  });
  posts.forEach((p, i) => {
    const a = posts[max(0, i - 1)],
      b = posts[min(posts.length - 1, i + 1)],
      l = hypot(b.x - a.x, b.z - a.z) || 1;
    [p.tx, p.tz] = [(b.x - a.x) / l, (b.z - a.z) / l];
    p.prev = a;
    p.next = b;
    if (p.brace) p.la = p.lb = 0;
  });
  return posts;
}

// thin things grow to one pixel wide in the distance and fade by the same amount, so they never flicker
const SLIM = (wide) => `
  #ifdef USE_INSTANCING
  {
    float deep = -(modelViewMatrix * instanceMatrix * vec4(0., position.y, 0., 1.)).z, k = max(1., 2.2 * deep / (projectionMatrix[1][1] * view * ${wide}));
    transformed.xz *= k; vK = 1. / k;
  }
  #endif`;
function steelPosts(all, view) {
  const list = all.filter((p) => !p.pipe),
    long = POST + 0.3,
    // a rolled T: a flange with a stem, open at the foot
    g = fuse([
      new THREE.BoxGeometry(0.036, long, 0.005).translate(0, long / 2 - 0.3, 0),
      new THREE.BoxGeometry(0.006, long, 0.036).translate(0, long / 2 - 0.3, 0.019),
    ]),
    m = patch(
      new THREE.MeshLambertMaterial({ color: "#48473f", transparent: true }),
      "tee",
      { view },
      {
        head: "uniform float view;varying float vK;" + PLACE_IN.head,
        begin_vertex: PLACE_IN.begin_vertex + "vK=1.;" + SLIM("0.040"),
      },
      {
        head: "varying float vK;varying vec3 vP;varying float vS;\n" + NOISE,
        color_fragment: `
          float old = rn(vec2(vP.y * 5. + vS, vS)) * .6 + .4 * rn(vec2(vP.y * 40., vP.x * 160. + vS)), stud = smoothstep(.35, .5, abs(fract(vP.y / .053) - .5)) * step(vP.z, .003) * step(abs(vP.x), .007);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.092, .058, .042), smoothstep(.45, .75, old)) * (1. + .7 * stud) * (.85 + .3 * fract(vS));
          diffuseColor.a = vK;`,
      },
    ),
    o = new THREE.InstancedMesh(g, m, list.length),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler();
  list.forEach((p, i) => {
    E.set(p.lb, atan2(p.tx, p.tz) + PI / 2 + (p.side > 0 ? PI : 0) + 0.25 * (p.r - 0.5), p.la, "YXZ");
    o.setMatrixAt(i, M.compose(new V3(p.x, p.y + p.tall, p.z), Q.setFromEuler(E), new V3(1, 1, 1)));
  });
  o.castShadow = o.receiveShadow = true;
  o.frustumCulled = false;
  return o;
}
function pipes(all, view, gy) {
  const g = fuse([
      new THREE.CylinderGeometry(0.0302, 0.0302, 1, 9, 1, true).translate(0, 0.5, 0),
      new THREE.SphereGeometry(0.032, 9, 3, 0, 2 * PI, 0, PI / 2).scale(1, 0.4, 1).translate(0, 1, 0),
    ]),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    set = [],
    bar = (a, b) => {
      const d = b.clone().sub(a),
        l = d.length();
      set.push(M.compose(a, Q.setFromUnitVectors(up, d.divideScalar(l)), new V3(1, l, 1)).clone());
    };
  for (const p of all) {
    if (!p.pipe) continue;
    const top = POST + 0.02 + p.tall;
    bar(new V3(p.x, p.y - 0.2, p.z), new V3(p.x + p.lb * 1.5 * p.tz, p.y + top, p.z - p.lb * 1.5 * p.tx));
    if (!p.brace) continue;
    // a pipe each way along the fence, from 16 in below the top down to a footing
    for (const q of [p.prev, p.next]) {
      const l = hypot(q.x - p.x, q.z - p.z);
      if (l < 1) continue;
      // over the mouth a pipe along the top holds the two posts apart
      if (p.bar && q.bar) {
        if (q === p.next) bar(new V3(p.x, p.y + top - 0.41, p.z), new V3(q.x, q.y + top - 0.41, q.z));
        continue;
      }
      const f = min(0.86, 2.6 / l),
        x = mix(p.x, q.x, f),
        z = mix(p.z, q.z, f);
      bar(new V3(p.x, p.y + top - 0.41, p.z), new V3(x, max(gy(x, z), mix(p.y, q.y, f) - 0.15) - 0.06, z));
    }
  }
  const m = patch(
      new THREE.MeshStandardMaterial({ color: "#b4b8b6", roughness: 0.55, metalness: 0.3, transparent: true }),
      "pipe",
      { view },
      {
        head: "uniform float view;varying float vK;" + PLACE_IN.head,
        begin_vertex: PLACE_IN.begin_vertex + "vK=1.;" + SLIM("0.060"),
      },
      {
        head: "varying float vK;varying vec3 vP;varying float vS;\n" + NOISE,
        color_fragment:
          "diffuseColor.rgb *= .78 + .3 * rn(vec2(vP.y * 9. + vS, atan(vP.x, vP.z) * 2.)) + .1 * rn(vec2(vP.y * 90., vP.x * 200.)); diffuseColor.a = vK;",
      },
    ),
    o = new THREE.InstancedMesh(g, m, set.length);
  set.forEach((q, i) => o.setMatrixAt(i, q));
  o.castShadow = o.receiveShadow = true;
  o.frustumCulled = false;
  return o;
}

// the points of the fence between its posts: a slack, slightly bellied sheet
function sheet({ posts, side }, gy, fine = 160) {
  const out = [];
  posts.forEach((p, i) => {
    const q = posts[i + 1];
    if (!q) return;
    const n = hypot(p.x, p.z) < fine * 2 && min(abs(p.x), abs(p.z)) < fine ? 5 : 1;
    for (let k = i ? 1 : 0; k <= n; k++) {
      const f = k / n,
        belly = sin(f * PI),
        x = mix(p.x, q.x, f),
        z = mix(p.z, q.z, f),
        l = hypot(q.x - p.x, q.z - p.z),
        nx = -(q.z - p.z) / l,
        nz = (q.x - p.x) / l,
        lean = (o) => (o.lb * FABRIC * (o.tx * nz - o.tz * nx > 0 ? 1 : -1) || 0),
        even = mix(p.y, q.y, f),
        bulge = belly * 0.05 * (p.r - 0.35);
      out.push({
        x,
        z,
        nx,
        nz,
        u: mix(p.u, q.u, f),
        // on the ground at the posts and within 2 in of it between them
        y: k === 0 || k === n || !gy ? even + 0.01 : cl(even + 0.01 - 0.02 * belly, gy(x, z), max(gy(x, z), even - 0.25) + 0.05),
        top: -belly * (0.012 + 0.03 * q.r),
        foot: side * 0.03 + bulge * 0.6,
        head: side * 0.03 + bulge + mix(lean(p), lean(q), f) * 0.6,
      });
    }
  });
  return out;
}
function fabric(l, material) {
  const S = sheet(l, null),
    mid = S.reduce((a, b) => (hypot(b.x, b.z) < hypot(a.x, a.z) ? b : a)),
    P = [],
    N = [],
    T = [],
    U = [],
    I = [];
  S.forEach((s, i) => {
    for (const [v, off] of [
      [-0.03, s.foot],
      [FABRIC + 0.03, s.head],
    ]) {
      P.push(s.x + s.nx * off - mid.x, s.y + v + (v > 1 ? s.top : 0) - mid.y, s.z + s.nz * off - mid.z);
      N.push(s.nx, 0, s.nz);
      T.push(s.nz, 0, -s.nx);
      U.push(s.u, v);
    }
    if (i) {
      const k = 2 * i;
      I.push(k - 2, k, k - 1, k - 1, k, k + 1);
    }
  });
  const o = new THREE.Mesh(
    geometry(
      [
        ["position", P, 3],
        ["normal", N, 3],
        ["along", T, 3],
        ["uv", U, 2],
      ],
      I,
    ),
    material,
  );
  // see-through things are sorted by their position, so each side sits at its point nearest the middle
  o.position.set(mid.x, mid.y, mid.z);
  o.receiveShadow = true;
  return o;
}
// Woven wire: stays every 6 in, ten line wires a sheet that close up toward the bottom, two sheets that overlap, and a
// tension wire along the top and bottom. The cover of a pixel is worked out, not sampled, so far away it settles to
// the true few percent. As a shadow the same wires are blurred by the width of the sun
function wireMaterial(shadow) {
  const m = shadow
    ? new THREE.MeshBasicMaterial({ color: "#0d0b14", transparent: true, depthWrite: false })
    : new THREE.MeshLambertMaterial({ color: "#8f9292", transparent: true, depthWrite: false, side: THREE.DoubleSide });
  if (shadow) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.forceSinglePass = true; // one flat sheet has no far side to draw first
  const gaps = [3, 3.5, 4, 4.5, 5, 5.5, 6, 7, 8.5].map((v) => v * 0.0254),
    at = [0];
  gaps.forEach((g) => at.push(at[at.length - 1] + g));
  const rows = [
      ...at.map((v, i) => [v, i % 9 ? 0.0026 : 0.0035]),
      ...at.map((v, i) => [v + WIRE - LAP, i % 9 ? 0.0026 : 0.0035]),
      [-0.012, 0.0038],
      [FABRIC + 0.008, 0.0038],
    ],
    C = `
    const vec2 rows[${rows.length}] = vec2[](${rows.map(([v, w]) => `vec2(${num(v)},${num(w)})`).join()});
    // the length of wire crossed on the way from 0 to x, for wires w wide every stay
    float stays(float x, float w){float c = floor(x / ${num(STAY)}); return c * w + clamp(x - c * ${num(STAY)} - .5 * (${num(STAY)} - w), 0., w);}
    float upright(float x, float f, float w){return clamp((stays(x + .5 * f, w) - stays(x - .5 * f, w)) / f, 0., 1.);}
    `;
  return patch(
    m,
    shadow ? "wire-shade" : "wire",
    {},
    shadow
      ? { head: "varying vec2 vR;\n", begin_vertex: "#include <begin_vertex>\nvR=uv;" }
      : {
          head: "attribute vec3 along;varying vec3 vT,vU;varying vec2 vR;\n",
          begin_vertex: "#include <begin_vertex>\nvR=uv;vT=normalMatrix*along;vU=normalMatrix*vec3(0.,1.,0.);",
        },
    {
      head: (shadow ? "" : "varying vec3 vT,vU;float lean_;vec3 round_;float near_;") + "varying vec2 vR;\n" + NOISE + C,
      color_fragment: `
        float u = vR.x, v = vR.y, fu = max(fwidth(u), 1e-4), fv = max(fwidth(v), 1e-4);
        ${shadow ? "float blur = .0093 * max(v, .02) / .47; fu = length(vec2(fu, blur)); fv = length(vec2(fv, blur * .6));" : ""}
        // small kinks, so no two squares match
        float cell = floor(u / ${num(STAY)}), kink = (rn(vec2(cell * 7.7, v * 2.6)) - .5) * .016;
        v += (rn(vec2(u * 2.2, floor(v * 7.))) - .5) * .008;
        float stay_ = .0026;
        ${
          shadow
            ? ""
            : `// seen along the fence, round wires hide more of what is behind them than flat ones would
        vec3 e = normalize(vViewPosition); float side = dot(e, normalize(vT)), rise_ = dot(e, normalize(vU));
        stay_ = min(.12, .0026 / max(.03, sqrt(max(0., 1. - side * side / max(1e-4, 1. - rise_ * rise_)))));`
        }
        float low = span(v, fv, 0., ${num(WIRE)}), high = span(v, fv, ${num(WIRE - LAP)}, ${num(FABRIC)}), ul = u + kink, uh = u + kink + .061;
        float cx = 1. - (1. - upright(ul, fu, stay_) * low) * (1. - upright(uh, fu, stay_) * high), cy = 0., knot = 0., dy = 9., wy = 1.;
        for (int i = 0; i < ${rows.length}; i++) {
          float d = v - rows[i].x, w = rows[i].y;
          cy += span(d, fv, -.5 * w, .5 * w);
          if (abs(d) < abs(dy)) { dy = d; wy = w; }
        }
        cy = min(cy, 1.);
        // a wrapped knot where the wires cross
        float dx = mod(ul, ${num(STAY)}) - ${num(STAY / 2)}, dh = mod(uh, ${num(STAY)}) - ${num(STAY / 2)};
        if (v > ${num(WIRE)} || (v > ${num(WIRE - LAP)} && abs(dh) < abs(dx))) dx = dh;
        float pw = length(vec2(fu, fv));
        if (pw < .02) knot = clamp(.5 + (.0046 - length(vec2(dx, dy * .85))) / pw, 0., 1.) * smoothstep(.02, .008, pw);
        float cover = 1. - (1. - cx) * (1. - cy) * (1. - knot);
        ${
          shadow
            ? "diffuseColor.a = cover * .62;"
            : `if (cover < .002) discard;
        diffuseColor.a = cover;
        lean_ = cx / max(1e-4, cx + cy);
        near_ = 1. - smoothstep(.0008, .0035, max(fu, fv));
        round_ = knot > .5 ? vec3(dx / .0046, dy / .0054, 1.) * .85 : cx > cy ? vec3(dx / .0013, 0., 0.) : vec3(0., 2. * dy / wy, 0.);
        diffuseColor.rgb *= .8 + .35 * rn(vec2(u * 3., v * 5.)) - .2 * knot;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.17, .085, .05), .5 * smoothstep(.55, .75, rn(vec2(u * .9, v * 2.) + 31.)));`
        }`,
      ...(shadow
        ? {}
        : {
            lights_lambert_pars_fragment: `#include <lights_lambert_pars_fragment>
          // sunlight on a round wire, summed over the side we see
          float drum(vec3 t, vec3 l, vec3 e, out float shine){
            vec3 a = l - t * dot(l, t), b = e - t * dot(e, t); float la = length(a), c = clamp(dot(a, b) / max(1e-4, la * length(b)), -1., 1.), f = acos(c), h = dot(t, normalize(l + e));
            shine = pow(max(0., 1. - h * h), 60.) * (.5 + .5 * c);
            return la * ((PI - f) * c + sin(f)) * .25;
          }
          void wireLight(const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in LambertMaterial m, inout ReflectedLight r){
            vec3 t = normalize(vT), y = normalize(vU); float s1, s2, a = mix(drum(t, l.direction, v, s1), drum(y, l.direction, v, s2), lean_), s = mix(s1, s2, lean_);
            vec3 q = normalize(cross(t, y)); q *= sign(dot(q, v));
            vec3 k = clamp(round_, -1., 1.); vec3 nn = normalize(t * k.x + y * k.y + q * sqrt(max(.05, 1. - k.x * k.x - k.y * k.y)));
            a = mix(a, saturate(dot(nn, l.direction)), near_);
            s = mix(s * .5, pow(saturate(dot(nn, normalize(l.direction + v))), 30.) * 1.4, near_);
            r.directDiffuse += l.color * (BRDF_Lambert(m.diffuseColor) * a + vec3(.16) * s * RECIPROCAL_PI);
          }
          #undef RE_Direct
          #define RE_Direct wireLight`,
          }),
    },
  );
}
// the shadow of the wires, laid on the ground near the middle
function wireShade(l, material, gy, tube, dug) {
  const S = sheet(l, null).filter((s) => hypot(s.x - (tube?.x ?? 0), s.z - (tube?.z ?? 0)) < 90),
    P = [],
    U = [],
    I = [],
    rows = 7,
    clear = (x, z) => {
      if (!tube) return true;
      const [a, b] = tube.to(x, z);
      return dug ? dug.clear(abs(a), abs(b)) : abs(a) > tube.long + 1.5 || abs(b) > tube.half + tube.rim + 0.175;
    };
  let was = false;
  S.forEach((s, i) => {
    let fine = i > 0 && hypot(s.x - S[i - 1].x, s.z - S[i - 1].z) < 4;
    const n = P.length / 3;
    let open_ = true;
    for (let k = 0; k < rows; k++) {
      const v = (k / (rows - 1)) * (FABRIC + 0.02),
        x = s.x - (SUN.x / SUN.y) * v,
        z = s.z - (SUN.z / SUN.y) * v;
      open_ &&= clear(x, z);
      P.push(x, gy(x, z) + 0.012, z);
      U.push(s.u, v);
    }
    fine &&= was && open_;
    was = open_;
    if (fine)
      for (let k = 0; k < rows - 1; k++) {
        const a = n - rows + k;
        I.push(a, a + rows, a + 1, a + 1, a + rows, a + rows + 1);
      }
  });
  material.side = THREE.DoubleSide;
  return new THREE.Mesh(
    geometry(
      [
        ["position", P, 3],
        ["uv", U, 2],
      ],
      I,
    ),
    material,
  );
}

// dry grass and tumbleweed that blew against the wire
function caught(lines, gy, wind) {
  const strand = (P, N, C, I, line, w, c) => {
      const n = P.length / 3,
        t = new V3(),
        s = new V3();
      line.forEach((p, i) => {
        t.copy(line[min(i + 1, line.length - 1)]).sub(line[max(i - 1, 0)]);
        s.set(t.z + 0.3 * t.y, 0.2 * t.x, -t.x).normalize().multiplyScalar(w * (1 - (0.75 * i) / line.length));
        P.push(p.x - s.x, p.y - s.y, p.z - s.z, p.x + s.x, p.y + s.y, p.z + s.z);
        const k = 0.55 + 0.5 * cl(p.y * 3);
        // thin stalks glow whichever way the sun comes, so they are lit like a mound
        for (let e = 0; e < 2; e++) {
          N.push(p.x * 2, 0.75, p.z * 2);
          C.push(c[0] * k, c[1] * k, c[2] * k);
        }
        if (i) {
          const a = n + 2 * i;
          I.push(a - 2, a - 1, a, a, a - 1, a + 1);
        }
      });
    },
    make = (draw) => {
      const P = [],
        N = [],
        C = [],
        I = [];
      draw(P, N, C, I);
      return geometry(
        [
          ["position", P, 3],
          ["normal", N, 3],
          ["color", C, 3],
        ],
        I,
      );
    },
    tuft = make((P, N, C, I) => {
      for (let i = 0; i < 26; i++) {
        const r = (k) => rnd(i, k, 231),
          a = 6.283 * r(1),
          h = 0.1 + 0.3 * r(2) ** 1.5,
          far = 0.06 + 0.2 * r(3),
          x = 0.34 * (r(4) - 0.5),
          z = 0.12 * (r(5) - 0.5),
          v = 0.7 + 0.5 * r(6);
        strand(
          P,
          N,
          C,
          I,
          [0, 0.5, 1].map((t) => new V3(x + cos(a) * far * t, h * t * (1.35 - 0.35 * t), z + sin(a) * far * t * t)),
          0.0022,
          [0.56 * v, 0.42 * v, 0.24 * v],
        );
      }
    }),
    ball = make((P, N, C, I) => {
      for (let i = 0; i < 230; i++) {
        const r = (k) => rnd(i, k, 241),
          d = new V3(r(1) - 0.5, r(2) - 0.42, r(3) - 0.5).normalize(),
          e = new V3(r(4) - 0.5, r(5) - 0.5, r(6) - 0.5),
          v = 0.6 + 0.6 * r(7),
          from = i < 60 ? 0.03 : 0.16 + 0.14 * r(8),
          reach_ = 0.26 + 0.08 * r(9);
        strand(
          P,
          N,
          C,
          I,
          (i < 60 ? [0, 0.35, 0.7, 1] : [0, 0.5, 1]).map((t) => {
            const p = d.clone().addScaledVector(e, i < 60 ? 0.9 * t * t : 1.7 * t);
            return p.setLength(mix(from, reach_, t)).multiply(new V3(1, 0.82, 1)).add(new V3(0, 0.24, 0));
          }),
          i < 60 ? 0.0036 : 0.0024,
          [0.42 * v, 0.31 * v, 0.2 * v],
        );
      }
    }),
    dry = patch(
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      "straw",
      { wind },
      {
        head: "uniform float wind;\n",
        begin_vertex: `#include <begin_vertex>
        #ifdef USE_INSTANCING
        { float a = instanceMatrix[3].x * .7 + instanceMatrix[3].z * .5; transformed.xz += position.y * position.y * (.25 * sin(wind * 1.9 + a) + .1 * sin(wind * 5.1 + a * 3. + position.x * 20.)); }
        #endif`,
      },
      { normal_fragment_begin: "vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;" },
    ),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler(),
    col = new THREE.Color(),
    place = (g, list, cast) => {
      const o = new THREE.InstancedMesh(g, dry, max(1, list.length));
      o.count = list.length;
      list.forEach((q, i) => {
        M.compose(new V3(q.x, gy(q.x, q.z) - 0.02, q.z), Q.setFromEuler(E.set(q.a || 0, q.r, q.b || 0)), new V3(q.s, q.s * q.h, q.s));
        o.setMatrixAt(i, M);
        o.setColorAt(i, col.setScalar(0.75 + 0.5 * rnd(i, 3, 251)));
      });
      o.castShadow = cast;
      o.receiveShadow = true;
      return o;
    },
    grass = [],
    weeds = [];
  for (const { posts, side } of lines)
    posts.forEach((p, i) => {
      const q = p.next,
        d = hypot(p.x, p.z);
      if (d > 110 || q === p) return;
      const deep_ = rnd(floor(i / 3), side, 252); // it drifts into some bays and leaves others bare
      for (let k = 0; k < 9; k++) {
        if (rnd(i * 9 + k, side, 253) > 0.4 + 0.75 * deep_ - d / 220) continue;
        const f = (k + rnd(i, k, 254)) / 9,
          o = side * (0.03 + 0.14 * rnd(i, k, 255) ** 2);
        grass.push({
          x: mix(p.x, q.x, f) - p.tz * o,
          z: mix(p.z, q.z, f) + p.tx * o,
          r: atan2(-p.tz, p.tx) + 0.8 * (rnd(i, k, 256) - 0.5) + (rnd(i, k, 257) > 0.5 ? PI : 0),
          s: 0.6 + 0.8 * rnd(i, k, 258),
          h: 0.6 + 0.7 * deep_,
        });
      }
      if (rnd(i, side, 259) > 0.66 && d < 90) {
        const f = 0.2 + 0.6 * rnd(i, side, 260),
          s = 0.65 + 0.75 * rnd(i, side, 261);
        weeds.push({
          x: mix(p.x, q.x, f) - p.tz * side * 0.26 * s,
          z: mix(p.z, q.z, f) + p.tx * side * 0.26 * s,
          r: 6.283 * rnd(i, side, 262),
          a: 0.5 * (rnd(i, side, 263) - 0.5),
          s,
          h: 0.92,
        });
      }
    });
  return [place(tuft, grass, false), place(ball, weeds, true)];
}

// ---- the arch. Here x runs along the barrel, y up from its floor and z across it
// what the sky lights in there: both mouths, each from its own side, so the corrugations stand out
export const GLOOM = (o) => `
  float mouth(float a){float d = ${num(o.crown + 1.2)} - a; return .5 - .5 * d / length(vec2(d, ${num(o.R * 0.85)}));}
  `;
const LEAN = (o) => num(o.long) + " - " + num(o.bevel) + " * vP.y";
function barrel(o) {
  const fine = 5,
    n = 2 * round(((o.long + 0.3) / PITCH) * fine),
    ring = 27,
    foot = PI - Math.acos((o.c + 0.3) / o.low),
    P = [],
    N = [],
    I = [];
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= ring; j++) {
      const t = mix(-foot, foot, j / ring),
        tall = cos(t) < 0 ? o.low / o.R : 1,
        y0 = o.c + o.R * tall * cos(t),
        end = o.long - o.bevel * y0 + PROUD + 0.16,
        a = cl(((i - n / 2) / fine) * PITCH, -end, end),
        r = o.R + DEEP * cos((2 * PI * a) / PITCH);
      P.push(a, o.c + r * tall * cos(t), r * sin(t));
      N.push(0, -cos(t) / tall, -sin(t));
      if (i && j) {
        const k = i * (ring + 1) + j;
        I.push(k - ring - 2, k - 1, k - ring - 1, k - ring - 1, k - 1, k);
      }
    }
  const m = patch(
    new THREE.MeshLambertMaterial({
      color: "#a9acad",
      side: THREE.DoubleSide,
      alphaToCoverage: true,
    }),
    "barrel" + o.long + o.R + o.kind,
    {},
    {
      head: "varying vec3 vP,vN,vA;\n",
      begin_vertex: "#include <begin_vertex>\nvP=position;vN=normalMatrix*normal;vA=normalMatrix*vec3(1.,0.,0.);",
    },
    {
      head: "varying vec3 vP,vN,vA;float bump_;vec2 knob;\n" + NOISE + GLOOM(o),
      color_fragment: `
        float a = vP.x, end = ${LEAN(o)} + ${num(PROUD + 0.05)} - abs(a), pa = fwidth(a), k = 6.2831853 / ${num(PITCH)};
        diffuseColor.a = clamp(end / max(1e-4, fwidth(end)) + .5, 0., 1.);
        if (diffuseColor.a < .02) discard;
        float t = atan(vP.z, vP.y - ${num(o.c)}), arc = t * ${num(o.R)}, wave = cos(k * a);
        bump_ = 1. - smoothstep(.22, .5, pa / ${num(PITCH)});
        // zinc: dull patches, runs down the wall, red dust and rust near the floor
        float dull = rn(vec2(a * 2.3, arc * 1.7)), run = rn(vec2(a * 11., arc * .8)) * .6 + .4 * rn(vec2(a * 37., arc * 1.7)), low = vP.y + (run - .5) * .5;
        diffuseColor.rgb *= (.74 + .22 * dull + .2 * rn(vec2(a, arc) * 31.)) * mix(1., .86 + .14 * wave, bump_);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .2, .135), .6 * smoothstep(.2, .02, vP.y + (run - .5) * .16) + .1 * smoothstep(.9, .1, low));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.21, .1, .055), .6 * smoothstep(.55, .74, rn(vec2(a * 6., arc * 3.) + 9.) * .7 + .3 * run) * smoothstep(.28, .06, vP.y));
        ${o.kind === "pipe" ? "// decades of rust, thickest where water stood\n        diffuseColor.rgb = mix(diffuseColor.rgb * .8, vec3(.2, .108, .062), (.25 + .6 * smoothstep(1.3, .1, low)) * smoothstep(.25, .6, dull * .6 + run * .4));" : ""}
        // plates: a lap with a bolt on every corrugation along the barrel, and laps round it every 10 ft
        knob = vec2(0.);
        float bolts = 0., shade_ = 0., seam = 0., stain = 0., pt = fwidth(arc);
        for (int i = 0; i < 2; i++) {
          float s = abs(arc) - (i == 0 ? 1.18 : 2.62), x = (fract(a / ${num(PITCH)} + .5) - .5) * ${num(PITCH)}, d = length(vec2(x, s));
          seam = max(seam, smoothstep(.007 + pt, .001, abs(s - .055)));
          if (d < .035) { knob = vec2(x, s * sign(arc)) / .02 * smoothstep(.025, .018, d); }
          bolts = max(bolts, smoothstep(.024 + pa, .017, d)); shade_ = max(shade_, smoothstep(.042 + pa, .02, d));
          stain = max(stain, smoothstep(.05, .0, abs(x)) * smoothstep(.34, .0, s) * step(0., s + .02));
        }
        {
          float r = mod(a + 1.524, 3.048) - 1.524, y = (fract(arc / .244) - .5) * .244, d = length(vec2(r, y));
          seam = max(seam, smoothstep(.006 + pa, .001, abs(r - .07)));
          if (d < .035) knob = vec2(r, y) / .02 * smoothstep(.025, .018, d);
          bolts = max(bolts, smoothstep(.024 + pa, .017, d)); shade_ = max(shade_, smoothstep(.042 + pa, .02, d));
        }
        diffuseColor.rgb *= 1. - .5 * seam;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.24, .125, .07), .3 * stain * run);
        diffuseColor.rgb = mix(diffuseColor.rgb * (1. - .5 * shade_), vec3(.45, .35, .28), .85 * bolts);
        // the cut end shines
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62), .7 * smoothstep(.02 + fwidth(end), .0, end));`,
      normal_fragment_begin: `
        vec3 axis = normalize(vA), wall = normalize(vN), round_ = normalize(cross(axis, wall));
        vec3 normal = wall - axis * (bump_ * ${num((2 * PI * DEEP) / PITCH)} * sin(k * a)) + (axis * knob.x + round_ * knob.y) * .9;
        normal = normalize(normal); if (dot(normal, vViewPosition) < 0. && dot(wall, vViewPosition) < 0.) normal = -normal;
        vec3 nonPerturbedNormal = normal;`,
      aomap_fragment: `
        { float e0 = mouth(a), e1 = mouth(-a), f = dot(normal, axis), low_ = 1. + .7 * smoothstep(1.9, .2, vP.y);
          float lit = .7 + 2.6 * low_ * (e0 * (.3 + 1.7 * max(0., f + .1)) + e1 * (.3 + 1.7 * max(0., .1 - f)));
          // the sky at each end, mirrored in the zinc
          float along = dot(reflect(-normalize(vViewPosition), normal), axis);
          reflectedLight.indirectDiffuse = diffuseColor.rgb * ${BOUNCE} * min(1.12 * lit, 3.)
            + vec3(.5, .49, .49) * (.35 + .65 * dull) * (e0 * smoothstep(.1, 1., along) + e1 * smoothstep(.1, 1., -along)); }`,
    },
  );
  const mesh = new THREE.Mesh(
    geometry(
      [
        ["position", P, 3],
        ["normal", N, 3],
      ],
      I,
    ),
    m,
  );
  // the light's bias would let the sun in along the foot of the wall, so the shadow comes from a slightly larger barrel
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  mesh.customDepthMaterial.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      transformed -= .2 * normal * smoothstep(0., .7, ${num(o.long)} - ${num(o.bevel)} * position.y - abs(position.x));`,
    );
  };
  mesh.customDepthMaterial.customProgramCacheKey = () => "barrel-shade" + o.long + o.bevel;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// flat concrete round each mouth, lying on the fill
function collars(o) {
  const edge_ = o.collar
      ? [
          [o.half + o.collar[0], -0.35],
          [o.half + o.collar[1], o.rise + 0.4],
        ]
      : [
          [o.half + 0.5, -0.35],
          [o.half + 0.62, o.rise * 0.7],
          [o.half * 0.78, o.rise + 0.4],
        ],
    line = [...edge_, ...edge_.map(([b, y]) => [-b, y]).reverse()],
    // out from the middle of the circle to the edge of the slab
    ray = (t) => {
      const dx = sin(t),
        dy = cos(t);
      let far = 9;
      for (let i = 0; i < line.length - 1; i++) {
        const [a, b] = [line[i], line[i + 1]],
          ex = b[0] - a[0],
          ey = b[1] - a[1],
          det = dx * -ey + dy * ex,
          px = a[0],
          py = a[1] - o.c,
          s = (px * -ey + py * ex) / det,
          f = (dx * py - dy * px) / det;
        if (s > 0 && f > -1e-6 && f < 1 + 1e-6) far = min(far, s);
      }
      return far;
    },
    turns = line.map(([b, y]) => atan2(b, y - o.c)),
    first = turns[0],
    all = [...Array.from({ length: 45 }, (_, i) => mix(-first, first, i / 44)), ...turns].sort((a, b) => a - b),
    P = [],
    N = [],
    U = [],
    I = [],
    k = hypot(1, o.bevel);
  for (const e of [-1, 1]) {
    const n0 = P.length / 3;
    all.forEach((t, i) => {
      const far = ray(t);
      const skin = far - o.R + 0.05;
      for (const [r, sunk, edge] of [
        [o.R - 0.05, 0, skin],
        [far, 0, 0],
        [far, 0, 0],
        [far, 0.6, 0],
      ]) {
        const h = o.c + r * cos(t),
          rim = P.length / 3 - n0 - 4 * i > 1;
        P.push(e * (o.long + PROUD - o.bevel * h - sunk / k), h - (sunk * o.bevel) / k, r * sin(t));
        U.push(edge, i);
        N.push(...(rim ? [0, cos(t), sin(t)] : [e / k, o.bevel / k, 0]));
      }
      if (i)
        for (const q of [0, 2]) {
          const a = n0 + 4 * i + q,
            f = [a - 4, a - 3, a, a, a - 3, a + 1];
          I.push(...(e > 0 ? f : f.reverse()));
        }
    });
  }
  const m = patch(
    new THREE.MeshStandardMaterial({ color: "#c9c6be", roughness: 0.9, metalness: 0, side: THREE.DoubleSide, alphaToCoverage: true }),
    "collar" + o.long + o.R,
    {},
    { head: "varying vec3 vP;varying vec2 vR;\n", begin_vertex: "#include <begin_vertex>\nvP=position;vR=uv;" },
    {
      head: "varying vec3 vP;varying vec2 vR;\n" + NOISE,
      color_fragment: `
        // cut to fit the corrugations
        float b = abs(vP.z), y = vP.y, ring = length(vec2(y - ${num(o.c)}, vP.z)) - ${num(o.R)} - ${num(DEEP)} * cos(6.2831853 / ${num(PITCH)} * vP.x);
        diffuseColor.a = clamp(ring / max(1e-4, fwidth(ring)) + .5, 0., 1.);
        if (diffuseColor.a < .02) discard;
        vec2 q = vec2(vP.z, y * 1.76), id = vec2(sign(vP.z), 0.);
        float pw = fwidth(vP.z) + fwidth(y), side = b * .9 - y + .55, joint = 9.;
        ${o.collar ? `y *= ${num(2.59 / o.rise)}; b *= ${num(2.375 / (o.half + 0.4))};` : ""}
        // slabs: three up each side and one over the crown
        float c0 = abs(y - .5 - .05 * b), c1 = abs(y - 1.2 - .03 * b), v0 = abs(b - .92 - .2 * (y - 2.5));
        if (y < 1.95) { joint = min(c0, c1); id.y = y < .5 + .05 * b ? 1. : y < 1.2 + .03 * b ? 2. : 3.; }
        if (y > 1.9) joint = min(joint, b > 1.5 ? abs(y - 1.92) : 9.);
        if (y > 1.95 || b < 1.7) { joint = min(joint, v0); if (b < .92 + .2 * (y - 2.5)) id = vec2(0., 5.); else if (y > 1.92) id.y = 4.; }
        float cast_ = rh(id * 3.7 + sign(vP.x)), stain = rn(q * vec2(3.2, .9)) * .6 + rn(q * vec2(11., 2.3)) * .4;
        diffuseColor.rgb *= (.8 + .2 * cast_) * (.86 + .2 * rn(q * 2.1)) * (.9 + .16 * rn(q * 46.)) * mix(1., .8, smoothstep(.5, .8, stain));
        float pits = smoothstep(.68, .8, rn(q * 57.) * .6 + rn(q.yx * 131.) * .4); diffuseColor.rgb *= 1. - .16 * pits;
        diffuseColor.rgb *= 1. - .62 * smoothstep(.011 + .5 * pw, .002, joint) - .12 * smoothstep(.06, 0., joint);
        // dirt washed over it from above and splashed up from below, and rust run from the steel
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.3, .185, .125), .75 * smoothstep(.55, -.05, y + (stain - .5) * .6) + .5 * smoothstep(.58, .85, rn(q * vec2(1.3, .55) + 4.) * .75 + .25 * stain) * smoothstep(1.4, 2.9, y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .2, .12), .3 * smoothstep(.1, .0, ring) * stain);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.29, .19, .13), .9 * smoothstep(.05, -.03, vR.x - .2 * (rn(q * 2.7 + 8.) * .7 + .3 * rn(q * 13.)) + .07));`,
    },
  );
  const mesh = new THREE.Mesh(
    geometry(
      [
        ["position", P, 3],
        ["normal", N, 3],
        ["uv", U, 2],
      ],
      I,
    ),
    m,
  );
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export const soft = (x, z) => {
    const i = floor(x),
      j = floor(z),
      f = x - i,
      g = z - j,
      u = f * f * (3 - 2 * f),
      v = g * g * (3 - 2 * g);
    return mix(mix(rnd(i, j, 271), rnd(i + 1, j, 271), u), mix(rnd(i, j + 1, 271), rnd(i + 1, j + 1, 271), u), v);
  };
// silt lies higher against the walls, and hooves have worn the middle
const bed = (o, a, b) =>
    0.05 * (soft(a * 0.8, b * 0.8) - 0.5) + 0.035 * (soft(a * 2.7 + 9, b * 2.7) - 0.5) + 0.1 * (b / o.half) ** 4 - 0.015;
function stones(o) {
  const n = 150,
    m = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), "stone" + o.long + o.R, {}, {
      head: "varying float vX;\n",
      begin_vertex: "#include <begin_vertex>\nvX=0.;\n#ifdef USE_INSTANCING\nvX=instanceMatrix[3].x;\n#endif",
    }, {
      head: "varying float vX;\n" + GLOOM(o),
      aomap_fragment: `reflectedLight.indirectDiffuse = diffuseColor.rgb * ${BOUNCE} * min(2., .8 + 1.6 * (mouth(vX) + mouth(-vX)));`,
    }),
    mesh = new THREE.InstancedMesh(rock(9, 1), m, n),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const r = (k) => rnd(i, k, 281),
      a = (r(1) - 0.5) * 2 * (o.long - 0.6),
      // most have been kicked to the sides
      b = (r(2) < 0.6 ? Math.sign(r(3) - 0.5) * (0.98 - 0.45 * r(3) ** 2) : 1.6 * (r(3) - 0.5)) * (o.half - 0.12),
      s = 0.12 + 0.75 * r(4) ** 5;
    M.compose(new V3(a, bed(o, a, b) - 0.012 * s, b), Q.setFromAxisAngle(up, 6.283 * r(5)), new V3(s, s * (0.7 + 0.5 * r(6)), s));
    mesh.setMatrixAt(i, M);
    mesh.setColorAt(i, c.set("#a07a66").lerp(new THREE.Color("#b9aa98"), r(7)).multiplyScalar(0.55 + 0.5 * r(8)));
  }
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

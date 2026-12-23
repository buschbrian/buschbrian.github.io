// Life size: one deer on real ground, in metres. Colour and tree positions come from aerial imagery, heights from the
// national elevation model. Grass, sage and stones are drawn in; they were not surveyed.
import * as THREE from "three";
import { deerMaterial, furMesh, grow, herdMesh, coatTextures, SKIN } from "./deer.js";
import { HALT, STRIDE, herdRig, mind } from "./gait.js";
import { SUN, rock } from "./land.js";
import {
  bunch,
  cone,
  juniper,
  limb,
  log,
  pine as ponderosa,
  pineForm,
  plantMaterial,
  portraitMesh,
  portraits,
  seal,
  shrub,
  twigSheet,
} from "./plants.js";
import { rnd } from "./twigs.js";
const { abs, sin, cos, min, max, hypot, floor, sqrt, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
const mix = (a, b, t) => a + (b - a) * t,
  V3 = THREE.Vector3;

// the three other deer are drawn in: size, start in metres ahead of the tracked deer, metres off its route on the far
// side from the camera, pace, point in the walk, coat light and warmth
const MATES = [
  { k: 1, a: 3.8, b: 2.8, pace: 1, at: HALT, light: 0.96, warm: 0.2, graze: true },
  { k: 0.96, a: -2.5, b: 2.7, pace: 0.985, at: 0.37, light: 1.07, warm: 0.6 },
  { k: 0.72, a: -0.9, b: 1.6, pace: 1.01, at: 0.71, light: 1.02, warm: 0.45 },
];
const HAIRS = 0.08; // the most of the hairs each of them draws

// workers make the deer and the twig sheet while the map downloads
export async function growParts(load, url) {
  const deer = async () => {
    const tx = await coatTextures(load, url("hair.png"), url("coat.jpg"));
    return { tx, ...(await grow(tx)) };
  };
  const [sheet, made] = await Promise.all([twigSheet(), deer()]);
  return { sheet, ...made };
}

export async function closeUp({ renderer, data, url, load, at, route, surf, fence, haze, parts }) {
  const S = new THREE.Scene(),
    cam = new THREE.PerspectiveCamera(38, 1, 0.3, 9000),
    G = new THREE.Group();
  S.add(G);
  S.fog = new THREE.FogExp2("#a98588", 0.00028);
  {
    const g = document.createElement("canvas");
    g.width = 256;
    g.height = 128;
    const c = g.getContext("2d"),
      l = c.createLinearGradient(0, 0, 0, 128);
    [
      [0, "#4c4f74"],
      [0.34, "#8d7488"],
      [0.47, "#e0a184"],
      [0.5, "#caa08c"],
      [0.53, "#6b5346"],
      [1, "#3f332c"],
    ].forEach(([a, b]) => l.addColorStop(a, b));
    c.fillStyle = l;
    c.fillRect(0, 0, 256, 128);
    const u = (Math.atan2(SUN.z, SUN.x) / (2 * PI) + 0.5) * 256,
      r = c.createRadialGradient(u, 43, 2, u, 43, 40);
    r.addColorStop(0, "#fff3d8");
    r.addColorStop(0.2, "rgba(255,208,150,.8)");
    r.addColorStop(1, "rgba(255,180,120,0)");
    c.fillStyle = r;
    c.fillRect(0, 0, 256, 128);
    const t = new THREE.CanvasTexture(g);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.colorSpace = THREE.SRGBColorSpace;
    S.environment = t;
    S.environmentIntensity = 0.28;
  }
  S.add(new THREE.HemisphereLight("#c3bcd6", "#5e4f4a", 1.6));
  const sun = new THREE.DirectionalLight("#ffd3a6", 3.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 150 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.014;
  S.add(sun, sun.target, seal());
  const rig = herdRig(1 + MATES.length),
    { tx, shape, hair, sheet } = parts,
    body = herdMesh(shape, deerMaterial(rig, tx), 1 + MATES.length),
    fur = furMesh(hair, rig),
    herd = { on: true, furs: MATES.map(() => furMesh(hair, rig, fur)), at: [] };
  for (const o of [fur, ...herd.furs]) o.matrixAutoUpdate = false;
  MATES.forEach((q, i) => body.geometry.attributes.tint.setXYZ(i + 1, q.light, q.warm, 0));
  const dep = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  dep.onBeforeCompile = (s) => {
    s.uniforms.rig = { value: rig.map };
    s.vertexShader =
      SKIN +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "vec4 r0,r1,r2;rigAt(r0,r1,r2);vec3 transformed=vec3(dot(r0,vec4(position,1.)),dot(r1,vec4(position,1.)),dot(r2,vec4(position,1.)));",
      );
  };
  body.customDepthMaterial = dep;
  body.castShadow = body.receiveShadow = true;
  G.add(body, fur, ...herd.furs);
  const wind = { value: 0 },
    grown = (make, levels) => levels.map((n, l) => Array.from({ length: n }, (_, i) => make(l, i + 1))),
    shapes = {
      juniper: grown(juniper, [3, 2, 2]),
      pine: grown(ponderosa, [5, 2, 2]),
      sage: grown((l, i) => shrub("sage", l, i), [2, 2, 1]),
      rabbit: grown((l, i) => shrub("rabbit", l, i), [2, 1, 1]),
      grass: grown(bunch, [3, 3, 1]),
      limb: [[limb(1), limb(2)]],
      log: [[log(1), log(2), log(3)]],
      cone: [[cone(1), cone(2)]],
      rock: [
        [rock(1), rock(2)],
        [rock(3, 1), rock(4, 1)],
      ],
    },
    skin = {
      juniper: plantMaterial(sheet, { bark: 1, near: "2.5, 4.5", sway: 0.02, wind }),
      juniperOut: plantMaterial(sheet, { bark: 1, sway: 0.02, wind }),
      pine: plantMaterial(sheet, { bark: 2, near: "2.5, 4.5", sway: 0.02, wind }),
      pineOut: plantMaterial(sheet, { bark: 2, sway: 0.02, wind }),
      shrub: plantMaterial(sheet, { near: "1.2, 2.4", sway: 0.12, wind }),
      grass: plantMaterial(sheet, { near: "0.5, 1.3", sway: 0.45, wind }),
      rock: plantMaterial(sheet, { bark: 3 }),
    },
    // from the ground, distant pines are pictures of the near ones. From the air they are the simple trees
    pics = portraits(renderer, shapes.pine[0].slice(0, 2), sheet, { bark: 2, half: 0.3, slim: 0.85 }),
    show = { value: 0 },
    soil = { value: sheet.dirt },
    feet = { value: Array.from({ length: 5 }, () => new V3(0, 9, 0)) },
    // x, z and size of each of the other deer, for the shade under it
    mates = { value: MATES.map(() => new V3()) };
  const M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler(),
    P = new V3(),
    Z = new V3(),
    col = new THREE.Color();

  const seen_ = new Map(),
    pictures = (n) => {
      if (!seen_.has(n)) seen_.set(n, load(url("stop-" + n + ".webp")));
      return seen_.get(n);
    };
  const stops = await Promise.all(
    data.stops.map(async (own) => {
      // the crossing lies in the same patch of land as the highway stop, with its own fine ground and its own path
      const s = own.like ? { ...data.stops.find((q) => q.name === own.like), ...own } : own,
        bin = (n) => fetch(url(n + ".bin")).then((r) => r.arrayBuffer()),
        [buf, map, close_] = await Promise.all([bin("stop-" + (s.like || s.name)), pictures(s.like || s.name), bin("fine-" + s.name)]);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 16;
      const n = s.n,
        st = s.size / (n - 1),
        h2 = s.size / 2,
        raw = Float32Array.from(new Uint16Array(buf), (v) => v / 10),
        H = new Float32Array(n * n),
        e0 = raw[(n * n) >> 1],
        half = (n - 1) / 2; // true metres, easing into the wide map at the edge
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const k = j * n + i,
            ed = sm(0, 26, min(i, j, n - 1 - i, n - 1 - j));
          H[k] =
            ((surf(s.x + ((i - half) * st) / 1000, s.z + ((j - half) * st) / 1000) * 1000) / 3) * (1 - ed) + raw[k] * ed - e0;
        }
      // lidar ground every metre around the walk, easing into the 10 m grid at its edge
      const { cx: fx_, cz: fz_, n: fn, low } = s.fine,
        fine = Float32Array.from(new Uint16Array(close_), (v) => v / 100 + low - e0),
        fh = (fn - 1) / 2,
        wideY = (x, z) => {
        const u = cl((x + h2) / st, 0, n - 1.001),
          v = cl((z + h2) / st, 0, n - 1.001),
          i = u | 0,
          j = v | 0,
          fx = u - i,
          fz = v - j,
          k = j * n + i,
          a = H[k],
          d = H[k + 1],
          b = H[k + n],
          c = H[k + n + 1];
        return fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
      },
        landY = (x, z) => {
          const u = x - fx_ + fh,
            v = z - fz_ + fh,
            e = min(u, v, fn - 1 - u, fn - 1 - v);
          if (e <= 0) return wideY(x, z);
          const i = min(u | 0, fn - 2),
            j = min(v | 0, fn - 2),
            k = j * fn + i,
            f = mix(mix(fine[k], fine[k + 1], u - i), mix(fine[k + fn], fine[k + fn + 1], u - i), v - j);
          return e < 14 ? mix(wideY(x, z), f, sm(0, 14, e)) : f;
        },
        arch = s.arch && { ...s.arch, floor: (s.arch.floor[0] + s.arch.floor[1]) / 2 - e0 },
        // along and across the barrel of the crossing
        inArch = (x, z) => [(x - arch.x) * arch.ax + (z - arch.z) * arch.az, (z - arch.z) * arch.ax - (x - arch.x) * arch.az],
        // what a deer stands on: the land, or the floor of the crossing under the road
        gy = (x, z) => {
          const y = landY(x, z);
          if (!arch) return y;
          const [u, v] = inArch(x, z);
          return abs(u) < 13 && abs(v) < arch.span / 2 ? min(y, mix(arch.floor, y, sm(9.5, 13, abs(u)))) : y;
        };
      const grp = new THREE.Group();
      grp.visible = false;
      G.add(grp);
      const A = new Float32Array(n * n * 3),
        U = new Float32Array(n * n * 2),
        I = new Uint32Array((n - 1) * (n - 1) * 6);
      let q = 0;
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const k = j * n + i;
          A.set([i * st - h2, H[k], j * st - h2], 3 * k);
          U.set([i / (n - 1), 1 - j / (n - 1)], 2 * k);
          if (i < n - 1 && j < n - 1) {
            I.set([k, k + n, k + 1, k + n, k + n + 1, k + 1], q);
            q += 6;
          }
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(A, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(U, 2));
      g.setIndex(new THREE.BufferAttribute(I, 1));
      g.computeVertexNormals();
      // leave a hole for the fine ground
      g.setIndex(
        new THREE.BufferAttribute(
          I.filter((_, q) => {
            const k = I[q - (q % 6)],
              x = (k % n) * st - h2 - fx_,
              z = floor(k / n) * st - h2 - fz_;
            return x < -fh || x >= fh || z < -fh || z >= fh;
          }),
          1,
        ),
      );
      const g1_ = new THREE.BufferGeometry();
      {
        const A = new Float32Array(fn * fn * 3),
          N = new Float32Array(fn * fn * 3),
          U = new Float32Array(fn * fn * 2),
          I = new Uint32Array((fn - 1) * (fn - 1) * 6);
        let q = 0;
        for (let j = 0; j < fn; j++)
          for (let i = 0; i < fn; i++) {
            const k = j * fn + i,
              x = i - fh + fx_,
              z = j - fh + fz_,
              dx = landY(x - 1, z) - landY(x + 1, z),
              dz = landY(x, z - 1) - landY(x, z + 1),
              l = hypot(dx, 2, dz);
            A.set([x, landY(x, z), z], 3 * k);
            N.set([dx / l, 2 / l, dz / l], 3 * k);
            U.set([(x + h2) / s.size, 1 - (z + h2) / s.size], 2 * k);
            if (i < fn - 1 && j < fn - 1) {
              I.set([k, k + fn, k + 1, k + fn, k + fn + 1, k + 1], q);
              q += 6;
            }
          }
        g1_.setAttribute("position", new THREE.BufferAttribute(A, 3));
        g1_.setAttribute("normal", new THREE.BufferAttribute(N, 3));
        g1_.setAttribute("uv", new THREE.BufferAttribute(U, 2));
        g1_.setIndex(new THREE.BufferAttribute(I, 1));
      }
      const shade = [
          { cx: 0, cz: 0, size: s.size, n: 1024 },
          { cx: 0, cz: 0, size: 72, n: 1024 },
        ].map((o) => ({ ...o, a: new Float32Array(o.n * o.n).fill(1), tex: { value: null } })),
        spot = { value: new THREE.Vector3() };
      const litter = { map: { value: null }, much: { value: 0 } };
      const wide = { value: 0 }; // 0 up close, 1 when the patch is far away and has to melt into the map
      const mt = new THREE.MeshLambertMaterial({ map, transparent: true, color: new THREE.Color(1.0, 0.96, 0.92) });
      mt.onBeforeCompile = (o) => {
        o.uniforms.soil = soil;
        o.uniforms.feet = feet;
        o.uniforms.mates = mates;
        o.uniforms.wide = wide;
        o.uniforms.litter = litter.map;
        o.uniforms.much = litter.much;
        o.uniforms.shadeA = shade[0].tex;
        o.uniforms.shadeB = shade[1].tex;
        o.uniforms.spot = spot;
        o.vertexShader =
          "varying vec3 vW;\n" + o.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvW=position;");
        o.fragmentShader =
          "uniform float wide,much;uniform sampler2D shadeA,shadeB,litter;uniform vec3 spot;" +
          GROUND +
          o.fragmentShader
            .replace(
              "#include <color_fragment>",
              "#include <color_fragment>\nvec2 ue=min(vMapUv,1.-vMapUv);diffuseColor.a*=mix(smoothstep(0.,.10,min(ue.x,ue.y)),(1.-smoothstep(.1,.95,length(vMapUv-.5)*2.))*(1.-wide),smoothstep(0.,.35,wide));vec2 gp=vW.xz;vec4 t1=texture2D(soil,gp/1.9);vec3 s1=t1.rgb,s2=texture2D(soil,vec2(gp.x*.8+gp.y*.6,gp.y*.8-gp.x*.6)/6.7).rgb;float big=gn(gp*.21)*.6+gn(gp*.63+4.)*.4;float w1=mix(.55,1.,smoothstep(.3,.7,big));diffuseColor.rgb*=mix(1.,s1.b*2.,.85*w1)*mix(1.,s2.b*2.,.6)*(.82+.36*big);float occ=1.-.30*exp(-dot(gp-feet[4].xz,gp-feet[4].xz)/.20);for(int i=0;i<3;i++){vec2 dm=gp-mates[i].xy;occ*=1.-.36*mates[i].z*exp(-dot(dm,dm)/(.2*mates[i].z*mates[i].z+1e-4));}for(int i=0;i<4;i++){vec2 dh=gp-feet[i].xz;occ*=1.-.55*exp(-dot(dh,dh)/.0035)*(1.-smoothstep(.0,.09,feet[i].y));}{float dk=dot(diffuseColor.rgb,vec3(.3,.59,.11));diffuseColor.rgb*=mix(1.,(dk*.7+.05)/max(dk,.012),(1.-smoothstep(.06,.17,dk))*(1.-smoothstep(0.,.5,wide)));}{float lt=much*(1.-smoothstep(0.,.5,wide))*clamp(texture2D(litter,gp/" +
                s.size.toFixed(1) +
                "+.5).r*.9+(.3+.62*smoothstep(.38,.64,gn(gp*.45+7.)*.65+gn(gp*1.9)*.35))*(1.-smoothstep(16.,48.,length(gp-spot.xy))),0.,1.);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.08,.052)*(.65+.7*big),lt*.75);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.44,.23,.13)*(.1+1.25*t1.a),lt*.8*smoothstep(.05,.45,t1.a));}diffuseColor.rgb*=occ;{float lum=dot(diffuseColor.rgb,vec3(.3,.59,.11)),lawn=smoothstep(-.02,.05,(diffuseColor.g-diffuseColor.r)/max(lum,.01)*.5+.02);diffuseColor.rgb=mix(diffuseColor.rgb,(lum*.62+.052)*mix(vec3(1.34,.93,.62),vec3(1.16,.98,.72),big),lawn*.8*(1.-smoothstep(0.,.5,wide)));}{vec2 q=(gp-spot.xy)/spot.z+.5,e=min(q,1.-q);float sa=texture2D(shadeA,gp/" +
                s.size.toFixed(1) +
                "+.5).r,sb=texture2D(shadeB,q).r;diffuseColor.rgb*=mix(vec3(1.),mix(vec3(.62,.60,.66),vec3(1.),min(sa,1.))*mix(1.,mix(.5,1.,sb),smoothstep(0.,.06,min(e.x,e.y))),1.-smoothstep(0.,.6,wide));}",
            )
            .replace(
              "#include <normal_fragment_maps>",
              "#include <normal_fragment_maps>\n{vec2 sl=(s1.rg*2.-1.)*.62*w1;vec2 q2=(s2.rg*2.-1.)*.42;sl+=vec2(q2.x*.8-q2.y*.6,q2.x*.6+q2.y*.8);vec3 gx=normalize((viewMatrix*vec4(1.,0.,0.,0.)).xyz),gz=normalize((viewMatrix*vec4(0.,0.,1.,0.)).xyz);normal=normalize(normal-sl.x*gx-sl.y*gz);}",
            );
      };
      const land = new THREE.Mesh(g, mt);
      land.receiveShadow = true;
      land.renderOrder = -1;
      const ground = new THREE.Mesh(g1_, mt);
      ground.receiveShadow = true;
      ground.renderOrder = -1;
      grp.add(land, ground);

      // the walk: the deer's track from this moment on, in metres from the patch centre
      const bed = s.bed && trail(s.bed),
        loc = (t) => {
          if (bed) return bed.at(START + (t - s.t) * 1000);
          const [x, z] = at(route, t);
          return [(x - s.x) * 1000, (z - s.z) * 1000];
        },
        path = [];
      for (let i = -40; i <= 90; i++) path.push(loc(s.t + i * (bed ? 0.001 : 0.0004)));
      const away = (x, z) => {
        let d = 1e9;
        for (let i = 0; i < path.length - 1; i++) {
          const [a, b] = [path[i], path[i + 1]],
            ux = b[0] - a[0],
            uz = b[1] - a[1],
            u = cl(((x - a[0]) * ux + (z - a[1]) * uz) / (ux * ux + uz * uz + 1e-9));
          d = min(d, hypot(x - a[0] - ux * u, z - a[1] - uz * u));
        }
        return d;
      };
      const cx = map.image,
        cv = document.createElement("canvas");
      cv.width = cv.height = 1024;
      const c2 = cv.getContext("2d", { willReadFrequently: true });
      c2.drawImage(cx, 0, 0, 1024, 1024);
      const pix = c2.getImageData(0, 0, 1024, 1024).data,
        tone = (x, z) => {
          const i = cl(floor((x / s.size + 0.5) * 1024), 0, 1023),
            j = cl(floor((z / s.size + 0.5) * 1024), 0, 1023),
            k = 4 * (j * 1024 + i);
          return col.setRGB(pix[k] / 255, pix[k + 1] / 255, pix[k + 2] / 255, THREE.SRGBColorSpace);
        };
      // one mesh per shape and compass slice, so whatever is behind the camera is skipped
      const inst = (forms, m, list, cast, mid = [0, 0], slices = 1) => {
        const heap = new Map();
        list.forEach((v, i) => {
          const k = slices > 1 ? floor(((Math.atan2(v.z - mid[1], v.x - mid[0]) / (2 * PI) + 0.5) * slices) % slices) : 0,
            f = (v.f ?? floor(rnd(i, 5, 77) * forms.length)) % forms.length,
            id = k * forms.length + f;
          if (!heap.has(id)) heap.set(id, []);
          heap.get(id).push(v);
        });
        heap.forEach((part, id) => {
          const o = new THREE.InstancedMesh(forms[id % forms.length], m, part.length);
          part.forEach((v, i) => {
            o.setMatrixAt(
              i,
              M.compose(
                P.set(v.x, gy(v.x, v.z) - (v.dip || 0), v.z),
                Q.setFromEuler(E.set(v.tilt || 0, v.r, 0)),
                Z.set(v.s, v.sy ?? v.s, v.s),
              ),
            );
            o.setColorAt(i, v.c);
          });
          o.castShadow = !!cast;
          o.receiveShadow = true;
          o.computeBoundingSphere();
          o.boundingSphere.radius += 3;
          grp.add(o);
        });
      };
      // darken the ground under a plant, stretched away from the sun when it has no real shadow
      const dim = (o, x, z, r, k, long = 0) => {
        const u = o.n / o.size,
          lx = -SUN.x / hypot(SUN.x, SUN.z),
          lz = -SUN.z / hypot(SUN.x, SUN.z),
          cx = (x - o.cx + lx * long * 0.5) * u + o.n / 2,
          cz = (z - o.cz + lz * long * 0.5) * u + o.n / 2,
          A_ = (r + long * 0.5) * u,
          B_ = r * u,
          m = Math.ceil(A_ + 1);
        for (let j = -m; j <= m; j++)
          for (let i = -m; i <= m; i++) {
            const a = floor(cx) + i,
              b = floor(cz) + j;
            if (a < 0 || b < 0 || a >= o.n || b >= o.n) continue;
            const dx = a + 0.5 - cx,
              dz = b + 0.5 - cz,
              e = hypot((dx * lx + dz * lz) / max(A_, 0.7), (dz * lx - dx * lz) / max(B_, 0.7));
            if (e < 1) o.a[b * o.n + a] *= 1 - k * (1 - sm(0.35, 1, e));
          }
      };
      const tint = (i, k, lo = 0.88, hi = 0.24) => {
        const v = lo + hi * rnd(i, k, 9),
          w = 0.06 * (rnd(i, k + 1, 9) - 0.5);
        return new THREE.Color(v * (1 + w), v, v * (1 - w));
      };
      const [x0, z0] = loc(s.t);
      let Rm = 1;
      for (let i = 0; i < s.trees.length; i += 4) Rm = max(Rm, hypot(s.trees[i] - x0, s.trees[i + 1] - z0));
      const near = [],
        mid = [],
        far = [],
        pine = s.name === "plateau",
        kind = pine ? "pine" : "juniper";
      for (let i = 0; i < s.trees.length; i += 4) {
        const x = s.trees[i],
          z = s.trees[i + 1],
          r = s.trees[i + 2],
          d = hypot(x - x0, z - z0);
        if (away(x, z) < 5.2 + r * 0.6) continue;
        const rim = sm(0.55, 1, d / Rm);
        if (rnd(i, 7, 9) < rim) continue;
        const h = s.trees[i + 3],
          w = pine ? h * 0.85 * cl(r / (0.24 * h), 0.75, 1.25) : 2.1 * cl(r, 0.4 * h, 0.7 * h);
        (d < 30 ? near : d < 130 ? mid : far).push({
          f: pine ? pineForm(h, i) : undefined,
          x,
          z,
          r: 6.28 * rnd(i, 2, 9),
          s: w,
          sy: h,
          dip: 0.05,
          c: tint(i, 3, 1.0, 0.26),
        });
        dim(shade[0], x, z, pine ? r * 0.75 : r * 0.95, d < 24 ? 0.3 : 0.42, d < 24 ? 0 : h * (pine ? 1.2 : 1.1));
      }
      // needle litter lies under and around each ponderosa
      {
        const o = { cx: 0, cz: 0, size: s.size, n: 1024, a: new Float32Array(1024 * 1024).fill(1) };
        if (pine) for (const q of [...near, ...mid, ...far]) dim(o, q.x, q.z, 0.38 * q.sy, 0.9);
        const t = new THREE.DataTexture(
          Uint8Array.from(o.a, (v) => (1 - v) * 255),
          o.n,
          o.n,
          THREE.RedFormat,
        );
        t.minFilter = t.magFilter = THREE.LinearFilter;
        t.unpackAlignment = 1;
        t.needsUpdate = true;
        litter.map.value = t;
        litter.much.value = pine ? 1 : 0;
      }
      inst(shapes[kind][0], skin[kind], near, true, [x0, z0], 6);
      const first = grp.children.length;
      inst(shapes[kind][1], skin[kind + "Out"], mid, false, [x0, z0], 8);
      inst(shapes[kind][2], skin[kind + "Out"], far, false, [x0, z0], 12);
      const plain = pine ? grp.children.slice(first) : [],
        cards = pine ? portraitMesh(pics, [...mid, ...far], gy, show) : null;
      if (cards) grp.add(cards);

      // ground cover beside the track
      const [xa, za] = loc(s.t + 1e-4),
        v0 = hypot(xa - x0, za - z0),
        hx = (xa - x0) / v0,
        hz = (za - z0) / v0,
        off = (x, z) => {
          if (bed) return away(x, z);
          const u = cl((x - x0) * hx + (z - z0) * hz, -8, 26);
          return hypot(x - x0 - hx * u, z - z0 - hz * u);
        };
      const lit = hx * SUN.z - hz * SUN.x > 0 ? 1 : -1,
        sunny = (x, z) => ((z - z0) * hx - (x - x0) * hz) * lit > 0.6;
      const gr = [],
        bush = { sage: [], rabbit: [] },
        rk = [],
        wood = [],
        mx = bed ? arch.x : x0 + hx * 9,
        mz = bed ? arch.z : z0 + hz * 9,
        cell = 0.2,
        R = 26,
        dry = pine ? 0.86 : 1;
      const line = (s.like || s.name) === "highway" ? fence.map(([x, z]) => [(x - s.x) * 1000, (z - s.z) * 1000]) : [],
        // nothing grows on the road, or under it
        paved = (x, z) => {
          for (let i = 0; i < line.length - 1; i++) {
            const [ax, az] = line[i],
              ux = line[i + 1][0] - ax,
              uz = line[i + 1][1] - az,
              l = hypot(ux, uz),
              u = ((x - ax) * ux + (z - az) * uz) / l;
            if (u > -5 && u < l + 5 && abs(((x - ax) * uz - (z - az) * ux) / l) < 9.5) return true;
          }
          return false;
        };
      Object.assign(shade[1], { cx: mx, cz: mz });
      spot.value.set(mx, mz, shade[1].size);
      for (let j = -Math.ceil(50 / cell); j * cell < 50; j++)
        for (let i = -Math.ceil(50 / cell); i * cell < 50; i++) {
          const x = mx + (i + 1.6 * rnd(i, j, 2)) * cell,
            z = mz + (j + 1.6 * rnd(i, j, 3)) * cell,
            d = off(x, z);
          if (d > R || (line.length && paved(x, z)) || (bed && d < 0.9 && rnd(i, j, 12) > 0.12)) continue;
          const f = sm(R, R - 7, d),
            h = rnd(i, j, 1),
            // patches, and bunches within the patches
            pt = gnoise(x * 0.16, z * 0.16) * 0.55 + gnoise(x * 0.55 + 9, z * 0.55) * 0.3 + gnoise(x * 1.9 + 3, z * 1.9) * 0.25,
            v = rnd(i, j, 4),
            r = 6.28 * rnd(i, j, 5);
          if (h < 0.003 + 0.6 * sm(0.55, 0.69, pt)) {
            // thick in the middle of a patch, open ground between
            const big = 0.46 + 0.8 * v * v + 0.5 * sm(0.55, 0.75, pt);
            gr.push({
              d,
              x,
              z,
              r,
              s: f * big,
              sy: f * big * (0.65 + 0.5 * rnd(i, j, 6)),
              c: tone(x, z)
                .clone()
                .lerp(new THREE.Color(1.1, 1.08, 0.94), 0.82)
                .multiplyScalar((0.9 + 0.36 * rnd(i, j, 8)) * dry),
            });
          } else if (h > 0.9895 && d > (sunny(x, z) ? 5.2 : 1.1)) {
            const k = gnoise(x * 0.11 + 40, z * 0.11) > (pine ? 0.62 : 0.52) ? "rabbit" : "sage";
            bush[k].push({ d, x, z, r, s: f * (0.85 + 1.15 * v), sy: f * (0.95 + 1.15 * v), c: tint(i * 7 + j, 3) });
          } else if (h > 0.965 && d > 0.35) {
            const w = f * (0.1 + 1.5 * v ** 6);
            rk.push({
              d,
              x,
              z,
              r,
              s: w,
              dip: 0.03 * w,
              c: tone(x, z)
                .clone()
                .lerp(new THREE.Color("#b5a796"), 0.6)
                .multiplyScalar(0.95 + 0.6 * rnd(i, j, 8)),
            });
          } else if (h > (pine ? 0.958 : 0.9642) && d > 1.4 && d < 18)
            wood.push({ d, x, z, r, s: 0.5 + 1.3 * v * v, dip: 0.01, c: tint(i * 3 + j, 3) });
        }
      const wideSage = [],
        wideGrass = [];
      for (let i = 0; i < 9000; i++) {
        const a = rnd(i, 1, 51) * 6.283,
          d = 14 + 130 * sqrt(rnd(i, 2, 51)),
          x = mx + cos(a) * d,
          z = mz + sin(a) * d;
        if (off(x, z) < 17 || (line.length && paved(x, z))) continue;
        if (i < 2600 && gnoise(x * 0.06, z * 0.06) > 0.4)
          wideSage.push({ x, z, r: a * 9, s: 0.9 + 1.2 * rnd(i, 3, 51), c: tint(i, 5) });
        else if (gnoise(x * 0.09 + 20, z * 0.09) > 0.54 && d < 100)
          wideGrass.push({
            x,
            z,
            r: a * 9,
            s: 0.8 + 0.9 * rnd(i, 3, 51),
            sy: 0.6 + 0.5 * rnd(i, 4, 51),
            c: tint(i, 6, 0.8, 0.3),
          });
      }
      // fallen logs and dry cones, on the plateau only
      const logs = [],
        cones = [];
      if (pine) {
        // three placed where the camera can see them, the rest by chance: along the walk, to the lit side, length
        const put = (a, b, w, i) =>
          logs.push({
            x: x0 + hx * a - hz * b * lit,
            z: z0 + hz * a + hx * b * lit,
            r: Math.atan2(-hz, hx) + 1.4 * (rnd(i, 5, 61) - 0.5),
            s: w,
            sy: 0.8 + 0.35 * w,
            dip: 0.035,
            c: tint(i, 8, 0.9, 0.2),
          });
        put(6, -2.2, 2.2, 1);
        put(0.6, -4.2, 2.6, 2);
        put(4.4, -6.2, 3, 3);
        for (let i = 0; logs.length < 14 && i < 200; i++) {
          const a = -5 + 15 * rnd(i, 1, 61),
            b = -lit * (2.5 + 11 * rnd(i, 3, 61)),
            x = x0 + hx * a - hz * b,
            z = z0 + hz * a + hx * b;
          if (off(x, z) < 1.5 || logs.some((q) => hypot(q.x - x, q.z - z) < 2.5)) continue;
          const w = 1.5 + 1.8 * rnd(i, 4, 61);
          logs.push({ x, z, r: 6.28 * rnd(i, 5, 61), s: w, sy: 0.8 + 0.35 * w, dip: 0.035, c: tint(i, 8, 0.9, 0.2) });
        }
        for (let i = 0; i < 420; i++) {
          const x = mx + 24 * (rnd(i, 1, 63) - 0.5),
            z = mz + 24 * (rnd(i, 2, 63) - 0.5);
          if (off(x, z) < 0.3 || gnoise(x * 0.45 + 7, z * 0.45) < 0.52) continue;
          cones.push({ x, z, r: 6.28 * rnd(i, 3, 63), s: 0.55 + 0.35 * rnd(i, 4, 63), c: tint(i, 9, 0.6, 0.45) });
        }
      }
      // what the other deer must walk round: each a line on the ground with a width
      const disc = (q, r) => [q.x, q.z, q.x, q.z, r],
        stick = (q, half, r) => {
          const ux = cos(q.r) * half * q.s,
            uz = -sin(q.r) * half * q.s;
          return [q.x - ux, q.z - uz, q.x + ux, q.z + uz, r * q.s];
        },
        log = (q) => stick(q, 0.54, 0.1),
        branch = (q) => stick(q, 0.5, 0.15),
        solid = [
          ...near.map((q) => disc(q, (pine ? 0.25 : 0.5) * q.s)),
          ...[...bush.sage, ...bush.rabbit].map((q) => disc(q, 0.42 * q.s)),
          ...rk.filter((q) => q.s > 0.35).map((q) => disc(q, 0.5 * q.s)),
          ...logs.map(log),
          ...wood.map(branch),
        ];
      const company = bed ? file(bed, gy, s.t) : companions({ loc, t0: s.t, gy, lit, behind: s.name === "highway", solid, grass: gr });
      // logs and branches lie where they fall, but not across a path one of the deer has to take
      for (const [list, line] of [
        [logs, log],
        [wood, branch],
      ])
        for (let i = list.length - 1; i >= 0; i--) if (company.meets(line(list[i]))) list.splice(i, 1);
      const split = (l, d) => [l.filter((q) => q.d < d), l.filter((q) => q.d >= d)],
        mid0 = [mx, mz],
        [g0, g1] = split(gr, 2.7);
      inst(shapes.grass[0], skin.grass, g0, false, mid0, 3);
      inst(shapes.grass[1], skin.grass, g1, false, mid0, 8);
      inst(shapes.grass[2], skin.grass, wideGrass, false, mid0, 8);
      for (const k of ["sage", "rabbit"]) {
        const [b0, b1] = split(bush[k], 9);
        inst(shapes[k][0], skin.shrub, b0, true, mid0, 4);
        inst(shapes[k][1], skin.shrub, b1, true, mid0, 6);
        for (const q of bush[k]) dim(shade[1], q.x, q.z, 0.36 * q.s, 0.5);
      }
      inst(shapes.sage[2], skin.shrub, wideSage, false, mid0, 8);
      inst(
        shapes.rock[0],
        skin.rock,
        rk.filter((q) => q.s > 0.35),
        true,
        mid0,
        2,
      );
      inst(
        shapes.rock[1],
        skin.rock,
        rk.filter((q) => q.s <= 0.35),
        false,
        mid0,
        4,
      );
      inst(shapes.limb[0], skin.shrub, wood, true, mid0, 1);
      inst(shapes.log[0], skin.rock, logs, true, mid0, 1);
      inst(shapes.cone[0], skin.rock, cones, false, mid0, 4);
      for (const q of logs) dim(shade[1], q.x, q.z, 0.3 * q.s, 0.3);
      for (const q of gr) dim(shade[1], q.x, q.z, 0.17 * q.s, 0.32);
      for (const q of wood) dim(shade[1], q.x, q.z, 0.3 * q.s, 0.25);
      for (const o of shade) {
        const t = new THREE.DataTexture(
          Uint8Array.from(o.a, (v) => v * 255),
          o.n,
          o.n,
          THREE.RedFormat,
        );
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.magFilter = THREE.LinearFilter;
        t.generateMipmaps = true;
        t.unpackAlignment = 1;
        t.needsUpdate = true;
        o.tex.value = t;
      }
      if (line.length)
        road(
          grp,
          line.filter(([x, z]) => Math.abs(x) < h2 + 300 && Math.abs(z) < h2 + 300),
          landY,
        );
      return {
        ...s,
        bed,
        arch,
        inArch,
        company,
        plain,
        cards,
        litter,
        land,
        wide,
        mt,
        gy,
        grp,
        e0,
        loc,
        near: near.length,
        far: far.length,
        grass: gr.length,
        shrubs: bush.sage.length + bush.rabbit.length,
      };
    }),
  );

  // the light from the map stays with the deer until it is big enough to see
  const mg = new THREE.BufferGeometry();
  mg.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3));
  const MU = { o: { value: 0 }, px: { value: 1 } },
    mark = new THREE.Points(
      mg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: MU,
        vertexShader:
          "uniform float px;void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=58.*px;}",
        fragmentShader:
          "uniform float o;void main(){float r=length(gl_PointCoord*2.-1.),core=1.-smoothstep(.10,.15,r),halo=pow(max(0.,1.-r),2.4)*.7,ring=1.-smoothstep(.02,.045,abs(r-.42));vec3 c=mix(vec3(1.,.69,.36),vec3(1.),max(core*.85,ring));gl_FragColor=vec4(c,clamp(core+halo+ring,0.,1.)*o);}",
      }),
    );
  mark.frustumCulled = false;
  mark.renderOrder = 9;
  G.add(mark);
  let cur = null,
    ph = 0,
    yaw = null;
  return {
    stops,
    scene: S,
    cam,
    lens: { body, fur, herd },
    // place everything for this frame; eye and look are km in the wide map's axes with heights scaled by ys
    frame(i, t, dt, eye, look, ys, walking, vh = 900, pr = 1, still = 0) {
      const s = stops[i];
      if (cur !== s) {
        if (cur) cur.grp.visible = false;
        s.grp.visible = true;
        cur = s;
        yaw = null;
      }
      const [x, z] = s.loc(t),
        k = ys * 3;
      G.scale.y = k;
      const y = s.gy(x, z),
        [ax, az] = s.loc(t + 0.0002),
        v = hypot(ax - x, az - z),
        a = Math.atan2(-(az - z), ax - x);
      if (yaw === null) yaw = a;
      else if (v > 1e-3) yaw += Math.atan2(sin(a - yaw), cos(a - yaw)) * (1 - Math.exp(-dt * 3));
      const r = 0.42,
        p = Math.atan2(s.gy(x + cos(yaw) * r, z - sin(yaw) * r) - s.gy(x - cos(yaw) * r, z + sin(yaw) * r), 2 * r);
      if (walking) wind.value += dt;
      if (walking) ph = (ph + dt * mix(1.02 / cos(p) / STRIDE, 0.15, still)) % 1;
      M.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, yaw, p, "YZX")), Z.set(1, 1, 1));
      body.setMatrixAt(0, M);
      fur.matrix.copy(M);
      // the others follow from how far the tracked deer has come, so every frame of the walk can be drawn again
      const others = s.company(t, still);
      others.forEach((o, i) => {
        M.compose(P.set(o.x, o.y, o.z), Q.setFromEuler(E.set(0, o.yaw, o.pitch, "YZX")), Z.set(o.k, o.k, o.k));
        body.setMatrixAt(i + 1, M);
        herd.furs[i].matrix.copy(M);
        mates.value[i].set(o.x, o.z, herd.on ? o.k : 0);
      });
      herd.at = others;
      body.count = herd.on ? 1 + others.length : 1;
      body.instanceMatrix.needsUpdate = true;
      feet.value[4].set(x, 0, z);
      sun.target.position.set(x, y * k, z);
      sun.position.copy(sun.target.position).addScaledVector(SUN, 75);
      const oy = s.e0 * k;
      cam.position.set((eye.x - s.x) * 1000, eye.y * 1000 - oy, (eye.z - s.z) * 1000);
      P.set((look.x - s.x) * 1000, look.y * 1000 - oy, (look.z - s.z) * 1000);
      const d = cam.position.distanceTo(P);
      [{ x, y, z, yaw, pitch: p, k: 1, anim: [ph, 0, 1, still], bend: cl(sin(a - yaw), -0.4, 0.4) }, ...others].forEach((o, i) => {
        const c = cos(o.yaw),
          e = sin(o.yaw),
          dx = cam.position.x - o.x,
          dz = cam.position.z - o.z,
          // where the camera is, as a turn of the head
          seen = Math.atan2(-(e * dx + c * dz), c * dx - e * dz),
          [phase, clip, next, share] = o.anim;
        rig.pose(i, {
          phase,
          a: clip,
          b: next,
          mix: share,
          bend: o.bend || 0,
          ...mind(wind.value, i, seen, clip === 3 ? 1 - share : 0, i ? 0 : still),
          ground: (lx, lz) => (s.gy(o.x + o.k * (c * lx + e * lz), o.z + o.k * (c * lz - e * lx)) - o.y) / o.k - lx * sin(o.pitch),
        });
      });
      rig.hooves[0].forEach(([lx, h, lz], i) => feet.value[i].set(x + cos(yaw) * lx + sin(yaw) * lz, h, z - sin(yaw) * lx + cos(yaw) * lz));
      cam.near = max(0.25, d * 0.02);
      cam.far = max(9000, d * 4);
      fur.visible = d < 60;
      sun.shadow.intensity = 1 - sm(90, 320, d);
      if (fur.visible) {
        const view = (2 * Math.tan((cam.fov * PI) / 360)) / (vh * pr);
        fur.pose(0, 1 / (view * d), view);
      }
      herd.furs.forEach((o, i) => {
        const q = others[i],
          far = cam.position.distanceTo(P.set(q.x, q.y * k, q.z)),
          view = (2 * Math.tan((cam.fov * PI) / 360)) / (vh * pr);
        o.visible = herd.on && fur.visible;
        if (o.visible) o.pose(i + 1, q.k / (view * far), view, HAIRS, q.k);
      });
      s.wide.value = sm(1700, 8500, d);
      for (const part of s.grp.children) part.visible = part === s.land || d < 2600;
      if (s.cards) {
        show.value = 1 - sm(12, 40, cam.position.y / k - y);
        s.litter.much.value = mix(0.3, 1, show.value); // from high up it would ring every tree
        s.cards.visible = show.value > 0;
        for (const part of s.plain) part.visible &&= show.value < 1;
      }
      S.fog.density = 0.00028 * (1 - sm(500, 2600, d));
      {
        const q = sm(1200, 9000, d);
        s.mt.color.setRGB(1 - 0.1 * q, 0.96 - 0.08 * q, 0.92 + 0.12 * q);
      }
      mark.position.set(x, y + 0.7, z);
      const hp = (0.93 * vh) / (2 * d * Math.tan((cam.fov * PI) / 360));
      MU.o.value = 1 - sm(14, 60, hp);
      MU.px.value = pr;
      mark.visible = MU.o.value > 0.01;
      return d;
    },
    yaw: () => yaw,
    stats: () => stops.map((s) => [s.name, s.near, s.far, s.grass, s.shrubs]),
  };
}
// a smooth line through a list of points, read by metres from its start
const START = 19; // where the tracked deer is on the bed of the wash when the stop opens
function trail(list) {
  const curve = new THREE.CatmullRomCurve3(list.map(([x, z]) => new V3(x, 0, z)), false, "centripetal"),
    long = curve.getLength(),
    P = curve.getSpacedPoints(400).map((p) => [p.x, p.z]);
  return {
    long,
    at(m) {
      const u = cl((m / long) * 400, 0, 399.999),
        i = floor(u);
      return [mix(P[i][0], P[i + 1][0], u - i), mix(P[i][1], P[i + 1][1], u - i)];
    },
  };
}
// Under the road the other deer walk behind the tracked one, one after another
function file(bed, gy, t0) {
  const line = [
    { gap: 2.7, side: 0.25, at: 0.31 },
    { gap: 7.1, side: -0.3, at: 0.83 },
    { gap: 4.7, side: 0.42, at: 0.6 },
  ];
  const where = (t) => {
    const d = START + (t - t0) * 1000;
    return MATES.map((m, i) => {
      const q = line[i],
        u = d - q.gap,
        [ax, az] = bed.at(u + 0.45),
        [bx, bz] = bed.at(u - 0.45),
        yaw = Math.atan2(bz - az, ax - bx),
        x = (ax + bx) / 2 + sin(yaw) * q.side,
        z = (az + bz) / 2 + cos(yaw) * q.side,
        r = 0.42 * m.k,
        pitch = Math.atan2(gy(x + cos(yaw) * r, z - sin(yaw) * r) - gy(x - cos(yaw) * r, z + sin(yaw) * r), 2 * r);
      return { x, y: gy(x, z), z, yaw, pitch, k: m.k, anim: [(((q.at + u / (STRIDE * m.k)) % 1) + 1) % 1, 0, 1, 0], d, u };
    });
  };
  where.meets = ([ax, az, bx, bz]) => Array.from({ length: 60 }, (_, i) => bed.at(i)).some(([x, z]) => hypot(x - (ax + bx) / 2, z - (az + bz) / 2) < 1.3);
  return where;
}

// Where the other deer are once the tracked one has walked from t0 to t. Each keeps to a lane beside the route that
// bends round shrubs, logs, trees and the other deer
function companions({ loc, t0, gy, lit, behind, solid, grass }) {
  const step = 0.25,
    BACK = 10,
    N = 160;
  // the route by metres from t0: times[n] and line[n] are n steps of 0.25 m, less BACK
  const line = [],
    times = [];
  for (const dir of [-1, 1]) {
    let t = t0,
      [x, z] = loc(t),
      gone = 0,
      next = dir < 0 ? step : 0;
    const end = dir < 0 ? BACK : (N - 1) * step - BACK;
    for (let n = 0; next <= end && n < 40000; n++) {
      const [ax, az] = loc(t + 1e-6 * dir),
        dt = (0.05 * 1e-6) / max(hypot(ax - x, az - z), 1e-7),
        [bx, bz] = loc(t + dt * dir),
        d = hypot(bx - x, bz - z);
      while (next <= gone + d && next <= end) {
        const f = d ? (next - gone) / d : 0;
        line[dir < 0 ? "unshift" : "push"]([mix(x, bx, f), mix(z, bz, f)]);
        times[dir < 0 ? "unshift" : "push"](t + dt * dir * f);
        next += step;
      }
      t += dt * dir;
      gone += d;
      [x, z] = [bx, bz];
    }
  }
  const last = line.length - 1,
    between = (list, u) => {
      const v = cl((u + BACK) / step, 0, last - 0.001),
        i = floor(v);
      return mix(list[i], list[i + 1], v - i);
    },
    metres = (t) => {
      let lo = 0,
        hi = last;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        times[m] < t ? (lo = m) : (hi = m);
      }
      return max(0, (lo + cl((t - times[lo]) / (times[hi] - times[lo] || 1))) * step - BACK);
    },
    xs = line.map((p) => p[0]),
    zs = line.map((p) => p[1]),
    // the route with its small kinks smoothed away
    mean = (list, u) => [-1.2, -0.6, 0, 0.6, 1.2].reduce((a, e) => a + between(list, u + e), 0) / 5,
    place = (u, b) => {
      let f = spots.get(u);
      if (!f) {
        const hx = mean(xs, u + 0.8) - mean(xs, u - 0.8),
          hz = mean(zs, u + 0.8) - mean(zs, u - 0.8),
          h = hypot(hx, hz) || 1;
        f = [mean(xs, u), mean(zs, u), (lit * hz) / h, (lit * hx) / h];
        if (planning) spots.set(u, f);
      }
      return [f[0] + b * f[2], f[1] - b * f[3]];
    };
  // the search asks for the same places thousands of times
  const spots = new Map();
  let planning = true;
  // nose to tail of a deer of size k at u along the route, b off it
  const body = (u, b, k) => [-0.55, -0.1, 0.4, 0.9].map((e) => place(u + e * k, b));
  const [cx, cz] = loc(t0),
    close = solid.filter((o) => hypot((o[0] + o[2]) / 2 - cx, (o[1] + o[3]) / 2 - cz) < 30);
  // how far a point is inside a line on the ground with a width
  const deep = (x, z, [ax, az, bx, bz, r]) => {
    const ux = bx - ax,
      uz = bz - az,
      f = cl(((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz + 1e-9));
    return r - hypot(x - ax - ux * f, z - az - uz * f);
  };
  // how far into something solid a deer of size k is
  const inside = (pts, k, list = close) => {
    let sum = 0;
    for (const [x, z] of pts) for (const o of list) sum += max(0, deep(x, z, o) + 0.2 * k);
    return sum;
  };
  const done = [];
  const others = (d, k) =>
    done.flatMap((o) => {
      const u = o.u(d);
      return body(u, o.b(u), o.k).map(([x, z]) => [x, z, 0.24 * (k + o.k) + 0.15]);
    });
  const crowd = (pts, list) => {
    let sum = 0;
    for (const [ax, az, r] of list) for (const [x, z] of pts) sum += max(0, r - hypot(x - ax, z - az));
    return sum;
  };
  // off the route far enough to stay clear of the tracked deer and, seen from the camera, behind it
  const short = (b, ahead) => max(0, max(1.2, behind ? 0.4 - 1.1 * ahead : 0.55 * ahead) - b);

  for (const m of MATES) {
    let from = m.a,
      lane = m.b;
    if (m.graze) {
      // a clear place to stand with a tuft of grass under the nose
      let best = 1e9;
      for (const q of grass) {
        let u = 0,
          near_ = 1e9;
        for (let v = 2; v < 9; v += step) {
          const e = hypot(mean(xs, v) - q.x, mean(zs, v) - q.z);
          if (e < near_) [near_, u] = [e, v];
        }
        const a = u - 0.9 * m.k;
        if (a < 2.8 || a > 5 || near_ < 2 || near_ > 4.6) continue;
        const [px, pz] = place(u, near_);
        if (hypot(px - q.x, pz - q.z) > 0.2) continue;
        const cost = 100 * inside(body(a, near_, m.k), m.k) + 20 * short(near_, a) + abs(a - m.a) + abs(near_ - m.b) - q.sy;
        if (cost < best) [best, from, lane] = [cost, a, near_];
      }
    }
    // the grazer waits until the tracked deer has passed, lifting its head as it comes
    const go = m.graze ? from + 0.6 : 0,
      ramp = 1.2,
      walked = (d) => (d < go ? 0 : d < go + ramp ? (m.pace * (d - go) ** 2) / (2 * ramp) : m.pace * (d - go - ramp / 2)),
      u = (d) => from + (m.graze ? walked(d) : m.pace * d),
      when = (v) => {
        let lo = 0,
          hi = 30;
        for (let i = 0; i < 20; i++) u((lo + hi) / 2) < v ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2);
        return lo;
      };
    // the cheapest lane, found one step at a time
    const W = 56,
      wide = (j) => 1 + 0.1 * j,
      first = floor((from + BACK) / step),
      cost = [],
      back = [];
    for (let n = first; n <= last; n++) {
      const v = n * step - BACK,
        d = when(v),
        there = others(d, m.k),
        [mx, mz] = place(v, wide(W / 2)),
        // only what some lane could reach from here
        by = close.filter((o) => deep(mx, mz, o) > -(0.05 * W + 1.2)),
        row = [],
        prev = [];
      for (let j = 0; j < W; j++) {
        const b = wide(j),
          pts = body(v, b, m.k);
        let c = 0,
          p = j;
        if (n > first) {
          c = 1e18;
          for (const e of [0, -1, 1]) {
            const h = j + e;
            if (h >= 0 && h < W && cost[h] + 0.3 * abs(e) < c) [c, p] = [cost[h] + 0.3 * abs(e), h];
          }
        } else if (m.graze && abs(b - lane) > 0.06) c = 1e9;
        row[j] = c + 60 * (inside(pts, m.k, by) + crowd(pts, there)) + 40 * short(b, v - d) + 0.15 * (b - m.b) ** 2;
        prev[j] = p;
      }
      cost.splice(0, W, ...row);
      back.push(prev);
    }
    const lanes = [];
    let j = cost.indexOf(min(...cost));
    for (let n = back.length - 1; n >= 0; n--) {
      lanes[n] = wide(j);
      j = back[n][j];
    }
    const b = (v) => {
        const f = cl((v + BACK) / step - first, 0, lanes.length - 1.001),
          i = floor(f);
        return mix(lanes[i], lanes[i + 1], f - i);
      },
      // metres actually walked along the lane, slope and all, so the feet do not slide
      path = [],
      len = [0];
    for (let n = 0; n <= last; n++) {
      const [x, z] = place(n * step - BACK, b(n * step - BACK));
      path.push([x, z, gy(x, z)]);
      if (n) len.push(len[n - 1] + hypot(x - path[n - 1][0], z - path[n - 1][1], path[n][2] - path[n - 1][2]));
    }
    done.push({ ...m, from, go, u, b, len });
  }

  const where = (t, still) => {
    const d = metres(t);
    return done.map((m) => {
      const v = m.u(d),
        [x, z] = place(v, m.b(v)),
        [ax, az] = place(v + 0.4, m.b(v + 0.4)),
        [bx, bz] = place(v - 0.4, m.b(v - 0.4)),
        yaw = Math.atan2(bz - az, ax - bx),
        r = 0.42 * m.k,
        pitch = Math.atan2(gy(x + cos(yaw) * r, z - sin(yaw) * r) - gy(x - cos(yaw) * r, z + sin(yaw) * r), 2 * r),
        stride = STRIDE * m.k;
      let phase = m.at + (between(m.len, v) - between(m.len, m.from)) / stride,
        anim = [phase, 0, 1, still];
      if (m.graze && d < m.go) {
        // head down, nibbling, then lifting: the legs are the walk's own at HALT, so nothing moves when it sets off
        const lift = sm(m.go - 1.8, m.go - 0.5, d);
        anim = [HALT + min(0, d - (m.go - 1.8)) * 0.12, 3, 0, lift];
      }
      anim[0] = ((anim[0] % 1) + 1) % 1;
      return { x, y: gy(x, z), z, yaw, pitch, k: m.k, anim, d, b: m.b(v), u: v };
    });
  };
  // does any deer walk into this line on the ground
  const track = done.flatMap((m) =>
    Array.from({ length: 85 }, (_, i) => m.u(i * 0.2)).flatMap((u) => body(u, m.b(u), m.k).map((p) => [...p, -0.12 * m.k])),
  );
  where.meets = (o) => track.some(([x, z, r]) => deep(x, z, o) > r);
  planning = false;
  spots.clear();
  return where;
}

const gnoise = (x, z) => {
  const i = floor(x),
    j = floor(z),
    f = x - i,
    g = z - j,
    u = f * f * (3 - 2 * f),
    v = g * g * (3 - 2 * g),
    a = rnd(i, j, 11),
    b = rnd(i + 1, j, 11),
    c = rnd(i, j + 1, 11),
    d = rnd(i + 1, j + 1, 11);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const GROUND =
  "varying vec3 vW;uniform sampler2D soil;uniform vec3 feet[5],mates[3];float gh(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}float gn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x),f.y);}\n";

// US 89 with its deer fence: the road line is UDOT's, the set-back of the fence is a guess
function road(grp, line, gy) {
  const L = [];
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]],
      n = max(1, Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / 4));
    for (let k = 0; k < n; k++) L.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  const nrm = L.map((p, i) => {
      const a = L[max(0, i - 2)],
        b = L[min(L.length - 1, i + 2)],
        l = hypot(b[0] - a[0], b[1] - a[1]);
      return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    }),
    strip = (o0, o1, lift, m, edge) => {
      const A = [],
        I = [];
      L.forEach((p, i) => {
        const y =
          max(gy(p[0], p[1]), gy(p[0] + nrm[i][0] * 5, p[1] + nrm[i][1] * 5), gy(p[0] - nrm[i][0] * 5, p[1] - nrm[i][1] * 5)) +
          lift;
        for (const o of [o0, o1]) {
          const X = p[0] + nrm[i][0] * o,
            Z = p[1] + nrm[i][1] * o;
          A.push(X, edge && Math.abs(o) > 7 ? gy(X, Z) - 0.25 : y, Z);
        }
        if (i) {
          const k = 2 * i;
          I.push(k - 2, k - 1, k, k, k - 1, k + 1);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(A, 3));
      g.setIndex(I);
      g.computeVertexNormals();
      const s = new THREE.Mesh(g, m);
      s.receiveShadow = true;
      grp.add(s);
    };
  const mat = (c) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide });
  strip(-6.2, 6.2, 0.35, mat("#4b4746"));
  strip(-10.5, -6.2, 0.35, mat("#8a6a55"), true);
  strip(6.2, 10.5, 0.35, mat("#8a6a55"), true);
  strip(-0.12, 0.12, 0.38, mat("#d9a53a"));
  for (const e of [-5.3, 5.3]) strip(e - 0.08, e + 0.08, 0.38, mat("#e8e2d6"));
  for (const side of [-24, 24]) {
    const pts = L.map((p, i) => [p[0] + nrm[i][0] * side, p[1] + nrm[i][1] * side]),
      post = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.045, 0.045, 2.6, 6).translate(0, 1.2, 0),
        mat("#7a6a5a"),
        pts.length,
      ),
      M = new THREE.Matrix4();
    pts.forEach((p, i) => post.setMatrixAt(i, M.makeTranslation(p[0], gy(...p), p[1])));
    post.castShadow = true;
    grp.add(post);
    const A = [],
      U = [],
      I = [];
    let u = 0;
    pts.forEach((p, i) => {
      if (i) u += hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      const y = gy(...p);
      A.push(p[0], y, p[1], p[0], y + 2.4, p[1]);
      U.push(u, 0, u, 2.4);
      if (i) {
        const k = 2 * i;
        I.push(k - 2, k, k - 1, k - 1, k, k + 1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(A, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    grp.add(
      new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          vertexShader: "varying vec2 q;void main(){q=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
          fragmentShader:
            "varying vec2 q;void main(){vec2 g=q/vec2(.15,.15),w=fwidth(g),d=abs(fract(g-.5)-.5)/max(w,vec2(1e-4));float l=1.-min(min(d.x,d.y),1.),k=clamp(max(w.x,w.y)*1.4,0.,1.);gl_FragColor=vec4(.42,.34,.30,mix(l*.8,.20,k));\n#include <colorspace_fragment>\n}",
        }),
      ),
    );
  }
}

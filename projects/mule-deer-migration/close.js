// Life size: one deer on real ground, in metres. Colour and tree positions come from aerial imagery, heights from the
// national elevation model. Grass, sage and stones are drawn in; they were not surveyed.
import * as THREE from "three";
import { build, motion, deerMaterial, herdMesh, coatTextures, SKIN, STRIDE } from "./deer.js";
import { rnd, SUN, grass, sage, rock, geo } from "./land.js";
const { sin, cos, min, max, hypot, floor, sqrt, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
const mix = (a, b, t) => a + (b - a) * t,
  V3 = THREE.Vector3,
  up = new V3(0, 1, 0);

// foliage: a spray drawn once on a canvas, then many cards of it hung on a frame. One corner of the canvas is solid, for bark.
function spray(kind) {
  const n = 512,
    cv = document.createElement("canvas");
  cv.width = cv.height = n;
  const c = cv.getContext("2d");
  let q = 0;
  const R = () => rnd(q++, 3, 21);
  c.lineCap = "round";
  const line = (x, y, a, l, w, g) => {
    c.strokeStyle = "rgb(" + g.map((v) => v | 0).join() + ")";
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(x, y);
    const x1 = x + cos(a) * l,
      y1 = y - sin(a) * l;
    c.lineTo(x1, y1);
    c.stroke();
    return [x1, y1];
  };
  const twig = (x, y, a, l, d) => {
    const st = d ? 6 : 8,
      m = floor(l / st);
    for (let i = 0; i < m; i++) {
      const g = 105 + 120 * R() * ((i / m) * 0.5 + 0.5),
        b = a + 0.25 * (R() - 0.5);
      [x, y] = line(x, y, b, st, d ? 4.6 : 6, [g * 0.95, g, g * 0.72]);
      a += 0.1 * (R() - 0.5);
      if (d < 2 && i > 1 && R() < 0.6)
        twig(x, y, a + (i % 2 ? 1 : -1) * (0.45 + 0.45 * R()), l * (0.52 - (0.25 * i) / m) * (0.6 + 0.6 * R()), d + 1);
    }
  };
  if (kind === "juniper")
    for (let i = 0; i < 5; i++)
      twig(256 + (i - 2) * 14, 505, PI / 2 + (2 - i) * 0.36 + 0.14 * (R() - 0.5), 350 - Math.abs(i - 2) * 50, 0);
  else
    for (let b = 0; b < 46; b++) {
      const u = R(),
        a0 = PI / 2 + (R() - 0.5) * 1.5 * (1 - u * 0.4),
        x = 256 + cos(a0) * 330 * u * 0.75,
        y = 470 - sin(a0) * 350 * u;
      line(256, 500, a0, 250 * u, 5, [96, 74, 52]);
      for (let k = 0; k < 34; k++) {
        const g = 95 + 135 * R(),
          a = a0 + (R() - 0.5) * 2.9;
        line(x, y, a, 42 + 34 * R(), 2.6, [g * 0.92, g, g * 0.66]);
      }
    }
  const im = c.getImageData(0, 0, n, n),
    d = im.data;
  for (let i = 0; i < d.length; i += 4)
    if (!d[i + 3]) {
      d[i] = 135;
      d[i + 1] = 145;
      d[i + 2] = 100;
    }
  for (let y = n - 26; y < n; y++) for (let x = 0; x < 26; x++) d.set([215, 215, 215, 255], 4 * (y * n + x));
  const t = new THREE.DataTexture(new Uint8Array(d.buffer.slice(0)), n, n, THREE.RGBAFormat);
  t.flipY = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
function tree(kind, n, big = 1, wood = true) {
  const P = [],
    N = [],
    C = [],
    I = [],
    U = [],
    card = (p, g, s, L, w, nn, out, c) => {
      const o = P.length / 3;
      for (const [e, f] of [
        [0, -1],
        [0, 1],
        [1, -1],
        [1, 1],
      ]) {
        const v = p
            .clone()
            .addScaledVector(g, L * (e - 0.15))
            .addScaledVector(s, w * f),
          m = nn
            .clone()
            .addScaledVector(s, 0.45 * f)
            .addScaledVector(g, 0.3 * e)
            .normalize();
        P.push(v.x, v.y, v.z);
        N.push(m.x, m.y, m.z);
        C.push(...c.map((q) => q * (0.55 + 0.55 * e)));
        U.push(f * 0.5 + 0.5, e);
      }
      I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    };
  const limb = (a, b, r0, r1, c) => {
    if (!wood) return;
    const d = b.clone().sub(a).normalize(),
      s = new V3().crossVectors(d, Math.abs(d.y) > 0.9 ? new V3(1, 0, 0) : up).normalize(),
      t = new V3().crossVectors(d, s),
      o = P.length / 3;
    for (let i = 0; i < 7; i++) {
      const q = (i / 7) * 2 * PI,
        m = s.clone().multiplyScalar(cos(q)).addScaledVector(t, sin(q));
      for (const [p, r] of [
        [a, r0],
        [b, r1],
      ]) {
        P.push(p.x + m.x * r, p.y + m.y * r, p.z + m.z * r);
        N.push(m.x, m.y, m.z);
        C.push(...c.map((v) => v * (0.55 + 0.7 * rnd(i, 1, 4))));
        U.push(0.02, 0.02);
      }
    }
    for (let i = 0; i < 7; i++) {
      const u = o + 2 * i,
        v = o + 2 * ((i + 1) % 7);
      I.push(u, u + 1, v, v, u + 1, v + 1);
    }
  };
  if (kind === "juniper") {
    const lobes = Array.from({ length: 9 }, (_, i) => {
      const a = i * 2.4,
        y = 0.34 + 0.46 * (i / 9),
        r = 0.25 * (1 - 0.7 * Math.abs(i / 9 - 0.25));
      return [new V3(cos(a) * r, y, sin(a) * r), 0.22 - 0.08 * (i / 9)];
    });
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + 0.3;
      lobes.push([new V3(cos(a) * 0.27, 0.17 + 0.05 * (i % 2), sin(a) * 0.27), 0.16]);
    }
    lobes.push([new V3(0, 0.8, 0), 0.17], [new V3(0, 0.5, 0), 0.28]);
    lobes.forEach(([p], i) => {
      if (i < 9) limb(new V3(cos(i) * 0.02, -0.02, sin(i) * 0.02), p, 0.024, 0.006, [0.17, 0.125, 0.095]);
    });
    for (let b = 0; b < n; b++) {
      const [c, r] = lobes[b % lobes.length],
        z = 1 - 1.75 * rnd(b, 1, 5),
        a = 6.283 * rnd(b, 2, 5),
        q = sqrt(max(0, 1 - z * z)),
        d = new V3(cos(a) * q, z, sin(a) * q),
        p = c.clone().addScaledVector(d, r * (0.45 + 0.5 * rnd(b, 3, 5)));
      if (p.y < 0.03) p.y = 0.03;
      const g = d
          .clone()
          .lerp(up, 0.45)
          .addScaledVector(new V3(rnd(b, 4, 5) - 0.5, rnd(b, 5, 5) - 0.5, rnd(b, 6, 5) - 0.5), 0.8)
          .normalize(),
        s = new V3().crossVectors(g, new V3(rnd(b, 9, 5) - 0.5, rnd(b, 10, 5) - 0.5, rnd(b, 11, 5) - 0.5)).normalize(),
        out = p.clone().sub(new V3(0, 0.4, 0)),
        k = (0.34 + 0.8 * cl(out.length() / 0.48)) * (0.6 + 0.5 * cl(p.y)) * (0.75 + 0.5 * rnd(b, 7, 5)),
        L = (0.13 + 0.06 * rnd(b, 8, 5)) * big;
      card(p, g, s, L, L * 0.46, d.lerp(out.normalize(), 0.6).normalize(), out, [k * 0.27, k * 0.345, k * 0.25]);
    }
  } else {
    limb(new V3(0, -0.01, 0), new V3(0, 0.55, 0), 0.019, 0.012, [0.3, 0.205, 0.15]);
    limb(new V3(0, 0.55, 0), new V3(0, 0.97, 0), 0.012, 0.002, [0.25, 0.175, 0.13]);
    for (let b = 0; b < n; b++) {
      const t = Math.pow(rnd(b, 1, 6), 0.8),
        w = floor(t * 19),
        a = w * 1.3 + floor(rnd(b, 2, 6) * 5) * 1.2566 + (rnd(b, 3, 6) - 0.5) * 0.6,
        y = 0.22 + (0.74 * (w + 0.5 * rnd(b, 5, 6))) / 19,
        R = 0.17 * Math.pow(1 - t, 0.7) * (0.7 + 0.5 * rnd(w, 1, 8)) + 0.015,
        r = R * (0.35 + 0.6 * sqrt(rnd(b, 4, 6))),
        d = new V3(cos(a), 0, sin(a)),
        p = d.clone().multiplyScalar(r);
      p.y = y - r * 0.15;
      const g = d
          .clone()
          .addScaledVector(up, 0.35)
          .add(new V3(rnd(b, 6, 6) - 0.5, rnd(b, 7, 6) - 0.5, rnd(b, 8, 6) - 0.5).multiplyScalar(0.7))
          .normalize(),
        s = new V3()
          .crossVectors(g, up)
          .applyAxisAngle(g, (rnd(b, 10, 6) - 0.5) * 1.8)
          .normalize(),
        k = (0.42 + (0.7 * r) / R) * (0.75 + 0.45 * rnd(b, 9, 6)) * (0.7 + 0.4 * t),
        L = (0.075 + 0.03 * rnd(b, 11, 6)) * big;
      card(p, g, s, L, L * 0.5, d.clone().addScaledVector(up, 0.8).normalize(), d, [k * 0.27, k * 0.35, k * 0.2]);
    }
    for (let w = 0; w < 19; w += 2) {
      const a = w * 1.3,
        t = w / 19,
        R = 0.13 * Math.pow(1 - t, 0.7);
      limb(
        new V3(0, 0.22 + 0.74 * t, 0),
        new V3(cos(a) * R, 0.22 + 0.74 * t + 0.01, sin(a) * R),
        0.0045,
        0.0015,
        [0.26, 0.17, 0.12],
      );
    }
  }
  const g = geo(P, N, C, I);
  g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  return g;
}
const leaf = (fade, map) => {
  const m = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    map: map || null,
    alphaTest: map ? 0.38 : 0,
    alphaToCoverage: !!map,
  });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      "vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;",
    );
    if (map)
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <map_fragment>",
          "#include <map_fragment>\n{vec2 tx=fwidth(vMapUv)*512.;diffuseColor.a*=1.+.30*max(0.,log2(max(tx.x,tx.y)));}",
        )
        .replace(
          "#include <opaque_fragment>",
          "#if NUM_DIR_LIGHTS>0\n{float th=pow(max(0.,dot(normalize(vViewPosition),-directionalLights[0].direction)),3.);outgoingLight+=diffuseColor.rgb*directionalLights[0].color*vec3(.20,.22,.06)*th;}\n#endif\n#include <opaque_fragment>",
        );
    if (map) {
      s.vertexShader =
        "varying vec3 vL;\n" +
        s.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvL=position*vec3(instanceMatrix[0].x==0.?1.:length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));",
        );
      s.fragmentShader =
        "varying vec3 vL;float bh(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}float bn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(bh(i),bh(i+vec3(1,0,0)),f.x),mix(bh(i+vec3(0,1,0)),bh(i+vec3(1,1,0)),f.x),f.y),mix(mix(bh(i+vec3(0,0,1)),bh(i+vec3(1,0,1)),f.x),mix(bh(i+vec3(0,1,1)),bh(i+vec3(1,1,1)),f.x),f.y),f.z);}\n" +
        s.fragmentShader.replace(
          "#include <color_fragment>",
          "#include <color_fragment>\nif(vMapUv.x<.03&&vMapUv.y<.03){float b=bn(vL*vec3(22.,4.5,22.)+7.);diffuseColor.rgb*=mix(.35,1.25,smoothstep(.28,.55,b))*(.8+.4*bn(vL*vec3(60.,18.,60.)));}",
        );
    }
    if (fade || map)
      s.vertexShader = s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n{float cd=length((modelViewMatrix*vec4(instanceMatrix[3].xyz,1.)).xyz);transformed*=" +
          (fade ? "smoothstep(" + fade + ",cd)" : "1.") +
          (map ? "*(1.-smoothstep(500.,1500.,cd))" : "") +
          ";}",
      );
  };
  m.customProgramCacheKey = () => "leaf" + fade + !!map;
  return m;
};

// bare dirt: pebbles, grit and dry litter in one repeating tile (slope x, slope z, brightness)
function dirt(n = 1024) {
  const H = new Float32Array(n * n),
    T = new Float32Array(n * n).fill(1),
    w = n - 1,
    nz = (x, y, p, s) => {
      const i = floor(x),
        j = floor(y),
        f = x - i,
        g = y - j,
        u = f * f * (3 - 2 * f),
        v = g * g * (3 - 2 * g),
        h = (a, b) => rnd((a + p) % p, (b + p) % p, s);
      return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
    };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let h = 0,
        t = 0;
      for (const [p, a] of [
        [8, 0.9],
        [24, 0.5],
        [64, 0.28],
        [170, 0.16],
        [400, 0.1],
      ]) {
        const v = nz((x / n) * p, (y / n) * p, p, p) - 0.5;
        h += v * a * 7;
        t += v * a;
      }
      H[y * n + x] = h;
      T[y * n + x] = 1 + 0.35 * t;
    }
  for (let i = 0; i < 5200; i++) {
    const r = 1.6 + 15 * Math.pow(rnd(i, 1, 31), 9) + 3 * rnd(i, 2, 31),
      cx = rnd(i, 3, 31) * n,
      cy = rnd(i, 4, 31) * n,
      a = rnd(i, 5, 31) * PI,
      e = 0.6 + 0.4 * rnd(i, 6, 31),
      k = 0.72 + 0.62 * rnd(i, 7, 31),
      R = Math.ceil(r + 2),
      ca = cos(a),
      sa = sin(a);
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const u = x * ca + y * sa,
          v = (y * ca - x * sa) / e,
          d = hypot(u, v) / r,
          q = ((floor(cy) + y) & w) * n + ((floor(cx) + x) & w);
        if (d < 1) {
          H[q] = max(H[q], r * 0.75 * sqrt(1 - d * d) + H[q] * 0.3);
          T[q] = k;
        } else if (d < 1.35) T[q] *= 0.82;
      }
  }
  for (let i = 0; i < 1500; i++) {
    let x = rnd(i, 1, 41) * n,
      y = rnd(i, 2, 41) * n,
      a = rnd(i, 3, 41) * 6.283;
    const l = 10 + 34 * rnd(i, 4, 41),
      k = 0.62 + 0.9 * rnd(i, 5, 41);
    for (let s = 0; s < l; s++) {
      x += cos(a);
      y += sin(a);
      a += 0.03 * (rnd(i, s, 42) - 0.5);
      const q = ((floor(y) + n) & w) * n + ((floor(x) + n) & w);
      H[q] += 2.2;
      T[q] = k;
    }
  }
  const D = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const q = y * n + x,
        dx = H[y * n + ((x + 1) & w)] - H[y * n + ((x - 1) & w)],
        dy = H[((y + 1) & w) * n + x] - H[((y - 1) & w) * n + x];
      D.set([cl(0.5 + dx * 0.13) * 255, cl(0.5 + dy * 0.13) * 255, cl(T[q] * 0.5) * 255, 255], 4 * q);
    }
  const t = new THREE.DataTexture(D, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 16;
  t.needsUpdate = true;
  return t;
}

export async function closeUp({ data, url, load, at, route, surf, fence, haze }) {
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
  S.add(new THREE.HemisphereLight("#c9b6d2", "#5a4a4a", 1.55));
  const sun = new THREE.DirectionalLight("#ffc48c", 4.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 150 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.009;
  S.add(sun, sun.target);
  const rig = motion(),
    tx = await coatTextures(load, url("hair.png"), url("coat.jpg")),
    body = herdMesh(build(0.0075), deerMaterial(rig, tx), 1),
    SH = 10,
    coat = herdMesh(build(0.0115), deerMaterial(rig, tx, { shell: true }), SH);
  const dep = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  dep.onBeforeCompile = (s) => {
    s.uniforms.rig = { value: rig };
    s.vertexShader =
      SKIN +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "vec4 rm;float rz;rigAt(rm,rz);vec3 transformed=vec3(rm.x*position.x-rm.y*position.y+rm.z,rm.y*position.x+rm.x*position.y+rm.w,position.z+rz);",
      );
  };
  body.customDepthMaterial = dep;
  body.castShadow = body.receiveShadow = coat.receiveShadow = true;
  G.add(body, coat);
  const shapes = {
      grass: grass(),
      tuft: grass(9),
      sage: sage(1000),
      rock1: rock(1),
      rock2: rock(2),
      sageMid: sage(330),
      sageFar: sage(70),
      juniper: tree("juniper", 620),
      pine: tree("pine", 440, 1.45),
      juniperMid: tree("juniper", 200, 1.6),
      pineMid: tree("pine", 190, 2.0),
      juniperFar: tree("juniper", 34, 2.9, false),
      pineFar: tree("pine", 44, 3.0, false),
    },
    leafMap = { juniper: spray("juniper"), pine: spray("pine") },
    soil = { value: dirt() },
    feet = { value: Array.from({ length: 5 }, () => new V3(0, 9, 0)) };
  const M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler(),
    P = new V3(),
    Z = new V3(),
    col = new THREE.Color();

  const stops = await Promise.all(
    data.stops.map(async (s) => {
      const [buf, map] = await Promise.all([
        fetch(url("stop-" + s.name + ".bin")).then((r) => r.arrayBuffer()),
        load(url("stop-" + s.name + ".webp")),
      ]);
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
      const gy = (x, z) => {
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
      const wide = { value: 0 }; // 0 up close, 1 when the patch is far away and has to melt into the map
      const mt = new THREE.MeshLambertMaterial({ map, transparent: true, color: new THREE.Color(1.0, 0.96, 0.92) });
      mt.onBeforeCompile = (o) => {
        o.uniforms.soil = soil;
        o.uniforms.feet = feet;
        o.uniforms.wide = wide;
        o.vertexShader =
          "varying vec3 vW;\n" + o.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvW=position;");
        o.fragmentShader =
          "uniform float wide;" +
          GROUND +
          o.fragmentShader
            .replace(
              "#include <color_fragment>",
              "#include <color_fragment>\nvec2 ue=min(vMapUv,1.-vMapUv);diffuseColor.a*=mix(smoothstep(0.,.10,min(ue.x,ue.y)),(1.-smoothstep(.1,.95,length(vMapUv-.5)*2.))*(1.-wide),smoothstep(0.,.35,wide));vec2 gp=vW.xz;vec3 s1=texture2D(soil,gp/1.9).rgb,s2=texture2D(soil,vec2(gp.x*.8+gp.y*.6,gp.y*.8-gp.x*.6)/6.7).rgb;float big=gn(gp*.21)*.6+gn(gp*.63+4.)*.4;float w1=mix(.55,1.,smoothstep(.3,.7,big));diffuseColor.rgb*=mix(1.,s1.b*2.,.85*w1)*mix(1.,s2.b*2.,.6)*(.82+.36*big);float occ=1.-.30*exp(-dot(gp-feet[4].xz,gp-feet[4].xz)/.20);for(int i=0;i<4;i++){vec2 dh=gp-feet[i].xz;occ*=1.-.55*exp(-dot(dh,dh)/.0035)*(1.-smoothstep(.0,.09,feet[i].y));}diffuseColor.rgb*=occ;",
            )
            .replace(
              "#include <normal_fragment_maps>",
              "#include <normal_fragment_maps>\n{vec2 sl=(s1.rg*2.-1.)*1.05*w1;vec2 q2=(s2.rg*2.-1.)*.7;sl+=vec2(q2.x*.8-q2.y*.6,q2.x*.6+q2.y*.8);vec3 gx=normalize((viewMatrix*vec4(1.,0.,0.,0.)).xyz),gz=normalize((viewMatrix*vec4(0.,0.,1.,0.)).xyz);normal=normalize(normal-sl.x*gx-sl.y*gz);}",
            );
      };
      const land = new THREE.Mesh(g, mt);
      land.receiveShadow = true;
      land.renderOrder = -1;
      grp.add(land);

      // the walk: the deer's track from this moment on, in metres from the patch centre
      const loc = (t) => {
          const [x, z] = at(route, t);
          return [(x - s.x) * 1000, (z - s.z) * 1000];
        },
        path = [];
      for (let i = -40; i <= 90; i++) path.push(loc(s.t + i * 0.0004 * 1));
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
      const inst = (g_, m, list, cast) => {
        const o = new THREE.InstancedMesh(g_, m, max(1, list.length));
        o.count = list.length;
        list.forEach((v, i) => {
          o.setMatrixAt(
            i,
            M.compose(
              P.set(v.x, gy(v.x, v.z) - (v.dip || 0), v.z),
              Q.setFromEuler(E.set(0, v.r, 0)),
              Z.set(v.s, v.sy ?? v.s, v.s),
            ),
          );
          o.setColorAt(i, v.c);
        });
        o.castShadow = !!cast;
        o.receiveShadow = true;
        o.frustumCulled = false;
        grp.add(o);
        return o;
      };
      const [x0, z0] = loc(s.t);
      let Rm = 1;
      for (let i = 0; i < s.trees.length; i += 3) Rm = max(Rm, hypot(s.trees[i] - x0, s.trees[i + 1] - z0));
      const near = [],
        mid = [],
        far = [],
        pine = s.name === "plateau";
      for (let i = 0; i < s.trees.length; i += 3) {
        const x = s.trees[i],
          z = s.trees[i + 1],
          r = s.trees[i + 2],
          d = hypot(x - x0, z - z0);
        if (away(x, z) < 5.2 + r * 0.6) continue;
        const rim = sm(0.55, 1, d / Rm);
        if (rnd(i, 7, 9) < rim) continue;
        const h = pine ? r * (3.6 + 2.2 * rnd(i, 1, 9)) : r * (1.35 + 0.5 * rnd(i, 1, 9)),
          w = pine ? h * 0.85 : r * 2.0;
        (d < 34 ? near : d < 130 ? mid : far).push({
          x,
          z,
          r: 6.28 * rnd(i, 2, 9),
          s: w,
          sy: h,
          dip: 0.05,
          c: new THREE.Color().setHSL(0.23 + 0.05 * rnd(i, 3, 9), 0.1, 0.82 + 0.14 * rnd(i, 4, 9)).multiplyScalar(1.25),
        });
      }
      inst(shapes[pine ? "pine" : "juniper"], leaf("2.5,4.5", leafMap[pine ? "pine" : "juniper"]), near, true);
      inst(shapes[pine ? "pineMid" : "juniperMid"], leaf("", leafMap[pine ? "pine" : "juniper"]), mid, false);
      inst(shapes[pine ? "pineFar" : "juniperFar"], leaf("", leafMap[pine ? "pine" : "juniper"]), far, false);

      // ground cover beside the track
      const [xa, za] = loc(s.t + 1e-4),
        v0 = hypot(xa - x0, za - z0),
        hx = (xa - x0) / v0,
        hz = (za - z0) / v0,
        off = (x, z) => {
          const u = cl((x - x0) * hx + (z - z0) * hz, -8, 26);
          return hypot(x - x0 - hx * u, z - z0 - hz * u);
        };
      const lit = hx * SUN.z - hz * SUN.x > 0 ? 1 : -1,
        sunny = (x, z) => ((z - z0) * hx - (x - x0) * hz) * lit > 0.6;
      let gr = [],
        sg = [],
        sf = [];
      const rk = [[], []],
        gold = new THREE.Color(pine ? "#b9a566" : "#c8a467"),
        gn_ = new THREE.Color("#9aa58f"),
        cell = 0.27,
        R = 21;
      for (let j = -Math.ceil(50 / cell); j * cell < 50; j++)
        for (let i = -Math.ceil(50 / cell); i * cell < 50; i++) {
          const x = x0 + hx * 9 + (i + rnd(i, j, 2)) * cell,
            z = z0 + hz * 9 + (j + rnd(i, j, 3)) * cell,
            d = off(x, z);
          if (d > R) continue;
          const f = sm(R, R - 6, d),
            h = rnd(i, j, 1),
            pt = gnoise(x * 0.16, z * 0.16) * 0.6 + gnoise(x * 0.55 + 9, z * 0.55) * 0.4,
            v = rnd(i, j, 4);
          if (h < (0.05 + 0.75 * sm(0.36, 0.7, pt)) * (1 - 0.6 * sm(9, R, d)))
            gr.push({
              d,
              x,
              z,
              r: 6.28 * rnd(i, j, 5),
              s: f * (0.4 + 0.75 * v),
              c: tone(x, z)
                .clone()
                .lerp(gold, 0.62)
                .multiplyScalar(0.75 + 0.5 * rnd(i, j, 8)),
            });
          else if (h > 0.982 && d > (sunny(x, z) ? 5.2 : 1.0))
            sg.push({
              d,
              x,
              z,
              r: 6.28 * rnd(i, j, 5),
              s: f * (0.7 + 1.0 * v),
              c: tone(x, z)
                .clone()
                .lerp(gn_, 0.8)
                .multiplyScalar(0.85 + 0.35 * rnd(i, j, 8)),
            });
          else if (h > 0.955 && d > 0.35) {
            const w = f * (0.1 + 1.7 * v * v * v * v * v);
            rk[(i + j) & 1].push({
              d,
              x,
              z,
              r: 6.28 * rnd(i, j, 5),
              s: w,
              dip: 0.03 * w,
              c: tone(x, z)
                .clone()
                .multiplyScalar(1.0 + 0.4 * rnd(i, j, 8)),
            });
          }
        }
      for (let i = 0; i < 1500; i++) {
        const a = rnd(i, 1, 51) * 6.283,
          d = 14 + 130 * sqrt(rnd(i, 2, 51)),
          x = x0 + hx * 9 + cos(a) * d,
          z = z0 + hz * 9 + sin(a) * d;
        if (off(x, z) > 13 && gnoise(x * 0.06, z * 0.06) > 0.42)
          sf.push({
            x,
            z,
            r: a * 9,
            s: 0.8 + 1.2 * rnd(i, 3, 51),
            c: tone(x, z)
              .clone()
              .lerp(gn_, 0.7)
              .multiplyScalar(0.8 + 0.3 * rnd(i, 4, 51)),
          });
      }
      const by = (l, n) => l.sort((a, b) => a.d - b.d).slice(0, n);
      gr = by(gr, 6500);
      sg = by(sg, 260);
      inst(
        shapes.grass,
        leaf(".5,1.3"),
        gr.filter((q) => q.d < 5),
        false,
      );
      inst(
        shapes.tuft,
        leaf(""),
        gr.filter((q) => q.d >= 5),
        false,
      );
      inst(
        shapes.sage,
        leaf("1.2,2.4"),
        sg.filter((q) => q.d < 8),
        true,
      );
      inst(
        shapes.sageMid,
        leaf(""),
        sg.filter((q) => q.d >= 8),
        true,
      );
      inst(shapes.sageFar, leaf(""), sf, false);
      rk.forEach((l, i) =>
        inst(
          shapes["rock" + (i + 1)],
          new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
          by(l, 700),
          true,
        ),
      );
      if (s.name === "highway")
        road(
          grp,
          fence
            .map(([x, z]) => [(x - s.x) * 1000, (z - s.z) * 1000])
            .filter(([x, z]) => Math.abs(x) < h2 + 300 && Math.abs(z) < h2 + 300),
          gy,
        );
      return { ...s, land, wide, mt, gy, grp, e0, loc, near: near.length, far: far.length, grass: gr.length, sage: sg.length };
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
    lens: { body, coat },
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
      if (walking) ph = (ph + dt * mix(1.02 / cos(p) / STRIDE, 0.15, still)) % 1;
      M.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, yaw, p, "YZX")), Z.set(1, 1, 1));
      for (const [m, n] of [
        [body, 1],
        [coat, SH],
      ]) {
        for (let q = 0; q < n; q++) {
          m.setMatrixAt(q, M);
          m.geometry.attributes.anim.setXYZW(q, ph, 0, 1, still);
          m.geometry.attributes.tint.setXYZ(q, 1, 0, n > 1 ? (q + 1) / n : 1);
        }
        m.instanceMatrix.needsUpdate = m.geometry.attributes.anim.needsUpdate = m.geometry.attributes.tint.needsUpdate = true;
      }
      rig.hooves[floor(ph * 48) % 48].forEach(([a, b, c], i) =>
        feet.value[i].set(x + cos(yaw) * a + sin(yaw) * c, b, z - sin(yaw) * a + cos(yaw) * c),
      );
      feet.value[4].set(x, 0, z);
      sun.target.position.set(x, y * k, z);
      sun.position.copy(sun.target.position).addScaledVector(SUN, 75);
      const oy = s.e0 * k;
      cam.position.set((eye.x - s.x) * 1000, eye.y * 1000 - oy, (eye.z - s.z) * 1000);
      P.set((look.x - s.x) * 1000, look.y * 1000 - oy, (look.z - s.z) * 1000);
      const d = cam.position.distanceTo(P);
      cam.near = max(0.25, d * 0.02);
      cam.far = max(9000, d * 4);
      coat.visible = d < 30;
      s.wide.value = sm(1700, 8500, d);
      for (const part of s.grp.children) part.visible = part === s.land || d < 2600;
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
    stats: () => stops.map((s) => [s.name, s.near, s.far, s.grass, s.sage]),
  };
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
  "varying vec3 vW;uniform sampler2D soil;uniform vec3 feet[5];float gh(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}float gn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x),f.y);}\n";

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

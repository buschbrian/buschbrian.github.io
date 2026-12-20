import * as THREE from "three";
import { atmosphere, land } from "./light.js";

// Trace the height of the lake through time against each cell's connection level.
// x and z are horizontal kilometers. The vertical axis spans 35,076 years.
const volume = atmosphere + `
  varying vec3 exitPoint;
  uniform sampler2D history, threshold;
  uniform float timeHeight, cut, level, stride;
  uniform vec2 sizeKm;
  uniform bool section;
  uniform float slice;
  vec2 field(vec2 p) {
    vec4 d = texture2D(threshold, p / sizeKm + .5);
    return vec2(1270. + dot(d.rg, vec2(1305.6,5.1)), dot(d.ba,vec2(19.584,.0765))-3.834);
  }
  float plane(float u) {
    vec2 h = texture2D(history, vec2((clamp(u,0.,1.) * 4095. + .5)/4096.,.5)).rg;
    return 1270. + dot(h,vec2(1305.6,5.1));
  }
  float density(vec3 p) {
    vec2 d = field(p.xz);
    float u = (p.y-d.y)/timeHeight;
    if (u < 0. || u > cut) return -1.;
    return plane(u) - d.x;
  }
  vec3 strata(float t) {
    vec3 c = mix(vec3(.12,.16,.26), vec3(.18,.28,.36), smoothstep(.0,.30,t));
    c = mix(c,vec3(.32,.40,.42),smoothstep(.3,.48,t));
    c = mix(c,vec3(.52,.50,.44),smoothstep(.48,.62,t));
    c = mix(c,vec3(.74,.68,.54),smoothstep(.62,.78,t));
    return mix(c,vec3(.90,.86,.78),smoothstep(.78,1.,t));
  }
  void main() {
    vec3 ray = normalize(exitPoint - cameraPosition);
    vec3 bound = vec3(140., cut*timeHeight + 3., 275.);
    vec3 lo = (vec3(-140.,-1.,-275.) - cameraPosition) / ray;
    vec3 hi = (vec3(bound.xy,section ? slice : bound.z) - cameraPosition) / ray;
    vec3 entry = min(lo,hi), end = max(lo,hi);
    float t = max(0.,max(max(entry.x,entry.y),entry.z));
    float farT = min(min(end.x,end.y),end.z);
    if (farT <= t) discard;
    float first = t;
    bool found = false;
    for (int i=0;i<1152;i++) {
      if (t>farT) break;
      vec3 p = cameraPosition + ray*t;
      vec2 d = field(p.xz);
      float u = (p.y-d.y)/timeHeight;
      if (u >= 0. && u <= cut && plane(u)>=d.x) { found=true; break; }
      t += stride;
    }
    if (!found) discard;
    float a = max(first,t-stride);
    for (int i=0;i<7;i++) {
      float mid = (a+t)*.5;
      if (density(cameraPosition + ray*mid) >= 0.) t=mid;
      else a=mid;
    }
    vec3 p = cameraPosition + ray*t;
    vec2 d = field(p.xz);
    float u = clamp((p.y-d.y)/timeHeight,0.,cut);
    float age = 35000.-35076.*u;
    bool side = section && abs(p.z-slice)<.04;
    bool cap = !side && (cut-u)*timeHeight<.12;
    vec2 q=vec2(.46,0.);
    float dx=field(p.xz+q.xy).x-field(p.xz-q.xy).x;
    float dz=field(p.xz+q.yx).x-field(p.xz-q.yx).x;
    float dh=plane(u-.46/timeHeight)-plane(u+.46/timeHeight);
    vec3 n=normalize(vec3(dx,dh+.0001,dz));
    if (dot(ray,n)>0.) n=-n;
    if (side) n=vec3(0.,0.,1.);
    if (cap) n=vec3(0.,1.,0.);
    vec3 base = strata(u);
    if (abs(n.y)<.76) {
      float line = abs(fract(age*.001+.5)-.5);
      base *= .83+.17*smoothstep(.008,.032,line);
      if (abs(fract(age/5000.+.5)-.5)<.008) base *= .81;
    }
    if (abs(age-18200.)<68.) base=vec3(.63,.305,.165);
    if (cap) base=mix(vec3(.32,.46,.50),vec3(.04,.12,.20),pow(clamp((level-d.x)/320.,0.,1.),.55));
    float shadow=1.;
    for(int i=1;i<=26;i++) {
      vec3 test=p+sun*(float(i*i)*.75)+n*.6;
      if (test.y>bound.y) break;
      if ((!section || test.z<slice) && density(test)>.0) {shadow=.52;break;}
    }
    float ao=mix(.55,1.,smoothstep(0.,4.86,p.y-d.y));
    float light=.12+.40*(.5+.5*n.y)*ao+.70*max(dot(n,sun),0.)*shadow;
    float rim=pow(max(0.,1.-abs(dot(ray,n))),3.);
    vec3 color=base*light+.18*haze*rim;
    if (cap) color+=.55*shadow*pow(max(dot(reflect(ray,n),sun),0.),60.);
    gl_FragColor=vec4(finishLight(aerial(color,ray,t)),1.);
  }
`;

function texture(bytes, width, height, format = THREE.RGBAFormat) {
  const tex = new THREE.DataTexture(bytes, width, height, format);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function sculpture(data, uniforms) {
  const { connection, dem, info } = data;
  const { cols, rows, cell } = info;
  const cells = new Uint8Array(connection.length * 4);
  const curve = new Uint8Array(4096 * 2);
  function pack(bytes, offset, h) {
    const v = Math.round((h - 1270) * 50);
    bytes[offset] = v >> 8;
    bytes[offset + 1] = v & 255;
  }
  // Match the native three-cell box filter without changing probe or area data.
  const field = Float32Array.from(connection, (h,i) => h || Math.min(1613.42, Math.max(1553.92, dem[i] / 10)));
  for (let i = 0; i < connection.length; i++) {
    let h = field[i];
    if (i >= cols + 1 && i < field.length - cols - 1 && i % cols && i % cols < cols - 1) {
      h = (field[i-cols-1] + field[i-cols] + field[i-cols+1] + field[i-1] + h +
        field[i+1] + field[i+cols-1] + field[i+cols] + field[i+cols+1]) / 9;
    }
    pack(cells, 4 * i, connection[i] ? h : Math.max(1553.67, h));
    cells[4 * i + 2] = dem[i] >> 8;
    cells[4 * i + 3] = dem[i] & 255;
  }
  for (let i = 0; i < 4096; i++) pack(curve, i * 2, data.at(35000 - 35076 * i / 4095)[1]);
  Object.assign(uniforms, {
    sizeKm: { value: [cols * cell, rows * cell] },
    threshold: { value: texture(cells, cols, rows) },
    history: { value: texture(curve, 4096, 1, THREE.RGFormat) },
    timeHeight: { value: 378 }, cut: { value: 1 }, stride: { value: .66 },
    section: { value: false }, slice: { value: 0 }
  });
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthTest: false, depthWrite: false,
    vertexShader: `
      varying vec3 exitPoint;
      void main() {
        exitPoint = (modelMatrix*vec4(position,1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(exitPoint,1.);
      }
    `,
    fragmentShader: volume
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(280, 1, 550), material);
  mesh.renderOrder = 3;
  return mesh;
}

export function westTerrain({ info, west, westLight }, uniforms) {
  const [cols, rows, x, y, step] = info.region;
  const bytes = new Uint8Array(west.length * 4);
  for (let i = 0; i < west.length; i++) {
    const h = Math.max(0, west[i]);
    bytes[4*i] = h >> 8;
    bytes[4*i+1] = h & 255;
    bytes[4*i+2] = westLight[i];
    bytes[4*i+3] = Math.min(255, Math.max(0, -west[i] / 20));
  }
  const terrain = texture(bytes, cols, rows);
  terrain.generateMipmaps = true;
  terrain.minFilter = THREE.LinearMipmapLinearFilter;
  terrain.anisotropy = 4;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, terrain: { value: terrain }, extent: { value: [cols * step, rows * step] } },
    vertexShader: `
      varying vec2 st;
      varying vec3 world;
      uniform sampler2D terrain;
      void main() {
        st=vec2(uv.x,1.-uv.y);
        float h=dot(texture2D(terrain,st).rg,vec2(65280.,255.));
        world=(modelMatrix*vec4(position.x,(h-1278.)*.003,-position.y,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }
    `,
    fragmentShader: land + `
      varying vec2 st;
      uniform sampler2D terrain;
      uniform vec2 extent;
      void main() {
        vec4 d=texture2D(terrain,st);
        float h=dot(d.rg,vec2(65280.,255.));
        vec3 ray=normalize(world-cameraPosition);
        vec3 c=landColor(h)*d.b*1.275*shadeOnLand();
        if(h<1.) c=mix(vec3(.14,.19,.25),vec3(.06,.09,.14),min(1.,d.a*1.7));
        vec2 margin=min(st,1.-st)*extent;
        float fade=smoothstep(0.,189.,min(margin.x,margin.y));
        c=mix(sky(ray),aerial(c,ray,length(world-cameraPosition)),fade);
        gl_FragColor=vec4(finishLight(c),1.);
      }
    `,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(cols * step, rows * step, 752, 705), material);
  mesh.position.set(x + cols * step / 2 - info.west - info.cols * info.cell / 2, 0,
    info.north - info.rows * info.cell / 2 - y + rows * step / 2);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

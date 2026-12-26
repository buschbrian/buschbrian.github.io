// Two custom layers for the ArcGIS map. "land" draws the relief and the areas with the relief in their color.
// "life" draws the edge of the selected time, the drives and the residents above the roads.
import { STEPS } from "./rings.js";

const INK = 0.7;
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

const PLACE = `
  uniform vec4 u_view;    // screen position of the center, center in map units is u_center
  uniform vec2 u_center, u_size;
  vec2 screen(vec2 p) { return u_view.xy + (p - u_center) * vec2(u_view.z, -u_view.z); }
  vec4 clip(vec2 s) { return vec4(s.x / u_size.x * 2.0 - 1.0, 1.0 - s.y / u_size.y * 2.0, 0.0, 1.0); }`;

// How much of the picture to show: 0 past the end of the elevation data, 1 well inside it. The west end is a meridian,
// which slants in this projection.
const EDGE = `
  float shown(vec2 uv) {
    float west = uv.x - 0.066 - 0.139 * uv.y;
    return smoothstep(0.0, 0.1, west) * smoothstep(0.0, 0.1, 1.0 - uv.x) * smoothstep(0.0, 0.1, uv.y) * smoothstep(0.0, 0.1, 1.0 - uv.y);
  }`;

const LAND_VERTEX = `#version 300 es
  precision highp float;
  in vec2 a_pos;
  uniform vec4 u_relief;   // xmin, ymax, 1 / width, 1 / height
  out vec2 v_uv;
  ${PLACE}
  void main() {
    v_uv = vec2(a_pos.x - u_relief.x, u_relief.y - a_pos.y) * u_relief.zw;
    gl_Position = clip(screen(a_pos));
  }`;

const LAND_FRAGMENT = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  uniform sampler2D u_tex;
  uniform vec4 u_color;
  uniform vec3 u_back;
  uniform float u_depth, u_ink;
  out vec4 color;
  ${EDGE}
  void main() {
    // The hillshade is centered on middle gray: slopes in shadow darken the color, lit slopes add light to it.
    float s = (texture(u_tex, v_uv).r - 0.5) * 2.0;
    vec3 base = u_color.rgb * u_ink;
    vec3 c = base * (1.0 + u_depth * min(s, 0.0)) + (base * 0.8 + 0.2) * max(s, 0.0) * 0.9;
    color = vec4(mix(u_back, c, shown(v_uv)) * u_color.a, u_color.a);
  }`;

const FADE_FRAGMENT = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  uniform vec3 u_back;
  out vec4 color;
  ${EDGE}
  void main() {
    float a = 1.0 - shown(v_uv);
    color = vec4(u_back * a, a);
  }`;

const LINE_VERTEX = `#version 300 es
  precision highp float;
  in vec2 a_corner, a_a, a_b, a_oa, a_ob, a_len;
  uniform float u_width;
  flat out vec2 v_a, v_b;
  out vec2 v_p;
  flat out vec2 v_len;
  ${PLACE}
  void main() {
    vec2 a = screen(a_a) + a_oa, b = screen(a_b) + a_ob;
    vec2 d = b - a;
    float l = length(d);
    d = l > 0.001 ? d / l : vec2(1.0, 0.0);
    float h = u_width * 0.5 + 1.0;
    vec2 p = (a_corner.x < 0.0 ? a : b) + d * a_corner.x * h + vec2(-d.y, d.x) * a_corner.y * h;
    v_a = a; v_b = b; v_p = p; v_len = a_len;
    gl_Position = clip(p);
  }`;

const LINE_FRAGMENT = `#version 300 es
  precision highp float;
  flat in vec2 v_a, v_b;
  in vec2 v_p;
  flat in vec2 v_len;
  uniform vec4 u_color;
  uniform float u_width, u_aa, u_cut, u_dash, u_light, u_per;
  out vec4 color;
  void main() {
    vec2 ab = v_b - v_a, ap = v_p - v_a;
    float t = clamp(dot(ap, ab) / max(dot(ab, ab), 0.0001), 0.0, 1.0);
    float along = mix(v_len.x, v_len.y, t);
    if (along > u_cut) discard;
    if (u_dash > 0.0 && mod(along * u_per, u_dash) > u_dash * 0.5) discard;
    float a = 1.0 - smoothstep(u_width * 0.5 - u_aa, u_width * 0.5 + u_aa, length(ap - ab * t));
    float glow = u_light < 0.0 ? 0.0 : exp(-pow((along - u_light) * u_per / 26.0, 2.0));
    a *= u_color.a;
    color = vec4(mix(u_color.rgb, vec3(1.0), glow * 0.85) * a, a);
  }`;

const DOT_VERTEX = `#version 300 es
  precision highp float;
  in vec2 a_pos;
  in float a_step;
  uniform float u_clock, u_radius, u_ratio;
  out float v_lit, v_new, v_r;
  ${PLACE}
  void main() {
    v_lit = clamp(u_clock - a_step + 1.0, 0.0, 1.0);
    // Residents who came into reach in the last step stay brighter and larger than the rest.
    v_new = v_lit * clamp(1.0 - (u_clock - a_step), 0.0, 1.0);
    v_r = u_radius * (0.8 + 0.2 * v_lit + 0.35 * v_new);
    gl_Position = clip(screen(a_pos));
    gl_PointSize = (v_r * 2.0 + 2.0) * u_ratio;
  }`;

const DOT_FRAGMENT = `#version 300 es
  precision highp float;
  in float v_lit, v_new, v_r;
  uniform float u_ratio, u_dim;
  out vec4 color;
  void main() {
    float d = length(gl_PointCoord - 0.5) * (v_r * 2.0 + 2.0);
    float core = 1.0 - smoothstep(v_r - 0.6, v_r + 0.3, d);
    float rim = (1.0 - smoothstep(v_r, v_r + 1.0, d)) * 0.35 * v_lit * smoothstep(1.4, 2.4, v_r);   // only once the lights stand apart
    vec3 c = mix(vec3(0.72, 0.79, 0.88), mix(vec3(1.0, 0.95, 0.82), vec3(1.0), v_new), v_lit);
    float a = core * mix(0.42, mix(0.86, 1.0, v_new), v_lit) * u_dim;
    float dark = rim * (1.0 - a) * u_dim;
    color = vec4(c * a, a + dark);
  }`;

function program(gl, vertex, fragment) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  const u = {}, a = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(p, i);
    u[name] = gl.getUniformLocation(p, name);
  }
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) {
    const { name } = gl.getActiveAttrib(p, i);
    a[name] = gl.getAttribLocation(p, name);
  }
  return { p, u, a };
}

const buffer = (gl, target, data, usage) => {
  const b = gl.createBuffer();
  gl.bindBuffer(target, b);
  gl.bufferData(target, data, usage ?? gl.STATIC_DRAW);
  return b;
};

// Every edge of every area as one list of line pieces, with the range of each area.
function edgesOf(areas) {
  const total = areas.reduce((n, a) => n + a.rings.reduce((m, g) => m + g.length / 2 - 1, 0), 0);
  const data = new Float32Array(total * 4), range = new Map();
  let n = 0;
  for (const a of areas) {
    const start = n;
    for (const g of a.rings) for (let i = 0; i + 3 < g.length; i += 2) data.set([g[i], g[i + 1], g[i + 2], g[i + 3]], 4 * n++);
    range.set(a.step * 10 + a.key, [start, n - start]);
  }
  return { data, range };
}

export function createLayers({ BaseLayerViewGL2D, Layer, Polygon, spatialReference, rings, relief, picture, ramp, back, border }) {
  // What to draw. The page changes this and calls redraw().
  const show = {
    clock: 0,          // steps of 15 minutes, with a fraction while the time moves
    count: 5, park: -1,
    parkRamp: [],      // 20 colors, for one park
    front: "#fff2c2",
    dots: null,
    drives: [],        // [{ color, bright, dash, cut, light, points, slot }]; cut and light are shares of the drive
    drivesVersion: 0,
  };
  const views = {};
  const edges = { counts: edgesOf(rings.counts), parks: edgesOf(rings.parks) };

  const setup = gl => {
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.colorMask(true, true, true, true);
  };
  const place = (gl, u, state) => {
    const [cx, cy] = state.center, o = state.toScreen([0, 0], cx, cy);
    gl.uniform4f(u.u_view, o[0] / state.pixelRatio, o[1] / state.pixelRatio, 1 / state.resolution, 0);
    gl.uniform2f(u.u_center, cx, cy);
    gl.uniform2f(u.u_size, state.size[0], state.size[1]);
  };
  const lines = (gl, tool, { width, color, alpha = 1, ratio, cut = 2, dash = 0, light = -1, per = 1 }) => {
    gl.uniform1f(tool.u.u_width, width);
    gl.uniform4f(tool.u.u_color, ...rgb(color), alpha);
    gl.uniform1f(tool.u.u_aa, 0.65 / Math.max(1, ratio));
    gl.uniform1f(tool.u.u_cut, cut);
    gl.uniform1f(tool.u.u_dash, dash);
    gl.uniform1f(tool.u.u_light, light);
    gl.uniform1f(tool.u.u_per, per);
  };
  // One draw call for a range of pieces. Without extra columns, offsets and lengths are zero.
  const pieces = (gl, tool, corner, source, start, count, stride = 16) => {
    const { a } = tool;
    const column = (name, size, offset) => {
      if (a[name] === undefined) return;
      if (offset === null) {
        gl.disableVertexAttribArray(a[name]);
        gl.vertexAttrib2f(a[name], 0, 0);
        return;
      }
      gl.enableVertexAttribArray(a[name]);
      gl.vertexAttribPointer(a[name], size, gl.FLOAT, false, stride, start * stride + offset);
      gl.vertexAttribDivisor(a[name], 1);
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, corner);
    gl.enableVertexAttribArray(a.a_corner);
    gl.vertexAttribPointer(a.a_corner, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(a.a_corner, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, source);
    column("a_a", 2, 0);
    column("a_b", 2, 8);
    const extra = stride > 16;
    column("a_oa", 2, extra ? 16 : null);
    column("a_ob", 2, extra ? 24 : null);
    column("a_len", 2, extra ? 32 : null);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  };
  const corners = gl => buffer(gl, gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));

  const LandView = BaseLayerViewGL2D.createSubclass({
    attach() {
      const gl = this.context;
      this.fill = program(gl, LAND_VERTEX, LAND_FRAGMENT);
      this.line = program(gl, LINE_VERTEX, LINE_FRAGMENT);
      this.vao = gl.createVertexArray();
      this.corner = corners(gl);
      this.meshes = {};
      this.edge = { counts: buffer(gl, gl.ARRAY_BUFFER, edges.counts.data), parks: buffer(gl, gl.ARRAY_BUFFER, edges.parks.data) };
      const { xmin, ymin, xmax, ymax } = relief;
      this.ground = buffer(gl, gl.ARRAY_BUFFER, new Float32Array([xmin, ymin, xmax, ymin, xmin, ymax, xmax, ymax]));
      this.tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, picture);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      views.land = this;
      this.build("counts").then(() => this.build("parks"));
      this.cover();
    },
    // The SDK cuts each area into triangles. All of them share one pair of buffers.
    async build(name) {
      const parts = await Promise.all(rings[name].map(a => this.tessellatePolygon(new Polygon({
        rings: a.rings.map(g => Array.from({ length: g.length / 2 }, (_, i) => [g[2 * i], g[2 * i + 1]])), spatialReference,
      }))));
      const vertices = new Float32Array(2 * parts.reduce((n, m) => n + m.vertices.length, 0));
      const indices = new Uint32Array(parts.reduce((n, m) => n + m.indices.length, 0)), range = new Map();
      let v = 0, n = 0;
      parts.forEach((m, i) => {
        const a = rings[name][i], base = v;
        range.set(a.step * 10 + a.key, [n, m.indices.length]);
        for (const p of m.vertices) { vertices[2 * v] = p.x; vertices[2 * v + 1] = p.y; v++; }
        for (const j of m.indices) indices[n++] = base + j;
      });
      this.meshes[name] = { vertices, indices, range };
      this.requestRender();
    },
    // Everything outside Utah, drawn a little darker: the shares and the residents are Utah's.
    async cover() {
      const { xmin, ymin, xmax, ymax } = relief;
      const turn = border.reduce((n, p, i) => n + p[0] * border[(i + 1) % border.length][1] - p[1] * border[(i + 1) % border.length][0], 0);
      const hole = turn > 0 ? border : border.toReversed();   // a hole runs counterclockwise
      const m = await this.tessellatePolygon(new Polygon({ rings: [[[xmin, ymin], [xmin, ymax], [xmax, ymax], [xmax, ymin], [xmin, ymin]], hole], spatialReference }));
      this.veil = { vertices: new Float32Array(m.vertices.flatMap(p => [p.x, p.y])), indices: new Uint32Array(m.indices) };
      this.requestRender();
    },
    render({ state }) {
      const gl = this.context, ratio = state.pixelRatio, { fill, line } = this;
      gl.bindVertexArray(this.vao);
      setup(gl);
      gl.useProgram(fill.p);
      place(gl, fill.u, state);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniform1i(fill.u.u_tex, 0);
      gl.uniform4f(fill.u.u_relief, relief.xmin, relief.ymax, 1 / (relief.xmax - relief.xmin), 1 / (relief.ymax - relief.ymin));
      gl.uniform3f(fill.u.u_back, ...rgb(back));
      gl.uniform1f(fill.u.u_depth, 0.95);
      const position = source => {
        gl.bindBuffer(gl.ARRAY_BUFFER, source);
        gl.enableVertexAttribArray(fill.a.a_pos);
        gl.vertexAttribPointer(fill.a.a_pos, 2, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(fill.a.a_pos, 0);
      };
      position(this.ground);
      gl.uniform1f(fill.u.u_ink, 1);
      gl.uniform4f(fill.u.u_color, ...rgb("#262c37"), 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      const one = show.park >= 0, name = one ? "parks" : "counts", mesh = this.meshes[name];
      if (!mesh) return gl.bindVertexArray(null);
      if (!mesh.vbo) {
        mesh.vbo = buffer(gl, gl.ARRAY_BUFFER, mesh.vertices);
        mesh.ibo = buffer(gl, gl.ELEMENT_ARRAY_BUFFER, mesh.indices);
        mesh.vertices = mesh.indices = null;
      }
      const s = Math.floor(show.clock + 1e-6), part = show.clock - s > 1e-3 ? show.clock - s : 0;
      // Which areas to draw, from the bottom up: [step, key, color, opacity].
      const stack = [];
      if (one) {
        if (part && s < STEPS) stack.push([s + 1, show.park, show.parkRamp[s], part]);
        for (let i = s; i > 0; i--) stack.push([i, show.park, show.parkRamp[i - 1], 1]);
      } else {
        for (let k = 1; k <= 5; k++) stack.push([s, k, ramp[k - 1], 1]);
        if (part) for (let k = 1; k <= 5; k++) stack.push([s + 1, k, ramp[k - 1], part]);
      }
      position(mesh.vbo);
      gl.uniform1f(fill.u.u_ink, INK);   // a little darker than the key, so that lines and lights stand out
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
      for (const [step, key, color, alpha] of stack) {
        const r = mesh.range.get(step * 10 + key);
        if (!r) continue;
        gl.uniform4f(fill.u.u_color, ...rgb(color), alpha);
        gl.drawElements(gl.TRIANGLES, r[1], gl.UNSIGNED_INT, 4 * r[0]);
      }
      const veil = () => {
        if (!this.veil) return;
        this.veil.vbo ??= buffer(gl, gl.ARRAY_BUFFER, this.veil.vertices);
        this.veil.ibo ??= buffer(gl, gl.ELEMENT_ARRAY_BUFFER, this.veil.indices);
        gl.useProgram(fill.p);
        position(this.veil.vbo);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.veil.ibo);
        gl.uniform1f(fill.u.u_ink, 1);
        gl.uniform4f(fill.u.u_color, ...rgb(back), 0.38);
        gl.drawElements(gl.TRIANGLES, this.veil.indices.length, gl.UNSIGNED_INT, 0);
        gl.disableVertexAttribArray(fill.a.a_pos);
      };
      gl.disableVertexAttribArray(fill.a.a_pos);

      // A thin line on each edge gives it a smooth, readable step.
      gl.useProgram(line.p);
      place(gl, line.u, state);
      for (const [step, key, color, alpha] of stack) {
        const r = edges[name].range.get(step * 10 + key);
        if (!r) continue;
        const hour = one && step % 4 === 0, far = Math.min(1, 700 / state.resolution);   // quieter when zoomed out
        lines(gl, line, { width: hour ? 1.6 : 1, color: one ? "#0b0e13" : color, alpha: alpha * (one ? (hour ? 0.6 : 0.22) * far * far : 0.75), ratio });
        pieces(gl, line, this.corner, this.edge[name], r[0], r[1]);
      }
      for (const i of Object.values(line.a)) { gl.vertexAttribDivisor(i, 0); gl.disableVertexAttribArray(i); }
      veil();
      gl.bindVertexArray(null);
    },
    detach() {},
  });

  const LifeView = BaseLayerViewGL2D.createSubclass({
    attach() {
      const gl = this.context;
      this.line = program(gl, LINE_VERTEX, LINE_FRAGMENT);
      this.dot = program(gl, DOT_VERTEX, DOT_FRAGMENT);
      this.fade = program(gl, LAND_VERTEX, FADE_FRAGMENT);
      const { xmin, ymin, xmax, ymax } = relief, far = 2e6;
      this.around = buffer(gl, gl.ARRAY_BUFFER, new Float32Array([xmin - far, ymin - far, xmax + far, ymin - far, xmin - far, ymax + far, xmax + far, ymax + far]));
      this.vao = gl.createVertexArray();
      this.corner = corners(gl);
      this.edge = { counts: buffer(gl, gl.ARRAY_BUFFER, edges.counts.data), parks: buffer(gl, gl.ARRAY_BUFFER, edges.parks.data) };
      this.strand = gl.createBuffer();
      views.life = this;
    },
    render({ state }) {
      const gl = this.context, ratio = state.pixelRatio, { line, dot, fade } = this;
      gl.bindVertexArray(this.vao);
      setup(gl);

      // The roads run past the end of the relief, so they fade out with it.
      gl.useProgram(fade.p);
      place(gl, fade.u, state);
      gl.uniform4f(fade.u.u_relief, relief.xmin, relief.ymax, 1 / (relief.xmax - relief.xmin), 1 / (relief.ymax - relief.ymin));
      gl.uniform3f(fade.u.u_back, ...rgb(back));
      gl.bindBuffer(gl.ARRAY_BUFFER, this.around);
      gl.enableVertexAttribArray(fade.a.a_pos);
      gl.vertexAttribPointer(fade.a.a_pos, 2, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(fade.a.a_pos, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disableVertexAttribArray(fade.a.a_pos);

      gl.useProgram(line.p);
      place(gl, line.u, state);

      const one = show.park >= 0, name = one ? "parks" : "counts", key = one ? show.park : show.count;
      const s = Math.floor(show.clock + 1e-6), part = show.clock - s > 1e-3 ? show.clock - s : 0;
      const front = [[s, part ? 1 - part : 1], [s + 1, part]].map(([step, alpha]) => [edges[name].range.get(step * 10 + key), alpha]);
      for (const [width, color, strength] of [[5, "#0b0e13", 0.4], [2, show.front, 1]]) {
        for (const [r, alpha] of front) {
          if (!r || !alpha) continue;
          lines(gl, line, { width, color, alpha: alpha * strength, ratio });
          pieces(gl, line, this.corner, this.edge[name], r[0], r[1]);
        }
      }

      if (show.dots) {
        const { dots } = show;
        if (!dots.vbo) dots.vbo = buffer(gl, gl.ARRAY_BUFFER, dots.data);
        gl.useProgram(dot.p);
        place(gl, dot.u, state);
        gl.uniform1f(dot.u.u_clock, show.clock);
        gl.uniform1f(dot.u.u_radius, Math.min(2.3, Math.max(0.8, 0.95 * Math.pow(650 / state.resolution, 0.45))));
        gl.uniform1f(dot.u.u_ratio, ratio);
        gl.uniform1f(dot.u.u_dim, Math.min(1, Math.max(0.6, state.resolution / 450)));   // softer close up, under the names
        gl.bindBuffer(gl.ARRAY_BUFFER, dots.vbo);
        for (const i of Object.values(line.a)) gl.disableVertexAttribArray(i);
        gl.enableVertexAttribArray(dot.a.a_pos);
        gl.vertexAttribPointer(dot.a.a_pos, 2, gl.FLOAT, false, dots.stride, 0);
        gl.vertexAttribDivisor(dot.a.a_pos, 0);
        gl.enableVertexAttribArray(dot.a.a_step);
        gl.vertexAttribPointer(dot.a.a_step, 1, gl.UNSIGNED_BYTE, false, dots.stride, 8 + (one ? 5 + show.park : show.count - 1));
        gl.vertexAttribDivisor(dot.a.a_step, 0);
        gl.drawArrays(gl.POINTS, 0, dots.n);
        gl.disableVertexAttribArray(dot.a.a_pos);
        gl.disableVertexAttribArray(dot.a.a_step);
        gl.useProgram(line.p);
      }

      if (show.drives.length) this.drives(gl, state, ratio);
      gl.bindVertexArray(null);
    },
    // The five drives share most of the way, so each has its own side of the road, like strands in a cable.
    drives(gl, state, ratio) {
      const { line } = this, { resolution } = state;
      if (this.built !== show.drivesVersion || Math.abs(this.builtAt / resolution - 1) > 0.02) {
        this.built = show.drivesVersion;
        this.builtAt = resolution;
        const gap = 2.7, all = [];
        this.ranges = show.drives.map(d => {
          const start = all.length / 10, off = (d.slot - (show.drives.length - 1) / 2) * gap;
          all.push(...strand(d.points, off, resolution));
          let total = 0;
          for (let i = start * 10; i < all.length; i += 10) total = all[i + 9];
          for (let i = start * 10; i < all.length; i += 10) { all[i + 8] /= total; all[i + 9] /= total; }
          return [start, all.length / 10 - start, total];
        });
        gl.bindBuffer(gl.ARRAY_BUFFER, this.strand);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(all), gl.DYNAMIC_DRAW);
      }
      const order = show.drives.map((d, i) => [d, this.ranges[i]]).sort((a, b) => a[0].bright - b[0].bright);
      for (const casing of [true, false]) {
        for (const [d, r] of order) {
          if (!r[1]) continue;
          const width = d.dash ? 1.6 : 2;
          lines(gl, line, casing
            ? { width: width + 2.6, color: "#0b0e13", alpha: d.dash ? 0.4 : d.bright ? 0.75 : 0.35, ratio, cut: d.cut }
            : { width, color: d.color, alpha: d.bright ? 1 : 0.42, ratio, cut: d.cut, dash: d.dash, light: d.bright ? d.light : -1, per: r[2] / resolution });
          pieces(gl, line, this.corner, this.strand, r[0], r[1], 40);
        }
      }
    },
    detach() {},
  });

  const layer = (View, title, copyright) => new (Layer.createSubclass({
    createLayerView(view) { return new View({ view, layer: this }); },
  }))({ title, copyright });

  return {
    show, views, layer,
    land: layer(LandView, "Drive-time areas on relief", "Drive times: ArcGIS Online Service Area (Esri), solved 2026-11-05 | USGS 3DEP"),
    life: layer(LifeView, "Drives and residents", "U.S. Census Bureau"),
    redraw() { views.land?.requestRender(); views.life?.requestRender(); },
  };
}

// One drive as line pieces [ax, ay, bx, by, offset a, offset b, length at a, length at b], moved `off` pixels to the right.
function strand(points, off, resolution) {
  const p = simplify(points, resolution * 0.9), n = p.length, out = [];
  if (n < 2) return out;
  const normal = i => {
    const dx = p[i + 1][0] - p[i][0], dy = p[i + 1][1] - p[i][1], l = Math.hypot(dx, dy) || 1;
    return [dy / l, dx / l];   // screen y runs down
  };
  const offsets = p.map((_, i) => {
    const a = normal(Math.max(0, i - 1)), b = normal(Math.min(n - 2, i));
    let x = a[0] + b[0], y = a[1] + b[1];
    const l = Math.hypot(x, y);
    if (l < 0.2) return [a[0] * off, a[1] * off];
    x /= l; y /= l;
    const miter = Math.min(1.4, 1 / Math.max(0.2, x * a[0] + y * a[1]));
    return [x * off * miter, y * off * miter];
  });
  let length = 0;
  for (let i = 0; i + 1 < n; i++) {
    const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
    out.push(...p[i], ...p[i + 1], ...offsets[i], ...offsets[i + 1], length, length + l);
    length += l;
  }
  return out;
}

function simplify(p, tolerance) {
  const keep = new Uint8Array(p.length), work = [[0, p.length - 1]];
  keep[0] = keep[p.length - 1] = 1;
  while (work.length) {
    const [a, b] = work.pop(), dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1], l = Math.hypot(dx, dy);
    let far = tolerance, at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = p[i][0] - p[a][0], y = p[i][1] - p[a][1];
      const d = l ? Math.abs(x * dy - y * dx) / l : Math.hypot(x, y);
      if (d > far) { far = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; work.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

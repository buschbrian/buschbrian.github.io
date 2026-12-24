// Heights and distances are in meters. x is east, y is up and z is south.
export const groundVertex = `
attribute float aHeight;
uniform vec4 uTile;
varying vec2 vUv;
varying vec3 vSpot;
void main() {
  vUv = position.xy;
  vSpot = vec3(uTile.x + position.x * uTile.z, aHeight - position.z * uTile.w, -uTile.y + position.y * uTile.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(vSpot, 1.0);
}`;

const SLOPE = `
vec3 slopeColor(float s) {
  vec3 c = vec3(.93, .93, .90);
  c = mix(c, vec3(.98, .88, .55), smoothstep(8.0, 14.0, s));
  c = mix(c, vec3(.96, .67, .30), smoothstep(18.0, 24.0, s));
  c = mix(c, vec3(.85, .36, .22), smoothstep(27.0, 32.0, s));
  c = mix(c, vec3(.55, .14, .30), smoothstep(35.0, 41.0, s));
  return mix(c, vec3(.22, .07, .25), smoothstep(45.0, 55.0, s));
}`;

export const groundFragment = `
precision highp float;
uniform sampler2D uLean, uPhoto;
uniform float uHasPhoto, uLook, uContour, uFar;
uniform vec3 uSun, uSky;
uniform vec4 uFocus;
varying vec2 vUv;
varying vec3 vSpot;
${SLOPE}
float contour(float step, float width) {
  float h = vSpot.y / step, d = abs(fract(h - .5) - .5) / max(fwidth(h), 1e-5);
  return (1.0 - smoothstep(width - .5, width + .5, d)) * (1.0 - smoothstep(.12, .3, fwidth(h)));
}
void main() {
  vec2 e = texture2D(uLean, vUv).rg * 2.0 - 1.0;
  vec2 g = sign(e) * e * e * 4.0;
  vec3 n = normalize(vec3(-g.x, 1.0, g.y));
  float steep = degrees(atan(length(g)));
  float sun = dot(n, uSun), light = clamp(sun * .5 + .5, 0.0, 1.0);
  vec3 photo = texture2D(uPhoto, vUv).rgb;
  float bright = dot(photo, vec3(.3, .59, .11));

  // Snow lies on everything but trees and the steepest rock. Trees are the dark parts of the photo.
  // Some photos were taken in winter: there a tree is only darker than the snow around it.
  vec3 around = textureLod(uPhoto, vUv, 5.0).rgb, wider = textureLod(uPhoto, vUv, 7.0).rgb;
  float dull = dot(around, vec3(.3, .59, .11)), white = smoothstep(.42, .56, dot(wider, vec3(.3, .59, .11))) * smoothstep(-.02, .04, wider.b - wider.r);
  float tree = mix(smoothstep(.36, .20, bright), max(smoothstep(-.01, -.10, bright - dull), smoothstep(.50, .36, bright)), white);
  tree *= uHasPhoto * (1.0 - smoothstep(46.0, 56.0, steep));
  vec3 snow = mix(vec3(.43, .51, .71), vec3(1.0, .985, .95), smoothstep(.42, .96, light));
  vec3 pine = mix(vec3(.13, .20, .21), vec3(.30, .39, .36), smoothstep(.08, .30, mix(bright, bright * .4, white))) * (.62 + .5 * light);
  vec3 rock = mix(vec3(.36, .35, .39), vec3(.62, .58, .55), light);
  vec3 winter = mix(snow, rock, smoothstep(46.0, 58.0, steep) * .85);
  winter = mix(winter, pine, tree * .85);

  vec3 summer = mix(vec3(.6), photo, uHasPhoto) * (.72 + .42 * light);
  vec3 slope = slopeColor(steep) * (.62 + .42 * light);
  // North blue, east green, south gold, west red.
  float way = atan(-g.x, -g.y);
  vec4 toward = max(vec4(cos(way), sin(way), -cos(way), -sin(way)), 0.0);
  toward *= toward;
  vec3 facing = vec3(.42, .60, .86) * toward.x + vec3(.55, .78, .58) * toward.y + vec3(.98, .82, .42) * toward.z + vec3(.88, .52, .47) * toward.w;
  facing = mix(vec3(.93), facing, smoothstep(3.0, 12.0, steep)) * (.66 + .40 * light);
  vec3 color = uLook < .5 ? winter : uLook < 1.5 ? summer : uLook < 2.5 ? slope : facing;

  float near = distance(vSpot, cameraPosition);
  float line = max(contour(50.0, .9) * .5, contour(10.0, .6) * .28 * (1.0 - smoothstep(1200.0, 2600.0, near)));
  color = mix(color, uLook > .5 && uLook < 1.5 ? vec3(1.0) : vec3(.30, .36, .52), line * uContour);
  // Away from the resort the land fades, so the runs stay the subject.
  float away = smoothstep(uFocus.z, uFocus.w, distance(vSpot.xz, uFocus.xy));
  color = mix(color, mix(uSky, color, .55), away * .7);
  color = mix(color, uSky, smoothstep(uFar * .35, uFar, near));
  gl_FragColor = vec4(color, 1.0);
}`;

// One flat quad for each piece of a line. Sizes are in pixels, but never thinner on the ground than uGround meters.
export const lineVertex = `
attribute vec3 aFrom, aTo;
attribute vec4 aFromLook, aToLook;
attribute vec2 aRun;
uniform vec2 uSize;
uniform float uWidth, uGround, uLift, uPick, uHover, uPad;
varying vec4 vLook;
varying float vAcross, vDist, vPicked;
varying vec2 vRun;
void main() {
  vec4 a = viewMatrix * vec4(aFrom, 1.0), b = viewMatrix * vec4(aTo, 1.0);
  // Moving a point toward the eye keeps its place on the screen and lifts it off the ground.
  a.xyz *= 1.0 - uLift / max(length(a.xyz), uLift * 2.0) - .004;
  b.xyz *= 1.0 - uLift / max(length(b.xyz), uLift * 2.0) - .004;
  float near = -.5;
  if (a.z > near && b.z > near) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (a.z > near) a.xyz = mix(b.xyz, a.xyz, (near - b.z) / (a.z - b.z));
  if (b.z > near) b.xyz = mix(a.xyz, b.xyz, (near - a.z) / (b.z - a.z));
  vec4 pa = projectionMatrix * a, pb = projectionMatrix * b;
  vec2 sa = pa.xy / pa.w * uSize, sb = pb.xy / pb.w * uSize, along = sb - sa;
  along = length(along) > 1e-4 ? normalize(along) : vec2(1.0, 0.0);
  vec4 p = position.x < .5 ? pa : pb;
  vPicked = abs(aRun.x - uPick) < .5 ? 1.0 : abs(aRun.x - uHover) < .5 ? .6 : 0.0;
  float wide = max(uWidth, uGround * projectionMatrix[1][1] * uSize.y / p.w) * aRun.y * (1.0 + vPicked * .7) + uPad;
  vec2 off = vec2(-along.y, along.x) * position.y * wide + along * (position.x * 2.0 - 1.0) * wide * .5;
  p.xy += off / uSize * p.w;
  gl_Position = p;
  vLook = mix(aFromLook, aToLook, position.x);
  vAcross = position.y;
  vDist = length(mix(a.xyz, b.xyz, position.x));
  vRun = aRun;
}`;

export const lineFragment = `
precision highp float;
uniform float uFade, uFar, uTime, uDash, uPick, uDim;
uniform vec4 uCase;
uniform vec3 uSky;
varying vec4 vLook;
varying float vAcross, vDist, vPicked;
varying vec2 vRun;
void main() {
  float edge = 1.0 - smoothstep(.72, 1.0, abs(vAcross));
  float alpha = edge * uFade;
  vec3 color = vLook.rgb;
  // vLook.a is the distance along a fall line. It carries a slow pulse downhill.
  if (uDash > .5) alpha *= .55 + .45 * smoothstep(.0, .5, fract(vLook.a / 90.0 - uTime * .35));
  color = mix(color, uCase.rgb, uCase.a);
  // The other runs turn pale, not clear, so that the joints of a line do not show.
  if (uPick > -.5 && vPicked < .5) color = mix(vec3(.95, .96, .98), color, uDim);
  color = mix(color, uSky, smoothstep(uFar * .35, uFar, vDist) * .8);
  if (alpha < .01) discard;
  gl_FragColor = vec4(color, alpha);
}`;

const PROJECT = /* glsl */ `
precision highp float;
uniform vec2 uCentre; uniform float uRadius; uniform float uMorph; uniform vec2 uScreen; uniform vec2 uShift;
const float PI = 3.141592653589793;
vec2 equalEarth(float l, float p) {
  float t = asin(.8660254 * sin(p)), t2 = t * t, t6 = t2 * t2 * t2;
  return vec2(l * cos(t) / (.8660254 * (1.340264 - .243318 * t2 + t6 * (.006251 + .034164 * t2))), t * (1.340264 - .081106 * t2 + t6 * (.000893 + .003796 * t2)));
}
float relative(float lon) { return mod(lon - uCentre.x + PI, 2. * PI) - PI; }
// xy in pixels from the canvas centre, z above zero when it faces the reader
vec3 place(float l, float p, float h) {
  float z = sin(uCentre.y) * sin(p) + cos(uCentre.y) * cos(p) * cos(l);
  vec2 s = vec2(cos(p) * sin(l), cos(uCentre.y) * sin(p) - sin(uCentre.y) * cos(p) * cos(l)) * (1. + h);
  float front = z > 0. ? z : (h > 0. && dot(s, s) > 1. ? .01 : z);
  vec2 e = equalEarth(l, p) - vec2(0., equalEarth(0., uCentre.y).y);
  return vec3(mix(s, e, uMorph) * uRadius + uShift, mix(front, 1., uMorph));
}
vec4 screen(vec3 p) { return p.z < 0. ? vec4(2., 2., 2., 1.) : vec4(p.xy / uScreen * 2., 0., 1.); }
vec3 unit(vec2 q) { return vec3(cos(q.y) * cos(q.x), cos(q.y) * sin(q.x), sin(q.y)); }
`;
const WAVE = /* glsl */ `
uniform vec3 uQuake; uniform vec4 uFront; uniform float uPower;
// uFront: P front, S front, core P front in radians (negative when absent), and strength 0..1
float ring(float d, float at, float w) { return at < 0. ? 0. : exp(-(d - at) * (d - at) / (w * w)); }
vec2 waves(float d) {
  float p = ring(d, uFront.x, .010) + ring(d, uFront.z, .02) * .6;
  float s = ring(d, uFront.y, .016);
  float tail = uFront.y > d && uFront.y > 0. ? exp(-(uFront.y - d) * 9.) * (.5 + .5 * sin((uFront.y - d) * 190.)) * .4 : 0.;
  return vec2(p, s + tail) * uFront.w;
}
`;

export const surface = {
  vertex: `#version 300 es
${PROJECT}
in vec2 aGrid; out vec2 vAt; out float vFacing;
void main() {
  // The grid is laid out around the reader's own meridian, so the map's seam is always behind them.
  float l = aGrid.x * PI, p = aGrid.y * PI / 2.;
  vec3 q = place(l * .99999, p, 0.);
  vAt = vec2(l + uCentre.x, p);
  vFacing = q.z;
  gl_Position = vec4(q.xy / uScreen * 2., 0., 1.);
}`,
  fragment: `#version 300 es
precision highp float;
in vec2 vAt; in float vFacing; out vec4 colour;
uniform sampler2D uLand; uniform sampler2D uWarned; uniform sampler2D uClouds; uniform sampler2D uAurora; uniform vec2 uSky; uniform vec3 uSun; uniform float uTime; uniform float uMorph; uniform float uZoom; uniform float uWarnFocus;
uniform float uShaken[5];
${WAVE}
const float PI = 3.141592653589793;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
void main() {
  if (vFacing < 0.) discard;
  vec2 uv = vec2(fract(vAt.x / (2. * PI) + .5), .5 - vAt.y / PI);
  vec3 n = vec3(cos(vAt.y) * cos(vAt.x), cos(vAt.y) * sin(vAt.x), sin(vAt.y));
  float raw = texture(uLand, uv).r, edge = max(fwidth(raw), .02);
  float land = smoothstep(.5 - edge, .5 + edge, raw);
  float day = smoothstep(-.18, .25, dot(n, uSun));
  float facing = mix(clamp(vFacing, 0., 1.), 1., uMorph);
  vec3 sea = mix(vec3(.022, .036, .105), vec3(.034, .062, .165), day);
  vec3 ground = mix(vec3(.052, .072, .170), vec3(.094, .124, .262), day);
  vec3 c = mix(sea, ground, land) * (.45 + .55 * pow(facing, .55));

  float d = acos(clamp(dot(n, uQuake), -1., 1.));
  if (uPower > 0.) {
    float glow = 0.;
    for (int i = 0; i < 5; i++) if (uShaken[i] > 0.) glow += smoothstep(uShaken[i] * 1.05, uShaken[i] * .55, d) * (.05 + .05 * float(i));
    c += vec3(.62, .74, 1.) * glow * uPower * (.55 + .45 * land);
  }
  vec2 w = waves(d);
  c += vec3(.42, .62, 1.) * w.x * .34 + vec3(.80, .90, 1.) * w.y * .5;

  // uSky: how much of the clouds and of the aurora to show. Clouds dim the ground as well as whitening it.
  if (uSky.x > .003) {
    float top = texture(uClouds, uv).r, cloud = smoothstep(.03, .70, top) * uSky.x;
    c = mix(c, mix(vec3(.25, .29, .44), vec3(.50, .56, .74), day) * (.55 + .75 * top) * (.45 + .55 * facing), cloud * .8);
  }
  if (uSky.y > .003) {
    float chance = texture(uAurora, uv).r;
    if (chance > .02) {
      // Soft curtains: two slow waves bend a fine grain, so no stripe runs on unbroken.
      float bend = sin(vAt.y * 9. + vAt.x * 5. + uTime * .13) * 1.7 + sin(vAt.y * 23. - vAt.x * 8. - uTime * .09) * .8;
      float ray = .62 + .20 * sin(vAt.x * 41. + bend * 2.) + .12 * sin(vAt.x * 97. - bend * 3. + uTime * .4) + .10 * sin(vAt.x * 13. + vAt.y * 17. - uTime * .17);
      c += mix(vec3(.05, .62, .38), vec3(.30, .95, .62), chance) * pow(chance, 1.15) * ray * (1. - .7 * day) * uSky.y;
    }
  }

  // Warnings are weather patterns in screen space, so they read as rain or snow at every zoom.
  vec4 warned = texture(uWarned, uv);
  if (warned.r + warned.g + warned.b > .01) {
    vec2 g = gl_FragCoord.xy;
    float fall = smoothstep(.62, .95, sin((g.x * .5 + g.y) * .42 + uTime * 3.)) * smoothstep(.1, .5, hash(floor(vec2((g.x * .5 + g.y) * .067, (g.x - g.y * .5) * .09 - uTime * 1.6))));
    vec2 cell = g / 7. + vec2(uTime * .25, uTime * .8);
    float flake = smoothstep(.30, .05, length(fract(cell) - .5 - .28 * (vec2(hash(floor(cell)), hash(floor(cell) + 7.)) - .5))) * step(.35, hash(floor(cell) + 3.));
    float gust = smoothstep(.80, 1., sin(g.y * .55 + sin(g.x * .018 + uTime) * 2.5)) * smoothstep(.2, .7, hash(floor(vec2(g.x * .02 - uTime * 1.1, g.y * .0875))));
    float lift = mix(1., .35, uWarnFocus);
    c += vec3(.30, .52, 1.) * warned.r * (.10 + .55 * fall) * lift;
    c += vec3(.74, .82, 1.) * warned.g * (.07 + .60 * flake) * lift;
    c += vec3(.44, .78, .86) * warned.b * (.07 + .50 * gust) * lift;
  }
  colour = vec4(c, 1.);
}`,
};

export const halo = {
  vertex: `#version 300 es
${PROJECT}
in vec2 aCorner; out vec2 vP;
void main() { vP = aCorner * 1.25; gl_Position = vec4((vP * uRadius + uShift) / uScreen * 2., 0., 1.); }`,
  fragment: `#version 300 es
precision highp float; in vec2 vP; out vec4 colour; uniform float uMorph; uniform vec3 uSunView;
void main() {
  float r = length(vP); if (r < .985) discard;
  float lit = .35 + .65 * smoothstep(-.6, .8, dot(vP / r, uSunView.xy));
  colour = vec4(vec3(.16, .27, .72) * exp(-(r - .985) * 26.) * lit * (1. - uMorph), 0.);
}`,
};

export const line = {
  vertex: `#version 300 es
${PROJECT}
in vec2 aFrom; in vec2 aTo; in vec4 aInk; in vec2 aHeight; in float aCorner;
uniform float uWidth; out vec4 vInk; out float vSide; uniform float uAlpha;
void main() {
  float la = relative(aFrom.x), lb = relative(aTo.x);
  vec3 a = place(la, aFrom.y, aHeight.x), b = place(lb, aTo.y, aHeight.y);
  float end = mod(aCorner, 2.), side = aCorner < 2. ? -1. : 1.;
  vSide = side; vInk = aInk; vInk.a *= uAlpha;
  vec2 along = b.xy - a.xy; float len = length(along);
  if (a.z <= 0. || b.z <= 0. || abs(la - lb) > PI || len < 1e-4) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 normal = vec2(-along.y, along.x) / len;
  vec2 p = mix(a.xy, b.xy, end) + normal * side * (uWidth + 1.) * .5;
  // A line well above the ground carries on past the edge of the disc.
  vInk.a *= max(aHeight.x, aHeight.y) > .02 ? 1. : mix(smoothstep(0., .12, mix(a.z, b.z, end)), 1., uMorph);
  gl_Position = vec4(p / uScreen * 2., 0., 1.);
}`,
  fragment: `#version 300 es
precision highp float; in vec4 vInk; in float vSide; out vec4 colour; uniform float uWidth;
void main() {
  float a = clamp((uWidth + 1.) * .5 * (1. - abs(vSide)) + .0, 0., 1.);
  colour = vec4(vInk.rgb * vInk.a * a, 0.);
}`,
};

export const lights = {
  vertex: `#version 300 es
${PROJECT}
${WAVE}
in vec2 aAt; out vec3 vInk; uniform float uDpr; uniform float uShaken[5]; uniform vec3 uSun; uniform float uGain;
void main() {
  vec2 q = vec2(aAt.x * 2. * PI - PI, aAt.y * PI - PI / 2.);
  vec3 p = place(relative(q.x), q.y, 0.);
  gl_Position = screen(p);
  if (p.z < 0.) return;
  vec3 n = unit(q);
  float d = acos(clamp(dot(n, uQuake), -1., 1.));
  vec2 w = waves(d);
  float shaken = 0.;
  if (uPower > 0.) for (int i = 0; i < 5; i++) if (uShaken[i] > 0. && d < uShaken[i]) shaken = float(i + 1) / 5.;
  float near = clamp((uRadius - 420.) / 3800., 0., 1.);
  float night = 1. - .35 * smoothstep(-.1, .25, dot(n, uSun));
  float limb = mix(smoothstep(0., .35, p.z), 1., uMorph);
  vec3 lamp = vec3(1., .80, .50);
  // The whole world in a small disc packs many lights to a pixel, so each gives less.
  float level = uGain * mix(.20, .62, sqrt(near)) * night * limb * clamp(pow(uRadius / 420., 1.2), .22, 1.);
  vInk = lamp * level + (vec3(.55, .74, 1.) * w.x * .5 + vec3(.9, .95, 1.) * w.y * .9) * limb;
  vInk = mix(vInk, vec3(1., .97, .90) * (.55 + .75 * shaken), shaken > 0. ? uPower : 0.);
  gl_PointSize = uDpr * (mix(1.15, 2.6, near) + w.y * 1.4 + shaken * uPower * (1.2 + near * 1.6));
}`,
  fragment: `#version 300 es
precision highp float; in vec3 vInk; out vec4 colour;
void main() { float r = length(gl_PointCoord - .5) * 2.; colour = vec4(vInk * smoothstep(1., .35, r), 0.); }`,
};

export const embers = {
  vertex: `#version 300 es
${PROJECT}
in vec2 aAt; in float aPower; out vec3 vInk; uniform float uDpr; uniform float uTime; uniform float uAlpha;
void main() {
  vec2 q = vec2(aAt.x * 2. * PI - PI, aAt.y * PI - PI / 2.);
  vec3 p = place(relative(q.x), q.y, 0.);
  gl_Position = screen(p);
  if (p.z < 0.) return;
  float seed = fract(sin(dot(aAt, vec2(127.1, 311.7))) * 43758.5);
  float breath = .78 + .22 * sin(uTime * (1.2 + seed * 2.) + seed * 40.);
  float near = clamp((uRadius - 420.) / 3000., 0., 1.);
  vInk = mix(vec3(.95, .23, .06), vec3(1., .66, .25), aPower) * (.16 + .75 * aPower) * breath * uAlpha * clamp(pow(uRadius / 900., 1.3), .10, 1.) * mix(smoothstep(0., .3, p.z), 1., uMorph);
  gl_PointSize = uDpr * (1.5 + aPower * 5.5) * (1. + near * 1.4);
}`,
  fragment: `#version 300 es
precision highp float; in vec3 vInk; out vec4 colour;
void main() { float r = length(gl_PointCoord - .5) * 2.; colour = vec4(vInk * (smoothstep(1., 0., r) * .5 + smoothstep(.45, .1, r) * .7), 0.); }`,
};

/** Lightning: each point sits dark and flashes now and then, at its own moment. */
export const sparks = {
  vertex: `#version 300 es
${PROJECT}
in vec2 aAt; in float aPower; out vec3 vInk; uniform float uDpr; uniform float uTime; uniform float uAlpha;
void main() {
  vec3 p = place(relative(aAt.x), aAt.y, .001);
  gl_Position = screen(p);
  if (p.z < 0.) return;
  float seed = fract(sin(dot(aAt, vec2(127.1, 311.7))) * 43758.5);
  float beat = fract(uTime * (.10 + .16 * seed) * (.6 + aPower) + seed);
  float flash = exp(-beat * 26.) + .6 * exp(-abs(beat - .07) * 60.);
  vInk = vec3(.74, .78, 1.) * (.16 + 1.5 * flash) * aPower * uAlpha * mix(smoothstep(0., .25, p.z), 1., uMorph);
  gl_PointSize = uDpr * (2.4 + 7. * flash * aPower) * clamp(uRadius / 420., .8, 2.2);
}`,
  fragment: `#version 300 es
precision highp float; in vec3 vInk; out vec4 colour;
void main() { float r = length(gl_PointCoord - .5) * 2.; colour = vec4(vInk * (smoothstep(1., 0., r) * .45 + smoothstep(.4, .05, r) * .8), 0.); }`,
};

/** Satellites, aircraft and ships: small signs that point where the thing is going. */
export const movers = {
  vertex: `#version 300 es
${PROJECT}
in vec2 aAt; in vec3 aMove; in float aKind; out vec4 vInk; out vec2 vTurn; flat out float vKind; uniform float uDpr; uniform float uAlpha;
// aMove: height in Earth radii, heading in radians, 1 when there is a heading. aKind: 0 satellite, 1 aircraft, 2 ship
void main() {
  vec3 p = place(relative(aAt.x), aAt.y, aMove.x);
  gl_Position = screen(p);
  if (p.z < 0.) return;
  float d = .004, lat = asin(sin(aAt.y) * cos(d) + cos(aAt.y) * sin(d) * cos(aMove.y)), lon = aAt.x + atan(sin(aMove.y) * sin(d) * cos(aAt.y), cos(d) - sin(aAt.y) * sin(lat));
  vec2 along = place(relative(lon), lat, aMove.x).xy - p.xy;
  vTurn = aMove.z > .5 && length(along) > 1e-5 ? normalize(along) : vec2(0.);
  vKind = aKind;
  float near = clamp((uRadius - 420.) / 5000., 0., 1.);
  vec3 ink = aKind < .5 ? vec3(.86, .93, 1.) : aKind < 1.5 ? vec3(1., 1., 1.) : vec3(.36, .86, .84);
  float limb = aMove.x > .02 ? 1. : mix(smoothstep(0., .25, p.z), 1., uMorph);
  // Ships crowd one coast, so from afar each gives little and together they draw it.
  vInk = vec4(ink * (aKind > 1.5 ? mix(.34, .95, near) : 1.) * limb * uAlpha, 0.);
  gl_PointSize = uDpr * (aKind < .5 ? 7. : aKind < 1.5 ? mix(13., 20., near) : mix(3., 15., near));
}`,
  fragment: `#version 300 es
precision highp float; in vec4 vInk; in vec2 vTurn; flat in float vKind; out vec4 colour;
void main() {
  vec2 q = (gl_PointCoord - .5) * 2.; q.y = -q.y;
  float r = length(q), a;
  if (vKind < .5) a = smoothstep(.42, .16, r) + .35 * smoothstep(1., .1, r);
  else if (dot(vTurn, vTurn) < .5) a = smoothstep(.5, .3, r);
  else {
    vec2 s = vec2(dot(q, vec2(vTurn.y, -vTurn.x)), dot(q, vTurn));
    // A dart for aircraft, a hull for ships.
    float edge = vKind < 1.5 ? abs(s.x) - (.86 - s.y) * .42 : abs(s.x) - .34 * smoothstep(.95, .2, s.y);
    float tail = vKind < 1.5 ? (-.62 + .38 * (1. - abs(s.x))) - s.y : -.85 - s.y;
    a = smoothstep(.10, -.04, max(edge, max(tail, s.y - .92)));
  }
  colour = vec4(vInk.rgb * a, 0.);
}`,
};

/** Quakes and other point events: a soft lamp whose size is the ground it affects. */
export const lamps = {
  vertex: `#version 300 es
${PROJECT}
in vec2 aAt; in vec4 aInk; in vec3 aShape; out vec4 vInk; out vec2 vShape; uniform float uDpr; uniform float uTime;
// aShape: radius in radians of arc, smallest radius in pixels, ring phase (negative for none)
void main() {
  vec3 p = place(relative(aAt.x), aAt.y, 0.);
  gl_Position = screen(p);
  float r = max(aShape.x * uRadius, aShape.y);
  vInk = aInk * mix(smoothstep(0., .25, p.z), 1., uMorph);
  vShape = vec2(r * uDpr, aShape.z);
  gl_PointSize = min(500., (r * 2.6 + 4.) * uDpr);
}`,
  fragment: `#version 300 es
precision highp float; in vec4 vInk; in vec2 vShape; out vec4 colour; uniform float uTime;
void main() {
  float r = length(gl_PointCoord - .5) * 2.6;
  float core = smoothstep(1., .0, r); core *= core;
  float px = 2.6 / (vShape.x * 2.6 + 4.);
  float rim = smoothstep(px * 1.6, 0., abs(r - 1.)) * .55;
  colour = vec4(vInk.rgb * (core * vInk.a + rim * min(1., vInk.a + .25) + smoothstep(.16, .05, r) * .6), 0.);
}`,
};

/**
 * A cyclone as air: motes carried round the eye by the modified Rankine wind profile, fastest at the
 * eyewall and slower with the square root of distance outside it, stacked into a column.
 */
export const swirl = {
  vertex: `#version 300 es
${PROJECT}
in vec4 aMote; out vec3 vInk; uniform float uDpr; uniform float uTime; uniform vec4 uStorm; uniform float uSpin; uniform float uAlpha;
// aMote: start angle, distance 0..1, height 0..1, brightness. uStorm: lon, lat, radius of 60 km/h winds in radians, wind 0..1
void main() {
  float eye = .13, r = mix(.05, 1.25, aMote.y);
  float speed = r < eye ? r / eye : sqrt(eye / r);
  float arm = log(r / .05) * 2.1;
  float turn = aMote.x + uSpin * (uTime * speed * 1.6 / max(r, .1) * .35) - uSpin * arm;
  float h = aMote.z * (.012 + .05 * uStorm.w) * (1. - .55 * r) * step(eye * .6, r);
  float flare = 1. + aMote.z * .22;
  float d = r * uStorm.z * flare, lat = uStorm.y;
  float p = asin(sin(lat) * cos(d) + cos(lat) * sin(d) * cos(turn));
  float l = uStorm.x + atan(sin(turn) * sin(d) * cos(lat), cos(d) - sin(lat) * sin(p));
  vec3 q = place(relative(l), p, h);
  gl_Position = screen(q);
  float band = .45 + .55 * pow(.5 + .5 * sin(2. * aMote.x), 2.);
  vInk = mix(vec3(.20, .62, .66), vec3(.86, 1., .97), aMote.z * .6 + (1. - r) * .3) * aMote.w * band * smoothstep(1.25, .7, r) * uAlpha * (.30 + .5 * uStorm.w);
  gl_PointSize = uDpr * clamp(uRadius * uStorm.z * .05, 1.2, 4.5);
}`,
  fragment: `#version 300 es
precision highp float; in vec3 vInk; out vec4 colour;
void main() { float r = length(gl_PointCoord - .5) * 2.; colour = vec4(vInk * smoothstep(1., .1, r), 0.); }`,
};

/** The storm's track as a standing curtain: height is wind speed. */
export const curtain = {
  vertex: `#version 300 es
${PROJECT}
in vec2 aAt; in vec2 aLevel; in float aAhead; out float vUp; out float vAhead; uniform float uHeight;
void main() {
  vec3 q = place(relative(aAt.x), aAt.y, aLevel.x * aLevel.y * uHeight);
  vUp = aLevel.x; vAhead = aAhead;
  gl_Position = screen(q);
}`,
  fragment: `#version 300 es
precision highp float; in float vUp; in float vAhead; out vec4 colour; uniform float uAlpha;
void main() { colour = vec4(mix(vec3(.30, .80, .82), vec3(.75, .84, 1.), vAhead) * (.10 + .30 * vUp + smoothstep(.93, 1., vUp) * .5) * mix(1., .55, vAhead) * uAlpha, 0.); }`,
};

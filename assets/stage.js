/* NOBODYHATERR® — the stage.
   A country of square pixels, printed in five flat inks: black, two reds, orange, paper. The mark and
   the titles stand on it like monuments; the works hang above it in their own, untouched colours.
   Everything that stands is made of the same few thousand cubes. From one stop to the next they unroll
   into a tunnel around the camera, turn over one by one, and roll out again as the next piece.
   Plain WebGL 2: no library, no build step. */

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ART = 0, MOTION = 1, GLYPH = 2;
const TUNNEL = 0, GROUND = 1;
const MARK = "M0 0H278V70A72 72 0 0 0 350 142H420V420H208A72 72 0 0 0 136 492V562H0V425H68.5A73.5 73.5 0 0 0 68.5 278H0Z M136 136H210A74 74 0 0 1 284 210V283H210A74 74 0 0 1 136 209Z";
const FACE = "Jersey 10", FACE_PX = 56 / 3;                /* the pixel typeface, and how many of its pixels make one em */
const LAND = { nx: 116, nz: 84, cell: .42 };

/* ================================================================ shaders */
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;`;
const TOOLS = `
uniform float uTime, uTravel, uCz, uSink, uBack;   /* uBack: how much further than usual the camera stands */
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float quint(float t){ t = clamp(t, 0., 1.); return t * t * t * (t * (t * 6. - 15.) + 10.); }
/* the land: a flat valley between two ranges. q: x, and the distance flown */
float land(vec2 q){
  float far = smoothstep(3.6, 15., abs(q.x + 1.6 * sin(q.y * .13))) * (1. - smoothstep(-1.5, 5., uTravel - q.y));   /* nothing rises in front of the piece */
  float peaks = noise(q * .27) * .7 + noise(q * .71 + 9.) * .3;
  float swell = .5 + .5 * sin(q.x * .8 + uTime * .7 + 4. * noise(q * .22 + uTime * .05));
  return -2.75 - uSink + far * (1.2 + 6.2 * peaks * peaks) + (.1 + .22 * swell * swell) + .12 * hash(q * 1.7);
}`;
const INK = `
uniform float uPx; uniform vec2 uRes;
const vec3 INKS[5] = vec3[5](vec3(.035, .024, .022), vec3(.33, .035, .015), vec3(.84, .105, .02), vec3(1., .416, .239), vec3(1., .945, .9));
float bayer(){ ivec2 p = ivec2(gl_FragCoord.xy / uPx); int m = 0;
  for (int i = 0; i < 3; i++) { ivec2 b = (p >> i) & 1; m = m * 4 + (b.x ^ b.y) * 2 + b.y; }
  return (float(m) + .5) / 64.; }
vec3 ink(float v){ v = clamp(v, 0., 1.) * 4.; int i = int(min(floor(v), 3.)); float f = smoothstep(.16, .84, v - float(i));
  return f > bayer() ? INKS[i + 1] : INKS[i]; }
float sky(vec2 s){ return .74 + .035 * smoothstep(.2, 1., s.y) - .3 * smoothstep(.12, -.35, s.y - .06); }`;

const SKY_VS = `${HEAD} out vec2 vS; void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); vS = p; gl_Position = vec4(p, 1., 1.); }`;
const SKY_FS = `${HEAD} ${INK} uniform float uHorizon; in vec2 vS; out vec4 o; void main(){ o = vec4(ink(sky(vec2(vS.x, vS.y - uHorizon))), 1.); }`;

const LAND_VS = `${HEAD} ${TOOLS}
layout(location = 0) in vec3 pos; layout(location = 1) in vec3 nor;
uniform mat4 uVP; uniform ivec2 uN; uniform float uCell;
flat out float vV; out float vDist, vNear;
void main(){
  int ix = gl_InstanceID % uN.x, iz = gl_InstanceID / uN.x;
  float j = floor((uTravel - uCz - 1.) / uCell) + float(iz);
  vec2 q = vec2((float(ix - uN.x / 2) + .5) * uCell, j * uCell);
  float h = land(q);
  vec3 w = vec3(q.x, h, uTravel - q.y) + vec3(pos.x * uCell * .93, (pos.y - .5) * 7., pos.z * uCell * .93);
  float r = hash(q + 3.);
  /* the light is behind the ranges: tops catch it, the sides towards us stay black */
  vV = nor.y > .5 ? .2 + .26 * r + .05 * (h + 2.7) : nor.z > .5 ? .015 : .12;
  vDist = distance(w, vec3(0., 0., uCz)) - uBack;
  gl_Position = uVP * vec4(w, 1.); vNear = gl_Position.w;
}`;
const LAND_FS = `${HEAD} ${INK} uniform float uHorizon, uBlack; flat in float vV; in float vDist, vNear; out vec4 o;
void main(){
  vec2 s = gl_FragCoord.xy / uRes * 2. - 1.;
  float fog = smoothstep(9., 37., vDist);
  float v = mix(vV, sky(vec2(s.x, s.y - uHorizon)), fog * fog);
  o = vec4(ink(v * smoothstep(-1., uBlack, s.y - .2 * step(-.3, uBlack)) * smoothstep(2., 5.5, vNear)), 1.);             /* black under the captions */
}`;

const CUBE_VS = `${HEAD} ${TOOLS}
layout(location = 0) in vec3 pos; layout(location = 1) in vec3 nor;
layout(location = 2) in vec4 iA; layout(location = 3) in vec4 iB; layout(location = 4) in vec3 iR;   /* seats: x, y, back, depth */
uniform mat4 uVP; uniform vec4 uPA, uPB;       /* plate: width, height, cell w, cell h */
uniform vec4 uKA, uKB;                         /* kind, idle amplitude, mip of one cell, - */
uniform float uE, uRise, uSpin; uniform int uMode;
uniform vec2 uRip; uniform vec4 uShock;        /* variation: radius, running?; click: x, y, age, strength */
uniform sampler2D uA, uB;
out vec2 vUv; flat out int vTex; flat out float vV; out float vDist; out float vNear;

mat3 rot(vec3 a, float t){ float s = sin(t), c = cos(t), o = 1. - c;
  return mat3(o*a.x*a.x+c, o*a.x*a.y+a.z*s, o*a.z*a.x-a.y*s, o*a.x*a.y-a.z*s, o*a.y*a.y+c, o*a.y*a.z+a.x*s, o*a.z*a.x+a.y*s, o*a.y*a.z-a.x*s, o*a.z*a.z+c); }

/* what a cube does while its piece stands still: how much further out it reaches */
float idle(vec4 K, vec4 P, vec4 I, sampler2D t){
  vec2 uv = I.xy / P.xy + .5;
  if (K.x > 1.5) { float n = noise(I.xy * 1.15 + vec2(uTime * .33, -uTime * .21)); return K.y * smoothstep(.5, .8, n) * (.86 + .14 * iR.x); }
  if (K.x > .5) {
    float l = dot(textureLod(t, uv, K.z + .5).rgb, vec3(.3, .55, .15));
    float band = noise(vec2(floor(uv.x * 20.) * 1.7, uTime * 2.1)), beat = pow(.5 + .5 * sin(uTime * 3.4), 3.);
    return K.y * l * (.2 + .75 * band + .3 * beat * noise(uv * 7. + uTime));
  }
  float s = uv.x * .8 + (1. - uv.y) * .6 - fract(uTime * .085) * 3.4 + .3;     /* now and then a slow swell crosses the picture */
  return K.y * exp(-s * s * 26.);
}
void main(){
  vec2 ua = iA.xy / uPA.xy + .5, ub = iB.xy / uPB.xy + .5;
  float o = .5 * (1. - ua.y) + .32 * (uSpin > 0. ? ua.x : 1. - ua.x) + .18 * iR.x;
  float t = clamp(uE * 1.8 - o * .8, 0., 1.);
  float w = quint(t / .46) * (1. - quint((t - .54) / .46));      /* on its seat 0, in the tunnel 1 */
  float g = quint((t - .1) / .8);                                /* from seat A to seat B */
  float flip = quint((t - .3 - .1 * iR.y) / .3);
  bool b = flip > .5;

  /* seats */
  float dA = iA.w + idle(uKA, uPA, iA, uA), dB = iB.w + idle(uKB, uPB, iB, uB);
  float ds = distance(iA.xy, uShock.xy) - uShock.z * 5.;
  float ring = uShock.w * exp(-ds * ds * 5.) * (.5 + iR.x); dA += ring; dB += ring;
  float dr = length(iA.xy) - uRip.x, turn = uRip.y > .5 ? 1. - smoothstep(-.55, .1, dr + .2 * iR.x) : 0.;
  vec3 pA = vec3(iA.xy, iA.z + dA * .5), pB = vec3(iB.xy, iB.z + dB * .5);
  pA.z += .5 * sin(turn * 3.14159); 
  vec3 sA = vec3(uPA.zw, dA), sB = vec3(uPB.zw, dB);
  vec3 p = mix(pA, pB, g), s = mix(sA, sB, g);
  vec2 u = mix(ua, ub, g);

  /* halfway */
  vec3 m, axis; float tilt;
  if (uMode == 0) {
    float z = uCz + 1.6 - 19. * (1. - u.y) + (uE - .5) * 9. + iR.y * .3;
    float a = (u.x - .5) * 6.28319 * uSpin + 1.5708 + (z - uCz) * .11 * uSpin + (uE - .5) * 2.2 * uSpin;
    float r = 2.75 + .3 * sin(a * 3. + z * .7 + uTime) + .35 * iR.z * iR.z;
    m = vec3(cos(a) * r, sin(a) * r + .15, z);
    axis = vec3(sin(a), -cos(a), 0.); tilt = 1.5708;             /* the picture faces the inside */
    tilt = -tilt;
  } else {
    vec2 q = vec2((u.x - .5) * 15., uTravel - (uCz - 3.5 - 17. * u.y));
    m = vec3(q.x, land(q) + .2, uTravel - q.y); axis = vec3(1., 0., 0.); tilt = -1.5708;
  }
  float side = .17 + .05 * iR.z;
  p = mix(p, m, w); s = mix(s, vec3(side), quint(w * 1.25));
  mat3 M = rot(axis, tilt * w) * rot(vec3(1., 0., 0.), 3.14159 * (w > 0. || uE > .0 ? flip : 0.));
  if (uE <= 0. || t <= 0.) M = rot(vec3(1., 0., 0.), 3.14159 * turn);
  /* the opening: the piece builds itself out of the land */
  if (uRise < 1.) {
    float k = quint(uRise * 1.9 - .9 * (.75 * ua.y + .25 * iR.x));
    vec2 q = vec2(iA.x * 2.1 + (iR.y - .5) * 5., uTravel + 2.5 + iR.z * 5.);
    p = mix(vec3(q.x, land(q) - .3, uTravel - q.y), p, k); p.y += 1.1 * sin(k * 3.14159);
    s = mix(vec3(side), s, k); M = rot(normalize(iR - .5), 3.14159 * 2. * (1. - k)) * M;
  }
  vec3 W = p + M * (pos * s), N = M * nor;

  vec4 K = b ? uKB : uKA; vec2 c = b ? ub : ua; vec4 P = b ? uPB : uPA;
  bool face = abs(nor.z) > .5;
  float back = nor.z < 0. ? -1. : 1.;
  vUv = c + vec2(pos.x, pos.y * back) * P.zw / P.xy;
  /* faces: the front carries A, the back carries whatever comes next */
  vTex = -1;
  if (face) {
    bool next = nor.z < 0.;
    if (t <= 0. || uE <= 0.) { if (uKA.x < 1.5) vTex = next ? (uRip.y > .5 ? 1 : -1) : 0; vUv = ua + vec2(pos.x, pos.y * back) * uPA.zw / uPA.xy; }
    else if (next) { if (uKB.x < 1.5) vTex = 2; vUv = ub + vec2(pos.x, -pos.y) * uPB.zw / uPB.xy; }
    else { if (uKA.x < 1.5) vTex = 0; vUv = ua + pos.xy * uPA.zw / uPA.xy; }
  }
  /* at rest the inner sides continue the picture: no seams */
  bool inner = !face && K.x < 1.5 && w <= 0. && (t <= 0. || t >= 1.);
  if (inner) { vec2 nb = c + nor.xy * P.zw / P.xy * (b ? vec2(1., -1.) : vec2(1.)); if (nb.x > 0. && nb.x < 1. && nb.y > 0. && nb.y < 1.) { vTex = b ? 2 : 0; vUv = c; } }
  /* sides, in ink: paper towards us, orange above, red and black in the shade */
  vec3 n2 = N * N;
  vV = n2.z * (N.z > 0. ? .985 : .3) + n2.y * (N.y > 0. ? .76 : .04) + n2.x * (N.x > 0. ? .5 : .24);
  if (K.x > 1.5 && face) vV -= .11 * (1. - w) * (1. - smoothstep(0., .34, c.y)) + .1 * w * iR.x;
  vDist = distance(W, vec3(0., 0., uCz)) - uBack;
  gl_Position = uVP * vec4(W, 1.); vNear = gl_Position.w;
}`;
const CUBE_FS = `${HEAD} ${INK} uniform float uHorizon;
uniform sampler2D uA, uA2, uB;
in vec2 vUv; flat in int vTex; flat in float vV; in float vDist; in float vNear; out vec4 o;
void main(){
  float d = bayer();
  if (smoothstep(.35, 1.5, vNear) < d) discard;                  /* what flies into the lens dissolves */
  vec2 dx = dFdx(vUv), dy = dFdy(vUv), u = clamp(vUv, .0008, .9992);
  vec3 a = textureGrad(uA, u, dx, dy).rgb, a2 = textureGrad(uA2, u, dx, dy).rgb, b = textureGrad(uB, u, dx, dy).rgb;
  vec3 c = vTex < 0 ? ink(vV) : vTex == 0 ? a : vTex == 1 ? a2 : b;
  float fog = smoothstep(13., 25., vDist);
  if (fog > d) { vec2 s = gl_FragCoord.xy / uRes * 2. - 1.; c = ink(sky(vec2(s.x, s.y - uHorizon))); }
  o = vec4(c, 1.);
}`;

/* ================================================================= stage */
export function createStage(canvas, { stops, T, reduced, fine, floor, fail }) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL 2 is not available");
  const small = Math.min(innerWidth, innerHeight) < 600;
  const COUNT = small ? 5200 : 8200;
  const DPR = [2, 1.5, 1.15, .85];
  let level = small || (navigator.hardwareConcurrency || 8) <= 4 ? 1 : 0;
  const perf = { acc: 0, n: 0, slow: 0 };

  let P = {}, box, cubes, blank, dead = false;
  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  function texture(src) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([84, 9, 4, 255]));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const x = gl.getExtension("EXT_texture_filter_anisotropic");
    if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(x.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return t;
  }

  /* ---------- plates: what stands at every stop ---------- */
  const plates = stops.map((s) => {
    const w = s.w;
    const p = { key: s.key, work: w || null, kind: !w ? GLYPH : w.motion ? MOTION : ART, slots: [], cur: 0, rip: -1, next: 0 };
    if (w) p.slots = w.tex.map((url) => {
      const slot = { img: null, t: null }, im = new Image();
      im.decoding = "async"; im.src = url;
      (im.decode ? im.decode() : new Promise((r) => { im.onload = r; })).then(() => { slot.img = im; if (!dead) slot.t = texture(im); }, () => {});
      return slot;
    });
    return p;
  });
  const canvas2 = document.createElement("canvas"), x2 = canvas2.getContext("2d", { willReadFrequently: true });

  /* the squares a drawing is made of: [column, row] from the top left */
  function squares(w, h, draw) {
    canvas2.width = w; canvas2.height = h; x2.clearRect(0, 0, w, h); x2.fillStyle = "#000"; draw(x2);
    const d = x2.getImageData(0, 0, w, h).data, out = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (d[(j * w + i) * 4 + 3] > 127) out.push([i, j]);
    return out;
  }
  function lettering(lines, room) {                      /* set on the grid of the typeface, then cut finer */
    const k = 9, px = FACE_PX * k; x2.font = `${px}px "${FACE}"`;
    const W = Math.ceil(Math.max(...lines.map((l) => x2.measureText(l).width)) / k) + 2, lh = 12, H = lh * lines.length + 5;
    const big = squares(W * k, H * k, (x) => { x.font = `${px}px "${FACE}"`; x.textAlign = "left"; x.textBaseline = "alphabetic"; lines.forEach((l, i) => x.fillText(l, k, (12 + i * lh) * k)); });
    const seen = new Set(); big.forEach(([i, j]) => { if (i % k === k >> 1 && j % k === k >> 1) seen.add((j / k | 0) * W + (i / k | 0)); });
    let cells = [...seen].map((c) => [c % W, c / W | 0]);
    const x0 = Math.min(...cells.map((c) => c[0])), x1 = Math.max(...cells.map((c) => c[0])), y0 = Math.min(...cells.map((c) => c[1])), y1 = Math.max(...cells.map((c) => c[1]));
    const cut = Math.max(1, Math.floor(Math.sqrt(COUNT / 1.6 / cells.length)));
    cells = cells.flatMap(([i, j]) => Array.from({ length: cut * cut }, (_, n) => [(i - x0) * cut + n % cut, (j - y0) * cut + (n / cut | 0)]));
    return { cells, cols: (x1 - x0 + 1) * cut, rows: (y1 - y0 + 1) * cut };
  }
  let portrait = false;
  function shape(p) {
    let cells, cols, rows, deep;
    if (p.work) {
      const [rw, rh] = p.work.ratio, r = rw / rh;
      p.h = r < 1.2 ? 4.4 : 3.2; p.w = p.h * r; deep = p.kind === MOTION ? .34 : .3;
      cols = Math.floor(Math.sqrt(COUNT * r)); rows = Math.floor(COUNT / cols);
      cells = Array.from({ length: cols * rows }, (_, i) => [i % cols, i / cols | 0]);
    } else if (p.key === "hero") {
      cols = Math.round(Math.sqrt(COUNT / 1.7 / .66 * 420 / 562)); rows = Math.round(cols * 562 / 420);
      cells = squares(cols, rows, (x) => { x.setTransform(cols / 420, 0, 0, rows / 562, 0, 0); x.fill(new Path2D(MARK), "evenodd"); });
      p.h = 5; p.w = 5 * 420 / 562; deep = 1.25;
    } else {
      const lines = p.key === "intro" ? [T("wall.t1"), T("wall.t2")] : p.key === "end" ? [T("end.t1"), T("end.t2")] : [T("motion.t1")];
      ({ cells, cols, rows } = lettering(lines));
      p.w = 6.4; p.h = p.w * rows / cols; deep = .95;
    }
    p.cw = p.w / cols; p.ch = p.h / rows; p.cols = cols; p.deep = deep;
    /* deal the cubes: as many layers as it takes to seat them all */
    const seats = new Float32Array(COUNT * 4), n = cells.length, order = cells.map((_, i) => i);
    let q = 0; const all = [];
    const per = Math.floor(COUNT / n), extra = COUNT - per * n;
    order.forEach((i) => {
      const lay = per + ((i * 7919) % n < extra ? 1 : 0), [cx, cy] = cells[i];
      for (let l = 0; l < lay && q < COUNT; l++, q++) all.push([(cx + .5) * p.cw - p.w / 2, p.h / 2 - (cy + .5) * p.ch, -deep + deep * l / lay, deep / lay]);
    });
    while (all.length < COUNT) all.push([...all[all.length % n].slice(0, 3), 0]);
    /* the same cube keeps to the same region of every piece, so the crowd flows instead of scrambling */
    all.sort((a, b) => a[0] - b[0]);
    const g = Math.ceil(Math.sqrt(COUNT));
    for (let c = 0; c < COUNT; c += g) all.slice(c, c + g).sort((a, b) => a[1] - b[1] || a[2] - b[2]).forEach((s, i) => seats.set(s, (c + i) * 4));
    p.seats = seats;
    if (!p.buf) p.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, p.buf); gl.bufferData(gl.ARRAY_BUFFER, seats, gl.STATIC_DRAW);
  }

  function init() {
    P = { sky: program(SKY_VS, SKY_FS), land: program(LAND_VS, LAND_FS), cube: program(CUBE_VS, CUBE_FS) };
    const v = [], add = (n, a, b) => {                    /* a unit cube, six faces of two triangles */
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) v.push(...[0, 1, 2].map((k) => (n[k] + a[k] * i + b[k] * j) / 2), ...n);
    };
    add([0, 0, 1], [1, 0, 0], [0, 1, 0]); add([0, 0, -1], [-1, 0, 0], [0, 1, 0]); add([1, 0, 0], [0, 0, -1], [0, 1, 0]);
    add([-1, 0, 0], [0, 0, 1], [0, 1, 0]); add([0, 1, 0], [1, 0, 0], [0, 0, -1]); add([0, -1, 0], [1, 0, 0], [0, 0, 1]);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    const base = () => { gl.bindBuffer(gl.ARRAY_BUFFER, vb); for (const [l, o] of [[0, 0], [1, 12]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 24, o); } };
    box = gl.createVertexArray(); gl.bindVertexArray(box); base();
    cubes = gl.createVertexArray(); gl.bindVertexArray(cubes); base();
    const r = new Float32Array(COUNT * 3).map(() => Math.random()), rb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, rb); gl.bufferData(gl.ARRAY_BUFFER, r, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(4, 1);
    for (const l of [2, 3]) { gl.enableVertexAttribArray(l); gl.vertexAttribDivisor(l, 1); }
    gl.bindVertexArray(null);
    blank = texture(null);
    plates.forEach((p) => { p.buf = null; shape(p); p.slots.forEach((s) => { s.t = s.img ? texture(s.img) : null; }); });
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.depthFunc(gl.LEQUAL);
  }
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); dead = true; });
  canvas.addEventListener("webglcontextrestored", () => { dead = false; try { init(); layout(); } catch (e) { console.warn(e); fail(); } });

  /* ---------- camera ---------- */
  const FOV = 34 * Math.PI / 180;
  let aspect = 1;
  function layout() {
    portrait = innerWidth < innerHeight;
    const tan = Math.tan(FOV / 2), bar = (portrait ? 64 : 76) / innerHeight * 2;
    plates.forEach((p) => {
      /* the box of the screen it may fill, in clip space: centre and half size */
      const panel = floor ? floor(p.work ? "work" : p.key) : 0;
      let x = 0, y, hw, hh;
      if (portrait) {
        const low = 1 - (panel > innerHeight * .3 ? panel : innerHeight * .68) / innerHeight * 2;
        const top = 1 - bar; y = (top + low) / 2 + .015; hh = (top - low) / 2 * .9; hw = p.key === "hero" ? .74 : p.work ? .82 : .86;
      } else {
        x = p.key === "hero" ? .3 : p.work ? .16 : 0; y = p.key === "hero" ? .02 : p.work ? -.01 : p.key === "end" ? .16 : .08;
        hh = p.key === "hero" ? .76 : p.work ? .79 : .5; hw = p.key === "hero" ? .5 : p.work ? .6 : .72;
      }
      const c = p.cam = { x, y, yaw: 0, pitch: 0 };
      if (p.key === "hero") { c.yaw = -.5; c.pitch = -.1; }
      else if (!p.work) { c.yaw = p.key === "motion" ? .42 : -.34; c.pitch = -.06; }
      else if (p.kind === MOTION) { c.yaw = -.42; c.pitch = .1; } else { c.yaw = -.13; c.pitch = .02; }
      const w = p.w * Math.cos(c.yaw) + p.deep * Math.abs(Math.sin(c.yaw));
      c.d = Math.max(p.h * 1.06 / 2 / (tan * hh), w * 1.04 / 2 / (tan * aspect * hw)) + .3;
    });
  }
  const M = new Float32Array(16);
  const eye = { p: [0, 0, 0], r: [1, 0, 0], u: [0, 1, 0], b: [0, 0, 1], f: 1, sx: 0, sy: 0 };
  function look(d, yaw, pitch, roll, fov, sx, sy) {
    const cy = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const b = [syw * cp, sp, cy * cp], r0 = [cy, 0, -syw], u0 = [-syw * sp, cp, -cy * sp];
    const r = r0.map((v, i) => v * cr + u0[i] * sr), u = u0.map((v, i) => v * cr - r0[i] * sr);
    const f = 1 / Math.tan(fov / 2), p = b.map((v) => v * d);
    Object.assign(eye, { p, r, u, b, f, sx, sy });
    const n = .25, z = 70, A = (z + n) / (n - z), B = 2 * z * n / (n - z), dot = (a) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2];
    for (let c = 0; c < 4; c++) {                          /* projection (with a shifted lens) times view */
      const R = c < 3 ? r[c] : -dot(r), Y = c < 3 ? u[c] : -dot(u), Z = c < 3 ? b[c] : -dot(b);
      M[c * 4] = f / aspect * R - sx * Z; M[c * 4 + 1] = f * Y - sy * Z; M[c * 4 + 2] = A * Z + (c === 3 ? B : 0); M[c * 4 + 3] = -Z;
    }
  }
  function cast(cx, cy) {                                  /* a point of the screen, on the plane of the piece */
    const x = (cx / innerWidth * 2 - 1 - eye.sx) * aspect / eye.f, y = (1 - cy / innerHeight * 2 - eye.sy) / eye.f;
    const d = [0, 1, 2].map((i) => eye.r[i] * x + eye.u[i] * y - eye.b[i]), t = -eye.p[2] / d[2];
    return t > 0 ? { x: eye.p[0] + d[0] * t, y: eye.p[1] + d[1] * t } : null;
  }

  let time = 0, travel = 0, rise = reduced ? 1 : 0, view = { a: 0, b: 1, e: 0 }, lastS = null, speed = 0, shock = { x: 0, y: 0, age: 9 };
  const front = () => plates[view.e < .5 ? view.a : view.b];
  function vary(p, dt, rest) {                             /* the versions of a poster follow one another, pixel by pixel */
    if (p.slots.length < 2 || reduced) return;
    if (p.rip >= 0) {
      p.rip += dt / 2.4 * (rest ? 1 : 5);
      if (p.rip >= 1) { p.rip = -1; p.cur = (p.cur + 1) % p.slots.length; p.next = time + 4; }
    } else if (!rest) p.next = 0;
    else if (!p.next) p.next = time + 3;
    else if (time > p.next && p.slots[(p.cur + 1) % p.slots.length].t) p.rip = 0;
  }
  const bind = (n, t, u) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t || blank); gl.uniform1i(u, n); };

  const R = {
    /* v: { a, b, e } = between which plates, and how far */
    frame(dt, v, mouse, ready) {
      if (dead) return;
      const t0 = performance.now();
      time += reduced ? 0 : dt; view = v;
      let { a, b, e } = v;
      if (reduced) { if (e > .5) a = b; e = 0; }
      const A = plates[a], B = plates[b];
      if (ready && rise < 1) rise = Math.min(1, rise + dt / 3);
      const s = v.a + (v.b - v.a) * v.e; if (lastS === null) lastS = s;
      speed += ((clamp((s - lastS) / Math.max(dt, .001), -2, 2)) - speed) * (1 - Math.exp(-dt * 5)); lastS = s;
      travel += dt * (reduced ? 0 : .32 + speed * 9);
      vary(A, dt, e < .02); if (B !== A && e > .98) B.next = 0;
      shock.age += dt;

      const mode = A.kind === GLYPH && B.kind === GLYPH ? GROUND : TUNNEL, spin = (a + b) % 4 < 2 ? 1 : -1;
      const q = smooth(.06, .94, e), go = Math.sin(Math.PI * smooth(0, 1, e)) ** 2, ca = A.cam, cb = B.cam, air = 1 - go;
      const sway = reduced ? 0 : Math.sin(time * .32) * .07, in_ = 1 - (1 - smooth(0, 1, rise)) * .35;
      const tun = mode === TUNNEL ? go : 0;
      const yaw = (mix(ca.yaw, cb.yaw, q) + sway) * (1 - tun) + mouse.x * .13, pitch = mix(ca.pitch, cb.pitch, q) * (1 - tun) + mouse.y * .06 + (mode === GROUND ? go * .3 : 0);
      const d = mix(mix(ca.d, cb.d, q) / in_, 7, tun);
      look(d, yaw, pitch, tun * .22 * spin * Math.cos(Math.PI * e), FOV * (1 + tun * .95), mix(ca.x, cb.x, q) * air, mix(ca.y, cb.y, q) * (1 - tun));
      const horizon = clamp(-eye.b[1] / Math.max(.2, eye.u[1]) * eye.f + eye.sy, -2, 2);

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const common = (p) => {
        gl.useProgram(p.p); const u = p.u;
        gl.uniform1f(u.uPx, Math.max(1, Math.round(2 * canvas.width / innerWidth))); gl.uniform2f(u.uRes, canvas.width, canvas.height); gl.uniform1f(u.uHorizon, horizon);
        gl.uniform1f(u.uTime, time); gl.uniform1f(u.uTravel, travel); gl.uniform1f(u.uCz, eye.p[2]); gl.uniform1f(u.uSink, tun * 2.2); gl.uniform1f(u.uBack, Math.max(0, d - 10));
        if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, M);
        return u;
      };
      let u = common(P.cube);
      gl.bindVertexArray(cubes);
      [[2, A], [3, B]].forEach(([l, p]) => { gl.bindBuffer(gl.ARRAY_BUFFER, p.buf); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 0, 0); });
      const put = (n, p) => {
        const over = p.kind === ART ? 1.004 : p.kind === GLYPH ? .95 : 1.004;
        gl.uniform4f(u["uP" + n], p.w, p.h, p.cw * over, p.ch * over);
        const im = p.slots[p.cur] && p.slots[p.cur].img;
        gl.uniform4f(u["uK" + n], p.kind, reduced ? 0 : p.kind === ART ? .14 : p.kind === MOTION ? .8 : p.key === "hero" ? .3 : .13, im ? Math.log2(Math.max(1, im.naturalWidth / p.cols)) : 0, 0);
      };
      put("A", A); put("B", B);
      const slot = (p, k) => p.slots.length ? p.slots[k % p.slots.length].t : null;
      bind(0, slot(A, A.cur), u.uA); bind(1, slot(A, A.cur + 1), u.uA2); bind(2, slot(B, B.cur), u.uB);
      gl.uniform1f(u.uE, e); gl.uniform1f(u.uRise, a === 0 && e < .5 ? rise : 1); gl.uniform1f(u.uSpin, spin); gl.uniform1i(u.uMode, mode);
      gl.uniform2f(u.uRip, A.rip < 0 ? 0 : A.rip * (Math.hypot(A.w, A.h) / 2 + .9) - .2, A.rip < 0 ? 0 : 1);
      gl.uniform4f(u.uShock, shock.x, shock.y, shock.age, .8 * Math.exp(-shock.age * 1.6) * (shock.age < 5 ? 1 : 0));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, COUNT);

      u = common(P.land); gl.bindVertexArray(box);
      gl.uniform1f(u.uBlack, portrait ? -.2 : -.42); gl.uniform2i(u.uN, LAND.nx, LAND.nz); gl.uniform1f(u.uCell, LAND.cell * (portrait ? 1.35 : 1));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, LAND.nx * LAND.nz);      /* never seen from below */
      common(P.sky); gl.drawArrays(gl.TRIANGLES, 0, 3);

      /* fewer pixels when frames come in late; never back up, so it never oscillates */
      perf.acc += Math.max(dt, (performance.now() - t0) / 1000); perf.n++;
      if (perf.acc > 1.5) {
        perf.slow = perf.acc / perf.n > 1 / 42 ? perf.slow + 1 : 0; perf.acc = perf.n = 0;
        if (perf.slow >= 2 && level < DPR.length - 1) { level++; perf.slow = 0; R.resize(); }
      }
    },
    get calm() { return reduced; },
    hit(cx, cy) {
      if (view.e > .15 && view.e < .85) return null;
      const h = cast(cx, cy), p = front();
      if (!h || Math.abs(h.x) > p.w / 2 || Math.abs(h.y) > p.h / 2) return null;
      return { key: p.key, x: h.x, y: h.y, work: p.work };
    },
    point() {},                                            /* nothing follows the mouse: the view only leans with it */
    shock(h) { if (!reduced) shock = { x: h.x, y: h.y, age: 0 }; },
    redraw() { if (dead) return; plates.forEach((p) => { if (!p.work && p.key !== "hero") shape(p); }); layout(); },
    resize() {
      const k = Math.min(devicePixelRatio || 1, DPR[level]);
      canvas.width = Math.round(innerWidth * k); canvas.height = Math.round(innerHeight * k);
      aspect = innerWidth / innerHeight; layout();
    }
  };
  init(); R.resize();
  return R;
}

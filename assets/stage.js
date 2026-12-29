/* NOBODYHATERR® — the stage.
   One matter: molten metal over a black sea. It takes the shape of the mark, of the titles, of the frame around a
   work; between two of them the surface tears, a few heavy drops whirl, thousands of small ones fly past, and all
   of it falls back into the next shape. The scroll drives the change; time only stirs it.

   Nothing here is a mesh. The body is a distance field walked ray by ray in a fragment shader (BODY_FS), the small
   drops are instanced discs shaded as balls (SPRAY). Plain WebGL 2, no library.
   Units: a poster is 1 high, the shape on stage stands around the origin, the sea is a little below it. */
import GLYPHS from "./archivo-3d.js";

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2, FOV = 34, NEAR = .5 / Math.tan(FOV * Math.PI / 360);      /* at this distance, 1 unit fills the height of the screen */
const EMBER = [1, .145, .045], VOID = [.0027, .0027, .003];                         /* #ff6a3d and #09090a, in linear light */
const DROPS = 9, RIM = .02;
const MARK = "M0 0H278V70A72 72 0 0 0 350 142H420V420H208A72 72 0 0 0 136 492V562H0V425H68.5A73.5 73.5 0 0 0 68.5 278H0Z M136 136H210A74 74 0 0 1 284 210V283H210A74 74 0 0 1 136 209Z";

/* =============================================================== outlines */
/* an SVG path (absolute M L H V Q C A Z) as polygons */
function flatten(d, n = 12) {
  const out = []; let c = null, x = 0, y = 0;
  const to = (a, b) => { x = a; y = b; c.push([a, b]); };
  for (const [, op, args] of d.matchAll(/([MLHVQCAZ])([^MLHVQCAZ]*)/g)) {
    const v = (args.match(/-?[\d.]+/g) || []).map(Number);
    if (op === "M") { out.push(c = []); to(v[0], v[1]); }
    else if (op === "L") to(v[0], v[1]);
    else if (op === "H") to(v[0], y);
    else if (op === "V") to(x, v[0]);
    else if (op === "Q") { const a = x, b = y; for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; to(u * u * a + 2 * u * t * v[0] + t * t * v[2], u * u * b + 2 * u * t * v[1] + t * t * v[3]); } }
    else if (op === "C") { const a = x, b = y; for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; to(u * u * u * a + 3 * u * u * t * v[0] + 3 * u * t * t * v[2] + t * t * t * v[4], u * u * u * b + 3 * u * u * t * v[1] + 3 * u * t * t * v[3] + t * t * t * v[5]); } }
    else if (op === "A") {                              /* circles, the short way round */
      const a = x, b = y, ex = v[5], ey = v[6], s = v[4] ? 1 : -1, q = Math.hypot(ex - a, ey - b), h = Math.sqrt(Math.max(0, v[0] * v[0] - q * q / 4));
      const cx = (a + ex) / 2 - s * h * (ey - b) / q, cy = (b + ey) / 2 + s * h * (ex - a) / q, t0 = Math.atan2(b - cy, a - cx);
      let dt = Math.atan2(ey - cy, ex - cx) - t0; if (s > 0 && dt < 0) dt += TAU; if (s < 0 && dt > 0) dt -= TAU;
      for (let i = 1; i <= n * 2; i++) to(cx + v[0] * Math.cos(t0 + dt * i / n / 2), cy + v[0] * Math.sin(t0 + dt * i / n / 2));
    }
  }
  return out.map((p) => p.filter((q, i) => { const o = p[(i + p.length - 1) % p.length]; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 1e-3; }));
}
const area = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
/* lines of text, each set to the width 1, the whole centred on 0 */
function lettering(lines) {
  const rings = []; let y = 0;
  lines.forEach((text, row) => {
    let x = 0; const all = [];
    for (const ch of text) { const g = GLYPHS[ch] || GLYPHS[ch.normalize("NFD")[0]] || GLYPHS[" "]; flatten(g[1], 8).forEach((r) => all.push(r.map(([a, b]) => [a + x, b]))); x += g[0] - 8; }
    const xs = all.flatMap((r) => r.map((p) => p[0])), ys = all.flatMap((r) => r.map((p) => p[1])), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), k = 1 / (x1 - x0), top = y - (row ? .03 : 0);
    all.forEach((r) => rings.push(r.map(([a, b]) => [(a - x0) * k - .5, top - (y1 - b) * k]))); y = top - (y1 - y0) * k;
  });
  return { rings: rings.map((r) => r.map(([a, b]) => [a, b - y / 2])), h: -y };
}
/* the mark, 1 high */
const markOutline = () => ({ rings: flatten(MARK, 12).map((r) => r.map(([x, y]) => [(x - 210) / 562, (281 - y) / 562])), h: 1 });

/* ================================================================= fields */
/* squared distances along one line (Felzenszwalb) */
function edt1(f, d, v, z, n) {
  v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1, k = 0; q < n; q++) { let s; do { const r = v[k]; s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = 1e20; }
  for (let q = 0, k = 0; q < n; q++) { while (z[k + 1] < q) k++; const r = v[k]; d[q] = f[r] + (q - r) * (q - r); }
}
function edt(g, w, h) {
  const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Uint16Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = g[y * w + x]; edt1(f, d, v, z, h); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; edt1(f, d, v, z, w); for (let x = 0; x < w; x++) g[y * w + x] = Math.sqrt(d[x]); }
}
/* An outline -> a field: outside, the distance to it. Inside, minus the depth of a membrane blown up between its edges
   (a Poisson equation): letters swell like balloons, with no crease along their middle, where metal would show it. */
function inflate(rings, w, h, res) {
  const pad = .15, hx = w / 2 + pad, hy = h / 2 + pad, W = res, H = Math.round(res * hy / hx / 2) * 2, cell = 2 * hx / W;
  const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d", { willReadFrequently: true });
  x.beginPath(); rings.forEach((r) => { r.forEach(([a, b], i) => { const p = [(a + hx) / cell, (hy - b) / cell]; i ? x.lineTo(...p) : x.moveTo(...p); }); x.closePath(); }); x.fill("evenodd");
  const px = x.getImageData(0, 0, W, H).data, N = W * H, out = new Float64Array(N), inn = new Float64Array(N);
  for (let i = 0; i < N; i++) { const a = px[i * 4 + 3] / 255, d = .5 - a; out[i] = a >= 1 ? 0 : a <= 0 ? 1e20 : Math.max(0, d) ** 2; inn[i] = a >= 1 ? 1e20 : a <= 0 ? 0 : Math.max(0, -d) ** 2; }
  edt(out, W, H); edt(inn, W, H);
  /* the membrane, at half the size */
  const w2 = W / 2, h2 = H / 2, u = new Float32Array(w2 * h2), idx = [];
  for (let j = 1; j < h2 - 1; j++) for (let i = 1; i < w2 - 1; i++) if (px[((j * 2 + 1) * W + i * 2 + 1) * 4 + 3] > 127) idx.push(j * w2 + i);
  for (let n = 0; n < 110; n++) for (let k = 0; k < idx.length; k++) { const i = idx[k]; u[i] += 1.86 * ((u[i - 1] + u[i + 1] + u[i - w2] + u[i + w2] + 1) / 4 - u[i]); }
  /* scaled so that it leaves the edge at 45 degrees, like a distance */
  let P = 0, A = 0; rings.forEach((r) => { A += area(r); r.forEach((a, i) => { const b = r[(i + 1) % r.length]; P += Math.hypot(b[0] - a[0], b[1] - a[1]); }); });
  const g = P / Math.max(Math.abs(A), 1e-3) * (2 * cell) ** 2, f = new Float32Array(N); let deep = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, d = inn[k]; if (d <= 0) { f[k] = out[k] * cell; continue; }
    const a = clamp((i - .5) / 2, 0, w2 - 1.001), b = clamp((j - .5) / 2, 0, h2 - 1.001), i0 = a | 0, j0 = b | 0, s = a - i0, t = b - j0, q = j0 * w2 + i0;
    const m = ((u[q] * (1 - s) + u[q + 1] * s) * (1 - t) + (u[q + w2] * (1 - s) + u[q + w2 + 1] * s) * t) * g;
    f[k] = -mix(d * cell, m, smooth(.5, 5, d)); deep = Math.max(deep, m);
  }
  for (let n = 0; n < 3; n++) for (const s of [1, W]) { const p = f.slice(); for (let k = W; k < N - W; k++) f[k] = p[k] * .5 + (p[k - s] + p[k + s]) * .25; }
  /* where drops leave from, and where they hang */
  const spots = [], low = [];
  for (let k = 0; k < N; k += 3) if (f[k] < -deep * .12) spots.push([(k % W + .5) * cell - hx, hy - ((k / W | 0) + .5) * cell, -f[k]]);
  for (let i = 4; i < W - 4; i += 3) for (let j = H - 3; j > 0; j--) if (f[j * W + i] < -deep * .35) { low.push([(i + .5) * cell - hx, hy - (j + .5) * cell]); break; }
  return { data: f, W, H, hx, hy, deep: deep * 1.04, spots, low: low.filter((p) => p[1] < -h / 2 + h * .2) };
}

/* ================================================================ shaders */
/* The light: a dark studio with a few white panels, embers underneath and behind, and what hangs in the background.
   Everything liquid shows nothing but this, bent by its own shape. */
const LIGHT = `
  uniform vec3 uVoid, uEmber; uniform sampler2D uGA, uGB, uHA, uHB; uniform vec2 uKA, uKB, uFA, uFB, uPan; uniform float uAsp, uE, uTime, uWarm;
  float panel(vec3 d, vec3 at, vec3 up, vec2 size, float soft){
    vec3 r = normalize(cross(up, at)), u = cross(at, r); float k = dot(d, at); if (k <= .02) return 0.;
    vec2 q = abs(vec2(dot(d, r), dot(d, u)) / k) - size; return smoothstep(soft, -soft, max(q.x, q.y));
  }
  /* a small image stretched very far: cubic B-spline, so no texel ever shows */
  vec3 soft(sampler2D t, vec2 uv){
    vec2 p = uv * 64. - .5, i = floor(p), f = p - i, g = 1. - f;
    vec2 w0 = g*g*g / 6., w1 = (4. - 6.*f*f + 3.*f*f*f) / 6., w3 = f*f*f / 6., w2 = 1. - w0 - w1 - w3;
    vec2 a = w0 + w1, b = w2 + w3, u = (i - .5 + w1 / a) / 64., v = (i + 1.5 + w3 / b) / 64.;
    return (texture(t, vec2(u.x, u.y)).rgb * a.x + texture(t, vec2(v.x, u.y)).rgb * b.x) * a.y
         + (texture(t, vec2(u.x, v.y)).rgb * a.x + texture(t, vec2(v.x, v.y)).rgb * b.x) * b.y;
  }
  /* the light of a work, out of focus. k.y: 1 = no work here, a title. f: the other version of the work, and how far it is */
  vec3 glow(vec2 uv){
    vec3 a = uKA.y > .5 ? vec3(0.) : mix(soft(uGA, uv) * uKA.x, soft(uHA, uv) * uFA.x, uFA.y), b = uKB.y > .5 ? vec3(0.) : mix(soft(uGB, uv) * uKB.x, soft(uHB, uv) * uFB.x, uFB.y);
    return mix(a, b, uE);
  }
  /* w: how much the surface turns within one pixel; the finer the reflection, the softer it gets, instead of sparkling */
  vec3 env(vec3 d, float w){
    float y = d.y;
    vec3 c = uVoid + vec3(.16, .15, .15) * smoothstep(-.05, 1., y) * smoothstep(1.1, -.6, d.z);
    c += vec3(3.4, 3.3, 3.25) * panel(d, normalize(vec3(-.42, .8, .5)), vec3(0., 0., 1.), vec2(.62, .24), .09 + w);
    c += vec3(1.9) * panel(d, normalize(vec3(.96, .18, .32)), vec3(0., 1., 0.), vec2(.09, .95), .06 + w) / (1. + w * 6.);
    c += vec3(1.1) * panel(d, normalize(vec3(-.98, .1, .1)), vec3(0., 1., 0.), vec2(.16, .7), .1 + w) / (1. + w * 3.);
    c += vec3(1.25, 1.2, 1.18) * smoothstep(-w, .42 + w, y) * smoothstep(1.02, .5, y) * smoothstep(-.35, .55, d.z);
    float low = smoothstep(.1, -.8, y + .12 * sin(d.x * 3. + 1.)), back = smoothstep(.1, -.95, d.z) * smoothstep(-.4, .5, y + .4);
    c += uEmber * (1.9 * low * low + .9 * back * back) * mix(.35, 1., uWarm);
    c += uEmber * 2.6 * panel(d, normalize(vec3(.35, -.75, .55)), vec3(0., 0., 1.), vec2(.7, .2), .16) * mix(.3, 1., uWarm);
    c *= mix(1. - .94 / (1. + w * 8.), 1., smoothstep(.0, .13 + w, abs(y + .03 + .05 * d.x)));                  /* the dark line of the horizon, as on a car */
    if (uWarm < .99) { vec3 g = glow(.5 + d.xy * vec2(.42, .38)); float l = dot(g, vec3(.2126, .7152, .0722)); c += max(mix(vec3(l), g, 1.5), 0.) * 4.5 * smoothstep(-1.1, .5, y + .6 * abs(d.x)); }
    return c;
  }
  /* what is behind everything. A title: the void warmed by embers. A work: the same work, huge and out of focus */
  vec3 behind(vec2 p){
    vec2 q = vec2(p.x * max(uAsp * .72, .7), p.y - .06), e = p * vec2(.62, .72);
    vec3 c = uVoid + uEmber * exp(-dot(q, q) * 1.5) * .058 * uWarm;
    if (uWarm < .999) {
      vec2 uv = p * vec2(min(uAsp, 1.), min(1. / uAsp, 1.)) * .4 + uPan;
      uv += .018 * vec2(sin(uv.y * 5. + uTime * .16), cos(uv.x * 6. - uTime * .13));
      vec3 g = glow(uv + .5); float l = dot(g, vec3(.2126, .7152, .0722));
      c += max(mix(vec3(l), g, 1.45), 0.) * (1. - .85 * smoothstep(.05, .95, dot(e, e))) * mix(.3, 1., smoothstep(-1.2, .1, p.y + .35 * p.x));
    }
    return c;
  }`;
/* when each point of a surface lets go, 0 to 1: a front that crosses it, torn by noise. The same on the graphics card for the body and for the drops */
const FRONT = `
  float grainy(vec2 p){ return sin(p.x * 3.1 + 1.7 * sin(p.y * 2.3 + .7)) * sin(p.y * 2.9 + 1.3 * sin(p.x * 1.9)); }
  float front(vec2 p, vec2 half_, float s){ vec2 q = p / half_; return clamp(.5 + .3 * dot(q, normalize(vec2(s, .45))) + .16 * grainy(p * 2.6 / max(half_.y, .3) + s) + .07 * grainy(p.yx * 7.), 0., 1.); }`;
const SCREEN_VS = `#version 300 es
  out vec2 vP; void main(){ vP = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); gl_Position = vec4(vP, 0., 1.); }`;

/* The body: one distance field, that the graphics card walks through ray by ray. It is the union of the shape that
   goes, the shape that comes, and a few large drops; `smin` makes them flow into each other. */
const BODY_FS = `#version 300 es
  precision highp float; precision highp sampler2D;
  in vec2 vP; layout(location = 0) out vec4 o;
  uniform vec2 uRes, uShift, uFade; uniform float uD, uNear, uSea, uK, uBoil, uS; uniform mat3 uCam, uRA, uRB; uniform int uSteps, uSelf, uWater;
  /* a shape. S: half width, half height, 0 letters 1 print, roundness. Z: half depth, how far gone, seed, wobble. P: print: turn to the other version, radius of the frame, hover, light */
  uniform vec4 uSA, uSB, uZA, uZB, uPAk, uPBk, uDrop[9], uRing[4]; uniform sampler2D uSdfA, uSdfB, uPA, uNA, uPB, uNB;
  const float RIM = .02;                                                     /* what the frame hides of a print: nothing, the board is that much larger */
  ${LIGHT} ${FRONT}
  float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
  float cubic(sampler2D t, vec2 uv){
    vec2 n = vec2(textureSize(t, 0)), p = uv * n - .5, i = floor(p), f = p - i, g = 1. - f;
    vec2 w0 = g*g*g / 6., w1 = (4. - 6.*f*f + 3.*f*f*f) / 6., w3 = f*f*f / 6., w2 = 1. - w0 - w1 - w3, a = w0 + w1, b = w2 + w3, u = (i - .5 + w1 / a) / n, v = (i + 1.5 + w3 / b) / n;
    return (texture(t, u).r * a.x + texture(t, vec2(v.x, u.y)).r * b.x) * a.y + (texture(t, vec2(u.x, v.y)).r * a.x + texture(t, v).r * b.x) * b.y;
  }
  /* where the change of version has got to on a print: x, from edge to edge and a little beyond */
  float seam(vec2 p, vec4 S, float w){ return p.x - mix(-1.35, 1.35, w) * S.x - .09 * sin(p.y * 5. + uTime * 1.3) - .04 * sin(p.y * 13. - uTime * 2.); }
  float shape(sampler2D t, vec3 p, vec4 S, vec4 Z, vec4 P, bool fine_){
    float boil = Z.w + uBoil * smoothstep(0., .5, Z.y);
    p += boil * vec3(sin(p.y * 6.3 + uTime * 1.3 + p.z * 3.), cos(p.x * 5.1 - uTime * 1.1), sin(p.x * 4.3 + p.y * 5.2 + uTime * 1.6));
    float d;
    if (S.z < .5) {
      vec2 c = clamp(p.xy, -S.xy, S.xy), uv = c / S.xy * .5 + .5;
      float s = (fine_ ? cubic(t, uv) : texture(t, uv).r) + length(p.xy - c);
      d = length(vec2(max(s + S.w, 0.), max(abs(p.z) - Z.x, 0.) * .8)) - S.w;
    } else {
      vec2 q = abs(p.xy) - S.xy; float s = length(max(q, 0.)) + min(max(q.x, q.y), 0.);
      vec2 w = vec2(s, abs(p.z) - Z.x); d = length(max(w, 0.)) + min(max(w.x, w.y), 0.) - .004;
      /* the frame: a bead of metal all around, never quite still */
      float r = P.y * (1. + .35 * sin(p.x * 7. + uTime * .9 + 2. * sin(p.y * 4.)) * sin(p.y * 6. - uTime * .7) + .5 * smoothstep(.0, -1., p.y / S.y) * (.5 + .5 * sin(p.x * 11. + uTime * .5)));
      d = smin(d, length(vec2(s, p.z)) - r, .02);
      if (P.x > 0. && P.x < 1.) { float x = seam(p.xy, S, P.x) / .13; d -= .05 * exp(-x * x) * smoothstep(.02, -.1, s); }
    }
    if (Z.y > 0.) { float f = front(p.xy, S.xy, Z.z); d += (S.w + Z.x + .05) * 1.25 * smoothstep(f * .72, f * .72 + .28, Z.y) ; }
    return d;
  }
  float drops(vec3 p, float d){ for (int i = 0; i < 9; i++) if (uDrop[i].w > 0.) d = smin(d, length(p - uDrop[i].xyz) - uDrop[i].w, uK); return d; }
  float body(vec3 p, bool fine_){
    float d = 1e3;
    if (uZA.y < 1.) d = shape(uSdfA, uRA * p, uSA, uZA, uPAk, fine_);
    if (uZB.y < 1.) d = min(d, shape(uSdfB, uRB * p, uSB, uZB, uPBk, fine_));
    return d;
  }
  float map(vec3 p){ return drops(p, body(p, false)); }
  float mapF(vec3 p){ return drops(p, body(p, true)); }
  vec3 normal(vec3 p, float e){ const vec2 k = vec2(1., -1.); return normalize(k.xyy * mapF(p + k.xyy * e) + k.yyx * mapF(p + k.yyx * e) + k.yxy * mapF(p + k.yxy * e) + k.xxx * mapF(p + k.xxx * e)); }
  /* a print seen in the metal: where a ray crosses it */
  vec3 mirrored(vec3 p, vec3 d, vec3 c, mat3 R, vec4 S, vec4 Z, vec4 P, sampler2D t, sampler2D n){
    if (S.z < .5 || Z.y > .6) return c; vec3 a = R * p, b = R * d; if (b.z > -.02 || a.z < Z.x + .004) return c;
    vec2 h = a.xy + b.xy * (Z.x - a.z) / b.z, q = abs(h) - S.xy; float k = smoothstep(.02, -.02, max(q.x, q.y)); if (k <= 0.) return c;
    vec2 uv = vec2(h.x, -h.y) / S.xy * .5 + .5; vec3 v = P.x > 0. && seam(h, S, P.x) < 0. ? textureLod(n, uv, 3.).rgb : textureLod(t, uv, 3.).rgb;
    return mix(c, v * 1.05, k * (1. - smoothstep(0., .6, Z.y)));
  }
  vec3 metal(vec3 p, vec3 r, vec3 n, vec3 c, float f, float w, bool deep){
    if (deep && uSelf > 0) {                                                  /* the metal sees itself */
      float t = .05, h = 1.;
      for (int i = 0; i < 14; i++) { h = map(p + n * .012 + r * t); if (h < .003 || t > 1.4) break; t += h; }
      if (h < .004 && t < 1.4) { vec3 q = p + n * .012 + r * t; vec3 m = normalize(vec3(map(q + vec3(.006, 0, 0)), map(q + vec3(0, .006, 0)), map(q + vec3(0, 0, .006))) - map(q)); c = mix(c, env(reflect(r, m), .16 + w) * .82, 1. - f); }
    }
    c = mirrored(p, r, c, uRA, uSA, uZA, uPAk, uPA, uNA); c = mirrored(p, r, c, uRB, uSB, uZB, uPBk, uPB, uNB);
    float ao = clamp(.5 + .5 * map(p + n * .05) / .05, 0., 1.);
    return c * mix(vec3(.93, .9, .89), vec3(1.), f) * mix(.35, 1., ao);
  }
  /* the face of a print: its own colours, a little varnish; and metal wherever it is letting go */
  vec4 print(vec3 p, mat3 R, vec4 S, vec4 Z, vec4 P, sampler2D t, sampler2D n, vec3 varnish, vec3 N, float px){
    vec3 a = R * p; if (S.z < .5 || Z.y >= 1. || (R * N).z < .3 || a.z < 0.) return vec4(0.);
    vec2 q = abs(a.xy) - S.xy; vec2 half_ = S.xy - RIM; float in_ = smoothstep(px, -px, max(q.x, q.y) + RIM);
    float f = front(a.xy, S.xy, Z.z), gone = smoothstep(f * .72 - .1, f * .72 + .04, Z.y);
    /* the ink runs before it goes */
    float on = smoothstep(0., .12, Z.y); gone *= on; vec2 run = on * vec2(.03 * sin(a.y * 17. + uTime), .14) * smoothstep(f * .72 - .34, f * .72 + .05, Z.y);
    float x = P.x > 0. ? seam(a.xy, S, P.x) : 9.; float band = P.x > 0. && P.x < 1. ? exp(-x * x / .012) : 0.;
    vec2 uv = vec2(a.x, -a.y) / half_ * .5 + .5 - vec2(run.x, run.y) * .5; float lod = log2(max(float(textureSize(t, 0).y) * px / (2. * half_.y), 1.)) - .4;
    vec3 c = x < 0. && P.x > 0. ? textureLod(n, uv, lod).rgb : textureLod(t, uv, lod).rgb;
    return vec4(c * (.97 + P.z * .06) + varnish, in_ * (1. - gone) * (1. - smoothstep(.25, .75, band)));
  }
  vec3 facing(vec3 p, vec3 rd, float px){ vec3 n = normal(p, max(.0016, px)); float g = dot(n, rd); return g > -.04 ? normalize(n - rd * (g + .04)) : n; }
  vec3 shade(vec3 p, vec3 rd, vec3 n, float w, float px, bool deep){
    vec3 r = reflect(rd, n), l = env(r, w); float f = pow(1. - clamp(dot(-rd, n), 0., 1.), 5.);
    vec3 m = metal(p, r, n, l, f, w, deep), v = min(l, 1.5) * (.006 + .25 * f);
    float free_ = smoothstep(.002, .012, body(p, false) - max(map(p), 0.));                    /* 1 where a drop lies over the print */
    vec4 a = print(p, uRA, uSA, uZA, uPAk, uPA, uNA, v, n, px), b = print(p, uRB, uSB, uZB, uPBk, uPB, uNB, v, n, px);
    m = mix(m, a.rgb, a.a * (1. - free_)); return mix(m, b.rgb, b.a * (1. - free_));
  }
  /* the sea: rings where a drop has fallen, a slow swell */
  vec2 swell(vec2 p){
    vec2 g = .014 * vec2(cos(p.x * 2.1 + uTime * .7 + sin(p.y * 1.7)), cos(p.y * 2.7 - uTime * .6 + sin(p.x * 1.3))) + .008 * vec2(cos(p.x * 6.3 - uTime * 1.1 + p.y * 3.1), cos(p.y * 7.1 + uTime * 1.3 - p.x * 2.3));
    for (int i = 0; i < 4; i++) { vec4 r = uRing[i]; if (r.w <= 0.) continue; vec2 d = p - r.xy; float l = length(d) + 1e-4, w = l - r.z * .75; g += d / l * sin(w * 34.) * exp(-w * w * 38.) * .16 * r.w * exp(-r.z * 1.1); }
    return g;
  }
  void main(){
    vec2 s = vec2(vP.x * uAsp, vP.y) * .5 - uShift; float cone = 1. / (uRes.y * uNear);
    vec3 rd = uCam * normalize(vec3(s, -uNear)), ro = uCam * vec3(0., 0., uD), c = behind(vP);
    /* only the part of the ray that is near the body */
    float far_ = uD + uS * 1.15, t = max(uD - uS * 1.15, .1), best = 1e3, bt = t; bool hit = false;
    float sea = rd.y < -1e-3 && uWater > 0 ? (uSea - ro.y) / rd.y : 1e9;
    far_ = min(far_, sea);
    for (int i = 0; i < 90; i++) {
      if (i >= uSteps) break;
      float h = map(ro + rd * t), w = h / (t * cone);
      if (w < best) { best = w; bt = t; }
      if (w < .35) { hit = true; break; }
      t += h * .86; if (t > far_) break;
    }
    bool on = hit || (best < 1. && bt < sea), wet = false; vec3 at = ro + rd * (hit ? t : bt), dir = rd; float a = hit ? 1. : 1. - best, px = bt * cone, depth = 1.;
    if (sea < 60. && !on) {                                                   /* the ray goes on, off the water */
      vec3 p = ro + rd * sea; vec2 g = swell(p.xz) * smoothstep(9., 1., sea - uD); vec3 m = normalize(vec3(-g.x, 1., -g.y)), r = reflect(rd, m);
      float fr = .1 + .9 * pow(1. - clamp(dot(-rd, m), 0., 1.), 4.), q = .02, h = 1., far = smoothstep(34., 9., sea);
      vec3 l = behind(vec2(vP.x + m.x * 2.4, -.75 * vP.y - .12 + m.z * 2.4)) * .85 + uEmber * uWarm * .05 * exp(-vP.x * vP.x * 2.2) * smoothstep(26., 4., sea) * smoothstep(1., 7., sea);
      l += .2 * max(panel(r, normalize(vec3(-.42, .8, .5)), vec3(0., 0., 1.), vec2(.62, .24), .3) - panel(reflect(rd, vec3(0., 1., 0.)), normalize(vec3(-.42, .8, .5)), vec3(0., 0., 1.), vec2(.62, .24), .3), 0.);
      for (int i = 0; i < 30; i++) { if (i >= uWater) break; h = map(p + r * q); if (h < .006 || q > uS * 2.4) break; q += h; }
      c = mix(c, l, far); depth = .9999;
      if (h < .02) { on = wet = true; at = p + r * q; dir = r; px = .006; a = clamp(fr * 1.5, 0., .8) * smoothstep(uFade.x, uFade.y, vP.y) * smoothstep(.02, .007, h) * smoothstep(uS * 2.6, 0., q) * far; c = mix(c, c * .5, smoothstep(.02, .007, h) * far * smoothstep(uFade.x, uFade.y, vP.y)); }
    }
    vec3 n = on ? facing(at, dir, px) : vec3(0.); float w = min(length(fwidth(n)) * .55, .6);
    if (on) { c = mix(c, shade(at, dir, n, wet ? max(w, .14) : w, px, !wet), a); if (!wet && a > .5) depth = (dot(at - ro, uCam * vec3(0., 0., -1.)) - .05) / 40.; }
    o = vec4(min(c, 12.), 1.); gl_FragDepth = depth;
  }`;

/* The small drops, thousands of them: they leave the shape that goes when its surface lets go, whirl, and
   fall into the shape that comes. Each one is a ball that mirrors the same light. */
const SPRAY_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec2 c; layout(location = 1) in vec3 aA; layout(location = 2) in vec3 aB; layout(location = 3) in vec4 aR;
  uniform mat3 uCam, uRA, uRB; uniform vec4 uSA, uSB, uZA, uZB; uniform float uD, uNear, uAsp, uTime, uE, uS, uSea, uPx, uRest; uniform vec2 uShift;
  out vec2 vC; out vec3 vN; out vec3 vR; out vec2 vK; out vec3 vA; ${FRONT}
  float ease(float x){ x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }
  /* from the skin of the one to the skin of the other, by way of a whirl */
  vec3 path(float u){
    vec3 A = aA * uRA, B = aB * uRB;                                          /* v * M: the turn, undone */
    float g = aR.y * 6.2832 + uTime * .22 + uE * 5. * mix(.6, 1.5, aR.z), l = uS * mix(.16, 1.3, sqrt(fract(aR.x * 13.7)));
    vec3 M = vec3(cos(g) * l, uS * (fract(aR.z * 5.1) - .46) * 1.25, sin(g) * l);
    M += uS * .1 * vec3(sin(uTime * .9 + aR.y * 30.), cos(uTime * .8 + aR.z * 40.), sin(uTime + aR.w * 20.));
    vec3 burst = normalize(A + vec3(0., 0., .4) * uS + (aR.xyz - .5)) * uS * .35 * sin(3.1416 * ease(u * 1.6));
    return mix(mix(A + burst, M, ease(u * 1.9)), B, ease(u * 1.9 - .9));
  }
  void main(){
    vec3 p, q; float r = uS * mix(.0026, .034, pow(aR.w, 11.));
    if (aR.x < uRest) {                                                       /* a few that never land */
      float a = aR.y * 6.2832 + uTime * mix(.05, .16, aR.z) * (aR.w > .5 ? 1. : -1.), l = uS * mix(.5, 1.1, fract(aR.z * 7.3));
      p = vec3(cos(a) * l, uS * (.62 * sin(aR.z * 40. + uTime * .13) + .05), sin(a) * l * .8); r = uS * mix(.003, .013, aR.w * aR.w); q = p;
    } else {
      float tb = .04 + .4 * front(aA.xy, uSA.xy, uZA.z), te = .96 - .4 * front(aB.xy, uSB.xy, uZB.z), u = (uE - tb) / (te - tb);
      if (u <= 0. || u >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
      p = path(u); q = path(u + .012); r *= smoothstep(0., .1, u) * smoothstep(1., .9, u);
    }
    if (p.y < uSea + r) p.y = uSea + r + (uSea + r - p.y) * .4;
    vec3 v = (p * uCam) - vec3(0., 0., uD);                                   /* seen from the camera */
    float z = -v.z; if (z < .12) { gl_Position = vec4(2., 2., 2., 1.); return; }
    if (aR.x < uRest) { vec2 k = v.xy / z * uNear + uShift; r *= max(smoothstep(-.02, .1, k.y), uAsp < 1. ? 0. : smoothstep(.0, .14, k.x) * smoothstep(-.42, -.3, k.y)); if (r < 1e-5) { gl_Position = vec4(2., 2., 2., 1.); return; } }
    float blur = abs(z - uD) / z * .008 * uS, R = r + blur + 1.2 * z * uPx;   /* out of focus, larger and paler */
    vec2 dir = (q * uCam).xy - v.xy + (v.xy / z) * ((q * uCam).z - uD - v.z); float go = length(dir), k = 1. + min(1.5, go / (uS * .02)) * (1. - .7 * aR.w); vec2 ax = go > 1e-6 ? dir / go : vec2(1., 0.);
    vA = vec3(ax, k); vC = c * R / r; vK = vec2(r / R, min(1., r * r / (R * R) * 1.6 + .02)); vN = uCam * vec3(0., 0., 1.); vR = v;
    vec2 s = (v.xy + (ax * c.x * k + vec2(-ax.y, ax.x) * c.y / sqrt(k)) * R) / z * uNear + uShift; gl_Position = vec4(s.x * 2. / uAsp, s.y * 2., 0., 1.);
    gl_Position.z = ((z - .05) / 40.) * 2. - 1.;
  }`;
const SPRAY_FS = `#version 300 es
  precision highp float; precision highp sampler2D;
  in vec2 vC; in vec3 vN; in vec3 vR; in vec2 vK; in vec3 vA; out vec4 o; uniform mat3 uCam; ${LIGHT}
  void main(){
    float l = length(vC) * vK.x; if (l > 1.) discard; vec2 q = vC * min(1., vK.x * 1.15 + .0); float k = dot(q, q);
    vec3 n = uCam * normalize(vec3(vA.xy * q.x / vA.z + vec2(-vA.y, vA.x) * q.y * sqrt(vA.z), sqrt(max(1. - k, .02)))), d = normalize(uCam * vR);
    float a = smoothstep(1., mix(.0, .85, vK.x * vK.x), l) * vK.y; o = vec4(min(env(reflect(d, n), .12), 6.) * a, a);
  }`;
/* the brightest light spills over */
const DOWN_FS = `#version 300 es
  precision highp float; in vec2 vP; out vec4 o; uniform sampler2D uT; uniform float uCut;
  void main(){ vec2 uv = vP * .5 + .5, p = 1. / vec2(textureSize(uT, 0)); vec3 c = vec3(0.);
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) c += min(texture(uT, uv + vec2(i, j) * p * 1.5).rgb, 8.) * float((2 - abs(i)) * (2 - abs(j))) / 16.;
    if (uCut > 0.) c *= smoothstep(uCut, uCut * 2.2, max(c.r, max(c.g, c.b))); o = vec4(c, 1.); }`;
const UP_FS = `#version 300 es
  precision highp float; in vec2 vP; out vec4 o; uniform sampler2D uT; uniform float uCut;
  void main(){ vec2 uv = vP * .5 + .5, p = 1. / vec2(textureSize(uT, 0)); vec3 c = vec3(0.); for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) c += texture(uT, uv + vec2(i, j) * p).rgb * float((2 - abs(i)) * (2 - abs(j))) / 16.; o = vec4(c * uCut, 1.); }`;
const OUT_FS = `#version 300 es
  precision highp float; in vec2 vP; out vec4 o; uniform sampler2D uT, uB1; uniform float uBloom;
  void main(){ vec2 uv = vP * .5 + .5; vec3 c = texture(uT, uv).rgb;
    vec2 p = 1. / vec2(textureSize(uB1, 0)); vec3 b = texture(uB1, uv).rgb * .4 + .15 * (texture(uB1, uv + p * vec2(1.4, 0.)).rgb + texture(uB1, uv - p * vec2(1.4, 0.)).rgb + texture(uB1, uv + p * vec2(0., 1.4)).rgb + texture(uB1, uv - p * vec2(0., 1.4)).rgb); c += b * uBloom;
    vec3 x = max(c - .86, 0.); c = min(c, .86) + .14 * (1. - exp(-x / .14));
    c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
    c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.; o = vec4(c, 1.); }`;

/* ================================================================== stage */
/* `floor(key)`: the height, on screen, where the text of a stop begins; its title stays above it */
export function createStage(canvas, { stops, T, reduced, fine, floor, fail }) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("no WebGL 2");
  let W = innerWidth, H = innerHeight, A = W / H, portrait = A < 1, RW = 2, RH = 2;

  /* Quality adapts to the machine: fewer pixels and shorter walks when frames come in late. It never steps back up, so it never oscillates. */
  const LEVELS = [{ px: 3.2e6, steps: 72, self: 1, water: 30 }, { px: 1.9e6, steps: 60, self: 1, water: 26 }, { px: 1.1e6, steps: 52, self: 1, water: 21 }, { px: 6.5e5, steps: 46, self: 0, water: 17 }, { px: 3.6e5, steps: 40, self: 0, water: 13 }];
  const perf = { acc: 0, n: 0, slow: 0 }; let level = fine ? 1 : 2, trial = 0;      /* on a computer, the best is tried once, after a few seconds without a late frame */
  const COUNT = fine ? 5200 : 2200, FIELD = fine ? 768 : 512;

  /* ---------- the graphics card: everything here can be built again if the browser takes it back ---------- */
  let G = null;
  function program(vs, fs) {
    const p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([t, s]) => { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); });
    gl.linkProgram(p); return { p, u: null };
  }
  /* the drivers may take seconds to build the large one: they do it aside, and the page goes on. True once all are there */
  function built() {
    const all = [G.body, G.spray, G.down, G.up, G.out], aside = gl.getExtension("KHR_parallel_shader_compile");
    if (aside && all.some(({ p }) => !gl.getProgramParameter(p, aside.COMPLETION_STATUS_KHR))) return false;
    all.forEach((P) => {
      const { p } = P; if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { if (gl.isContextLost()) return; throw new Error(gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join("\n")); }
      P.u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); P.u[a.name.replace("[0]", "")] = { at: gl.getUniformLocation(p, a.name), type: a.type }; }
    });
    return true;
  }
  /* set every uniform a program knows; textures take the next free unit */
  function use(P, v) {
    gl.useProgram(P.p); let unit = 0;
    for (const k in P.u) {
      const { at, type } = P.u[k], x = v[k]; if (x === undefined) continue;
      if (type === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, x); gl.uniform1i(at, unit++); }
      else if (type === gl.FLOAT) gl.uniform1f(at, x); else if (type === gl.INT) gl.uniform1i(at, x);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, x); else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, x); else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, x); else if (type === gl.FLOAT_MAT3) gl.uniformMatrix3fv(at, false, x);
    }
  }
  const tex = (min, mag = gl.LINEAR) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
  function picture(img, mips) {
    const t = tex(mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !mips); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (mips) { gl.generateMipmap(gl.TEXTURE_2D); const e = gl.getExtension("EXT_texture_filter_anisotropic"); if (e) gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); }
    return t;
  }
  function target(w, h, depth) {
    const t = tex(gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, ...(G.half ? [gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE]), null);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); let z = null;
    if (depth) { z = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, z); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z); }
    return { t, f, z, w, h };
  }
  const drop = (o) => { if (!o) return; gl.deleteTexture(o.t); gl.deleteFramebuffer(o.f); if (o.z) gl.deleteRenderbuffer(o.z); };
  const buffer = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const seeds = new Float32Array(COUNT * 4).map(() => Math.random());
  function build() {
    G = { half: !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")) }; gl.getExtension("OES_texture_float_linear");
    G.body = program(SCREEN_VS, BODY_FS); G.spray = program(SPRAY_VS, SPRAY_FS); G.down = program(SCREEN_VS, DOWN_FS); G.up = program(SCREEN_VS, UP_FS); G.out = program(SCREEN_VS, OUT_FS);
    G.quad = buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])); G.seeds = buffer(seeds); G.vao = gl.createVertexArray(); G.empty = gl.createVertexArray();
    const n = document.createElement("canvas"); n.width = n.height = 2; const x = n.getContext("2d"); x.fillStyle = "#141416"; x.fillRect(0, 0, 2, 2); G.blank = picture(n, false);
    items.forEach((it) => { if (it.field) upload(it); if (it.points) it.buf = buffer(it.points); if (it.slots) it.slots.forEach((s) => { s.t = s.img ? picture(s.img, true) : null; s.amb = s.soft ? picture(s.soft, false) : null; }); });
  }
  function upload(it) {
    const f = it.field; if (it.sdf) gl.deleteTexture(it.sdf); it.sdf = tex(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, f.W, f.H, 0, gl.RED, gl.FLOAT, f.flip);
  }

  /* ---------- pictures ---------- */
  /* the out-of-focus version of a piece: 64 texels, blurred in linear light */
  function ambience(img, slot) {
    const n = 64, c = document.createElement("canvas"); c.width = c.height = n;
    const x = c.getContext("2d", { willReadFrequently: true });
    const k = Math.min(img.width, img.height); x.drawImage(img, (img.width - k) / 2, (img.height - k) / 2, k, k, 0, 0, n, n);
    const im = x.getImageData(0, 0, n, n), d = im.data;
    let a = Float32Array.from(d, (v) => Math.pow(v / 255, 2.2)), b = new Float32Array(a.length);
    for (let pass = 0; pass < 6; pass++) {                 /* three box blurs each way */
      const h = pass % 2 === 0, rad = 2;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let ch = 0; ch < 3; ch++) {
        let s = 0;
        for (let o = -rad; o <= rad; o++) { const u = clamp((h ? i : j) + o, 0, n - 1); s += a[((h ? j : u) * n + (h ? u : i)) * 4 + ch]; }
        b[(j * n + i) * 4 + ch] = s / (rad * 2 + 1);
      }
      [a, b] = [b, a];
    }
    let l = 0;
    for (let i = 0; i < d.length; i += 4) {
      l += .2126 * a[i] + .7152 * a[i + 1] + .0722 * a[i + 2];
      for (let ch = 0; ch < 3; ch++) d[i + ch] = Math.round(Math.pow(a[i + ch], 1 / 2.2) * 255);
      d[i + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    slot.soft = c;
    slot.gain = Math.min(1.1, .05 / (l / (n * n) + .02));  /* a white poster and a black one light the scene about as much */
  }
  /* the small picture is there first; the full one replaces it when its turn comes, if the screen can show the difference */
  function load(slot, url) { const img = new Image(); img.decoding = "async"; img.onload = () => { const old = slot.t; slot.img = img; slot.h = img.naturalHeight; if (!slot.soft) { ambience(img, slot); slot.amb = picture(slot.soft, false); } slot.t = picture(img, true); if (old) gl.deleteTexture(old); }; img.src = url; }
  function sharpen(it) {
    if (!it || !it.work) return;
    [it.cur, (it.cur + 1) % it.slots.length].forEach((k) => { const s = it.slots[k]; if (s.full || !s.img || !/-s\.webp$/.test(s.url) || s.h >= focusH(it) * RH * 1.05) return; s.full = true; load(s, s.url.replace("-s.webp", ".webp")); });
  }

  /* ---------- the shapes ---------- */
  const items = stops.map((s, i) => {
    const it = { i, key: s.key, seed: (i * 1.7) % 3 - 1.2 || .4 };
    if (s.w) {
      const w = s.w, r = w.ratio[0] / w.ratio[1], h = r > 1.3 ? .8 : 1;
      Object.assign(it, { work: w, r, h, w: r * h, slots: w.tex.map((url) => ({ url, t: null, amb: null, gain: 0, h: 0 })), cur: 0, wipe: 0, next: 0 });
      it.S = [it.w / 2 + RIM, it.h / 2 + RIM, 1, .012]; it.deep = .016;
      const p = it.points = new Float32Array(COUNT * 3); for (let n = 0; n < COUNT; n++) p.set([(Math.random() - .5) * it.w, (Math.random() - .5) * it.h, .02], n * 3);
      it.low = Array.from({ length: 24 }, (_, n) => [((n + .5) / 24 - .5) * it.w * .92, -it.h / 2 - RIM]);
    }
    return it;
  });
  const hero = items[0], last = items[items.length - 1];
  function shapeOf(it, o, w) {
    const h = o.h * w, f = inflate(o.rings.map((r) => r.map(([a, b]) => [a * w, b * w])), it === hero ? 420 / 562 : w, h, it === hero ? FIELD * .75 | 0 : FIELD);
    /* the first row of a texture is its lower one */
    f.flip = new Float32Array(f.data.length); for (let j = 0; j < f.H; j++) f.flip.set(f.data.subarray(j * f.W, (j + 1) * f.W), (f.H - 1 - j) * f.W);
    it.field = f; it.w = it === hero ? 420 / 562 : w; it.h = h; it.S = [f.hx, f.hy, 0, f.deep]; it.deep = it === hero ? .07 : .045; it.low = f.low.length ? f.low : [[0, -h / 2]];
    const p = it.points = new Float32Array(COUNT * 3); for (let n = 0; n < COUNT; n++) { const [x, y, z] = f.spots[Math.random() * f.spots.length | 0]; p.set([x, y, (Math.random() < .7 ? 1 : -1) * (it.deep + z)], n * 3); }
    if (G) { upload(it); if (it.buf) gl.deleteBuffer(it.buf); it.buf = buffer(p); }
  }
  function write() {
    items.forEach((it) => {
      if (it.work) return; if (it === hero) { if (!it.field) shapeOf(it, markOutline(), 1); return; }
      const lines = it.key === "intro" ? [T("wall.t1"), T("wall.t2")] : it.key === "end" ? [T("end.t1"), T("end.t2")] : [T("motion.t1")], k = lines.join("|") + portrait;
      if (it.said !== k) { it.said = k; shapeOf(it, lettering(lines), portrait ? 2 : 2.5); }
    });
  }

  /* ---------- how each of them is seen ---------- */
  const focusH = (it) => Math.min(portrait ? .48 : it.r > 1.3 ? .5 : .6, (portrait ? .8 : .56) * A / it.r);
  /* the space left for a title on screen */
  function room(it) {
    const gut = clamp(W * .04, 20, 56), top = (W > 900 ? 64 : 56) + 16, f = floor(it.key) || H * .7;
    return { w: (W - 2 * gut) / H, y: .5 - (top + f) / 2 / H, h: Math.max(.16, (f - top - 24) / H) };
  }
  /* how far, turned by how much, where on screen the middle of the shape falls, and how low the sea is */
  const VIEW = ["d", "yaw", "pitch", "sx", "sy", "sea", "f0", "f1"];                /* f: between which heights of the screen the reflections fade, for the captions */
  function layout() {
    let side = 1; const small = A < 1.05 || (W <= 900 && A < 1.35);
    items.forEach((it) => {
      if (it.work) { it.view = { d: NEAR * it.h / focusH(it), yaw: -.3 * side, pitch: -.07, sx: portrait ? 0 : (it.r > 1.3 ? .14 : .1) * A, sy: portrait ? .1 : .035, sea: -it.h / 2 - .1, f0: portrait ? -.62 : -1, f1: portrait ? -.2 : -.35 }; side = -side; return; }
      const r = room(it);
      if (it === hero) { const s = small ? Math.min(r.h * .66, r.w * .62) : .56; it.view = { d: NEAR * it.h / s, yaw: 0, pitch: -.1, sx: small ? 0 : .19 * A, sy: small ? r.y + .02 : .06, sea: -.66, f0: portrait ? -.5 : -.95, f1: portrait ? -.05 : -.3 }; return; }
      const words = Math.min(r.w * (portrait ? .94 : .74), r.h * .74 / (it.h / it.w));
      it.view = { d: NEAR * it.w / words, yaw: (it.key === "motion" ? .2 : -.2) * (portrait ? .5 : 1), pitch: -.12, sx: 0, sy: r.y + .02, sea: -it.h / 2 - .13, f0: it === last ? -.62 : portrait ? -.5 : -.76, f1: it === last ? -.12 : -.15 };
    });
  }

  /* ---------- movement ---------- */
  const around = { x: 0, y: 0 };                      /* where the mouse is, smoothed: you lean, and see round things */
  let time = 0, view = { a: 0, b: 1, e: 0 }, eye = null, busy = 0, birth = 0, kick = 0, ready_ = false, drawn = false, over = null;
  let segA = -1, segB = -1, spin = 9, nextSpin = 7, from = 0, stamp = 0;
  const finger = { x: 0, y: 0, vx: 0, vy: 0, r: 0 };
  const rings = Array.from({ length: 4 }, () => ({ x: 0, z: 0, age: 9, amp: 0 })); let ringN = 0;
  const splash = (x, z, amp) => { Object.assign(rings[ringN++ % 4], { x, z, age: 0, amp }); };
  const rot = (yaw, pitch) => { const c = Math.cos(yaw), s = Math.sin(yaw), p = Math.cos(pitch), q = Math.sin(pitch); return [c, 0, -s, s * q, p, c * q, s * p, -q, c * p]; };      /* columns of Ry * Rx */
  const turn = (m, v) => [0, 1, 2].map((i) => m[i] * v[0] + m[i + 3] * v[1] + m[i + 6] * v[2]), back = (m, v) => [0, 1, 2].map((i) => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2]);
  const flip = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

  /* the heavy drops at rest. Around the mark they circle and brush against it; under letters and frames they swell, stretch, let go and fall into the sea */
  const heavy = Array.from({ length: DROPS }, (_, i) => ({ i, t: i * .77, life: 3 + i * .37 % 1.6, spot: null, own: null }));
  function rest(h, it, m, dt, S) {
    const i = h.i;
    if (it === hero && i < 5) { const a = time * (.34 + i * .07) * (i % 2 ? 1 : -1) + i * 2.1, l = [.62, .7, .56, .8, .66][i], tilt = [.5, -.7, 1.2, -.2, .9][i]; return [Math.cos(a) * l, Math.sin(a) * l * Math.sin(tilt) * .8, Math.sin(a) * l * Math.cos(tilt), [.075, .05, .062, .036, .044][i]]; }
    if (it.work && i < 3) {                         /* beads that run along the frame */
      const w = it.w + RIM * 2.4, l = it.h + RIM * 2.4, P = 2 * (w + l); let q = ((time * (.05 + i * .018) * (i % 2 ? -1 : 1) + i * .37) % 1 + 1) % 1 * P; const x = q < w ? [q - w / 2, l / 2] : (q -= w) < l ? [w / 2, l / 2 - q] : (q -= l) < w ? [w / 2 - q, -l / 2] : [-w / 2, (q -= w) - l / 2];
      return [...turn(m, [...x, -.004]), .017 + .006 * i + .006 * Math.sin(time * 1.7 + i)];
    }
    if (h.own !== it || h.t > h.life + 2) { h.own = it; h.t = -i * .3 % 1.5; h.spot = it.low[Math.random() * it.low.length | 0]; h.wet = false; }
    h.t += dt; const g = clamp(h.t / h.life), r = S * (.011 + .004 * (i % 3)) * smooth(0, .7, g), f = Math.max(0, h.t - h.life), p = turn(m, [h.spot[0], h.spot[1], 0]);
    p[1] += r * (it.work ? -.5 : .4) - r * 1.5 * g * g - f * .04 - f * f * 1.9;
    const sea = it.view.sea; if (p[1] < sea && !h.wet) { h.wet = true; splash(p[0], p[2], 1); }
    return [...p, h.wet ? 0 : r];
  }
  /* on the way they gather, whirl round each other, and part again */
  const whirl = (i, S, e) => { const a = i * 2.4 + time * .55 + e * 5.5, l = S * (.1 + .24 * ((i * .618) % 1)); return [Math.cos(a) * l * 1.25, S * (.2 * Math.sin(i * 1.9 + time * .5 + e * 4) + .02), Math.sin(a) * l, S * (.05 + .062 * ((i * .37 + .2) % 1))]; };

  /* the other version of a work: a wave of metal crosses the print and leaves it behind */
  function vary(it, on, dt) {
    const n = it.slots.length;
    if (on && !reduced) {
      if (!it.next) it.next = time + 3;
      if (!it.wipe && time > it.next && it.slots[(it.cur + 1) % n].t) it.wipe = 1e-3;
    } else if (!it.wipe) it.next = 0;
    if (it.wipe && (it.wipe += dt / 2.1) >= 1) { it.wipe = 0; it.cur = (it.cur + 1) % n; it.next = time + 4.2; sharpen(it); }
  }

  /* ---------- frame ---------- */
  const front = () => items[view.e < .5 ? view.a : view.b], ease = (x) => smooth(0, 1, x);
  /* from a point of the screen to the plane of what stands there, in its own axes */
  function touch(it, cx, cy) {
    if (!eye) return null; const s = [(cx / W - .5) * A - eye.sx, .5 - cy / H - eye.sy], d = turn(eye.cam, [s[0], s[1], -NEAR]), m = eye.m[it.i]; if (!m) return null;
    const o = back(m, turn(eye.cam, [0, 0, eye.d])), r = back(m, d); if (r[2] > -1e-3) return null; const k = (it.deep - o[2]) / r[2]; return [o[0] + r[0] * k, o[1] + r[1] * k];
  }
  const R = {
    /* v: { a, b, e } = between which stops, and how far */
    frame(dt, v, mouse, ready) {
      const t0 = performance.now(); if (dead || !G || gl.isContextLost()) return;
      if (!G.ready) { try { G.ready = built(); } catch (e) { dead = true; console.warn(e); fail(); } if (!G.ready) return; }
      if (reduced) dt = 0; time += dt;
      view = v.b < v.a ? { a: v.b, b: v.a, e: 1 - v.e } : v;        /* going back is the same road, the other way */
      if (reduced) view = { ...view, e: view.e < .5 ? 0 : 1 };
      ready_ = ready; if (ready) birth = reduced ? 1 : Math.min(1, birth + dt / 2.6);
      let a = items[view.a], b = items[view.b], e = view.e;
      /* at first there is only a handful of drops, that become the mark */
      if (view.a === 0 && birth < 1) { if (e < .02) { b = a; e = mix(.4, 1, birth); } else birth = 1; }
      if (segA !== a.i || segB !== b.i) { segA = a.i; segB = b.i; sharpen(a); sharpen(b); }
      busy = Math.sin(Math.PI * clamp(e)); kick *= Math.exp(-dt * 1.7);
      const sway = fine || reduced ? 0 : 1; around.x = reduced ? 0 : sway ? .5 * Math.sin(time * .45) : mouse.x; around.y = reduced ? 0 : sway ? .3 * Math.cos(time * .37) : mouse.y;
      const o = {}; VIEW.forEach((k) => { o[k] = mix(a.view[k], b.view[k], k === "sea" ? e : ease(e)); }); o.d *= 1 + .16 * busy;
      const S = Math.min(1, A * 1.3) * o.d / NEAR, cam = rot(-around.x * .13, Math.min(-.03, o.pitch + around.y * .05));

      if ((nextSpin -= dt) < 0) { spin = 0; nextSpin = 11; } spin += dt / 2.6;
      const own = (it, k) => it === hero ? rot(.42 * Math.sin(time * .42) - .12 + around.x * .22 + TAU * ease(spin) + k, .1 * Math.sin(time * .31))
        : it.work ? rot(it.view.yaw + .07 * Math.sin(time * .5) + around.x * .1 + k, .02 * Math.sin(time * .37)) : rot(it.view.yaw + .1 * Math.sin(time * .38) + around.x * .14 + k, .05 * Math.sin(time * .29) - .03);
      const mA = own(a, ease(e) * 1.5), mB = a === b ? mA : own(b, -(1 - ease(e)) * 1.6);
      if (a === b) { const q = own(a, -(1 - ease(e)) * 1.6); mA.splice(0, 9, ...q); }
      eye = { cam, d: o.d, sx: o.sx, sy: o.sy, m: { [a.i]: mA, [b.i]: mB } };
      items.forEach((it) => { if (it.work) vary(it, it === front() && busy < .1, dt); });

      /* a drop of metal follows the mouse, a little late */
      const P = NEAR, s = [mouse.x * A / 2 - o.sx, mouse.y / 2 - o.sy], ray = turn(cam, [s[0], s[1], -P]), pos = turn(cam, [0, 0, o.d]), z0 = front().work ? .05 : .1, q = (z0 - pos[2]) / ray[2], tx = pos[0] + ray[0] * q, ty = pos[1] + ray[1] * q;
      for (let t = Math.min(dt, .05); t > 1e-5; t -= 1 / 120) { const h = Math.min(t, 1 / 120); finger.vx += ((tx - finger.x) * 60 - finger.vx * 10) * h; finger.vy += ((ty - finger.y) * 60 - finger.vy * 10) * h; finger.x += finger.vx * h; finger.y += finger.vy * h; }
      finger.r += ((fine && !reduced && over !== null && busy < .5 ? S * (front().work ? .016 : .034) : 0) - finger.r) * (1 - Math.exp(-dt * 5));

      const m = smooth(.05, .4, e) * smooth(.95, .6, e), D = new Float32Array(DROPS * 4);
      heavy.forEach((h, i) => {
        if (i === DROPS - 1) { D.set([finger.x, finger.y, z0, finger.r], i * 4); return; }
        const it = e < .5 ? a : b, r = rest(h, it, it === a && a !== b ? mA : mB, dt, S), w = whirl(i, S, e); D.set(r.map((x, k) => mix(x, w[k], m)), i * 4);
      });
      const ring = new Float32Array(16); rings.forEach((r, i) => { r.age += dt; ring.set([r.x, r.z, r.age, r.age < 4 ? r.amp : 0], i * 4); });

      /* everything the shaders want to know */
      const goneA = a === b ? 1 : smooth(0, .46, e), goneB = 1 - smooth(.54, 1, e), warm = 1 - mix(a.work ? 1 : 0, b.work ? 1 : 0, smooth(.2, .8, e)), Q = LEVELS[level], still = a.work || b.work;
      const print = (it) => [it.wipe || 0, .017, over === it ? 1 : 0, 1], Z = (it, gone) => [it.deep, gone, it.seed, (it.work ? 0 : reduced ? 0 : .0045 * S) + kick * .035 * S * (it.work ? .3 : 1)];
      const slot = (it, n) => it.work ? it.slots[(it.cur + n) % it.slots.length] : null, pic = (s, k) => (s && s[k]) || G.blank;
      const U = {
        uRes: [RW, RH], uShift: [o.sx, o.sy], uD: o.d, uNear: NEAR, uSea: o.sea, uFade: [o.f0, o.f1], uS: S, uAsp: A, uTime: time % 1000, uE: smooth(.15, .85, e), uWarm: warm, uPan: [around.x * -.018, around.y * -.018], uVoid: VOID, uEmber: EMBER,
        uCam: cam, uRA: flip(mA), uRB: flip(mB), uSA: a.S, uSB: b.S, uZA: Z(a, goneA), uZB: Z(b, a !== b && e <= 0 ? 1 : goneB), uPAk: print(a), uPBk: print(b), uK: S * mix(.034, .1, m), uBoil: .035 * S,
        uSdfA: a.sdf || G.blank, uSdfB: b.sdf || G.blank, uPA: pic(slot(a, 0), "t"), uNA: pic(slot(a, 1), "t"), uPB: pic(slot(b, 0), "t"), uNB: pic(slot(b, 1), "t"), uGA: pic(slot(a, 0), "amb"), uHA: pic(slot(a, 1), "amb"), uGB: pic(slot(b, 0), "amb"), uHB: pic(slot(b, 1), "amb"),
        uKA: a.work ? [slot(a, 0).gain, 0] : [0, 1], uKB: b.work ? [slot(b, 0).gain, 0] : [0, 1], uFA: a.work ? [slot(a, 1).gain, ease(a.wipe || 0)] : [0, 0], uFB: b.work ? [slot(b, 1).gain, ease(b.wipe || 0)] : [0, 0],
        uDrop: D, uRing: ring, uSteps: Q.steps, uSelf: Q.self, uWater: Q.water, uPx: 1 / (RH * NEAR), uRest: (still ? 34 : 60) / COUNT * (fine ? 1 : .6)
      };
      draw(U, a, b, e); drawn = U;

      /* adapt */
      perf.acc += Math.max(dt, (performance.now() - t0) / 1000); perf.n++;
      if (perf.acc > .9) {
        const each = perf.acc / perf.n, late = each > 1 / 40, very = each > 1 / 22; perf.acc = perf.n = 0; perf.slow = late ? perf.slow + (very ? 2 : 1) : 0; trial = late ? -99 : trial + 1;
        if (perf.slow >= 2 && level < LEVELS.length - 1) { level = Math.min(LEVELS.length - 1, level + (very ? 2 : 1)); perf.slow = 0; R.resize(); }
        else if (fine && level === 1 && trial === 4) { level = 0; R.resize(); }
      }
    },
    get calm() { return reduced; },
    /* what is under a point of the screen: the work, or the title */
    hit(cx, cy) {
      over = null; if (busy > .3) return null; const it = front(), p = touch(it, cx, cy); over = undefined; if (!p) return null;
      const pad = it.work ? .01 : 0; if (Math.abs(p[0]) > it.w / 2 + pad || Math.abs(p[1]) > it.h / 2 + pad) return null;
      over = it; return { key: it.key, x: cx, y: cy, work: it.work || null };
    },
    point(on) { if (!on && over && over.key) over = undefined; },
    /* a click on the mark or on a title: it shakes, and splashes */
    shock() { if (reduced) return; kick = 1; splash(0, .1, 1.6); const f = front(); if (f === hero && spin > 1) { spin = 0; nextSpin = 11; } },
    redraw() { write(); layout(); },
    resize() {
      const p = portrait; W = innerWidth; H = innerHeight; A = W / H; portrait = A < 1;
      const k = Math.min(Math.min(devicePixelRatio || 1, 2), Math.sqrt(LEVELS[level].px / (W * H))); RW = Math.max(2, Math.round(W * k)); RH = Math.max(2, Math.round(H * k));
      canvas.width = RW; canvas.height = RH; if (p !== portrait) write(); layout(); frames();
      if (drawn && G && G.ready) { Object.assign(drawn, { uRes: [RW, RH], uAsp: A, uPx: 1 / (RH * NEAR) }); draw(drawn, ...shown); }      /* a new size wipes the canvas: never leave it empty */
    }
  };
  let shown = [], dead = false;
  function frames() { if (!G) return; ["main", "b1", "b2", "b3", "b4"].forEach((k) => drop(G[k])); G.main = target(RW, RH, true); const q = (n) => [Math.max(2, RW / n | 0), Math.max(2, RH / n | 0)]; G.b1 = target(...q(4)); G.b2 = target(...q(8)); G.b3 = target(...q(16)); G.b4 = target(...q(32)); }
  function screen(t) { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null); gl.viewport(0, 0, t ? t.w : RW, t ? t.h : RH); gl.bindVertexArray(G.empty); }
  function draw(U, a, b, e) {
    shown = [a, b, e];
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true);
    screen(G.main); use(G.body, U); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthFunc(gl.LESS); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    use(G.spray, { ...U, uE: e }); gl.bindVertexArray(G.vao);
    [[G.quad, 2, 0], [a.buf, 3, 1], [b.buf, 3, 1], [G.seeds, 4, 1]].forEach(([buf, n, div], i) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(i, div); });
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, COUNT);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    [[G.main, G.b1, 1.2], [G.b1, G.b2, 0], [G.b2, G.b3, 0], [G.b3, G.b4, 0]].forEach(([s, t, cut]) => { screen(t); use(G.down, { uT: s.t, uCut: cut }); gl.drawArrays(gl.TRIANGLES, 0, 3); });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); [[G.b4, G.b3], [G.b3, G.b2], [G.b2, G.b1]].forEach(([s, t]) => { screen(t); use(G.up, { uT: s.t, uCut: 1 }); gl.drawArrays(gl.TRIANGLES, 0, 3); }); gl.disable(gl.BLEND);
    screen(null); use(G.out, { uT: G.main.t, uB1: G.b1.t, uBloom: .15 }); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); G = null; });
  canvas.addEventListener("webglcontextrestored", () => { items.forEach((it) => { it.sdf = it.buf = null; }); build(); frames(); });

  write(); build(); R.resize();
  items.forEach((it) => { if (it.work) it.slots.forEach((s) => load(s, s.url)); });
  return R;
}

/* NOBODYHATERR® — the stage.
   One matter: a huge sheet of satin, orange and red. The mark and the titles stand up under it, as if something
   pushed from behind. Between two works the veil crosses the whole screen in great folds, covers the one, and
   uncovers the other. The scroll drives the change; time only stirs the cloth.

   The cloth is a grid of points lifted by one height function (CLOTH), the same on the way in (where the points are)
   and on the way out (how each pixel turns to the light, and what shades it). Plain WebGL 2, no library.
   Units: a poster is 1 high and stands around the origin, in the plane z = 0; it is the camera that turns. */
import GLYPHS from "./archivo-3d.js";

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2, FOV = 34, NEAR = .5 / Math.tan(FOV * Math.PI / 360);      /* at this distance, 1 unit fills the height of the screen */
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
  const pad = .4, hx = w / 2 + pad, hy = h / 2 + pad, W = res, H = Math.round(res * hy / hx / 2) * 2, cell = 2 * hx / W;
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
  /* and how much of the shape is around each point: the same outline, very blurred. The cloth slopes away along this */
  let q = new Float32Array(N); for (let k = 0; k < N; k++) q[k] = px[k * 4 + 3] / 255;
  const rad = Math.max(1, Math.round(.05 / cell));
  for (let n = 0; n < 6; n++) {
    const p = new Float32Array(N), [len, rows, step, line] = n % 2 ? [H, W, W, 1] : [W, H, 1, W];
    for (let r = 0; r < rows; r++) { let sum = 0; for (let i = -rad; i < len; i++) { if (i + rad < len) sum += q[r * line + (i + rad) * step]; if (i - rad - 1 >= 0) sum -= q[r * line + (i - rad - 1) * step]; if (i >= 0) p[r * line + i * step] = sum / (2 * rad + 1); } }
    q = p;
  }
  return { data: f, soft: q, W, H, hx, hy };
}

/* ================================================================ shaders */
/* The height of the cloth over the plane of the works, at a point p of that plane. */
const CLOTH = `
  uniform float uTime, uS, uOff, uAmp, uWind, uFlat; uniform vec4 uSA, uSB, uFront, uRipple; uniform vec2 uLift, uHalf; uniform sampler2D uFA, uFB;
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6. - 15.) + 10.); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float crest(float x){ float s = .5 + .5 * sin(x); return s * s * (1.6 - .6 * s); }
  /* long folds that run together and part again: a wave whose lines are bent by a slow noise */
  float folds(vec2 p){
    float n = noise(p * 1.25 + vec2(uTime * .045, 0.)), k = noise(p * vec2(2.1, .9) + vec2(7.3, uTime * .05)), g = noise(p * vec2(4.3, 1.9) + vec2(k * 2., 3.1 - uTime * .06));
    float a = p.x * 7.4 + p.y * 3.2 + n * 9. + uTime * .15, b = p.x * 14. - p.y * 2.2 + n * 11. + k * 7. - uTime * .12;
    return .6 * crest(a) * (.35 + .9 * k) + .24 * crest(b) * (.25 + 1.1 * g) + .07 * crest(b * 2.1 + g * 9.) * n + .35 * n;
  }
  /* x: how much p is on a shape, 0 to 1. y: how much of it is around. S: half width, half height, 0 letters 1 a print, how much it stands out */
  vec2 on(sampler2D t, vec2 p, vec4 S){
    if (S.z > .5) { vec2 q = smoothstep(S.xy + .16, S.xy - .06, abs(p)); return vec2(0., q.x * q.y); }
    if (abs(p.x) > S.x || abs(p.y) > S.y) return vec2(0.);
    vec2 v = texture(t, p / S.xy * .5 + .5).rg; return vec2(smoothstep(.045, -.055, v.x) * .84 + min(.16, max(-v.x, 0.) * 1.2), v.y);
  }
  float gOn, gNear;
  float height(vec2 p){
    vec2 m = (p - vec2(uOff, 0.)) / uS; float h, taut = 0., up_ = 0.;
    if (uFlat < .5) {
      float x = (p.x + .22 * p.y - uFront.x) / uS, gone = uFront.y > 0. ? smoothstep(.22, -.22, x) : 1., come = uFront.y > 0. ? 1. - gone : 1.;
      gOn = gNear = 0.;
      if (uLift.x > 0.) { vec2 d = on(uFA, p, uSA) * uLift.x * gone; up_ += uSA.w * (.62 * d.x + .38 * d.y); gOn += d.x; gNear += d.y; taut = max(taut, uSA.z > .5 ? d.y * .5 : min(1., d.y * 1.7)); }
      if (uLift.y > 0.) { vec2 d = on(uFB, p, uSB) * uLift.y * come; up_ += uSB.w * (.62 * d.x + .38 * d.y); gOn += d.x; gNear += d.y; taut = max(taut, uSB.z > .5 ? d.y * .5 : min(1., d.y * 1.7)); }
      h = folds(m);
      up_ += uFront.y * uS * exp(-x * x * 5.) * (.8 + .4 * noise(p * 1.5));                 /* a wave of wind that carries one title away and leaves the other */
      if (uWind > 0.) { float n = noise(m * 1.4 + 3.), a = m.x * 4.6 + m.y * 1.6 + n * 3. + uTime * .5 + 1.2 * sin(m.y * 1.7 + uTime * .4); h += uWind * (1.35 * crest(a) + .5 * crest(a * 2.3 + n * 5. + m.y * 2.) * (.3 + n) + .13 * crest(a * 5.1 + n * 12.)); }
      if (uRipple.w > 0.) { float l = length(p - uRipple.xy), r = l - uRipple.z * .8; up_ += uRipple.w * .05 * sin(r * 22.) * exp(-r * r * 22.) * exp(-uRipple.z * 1.3); }
    } else { h = folds(m); gOn = gNear = 0.; }
    return h * uAmp * uS * (1. - .93 * taut) + up_;
  }`;
const VIEW = `
  uniform mat3 uCam; uniform float uD, uNear, uAsp; uniform vec2 uShift;
  vec4 seen(vec3 w){ vec3 v = w * uCam - vec3(0., 0., uD); float z = -v.z; return vec4((v.xy * uNear + uShift * z) * vec2(2. / uAsp, 2.), z * 1.00251 - .10025, z); }`;
/* the lamps: one key light, low, that follows the shape on stage; the text of the page stays in the shade */
const LAMP = `
  uniform vec3 uKey; uniform vec4 uSpot, uShade; uniform vec2 uRes; uniform float uAspF, uGain;
  float lamp(){ vec2 s = gl_FragCoord.xy / uRes - .5, q = (s * vec2(uAspF, 1.) - uSpot.xy) / uSpot.zw; float l = mix(.1, 1., exp(-dot(q, q)));
    float t = smoothstep(uShade.x, uShade.y, s.y) + (uAspF > 1.05 ? smoothstep(uShade.z, uShade.w, s.x) : 0.); return uGain * l * mix(.07, 1., clamp(t, 0., 1.)) * mix(.25, 1., smoothstep(.5, .36, s.y)) * mix(.2, 1., smoothstep(-.5, -.3, s.y)); }`;
const SILK_VS = `#version 300 es
  precision highp float; precision highp sampler2D; layout(location = 0) in vec2 a; out vec2 vQ; out vec2 vA; out vec3 vW; uniform float uZ;
  ${CLOTH} ${VIEW}
  void main(){
    vec2 q = (a * 2. - 1.) * uHalf + vec2(uOff, 0.), p = q;
    if (uFlat < .5) {                                                          /* the hems lag behind, and flutter */
      float hem = pow(abs(a.x * 2. - 1.), 6.) * uWind; p.x += uS * uWind * (.34 * sin(q.y / uS * 2.6 + uTime * .7) + .16 * sin(q.y / uS * 6.1 - uTime)) ;
      vW = vec3(p, uZ + height(q) + hem * uS * .16 * sin(q.y / uS * 7. + uTime * 1.4));
    } else vW = vec3(p, uZ + height(q));
    vQ = q; vA = a; gl_Position = seen(vW);
  }`;
const SILK_FS = `#version 300 es
  precision highp float; precision highp sampler2D; in vec2 vQ; in vec2 vA; in vec3 vW; out vec4 o; uniform vec3 uEye; uniform vec4 uPoster; uniform int uShadow;
  ${CLOTH} ${LAMP}
  void main(){
    float e = max(.0035 * uS, length(fwidth(vQ)) * .7), h = height(vQ), on_ = gOn, near_ = gNear, dx = (height(vQ + vec2(e, 0.)) - h) / e, dy = (height(vQ + vec2(0., e)) - h) / e;
    vec3 n = normalize(vec3(-dx, -dy, 1.)), v = normalize(uEye - vW), l = uKey; float back = 0.; if (dot(n, v) < 0.) { n = -n; back = 1.; }
    /* the shade the folds throw on each other */
    float sh = 1.; for (int i = 1; i <= 6; i++) { if (i > uShadow) break; float t = uS * .018 * float(i * i) * .55 + .008; sh = min(sh, 1. - smoothstep(0., .035 * uS + t * .22, height(vQ + l.xy * t) - h - l.z * t)); }
    float nl = dot(n, l), nv = max(dot(n, v), 0.), dif = max(nl, 0.) * sh, soft_ = max(.5 + .5 * nl, 0.);
    vec3 hv = normalize(l + v), warp = normalize(vec3(1., 0., dx)), weft = normalize(vec3(0., 1., dy));
    /* satin: the light runs along the threads */
    float s1 = pow(max(1. - dot(warp, hv) * dot(warp, hv), 0.), 22.), s2 = pow(max(1. - dot(weft, hv) * dot(weft, hv), 0.), 5.), sat = s1 * s2 * sh * smoothstep(-.05, .3, nl);
    float low = mix(smoothstep(-.05, .55, h / (uAmp * uS)), 1., clamp(on_ * 1.4, 0., 1.)), in_ = uFlat > .5 ? .6 : 1.;                              /* it is darker at the bottom of a fold */
    vec3 deep = vec3(.20, .0035, .002), red = vec3(.95, .032, .006), warm = vec3(1.15, .19, .025), c = mix(deep, red, smoothstep(.0, .5, dif)); c = mix(c, warm, smoothstep(.45, 1., dif));
    c *= (.025 + .07 * soft_ * soft_ + .95 * dif * dif + .12 * dif) * mix(.45, 1., low);
    c += vec3(1., .25, .05) * sat * .8 * in_ + vec3(1., .27, .06) * pow(max(dot(n, hv), 0.), 16.) * sh * .32 * in_ + vec3(1., .78, .58) * pow(max(dot(n, hv), 0.), 110.) * sh * .55 * in_;
    c += vec3(.8, .035, .012) * pow(1. - nv, 3.) * .3 + vec3(.62, .02, .012) * pow(max(dot(n, normalize(vec3(.86, -.3, .28))), 0.), 3.) * .4;      /* a red lamp on the other side */
    if (uSA.z + uSB.z < 1.5) c *= mix(1. - .72 * smoothstep(.02, .3, near_), 1.3, smoothstep(.2, .75, on_)); c += warm * smoothstep(.3, .8, on_) * (.05 + .1 * soft_);                   /* and at the foot of the letters */
    c = mix(c, c * .5 + deep * .04, back);
    float hem = min(vA.x, 1. - vA.x) * uHalf.x * 2. / uS; if (uFlat < .5) c *= 1. + .5 * smoothstep(.006, .003, abs(hem - .008));
    if (uFlat > .5) { vec2 q = abs(vW.xy - vec2(.16, -.2)) - uPoster.xy; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.); c *= 1. - .8 * uPoster.z * smoothstep(.45, -.25, d); }      /* the shadow of the work */
    o = vec4(c * lamp(), 1.);
  }`;
/* a work: a large print, that breathes a little, and shivers when the veil leaves it */
const PRINT = `
  uniform vec4 uP; uniform float uTime, uShiver;      /* half width, half height, turn to the other version, distance */
  float bend(vec2 p){ return .012 * sin(p.x * 3.1 + p.y * 1.7 + uTime * .7) + uShiver * .05 * sin(p.x * 5. - p.y * 2. + uTime * 2.2); }
  float seam(vec2 p){ return p.x + .12 * p.y - mix(-1.5, 1.5, uP.z) * uP.x; }
  float wave(vec2 p){ if (uP.z <= 0. || uP.z >= 1.) return 0.; float x = seam(p) / .16; return .1 * exp(-x * x); }`;
const PRINT_VS = `#version 300 es
  precision highp float; layout(location = 0) in vec2 a; out vec2 vQ; out vec3 vW; ${PRINT} ${VIEW}
  void main(){ vQ = (a * 2. - 1.) * uP.xy; vW = vec3(vQ, bend(vQ) + wave(vQ) + uP.w); gl_Position = seen(vW); }`;
const PRINT_FS = `#version 300 es
  precision highp float; precision highp sampler2D; in vec2 vQ; in vec3 vW; out vec4 o; uniform sampler2D uT, uN; uniform vec3 uEye, uKey; uniform vec4 uVeil; ${PRINT}
  void main(){
    float e = .004, h = bend(vQ) + wave(vQ); vec3 n = normalize(vec3(h - bend(vQ + vec2(e, 0.)) - wave(vQ + vec2(e, 0.)), h - bend(vQ + vec2(0., e)) - wave(vQ + vec2(0., e)), e)), v = normalize(uEye - vW), hv = normalize(uKey + v);
    vec2 uv = vec2(vQ.x, -vQ.y) / uP.xy * .5 + .5; vec3 c = uP.z > 0. && seam(vQ) < 0. ? texture(uN, uv).rgb : texture(uT, uv).rgb;
    c *= .94 * clamp(1. + (dot(n, uKey) - uKey.z) * 1.5, .35, 1.25); c += vec3(1., .8, .66) * .05 * pow(max(dot(n, hv), 0.), 40.);
    float x = min(abs(vQ.x - uVeil.x), abs(vQ.x - uVeil.y)); c *= 1. - .7 * uVeil.z * exp(-x * x * 9.);                /* the shadow of the veil, just before and just after */
    o = vec4(c, 1.);
  }`;
const SCREEN_VS = `#version 300 es
  out vec2 vP; void main(){ vP = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); gl_Position = vec4(vP, 0., 1.); }`;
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

  /* Quality adapts to the machine: fewer pixels and shorter shadows when frames come in late. It never steps back up, so it never oscillates. */
  const LEVELS = [{ px: 4.4e6, shadow: 6, aa: 4 }, { px: 2.6e6, shadow: 6, aa: 4 }, { px: 1.6e6, shadow: 5, aa: 4 }, { px: 9e5, shadow: 4, aa: 2 }, { px: 4.5e5, shadow: 3, aa: 2 }];
  const perf = { acc: 0, n: 0, slow: 0 }; let level = fine ? 1 : 2, trial = 0;      /* on a computer, the best is tried once, after a few seconds without a late frame */
  const FIELD = fine ? 768 : 512, NX = fine ? 420 : 240, NY = fine ? 220 : 160;

  /* ---------- the graphics card: everything here can be built again if the browser takes it back ---------- */
  let G = null, dead = false, drawn = null;
  function program(vs, fs) {
    const p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([t, s]) => { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); });
    gl.linkProgram(p); return { p, u: null };
  }
  /* the drivers may take a while to build them: they do it aside, and the page goes on. True once all are there */
  function built() {
    const all = [G.silk, G.print, G.down, G.up, G.out], aside = gl.getExtension("KHR_parallel_shader_compile");
    if (aside && all.some(({ p }) => !gl.getProgramParameter(p, aside.COMPLETION_STATUS_KHR))) return false;
    all.forEach((P) => {
      const { p } = P; if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { if (gl.isContextLost()) return; throw new Error(gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join("\n")); }
      P.u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); P.u[a.name] = { at: gl.getUniformLocation(p, a.name), type: a.type }; }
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
  const tex = (min) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); [[gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, x]) => gl.texParameteri(gl.TEXTURE_2D, k, x)); return t; };
  function picture(img) {
    const t = tex(gl.LINEAR_MIPMAP_LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    const e = gl.getExtension("EXT_texture_filter_anisotropic"); if (e) gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return t;
  }
  function target(w, h) {
    const t = tex(gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, ...(G.half ? [gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE]), null);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h };
  }
  /* where the scene is drawn: several samples a pixel, with depth */
  function canvasOf(w, h, aa) {
    const kind = G.half ? gl.RGBA16F : gl.RGBA8, most = gl.getInternalformatParameter(gl.RENDERBUFFER, kind, gl.SAMPLES), n = Math.min(aa, most && most.length ? most[0] : 0), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    const r = [[kind, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([k, at]) => { const b = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, b); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, k, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, b); return b; });
    return { f, r, w, h };
  }
  const drop = (o) => { if (!o) return; if (o.t) gl.deleteTexture(o.t); if (o.r) o.r.forEach((b) => gl.deleteRenderbuffer(b)); gl.deleteFramebuffer(o.f); };
  /* a grid of nx by ny cells over the unit square */
  function grid(nx, ny) {
    const p = new Float32Array((nx + 1) * (ny + 1) * 2), id = new Uint32Array(nx * ny * 6); let k = 0;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { p[k++] = i / nx; p[k++] = j / ny; }
    k = 0; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; id.set([a, a + 1, b, b, a + 1, b + 1], k); k += 6; }
    const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, p, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, id, gl.STATIC_DRAW); gl.bindVertexArray(null); return { v, n: id.length };
  }
  function build() {
    G = { half: !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")) };
    G.silk = program(SILK_VS, SILK_FS); G.print = program(PRINT_VS, PRINT_FS); G.down = program(SCREEN_VS, DOWN_FS); G.up = program(SCREEN_VS, UP_FS); G.out = program(SCREEN_VS, OUT_FS);
    G.cloth = grid(NX, NY); G.sheet = grid(48, 48); G.empty = gl.createVertexArray();
    const n = document.createElement("canvas"); n.width = n.height = 2; const x = n.getContext("2d"); x.fillStyle = "#141416"; x.fillRect(0, 0, 2, 2); G.blank = picture(n);
    items.forEach((it) => { if (it.field) upload(it); if (it.slots) it.slots.forEach((s) => { s.t = s.img ? picture(s.img) : null; }); });
  }
  function upload(it) {
    const f = it.field; if (it.sdf) gl.deleteTexture(it.sdf); it.sdf = tex(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, f.W, f.H, 0, gl.RG, gl.FLOAT, f.flip);
  }

  /* ---------- pictures ---------- */
  /* the small picture is there first; the full one replaces it when its turn comes, if the screen can show the difference */
  function load(slot, url) { const img = new Image(); img.decoding = "async"; img.onload = () => { const old = slot.t; slot.img = img; slot.h = img.naturalHeight; if (!G) return; slot.t = picture(img); if (old) gl.deleteTexture(old); }; img.src = url; }
  function sharpen(it) {
    if (!it || !it.work) return;
    [it.cur, (it.cur + 1) % it.slots.length].forEach((k) => { const s = it.slots[k]; if (s.full || !s.img || !/-s\.webp$/.test(s.url) || s.h >= focusH(it) * RH * 1.05) return; s.full = true; load(s, s.url.replace("-s.webp", ".webp")); });
  }

  /* ---------- what stands on stage ---------- */
  const items = stops.map((s, i) => {
    const it = { i, key: s.key };
    if (s.w) {
      const w = s.w, r = w.ratio[0] / w.ratio[1], h = r > 1.3 ? .8 : 1;
      Object.assign(it, { work: w, r, h, w: r * h, slots: w.tex.map((url) => ({ url, t: null, h: 0 })), cur: 0, wipe: 0, next: 0 });
      it.S = [it.w / 2, it.h / 2, 1, .07];
    }
    return it;
  });
  const hero = items[0], last = items[items.length - 1];
  function shapeOf(it, o, w) {
    const h = o.h * w, f = inflate(o.rings.map((r) => r.map(([a, b]) => [a * w, b * w])), it === hero ? 420 / 562 : w, h, it === hero ? FIELD * .75 | 0 : FIELD);
    /* the first row of a texture is its lower one */
    f.flip = new Float32Array(f.data.length * 2); for (let j = 0, k = 0; j < f.H; j++) for (let i = 0; i < f.W; i++) { const q = (f.H - 1 - j) * f.W + i; f.flip[k++] = f.data[q]; f.flip[k++] = f.soft[q]; }
    it.field = f; it.w = it === hero ? 420 / 562 : w; it.h = h; it.S = [f.hx, f.hy, 0, it === hero ? .24 : .15]; if (G) upload(it);
  }
  function write() {
    items.forEach((it) => {
      if (it.work) return; if (it === hero) { if (!it.field) shapeOf(it, markOutline(), 1); return; }
      const lines = it.key === "intro" ? [T("wall.t1"), T("wall.t2")] : it.key === "end" ? [T("end.t1"), T("end.t2")] : [T("motion.t1")], k = lines.join("|") + portrait;
      if (it.said !== k) { it.said = k; shapeOf(it, lettering(lines), portrait ? 2 : 2.5); }
    });
  }

  /* ---------- how each of them is seen ---------- */
  const focusH = (it) => Math.min(portrait ? .5 : it.r > 1.3 ? .54 : .66, (portrait ? .82 : .58) * A / it.r);
  /* the space left for a title on screen */
  function room(it) {
    const gut = clamp(W * .04, 20, 56), top = (W > 900 ? 64 : 56) + 16, f = floor(it.key) || H * .7;
    return { w: (W - 2 * gut) / H, y: .5 - (top + f) / 2 / H, h: Math.max(.16, (f - top - 24) / H) };
  }
  /* how far, turned by how much, where on screen the middle of the shape falls; c0 to c1, r0 to r1: where, from below and from the left, the light comes back after the text */
  const VIEWS = ["d", "yaw", "pitch", "sx", "sy", "c0", "c1", "r0", "r1"];
  function layout() {
    let side = 1; const small = A < 1.05 || (W <= 900 && A < 1.35);
    items.forEach((it) => {
      if (it.work) { it.view = { d: NEAR * it.h / focusH(it), yaw: .34 * side, pitch: -.05, sx: portrait ? 0 : (it.r > 1.3 ? .14 : .1) * A, sy: portrait ? .1 : .01, c0: portrait ? -.4 : -.3, c1: portrait ? -.1 : .1, r0: -.3, r1: 0 }; side = -side; return; }
      const r = room(it);
      if (it === hero) { const s = small ? Math.min(r.h * .74, r.w * .72) : .66; it.view = { d: NEAR * it.h / s, yaw: .3, pitch: .12, sx: small ? 0 : .2 * A, sy: small ? r.y : .03, c0: portrait ? -.34 : -.3, c1: portrait ? .02 : .2, r0: -.14, r1: .1 }; return; }
      const words = Math.min(r.w * (portrait ? .94 : .78), r.h * .8 / (it.h / it.w));
      it.view = { d: NEAR * it.w / words, yaw: (it.key === "motion" ? .26 : -.26) * (portrait ? .4 : 1), pitch: .14, sx: 0, sy: r.y, c0: -.42, c1: -.08, r0: 2, r1: 3 };
    });
  }

  /* ---------- movement ---------- */
  const around = { x: 0, y: 0 };                      /* where the mouse is, smoothed: you lean, and the light leans with you */
  let time = reduced ? 6 : 0, view = { a: 0, b: 1, e: 0 }, eye = null, busy = 0, birth = 0, segA = -1, segB = -1, gust = 0;
  const ripple = { x: 0, y: 0, age: 9 };
  const rot = (yaw, pitch) => { const c = Math.cos(yaw), s = Math.sin(yaw), p = Math.cos(pitch), q = Math.sin(pitch); return [c, 0, -s, s * q, p, c * q, s * p, -q, c * p]; };      /* columns of Ry * Rx */
  const turn = (m, v) => [0, 1, 2].map((i) => m[i] * v[0] + m[i + 3] * v[1] + m[i + 6] * v[2]);
  const front = () => items[view.e < .5 ? view.a : view.b], ease = (x) => smooth(0, 1, x), glide = (x) => mix(clamp(x), ease(x), .6);

  /* the other version of a work: a wave runs through the print and leaves it behind */
  function vary(it, on, dt) {
    const n = it.slots.length; if (n < 2) return;
    if (on && !reduced) {
      if (!it.next) it.next = time + 3;
      if (!it.wipe && time > it.next && it.slots[(it.cur + 1) % n].t) it.wipe = 1e-3;
    } else if (!it.wipe) it.next = 0;
    if (it.wipe && (it.wipe += dt / 2.4) >= 1) { it.wipe = 0; it.cur = (it.cur + 1) % n; it.next = time + 4.2; sharpen(it); }
  }
  /* from a point of the screen to the plane of the works */
  function touch(cx, cy) {
    if (!eye) return null; const d = turn(eye.cam, [(cx / W - .5) * A - eye.sx, .5 - cy / H - eye.sy, -NEAR]); if (d[2] > -1e-3) return null;
    const k = -eye.at[2] / d[2]; return [eye.at[0] + d[0] * k, eye.at[1] + d[1] * k];
  }
  const R = {
    /* v: { a, b, e } = between which stops, and how far */
    frame(dt, v, mouse, ready) {
      const t0 = performance.now(); if (dead || !G || gl.isContextLost()) return;
      if (!G.ready) { try { G.ready = built(); } catch (e) { dead = true; console.warn(e); fail(); } if (!G.ready) return; }
      if (reduced) dt = 0; time += dt;
      view = v.b < v.a ? { a: v.b, b: v.a, e: 1 - v.e } : v;        /* going back is the same road, the other way */
      if (reduced) view = { ...view, e: view.e < .5 ? 0 : 1 };
      if (ready) birth = reduced ? 1 : Math.min(1, birth + dt / 3.2);
      const a = items[view.a], b = items[view.b], e = view.e, wa = !!a.work, wb = !!b.work;
      if (segA !== a.i || segB !== b.i) { segA = a.i; segB = b.i; sharpen(a); sharpen(b); }
      busy = Math.sin(Math.PI * clamp(e)); ripple.age += dt; gust += (busy - gust) * (1 - Math.exp(-dt * 3));
      const sway = fine || reduced ? 0 : 1; around.x = reduced ? 0 : sway ? .5 * Math.sin(time * .45) : mouse.x; around.y = reduced ? 0 : sway ? .3 * Math.cos(time * .37) : mouse.y;
      const o = {}; VIEWS.forEach((k) => { o[k] = mix(a.view[k], b.view[k], ease(e)); }); o.d *= 1 + .1 * busy;
      const cam = rot(o.yaw + around.x * .1 + (reduced ? 0 : .035 * Math.sin(time * .33)), o.pitch - around.y * .06 + (reduced ? 0 : .02 * Math.sin(time * .27)));
      eye = { cam, sx: o.sx, sy: o.sy, at: turn(cam, [0, 0, o.d]) };
      items.forEach((it) => { if (it.work) vary(it, it === front() && busy < .1, dt); });

      /* where the veil is: over the stage for a title, away for a work. It comes from the right and leaves by the left */
      const S = o.d / NEAR, reach = (A / 2 + Math.abs(o.sx)) * S, half = [Math.max(reach * 1.6, S * .9) + .3 * S, S * 1.1], way = half[0] + reach * 1.5 + .7 * S;
      const off = wa && wb ? 1 - 2 * glide(e) : wa ? 1 - glide(e / .82) : wb ? -glide((e - .18) / .82) : 0, there = (wa && e <= 0) || (wb && e >= 1) ? 0 : 1;
      const lift = wa && wb ? [1 - smooth(.42, .62, e), smooth(.38, .58, e)] : wa ? [1 - smooth(.5, .8, e), smooth(.62, 1, e)] : wb ? [1 - smooth(0, .36, e), smooth(.1, .4, e)] : [1, 1];
      if (a === hero) lift[0] *= reduced ? 1 : ease(birth);
      const wave = !wa && !wb && e > 0 && e < 1 ? [mix(1.5, -1.5, e) * reach, .34 * smooth(0, .18, e) * smooth(1, .82, e)] : [e < .5 ? -99 : 99, 0];
      if (!wa && !wb && !wave[1]) lift[e < .5 ? 1 : 0] = 0;

      const key = [-.66 + around.x * .22, .5 + around.y * .18, .52], kl = Math.hypot(...key), p = e < .5 ? a : b, still = wa || wb;
      const U = {
        uRes: [RW, RH], uAspF: A, uAsp: A, uCam: cam, uD: o.d, uNear: NEAR, uShift: [o.sx, o.sy], uEye: eye.at, uKey: key.map((x) => x / kl), uTime: time % 4000, uS: S, uShadow: LEVELS[level].shadow,
        uSpot: [o.sx * .9, o.sy + .03, portrait ? .75 : Math.max(.62, A * .42), portrait ? .5 : .62], uShade: [o.c0, o.c1, o.r0, o.r1], uGain: mix(a.work || a === hero ? 1 : 1.35, b.work || b === hero ? 1 : 1.35, ease(e)), uRipple: [ripple.x, ripple.y, ripple.age, ripple.age < 5 ? 1 : 0]
      };
      const veil = there && { uZ: .05 * S, uFlat: 0, uHalf: half, uOff: off * way, uAmp: .13, uWind: still ? smooth(0, .3, busy) : .35 * busy, uSA: a.S, uSB: b.S, uLift: lift, uFront: [...wave, 0, 0], uFA: a.sdf || G.blank, uFB: b.sdf || G.blank };
      const far = still && { uZ: -.75 * S, uFlat: 1, uHalf: [Math.max(reach * 2.3, S * 1.7), S * 1.5], uShadow: Math.min(3, LEVELS[level].shadow), uOff: 0, uAmp: .23, uWind: 0, uSA: [1, 1, 1, 0], uSB: [1, 1, 1, 0], uLift: [0, 0], uFront: [0, 0, 0, 0], uFA: G.blank, uFB: G.blank, uGain: .5, uPoster: p.work ? [p.w / 2, p.h / 2, 1, 0] : [1, 1, 0, 0] };
      const slot = (n) => p.slots[(p.cur + n) % p.slots.length].t || G.blank, edge = off * way;
      const work = p.work && { uP: [p.w / 2, p.h / 2, p.wipe || 0, 0], uShiver: gust * .5, uT: slot(0), uN: slot(1), uVeil: [edge - half[0], edge + half[0], there, 0] };
      drawn = { U, veil, far, work }; draw(drawn);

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
      if (busy > .3) return null; const it = front(), p = touch(cx, cy); if (!p || Math.abs(p[0]) > it.w / 2 || Math.abs(p[1]) > it.h / 2) return null;
      return { key: it.key, x: p[0], y: p[1], work: it.work || null };
    },
    point() {},
    /* a click on the mark or on a title: a ring runs through the cloth */
    shock(h) { if (!reduced) Object.assign(ripple, { x: h.x, y: h.y, age: 0 }); },
    redraw() { write(); layout(); },
    resize() {
      const p = portrait; W = innerWidth; H = innerHeight; A = W / H; portrait = A < 1;
      const k = Math.min(Math.min(devicePixelRatio || 1, 2), Math.sqrt(LEVELS[level].px / (W * H))); RW = Math.max(2, Math.round(W * k)); RH = Math.max(2, Math.round(H * k));
      canvas.width = RW; canvas.height = RH; if (p !== portrait) write(); layout(); frames();
      if (drawn && G && G.ready) { Object.assign(drawn.U, { uRes: [RW, RH], uAsp: A, uAspF: A }); draw(drawn); }      /* a new size wipes the canvas: never leave it empty */
    }
  };
  function frames() { if (!G) return; ["scene", "main", "b1", "b2", "b3", "b4"].forEach((k) => drop(G[k])); G.scene = canvasOf(RW, RH, LEVELS[level].aa); G.main = target(RW, RH); const q = (n) => [Math.max(2, RW / n | 0), Math.max(2, RH / n | 0)]; G.b1 = target(...q(4)); G.b2 = target(...q(8)); G.b3 = target(...q(16)); G.b4 = target(...q(32)); }
  function screen(t) { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null); gl.viewport(0, 0, t ? t.w : RW, t ? t.h : RH); gl.bindVertexArray(G.empty); }
  function draw({ U, veil, far, work }) {
    screen(G.scene); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.clearColor(.0027, .0027, .003, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const mesh = (P, m, v) => { use(P, { ...U, ...v }); gl.bindVertexArray(m.v); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0); };
    if (veil) mesh(G.silk, G.cloth, veil); if (work) mesh(G.print, G.sheet, work); if (far) mesh(G.silk, G.cloth, far);
    gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, G.scene.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, G.main.f); gl.blitFramebuffer(0, 0, RW, RH, 0, 0, RW, RH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    [[G.main, G.b1, .9], [G.b1, G.b2, 0], [G.b2, G.b3, 0], [G.b3, G.b4, 0]].forEach(([s, t, cut]) => { screen(t); use(G.down, { uT: s.t, uCut: cut }); gl.drawArrays(gl.TRIANGLES, 0, 3); });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); [[G.b4, G.b3], [G.b3, G.b2], [G.b2, G.b1]].forEach(([s, t]) => { screen(t); use(G.up, { uT: s.t, uCut: 1 }); gl.drawArrays(gl.TRIANGLES, 0, 3); }); gl.disable(gl.BLEND);
    screen(null); use(G.out, { uT: G.main.t, uB1: G.b1.t, uBloom: .1 }); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); G = null; });
  canvas.addEventListener("webglcontextrestored", () => { items.forEach((it) => { it.sdf = null; }); build(); frames(); });

  write(); build(); R.resize();
  items.forEach((it) => { if (it.work) it.slots.forEach((s) => load(s, s.url)); });
  return R;
}

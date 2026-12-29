/* NOBODYHATERR® — the stage.
   One space, and only solid things in it: the mark, the titles and the works. Each of them is a block whose edge
   pixels are pulled backwards into threads, so a poster drags its own colours behind it. The threads trail when
   the block moves. At a title the works circle around it; at a work they line up on a spiral, and the scroll turns it.
   Behind a title: flat blue. Behind a work: the same work, huge and out of focus.

   Units: 1 is the height of the screen, at the depth where the pieces stand (z = 0). */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Mesh, Group, BufferGeometry, Float32BufferAttribute, PlaneGeometry, ShaderMaterial, TextureLoader, CanvasTexture,
  SRGBColorSpace, NoColorSpace, LinearFilter, LinearMipmapLinearFilter, DoubleSide, Raycaster, Vector2, Vector3, Vector4, Color, ShapeUtils
} from "./vendor/three.min.js";
import GLYPHS from "./archivo-3d.js";

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

const FOV = 34, DIST = .5 / Math.tan(FOV * Math.PI / 360);
const ART = 0, RAISED = .75, MOTION = 1, TYPE = 2;    /* RAISED: a still picture, only part of which trembles (see `raise` in content.js) */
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
const inside = (p, [x, y]) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r; return r; };
/* polygons of one drawing, y up -> solids with their holes, solids counter-clockwise, holes clockwise */
function solids(polys) {
  const depth = polys.map((p) => polys.filter((q) => q !== p && Math.abs(area(q)) > Math.abs(area(p)) && inside(q, p[0]) && area(q) * area(p) < 0).length);
  const list = polys.map((p, i) => ({ p, i })).filter(({ i }) => depth[i] % 2 === 0).map(({ p }) => ({ outer: area(p) < 0 ? [...p].reverse() : p, holes: [] }));
  polys.forEach((p, i) => { if (depth[i] % 2) { const s = list.find((o) => inside(o.outer, p[0])); if (s) s.holes.push(area(p) > 0 ? [...p].reverse() : p); } });
  return list;
}
/* lines of text, each set to the same width: 1. The result is centred on 0 */
function lettering(lines) {
  const out = []; let y = 0;
  lines.forEach((text, n) => {
    let x = 0; const polys = [];
    for (const ch of text) {
      const g = GLYPHS[ch] || GLYPHS[ch.normalize("NFD")[0]] || GLYPHS[" "];
      solids(flatten(g[1], 6)).forEach((s) => polys.push([s, x])); x += g[0] - 14;
    }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    polys.forEach(([s, dx]) => s.outer.forEach(([a, b]) => { x0 = Math.min(x0, a + dx); x1 = Math.max(x1, a + dx); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }));
    const k = 1 / (x1 - x0), top = y - (n ? .028 : 0);
    const at = (dx) => ([a, b]) => [(a + dx - x0) * k - .5, top - (y1 - b) * k];
    polys.forEach(([s, dx]) => out.push({ outer: s.outer.map(at(dx)), holes: s.holes.map((h) => h.map(at(dx))) }));
    y = top - (y1 - y0) * k;
  });
  out.forEach((s) => [s.outer, ...s.holes].forEach((p) => p.forEach((q) => { q[1] -= y / 2; })));
  return { solids: out, w: 1, h: -y };
}
function markOutline() {
  const s = flatten(MARK, 10).map((p) => p.map(([x, y]) => [(x - 210) / 562, (281 - y) / 562]));
  const [o, h] = s;
  return { solids: [{ outer: area(o) < 0 ? o.reverse() : o, holes: [area(h) > 0 ? h.reverse() : h] }], w: 420 / 562, h: 1 };
}

/* =============================================================== geometry */
const STEPS = 18;                                     /* segments along the threads, so that they can bend */
function capOf(list) {
  const pos = [], idx = [];
  list.forEach(({ outer, holes }) => {
    const v = (p) => p.map(([x, y]) => new Vector2(x, y)), b = pos.length / 3;
    ShapeUtils.triangulateShape(v(outer), holes.map(v)).forEach((f) => idx.push(b + f[0], b + f[1], b + f[2]));
    [outer, ...holes].forEach((p) => p.forEach(([x, y]) => pos.push(x, y, 0)));
  });
  const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}
/* the threads: every contour, pulled backwards. aN: normal, aU: length along the contour, aE: point of the picture they come from */
function threadsOf(contours, w, h) {
  const pos = [], nor = [], us = [], ed = [], idx = []; let run = 0;
  contours.forEach((p) => {
    const n = p.length, dir = p.map((a, i) => { const b = p[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l, l]; });
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % n], d = dir[i], pr = dir[(i + n - 1) % n], nx = dir[(i + 1) % n];
      const soft = (e) => d[0] * e[0] + d[1] * e[1] > .8 ? [d[0] + e[0], d[1] + e[1]] : d;       /* curves are smooth, corners stay sharp */
      const na = soft(pr), nb = soft(nx), base = pos.length / 3;
      for (let j = 0; j <= STEPS; j++) {
        const t = j / STEPS;
        pos.push(a[0], a[1], t, b[0], b[1], t); nor.push(na[0], na[1], nb[0], nb[1]); us.push(run, run + d[2]);
        ed.push(a[0] / w + .5, a[1] / h + .5, b[0] / w + .5, b[1] / h + .5);
        if (j) { const k = base + j * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
      }
      run += d[2];
    }
    run += 3.7;
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("aN", new Float32BufferAttribute(nor, 2));
  g.setAttribute("aU", new Float32BufferAttribute(us, 1)); g.setAttribute("aE", new Float32BufferAttribute(ed, 2)); g.setIndex(idx);
  return g;
}
const frameOf = (r) => { const s = 8, p = [], c = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]; for (let i = 0; i < 4; i++) for (let k = 0; k < s; k++) { const a = c[i], b = c[(i + 1) % 4]; p.push([mix(a[0], b[0], k / s) * r, mix(a[1], b[1], k / s)]); } return p; };

/* ================================================================ shaders */
const NOISE = `
  float hash(float x){ x = fract(x * .1031); x *= x + 33.33; x *= x + x; return fract(x); }
  float vn(float x){ float i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(hash(i), hash(i + 1.), f); }
  float hash2(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash2(i), hash2(i+vec2(1,0)), f.x), mix(hash2(i+vec2(0,1)), hash2(i+vec2(1,1)), f.x), f.y); }
  /* where a thread ends, 0..1: clumps, then strands, then single hairs; seen from far (w: width of a pixel) the hairs melt */
  float thread(float x, float w){
    float n = .5 + (vn(x / 86.) - .5) * 1.15 + (vn(x / 15. + 40.) - .5) * .7 * clamp(9. / w, 0., 1.) + (hash(floor(x / 2.) + 7.) - .5) * .4 * clamp(1.6 / w, 0., 1.);
    float r = hash(floor(x / 2.) + 19.) * clamp(1.6 / w, 0., 1.);                  /* never cut square, even the shortest and the longest */
    return .04 + .12 * r + (.8 + .02 * r) * clamp(n, 0., 1.);
  }`;
const PICTURE = `
  uniform sampler2D uT, uT2, uM; uniform float uVar, uKind, uTime;
  /* the picture and, while it changes, its next variation: pulled out of the first, from the bottom up */
  vec3 shown(vec2 uv, vec2 dx, vec2 dy){
    if (uVar < 0.) return textureGrad(uT, uv, dx, dy).rgb;
    float l0 = smoothstep(0., .78, uVar), l1 = smoothstep(.22, 1., uVar);
    if (uv.y > l0) return textureGrad(uT, uv, dx, dy).rgb;
    if (uv.y < l1) return textureGrad(uT2, uv, dx, dy).rgb;
    bool n = (l0 - uv.y) / max(l0 - l1, 1e-4) > thread(uv.x * 480., 1.);
    vec2 u = vec2(uv.x, clamp(n ? l1 : l0, .002, .998));
    return n ? textureGrad(uT2, u, dx, dy).rgb : textureGrad(uT, u, dx, dy).rgb;
  }
  vec3 picture(vec2 uv, vec2 dx, vec2 dy){
    vec2 q = clamp(uv, .001, .999);
    if (uKind < .5) return shown(q, dx, dy);
    float row = floor(uv.y * 110.), beat = pow(.5 + .5 * sin(uTime * 4.4), 3.);      /* motion: a signal runs through the rows */
    float off = (noise(vec2(row * .16, uTime * 2.6)) - .5) * (.018 + .05 * beat) + (hash2(vec2(row, floor(uTime * 12.))) - .5) * .012 * beat;
    vec2 at = clamp(uv - vec2(off, 0.), .001, .999);
    vec3 c = shown(at, dx, dy);
    if (uKind < .9) c = mix(shown(q, dx, dy), c, smoothstep(.12, .4, texture2D(uM, at).r));   /* only what the mask marks leaves its place */
    return c;
  }`;
/* uTrail: how far the end of the threads lags behind the block; uLen: how long they are, in heights of the block */
const PLACE = `
  uniform vec3 uTrail; uniform float uLen, uSway, uFlow;
  vec4 place(vec3 p, float t){
    vec4 w = modelMatrix * vec4(p.xy, p.z - t * uLen, 1.);
    float s = t * t;
    w.xyz += uTrail * s + uSway * s * vec3(sin(uFlow + t * 2.6), cos(uFlow * .8 + t * 2.2), 0.);
    return projectionMatrix * viewMatrix * w;
  }`;
const TINT = `uniform vec3 uFog; uniform float uFade, uDim; vec3 tint(vec3 c){ return mix(c, uFog, uFade) * uDim; }`;
const PIC_VS = `varying vec2 vUv; ${PLACE} void main(){ vUv = uv; gl_Position = place(position, 0.); }`;
const PIC_FS = `varying vec2 vUv; ${NOISE} ${PICTURE} ${TINT}
  void main(){
    vec3 c = picture(vUv, dFdx(vUv), dFdy(vUv));
    gl_FragColor = vec4(tint(gl_FrontFacing ? c : c * .3), 1.);
    #include <colorspace_fragment>
  }`;
const CAP_VS = `${PLACE} void main(){ gl_Position = place(position, 0.); }`;
const CAP_FS = `uniform vec3 uInk; ${TINT} void main(){ gl_FragColor = vec4(tint(gl_FrontFacing ? uInk : uInk * .3), 1.);
    #include <colorspace_fragment>
  }`;
const THR_VS = `attribute vec2 aN, aE; attribute float aU; varying float vT, vU, vL; varying vec2 vE; ${PLACE}
  void main(){
    vT = position.z; vU = aU; vE = aE;
    vec3 n = normalize(mat3(modelMatrix) * vec3(aN, 0.));
    vL = dot(n, normalize(vec3(-.45, .8, .5)));
    gl_Position = place(vec3(position.xy, 0.), position.z);
  }`;
const THR_FS = `varying float vT, vU, vL; varying vec2 vE; uniform vec3 uLit, uLow; uniform float uScale, uInset; ${NOISE} ${PICTURE} ${TINT}
  void main(){
    float x = vU * uScale, w = fwidth(x), end = thread(x, w);
    float a = clamp((end - vT) / max(fwidth(vT), 1e-4) + .5, 0., 1.);
    if (a < .02) discard;
    float l = clamp(vL * .5 + .5, 0., 1.);
    vec3 c;
    if (uKind > 1.5) {                                /* lettering: the blue around it, pale in the light, deep in the shade */
      c = mix(uLow, uLit, smoothstep(.1, 1., l));
      c *= 1. - .16 * hash(floor(x / 3.)) * clamp(2. / w, 0., 1.);
    } else {
      float in_ = uInset * mix(.7, .35 + .65 * hash(floor(x / 5.) + 3.), clamp(2.5 / w, 0., 1.));   /* dark-edged pictures are pulled from further in */
      vec2 g = clamp(fwidth(vE), .002, .03);
      c = picture(mix(vE, vec2(.5), in_), vec2(g.x, 0.), vec2(0., g.y)) * (.5 + .5 * l);
    }
    c *= 1. - .45 * vT;
    if (!gl_FrontFacing) c *= .5;
    gl_FragColor = vec4(tint(c), a);
    #include <colorspace_fragment>
  }`;
const BG_VS = `varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 1., 1.); }`;
const BG_FS = `
  varying vec2 vP; ${NOISE}
  uniform sampler2D uGA, uGB; uniform vec4 uKA, uKB;      /* light of the background, is it blue; centre of the shadow and half its size */
  uniform vec3 uField, uVoid; uniform vec2 uRes, uPan; uniform float uE, uTime, uDim, uPlain;
  /* a small image stretched over the whole screen: cubic B-spline, so no texel ever shows */
  vec3 soft(sampler2D t, vec2 uv){
    vec2 p = uv * 64. - .5, i = floor(p), f = p - i, g = 1. - f;
    vec2 w0 = g*g*g / 6., w1 = (4. - 6.*f*f + 3.*f*f*f) / 6., w3 = f*f*f / 6., w2 = 1. - w0 - w1 - w3;
    vec2 a = w0 + w1, b = w2 + w3, u = (i - .5 + w1 / a) / 64., v = (i + 1.5 + w3 / b) / 64.;
    return (texture2D(t, vec2(u.x, u.y)).rgb * a.x + texture2D(t, vec2(v.x, u.y)).rgb * b.x) * a.y
         + (texture2D(t, vec2(u.x, v.y)).rgb * a.x + texture2D(t, vec2(v.x, v.y)).rgb * b.x) * b.y;
  }
  /* behind a title: flat blue. Behind a piece: the piece itself, many times larger and out of focus */
  vec3 ground(sampler2D t, vec4 K){
    if (K.y > .5) return uField;
    float ar = uRes.x / uRes.y;
    vec2 uv = vP * vec2(min(ar, 1.), min(1. / ar, 1.)) * .4 + uPan;
    uv += .018 * vec2(sin(uv.y * 5. + uTime * .16), cos(uv.x * 6. - uTime * .13));
    vec3 c = soft(t, uv + .5) * K.x;
    float l = dot(c, vec3(.2126, .7152, .0722));
    c = max(mix(vec3(l), c, 1.45), 0.);
    vec2 e = vP * vec2(.62, .72);
    c *= 1. - .85 * smoothstep(.05, .95, dot(e, e));                        /* the light falls off towards the edges */
    c *= mix(.35, 1., smoothstep(-1.3, 0., vP.y + .35 * vP.x));            /* and stays low behind the caption */
    return uVoid * .6 + c;
  }
  void main(){
    vec2 p = vec2(vP.x * .5 + .5, .5 - vP.y * .5) * uRes;
    vec3 a = ground(uGA, uKA), b = ground(uGB, uKB);
    float k;
    if (uPlain > .5) k = step(.5, uE);
    else if (uKA.y != uKB.y) {                        /* the blue leaves, and comes back, in threads */
      float y0 = uRes.y * (1.02 - 1.04 * smoothstep(.1, .8, uE)), y1 = uRes.y * (1.02 - 1.04 * smoothstep(.2, .9, uE));
      k = p.y >= y1 ? 1. : p.y <= y0 ? 0. : step(thread(p.x * .8 + 900., 1.), (p.y - y0) / (y1 - y0));
    } else k = smoothstep(-.5, .5, (p.y - uRes.y * (1.5 - 2. * smoothstep(.05, .95, uE))) / uRes.y);
    vec3 c = mix(a, b, k) * uDim;
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  }`;

/* ================================================================== stage */
/* `floor(key)`: the height, on screen, where the text of a stop begins; its title in volume stays above it */
export function createStage(canvas, { stops, T, reduced, fine, accent, floor }) {
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const scene = new Scene(), camera = new PerspectiveCamera(FOV, 1, .05, 40);
  const field = new Color(accent), void_ = new Color(0x09090a), ink = new Color(0xf5f5f7), low = new Color(0x00003c), lit = new Color(0xaeb9ff), dark = new Color(0x050506);
  const aniso = gl.capabilities.getMaxAnisotropy();
  let W = innerWidth, H = innerHeight, A = W / H, dpr = 1, portrait = A < 1;

  /* Quality adapts to the machine: a lower resolution when frames come in late. It never steps back up, so it never oscillates. */
  const LEVELS = [2, 1.5, 1.15, .9], perf = { acc: 0, n: 0, slow: 0 };
  let level = 0;

  /* ---------- textures ---------- */
  const loader = new TextureLoader();
  const setup = (t, srgb) => { t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace; t.anisotropy = aniso; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; return t; };
  const blankC = document.createElement("canvas"); blankC.width = blankC.height = 4;
  { const x = blankC.getContext("2d"); x.fillStyle = "#141416"; x.fillRect(0, 0, 4, 4); }
  const blank = setup(new CanvasTexture(blankC), true);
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
    const t = slot.amb = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.minFilter = t.magFilter = LinearFilter; t.generateMipmaps = false;
    slot.gain = Math.min(1.1, .05 / (l / (n * n) + .02));  /* a white poster and a black one light the scene about as much */
  }
  const load = (slot) => loader.load(slot.url, (t) => { slot.t = setup(t, true); slot.h = t.image.height; ambience(t.image, slot); gl.initTexture(t); });
  /* the small picture is there first; the full one replaces it when its turn comes, if the screen can show the difference */
  function sharpen(it) {
    if (!it || !it.work) return;
    [it.cur, (it.cur + 1) % it.slots.length].forEach((k) => {
      const s = it.slots[k];
      if (s.full || s.t === blank || !/-s\.webp$/.test(s.url) || s.h >= focusH(it) * H * dpr * 1.05) return;
      s.full = true;
      loader.load(s.url.replace("-s.webp", ".webp"), (t) => { const old = s.t; s.t = setup(t, true); gl.initTexture(t); old.dispose(); });
    });
  }

  /* ---------- the blocks ---------- */
  const shared = { uTime: { value: 0 }, uDim: { value: 1 }, uFog: { value: new Color() } };
  const uniforms = (kind) => ({
    ...shared, uT: { value: blank }, uT2: { value: blank }, uM: { value: blank }, uVar: { value: -1 }, uKind: { value: kind },
    uTrail: { value: new Vector3() }, uLen: { value: 1 }, uSway: { value: 0 }, uFlow: { value: 0 }, uFade: { value: 0 },
    uInk: { value: ink }, uLit: { value: lit }, uLow: { value: low }, uScale: { value: 900 }, uInset: { value: 0 }
  });
  const shader = (U, vertexShader, fragmentShader, more) => new ShaderMaterial({ uniforms: U, vertexShader, fragmentShader, side: DoubleSide, ...more });
  function block(kind, front, threads, vs, fs) {
    const U = uniforms(kind), g = new Group();
    const a = new Mesh(front, shader(U, vs, fs)), b = new Mesh(threads, shader(U, THR_VS, THR_FS, { alphaToCoverage: true }));
    a.frustumCulled = b.frustumCulled = false; g.add(a, b); g.rotation.order = "YXZ"; scene.add(g);
    return { g, U, front: a, threads: b, kind, v: new Vector3(), trail: new Vector3(), old: null, hot: 0, seed: Math.random() * TAU };
  }
  const items = stops.map((s, i) => {
    let it;
    if (s.w) {
      const w = s.w, r = w.ratio[0] / w.ratio[1], kind = w.d.raise ? RAISED : w.motion ? MOTION : ART;
      it = block(kind, new PlaneGeometry(r, 1), threadsOf([frameOf(r)], r, 1), PIC_VS, PIC_FS);
      Object.assign(it, { work: w, r, slots: w.tex.map((url) => ({ url, t: blank, amb: blank, gain: 0, h: 0 })), cur: 0, next: 0, ripple: 0, rippling: false });
      it.slots.forEach(load); it.front.userData.it = it;
      if (kind === MOTION) it.U.uInset.value = .85;
      if (w.d.raise) loader.load(`assets/${w.d.raise}`, (t) => { it.U.uM.value = setup(t, false); });
    } else {
      it = block(TYPE, new BufferGeometry(), new BufferGeometry(), CAP_VS, CAP_FS);
      it.box = { w: 1, h: 1 };
    }
    it.i = i; it.key = s.key; return it;
  });
  const pieces = items.filter((it) => it.work); pieces.forEach((it, k) => { it.k = k; });
  function write() {
    items.forEach((it) => {
      if (it.work) return;
      const o = it.key === "hero" ? markOutline() : lettering(it.key === "intro" ? [T("wall.t1"), T("wall.t2")] : it.key === "end" ? [T("end.t1"), T("end.t2")] : [T("motion.t1")]);
      it.front.geometry.dispose(); it.threads.geometry.dispose();
      it.front.geometry = capOf(o.solids);
      it.threads.geometry = threadsOf(o.solids.flatMap((s) => [s.outer, ...s.holes]), o.w, o.h);
      it.box = { w: o.w, h: o.h };
    });
  }

  const bg = { uGA: { value: blank }, uGB: { value: blank }, uKA: { value: new Vector4() }, uKB: { value: new Vector4() }, uField: { value: field }, uVoid: { value: void_ }, uRes: { value: new Vector2() }, uPan: { value: new Vector2() }, uE: { value: 0 }, uTime: shared.uTime, uDim: shared.uDim, uPlain: { value: reduced ? 1 : 0 } };
  const back = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ uniforms: bg, vertexShader: BG_VS, fragmentShader: BG_FS, depthTest: false, depthWrite: false }));
  back.frustumCulled = false; back.renderOrder = -1; scene.add(back);

  /* ---------- where everything stands ---------- */
  /* a pose: x, y, z, turn about x, y and z, size, length of the threads, how much it melts into the background */
  const POSE = ["x", "y", "z", "rx", "ry", "rz", "s", "len", "fade"];
  const lerp = (a, b, t) => { const o = {}; POSE.forEach((k) => { o[k] = mix(a[k], b[k], t); }); return o; };
  const focusH = (it) => Math.min(portrait ? .5 : it.r > 1.3 ? .54 : .6, (portrait ? .84 : .56) * A / it.r);
  /* the space left for a title */
  function room(it) {
    const gut = clamp(W * .04, 20, 56), top = (W > 900 ? 64 : 56) + 16, f = floor(it.key) || H * .7;
    return { w: (W - 2 * gut) / H, y: .5 - (top + f) / 2 / H, h: Math.max(.16, (f - top - 24) / H) };
  }
  function layout() {
    items.forEach((it) => {
      if (it.work) return;
      const r = room(it);
      if (it.key === "hero") it.home = portrait || W <= 900 ? { x: 0, y: r.y + .01, s: Math.min(r.h * .62, r.w * .78) } : { x: A * .14, y: .045, s: .56 };
      else {                                          /* the words sit low, the works pass in the room above */
        const words = Math.min(r.w * (portrait ? .94 : .8), r.h * .58 / it.box.h), low = r.y - r.h / 2, tall = words * it.box.h;
        it.home = { x: 0, y: low + tall / 2 + (r.h - tall) * .12, s: words };
        it.poster = clamp((r.h - tall) * .62, .1, portrait ? .16 : .24); it.sky = low + r.h - it.poster * .55; it.drop = (it.sky - it.home.y) * .5;
      }
    });
  }
  const around = { x: 0, y: 0 };                      /* where the mouse is, smoothed: things turn towards it */
  let time = 0, spin = 0;
  function titlePose(it, s) {
    const h = it.home, m = it.key === "hero";
    if (s < it.i) return { x: h.x, y: h.y - 1.5, z: -.2, rx: -1.1, ry: .5, rz: 0, s: h.s, len: .5, fade: 0 };       /* waiting below */
    if (s > it.i) return { x: h.x, y: h.y + 1.5, z: -.2, rx: 1.1, ry: -.5, rz: 0, s: h.s, len: .5, fade: 0 };       /* gone overhead */
    const idle = reduced ? 0 : 1;
    return m ? { x: h.x, y: h.y, z: 0, rx: .2 + .08 * Math.sin(time * .5) * idle - around.y * .3, ry: -.5 + .22 * Math.sin(time * .36) * idle + around.x * .6 + spin, rz: 0, s: h.s, len: 1.15, fade: 0 }
      : { x: h.x, y: h.y, z: -.08, rx: .24 - around.y * .25, ry: .2 * Math.sin(time * .3) * idle + around.x * .4, rz: 0, s: h.s, len: portrait ? .5 : .36, fade: 0 };
  }
  /* around the mark: a tilted ring, low in front and high behind. Around a title, the other way round: the works
     pass above the words, and behind them, never over them */
  function ringPose(it, c) {
    const h = c.home, hero = c.key === "hero", n = pieces.length;
    const a = it.k / n * TAU + time * .16 * (reduced ? 0 : 1) + c.i * 1.1, sn = Math.sin(a), cs = Math.cos(a);
    const R = hero ? (portrait ? .27 * A : .285 * A) : (portrait ? .42 * A : .46 * A), Z = hero ? .5 : .6;
    const s = (hero ? portrait ? .15 : .27 : c.poster) / Math.max(1, it.r * .85);
    return {
      x: h.x + R * sn, y: hero ? h.y - .165 * cs * (portrait ? .8 : 1) + .04 * Math.sin(a * 2 + it.k) : c.sky - (1 - cs) * c.drop, z: Z * cs - (hero ? .1 : .55),
      rx: (hero ? .12 : -.12) * cs - around.y * .15, ry: .55 * sn + around.x * .2, rz: .09 * Math.sin(it.k * 2.4), s, len: .9, fade: (hero ? .5 : .72) * (1 - smooth(hero ? -1 : -.6, hero ? .1 : .5, cs))
    };
  }
  /* works in line: a spiral staircase; d: how many steps from the one in front of you */
  function stairPose(it, d) {
    const q = Math.abs(d), near = clamp(q), t = d * .74, R = portrait ? .72 : Math.max(1.12, A * .78), f = focusH(it);
    return {
      x: R * Math.sin(t), y: (portrait ? .08 : .045) - d * (portrait ? .16 : .2), z: R * (Math.cos(t) - 1) - .22 * near,
      rx: (portrait ? .1 : .07) * (1 - near) - around.y * .16 * (1 - near * .6), ry: t * .72 + mix(portrait ? -.2 : -.3, 0, near) + around.x * .32 * (1 - near * .6), rz: 0,
      s: f * mix(1, .82, near) * (1 - smooth(1.5, 2.6, q)), len: mix(portrait ? 1.1 : 1.35, 1.5, near), fade: mix(0, .5, near) + .3 * clamp(q - 1)      /* two steps away, it is gone: nothing passes behind the caption */
    };
  }
  function pose(it, v) {
    const a = items[v.a], b = items[v.b], e = v.e;
    if (!it.work) return lerp(titlePose(it, v.a), titlePose(it, v.b), it === a ? smooth(0, .8, e) : smooth(.2, 1, e));
    if (a.work && b.work) return stairPose(it, it.k - mix(a.k, b.k, e));
    const at = (c) => c.work ? stairPose(it, it.k - c.k) : ringPose(it, c);
    return e <= 0 ? at(a) : e >= 1 ? at(b) : lerp(at(a), at(b), e);
  }

  /* variations: the next one is pulled out of the one on show */
  function vary(it, on, dt) {
    if (!it.work) return;
    if (it.slots.length > 1 && !reduced && (on || it.rippling)) {
      if (!it.next) it.next = time + 2.2;
      const nx = (it.cur + 1) % it.slots.length;
      if (!it.rippling && time > it.next && it.slots[nx].t !== blank) { it.rippling = true; it.ripple = 0; }
      if (it.rippling && (it.ripple += dt / 1.5) >= 1) { it.rippling = false; it.cur = nx; it.ripple = 0; it.next = time + 3; sharpen(it); }
    } else it.next = 0;
    const U = it.U;
    U.uT.value = it.slots[it.cur].t; U.uT2.value = it.slots[(it.cur + 1) % it.slots.length].t; U.uVar.value = it.rippling ? it.ripple : -1;
  }

  /* ---------- frame ---------- */
  const ray = new Raycaster(), ndc = new Vector2(), p3 = new Vector3(), want = new Vector3();
  let rise = 0, busy = 0, view = { a: 0, b: 1, e: 0 }, segA = -1, segB = -1, hot = null, kick = 0, speed = 0;
  const front = () => items[view.e < .5 ? view.a : view.b];
  const under = (cx, cy) => {
    ndc.set(cx / W * 2 - 1, 1 - cy / H * 2); camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera);
    const h = ray.intersectObjects(pieces.filter((it) => it.U.uFade.value < .8).map((it) => it.front), false)[0];
    return h ? h.object.userData.it : null;
  };

  const R = {
    /* v: { a, b, e } = between which stops, and how far */
    frame(dt, v, mouse, ready) {
      const t0 = performance.now();
      time += reduced ? 0 : dt;
      view = v.b < v.a ? { a: v.b, b: v.a, e: 1 - v.e } : v;        /* going back is the same road, the other way */
      if (reduced) view = { ...view, e: view.e < .5 ? 0 : 1 };
      const a = items[view.a], b = items[view.b], e = view.e;
      if (segA !== view.a || segB !== view.b) { segA = view.a; segB = view.b; sharpen(a); sharpen(b); }
      busy = Math.sin(Math.PI * clamp(e));
      rise = reduced ? 1 : rise + ((ready ? 1 : 0) - rise) * (1 - Math.exp(-dt * 2.2));
      const drift = fine || reduced ? 0 : 1;                        /* no mouse: a slow sway of its own */
      around.x = reduced ? 0 : drift ? .45 * Math.sin(time * .5) : mouse.x; around.y = reduced ? 0 : drift ? .3 * Math.cos(time * .41) : mouse.y;
      kick *= Math.exp(-dt * 2.4); spin += (0 - spin) * (1 - Math.exp(-dt * 1.6)); spin += kick * dt * 6;

      const blue = mix(a.kind === TYPE ? 1 : 0, b.kind === TYPE ? 1 : 0, smooth(.3, .7, e));
      shared.uFog.value.copy(dark).lerp(field, blue); shared.uTime.value = time % 3600; shared.uDim.value = reduced ? smooth(0, .5, Math.abs(v.e - .5)) : 1;
      const home = items[0].home; speed = 0;
      items.forEach((it) => {
        const p = pose(it, view), U = it.U, g = it.g;
        if (rise < .999 && it.work && view.a === 0) { const k = 1 - rise; p.x = mix(p.x, home.x, k); p.y = mix(p.y, home.y, k); p.z = mix(p.z, -.6, k); p.s *= rise; }
        if (it.i === 0 && rise < .999) { p.ry -= (1 - rise) * 1.6; p.len *= mix(.1, 1, rise); }
        it.hot += ((hot === it && it !== front() ? 1 : 0) - it.hot) * (1 - Math.exp(-dt * 8));
        g.visible = p.fade < .985 && p.z < DIST + .3;
        g.position.set(p.x, p.y, p.z + it.hot * .08); g.rotation.set(p.rx, p.ry, p.rz); g.scale.setScalar(Math.max(1e-4, p.s * (1 + .06 * it.hot)));
        /* the threads trail behind the move, and catch up */
        if (it.old && dt > 0) want.copy(it.old).sub(g.position).multiplyScalar(.16 / dt).clampLength(0, .9); else want.set(0, 0, 0);
        it.old = (it.old || new Vector3()).copy(g.position);
        if (reduced) want.set(0, 0, 0);
        it.trail.lerp(want, 1 - Math.exp(-dt * 5)); speed = Math.max(speed, it.trail.length());
        U.uTrail.value.copy(it.trail); U.uLen.value = p.len * (1 + 1.1 * Math.min(1, it.trail.length() * 1.6) + kick);
        U.uSway.value = reduced ? 0 : (it.work ? .03 : .02) * (it === front() && it.work ? .4 : 1); U.uFlow.value = time * .9 + it.seed;
        U.uFade.value = clamp(p.fade * (1 - it.hot)); U.uScale.value = Math.max(260, p.s * 1000);
        vary(it, it === front() && busy < .1, dt);
      });

      camera.position.set(around.x * (portrait ? .05 : .1), around.y * .07, DIST); camera.lookAt(around.x * -.02, 0, -.2);
      [[a, "A"], [b, "B"]].forEach(([it, k]) => { const s = it.work && it.slots[it.cur]; bg["uG" + k].value = s ? s.amb : blank; bg["uK" + k].value.set(s ? s.gain : 0, s ? 0 : 1, 0, 0); });
      bg.uE.value = e; bg.uRes.value.set(W, H); bg.uPan.value.set(around.x, around.y).multiplyScalar(-.018);
      gl.render(scene, camera);

      /* adapt */
      perf.acc += Math.max(dt, (performance.now() - t0) / 1000); perf.n++;
      if (perf.acc > 1.5) {
        perf.slow = perf.acc / perf.n > 1 / 42 ? perf.slow + 1 : 0; perf.acc = perf.n = 0;
        if (perf.slow >= 2 && level < LEVELS.length - 1 && busy < .02) { level++; perf.slow = 0; R.resize(); }
      }
    },
    /* does anything move on its own right now? */
    get calm() { const f = front(); return fine && busy < .01 && f.kind === ART && !f.rippling && speed < .002; },
    /* is the top of the screen blue right now? */
    get blue() { return items[view.e < .82 ? view.a : view.b].kind === TYPE; },
    /* what is under a point of the screen: a work, wherever it floats, or the title */
    hit(cx, cy) {
      if (busy > .3) { hot = null; return null; }
      const it = hot = under(cx, cy), f = front();
      if (it) return { key: it.key, x: cx, y: cy, work: it.work };
      if (f.work) return null;
      const x = (cx - W / 2) / H, y = (H / 2 - cy) / H, s = f.home.s;
      return Math.abs(x - f.home.x) < f.box.w * s / 2 && Math.abs(y - f.home.y) < f.box.h * s / 2 ? { key: f.key, x: cx, y: cy, work: null } : null;
    },
    point(on) { if (!on) hot = null; },
    shock() { if (!reduced) kick = 1; },
    redraw() { write(); layout(); },
    resize() {
      W = innerWidth; H = innerHeight; A = W / H; portrait = A < 1; dpr = Math.min(devicePixelRatio || 1, LEVELS[level]);
      camera.aspect = A; camera.updateProjectionMatrix(); gl.setPixelRatio(dpr); gl.setSize(W, H, false);
      layout();
    }
  };
  write(); R.resize();
  return R;
}

/* NOBODYHATERR® — the pull.
   Everything here is flat: ink, pictures, and one gesture, pixels being pulled.
   Lettering is set as wide as the screen, then pulled until it is as tall as it can be. It is only ever pulled where
   its strokes run straight, so its curves stay true; how the pull is shared out follows the cursor. Between two stops the picture is pulled into threads of its own colours, and the
   next picture is printed out of them. Behind a piece: the same piece, huge and out of focus.

   One full-screen WebGL2 shader, no library. Every stop is a "plate": a texture and a rectangle on the screen. */

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

const ART = 0, RAISED = .75, MOTION = 1, TYPE = 2;    /* RAISED: a still picture, only part of which trembles (see `raise` in content.js) */
const MARK = "M0 0H278V70A72 72 0 0 0 350 142H420V420H208A72 72 0 0 0 136 492V562H0V425H68.5A73.5 73.5 0 0 0 68.5 278H0Z M136 136H210A74 74 0 0 1 284 210V283H210A74 74 0 0 1 136 209Z";
const UI = "-apple-system, BlinkMacSystemFont, \"Segoe UI\", Helvetica, Arial, sans-serif";
const PAD = 2;                                        /* empty pixels around the lettering, so its edges stay clean */

/* ================================================================ shaders */
const VS = `#version 300 es
  in vec2 aP; out vec2 vP;
  void main(){ vP = aP; gl_Position = vec4(aP, 0., 1.); }`;
const FS = `#version 300 es
  precision highp float;
  in vec2 vP; out vec4 oC;
  uniform vec2 uRes, uPan;        /* screen, in CSS pixels; the background leans with the cursor */
  uniform float uPx, uTime, uE, uPlain;   /* one device pixel; from A (0) to B (1); reduced motion: a plain fade */
  uniform vec3 uField, uInk, uVoid;       /* the blue, the white, the black */
  uniform sampler2D uTA, uUA, uMA, uGA, uTB, uUB, uMB, uGB;   /* picture, its next variation, what trembles, out-of-focus version */
  uniform vec4 uRA, uRB;          /* rectangle: left, top, width, height */
  uniform vec4 uKA, uKB;          /* kind, change of variation 0..1 (-1: none), light of the background */
  uniform vec4 uYA, uYB, uYa, uYb;        /* lettering: the pulled rows, and how far each is pulled */
  uniform vec4 uXA, uXB, uXa, uXb;        /* the same for the columns */
  uniform vec4 uNA, uNB;          /* lettering: size before pulling */
  uniform vec3 uDrag;             /* the cursor drags the rows it crosses: y, distance, reach */

  float hash(float x){ x = fract(x * .1031); x *= x + 33.33; x *= x + x; return fract(x); }
  float vn(float x){ float i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(hash(i), hash(i + 1.), f); }
  float hash2(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash2(i), hash2(i+vec2(1,0)), f.x), mix(hash2(i+vec2(0,1)), hash2(i+vec2(1,1)), f.x), f.y); }

  /* where a thread changes hands, 0..1: clumps, then strands, then single hairs */
  float thread(float x){
    float n = .5 + (vn(x / 86.) - .5) * 1.15 + (vn(x / 15. + 40.) - .5) * .7 + (hash(floor(x / 2.) + 7.) - .5) * .4;
    return .06 + .88 * clamp(n, 0., 1.);
  }
  /* undo the pull: from the stretched line back to the drawing */
  float pull(float y, vec4 at, vec4 by){
    for (int i = 0; i < 4; i++) { if (y < at[i]) return y; y = max(at[i], y - by[i]); }
    return y;
  }
  vec3 pic(bool b, bool next, vec2 uv, vec2 g){
    vec2 dx = vec2(g.x, 0.), dy = vec2(0., g.y);
    if (b) return next ? textureGrad(uUB, uv, dx, dy).rgb : textureGrad(uTB, uv, dx, dy).rgb;
    return next ? textureGrad(uUA, uv, dx, dy).rgb : textureGrad(uTA, uv, dx, dy).rgb;
  }
  /* a picture and, while it changes, its next variation: pulled out of the first, from the bottom up */
  vec3 shown(bool b, float v, vec2 uv, vec2 g, float w){
    if (v < 0.) return pic(b, false, uv, g);
    float l0 = 1. - smoothstep(0., .78, v), l1 = 1. - smoothstep(.22, 1., v);
    if (uv.y < l0) return pic(b, false, uv, g);
    if (uv.y > l1) return pic(b, true, uv, g);
    bool n = (uv.y - l0) / max(l1 - l0, 1e-4) > thread(uv.x * w);
    return pic(b, n, vec2(uv.x, clamp(n ? l1 : l0, .002, .998)), g);
  }
  /* a plate at a point of the screen: colour, coverage */
  vec4 plate(bool b, vec2 p){
    vec4 R = b ? uRB : uRA, K = b ? uKB : uKA;
    vec2 q = p - R.xy;
    float dy = (p.y - uDrag.x) / uDrag.z;
    q.x -= uDrag.y * exp(-dy * dy) * (.2 + .8 * hash(floor(p.y / 4.) + 3.));
    if (K.x > 1.5) {                                  /* lettering */
      if (q.x < 0. || q.y < 0. || q.x > R.z || q.y > R.w) return vec4(uInk, 0.);
      vec2 n = b ? uNB.xy : uNA.xy;
      vec2 uv = (b ? vec2(pull(q.x, uXB, uXb), pull(q.y, uYB, uYb)) : vec2(pull(q.x, uXA, uXa), pull(q.y, uYA, uYa))) / n;
      return vec4(uInk, pic(b, false, uv, uPx / n).r);
    }
    vec2 g = uPx / R.zw, uv = q / R.zw;
    if (K.x > .5) {                                   /* motion: a signal runs through the rows */
      float row = floor(uv.y * 110.), beat = pow(.5 + .5 * sin(uTime * 4.4), 3.);
      float off = (noise(vec2(row * .16, uTime * 2.6)) - .5) * (.018 + .05 * beat) + (hash2(vec2(row, floor(uTime * 12.))) - .5) * .012 * beat;
      vec2 at = clamp(uv - vec2(off, 0.), .001, .999);
      vec3 c = shown(b, K.y, at, g, R.z);
      if (K.x < .9) {                                 /* only what the mask marks leaves its place */
        float m = b ? texture(uMB, at).r : texture(uMA, at).r;
        c = mix(shown(b, K.y, clamp(uv, .001, .999), g, R.z), c, smoothstep(.12, .4, m));
      }
      vec2 e = clamp(min(q, R.zw - q) / uPx + .5, 0., 1.);
      return vec4(c, e.x * e.y);
    }
    vec2 e = clamp(min(q, R.zw - q) / uPx + .5, 0., 1.);
    return vec4(shown(b, K.y, clamp(uv, .0005, .9995), g, R.z), e.x * e.y);
  }

  /* a small image stretched over the whole screen: cubic B-spline, so no texel ever shows */
  vec3 soft(sampler2D t, vec2 uv){
    vec2 p = uv * 64. - .5, i = floor(p), f = p - i, g = 1. - f;
    vec2 w0 = g*g*g / 6., w1 = (4. - 6.*f*f + 3.*f*f*f) / 6., w3 = f*f*f / 6., w2 = 1. - w0 - w1 - w3;
    vec2 a = w0 + w1, b = w2 + w3, u = (i - .5 + w1 / a) / 64., v = (i + 1.5 + w3 / b) / 64.;
    return (texture(t, vec2(u.x, u.y)).rgb * a.x + texture(t, vec2(v.x, u.y)).rgb * b.x) * a.y
         + (texture(t, vec2(u.x, v.y)).rgb * a.x + texture(t, vec2(v.x, v.y)).rgb * b.x) * b.y;
  }
  /* behind a title: flat blue. Behind a piece: the piece itself, many times larger and out of focus */
  vec3 ground(sampler2D t, vec4 K, vec4 R, vec2 p){
    if (K.x > 1.5) return uField;
    float ar = uRes.x / uRes.y;
    vec2 uv = vP * vec2(min(ar, 1.), min(1. / ar, 1.)) * .4 + uPan;
    uv += .018 * vec2(sin(uv.y * 5. + uTime * .16), cos(uv.x * 6. - uTime * .13));
    vec3 c = soft(t, uv + .5) * K.z;
    float l = dot(c, vec3(.2126, .7152, .0722));
    c = max(mix(vec3(l), c, 1.45), 0.);
    vec2 e = vP * vec2(.62, .72);
    c *= 1. - .85 * smoothstep(.05, .95, dot(e, e));                        /* the light falls off towards the edges */
    c *= mix(.35, 1., smoothstep(-1.3, 0., vP.y + .35 * vP.x));            /* and stays low behind the caption */
    c = uVoid * .6 + c;
    vec2 d = max(abs(p - R.xy - R.zw * .5 - vec2(0., uRes.y * .035)) - R.zw * .47, 0.) / (uRes.y * .5);
    return c * (1. - .62 * exp(-dot(d, d) * 14.));                          /* the soft shadow of the print */
  }

  void main(){
    vec2 p = vec2(vP.x * .5 + .5, .5 - vP.y * .5) * uRes;
    vec3 c;
    if (uPlain > .5 || uE <= 0. || uE >= 1.) {
      bool b = uE >= .5;
      c = b ? ground(uGB, uKB, uRB, p) : ground(uGA, uKA, uRA, p);
      vec4 s = plate(b, p);
      c = mix(c, s.rgb, s.a);
      if (uPlain > .5) c *= smoothstep(0., .5, abs(uE - .5));
    } else {
      /* the threads run between two lines that cross the screen from the bottom up: A above, B below */
      float y0 = uRes.y * (1.02 - 1.04 * smoothstep(0., .78, uE)), y1 = uRes.y * (1.02 - 1.04 * smoothstep(.22, 1., uE));
      float k = clamp((p.y - y0) / max(y1 - y0, 1e-3), 0., 1.);
      vec3 ga = ground(uGA, uKA, uRA, p), gb = ground(uGB, uKB, uRB, p);
      bool ta = uKA.x > 1.5, tb = uKB.x > 1.5;
      float yc = uRes.y * (1.5 - 2. * smoothstep(.05, .95, uE));
      float gk = ta != tb ? step(thread(p.x * .8 + 900.), k) * step(1e-4, k) : smoothstep(-.5, .5, (p.y - yc) / uRes.y);
      c = mix(ga, gb, gk);
      vec4 s;
      if (p.y <= y0) s = plate(false, p);
      else if (p.y >= y1) s = plate(true, p);
      else {
        float h = k * k * (3. - 2. * k), w = mix(uRA.z, uRB.z, h), u = (p.x - mix(uRA.x, uRB.x, h)) / w;
        if (u < 0. || u > 1.) s = vec4(0.);
        else {
          bool b = k > thread(u * max(uRA.z, uRB.z));
          vec4 R = b ? uRB : uRA;
          s = plate(b, vec2(R.x + u * R.z, b ? y1 : y0));
        }
      }
      c = mix(c, s.rgb, s.a);
    }
    c = mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
    c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
    oC = vec4(c, 1.);
  }`;
const UNITS = ["uTA", "uUA", "uMA", "uGA", "uTB", "uUB", "uMB", "uGB"];

const lin = (v) => { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
const hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16)));

/* ================================================================== stage */
/* `floor(key)`: the height, on screen, where the text of a stop begins; the lettering stops above it */
export function createStage(canvas, { stops, T, reduced, fine, accent, floor }) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL2 is not available");

  /* Quality adapts to the machine: a lower resolution when frames come in late. It never steps back up, so it never oscillates. */
  const LEVELS = [2, 1.5, 1.15, .9];
  let level = 0;
  const perf = { acc: 0, n: 0, slow: 0 };
  let W = innerWidth, H = innerHeight, dpr = 1;

  /* ---------- textures ---------- */
  let U = {}, aniso = null, blank = null;
  function texture(src, { srgb = false, mips = true, flip = false } = {}, old) {
    const t = old || gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return t;
  }
  function boot() {
    const pr = gl.createProgram();
    [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]].forEach(([type, src]) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    });
    gl.linkProgram(pr); gl.useProgram(pr);
    U = {};
    for (let i = 0, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) { const u = gl.getActiveUniform(pr, i); U[u.name] = gl.getUniformLocation(pr, u.name); }
    UNITS.forEach((n, i) => gl.uniform1i(U[n], i));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(pr, "aP"); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3fv(U.uField, hex(accent)); gl.uniform3fv(U.uInk, hex("#f5f5f7")); gl.uniform3fv(U.uVoid, hex("#09090a"));
    gl.uniform1f(U.uPlain, reduced ? 1 : 0);
    aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    blank = texture(new ImageData(new Uint8ClampedArray([9, 9, 10, 255]), 1, 1), { srgb: true });
  }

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
    slot.soft = im;
    slot.gain = Math.min(1.1, .05 / (l / (n * n) + .02));  /* a white poster and a black one light the scene about as much */
  }
  function image(url, done) {
    const im = new Image(); im.decoding = "async"; im.src = url;
    (im.decode ? im.decode() : new Promise((ok, no) => { im.onload = ok; im.onerror = no; })).then(() => done(im), () => {});
  }
  function upload(slot) {
    if (gl.isContextLost() || !slot.img) return;
    slot.t = texture(slot.img, { srgb: true }, slot.t); slot.amb = texture(slot.soft, { srgb: true, mips: false, flip: true }, slot.amb);
  }

  /* ---------- plates ---------- */
  const plates = stops.map((s, i) => {
    const w = s.w, p = { i, key: s.key, work: w || null, slots: [], cur: 0, next: 0, ripple: 0, rippling: false, r: { x: 0, y: 0, w: 1, h: 1 } };
    if (w) {
      p.kind = w.d.raise ? RAISED : w.motion ? MOTION : ART;
      if (w.d.raise) image(`assets/${w.d.raise}`, (im) => { p.maskImg = im; p.mask = texture(im); });
      p.slots = w.tex.map((url) => {
        const slot = { t: null, amb: null, gain: 0, url };
        image(url, (im) => { slot.img = slot.img || im; ambience(im, slot); upload(slot); });
        return slot;
      });
    } else { p.kind = TYPE; p.canvas = document.createElement("canvas"); }
    return p;
  });
  /* the small picture is there first; the full one replaces it when its turn comes, if the screen can show the difference */
  function sharpen(p) {
    if (!p || !p.work) return;
    [p.cur, (p.cur + 1) % p.slots.length].forEach((k) => {
      const s = p.slots[k];
      if (s.full || !s.img || !/-s\.webp$/.test(s.url) || s.img.height >= p.r.h * dpr * 1.05) return;
      s.full = true;
      image(s.url.replace("-s.webp", ".webp"), (im) => { s.img = im; upload(s); });
    });
  }

  /* the rows of a line of text that can be pulled without breaking a letter: where a row looks most like its
     neighbours (strokes run straight), has no half-grey edge and leaves the counters open. The best one in the
     upper part, the best one in the lower part */
  function straight(x, c, y, h) {
    const k = dpr, y0 = Math.round((PAD + y) * k), n = Math.max(8, Math.round(h * k)), w = c.width, step = Math.max(1, Math.round(w / 700));
    const d = x.getImageData(0, y0, w, Math.min(n, c.height - y0)).data, rows = Math.floor(d.length / 4 / w), g = Math.max(1, Math.round(rows / 90));
    const best = (a, b) => {
      let at = a, low = Infinity;
      for (let j = Math.max(g, Math.round(a * rows)); j < Math.min(rows - g, b * rows); j++) {
        let s = 0;
        for (let i = 0; i < w; i += step) {
          const v = d[(j * w + i) * 4];
          s += Math.abs(d[((j - g) * w + i) * 4] - d[((j + g) * w + i) * 4]) + v * .9 + Math.min(v, 255 - v) * 1.5;
        }
        if (s < low) { low = s; at = j / rows; }
      }
      return at;
    };
    return [best(.3, .6), best(.64, .86)].map((t) => PAD + y + t * h);
  }
  /* what the lettering plates say. Every line is as wide as the plate; `ys` and `xs` are the rows and columns to pull */
  function draw(p) {
    const c = p.canvas, x = c.getContext("2d", { willReadFrequently: true }), r = p.r, k = dpr;
    const size = (w, h) => {
      p.w0 = w + 2 * PAD; p.h0 = h + 2 * PAD;
      c.width = Math.max(1, Math.round(p.w0 * k)); c.height = Math.max(1, Math.round(p.h0 * k));
      x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height); x.fillStyle = "#fff";
      x.setTransform(k, 0, 0, k, PAD * k, PAD * k);
    };
    if (p.key === "hero") {
      const h = Math.min(r.h * .7, r.w * .7 / .7473), z = h / 562;
      size(420 * z, h);
      x.save(); x.scale(z, z); x.fill(new Path2D(MARK), "evenodd"); x.restore();
      p.ys = [35, 210, 351.5, 527].map((v) => PAD + v * z); p.xs = [34, 210, 385].map((v) => PAD + v * z);
    } else {
      const words = p.key === "intro" ? [T("wall.t1"), T("wall.t2")] : p.key === "end" ? [T("end.t1"), T("end.t2")] : [T("motion.t1")];
      const font = (px) => { x.font = `800 expanded ${px}px Archivo, ${UI}`; };
      font(200);
      const m = words.map((t) => { const b = x.measureText(t); return { l: b.actualBoundingBoxLeft, w: b.actualBoundingBoxLeft + b.actualBoundingBoxRight, a: b.actualBoundingBoxAscent, h: b.actualBoundingBoxAscent + b.actualBoundingBoxDescent }; });
      const gap = Math.max(10, r.h * .035), free = r.h - gap * (words.length - 1);
      let w = r.w, tall = m.reduce((s, b) => s + b.h * w / b.w, 0);
      if (tall > free * .72) { w *= free * .72 / tall; tall = free * .72; }      /* always something left to pull */
      size(w, tall + gap * (words.length - 1));
      let y = 0; p.ys = []; p.xs = [];
      words.forEach((t, i) => {
        const z = w / m[i].w, h = m[i].h * z;
        font(200 * z); x.fillText(t, m[i].l * z, y + m[i].a * z);
        p.ys.push(...straight(x, c, y, h)); y += h + gap;
      });
    }
    p.t = texture(c, {}, p.t);
  }

  function layout() {
    const portrait = W < H, gut = clamp(W * .04, 20, 56), top = (W > 900 ? 64 : 56) + (portrait ? 20 : 28);
    plates.forEach((p) => {
      if (p.kind === TYPE) {
        const f = floor(p.key) || H * .7;
        p.r = { x: gut, y: top, w: W - 2 * gut, h: Math.max(120, f - top - (portrait ? 28 : 36)) };
        if (p.key === "hero" && W > 900 && !portrait) {                     /* computers: the mark stands beside the title, above the buttons */
          const l = Math.max(W * .44, gut + 580); p.r.x = l; p.r.w = W - gut - l; p.r.h = Math.max(200, H - top - 160);
        }
        draw(p); return;
      }
      const [rw, rh] = p.work.ratio, a = rw / rh, wide = a > 1.3;
      const h = Math.min(H * (portrait ? .5 : wide ? .56 : .63), W * (portrait ? .86 : .62) / a), w = h * a;
      p.r = { x: (W - w) / 2, y: Math.max(top - 12, H * (portrait ? .42 : .455) - h / 2), w, h };
    });
  }

  /* ---------- the pull ---------- */
  const cursor = { x: 0, y: 0, on: false, i: 0 };       /* -1..1; i: how much the lettering listens to it */
  const drag = { y: -999, v: 0, d: 0, last: null };
  let time = 0, rise = 0, busy = 0, view = { a: 0, b: 1, e: 0 }, segA = -1, segB = -1;
  /* `ex` pixels shared between the rows (or columns), most of them where the attention is: k, from -1 to 1 */
  const share = (at, size, ex, k) => {
    const w = at.map((v) => { const d = (v / size * 2 - 1 - k) / .62; return .06 + Math.exp(-d * d); }), sum = w.reduce((a, b) => a + b, 0);
    return w.map((v) => ex * v / sum);
  };
  const four = (a, fill) => [0, 1, 2, 3].map((i) => i < a.length ? a[i] : fill);
  function pulls(p) {
    const r = p.r, go = p.i === 0 ? rise : 1, idle = reduced ? 0 : .8;
    const ey = Math.max(0, r.h - p.h0) * go, ex = p.xs.length ? Math.max(0, r.w - p.w0) * go : 0;
    const my = clamp((((1 - cursor.y) / 2 * H - r.y) / r.h - .5) * 2, -1, 1), mx = clamp((((1 + cursor.x) / 2 * W - r.x) / r.w - .5) * 2, -1, 1);
    const ky = mix(Math.sin(time * .62) * idle, my, cursor.i), kx = mix(Math.sin(time * .43 + 1.2) * idle, mx, cursor.i);
    return { w: p.w0 + ex, h: p.h0 + ey, ys: four(p.ys, 1e6), yb: four(share(p.ys, p.h0, ey, ky), 0), xs: four(p.xs, 1e6), xb: four(share(p.xs, p.w0, ex, kx), 0) };
  }

  /* variations: the next one is pulled out of the one on show */
  function vary(p, on, dt) {
    if (p.slots.length < 2 || reduced) return;
    if (!on && !p.rippling) { p.next = 0; return; }
    if (!p.next) p.next = time + 2.2;
    const nx = (p.cur + 1) % p.slots.length;
    if (!p.rippling && time > p.next && p.slots[nx].t) { p.rippling = true; p.ripple = 0; }
    if (p.rippling) {
      p.ripple += dt / 1.5;
      if (p.ripple >= 1) { p.rippling = false; p.cur = nx; p.ripple = 0; p.next = time + 3; sharpen(p); }
    }
  }
  function bind(p, side, shift) {
    const u0 = side === "A" ? 0 : 4, tex = (i, t) => { gl.activeTexture(gl.TEXTURE0 + u0 + i); gl.bindTexture(gl.TEXTURE_2D, t || blank); };
    const r = p.r;
    if (p.kind === TYPE) {
      const o = pulls(p);
      tex(0, p.t); tex(1); tex(2); tex(3);
      gl.uniform4f(U["uR" + side], r.x + (r.w - o.w) / 2, r.y + (r.h - o.h) / 2 + shift, o.w, o.h);
      gl.uniform4f(U["uK" + side], TYPE, -1, 0, 0);
      const low = side.toLowerCase();
      gl.uniform4fv(U["uY" + side], o.ys); gl.uniform4fv(U["uY" + low], o.yb); gl.uniform4fv(U["uX" + side], o.xs); gl.uniform4fv(U["uX" + low], o.xb);
      gl.uniform4f(U["uN" + side], p.w0, p.h0, 0, 0);
      return;
    }
    const s = p.slots[p.cur], s2 = p.slots[(p.cur + 1) % p.slots.length];
    tex(0, s.t); tex(1, s2.t); tex(2, p.mask); tex(3, s.amb);
    gl.uniform4f(U["uR" + side], r.x, r.y + shift, r.w, r.h);
    gl.uniform4f(U["uK" + side], p.kind, p.rippling ? p.ripple : -1, s.gain, 0);
  }
  const front = () => plates[view.e < .5 ? view.a : view.b];

  const R = {
    /* v: { a, b, e } = between which plates, and how far */
    frame(dt, v, mouse, ready) {
      const t0 = performance.now();
      time += dt;
      view = v.b < v.a ? { a: v.b, b: v.a, e: 1 - v.e } : v;        /* going back is the same road, the other way */
      const A = plates[view.a], B = plates[view.b], e = view.e;
      if (segA !== view.a || segB !== view.b) { segA = view.a; segB = view.b; sharpen(A); sharpen(B); }
      busy = Math.sin(Math.PI * clamp(e));
      rise = reduced ? 1 : rise + ((ready ? 1 : 0) - rise) * (1 - Math.exp(-dt * 2.6));
      cursor.x = mouse.x; cursor.y = mouse.y;
      cursor.i += ((cursor.on && fine && !reduced ? 1 : 0) - cursor.i) * (1 - Math.exp(-dt * 2.5));

      /* the rows the cursor crosses are dragged along, and slide back */
      const x = (1 + mouse.x) / 2 * W;
      if (drag.last != null && cursor.on && fine && !reduced && busy < .2) drag.d += (x - drag.last) * (front().work ? .55 : .3);
      drag.last = x; drag.y = (1 - mouse.y) / 2 * H;
      drag.v += (-drag.d * 90 - drag.v * 13) * dt; drag.d = clamp(drag.d + drag.v * dt, -120, 120);
      if (Math.abs(drag.d) < .05 && Math.abs(drag.v) < .5) drag.d = drag.v = 0;

      vary(A, e < .08, dt); vary(B, e > .92, dt);
      const q = reduced ? 0 : H * .08;
      bind(A, "A", -q * smooth(0, 1, e)); bind(B, "B", q * (1 - smooth(0, 1, e)));
      gl.uniform2f(U.uRes, W, H); gl.uniform1f(U.uPx, 1 / dpr); gl.uniform1f(U.uTime, time % 3600); gl.uniform1f(U.uE, e);
      gl.uniform2f(U.uPan, reduced ? 0 : mouse.x * -.018, reduced ? 0 : mouse.y * -.018);
      gl.uniform3f(U.uDrag, drag.y, drag.d, H * .07);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      /* adapt */
      perf.acc += Math.max(dt, (performance.now() - t0) / 1000); perf.n++;
      if (perf.acc > 1.5) {
        perf.slow = perf.acc / perf.n > 1 / 42 ? perf.slow + 1 : 0; perf.acc = perf.n = 0;
        if (perf.slow >= 2 && level < LEVELS.length - 1 && busy < .02) { level++; perf.slow = 0; R.resize(); }
      }
    },
    /* does anything move on its own right now? */
    get calm() { const p = front(); return busy < .01 && !p.rippling && p.kind === ART && !drag.d; },
    /* is the top of the screen blue right now? */
    get blue() { return plates[view.e < .7 ? view.a : view.b].kind === TYPE; },
    /* what is under a point of the screen */
    hit(cx, cy) {
      if (busy > .3) return null;
      const p = front(), r = p.r;
      if (cx < r.x || cy < r.y || cx > r.x + r.w || cy > r.y + r.h) return null;
      return { key: p.key, x: cx, y: cy, work: p.work };
    },
    point(on) { cursor.on = on; },
    shock(h) { if (!reduced) drag.v += (h.x < W / 2 ? 1 : -1) * 2600; },
    redraw() { if (!gl.isContextLost()) layout(); },
    resize() {
      W = innerWidth; H = innerHeight; dpr = Math.min(devicePixelRatio || 1, LEVELS[level]);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); gl.viewport(0, 0, canvas.width, canvas.height);
      layout();
    }
  };
  boot(); R.resize();
  canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
  canvas.addEventListener("webglcontextrestored", () => {
    boot();
    plates.forEach((p) => { p.t = null; p.mask = p.maskImg ? texture(p.maskImg) : null; p.slots.forEach((s) => { s.t = s.amb = null; upload(s); }); });
    R.resize();
  });
  return R;
}

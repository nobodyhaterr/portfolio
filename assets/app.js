/* NOBODYHATERR® — the exhibition.
   One fixed WebGL canvas; the page scroll moves the camera along a gallery wall.
   Content lives in assets/content.js. No build step: three.js is vendored in assets/vendor. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Group, Mesh, PlaneGeometry, BoxGeometry, ExtrudeGeometry, ConeGeometry, CylinderGeometry,
  AdditiveBlending, DoubleSide, Vector4, Points, BufferGeometry, Float32BufferAttribute,
  ShaderMaterial, MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, TextureLoader, CanvasTexture,
  SRGBColorSpace, ACESFilmicToneMapping, PMREMGenerator, Vector2, Vector3, Raycaster, DirectionalLight, SpotLight, Matrix3,
  LinearFilter, LinearMipmapLinearFilter, MathUtils, SVGLoader, RoomEnvironment, Reflector
} from "./vendor/three.min.js";

const S = window.SITE, STR = window.STR;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const pad = (n) => String(n).padStart(2, "0");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const slug = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const RM = matchMedia("(prefers-reduced-motion: reduce)");
const FINE = matchMedia("(hover: hover) and (pointer: fine)");
const root = document.documentElement;

/* ================================================================== i18n */
let LANG = "en";
try { LANG = localStorage.getItem("lang"); } catch (e) {}
if (LANG !== "fr" && LANG !== "en") LANG = (navigator.language || "").toLowerCase().startsWith("fr") ? "fr" : "en";
const T = (k) => ((STR[LANG] && STR[LANG][k]) || STR.en[k] || k)
  .replace("{g}", String(graphics.length)).replace("{m}", String(motion.length));
const loc = (o) => (o ? o[LANG] || o.en : "");
function applyI18n(r = document) {
  $$("[data-i18n]", r).forEach((e) => { e.textContent = T(e.dataset.i18n); });
  $$("[data-i18n-html]", r).forEach((e) => { e.innerHTML = T(e.dataset.i18nHtml); });
  $$("[data-i18n-attr]", r).forEach((e) => e.dataset.i18nAttr.split(";").forEach((p) => { const [a, k] = p.split(":"); e.setAttribute(a, T(k)); }));
}

/* ================================================================= works */
/* `wall: true` hangs a work on the 3D wall, `index: true` lists it in the Index; a work with neither is not shown. */
const onWall = (d) => d.wall !== false, inIndex = (d) => !!d.index;
const proj = S.projects.filter((d) => onWall(d) || inIndex(d)).map((d) => ({ kind: "p", d, ratio: d.ratio || [1, 1], tex: d.slides.map((s) => `assets/${s.src}-s.webp`) }));
const vids = S.videos.filter((d) => onWall(d) || inIndex(d)).map((d) => ({ kind: "v", d, ratio: [16, 9], tex: d.yt.map((id) => `assets/yt-${id}.webp`) }));
const graphics = proj.filter((w) => onWall(w.d)), motion = vids.filter((w) => onWall(w.d));
const works = [...graphics, ...motion, ...proj.filter((w) => !onWall(w.d)), ...vids.filter((w) => !onWall(w.d))];
works.forEach((w, n) => { w.no = n + 1; w.slug = slug(w.d.title); w.motion = w.kind === "v"; });
const hung = [...graphics, ...motion], listed = works.filter((w) => inIndex(w.d));
hung.forEach((w, k) => { w.wallNo = k + 1; });
listed.forEach((w, k) => { w.ixNo = k + 1; });
const catOf = (w) => loc(w.d.cat);

/* Stops: one viewport of scroll each. */
const stops = [{ key: "hero" }, { key: "intro" }, ...graphics.map((w) => ({ key: "work", w }))];
if (motion.length) stops.push({ key: "motion" }, ...motion.map((w) => ({ key: "work", w })));
stops.push({ key: "end" });
stops.forEach((s, i) => { s.i = i; if (s.w) s.w.stop = i; });
const N = stops.length;
const stopOf = (key) => stops.findIndex((s) => s.key === key);

/* ================================================================== DOM */
const track = $("#track"), hud = $("#hud"), canvas = $("#gl"), bar = $("#bar");
const TAIL = .55;                         /* scroll left after the last stop, before the index arrives */
track.style.setProperty("--n", N + TAIL);
const panels = $$(".panel", hud).map((el) => ({ el, i: stopOf(el.dataset.stop) }));
const caps = stops.filter((s) => s.w).map((s) => {
  const el = document.createElement("div");
  el.className = "cap";
  el.dataset.w = s.w.no;
  $("#caps").appendChild(el);
  return { el, i: s.i, w: s.w };
});
function renderCaps() {
  caps.forEach(({ el, w }) => {
    el.innerHTML = `<p class="cap__n"><b>${pad(w.wallNo)}</b> / ${pad(hung.length)}</p>
      <h3 class="cap__t">${esc(w.d.title)}</h3>
      <p class="cap__m">${esc(catOf(w))} · ${esc(w.d.year)}</p>
      <a class="btn btn--ghost cap__a" href="#/${w.slug}" data-open="${w.no}"><span>${T(w.motion ? "cap.watch" : "cap.view")}</span><svg aria-hidden="true"><use href="#arrow"/></svg></a>`;
  });
}
const dots = $("#prog-dots");
stops.forEach((s, i) => {
  if (i === 0) return;
  const b = document.createElement("button");
  b.type = "button"; b.dataset.go = i;
  b.setAttribute("aria-label", s.w ? s.w.d.title : s.key);
  dots.appendChild(b);
});
$("#prog-t").textContent = pad(N - 1);

/* ============================================================== WebGL */
let gl = null;
try {
  const r = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  if (!r.getContext()) throw new Error("no ctx");
  gl = r;
} catch (e) { root.classList.add("no-gl"); }

/* Quality adapts to the machine: it starts from a guess (cores, memory, screen) and steps down while
   frames come in late; the floor reflection and the dust go first, then resolution. Never steps back up,
   so it never oscillates. */
const Q = {
  level: 0,
  LEVELS: [
    { dpr: 1.75, refl: .5, dust: 1 },
    { dpr: 1.35, refl: .33, dust: 1 },
    { dpr: 1.1, refl: 0, dust: .5 },
    { dpr: .85, refl: 0, dust: 0 }
  ],
  acc: 0, n: 0, slow: 0,
  get L() { return this.LEVELS[this.level]; },
  init() {
    const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 8;
    if (MOBILE || cores <= 4 || mem <= 4) this.level = 1;
    if ((MOBILE && cores <= 4) || mem <= 2) this.level = 2;
  },
  apply(first) {
    const L = this.L;
    gl.setPixelRatio(Math.min(devicePixelRatio, L.dpr));
    if (!first) gl.setSize(innerWidth, innerHeight, false);
    if (reflector) {
      if (!L.refl) { reflector.visible = false; }
      else reflector.getRenderTarget().setSize(Math.round(innerWidth * L.refl), Math.round(innerHeight * L.refl));
    }
    if (dust) { dust.visible = L.dust > 0; dust.geometry.setDrawRange(0, Math.floor(dust.geometry.attributes.position.count * L.dust)); }
  },
  /* called with every rendered frame's duration */
  tick(dt) {
    this.acc += dt; this.n++;
    if (this.acc < 1.5) return;
    const avg = this.acc / this.n; this.acc = 0; this.n = 0;
    this.slow = avg > 1 / 45 ? this.slow + 1 : 0;
    if (this.slow >= 2 && this.level < this.LEVELS.length - 1) { this.level++; this.slow = 0; this.apply(); }
  }
};
let dust = null;
const state = {
  s: 0, sT: 0, vh: innerHeight, mouse: new Vector2(), mouseS: new Vector2(), hover: null, time: 0,
  fade: 0, sheet: false, ready: false, spin: 0, spinV: 0, intro: 0, visible: true, lights: []
};

let logoSpot = null, rim = null, shared, scene, camera, cams = [], art = [], logo, tiles = [], wallMat, wallTitle, motionTitle, placards = [], reflector;
const pos = new Vector3(), tgt = new Vector3(), tmp = new Vector3();
const FOV = 32;
const H_LOGO = 1.6, Y0 = 0, FLOOR = -1.62, CEIL = 2.3, TRACK_Z = 2.1;
/* two walls meet in a corner: the graphics hang on the first (along x), the motion room on the second (along z) */
const WALLS = [
  { o: new Vector3(), a: new Vector3(1, 0, 0), n: new Vector3(0, 0, 1), ry: 0 },
  { o: new Vector3(), a: new Vector3(0, 0, 1), n: new Vector3(-1, 0, 0), ry: -Math.PI / 2 }
];
const wp = (wi, s, y, d, out = new Vector3()) => out.copy(WALLS[wi].o).addScaledVector(WALLS[wi].a, s).addScaledVector(WALLS[wi].n, d).setY(y);
const LUX = 11;   /* lamp power: 1.0 drive puts the wall's centre at about full albedo */
const MOBILE = matchMedia("(max-width: 700px)").matches;

function buildScene() {
  Q.apply(true);
  gl.setSize(innerWidth, innerHeight, false);
  gl.toneMapping = ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.05;
  gl.outputColorSpace = SRGBColorSpace;

  scene = new Scene();
  scene.background = new Color(0x09090a);
  camera = new PerspectiveCamera(FOV, innerWidth / innerHeight, 0.1, 200);
  const pm = new PMREMGenerator(gl);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentRotation.set(.3, Math.PI * .66, 0);    /* one soft panel sweeps across the gloss-black logo as it turns */
  pm.dispose();

  logoSpot = new SpotLight(0xfff1de, 0, 9, .5, .8, 2);
  logoSpot.position.set(0, CEIL - .2, TRACK_Z); logoSpot.target.position.set(0, -.1, 0);
  scene.add(logoSpot, logoSpot.target);
  rim = new DirectionalLight(0xff6a3d, 2.2); rim.position.set(2.5, -1.2, -1.5);
  scene.add(rim);
  const key = new DirectionalLight(0xffffff, 1.4);
  key.position.set(-3, 6, 6);
  scene.add(key);

  /* ---------- layout along the wall ---------- */
  const size = (w) => {
    const [rw, rh] = w.ratio;
    if (w.motion) return [2.9, 2.9 * rh / rw];
    const h = rh > rw * 1.05 ? 1.72 : 1.5;
    return [h * rw / rh, h];
  };
  let x = 6.6;
  const titleX = 2.95;
  graphics.forEach((w, k) => { const [ww, hh] = size(w); if (k) x += ww / 2; w.wall = 0; w.s = w.x = x; w.wd = ww; w.ht = hh; x += ww / 2 + 1.9; });
  const CX = x + .9, wallStart = -4.5;                 /* the corner */
  WALLS[1].o.set(CX, 0, 0);
  let z = 2.2;
  const motionS = z;
  if (motion.length) {
    z += 4.4;
    motion.forEach((w, k) => { const [ww, hh] = size(w); if (k) z += ww / 2; else z += ww / 2 - 1.45; w.wall = 1; w.s = z; w.wd = ww; w.ht = hh; z += ww / 2 + 1.8; });
  }
  const Zend = z + 2.6;
  state.layout = { titleX, motionS, wallStart, CX, Zend };

  /* ---------- the room ----------
     Lighting is computed per pixel from real spot lights: each fixture on the ceiling track has a
     position, an aim and a cone; the wall, floor and prints receive inverse-square light with the
     angle of incidence, and each framed work (and the logo) casts its own soft shadow on the wall. */
  const MAXL = 18, midX = (wallStart + CX) / 2, len = CX - wallStart, DEPTH = Math.max(16, Zend + 1.5);
  const maskTex = markMask();
  shared = {
    uLF: { value: Array.from({ length: MAXL }, () => new Vector3()) },
    uLD: { value: Array.from({ length: MAXL }, () => new Vector3(0, -1, 0)) },
    uLC: { value: Array.from({ length: MAXL }, () => new Vector2(.9, .95)) },
    uLI: { value: new Float32Array(MAXL) },
    uLB: { value: Array.from({ length: MAXL }, () => new Vector4()) },
    uLZ: { value: new Float32Array(MAXL) },
    uLW: { value: new Float32Array(MAXL) },
    uCX: { value: CX },
    uLN: { value: 0 },
    uAmb: { value: 0 },
    uHalo: { value: new Color(0xff6a3d) },
    uHaloI: { value: 0 },
    uLogo: { value: new Vector4(0, .05, H_LOGO * 420 / 562 / 2, H_LOGO / 2) },
    uLogoC: { value: new Vector3() },
    uBench: { value: new Vector2(-99, 0) },
    uLogoR: { value: new Matrix3() },
    uMask: { value: maskTex },
    uTime: { value: 0 }
  };
  const GLSL = `
    #define MAXL ${MAXL}
    uniform vec3 uLF[MAXL]; uniform vec3 uLD[MAXL]; uniform vec2 uLC[MAXL]; uniform float uLI[MAXL];
    uniform vec4 uLB[MAXL]; uniform float uLZ[MAXL]; uniform float uLW[MAXL]; uniform float uCX; uniform int uLN;
    uniform float uAmb; uniform vec3 uHalo; uniform float uHaloI; uniform vec4 uLogo; uniform sampler2D uMask; uniform vec3 uLogoC; uniform mat3 uLogoR; uniform vec2 uBench;
    varying vec3 vW;
    const vec3 WARM = vec3(1., .955, .89);
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
    float fbm(vec2 p){ return .5*noise(p) + .25*noise(p*2.03) + .125*noise(p*4.01) + .0625*noise(p*8.07); }
    /* a point in a wall's own frame: (along, height, out from the wall) */
    vec3 loc(vec3 P, float w){ return w < .5 ? P : vec3(P.z, P.y, uCX - P.x); }
    float spot(int i, vec3 P, vec3 N){
      vec3 Lv = uLF[i] - P; float d2 = dot(Lv, Lv); vec3 l = Lv * inversesqrt(d2);
      float cone = smoothstep(uLC[i].x, uLC[i].y, dot(-l, uLD[i]));
      return cone * cone * max(dot(N, l), 0.) / (d2 + .6);
    }
    /* soft shadow of the occluder in front of light i: project P towards the lamp onto the occluder's plane */
    float occl(int i, vec3 P){
      float z = uLZ[i]; if (abs(z) < 1e-4) return 1.;
      vec3 F = uLF[i]; vec4 b = uLB[i];
      if (z < 0.) {                                     /* the logo: ray to the lamp against its real, turning plane */
        vec3 n = vec3(uLogoR[0][2], uLogoR[1][2], uLogoR[2][2]);
        float den = dot(F - P, n); if (abs(den) < 1e-4) return 1.;
        float t = dot(uLogoC - P, n) / den;
        if (t <= 0. || t >= 1.) return 1.;
        vec3 lq = uLogoR * (P + t * (F - P) - uLogoC);
        vec2 uv = lq.xy / (b.zw * 3.) + .5;
        float pen = .03 + .16 * t / (1. - t);          /* penumbra grows with the gap between logo and wall */
        float lod = log2(max(1., pen * 220.));
        float m = texture2D(uMask, clamp(uv, 0., 1.), lod).r;
        return 1. - m * .6;
      }
      vec3 Pl = loc(P, uLW[i]), Fl = loc(F, uLW[i]);
      float t = (z - Pl.z) / (Fl.z - Pl.z);
      if (t <= 0. || t >= 1.) return 1.;
      vec3 Q = Pl + t * (Fl - Pl);
      float pen = .012 + .22 * t / (1. - t);
      vec2 q = abs(Q.xy - b.xy) - b.zw;
      return 1. - (1. - smoothstep(-pen, pen, max(q.x, q.y))) * .55;
    }`;
  const VS = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const F0 = FLOOR.toFixed(3), C0 = CEIL.toFixed(3);

  const mkWall = (wi) => new ShaderMaterial({
    uniforms: Object.assign({ uWall: { value: wi } }, shared), vertexShader: VS,
    fragmentShader: GLSL + `
      uniform float uWall;
      void main(){
        vec3 P = vW, N = uWall < .5 ? vec3(0., 0., 1.) : vec3(-1., 0., 0.);
        vec3 Lp = loc(P, uWall);
        vec3 E = vec3(uAmb);
        for (int i = 0; i < MAXL; i++) {
          if (i >= uLN) break;
          vec3 dv = uLF[i] - P;
          if (uLI[i] < .01 || dot(dv.xz, dv.xz) > 24.) continue;
          float oc = abs(uLW[i] - uWall) < .5 ? occl(i, P) : 1.;
          E += WARM * uLI[i] * spot(i, P, N) * oc;
        }
        vec2 dh = (P.xy - uLogo.xy) / vec2(1.25, 1.45);
        E += uHalo * uHaloI * exp(-dot(dh, dh) * 1.5) * (1. - uWall);
        float plaster = .93 + .05 * fbm(Lp.xy * 7.) + .04 * noise(Lp.xy * 90.);
        float ao = mix(.5, 1., smoothstep(${F0}, ${F0} + .6, P.y)) * mix(.6, 1., smoothstep(${C0}, ${C0} - .45, P.y));
        float dc = uWall < .5 ? uCX - P.x : P.z;                     /* the corner gathers shade */
        ao *= mix(.45, 1., smoothstep(0., .9, dc));
        vec3 c = vec3(.2, .194, .186) * plaster * E * ao;
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  wallMat = mkWall(0);
  const wall = new Mesh(new PlaneGeometry(len, CEIL - FLOOR, 1, 1), wallMat);
  wall.position.set(midX, (CEIL + FLOOR) / 2, 0);
  scene.add(wall);
  const wall2 = new Mesh(new PlaneGeometry(DEPTH, CEIL - FLOOR, 1, 1), mkWall(1));
  wall2.rotation.y = -Math.PI / 2; wall2.position.set(CX, (CEIL + FLOOR) / 2, DEPTH / 2);
  scene.add(wall2);

  const dark = new MeshStandardMaterial({ color: 0x0a0a0b, roughness: .5, metalness: .1, envMapIntensity: .35 });
  const plinth = new Mesh(new BoxGeometry(len, .08, .018), new MeshStandardMaterial({ color: 0x0c0c0d, roughness: .7, envMapIntensity: .15 }));
  plinth.position.set(midX, FLOOR + .04, .009);
  const plinth2 = new Mesh(new BoxGeometry(.018, .08, DEPTH), plinth.material);
  plinth2.position.set(CX - .009, FLOOR + .04, DEPTH / 2);
  scene.add(plinth, plinth2);

  /* floor: polished concrete over a soft mirror (large screens), lit by the same spots + bounce from the wall */
  const floorMat = new ShaderMaterial({
    uniforms: shared, vertexShader: VS, transparent: !MOBILE, depthWrite: false,
    fragmentShader: GLSL + `
      void main(){
        vec3 P = vW, N = vec3(0., 1., 0.);
        vec3 E = vec3(uAmb * .7);
        for (int i = 0; i < MAXL; i++) {
          if (i >= uLN) break;
          vec3 dv = uLF[i] - P;
          if (uLI[i] < .01 || dot(dv.xz, dv.xz) > 30.) continue;
          E += WARM * uLI[i] * spot(i, P, N);
          vec3 Ll = loc(P, uLW[i]), Fl = loc(uLF[i], uLW[i]);
          vec2 d = vec2((Ll.x - Fl.x) / 1.5, (Ll.z - .55) / 1.3);
          E += WARM * uLI[i] * .0085 * exp(-dot(d, d));             /* light bounced off the lit wall */
        }
        vec2 dh = vec2((P.x - uLogo.x) / 1.6, (P.z - .4) / 1.2);
        E += uHalo * uHaloI * .18 * exp(-dot(dh, dh));
        float m = fbm(P.xz * vec2(.8, 1.1)) * .55 + fbm(P.xz * 6.) * .3 + noise(P.xz * 80.) * .15;
        float dw = min(P.z, uCX - P.x);
        float ao = mix(.4, 1., smoothstep(0., .45, dw));
        /* saw-cut joints in the concrete, every 2.4 m */
        vec2 jg = abs(fract(P.xz / 2.4 + vec2(.5, .0)) - .5) * 2.4;
        float joint = 1. - .45 * (1. - smoothstep(.0, .012, min(jg.x, jg.y)));
        /* contact shadow under the bench */
        vec2 bq = abs(P.xz - uBench.xy) - vec2(.86, .2);
        float bs = 1. - .7 * (1. - smoothstep(-.05, .32, max(bq.x, bq.y)));
        ao *= joint * bs;
        float far = 1. - smoothstep(6., 14., dw);
        vec3 c = vec3(.11, .107, .102) * (.8 + .4 * m) * E * ao * far;
        gl_FragColor = vec4(c, ${MOBILE ? "1." : "mix(.78, .9, m)"});
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  if (!MOBILE) {
    reflector = new Reflector(new PlaneGeometry(len, DEPTH), {
      textureWidth: Math.round(innerWidth * .4), textureHeight: Math.round(innerHeight * .4), color: 0x9a9a9a
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(midX, FLOOR - .001, DEPTH / 2);
    scene.add(reflector);
  }
  const floor = new Mesh(new PlaneGeometry(len, DEPTH), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(midX, FLOOR, DEPTH / 2);
  floor.renderOrder = 1;
  scene.add(floor);

  /* ceiling (with a soft glow around each lamp), end walls */
  const ceilMat = new ShaderMaterial({
    uniforms: shared, vertexShader: VS,
    fragmentShader: GLSL + `
      void main(){
        vec3 P = vW; vec3 E = vec3(uAmb * (1.1 - smoothstep(0., 8., min(P.z, uCX - P.x)) * .7));
        for (int i = 0; i < MAXL; i++) { if (i >= uLN) break; vec2 d = vec2(P.x - uLF[i].x, P.z - uLF[i].z); E += WARM * uLI[i] * .004 * exp(-dot(d, d) * 2.5); }
        float seam = 1. - .4 * (1. - smoothstep(0., .012, abs(fract(P.x / 1.2 + .5) - .5)));
        gl_FragColor = vec4(vec3(.09) * E * seam, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const ceil = new Mesh(new PlaneGeometry(len, DEPTH), ceilMat);
  ceil.rotation.x = Math.PI / 2; ceil.position.set(midX, CEIL, DEPTH / 2); scene.add(ceil);
  const endMat = new MeshBasicMaterial({ color: 0x0a0a0b, toneMapped: false });
  [[wallStart, Math.PI / 2]].forEach(([x, r]) => {
    const m = new Mesh(new PlaneGeometry(DEPTH, CEIL - FLOOR), endMat);
    m.rotation.y = r; m.position.set(x, (CEIL + FLOOR) / 2, DEPTH / 2); scene.add(m);
  });

  /* the track and its lamps */
  const metal = new MeshStandardMaterial({ color: 0x141416, roughness: .3, metalness: .9, envMapIntensity: .8 });
  /* an L-shaped track that turns the corner with the walls */
  const r0 = CX - TRACK_Z - wallStart - .2;
  const rail = new Mesh(new BoxGeometry(r0 + .0225, .03, .045), metal);
  rail.position.set(wallStart + .2 + r0 / 2 + .011, CEIL - .015, TRACK_Z); scene.add(rail);
  const r1 = DEPTH - .2 - TRACK_Z;
  const rail2 = new Mesh(new BoxGeometry(.045, .03, r1), metal);
  rail2.position.set(CX - TRACK_Z, CEIL - .015, TRACK_Z + r1 / 2); scene.add(rail2);
  const beamMat = () => new ShaderMaterial({
    uniforms: { uK: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false,
    vertexShader: `varying float vV; varying float vF; void main(){ vV = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.);
      vec3 n = normalize(normalMatrix * normal); vF = abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uK; varying float vV; varying float vF;
      void main(){ float a = uK * pow(vV, 2.2) * pow(vF, 2.5); gl_FragColor = vec4(vec3(1., .95, .87) * a, 1.); }`
  });
  /* addLight(wall, along, aimY, radius on the wall, occluder) -> a light the update loop drives */
  state.addLight = (wi, x, ty, r, occ) => {
    const from = wp(wi, x, CEIL - .2, TRACK_Z), to = wp(wi, x, ty, 0);
    const h = from.distanceTo(to), outer = Math.atan(r / h);
    const L = { wall: wi, pos: from, dir: to.clone().sub(from).normalize(), cOut: Math.cos(outer), cIn: Math.cos(outer * .38), occ, I: 0, i: state.lights.length };
    const stem = new Mesh(new CylinderGeometry(.007, .007, .16, 8), metal); wp(wi, x, CEIL - .09, TRACK_Z, stem.position); scene.add(stem);
    const can = new Group(); can.position.copy(from);
    const body = new Mesh(new CylinderGeometry(.044, .05, .18, 28), metal); body.rotation.x = Math.PI / 2; can.add(body);
    const lens = new Mesh(new CylinderGeometry(.038, .038, .004, 28), new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    lens.rotation.x = Math.PI / 2; lens.position.z = .091; can.add(lens);
    can.lookAt(to); scene.add(can);
    const cone = new ConeGeometry(h * Math.tan(outer * .9), h, 48, 1, true);
    cone.translate(0, -h / 2, 0); cone.rotateX(-Math.PI / 2);
    const beam = new Mesh(cone, beamMat()); beam.position.copy(from); beam.lookAt(to); beam.renderOrder = 3;
    scene.add(beam);
    L.lens = lens.material; L.beam = beam.material; L.h = h; L.outer = outer;
    state.lights.push(L);
    return L;
  };

  /* a bench, because people sit in front of the works */
  const benchX = graphics.length > 1 ? (graphics[0].x + graphics[1].x) / 2 : 6;
  const wood = new MeshStandardMaterial({ color: 0x2a221c, roughness: .55, metalness: 0, envMapIntensity: .5 });
  const bench = new Group();
  const seat = new Mesh(new BoxGeometry(1.7, .06, .42), wood); seat.position.y = FLOOR + .44; bench.add(seat);
  [-.72, .72].forEach((dx) => { const leg = new Mesh(new BoxGeometry(.05, .41, .38), dark); leg.position.set(dx, FLOOR + .205, 0); bench.add(leg); });
  bench.position.set(benchX, 0, 3.1);
  shared.uBench.value.set(benchX, 3.1);
  scene.add(bench);

  buildLogo();
  buildWorks();
  wallTitle = textPlane(3.7, 1.85, drawWallTitle); wallTitle.mesh.position.set(titleX + .15, .05, .01);
  if (motion.length) { motionTitle = textPlane(3.7, 1.85, drawMotionTitle); wp(1, motionS + 1.4, .05, .01, motionTitle.mesh.position); motionTitle.mesh.rotation.y = WALLS[1].ry; }
  const add = state.addLight;
  state.fx = {
    logo: add(0, 0, -.1, 1.55, { logo: true }),
    title: add(0, titleX + .15, -.1, 1.9, null),
    motion: motion.length ? add(1, motionS + 1.4, -.1, 1.9, null) : null
  };
  works.forEach((w) => { if (w.g) w.fx = add(w.wall, w.s, Y0 - w.ht * .08, Math.hypot(w.wd, w.ht) * .5 * 1.25 + .55, { w }); });
  buildDust();
  Q.apply(true);
  layoutCams();
  gl.compile(scene, camera);               /* compile every shader now, not mid-scroll */
}

/* the mark's silhouette, for the shadow the logo casts on the wall (mipmapped: blur for free) */
function markMask() {
  const c = document.createElement("canvas"); c.width = 256; c.height = 512;
  const x = c.getContext("2d");
  x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height);
  x.translate(c.width / 6, c.height / 6);                       /* a third of padding: blur never meets the edge */
  x.scale(c.width / 1.5 / 420, c.height / 1.5 / 562);
  x.fillStyle = "#fff";
  x.fill(new Path2D("M0 0H278V70A72 72 0 0 0 350 142H420V420H208A72 72 0 0 0 136 492V562H0V425H68.5A73.5 73.5 0 0 0 68.5 278H0Z M136 136H210A74 74 0 0 1 284 210V283H210A74 74 0 0 1 136 209Z"), "evenodd");
  const t = new CanvasTexture(c);
  t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
  return t;
}

/* dust: motes drifting through the room, only visible where a beam crosses them */
function buildDust() {
  const n = MOBILE ? 600 : 1500, p = [], r = [];
  for (let i = 0; i < n; i++) {
    const L = state.layout, y = FLOOR + Math.random() * (CEIL - FLOOR), d = .08 + Math.random() * 2.1;
    if (i % 3) p.push(L.wallStart + Math.random() * (L.CX - L.wallStart), y, d);
    else p.push(L.CX - d, y, Math.random() * L.Zend);
    r.push(Math.random());
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.setAttribute("aR", new Float32BufferAttribute(r, 1));
  const m = new ShaderMaterial({
    uniforms: Object.assign({ uTime: shared.uTime, uPx: { value: Math.min(devicePixelRatio, 2) } }, shared),
    transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    vertexShader: `
      #define MAXL ${shared.uLF.value.length}
      uniform vec3 uLF[MAXL]; uniform vec3 uLD[MAXL]; uniform vec2 uLC[MAXL]; uniform float uLI[MAXL]; uniform int uLN;
      uniform float uTime, uPx; attribute float aR; varying float vA;
      void main(){
        vec3 P = position;
        float tt = uTime * (.02 + aR * .03);
        P.y = ${FLOOR.toFixed(2)} + mod(P.y - ${FLOOR.toFixed(2)} - tt * 1.5, ${(CEIL - FLOOR).toFixed(2)});
        P.x += sin(uTime * .21 + aR * 40.) * .18; P.z += cos(uTime * .17 + aR * 23.) * .12;
        float b = 0.;
        for (int i = 0; i < MAXL; i++) { if (i >= uLN) break;
          vec3 l = P - uLF[i]; float d = length(l);
          b += uLI[i] * smoothstep(uLC[i].x, mix(uLC[i].x, uLC[i].y, .6), dot(l / d, uLD[i])) / (d * d + .4);
        }
        vA = min(b * .09, .9) * (.35 + .65 * fract(aR * 7.31)) * (.6 + .4 * sin(uTime * (1. + aR * 2.) + aR * 60.));
        vec4 mv = modelViewMatrix * vec4(P, 1.);
        gl_PointSize = uPx * (1. + aR * 1.6) * 7. / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying float vA; void main(){ float r = length(gl_PointCoord - .5); if (r > .5) discard;
      gl_FragColor = vec4(vec3(1., .94, .85) * vA * (1. - r * 2.), 1.); }`
  });
  const pts = new Points(g, m); pts.frustumCulled = false; pts.renderOrder = 4;
  dust = pts;
  scene.add(pts);
}

/* ---------- the mark, extruded; four tiles carve it out of a solid block on arrival ---------- */
function buildLogo() {
  const MARK = "M0 0H278V70A72 72 0 0 0 350 142H420V420H208A72 72 0 0 0 136 492V562H0V425H68.5A73.5 73.5 0 0 0 68.5 278H0Z M136 136H210A74 74 0 0 1 284 210V283H210A74 74 0 0 1 136 209Z";
  const TILES = [
    "M278 0H420V142H350A72 72 0 0 1 278 70Z",
    "M136 136H210A74 74 0 0 1 284 210V283H210A74 74 0 0 1 136 209Z",
    "M0 278H68.5A73.5 73.5 0 0 1 68.5 425H0Z",
    "M136 562V492A72 72 0 0 1 208 420H420V562Z"
  ];
  const sc = H_LOGO / 562, depth = 54;
  const geo = (d, rule = "nonzero") => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 562"><path fill-rule="${rule}" d="${d}"/></svg>`;
    const shapes = new SVGLoader().parse(svg).paths.flatMap((p) => p.toShapes(true));
    const g = new ExtrudeGeometry(shapes, { depth, bevelEnabled: true, bevelThickness: 7, bevelSize: 5, bevelSegments: 8, curveSegments: 40 });
    g.translate(-210, -281, -depth / 2);
    g.scale(sc, -sc, -sc);                       /* flip y (svg is y-down) and z together: a rotation, so faces keep their winding */
    return g;
  };
  /* gloss black: a deep lacquer that mirrors the room (and the ember glow in the dark) */
  const mat = new MeshPhysicalMaterial({
    color: 0x020203, metalness: 0, roughness: .1, clearcoat: 1, clearcoatRoughness: .02,
    reflectivity: .5, envMapIntensity: .2
  });
  logo = new Group();
  const mark = new Mesh(geo(MARK, "evenodd"), mat);
  mark.userData.logo = true;
  logo.add(mark);
  const DIR = [[1.1, 1.1, 1.6], [-.5, .7, 3.4], [-1.5, .1, 1.9], [.5, -1.4, 1.5]];
  TILES.forEach((d, i) => {
    const m = new Mesh(geo(d), mat.clone());
    m.material.transparent = true;
    m.userData.dir = new Vector3(...DIR[i]);
    m.userData.rot = new Vector3((Math.random() - .5) * 3, (Math.random() - .5) * 3, (Math.random() - .5) * 2);
    logo.add(m); tiles.push(m);
  });
  if (RM.matches) tiles.forEach((t) => { t.visible = false; });
  logo.position.set(0, Y0 + .05, .55);
  scene.add(logo);
}

/* ---------- the works ---------- */
const loader = new TextureLoader();
let toLoad = 0, loaded = 0;
function tex(url, onErr) {
  toLoad++;
  const t = loader.load(url, () => { loaded++; t.needsUpdate = true; progress(); }, undefined, () => { loaded++; progress(); onErr && onErr(); });
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = gl.capabilities.getMaxAnisotropy();
  t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
  return t;
}
const ART_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`;
const ART_FS = `
  uniform sampler2D uA, uB; uniform float uMix, uLight, uHover, uTime, uScan;
  varying vec2 vUv;
  void main(){
    vec3 c = mix(texture2D(uA, vUv).rgb, texture2D(uB, vUv).rgb, uMix);
    c *= 1. + uHover * .06;
    c *= 1. - uScan * (.1 + .1 * sin(vUv.y * 720. + uTime * 4.));
    float spot = mix(.78, 1.06, smoothstep(0., 1., vUv.y));
    c *= uLight * spot;
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }`;

function softShadowTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const x = c.getContext("2d");
  x.filter = "blur(18px)"; x.fillStyle = "#000"; x.fillRect(48, 48, 160, 160);
  const t = new CanvasTexture(c); return t;
}
let shadowTex;
function buildWorks() {
  shadowTex = softShadowTexture();
  const side = new MeshStandardMaterial({ color: 0x0d0d0f, roughness: .45, metalness: .2, envMapIntensity: .6 });
  const bezel = new MeshStandardMaterial({ color: 0x050506, roughness: .28, metalness: .6, envMapIntensity: .22 });
  works.forEach((w) => {
    if (w.s == null) return;
    const g = new Group();
    const thick = w.motion ? .08 : .045;
    const block = new Mesh(new BoxGeometry(w.wd + (w.motion ? .1 : 0), w.ht + (w.motion ? .1 : 0), thick), w.motion ? bezel : side);
    g.add(block);
    w.texs = w.tex.map((u) => tex(u));
    const mat = new ShaderMaterial({
      uniforms: { uA: { value: w.texs[0] }, uB: { value: w.texs[1] || w.texs[0] }, uMix: { value: 0 }, uLight: { value: 0 }, uHover: { value: 0 }, uTime: { value: 0 }, uScan: { value: w.motion ? 1 : 0 } },
      vertexShader: ART_VS, fragmentShader: ART_FS, toneMapped: false
    });
    const face = new Mesh(new PlaneGeometry(w.wd, w.ht), mat);
    face.position.z = thick / 2 + .0008;
    face.userData.work = w;
    g.add(face);
    const sh = new Mesh(new PlaneGeometry(w.wd * 1.6 + .12, w.ht * 1.6 + .12), new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0, toneMapped: false }));
    sh.position.set(0, -.015, -.04 - thick / 2 + .001);
    g.add(sh);
    w.d0 = .05 + thick / 2; w.ry0 = WALLS[w.wall].ry;
    wp(w.wall, w.s, Y0, w.d0, g.position); g.rotation.order = "YXZ"; g.rotation.y = w.ry0;
    scene.add(g);
    const pl = textPlane(.62, .31, (x, W, H) => drawPlacard(x, W, H, w));
    wp(w.wall, w.s + w.wd / 2 + .5, Y0 - w.ht / 2 + .16, .006, pl.mesh.position); pl.mesh.rotation.y = w.ry0;
    placards.push(pl);
    w.g = g; w.face = face; w.shadow = sh; w.mat = mat; w.var = 0; w.next = 0; w.light = 0; w.hov = 0; w.pl = pl;
    art.push(face);
  });
}
/* ---------- typography printed on the wall ---------- */
function textPlane(w, h, draw) {
  const c = document.createElement("canvas");
  const PX = 560;
  c.width = Math.round(w * PX); c.height = Math.round(h * PX);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  const mat = new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false, opacity: 0 });
  const mesh = new Mesh(new PlaneGeometry(w, h), mat);
  scene.add(mesh);
  const o = { mesh, mat, redraw() { const x = c.getContext("2d"); x.clearRect(0, 0, c.width, c.height); draw(x, c.width, c.height); t.needsUpdate = true; } };
  o.redraw();
  return o;
}
const UI = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, Helvetica, Arial, sans-serif';
function wallType(x, W, H, kick, big, small) {
  x.fillStyle = "#ff6a3d"; x.beginPath(); x.arc(14, 70, 9, 0, 7); x.fill();
  x.fillStyle = "rgba(240,240,242,.62)"; x.font = `600 34px ${UI}`;
  if ("letterSpacing" in x) x.letterSpacing = "6px";
  x.fillText(kick.toUpperCase(), 44, 82);
  if ("letterSpacing" in x) x.letterSpacing = "-10px";
  x.fillStyle = "#f2f2f4"; x.font = `650 270px Archivo, ${UI}`;
  big.forEach((l, i) => x.fillText(l, 0, 340 + i * 250));
  if ("letterSpacing" in x) x.letterSpacing = "3px";
  x.fillStyle = "rgba(240,240,242,.5)"; x.font = `500 30px ${UI}`;
  x.fillText(small, 6, H - 40);
}
function drawWallTitle(x, W, H) { wallType(x, W, H, T("wall.kicker"), [T("wall.t1"), T("wall.t2")], T("wall.t3")); }
function drawMotionTitle(x, W, H) { wallType(x, W, H, T("motion.kicker"), [T("motion.t1")], T("motion.t2")); }
function drawPlacard(x, W, H, w) {
  if ("letterSpacing" in x) x.letterSpacing = "2px";
  x.fillStyle = "rgba(240,240,242,.45)"; x.font = `600 17px ${UI}`;
  x.fillText(pad(w.wallNo), 0, 24);
  if ("letterSpacing" in x) x.letterSpacing = "0px";
  x.fillStyle = "#f2f2f4"; x.font = `600 25px ${UI}`;
  const words = w.d.title.split(" "); let line = "", y = 64;
  words.forEach((wd) => { const t = line ? line + " " + wd : wd; if (x.measureText(t).width > W - 10 && line) { x.fillText(line, 0, y); line = wd; y += 31; } else line = t; });
  x.fillText(line, 0, y);
  x.fillStyle = "rgba(240,240,242,.55)"; x.font = `400 19px ${UI}`;
  x.fillText(`${catOf(w)}, ${w.d.year}`, 0, y + 34);
  x.fillText(w.d.tools || "", 0, y + 60);
}

/* ---------- camera keyframes, one per stop ---------- */
function fit(w, h, fh, fw) {
  const k = 2 * Math.tan(MathUtils.degToRad(FOV / 2));
  return Math.max(h / (fh * k), w / (fw * k * camera.aspect));
}
function layoutCams() {
  const L = state.layout, portrait = camera.aspect < 1;
  cams = stops.map((s) => {
    const c = { pos: new Vector3(), tgt: new Vector3() };
    if (s.key === "hero") {
      const d = fit(H_LOGO * .75, H_LOGO, portrait ? .4 : .5, .6);
      c.tgt.set(0, Y0 - (portrait ? .42 : .3), .55); c.pos.set(0, Y0 - .05, .55 + d);
    } else if (s.key === "intro") {
      const span = portrait ? 4.6 : 10.2, cx = portrait ? L.titleX - .4 : 3.0;
      const d = fit(span, 3.4, .9, .98);
      c.tgt.set(cx + .5, Y0 - .1, 0); c.pos.set(cx - 1.4, Y0 + .45, d);
    } else if (s.key === "motion") {
      const d = fit(portrait ? 3.4 : 8, 3, .9, .98);
      wp(1, L.motionS + (portrait ? .8 : 2.6), Y0 - .1, 0, c.tgt); wp(1, L.motionS + (portrait ? .6 : 1.4), Y0 + .35, d, c.pos);
    } else if (s.key === "end") {
      /* the camera steps back from the last work and turns a little to take in the room */
      const lw = hung[hung.length - 1];
      const d = fit(lw.wd, lw.ht, portrait ? .5 : .6, portrait ? .8 : .66);
      wp(lw.wall, lw.s - (portrait ? 2.5 : 4.5), Y0 - .1, 0, c.tgt); wp(lw.wall, lw.s + (portrait ? .4 : 1), Y0 + .55, d + (portrait ? 3.5 : 4.2), c.pos);
    } else {
      const w = s.w;
      const d = fit(w.wd, w.ht, portrait ? .5 : .6, portrait ? .8 : .66);
      const lift = portrait ? .18 : .1;
      wp(w.wall, w.s, Y0 - w.ht * lift, 0, c.tgt); wp(w.wall, w.s, Y0 - w.ht * lift * .6 + .04, d + .05, c.pos);
    }
    return c;
  });
}

/* ---------- progress / loader ---------- */
function progress() {}
let revealed = false;
function reveal() {
  if (revealed) return; revealed = true;
  root.classList.remove("is-loading");
  state.ready = true; state.introStart = performance.now() + 120;
}
setTimeout(reveal, 1200);                 /* a deep link or a scrolled reload may skip the first frame */
if (!gl) reveal();

/* ================================================================= frame */
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, .05); last = now;
  state.time += dt;
  readScroll();
  const k = RM.matches ? 1 : 1 - Math.exp(-dt * 4.2);
  state.s += (state.sT - state.s) * k;
  if (Math.abs(state.sT - state.s) < 1e-4) state.s = state.sT;
  state.mouseS.lerp(state.mouse, RM.matches ? 1 : 1 - Math.exp(-dt * 3));
  updateHud();
  if (!gl || !state.visible || state.sheet) return;
  /* at rest (camera arrived, mouse still, nothing hovered or fading) half the frames are enough */
  const still = Math.abs(state.sT - state.s) < 2e-3 && state.mouseS.distanceToSquared(state.mouse) < 1e-5 && !state.hover && state.ready && !(tiles[0] && tiles[0].visible);
  state.skip = still ? !state.skip : false;
  if (state.skip) return;
  const t0 = performance.now();
  update(still ? dt * 2 : dt);
  gl.render(scene, camera);
  if (!revealed) reveal();                /* the first frame is on screen: show it */
  Q.tick(still ? dt : Math.max(dt, (performance.now() - t0) / 1000));
}

function readScroll() {
  const vh = track.offsetHeight / (N + TAIL);
  state.vh = vh;
  const y = scrollY;
  state.sT = clamp(y / vh, 0, N - 1);
  /* fade the stage out while the index slides over it */
  const endY = (N - 1) * vh;
  state.fade = clamp((y - endY - vh * .08) / (vh * .62));
  state.visible = state.fade < 1;
  canvas.style.opacity = String(1 - state.fade);
  bar.classList.toggle("is-solid", y > endY + vh * .5);
}

const plateau = (f) => { const t = smooth(.16, .84, f); return t; };
function update(dt) {
  const s = state.s, t = state.time;
  /* camera */
  const k = clamp(Math.floor(s), 0, N - 2), f = clamp(s - k), e = plateau(f);
  const A = cams[k], B = cams[k + 1];
  pos.lerpVectors(A.pos, B.pos, e); tgt.lerpVectors(A.tgt, B.tgt, e);
  /* between two stops the camera breathes out, away from what it looks at; turning the corner it swings round */
  const lateral = A.tgt.distanceTo(B.tgt);
  tmp.subVectors(pos, tgt).setY(0).normalize();
  pos.addScaledVector(tmp, Math.sin(e * Math.PI) * Math.min(lateral * .16, 1.4));
  const par = RM.matches ? 0 : 1;
  pos.x += tmp.z * state.mouseS.x * .14 * par; pos.z += -tmp.x * state.mouseS.x * .14 * par; pos.y += state.mouseS.y * .09 * par;
  camera.position.copy(pos); camera.lookAt(tgt);

  /* lights: off in the hero, on once the wall is revealed */
  const lights = smooth(.08, .92, s);
  const end = stopOf("end"), endF = 1 - smooth(0, .85, Math.abs(s - end));
  const U = shared;
  U.uTime.value = t;
  /* drive one spot: I is 0..1, the lamp's own lens and visible beam follow */
  const drive = (Lg, I, occ) => {
    if (!Lg) return;
    const i = Lg.i;
    Lg.I = I;
    U.uLF.value[i].copy(Lg.pos); U.uLD.value[i].copy(Lg.dir); U.uLC.value[i].set(Lg.cOut, Lg.cIn);
    U.uLI.value[i] = I * LUX; U.uLW.value[i] = Lg.wall;
    if (occ) { U.uLB.value[i].set(occ[0], occ[1], occ[2], occ[3]); U.uLZ.value[i] = occ[4]; } else U.uLZ.value[i] = 0;
    Lg.beam.uniforms.uK.value = I * .06;
    Lg.lens.color.setScalar(.03 + Math.min(1, I * 1.4));
  };
  /* logo: floats and turns in the dark, then settles on the wall */
  const h = clamp(s);
  const h1 = 1 - smooth(0, 1, s);
  state.spinV *= Math.exp(-dt * 1.6); state.spin += state.spinV * dt;
  const idle = RM.matches ? 0 : Math.sin(t * .45) * .32 * h1;
  logo.rotation.y = idle + state.mouseS.x * .35 * h1 * par + state.spin;
  logo.rotation.x = -state.mouseS.y * .18 * h1 * par + (RM.matches ? 0 : Math.sin(t * .6) * .04 * h1);
  logo.position.z = MathUtils.lerp(.55, .13, smooth(0, 1, h));
  logo.position.y = Y0 + .05 + (RM.matches ? 0 : Math.sin(t * .9) * .025 * h1);
  logo.updateMatrixWorld();
  U.uLogoC.value.setFromMatrixPosition(logo.matrixWorld);
  U.uLogoR.value.setFromMatrix4(logo.matrixWorld).transpose();
  drive(state.fx.logo, lights * .95, [0, 0, H_LOGO * 420 / 562 / 2, H_LOGO / 2, -1]);
  if (logoSpot) { logoSpot.intensity = lights * 26; rim.intensity = 2.2 * (1 - lights); }
  U.uHaloI.value = .55 * (1 - lights * .9);

  /* carve: the tiles leave the block once, just after the reveal */
  if (state.ready && tiles[0] && tiles[0].visible) {
    const it = clamp((performance.now() - state.introStart) / 1700);
    const q = it * it * (3 - 2 * it), ease = 1 - Math.pow(1 - it, 3);
    tiles.forEach((m) => {
      m.position.copy(m.userData.dir).multiplyScalar(ease * 1.3);
      m.rotation.set(m.userData.rot.x * q, m.userData.rot.y * q, m.userData.rot.z * q);
      m.material.opacity = 1 - smooth(.25, .85, it);
      if (it >= 1) m.visible = false;
    });
  }

  /* wall typography */
  const near = (i, r = .9) => 1 - smooth(0, r, Math.abs(s - i));
  const intro = stopOf("intro");
  const tl = lights * (.35 + .65 * Math.max(near(intro, 1.4), endF));
  wallTitle.mat.opacity = tl;
  drive(state.fx.title, tl * .75);
  if (motionTitle) {
    const mi = stopOf("motion");
    const ml = lights * (.35 + .65 * Math.max(near(mi, 1.4), endF));
    motionTitle.mat.opacity = ml;
    drive(state.fx.motion, ml * .75);
  }

  /* works */
  const tNow = performance.now();
  works.forEach((w) => {
    if (!w.g) return;
    const fo = near(w.stop, .9);
    const L = lights * (.34 + .66 * fo);
    const Lt = Math.max(L, endF * .9);
    w.light = Lt;
    w.hov += ((state.hover === w ? 1 : 0) - w.hov) * (1 - Math.exp(-dt * 10));
    const u = w.mat.uniforms;
    u.uLight.value = (w.motion ? .06 : .02) + Lt * (w.motion ? 1.02 : 1.0);
    u.uHover.value = RM.matches ? 0 : w.hov;
    u.uTime.value = t;
    const dz = w.d0 + fo * .05 + w.hov * .04;
    wp(w.wall, w.s, w.g.position.y, dz, w.g.position);
    const tilt = RM.matches ? 0 : 1;
    w.g.rotation.y = MathUtils.lerp(w.g.rotation.y, w.ry0 + (state.hover === w ? state.mouseS.x * .1 : 0) * tilt, .1);
    w.g.rotation.x = MathUtils.lerp(w.g.rotation.x, (state.hover === w ? -state.mouseS.y * .07 : 0) * tilt, .1);
    w.shadow.material.opacity = .35 + fo * .15;          /* contact shadow only: the cast shadow is the light's */
    w.pl.mat.opacity = Math.max(lights * (.25 + .75 * fo), endF * .7);
    const bw = w.wd / 2 + (w.motion ? .05 : 0), bh = w.ht / 2 + (w.motion ? .05 : 0);
    drive(w.fx, Lt * (w.motion ? .55 : 1), [w.s, w.g.position.y, bw, bh, dz + (w.motion ? .04 : .0225)]);
    /* variations crossfade while the work is in front of you */
    if (w.texs.length > 1 && !RM.matches) {
      if (fo > .7) {
        if (!w.next) w.next = tNow + 2600;
        if (tNow > w.next && u.uMix.value === 0) { u.uB.value = w.texs[(w.var + 1) % w.texs.length]; w.fading = true; }
      } else w.next = 0;
      if (w.fading) {
        u.uMix.value = Math.min(1, u.uMix.value + dt / .9);
        if (u.uMix.value >= 1) { w.var = (w.var + 1) % w.texs.length; u.uA.value = w.texs[w.var]; u.uMix.value = 0; w.fading = false; w.next = tNow + 3000; }
      }
    }
  });
  U.uLN.value = state.lights.length;
  U.uAmb.value = .035 + lights * .05 + endF * .03;
}

/* ================================================================== HUD */
let lastStop = -1;
function updateHud() {
  const s = state.s;
  panels.forEach(({ el, i }) => {
    const d = s - i;
    let o = 1 - smooth(.1, .42, Math.abs(d));
    if (i === 0) o = 1 - smooth(.04, .3, s);
    if (el.dataset.stop === "end") o *= 1 - smooth(0, .35, state.fade);
    vis(el, o, d);
  });
  caps.forEach(({ el, i }) => vis(el, 1 - smooth(.1, .4, Math.abs(s - i)), s - i));
  const cur = Math.round(s);
  if (cur !== lastStop) {
    lastStop = cur;
    $("#prog-n").textContent = pad(cur);
    $$("button", dots).forEach((b) => b.setAttribute("aria-current", String(+b.dataset.go === cur)));
    navCurrent();
  }
  $("#prog").classList.toggle("on", s > .5 && state.fade < .2);
}
function vis(el, o, d) {
  if (o <= .002) { if (el.style.visibility !== "hidden") { el.style.visibility = "hidden"; el.style.opacity = "0"; el.classList.remove("on"); } return; }
  el.style.visibility = "visible";
  el.style.opacity = o.toFixed(3);
  el.style.transform = `translate3d(0, ${(-d * 46).toFixed(1)}px, 0)`;
  el.classList.toggle("on", o > .5);
}

/* ================================================================= input */
const ray = new Raycaster();
addEventListener("pointermove", (e) => {
  state.mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (!gl || !FINE.matches || state.sheet) return;
  pick(e);
}, { passive: true });
function pick(e) {
  if (state.fade > .5) { setHover(null); return; }
  const under = document.elementFromPoint(e.clientX, e.clientY);
  if (under !== canvas) { setHover(null); return null; }
  ray.setFromCamera(new Vector2(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
  const hit = ray.intersectObjects([...art, logo.children[0]], false)[0];
  const w = hit && hit.object.userData.work;
  setHover(w || null);
  canvas.classList.toggle("is-hot", !!hit);
  return hit;
}
function setHover(w) { state.hover = w; if (!w) canvas.classList.remove("is-hot"); }
let down = null;
canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener("pointerup", (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
  const hit = pick(e);
  if (!hit) return;
  if (hit.object.userData.logo) { state.spinV += 9; return; }
  const w = hit.object.userData.work;
  if (w) { if (Math.abs(state.s - w.stop) > .45) go(w.stop); else openWork(w, true); }
});

function go(i) {
  const top = i * state.vh;
  scrollTo({ top, behavior: RM.matches ? "auto" : "smooth" });
}
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-go]");
  if (g) {
    e.preventDefault();
    const v = g.dataset.go;
    const i = v === "work" ? stopOf("intro") + 1 : isNaN(+v) ? stopOf(v) : +v;
    if (state.sheet) hideSheet(true);
    go(Math.max(0, i));
    return;
  }
  const o = e.target.closest("[data-open]");
  if (o) { e.preventDefault(); const w = works[+o.dataset.open - 1]; if (w) openWork(w, !state.sheet); }
});
addEventListener("keydown", (e) => {
  if (state.sheet) {
    if (e.key === "Escape") { e.preventDefault(); closeSheet(); }
    if (e.key === "ArrowRight") cycleSlide(1);
    if (e.key === "ArrowLeft") cycleSlide(-1);
    if (e.key === "Tab") trap(e);
    return;
  }
  if (e.target.closest("input, textarea, [contenteditable]")) return;
  if (state.fade > .5) return;
  if (e.key === "ArrowRight") { e.preventDefault(); go(Math.min(N - 1, Math.round(state.sT) + 1)); }
  if (e.key === "ArrowLeft") { e.preventDefault(); go(Math.max(0, Math.round(state.sT) - 1)); }
});

/* nav highlight */
const secs = ["index", "about", "contact"].map((id) => document.getElementById(id));
let inSec = null, io2;
function navCurrent() {
  const cur = Math.round(state.s);
  const st = stops[cur] || {};
  let key = inSec;
  if (!key && state.fade < .5) key = st.key === "motion" || (st.w && st.w.motion) ? "motion" : cur >= stopOf("intro") && st.key !== "end" ? "work" : null;
  $$(".nav a").forEach((a) => a.setAttribute("aria-current", String(a.getAttribute("href") === "#" + key)));
}

/* ================================================================= index */
function renderIndex() {
  $("#ix").innerHTML = listed.map((w) => `
    <a class="ix__row" role="listitem" href="#/${w.slug}" data-open="${w.no}" data-peek="${esc(w.tex[0] || "")}">
      <img class="ix__thumb" src="${esc(w.tex[0] || "")}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
      <span class="ix__n">${pad(w.ixNo)}</span>
      <span class="ix__t">${esc(w.d.title)}</span>
      <span class="ix__c">${esc(catOf(w))}</span>
      <span class="ix__y">${esc(w.d.year)}</span>
      <svg aria-hidden="true"><use href="#arrow"/></svg>
    </a>`).join("");
  renderViewer();
}
/* the viewer beside the list: every piece is stacked in it, decoded ahead of time; hovering (or focusing)
   a row just lifts the matching image, so it is always there at once */
const ixSrc = (w) => w.motion ? w.tex[0] : `assets/${w.d.slides[0].src}.webp`;
function renderViewer() {
  const fr = $(".ixv__frame");
  if (!fr) return;
  if (!fr.dataset.built) {
    fr.innerHTML = listed.map((w) => `<img alt="" data-no="${w.no}" decoding="async" data-src="${esc(ixSrc(w))}" src="${esc(w.tex[0] || "")}">`).join("");
    fr.dataset.built = "1";
  }
  state.ixCur = null;
  ixShow($(".ix__row", $("#ix")));
}
function ixLoad() {
  /* swap the small thumbnails (already cached by the wall) for the full images, and decode them now */
  $$(".ixv__frame img[data-src]").forEach((im) => {
    const big = new Image(); big.decoding = "async"; big.src = im.dataset.src;
    (big.decode ? big.decode() : Promise.resolve()).then(() => { im.src = big.src; }, () => {});
    im.removeAttribute("data-src");
  });
}
function ixShow(r) {
  if (!r || r === state.ixCur) return;
  state.ixCur = r;
  $$(".ix__row", $("#ix")).forEach((x) => x.classList.toggle("is-on", x === r));
  const w = works[+r.dataset.open - 1];
  $("#ixv-n").textContent = pad(w.ixNo);
  $("#ixv-t").textContent = w.d.title;
  $("#ixv-m").textContent = `${catOf(w)} · ${w.d.year}`;
  $$(".ixv__frame img").forEach((im) => im.classList.toggle("on", +im.dataset.no === w.no));
}
(() => {
  const ix = $("#ix");
  ix.addEventListener("pointerover", (e) => ixShow(e.target.closest(".ix__row")));
  ix.addEventListener("pointermove", (e) => ixShow(e.target.closest(".ix__row")));
  ix.addEventListener("focusin", (e) => ixShow(e.target.closest(".ix__row")));
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { ixLoad(); io.disconnect(); } }, { rootMargin: "150% 0px" });
  io.observe($("#index"));
})();

/* ============================================================ statement */
const stEl = $("#statement");
let words = [];
function renderStatement() {
  stEl.innerHTML = T("about.statement").split(" ").map((w) => `<span class="w">${esc(w)}</span>`).join(" ");
  words = $$(".w", stEl);
  stEl.setAttribute("aria-label", T("about.statement"));
}
function statementScroll() {
  const r = stEl.getBoundingClientRect(), vh = innerHeight;
  if (r.bottom < 0 || r.top > vh) return;
  const p = clamp((vh * .82 - r.top) / (r.height + vh * .25));
  const n = words.length;
  words.forEach((w, i) => w.style.setProperty("--o", RM.matches ? 1 : clamp(.16 + (p * n * 1.15 - i) * .5, .16, 1).toFixed(3)));
}
addEventListener("scroll", statementScroll, { passive: true });

/* ================================================================ about */
function renderAcc() {
  $("#acc").innerHTML = [0, 1, 2, 3, 4, 5].map((i) => `<details name="disc"${i === 0 ? " open" : ""}><summary><span>${pad(i + 1)}</span>${esc(T(`d${i}.t`))}</summary><p>${esc(T(`d${i}.p`))}</p></details>`).join("");
}

/* one discipline open at a time (also where <details name> isn't supported) */
$("#acc").addEventListener("toggle", (e) => {
  if (!e.target.open) return;
  $$("#acc details[open]").forEach((d) => { if (d !== e.target) d.open = false; });
}, true);

/* ================================================================ sheet */
const sheet = $("#sheet"), sin = $("#sheet-in");
let cur = null, slideI = 0, lastFocus = null, pushed = false;
function slidesOf(w) {
  if (w.kind === "v") return w.d.yt.map((id) => ({ full: `assets/yt-${id}.webp`, thumb: `assets/yt-${id}.webp`, alt: w.d.title, yt: id }));
  return (w.d.slides || []).map((s) => ({ full: `assets/${s.src}.webp`, thumb: `assets/${s.src}-s.webp`, alt: loc(s.alt) }));
}
function buildSheet(w) {
  const sl = slidesOf(w), d = w.d;
  const prev = works[(w.no - 2 + works.length) % works.length], next = works[w.no % works.length];
  const meta = [
    [T("p.year"), d.year], [T("p.cat"), catOf(w)], [T("p.role"), T("p.role.v")], [T("p.tools"), d.tools || "—"]
  ].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("") +
    (d.credits || []).map((c) => `<div class="wide"><dt>${esc(loc(c.label))}</dt><dd>${esc(c.value)}</dd></div>`).join("");
  const links = [];
  if (d.ig) links.push(`<a class="btn btn--ghost" href="${esc(d.ig)}" target="_blank" rel="noopener"><span>${T("p.ig")}</span><span class="sr"> (${T("p.new")})</span><svg aria-hidden="true"><use href="#arrow-ne"/></svg></a>`);
  if (w.kind === "v") links.push(`<a class="btn btn--ghost" id="sh-yt" href="https://www.youtube.com/watch?v=${esc(d.yt[0])}" target="_blank" rel="noopener"><span>${T("p.watch")}</span><span class="sr"> (${T("p.new")})</span><svg aria-hidden="true"><use href="#arrow-ne"/></svg></a>`);
  if (d.article) links.push(`<a class="btn btn--ghost" href="${esc(d.article.url)}" target="_blank" rel="noopener"><span>${esc(loc(d.article.label))}</span><span class="sr"> (${T("p.new")})</span><svg aria-hidden="true"><use href="#arrow-ne"/></svg></a>`);
  const view = w.kind === "v"
    ? `<div class="sh__view sh__view--video" id="sh-view"><img id="sh-img" src="${esc(sl[0].full)}" alt=""><button class="sh__play" type="button" id="sh-play" aria-label="${T("p.play")}"><svg aria-hidden="true"><use href="#play"/></svg></button></div>`
    : `<div class="sh__view" id="sh-view"><img id="sh-img" src="${esc(sl[0] ? sl[0].full : "")}" alt="${esc(sl[0] ? sl[0].alt : "")}"></div>`;
  const thumbs = sl.length > 1 ? `<div class="sh__thumbs" role="group" aria-label="${T("p.var")}">${sl.map((s, i) => `<button type="button" data-slide="${i}" aria-label="${T("p.var1")} ${i + 1} ${T("p.of")} ${sl.length}" aria-current="${i === 0}"><img src="${esc(s.thumb)}" alt="" loading="lazy"></button>`).join("")}</div>` : "";
  sin.innerHTML = `
    <button class="btn btn--ghost sh__close" type="button" data-close><svg aria-hidden="true"><use href="#close"/></svg><span>${T("p.close")}</span></button>
    <article class="sh">
      <div class="sh__media">${view}${thumbs}</div>
      <div class="sh__body">
        <p class="sh__n"><b>${esc(catOf(w))}</b> · ${esc(d.year)}</p>
        <h2 class="sh__title" id="sh-title">${esc(d.title)}</h2>
        <dl class="sh__meta">${meta}</dl>
        <div class="sh__desc">${loc(d.desc).map((p) => `<p>${esc(p)}</p>`).join("")}</div>
        ${links.length ? `<div class="sh__links">${links.join("")}</div>` : ""}
        <nav class="sh__nav" aria-label="${T("p.dialog")}">
          <a href="#/${prev.slug}" data-swap="${prev.no}"><small>← ${T("p.prev")}</small><span>${esc(prev.d.title)}</span></a>
          <a href="#/${next.slug}" data-swap="${next.no}"><small>${T("p.next")} →</small><span>${esc(next.d.title)}</span></a>
        </nav>
      </div>
    </article>`;
  sheet.setAttribute("aria-label", d.title);
  slideI = 0;
  const img = $("#sh-img", sin);
  img.addEventListener("error", () => {
    if (w.kind === "v") return;
    $("#sh-view", sin).innerHTML = `<div class="sh__soon"><svg viewBox="0 0 420 562" aria-hidden="true"><use href="#mark"/></svg><span>${T("p.soon")}</span></div>`;
    const th = $(".sh__thumbs", sin); if (th) th.remove();
  }, { once: true });
}
function setSlide(i) {
  const sl = slidesOf(cur); if (!sl.length) return;
  slideI = (i + sl.length) % sl.length;
  const img = $("#sh-img", sin), s = sl[slideI];
  const fr = $("iframe", sin); if (fr) { fr.remove(); }
  if (img) {
    img.classList.add("swap");
    setTimeout(() => { img.src = s.full; img.alt = cur.kind === "v" ? "" : s.alt; img.classList.remove("swap"); }, RM.matches ? 0 : 180);
  }
  const play = $("#sh-play", sin); if (play) play.hidden = false;
  const yt = $("#sh-yt", sin); if (yt && s.yt) yt.href = "https://www.youtube.com/watch?v=" + s.yt;
  $$(".sh__thumbs button", sin).forEach((b, k) => b.setAttribute("aria-current", String(k === slideI)));
}
function cycleSlide(d) { if (cur && slidesOf(cur).length > 1) setSlide(slideI + d); }
sin.addEventListener("click", (e) => {
  const b = e.target.closest("[data-slide]"); if (b) { setSlide(+b.dataset.slide); return; }
  if (e.target.closest("[data-close]")) { closeSheet(); return; }
  const sw = e.target.closest("[data-swap]");
  if (sw) { e.preventDefault(); const w = works[+sw.dataset.swap - 1]; showSheet(w); history.replaceState(history.state, "", "#/" + w.slug); return; }
  if (e.target.closest("#sh-play")) {
    const s = slidesOf(cur)[slideI], v = $("#sh-view", sin);
    const f = document.createElement("iframe");
    f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(s.yt)}?autoplay=1&rel=0&playsinline=1`;
    f.title = cur.d.title; f.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture"; f.allowFullscreen = true;
    v.appendChild(f); $("#sh-play", sin).hidden = true;
  }
});
$(".sheet__bg").addEventListener("click", () => closeSheet());
function showSheet(w) {
  cur = w; buildSheet(w);
  sin.scrollTop = 0;
  requestAnimationFrame(() => { const c = $("[data-close]", sin); c && c.focus({ preventScroll: true }); });
}
function openWork(w, push) {
  if (!state.sheet) lastFocus = document.activeElement;
  const wasOpen = state.sheet;
  showSheet(w);
  if (push) { history.pushState({ sheet: 1 }, "", "#/" + w.slug); pushed = true; }
  if (wasOpen) return;
  state.sheet = true;
  sheet.hidden = false; sheet.classList.remove("leave"); sheet.classList.add("enter");
  root.classList.add("sheet-open");
  $("main").inert = true; bar.inert = true;
  setHover(null);
}
function closeSheet() {
  if (pushed && history.state && history.state.sheet) { history.back(); return; }
  hideSheet(false);
  history.replaceState(null, "", location.pathname + location.search);
}
function hideSheet(instant) {
  if (!state.sheet) return;
  state.sheet = false; pushed = false;
  $("main").inert = false; bar.inert = false;
  root.classList.remove("sheet-open");
  const done = () => { sheet.hidden = true; sheet.classList.remove("leave"); sin.innerHTML = ""; };
  if (instant || RM.matches) done();
  else { sheet.classList.remove("enter"); sheet.classList.add("leave"); setTimeout(done, 300); }
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
}
function trap(e) {
  const f = $$('a[href], button:not([hidden]), iframe, [tabindex]:not([tabindex="-1"])', sin).filter((x) => x.offsetParent !== null);
  if (!f.length) return;
  const a = f[0], z = f[f.length - 1];
  if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
  else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
}
function route() {
  const m = location.hash.match(/^#\/(.+)$/);
  const w = m && works.find((x) => x.slug === decodeURIComponent(m[1]));
  if (w) { if (!state.sheet || cur !== w) openWork(w, false); }
  else if (state.sheet) hideSheet(false);
}
addEventListener("popstate", route);

/* ============================================================== contact */
(() => {
  const f = $("#form");
  const KEY = "9d184d72-5683-4f0a-afb8-a36aaf70ba01";          /* Web3Forms access key */
  const MAIL = S.email || "contact@nobodyhaterr.dev";
  const st = $(".form__status", f), btn = $("button[type=submit]", f);
  const say = (m, k) => { st.textContent = m; st.dataset.s = k || ""; };
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = new FormData(f); if (d.get("website")) return;
    const v = { name: (d.get("name") || "").trim(), reply: (d.get("reply") || "").trim(), message: (d.get("message") || "").trim() };
    const fields = { name: $("#f-name"), reply: $("#f-reply"), message: $("#f-msg") };
    let first = null;
    Object.keys(fields).forEach((k) => { const bad = !v[k]; fields[k].setAttribute("aria-invalid", String(bad)); if (bad && !first) first = fields[k]; });
    if (first) { say(T("form.empty"), "err"); first.focus(); return; }
    if (!KEY) {
      location.href = `mailto:${MAIL}?subject=${encodeURIComponent("Portfolio — " + v.name)}&body=${encodeURIComponent(v.message + "\n\n— " + v.name + "\n" + v.reply)}`;
      say(T("form.mailto"), "ok"); return;
    }
    btn.disabled = true; say(T("form.sending"));
    fetch("https://api.web3forms.com/submit", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ access_key: KEY, subject: "Portfolio — " + v.name, from_name: "nobodyhaterr.dev", name: v.name, contact: v.reply, message: v.message })
    }).then((r) => r.json()).then((j) => { if (!j.success) throw new Error("fail"); f.reset(); say(T("form.ok"), "ok"); })
      .catch(() => say(T("form.err"), "err")).finally(() => { btn.disabled = false; });
  });
  $("#copy").addEventListener("click", (e) => {
    const b = e.currentTarget;
    (navigator.clipboard ? navigator.clipboard.writeText(MAIL) : Promise.reject()).then(() => {
      b.textContent = T("contact.copied"); setTimeout(() => { b.textContent = T("contact.copy"); }, 1600);
    }).catch(() => { location.href = "mailto:" + MAIL; });
  });
})();

/* =============================================================== reveal */
const rvIO = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); rvIO.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
$$(".rv").forEach((el) => rvIO.observe(el));
io2 = new IntersectionObserver((es) => {
  es.forEach((e) => { if (e.isIntersecting) inSec = e.target.id; else if (inSec === e.target.id) inSec = null; });
  navCurrent();
}, { rootMargin: "-45% 0px -50% 0px" });
secs.forEach((s) => io2.observe(s));

/* ================================================================ lang */
function setLang(l) {
  LANG = l; try { localStorage.setItem("lang", l); } catch (e) {}
  root.lang = l;
  $$("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === l)));
  applyI18n(); renderCaps(); renderIndex(); renderStatement(); renderAcc(); statementScroll();
  $$("button", dots).forEach((b) => { const s = stops[+b.dataset.go]; b.setAttribute("aria-label", s.w ? s.w.d.title : T(s.key === "intro" ? "wall.title" : s.key === "motion" ? "motion.title" : "next.cue")); });
  if (gl) { wallTitle.redraw(); motionTitle && motionTitle.redraw(); placards.forEach((p) => p.redraw()); }
  if (state.sheet && cur) { const i = slideI; buildSheet(cur); setSlide(i); }
}
$$("[data-lang]").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.lang)));

/* ============================================================== resize */
addEventListener("resize", () => {
  if (!gl) return;
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  gl.setSize(innerWidth, innerHeight, false);
  Q.apply();
  layoutCams();
});

/* the footer wordmark spans the full width, whatever the font metrics */
function fitWord() {
  const el = $(".foot__word"); if (!el) return;
  el.style.setProperty("--fw", "100px");
  const w = el.scrollWidth || 1, avail = el.parentElement.clientWidth - 2 * parseFloat(getComputedStyle(el.parentElement).paddingLeft);
  el.style.setProperty("--fw", (100 * avail / w).toFixed(2) + "px");
}
addEventListener("resize", fitWord);

/* ================================================================ boot */
if (gl) { Q.init(); buildScene(); }
setLang(LANG);
readScroll(); state.s = state.sT;
route();
const fontsReady = document.fonts ? document.fonts.load('650 100px "Archivo"').catch(() => {}) : Promise.resolve();
fontsReady.then(() => { fitWord(); if (gl) { wallTitle.redraw(); motionTitle && motionTitle.redraw(); } });
if (gl && toLoad === 0) reveal();
requestAnimationFrame(frame);

/* ============================================================ the spring
   At the very bottom the page does not stop dead: pushing further stretches it a little,
   with growing resistance, and it springs back as soon as you let go. */
(() => {
  const el = document.getElementById("after");
  if (!el || RM.matches) return;
  let pull = 0, shown = 0, vel = 0, raf = 0, held = 0, touchY = null;
  const MAX = Math.min(220, innerHeight * .28);
  const atBottom = () => scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  const resist = (p) => MAX * (1 - Math.exp(-p / (MAX * 1.4)));        /* soft limit: the more you pull, the less it gives */
  const loop = (now) => {
    const holding = (touchY != null && pull > 0) || now - held < 140;
    const target = holding ? resist(pull) : 0;                         /* still pushing: follow; let go: return */
    if (!holding) pull = 0;
    vel += (target - shown) * .16; vel *= .72;                          /* a spring, critically-ish damped */
    shown += vel;
    if (Math.abs(shown) < .1 && Math.abs(vel) < .1 && target === 0) {
      shown = 0; vel = 0; el.style.transform = ""; raf = 0; return;
    }
    el.style.transform = `translate3d(0, ${-shown.toFixed(2)}px, 0)`;
    raf = requestAnimationFrame(loop);
  };
  const push = (d) => {
    pull = Math.max(0, pull + d); held = performance.now();
    if (!raf) raf = requestAnimationFrame(loop);
  };
  addEventListener("wheel", (e) => {
    if (document.documentElement.classList.contains("sheet-open")) return;
    if (e.deltaY > 0 && atBottom()) push(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY);
    else if (e.deltaY < 0 && pull > 0) pull = Math.max(0, pull + e.deltaY);
  }, { passive: true });
  addEventListener("touchstart", (e) => { touchY = e.touches[0].clientY; }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (touchY == null) return;
    const y = e.touches[0].clientY, d = touchY - y; touchY = y;
    if (d > 0 && atBottom()) push(d * 1.4);
    else if (pull > 0) { pull = Math.max(0, pull + d * 1.4); held = performance.now(); }
  }, { passive: true });
  addEventListener("touchend", () => { touchY = null; held = 0; }, { passive: true });
})();

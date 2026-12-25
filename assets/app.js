/* NOBODYHATERR® — the exhibition.
   One fixed WebGL canvas; the page scroll moves the camera along a gallery wall.
   Content lives in assets/content.js. No build step: three.js is vendored in assets/vendor. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Group, Mesh, PlaneGeometry, BoxGeometry, ExtrudeGeometry,
  ShaderMaterial, MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, TextureLoader, CanvasTexture,
  SRGBColorSpace, ACESFilmicToneMapping, PMREMGenerator, Vector2, Vector3, Raycaster, DirectionalLight,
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
  .replace("{g}", String(S.projects.length)).replace("{m}", String(S.videos.length + (S.external || []).length));
const loc = (o) => (o ? o[LANG] || o.en : "");
function applyI18n(r = document) {
  $$("[data-i18n]", r).forEach((e) => { e.textContent = T(e.dataset.i18n); });
  $$("[data-i18n-html]", r).forEach((e) => { e.innerHTML = T(e.dataset.i18nHtml); });
  $$("[data-i18n-attr]", r).forEach((e) => e.dataset.i18nAttr.split(";").forEach((p) => { const [a, k] = p.split(":"); e.setAttribute(a, T(k)); }));
}

/* ================================================================= works */
const works = [
  ...S.projects.map((d, i) => ({ kind: "p", i, d, ratio: d.ratio || [1, 1], tex: d.slides.map((s) => `assets/${s.src}-s.webp`) })),
  ...S.videos.map((d, i) => ({ kind: "v", i, d, ratio: [16, 9], tex: d.yt.map((id) => `assets/yt-${id}.webp`) })),
  ...(S.external || []).map((d, i) => ({ kind: "x", i, d, ratio: [16, 9], tex: (d.slides || []).map((s) => `assets/${s.src}-s.webp`) }))
];
works.forEach((w, n) => { w.no = n + 1; w.slug = slug(w.d.title); w.motion = w.kind !== "p"; });
const graphics = works.filter((w) => !w.motion), motion = works.filter((w) => w.motion);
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
track.style.setProperty("--n", N + 1);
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
    el.innerHTML = `<p class="cap__n"><b>${pad(w.no)}</b> / ${pad(works.length)}</p>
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

const state = {
  s: 0, sT: 0, vh: innerHeight, mouse: new Vector2(), mouseS: new Vector2(), hover: null, time: 0,
  fade: 0, sheet: false, ready: false, spin: 0, spinV: 0, intro: 0, visible: true
};

let scene, camera, cams = [], art = [], logo, tiles = [], wallMat, wallTitle, motionTitle, placards = [], reflector;
const pos = new Vector3(), tgt = new Vector3(), tmp = new Vector3();
const FOV = 32;
const H_LOGO = 1.6, Y0 = 0, FLOOR = -1.62;
const MOBILE = matchMedia("(max-width: 700px)").matches;

function buildScene() {
  gl.setPixelRatio(Math.min(devicePixelRatio, MOBILE ? 1.6 : 2));
  gl.setSize(innerWidth, innerHeight, false);
  gl.toneMapping = ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.05;
  gl.outputColorSpace = SRGBColorSpace;

  scene = new Scene();
  scene.background = new Color(0x09090a);
  camera = new PerspectiveCamera(FOV, innerWidth / innerHeight, 0.1, 200);
  const pm = new PMREMGenerator(gl);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();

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
  let motionX = 0;
  graphics.forEach((w, k) => { const [ww, hh] = size(w); if (k) x += ww / 2; w.x = x; w.wd = ww; w.ht = hh; x += ww / 2 + 1.9; });
  if (motion.length) {
    x += 1.1; motionX = x; x += 4.4;
    motion.forEach((w, k) => { const [ww, hh] = size(w); if (k) x += ww / 2; else x += ww / 2 - 1.45; w.x = x; w.wd = ww; w.ht = hh; x += ww / 2 + 1.8; });
  }
  const wallEnd = x + 4, wallStart = -7;
  state.layout = { titleX, motionX, wallStart, wallEnd };

  /* ---------- the wall: one plane, lit by soft pools computed in the shader ---------- */
  const MAXP = 24;
  wallMat = new ShaderMaterial({
    uniforms: {
      uP: { value: Array.from({ length: MAXP }, () => new Vector3()) },
      uS: { value: Array.from({ length: MAXP }, () => new Vector2(1, 1)) },
      uI: { value: new Float32Array(MAXP) },
      uN: { value: 0 },
      uAmb: { value: 0 },
      uHalo: { value: new Color(0xff6a3d) },
      uHaloK: { value: 1 }
    },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      #define MAXP ${MAXP}
      uniform vec3 uP[MAXP]; uniform vec2 uS[MAXP]; uniform float uI[MAXP]; uniform int uN; uniform float uAmb; uniform vec3 uHalo; uniform float uHaloK;
      varying vec3 vW;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec2 p = vW.xy; vec3 L = vec3(uAmb);
        for (int i = 0; i < MAXP; i++) {
          if (i >= uN) break;
          vec2 d = (p - uP[i].xy) / uS[i];
          d.y *= d.y > 0. ? 1.25 : .85;                       /* the light comes from above: tighter on top, longer tail below */
          float k = exp(-dot(d, d) * 1.6) * uI[i];
          vec3 tint = i == 0 ? mix(vec3(1.), uHalo, uHaloK) : vec3(1.);
          L += tint * k;
        }
        float plaster = .92 + .08 * noise(p * 38.) + .05 * noise(p * 3.1);
        float floorFade = smoothstep(${FLOOR.toFixed(2)}, ${(FLOOR + 1.4).toFixed(2)}, p.y) * .45 + .55;
        vec3 albedo = vec3(.11, .108, .105) * plaster;
        vec3 c = albedo * L * floorFade + vec3(.0028);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
    toneMapped: false
  });
  const wall = new Mesh(new PlaneGeometry(wallEnd - wallStart + 40, 30), wallMat);
  wall.position.set((wallStart + wallEnd) / 2, FLOOR + 15, 0);
  scene.add(wall);

  /* ---------- floor: a dark, slightly glossy reflection (skipped on phones) ---------- */
  if (!MOBILE) {
    reflector = new Reflector(new PlaneGeometry(wallEnd - wallStart + 40, 60), {
      textureWidth: Math.round(innerWidth * .5), textureHeight: Math.round(innerHeight * .5), color: 0x202020
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set((wallStart + wallEnd) / 2, FLOOR, 30);
    scene.add(reflector);
    const fc = document.createElement("canvas"); fc.width = 4; fc.height = 256;
    const fx = fc.getContext("2d"), g = fx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "rgba(9,9,10,.35)"); g.addColorStop(.12, "rgba(9,9,10,.72)"); g.addColorStop(.4, "rgba(9,9,10,.97)"); g.addColorStop(1, "rgba(9,9,10,1)");
    fx.fillStyle = g; fx.fillRect(0, 0, 4, 256);
    const ft = new CanvasTexture(fc); ft.colorSpace = SRGBColorSpace;
    const veil = new Mesh(new PlaneGeometry(wallEnd - wallStart + 40, 60), new MeshBasicMaterial({ map: ft, transparent: true, depthWrite: false, toneMapped: false }));
    veil.rotation.x = -Math.PI / 2;
    veil.position.set((wallStart + wallEnd) / 2, FLOOR + .002, 30);
    scene.add(veil);
  } else {
    const floor = new Mesh(new PlaneGeometry(200, 60), new MeshBasicMaterial({ color: 0x070708, toneMapped: false }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, FLOOR, 30); scene.add(floor);
  }

  buildLogo();
  buildWorks();
  wallTitle = textPlane(3.7, 1.85, drawWallTitle); wallTitle.mesh.position.set(titleX + .15, .05, .01);
  if (motion.length) { motionTitle = textPlane(3.7, 1.85, drawMotionTitle); motionTitle.mesh.position.set(motionX + 1.4, .05, .01); }
  layoutCams();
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
  const mat = new MeshPhysicalMaterial({ color: 0x2c2c30, metalness: .88, roughness: .36, clearcoat: 1, clearcoatRoughness: .2, envMapIntensity: .8 });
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
  float h(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
  vec3 tap(sampler2D t, vec2 uv, float ca){ return vec3(texture2D(t, uv + vec2(ca, 0.)).r, texture2D(t, uv).g, texture2D(t, uv - vec2(ca, 0.)).b); }
  void main(){
    vec2 uv = vUv;
    float band = floor(uv.y * 34.) + floor(uTime * 14.) * 7.;
    float g = uHover * step(.86, h(band));
    uv.x += (h(band + 3.1) - .5) * .05 * g;
    float ca = .008 * uHover * (.4 + g);
    vec3 c = mix(tap(uA, uv, ca), tap(uB, uv, ca), uMix);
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
    if (w.x == null) return;
    const g = new Group();
    const thick = w.motion ? .08 : .045;
    const block = new Mesh(new BoxGeometry(w.wd + (w.motion ? .1 : 0), w.ht + (w.motion ? .1 : 0), thick), w.motion ? bezel : side);
    g.add(block);
    const texs = w.tex.length ? w.tex.map((u) => tex(u, () => { if (w.kind === "x") useFallback(w); })) : [];
    w.texs = texs;
    if (w.kind === "x" && !texs.length) w.texs = [fallbackTexture(w)];
    const mat = new ShaderMaterial({
      uniforms: { uA: { value: w.texs[0] }, uB: { value: w.texs[1] || w.texs[0] }, uMix: { value: 0 }, uLight: { value: 0 }, uHover: { value: 0 }, uTime: { value: 0 }, uScan: { value: w.motion ? 1 : 0 } },
      vertexShader: ART_VS, fragmentShader: ART_FS, toneMapped: false
    });
    const face = new Mesh(new PlaneGeometry(w.wd, w.ht), mat);
    face.position.z = thick / 2 + .0008;
    face.userData.work = w;
    g.add(face);
    const sh = new Mesh(new PlaneGeometry(w.wd * 1.6 + .35, w.ht * 1.6 + .35), new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0, toneMapped: false }));
    sh.position.set(0, -.06, -.04 - thick / 2 + .001);
    g.add(sh);
    g.position.set(w.x, Y0, .05 + thick / 2);
    scene.add(g);
    const pl = textPlane(.62, .31, (x, W, H) => drawPlacard(x, W, H, w));
    pl.mesh.position.set(w.x + w.wd / 2 + .5, Y0 - w.ht / 2 + .16, .006);
    placards.push(pl);
    w.g = g; w.face = face; w.shadow = sh; w.mat = mat; w.var = 0; w.next = 0; w.light = 0; w.hov = 0; w.pl = pl;
    art.push(face);
  });
}
function useFallback(w) {
  if (w.fb) return;
  const t = fallbackTexture(w); w.texs = [t]; w.mat.uniforms.uA.value = t; w.mat.uniforms.uB.value = t;
}
/* External project without photos yet: the mark, drawn as if projection-mapped onto a facade. */
function fallbackTexture(w) {
  w.fb = true;
  const c = document.createElement("canvas"); c.width = 1600; c.height = 900;
  const x = c.getContext("2d");
  x.fillStyle = "#04060c"; x.fillRect(0, 0, 1600, 900);
  x.strokeStyle = "rgba(80,140,255,.08)"; x.lineWidth = 1;
  for (let i = 0; i < 1600; i += 40) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 900); x.stroke(); }
  for (let i = 0; i < 900; i += 40) { x.beginPath(); x.moveTo(0, i); x.lineTo(1600, i); x.stroke(); }
  const p = new Path2D("M0 0H278V70A72 72 0 0 0 350 142H420V420H208A72 72 0 0 0 136 492V562H0V425H68.5A73.5 73.5 0 0 0 68.5 278H0Z M136 136H210A74 74 0 0 1 284 210V283H210A74 74 0 0 1 136 209Z");
  x.save(); x.translate(800 - 210 * 1.05, 450 - 281 * 1.05); x.scale(1.05, 1.05);
  x.shadowColor = "rgba(70,130,255,.9)"; x.shadowBlur = 40; x.strokeStyle = "rgba(150,190,255,.95)"; x.lineWidth = 3;
  x.stroke(p); x.shadowBlur = 90; x.stroke(p); x.restore();
  x.fillStyle = "rgba(170,200,255,.75)"; x.font = "600 30px -apple-system, Helvetica, Arial, sans-serif";
  x.fillText(w.d.title.toUpperCase().slice(0, 60), 60, 840);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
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
  x.fillText(pad(w.no), 0, 24);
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
      const d = fit(portrait ? 4.2 : 8, 3, .9, .98);
      c.tgt.set(L.motionX + (portrait ? 1.6 : 2.6), Y0 - .1, 0); c.pos.set(L.motionX + (portrait ? 1.2 : 1.4), Y0 + .35, d);
    } else if (s.key === "end") {
      /* look back along the whole wall from its far end: the works recede into the dark */
      const lastX = L.wallEnd - 4;
      c.tgt.set(lastX - (portrait ? 7 : 10), Y0 - .25, 0); c.pos.set(lastX + (portrait ? 1.2 : 2.4), Y0 + .75, portrait ? 7.5 : 6.2);
    } else {
      const w = s.w;
      const d = fit(w.wd, w.ht, portrait ? .5 : .6, portrait ? .8 : .66);
      const lift = portrait ? .18 : .1;
      c.tgt.set(w.x, Y0 - w.ht * lift, 0); c.pos.set(w.x, Y0 - w.ht * lift * .6 + .04, d + .05);
    }
    return c;
  });
}

/* ---------- progress / loader ---------- */
const ln = $("#loader-n");
function progress() { if (toLoad) ln.textContent = Math.round((loaded / toLoad) * 100) + "%"; if (loaded >= toLoad) reveal(); }
let revealed = false;
function reveal() {
  if (revealed) return; revealed = true;
  root.classList.remove("is-loading");
  state.ready = true; state.introStart = performance.now() + 450;
}
setTimeout(reveal, 4000);                 /* never wait forever on a slow image */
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
  update(dt);
  gl.render(scene, camera);
}

function readScroll() {
  const vh = track.offsetHeight / (N + 1);
  state.vh = vh;
  const y = scrollY;
  state.sT = clamp(y / vh, 0, N - 1);
  /* fade the stage out while the index slides over it */
  const endY = (N - 1) * vh;
  state.fade = clamp((y - endY - vh * .35) / (vh * .9));
  state.visible = state.fade < 1;
  canvas.style.opacity = String(1 - state.fade);
  bar.classList.toggle("is-solid", y > endY + vh * .6);
}

const plateau = (f) => { const t = smooth(.16, .84, f); return t; };
function update(dt) {
  const s = state.s, t = state.time;
  /* camera */
  const k = clamp(Math.floor(s), 0, N - 2), f = clamp(s - k), e = plateau(f);
  const A = cams[k], B = cams[k + 1];
  pos.lerpVectors(A.pos, B.pos, e); tgt.lerpVectors(A.tgt, B.tgt, e);
  const lateral = Math.abs(B.tgt.x - A.tgt.x);
  pos.z += Math.sin(e * Math.PI) * Math.min(lateral * .16, 1.4);
  const par = RM.matches ? 0 : 1;
  pos.x += state.mouseS.x * .14 * par; pos.y += state.mouseS.y * .09 * par;
  camera.position.copy(pos); camera.lookAt(tgt);

  /* lights: off in the hero, on once the wall is revealed */
  const lights = smooth(.08, .92, s);
  const end = stopOf("end"), endF = 1 - smooth(0, .85, Math.abs(s - end));
  const U = wallMat.uniforms;
  let n = 0;
  const pool = (x, y, sx, sy, I) => { U.uP.value[n].set(x, y, 0); U.uS.value[n].set(sx, sy); U.uI.value[n] = I; n++; };

  /* logo: floats and turns in the dark, then settles on the wall */
  const h = clamp(s);
  const h1 = 1 - smooth(0, 1, s);
  state.spinV *= Math.exp(-dt * 1.6); state.spin += state.spinV * dt;
  const idle = RM.matches ? 0 : Math.sin(t * .45) * .32 * h1;
  logo.rotation.y = idle + state.mouseS.x * .35 * h1 * par + state.spin;
  logo.rotation.x = -state.mouseS.y * .18 * h1 * par + (RM.matches ? 0 : Math.sin(t * .6) * .04 * h1);
  logo.position.z = MathUtils.lerp(.55, .2, smooth(0, 1, h));
  logo.position.y = Y0 + .05 + (RM.matches ? 0 : Math.sin(t * .9) * .025 * h1);
  pool(0, Y0 + .1, 1.35, 1.6, .55 + lights * .7);
  U.uHaloK.value = 1 - lights * .85;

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
  pool(state.layout.titleX, Y0 + .1, 2.2, 1.4, tl * .55);
  if (motionTitle) {
    const mi = stopOf("motion");
    const ml = lights * (.35 + .65 * Math.max(near(mi, 1.4), endF));
    motionTitle.mat.opacity = ml;
    pool(state.layout.motionX + 1.4, Y0 + .1, 2.2, 1.4, ml * .55);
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
    w.g.position.z = .05 + .045 / 2 + fo * .12 + w.hov * .05;
    const tilt = RM.matches ? 0 : 1;
    w.g.rotation.y = MathUtils.lerp(w.g.rotation.y, (state.hover === w ? state.mouseS.x * .1 : 0) * tilt, .1);
    w.g.rotation.x = MathUtils.lerp(w.g.rotation.x, (state.hover === w ? -state.mouseS.y * .07 : 0) * tilt, .1);
    w.shadow.material.opacity = .25 + Lt * .55 + fo * .2;
    w.shadow.position.y = -.06 - fo * .08;
    w.shadow.scale.setScalar(1 + fo * .06);
    w.pl.mat.opacity = Math.max(lights * (.25 + .75 * fo), endF * .7);
    pool(w.x, Y0 + w.ht * .12, w.wd * .62 + .55, w.ht * .62 + .55, Lt * (w.motion ? .5 : .62));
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
  U.uN.value = n;
  U.uAmb.value = .025 + lights * .06 + endF * .03;
}

/* ================================================================== HUD */
let lastStop = -1;
function updateHud() {
  const s = state.s;
  panels.forEach(({ el, i }) => {
    const d = s - i;
    let o = 1 - smooth(.1, .42, Math.abs(d));
    if (i === 0) o = 1 - smooth(.04, .3, s);
    if (el.dataset.stop === "end") o *= 1 - state.fade;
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
  $("#ix").innerHTML = works.map((w) => `
    <a class="ix__row" role="listitem" href="#/${w.slug}" data-open="${w.no}" data-peek="${esc(w.tex[0] || "")}">
      <img class="ix__thumb" src="${esc(w.tex[0] || "")}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
      <span class="ix__n">${pad(w.no)}</span>
      <span class="ix__t">${esc(w.d.title)}</span>
      <span class="ix__c">${esc(catOf(w))}</span>
      <span class="ix__y">${esc(w.d.year)}</span>
      <svg aria-hidden="true"><use href="#arrow"/></svg>
    </a>`).join("");
}
(() => {
  const peek = $("#peek"), img = $("#peek-img");
  let px = 0, py = 0, tx = 0, ty = 0, on = false, raf = 0;
  const loop = () => { px += (tx - px) * .16; py += (ty - py) * .16; peek.style.transform = `translate3d(${px + 24}px, ${py - 110}px, 0) rotate(${clamp((tx - px) * .04, -6, 6)}deg)`; raf = on || Math.abs(tx - px) > .5 ? requestAnimationFrame(loop) : 0; };
  $("#ix").addEventListener("pointermove", (e) => {
    if (!FINE.matches) return;
    const r = e.target.closest(".ix__row");
    tx = e.clientX; ty = e.clientY;
    if (r && r.dataset.peek) { if (img.getAttribute("src") !== r.dataset.peek) img.src = r.dataset.peek; if (!on) { px = tx; py = ty; } on = true; peek.classList.add("on"); if (!raf) raf = requestAnimationFrame(loop); }
  });
  $("#ix").addEventListener("pointerleave", () => { on = false; peek.classList.remove("on"); });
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
  $("#acc").innerHTML = [0, 1, 2, 3, 4, 5].map((i) => `<details${i === 0 ? " open" : ""}><summary><span>${pad(i + 1)}</span>${esc(T(`d${i}.t`))}</summary><p>${esc(T(`d${i}.p`))}</p></details>`).join("");
}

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
        <p class="sh__n"><b>${pad(w.no)}</b> / ${pad(works.length)} · ${esc(catOf(w))}</p>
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
  $$("button", dots).forEach((b) => { const s = stops[+b.dataset.go]; b.setAttribute("aria-label", s.w ? s.w.d.title : T(s.key === "intro" ? "wall.title" : s.key === "motion" ? "motion.title" : "end.kicker")); });
  if (gl) { wallTitle.redraw(); motionTitle && motionTitle.redraw(); placards.forEach((p) => p.redraw()); }
  if (state.sheet && cur) { const i = slideI; buildSheet(cur); setSlide(i); }
}
$$("[data-lang]").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.lang)));

/* ============================================================== resize */
addEventListener("resize", () => {
  if (!gl) return;
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  gl.setSize(innerWidth, innerHeight, false);
  if (reflector) reflector.getRenderTarget().setSize(Math.round(innerWidth * .5), Math.round(innerHeight * .5));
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
if (gl) buildScene();
setLang(LANG);
readScroll(); state.s = state.sT;
route();
const fontsReady = document.fonts ? document.fonts.load('650 100px "Archivo"').catch(() => {}) : Promise.resolve();
fontsReady.then(() => { fitWord(); if (gl) { wallTitle.redraw(); motionTitle && motionTitle.redraw(); } });
if (gl && toLoad === 0) reveal();
requestAnimationFrame(frame);

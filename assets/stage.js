/* NOBODYHATERR® — the room.
   An exhibition, painted in one colour: floor and walls are the same flat paint, only light and shadow say where
   things stand. The mark is a sculpture on a turntable, the works stand around it. The titles are letters set on
   the floor. The works are boards, printed on both sides: they turn round to show their other version.
   The scroll walks the camera from one to the next.

   Units: a poster is 1 high. y = 0 is the floor, the walk goes towards -z. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Mesh, Group, BufferGeometry, Float32BufferAttribute, PlaneGeometry, BoxGeometry, CylinderGeometry,
  MeshStandardMaterial, MeshLambertMaterial, MeshBasicMaterial, ShadowMaterial, ShaderMaterial, DirectionalLight, HemisphereLight, Fog, VSMShadowMap,
  TextureLoader, CanvasTexture, SRGBColorSpace, LinearFilter, LinearMipmapLinearFilter, Raycaster, Vector2, Vector3, Color, ShapeUtils
} from "./vendor/three.min.js";
import GLYPHS from "./archivo-3d.js";

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

const FOV = 34, NEAR = .5 / Math.tan(FOV * Math.PI / 360);      /* at this distance, 1 unit fills the height of the screen */
const THICK = .085;                                             /* of a board */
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
    const k = 1 / (x1 - x0), top = y - (n ? .012 : 0);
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
/* outlines -> a solid of depth D, its front edges cut at 45 degrees so that they catch the light; curves smooth, corners sharp */
function extrude(list, scale, D, bevel) {
  const pos = [], nor = [], idx = [];
  const put = (x, y, z, n) => { pos.push(x, y, z); nor.push(...n); return pos.length / 3 - 1; };
  const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
  list.forEach(({ outer, holes }) => {
    const rings = [outer, ...holes].map((p) => p.map(([x, y]) => [x * scale, y * scale]));
    const sides = rings.map((p) => p.map((a, i) => { const b = p[(i + 1) % p.length], [x, y] = unit(b[0] - a[0], b[1] - a[1]); return [y, -x]; }));
    const inset = rings.map((p, r) => p.map((a, i) => {
      const n1 = sides[r][(i + p.length - 1) % p.length], n2 = sides[r][i], m = unit(n1[0] + n2[0], n1[1] + n2[1]), k = bevel / Math.max(.45, m[0] * n2[0] + m[1] * n2[1]);
      return [a[0] - m[0] * k, a[1] - m[1] * k];
    }));
    const v = (p) => p.map(([x, y]) => new Vector2(x, y)), faces = ShapeUtils.triangulateShape(v(inset[0]), inset.slice(1).map(v));
    [[D / 2, 1], [-D / 2, -1]].forEach(([z, s]) => {
      const b = pos.length / 3; inset.flat().forEach(([x, y]) => put(x, y, z, [0, 0, s]));
      faces.forEach(([i, j, k]) => (s > 0 ? idx.push(b + i, b + j, b + k) : idx.push(b + i, b + k, b + j)));
    });
    rings.forEach((p, r) => p.forEach((a, i) => {
      const n = p.length, j = (i + 1) % n, d = sides[r][i], pr = sides[r][(i + n - 1) % n], nx = sides[r][j];
      const soft = (e) => (d[0] * e[0] + d[1] * e[1] > .8 ? unit(d[0] + e[0], d[1] + e[1]) : d), na = soft(pr), nb = soft(nx), b = p[j], ia = inset[r][i], ib = inset[r][j];
      const quad = (A, B, C, E, n1, n2) => { const q = [put(...A, n1), put(...B, n2), put(...C, n2), put(...E, n1)]; idx.push(q[0], q[1], q[2], q[0], q[2], q[3]); };
      const f = D / 2 - bevel, h = Math.SQRT1_2;
      quad([...a, -f], [...b, -f], [...b, f], [...a, f], [...na, 0], [...nb, 0]);
      quad([...a, f], [...b, f], [...ib, D / 2], [...ia, D / 2], [na[0] * h, na[1] * h, h], [nb[0] * h, nb[1] * h, h]);
      quad([...ia, -D / 2], [...ib, -D / 2], [...b, -f], [...a, -f], [na[0] * h, na[1] * h, -h], [nb[0] * h, nb[1] * h, -h]);
    }));
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

/* ================================================================== stage */
/* paint: { wall, wall2, solid, mark }: behind the titles, behind the works, the letters and the plinth, the mark
   `floor(key)`: the height, on screen, where the text of a stop begins; its title stays above it */
export function createStage(canvas, { stops, T, reduced, fine, paint, floor }) {
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  gl.shadowMap.enabled = true; gl.shadowMap.type = VSMShadowMap; gl.shadowMap.autoUpdate = false;
  const scene = new Scene(), camera = new PerspectiveCamera(FOV, 1, .05, 60);
  const wall = new Color(paint.wall), wall2 = new Color(paint.wall2), solid = new Color(paint.solid), markC = new Color(paint.mark || paint.solid), here = new Color(), deep = new Color();
  const aniso = gl.capabilities.getMaxAnisotropy();
  let W = innerWidth, H = innerHeight, A = W / H, dpr = 1, portrait = A < 1;

  /* Quality adapts to the machine: a lower resolution when frames come in late. It never steps back up, so it never oscillates. */
  const LEVELS = [2, 1.5, 1.15, .9], perf = { acc: 0, n: 0, slow: 0 };
  let level = 0;

  /* ---------- light ---------- */
  const fog = scene.fog = new Fog(0x000000, 4.6, 10);
  const key = new DirectionalLight(0xffffff, 2.5), fill = new HemisphereLight(0xffffff, 0x888888, 1.7);
  key.castShadow = true; key.shadow.mapSize.setScalar(fine ? 2048 : 1024); key.shadow.radius = fine ? 5 : 3; key.shadow.blurSamples = 14; key.shadow.bias = -.0004; key.shadow.normalBias = .02;
  Object.assign(key.shadow.camera, { left: -4.2, right: 4.2, top: 4.2, bottom: -4.2, near: .5, far: 16 });
  scene.add(key, key.target, fill);

  /* the paint: a flat colour, a little more light high on the wall. The floor is only its shadows */
  const paintU = { uC: { value: here }, uY: { value: 0 }, uAmt: { value: 0 } };
  const back = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: paintU, depthTest: false, depthWrite: false, fog: false,
    vertexShader: "varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 1., 1.); }",
    fragmentShader: `uniform vec3 uC; uniform float uY, uAmt; varying vec2 vP;
      void main(){ float up = smoothstep(-.1, 1.5, vP.y - uY), low = smoothstep(.1, -1.6, vP.y - uY);
        vec3 c = uC * (1. + up * uAmt); c *= 1. - low * .1; gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.; }`
  }));
  back.frustumCulled = false; back.renderOrder = -2; scene.add(back);
  const ground = new Mesh(new PlaneGeometry(60, 90), new ShadowMaterial({ opacity: .42, transparent: true, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2; ground.position.z = -22; ground.receiveShadow = true; ground.renderOrder = -1; scene.add(ground);
  /* where something touches the floor, a soft dark line */
  const smudgeC = document.createElement("canvas"); smudgeC.width = smudgeC.height = 64;
  { const x = smudgeC.getContext("2d"), im = x.createImageData(64, 64);
    for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) { const f = (v) => smooth(0, .5, Math.min(v, 63 - v) / 63); im.data[(j * 64 + i) * 4 + 3] = 255 * Math.pow(f(i) * f(j), 1.4); }
    x.putImageData(im, 0, 0); }
  const smudgeM = new MeshBasicMaterial({ map: new CanvasTexture(smudgeC), color: deep, transparent: true, opacity: .55, depthWrite: false });
  const smudge = (w, d, y = .002) => { const m = new Mesh(new PlaneGeometry(w, d), smudgeM); m.rotation.x = -Math.PI / 2; m.position.y = y; return m; };

  /* ---------- pictures ---------- */
  const loader = new TextureLoader();
  const setup = (t) => { t.colorSpace = SRGBColorSpace; t.anisotropy = aniso; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; return t; };
  const blankC = document.createElement("canvas"); blankC.width = blankC.height = 4;
  { const x = blankC.getContext("2d"); x.fillStyle = paint.solid; x.fillRect(0, 0, 4, 4); }
  const blank = setup(new CanvasTexture(blankC));
  const load = (slot) => loader.load(slot.url, (t) => { slot.t = setup(t); slot.h = t.image.height; gl.initTexture(t); });
  /* the small picture is there first; the full one replaces it when its turn comes, if the screen can show the difference */
  function sharpen(it) {
    if (!it || !it.work) return;
    [it.cur, (it.cur + 1) % it.slots.length].forEach((k) => {
      const s = it.slots[k];
      if (s.full || s.t === blank || !/-s\.webp$/.test(s.url) || s.h >= focusH(it) * H * dpr * 1.05) return;
      s.full = true;
      loader.load(s.url.replace("-s.webp", ".webp"), (t) => { const old = s.t; s.t = setup(t); gl.initTexture(t); old.dispose(); });
    });
  }

  /* ---------- things ---------- */
  const solidM = new MeshStandardMaterial({ color: solid, roughness: .62, metalness: 0 }), markM = new MeshStandardMaterial({ color: markC, roughness: .42, metalness: 0 });
  const tableM = new MeshStandardMaterial({ color: wall, roughness: .7, metalness: 0 });      /* the turntable is painted like the room */
  const edgeM = new MeshStandardMaterial({ color: 0xf2f1ee, roughness: .8, metalness: 0 }), darkM = new MeshStandardMaterial({ color: 0x0c0c0d, roughness: .5, metalness: 0 });
  /* a print: half its own light, half the light of the room, so that its colours stay true and it still belongs there */
  const print = () => new MeshLambertMaterial({ map: blank, emissiveMap: blank, color: new Color(.34, .34, .34), emissive: new Color(.66, .66, .66) });
  const show = (m, t) => { if (m.map !== t) { m.map = m.emissiveMap = t; } };
  const casts = (m) => { m.castShadow = m.receiveShadow = true; return m; };
  /* a board standing on the floor, h high, a print on each side */
  function board(w, h) {
    const g = new Group(), turn = new Group(), r = w.ratio[0] / w.ratio[1], a = print(), b = print(), e = w.motion ? darkM : edgeM;
    const body = casts(new Mesh(new BoxGeometry(r * h, h, THICK * h), [e, e, e, e, a, b])); body.position.y = h / 2; body.userData.w = w;
    turn.add(body, smudge(r * h * 1.12, THICK * h * 4.2)); g.add(turn); g.rotation.order = "YXZ";
    return { g, turn, body, sides: [a, b], r, h };
  }
  const items = stops.map((s, i) => {
    const it = { i, key: s.key, g: new Group() };
    if (s.w) {
      const w = s.w, r = w.ratio[0] / w.ratio[1], h = r > 1.3 ? .92 : 1;
      Object.assign(it, { work: w, r, h, slots: w.tex.map((url) => ({ url, t: blank, h: 0 })), cur: 0, face: 0, turned: 0, from: 0, flip: 1, next: 0, hot: 0, copies: [] });
      it.b = board(w, h); it.b.body.userData.it = it; it.g.add(it.b.g); it.slots.forEach(load);
    } else { it.mesh = casts(new Mesh(new BufferGeometry(), i ? solidM : markM)); it.g.add(it.mesh); it.touch = i ? new Mesh(new BoxGeometry(1, 1, .3)) : it.mesh; it.touch.userData.it = it; if (i) { it.touch.visible = false; it.g.add(it.touch); } }
    scene.add(it.g); return it;
  });
  const pieces = items.filter((it) => it.work); pieces.forEach((it, k) => { it.k = k; });
  const copy = (it, h) => { const b = board(it.work, h / Math.max(1, it.r * .82)); b.body.userData.it = it; it.copies.push(b); return b; };

  /* the turntable: the mark in the middle, the works around it */
  const hero = items[0], TABLE = 1.36, DAIS = .1, table = new Group();
  { const d = casts(new Mesh(new CylinderGeometry(TABLE, TABLE, DAIS, 128), tableM)); d.position.y = DAIS / 2; table.add(d); hero.g.add(smudge(TABLE * 2.5, TABLE * 2.5), table); }
  const ring = pieces.map((it, k) => {
    const b = copy(it, .5), a = k / pieces.length * TAU; b.g.position.set(Math.sin(a) * 1.04, DAIS, Math.cos(a) * 1.04); b.g.rotation.y = a; table.add(b.g); return b;
  });
  /* behind the last title, all of them once more, side by side on a tall plinth */
  const last = items[items.length - 1], shelf = new Group();
  { const row = pieces.map((it) => copy(it, .52)), gap = .07, wide = row.reduce((s, b) => s + b.r * b.h + gap, -gap), top = .74; let x = -wide / 2;
    row.forEach((b) => { b.g.position.set(x + b.r * b.h / 2, top, .02); x += b.r * b.h + gap; shelf.add(b.g); });
    const p = casts(new Mesh(new BoxGeometry(wide + .3, top, .5), tableM)); p.position.y = top / 2; shelf.add(p, smudge(wide + .7, 1)); shelf.position.z = -.95; last.g.add(shelf); }

  function write() {
    items.forEach((it) => {
      if (it.work) return;
      const m = it.i === 0, o = m ? markOutline() : lettering(it.key === "intro" ? [T("wall.t1"), T("wall.t2")] : it.key === "end" ? [T("end.t1"), T("end.t2")] : [T("motion.t1")]);
      it.size = m ? 1.12 : portrait ? 2 : 2.5;
      it.mesh.geometry.dispose(); it.mesh.geometry = extrude(o.solids, it.size, m ? .3 : .26, m ? .012 : .008);
      it.w = o.w * it.size; it.h = o.h * it.size; it.mesh.position.y = it.h / 2 + (m ? DAIS : 0);
      if (!m) { it.touch.scale.set(it.w, it.h, 1); it.touch.position.y = it.h / 2; }       /* the gaps between the letters count too */
      if (it.under) it.g.remove(it.under);
      if (!m) it.g.add(it.under = smudge(it.w * 1.06, .7));
    });
  }

  /* ---------- where everything stands, and from where it is seen ---------- */
  const focusH = (it) => Math.min(portrait ? .5 : it.r > 1.3 ? .52 : .62, (portrait ? .82 : .56) * A / it.r);
  /* the space left for a title on screen */
  function room(it) {
    const gut = clamp(W * .04, 20, 56), top = (W > 900 ? 64 : 56) + 16, f = floor(it.key) || H * .7;
    return { w: (W - 2 * gut) / H, y: .5 - (top + f) / 2 / H, h: Math.max(.16, (f - top - 24) / H) };
  }
  /* a view: the point looked at, how far, turned by how much, and where on the screen that point falls */
  const VIEW = ["x", "y", "z", "d", "yaw", "pitch", "sx", "sy", "air"];       /* air: how far behind it one can see */
  function layout() {
    let z = 0, side = 1; const air = portrait ? 11 : 7.6;
    items.forEach((it, i) => {
      const prev = items[i - 1];
      /* the walk is long enough for the camera to be past one thing before it stops at the next */
      const step = (d) => { z -= !prev ? 0 : prev === hero ? Math.max(6.6, d + 2.4) : d + (prev.work && it.work ? .15 : it.work ? .7 : 1.2); return z; };
      if (it.work) {
        const x = (portrait ? .42 : .95) * side, ry = -.36 * side, d = NEAR * it.h / focusH(it); step(d);
        it.g.position.set(x, 0, z); it.ry = ry; it.b.g.rotation.y = ry;
        it.view = { x, y: it.h / 2, z, d, yaw: ry * .2 + .1 * side, pitch: -.1, sx: portrait ? 0 : (it.r > 1.3 ? .14 : .1) * A, sy: portrait ? .1 : .04, air };
        side = -side;
      } else {
        const r = room(it);
        if (it === hero) {
          const s = portrait || W <= 900 ? Math.min(r.h * .56, r.w * .4) : .4;
          it.view = { x: 0, y: DAIS + it.h * .47, z, d: NEAR * it.h / s, yaw: 0, pitch: -.24, sx: portrait || W <= 900 ? 0 : .17 * A, sy: portrait || W <= 900 ? r.y + .03 : .1, air: 4 };
        } else {
          const words = Math.min(r.w * (portrait ? .96 : .74), r.h * .62 / (it.h / it.w)), low = r.y - r.h / 2, tall = words * it.h / it.w;
          const d = NEAR * it.w / words; step(d);
          it.view = { x: 0, y: it.h / 2, z, d, yaw: (it.key === "motion" ? -.22 : .2) * (portrait ? .45 : 1), pitch: -.3, sx: 0, sy: low + tall / 2 + (r.h - tall) * (it === last ? .1 : .22), air };
        }
        it.g.position.set(0, 0, z);
      }
    });
    shelf.scale.setScalar(last.size / 2.5 * (portrait ? .84 : 1));
  }
  const around = { x: 0, y: 0 };                      /* where the mouse is, smoothed: you lean, and see round things */
  let time = 0, spin = 0, kick = 0;
  const cam = new Vector3(), was = new Vector3(), v3 = new Vector3();
  /* from one view to the next: a walk between neighbours, over what is in the way; a flight when it is far */
  function look(v) {
    const a = items[v.a], b = items[v.b], e = v.e, o = {}, arc = Math.sin(Math.PI * clamp(e));
    VIEW.forEach((k) => { o[k] = mix(a.view[k], b.view[k], e); });
    const far = Math.abs(a.view.z - b.view.z), over = v.b - v.a > 1 ? clamp(far * .16, .9, 2.6) : !a.work ? a === hero ? 1.5 : 1.05 : b.work ? .1 : .3;
    const yaw = o.yaw - around.x * .16, pitch = Math.min(-.02, o.pitch + around.y * .07) - arc * over * .16;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const f = [-sy * cp, sp, -cy * cp], r = [cy, 0, -sy], u = [sy * sp, cp, cy * sp], k = o.d / NEAR;
    cam.set(o.x - f[0] * o.d - r[0] * o.sx * k - u[0] * o.sy * k, o.y - f[1] * o.d - r[1] * o.sx * k - u[1] * o.sy * k + arc * over, o.z - f[2] * o.d - r[2] * o.sx * k - u[2] * o.sy * k);
    cam.y = Math.max(.12, cam.y);
    camera.position.copy(cam); camera.rotation.set(pitch, yaw, 0, "YXZ");
    return o;
  }

  /* the other version is on the other side: the board turns round. Its hidden face is then ready for the next one */
  function vary(it, on, dt) {
    const n = it.slots.length;
    if (n > 1 && !reduced && (on || it.flip < 1)) {
      if (!it.next) it.next = time + 2.4;
      if (it.flip >= 1 && time > it.next && it.slots[(it.cur + 1) % n].t !== blank) { it.flip = 0; it.from = it.turned; }
      if (it.flip < 1 && (it.flip += dt / 1.7) >= 1) { it.flip = 1; it.turned = it.from + Math.PI; it.face ^= 1; it.cur = (it.cur + 1) % n; it.next = time + 3.2; sharpen(it); }
    } else it.next = 0;
    const t = clamp(it.flip), k = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    it.b.turn.rotation.y = it.flip < 1 ? it.from + Math.PI * k : it.turned % TAU;
    it.b.turn.position.y = 0;
    const now = it.slots[it.cur].t, then = it.slots[(it.cur + 1) % n].t;
    show(it.b.sides[it.face], now); show(it.b.sides[it.face ^ 1], then);
    it.copies.forEach((c) => { show(c.sides[0], it.slots[0].t); show(c.sides[1], it.slots[1 % n].t); });
  }

  /* ---------- frame ---------- */
  const ray = new Raycaster(), ndc = new Vector2(), solids3 = () => [...items.map((it) => it.work ? it.b.body : it.touch), ...pieces.flatMap((it) => it.copies.map((c) => c.body))];
  let rise = 0, busy = 0, view = { a: 0, b: 1, e: 0 }, segA = -1, segB = -1, hot = null, speed = 0, things = null, lit = -1, drawn = false;
  const front = () => items[view.e < .5 ? view.a : view.b];
  const under = (cx, cy) => {
    ndc.set(cx / W * 2 - 1, 1 - cy / H * 2); camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera); ray.far = fog.far - .8;
    const h = ray.intersectObjects(things || (things = solids3()), false)[0];
    return h ? h.object : null;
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
      rise = reduced ? 1 : rise + ((ready ? 1 : 0) - rise) * (1 - Math.exp(-dt * 2));
      const drift = fine || reduced ? 0 : 1;                        /* no mouse: a slow sway of its own */
      around.x = reduced ? 0 : drift ? .5 * Math.sin(time * .45) : mouse.x; around.y = reduced ? 0 : drift ? .3 * Math.cos(time * .37) : mouse.y;
      kick *= Math.exp(-dt * 1.7); spin += (reduced ? 0 : dt * .13) + kick * dt * 5;

      const k = mix(a.work ? 1 : 0, b.work ? 1 : 0, smooth(.25, .75, e)), o = look(view);
      here.copy(wall).lerp(wall2, k); fog.color.copy(here); fog.near = o.d + 2.2; fog.far = o.d + o.air; deep.copy(here).multiplyScalar(.22); ground.material.color.copy(deep);
      fill.groundColor.copy(here).lerp(edgeM.color, .35);
      paintU.uY.value = -Math.tan(camera.rotation.x) * NEAR * 2 * -1; paintU.uAmt.value = .1;

      /* the turntable */
      const up = (x) => { const t = clamp(x); return 1 - Math.pow(1 - t, 3); };
      table.rotation.y = -.35 + spin; hero.mesh.rotation.y = -.42 + (reduced ? 0 : .26 * Math.sin(time * .4)) + spin * 0 + around.x * .25 + kick * 1.2 - (1 - up(rise * 1.1)) * 2.2;
      hero.mesh.position.y = hero.h / 2 + DAIS + Math.max(0, Math.sin(kick * 3)) * .06; hero.mesh.scale.setScalar(Math.max(.001, up(rise * 1.25)));
      ring.forEach((c, n) => { const s = up((rise - .25 - n * .06) * 2.2); c.g.scale.setScalar(Math.max(.001, s)); });

      pieces.forEach((it) => {
        it.hot += ((hot === it && it !== front() ? 1 : 0) - it.hot) * (1 - Math.exp(-dt * 8));
        vary(it, it === front() && busy < .1, dt);
        it.b.g.position.y = 0; it.b.g.rotation.y = it.ry * (1 - .5 * it.hot);
        it.copies.forEach((c) => { c.body.position.y = c.h / 2 + .05 * it.hot; });
      });
      /* only what is near is drawn */
      items.forEach((it) => { it.g.visible = it.g.position.z < cam.z + 2.2 && cam.z - it.g.position.z < fog.far + .1 && !(it.i && !it.work && view.b - view.a === 1 && it.i > view.b); });      /* a title waits until it is next */

      key.target.position.set(o.x * .5, 0, o.z - .6); key.position.set(o.x * .5 - 3.6, 5.4, o.z + 5.4);
      speed = was.distanceTo(cam); was.copy(cam);
      /* the light follows the walk, not the mouse: standing in front of a work, the shadows can stay as they are */
      if (busy > .001 || a === hero || rise < .999 || pieces.some((it) => it.flip < 1 || it.hot > .002) || lit !== view.a + view.e) gl.shadowMap.needsUpdate = true;
      lit = view.a + view.e; drawn = true;
      gl.render(scene, camera);

      /* adapt */
      perf.acc += Math.max(dt, (performance.now() - t0) / 1000); perf.n++;
      if (perf.acc > 1.5) {
        perf.slow = perf.acc / perf.n > 1 / 42 ? perf.slow + 1 : 0; perf.acc = perf.n = 0;
        if (perf.slow >= 2 && level < LEVELS.length - 1 && busy < .02) {
          level++; perf.slow = 0;
          if (key.shadow.mapSize.x > 1024) { key.shadow.mapSize.setScalar(1024); key.shadow.radius = 3; if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; } if (key.shadow.mapPass) { key.shadow.mapPass.dispose(); key.shadow.mapPass = null; } }
          R.resize();
        }
      }
    },
    /* does anything move on its own right now? */
    get calm() { const f = front(); return fine && busy < .01 && !!f.work && f.flip >= 1 && speed < .0015; },
    /* which paint is at the top of the screen right now: 1 behind the titles, 2 behind the works */
    get paint() { return mix(items[view.a].work ? 1 : 0, items[view.b].work ? 1 : 0, smooth(.25, .75, view.e)) > .5 ? 2 : 1; },
    /* what is under a point of the screen: a work, wherever it stands, or the title */
    hit(cx, cy) {
      hot = null;
      if (busy > .3) return null;
      const m = under(cx, cy), it = m && m.userData.it;
      if (!it) return null;
      if (it.work) { hot = it; return { key: it.key, x: cx, y: cy, work: it.work }; }
      return it === front() ? { key: it.key, x: cx, y: cy, work: null } : null;
    },
    point(on) { if (!on) hot = null; },
    shock() { if (!reduced) kick = 1; },
    redraw() { write(); layout(); },
    resize() {
      const p = portrait; W = innerWidth; H = innerHeight; A = W / H; portrait = A < 1; dpr = Math.min(devicePixelRatio || 1, LEVELS[level]);
      camera.aspect = A; camera.updateProjectionMatrix(); gl.setPixelRatio(dpr); gl.setSize(W, H, false);
      if (p !== portrait) write();
      layout();
      if (drawn) { look(view); gl.shadowMap.needsUpdate = true; gl.render(scene, camera); }      /* a new size wipes the canvas: never leave it empty */
    }
  };
  write(); R.resize();
  return R;
}

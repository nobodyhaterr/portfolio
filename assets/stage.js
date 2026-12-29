/* NOBODYHATERR® — the stage.
   A dark room with a polished floor, one white light, one ember light behind. Everything in it moves:
   the mark is cut into slices that spin round and lock again; the letters of a title fall, bounce, and are knocked
   over when you walk past; the works lie on the floor and swing up when you come near, then turn round to show
   their other version. The scroll walks the camera from one to the next.
   Behind a title: the void, warmed by embers. Behind a work: the same work, huge and out of focus.

   Units: a poster is 1 high. y = 0 is the floor, the walk goes towards -z. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Mesh, Group, BufferGeometry, Float32BufferAttribute, PlaneGeometry, BoxGeometry, CylinderGeometry,
  MeshStandardMaterial, MeshLambertMaterial, ShadowMaterial, ShaderMaterial, DirectionalLight, HemisphereLight, Fog, VSMShadowMap,
  WebGLRenderTarget, HalfFloatType, CustomBlending, OneFactor, OneMinusSrcAlphaFactor,
  TextureLoader, CanvasTexture, SRGBColorSpace, LinearFilter, LinearMipmapLinearFilter, Raycaster, Vector2, Vector3, Color, ShapeUtils
} from "./vendor/three.min.js";
import GLYPHS from "./archivo-3d.js";

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);
const easeIO = (x) => { const t = clamp(x); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
/* falls, bounces twice, lies still */
const drop = (x) => { x = clamp(x); return x < .5 ? 4 * x * x : x < .8 ? 1 - .16 * (1 - Math.pow((x - .65) / .15, 2)) : 1 - .035 * (1 - Math.pow((x - .9) / .1, 2)); };
const TAU = Math.PI * 2;

const FOV = 34, NEAR = .5 / Math.tan(FOV * Math.PI / 360);      /* at this distance, 1 unit fills the height of the screen */
const THICK = .085;                                             /* of a board */
const EMBER = 0xff6a3d, VOID = 0x09090a, INK = 0xf5f5f7;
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
/* lines of text, each set to the width 1, standing on 0. One solid per letter, around its own foot */
function lettering(lines) {
  const out = []; let y = 0;
  lines.forEach((text, row) => {
    let x = 0; const glyphs = [];
    for (const ch of text) {
      const g = GLYPHS[ch] || GLYPHS[ch.normalize("NFD")[0]] || GLYPHS[" "], list = solids(flatten(g[1], 8));
      if (list.length) glyphs.push({ list, dx: x, row }); x += g[0] - 14;
    }
    const all = glyphs.flatMap((g) => g.list.flatMap((s) => s.outer.map(([a, b]) => [a + g.dx, b])));
    const x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0])), y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1])), k = 1 / (x1 - x0), top = y - (row ? .012 : 0);
    glyphs.forEach((g) => {
      const xs = g.list.flatMap((s) => s.outer.map((p) => p[0])), mid = (Math.min(...xs) + Math.max(...xs)) / 2, at = ([a, b]) => [(a - mid) * k, (b - y0) * k];
      out.push({ solids: g.list.map((s) => ({ outer: s.outer.map(at), holes: s.holes.map((h) => h.map(at)) })), x: (mid + g.dx - x0) * k - .5, y: top - (y1 - y0) * k, row });
    });
    y = top - (y1 - y0) * k;
  });
  out.forEach((g) => { g.y -= y; });
  return { glyphs: out, rows: lines.length, h: -y };
}
/* the mark, 1 high, standing on 0 */
function markOutline() {
  const [o, h] = flatten(MARK, 12).map((p) => p.map(([x, y]) => [(x - 210) / 562, (562 - y) / 562]));
  return { outer: area(o) < 0 ? o.reverse() : o, holes: [area(h) > 0 ? h.reverse() : h] };
}

/* =============================================================== geometry */
/* outlines -> a solid of depth D, its edges cut at 45 degrees so that they catch the light; curves smooth, corners sharp.
   Group 0: the faces, group 1: the sides */
function extrude(list, scale, D, bevel) {
  const pos = [], nor = [], idx = [], side = [];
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
      const quad = (to, A, B, C, E, n1, n2) => { const q = [put(...A, n1), put(...B, n2), put(...C, n2), put(...E, n1)]; to.push(q[0], q[1], q[2], q[0], q[2], q[3]); };
      const f = D / 2 - bevel, h = Math.SQRT1_2;
      quad(side, [...a, -f], [...b, -f], [...b, f], [...a, f], [...na, 0], [...nb, 0]);
      quad(idx, [...a, f], [...b, f], [...ib, D / 2], [...ia, D / 2], [na[0] * h, na[1] * h, h], [nb[0] * h, nb[1] * h, h]);
      quad(idx, [...ia, -D / 2], [...ib, -D / 2], [...b, -f], [...a, -f], [na[0] * h, na[1] * h, -h], [nb[0] * h, nb[1] * h, -h]);
    }));
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new Float32BufferAttribute(nor, 3)); g.setIndex([...idx, ...side]);
  g.addGroup(0, idx.length, 0); g.addGroup(idx.length, side.length, 1);
  return g;
}

/* a solid cut into n level slices, each around its own middle. Group 0: front and back, group 1: the sides and the cuts */
function slices({ outer, holes }, n, scale, D) {
  const v = (p) => p.map(([x, y]) => new Vector2(x, y)), pts = [outer, ...holes].flat(), tris = ShapeUtils.triangulateShape(v(outer), holes.map(v)).map((f) => f.map((i) => pts[i]));
  const rings = [outer, ...holes], d = D / 2;
  return Array.from({ length: n }, (_, k) => {
    const y0 = k / n, y1 = (k + 1) / n, ym = (y0 + y1) / 2, pos = [], nor = [], face = [], side = [];
    const put = (x, y, z, nx, ny, nz) => { pos.push(x * scale, (y - ym) * scale, z); nor.push(nx, ny, nz); return pos.length / 3 - 1; };
    /* the part of a polygon between two heights */
    const half = (p, y, s) => p.flatMap((a, i) => { const b = p[(i + 1) % p.length], ia = (a[1] - y) * s >= 0, ib = (b[1] - y) * s >= 0, t = (y - a[1]) / (b[1] - a[1]), c = [mix(a[0], b[0], t), y]; return ia ? (ib ? [a] : [a, c]) : ib ? [c] : []; });
    tris.forEach((t) => {
      const p = half(half(t, y0, 1), y1, -1); if (p.length < 3) return;
      const f = p.map(([x, y]) => put(x, y, d, 0, 0, 1)), b = p.map(([x, y]) => put(x, y, -d, 0, 0, -1)), ccw = area(p) > 0;
      for (let i = 1; i < p.length - 1; i++) { face.push(...(ccw ? [f[0], f[i], f[i + 1]] : [f[0], f[i + 1], f[i]])); face.push(...(ccw ? [b[0], b[i + 1], b[i]] : [b[0], b[i], b[i + 1]])); }
    });
    rings.forEach((r) => {
      const dir = r.map((a, i) => { const b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });
      r.forEach((a, i) => {
        const m = r.length, b = r[(i + 1) % m], n0 = dir[i], soft = (e) => { if (n0[0] * e[0] + n0[1] * e[1] < .8) return n0; const x = n0[0] + e[0], y = n0[1] + e[1], l = Math.hypot(x, y); return [x / l, y / l]; };
        const na = soft(dir[(i + m - 1) % m]), nb = soft(dir[(i + 1) % m]), dy = b[1] - a[1];
        let t0 = 0, t1 = 1;
        if (Math.abs(dy) < 1e-6) { if (a[1] < y0 - 1e-6 || a[1] > y1 + 1e-6 || (n0[1] > 0 ? Math.abs(a[1] - y0) < 1e-6 : Math.abs(a[1] - y1) < 1e-6)) return; }
        else { const p = (y0 - a[1]) / dy, q = (y1 - a[1]) / dy; t0 = Math.max(0, Math.min(p, q)); t1 = Math.min(1, Math.max(p, q)); if (t1 - t0 < 1e-6) return; }
        const P = (t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)], N = (t) => [mix(na[0], nb[0], t), mix(na[1], nb[1], t), 0], A = P(t0), B = P(t1);
        const q = [put(...A, -d, ...N(t0)), put(...B, -d, ...N(t1)), put(...B, d, ...N(t1)), put(...A, d, ...N(t0))]; side.push(q[0], q[1], q[2], q[0], q[2], q[3]);
      });
    });
    /* the cuts: where the level line runs inside the solid */
    [[y0, -1], [y1, 1]].forEach(([y, s]) => {
      const at = y - s * 1e-4, xs = rings.flatMap((r) => r.flatMap((a, i) => { const b = r[(i + 1) % r.length]; return (a[1] > at) !== (b[1] > at) ? [mix(a[0], b[0], (at - a[1]) / (b[1] - a[1]))] : []; })).sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const q = [put(xs[i], y, d, 0, s, 0), put(xs[i + 1], y, d, 0, s, 0), put(xs[i + 1], y, -d, 0, s, 0), put(xs[i], y, -d, 0, s, 0)];
        side.push(...(s > 0 ? [q[0], q[1], q[2], q[0], q[2], q[3]] : [q[0], q[2], q[1], q[0], q[3], q[2]]));
      }
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new Float32BufferAttribute(nor, 3)); g.setIndex([...face, ...side]);
    g.addGroup(0, face.length, 0); g.addGroup(face.length, side.length, 1);
    return { g, y: ym * scale };
  });
}

/* ================================================================ shaders */
const NOISE = "float grain(){ return (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.; }";
const BG_VS = "varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 1., 1.); }";
const BG_FS = `
  varying vec2 vP; uniform sampler2D uGA, uGB, uHA, uHB; uniform vec2 uKA, uKB, uFA, uFB, uPan; uniform vec3 uVoid, uEmber; uniform float uAsp, uE, uTime;
  ${NOISE}
  /* a small image stretched over the whole screen: cubic B-spline, so no texel ever shows */
  vec3 soft(sampler2D t, vec2 uv){
    vec2 p = uv * 64. - .5, i = floor(p), f = p - i, g = 1. - f;
    vec2 w0 = g*g*g / 6., w1 = (4. - 6.*f*f + 3.*f*f*f) / 6., w3 = f*f*f / 6., w2 = 1. - w0 - w1 - w3;
    vec2 a = w0 + w1, b = w2 + w3, u = (i - .5 + w1 / a) / 64., v = (i + 1.5 + w3 / b) / 64.;
    return (texture2D(t, vec2(u.x, u.y)).rgb * a.x + texture2D(t, vec2(v.x, u.y)).rgb * b.x) * a.y
         + (texture2D(t, vec2(u.x, v.y)).rgb * a.x + texture2D(t, vec2(v.x, v.y)).rgb * b.x) * b.y;
  }
  /* k.x: light of the picture, k.y: is it a title */
  vec3 scene(sampler2D t, vec2 k){
    vec2 q = vec2(vP.x * max(uAsp * .72, .7), vP.y - .06);
    if (k.y > .5) return uVoid + uEmber * exp(-dot(q, q) * 1.5) * .058;
    vec2 uv = vP * vec2(min(uAsp, 1.), min(1. / uAsp, 1.)) * .4 + uPan;
    uv += .018 * vec2(sin(uv.y * 5. + uTime * .16), cos(uv.x * 6. - uTime * .13));
    vec3 c = soft(t, uv + .5) * k.x; float l = dot(c, vec3(.2126, .7152, .0722));
    c = max(mix(vec3(l), c, 1.45), 0.);
    vec2 e = vP * vec2(.62, .72);
    c *= 1. - .85 * smoothstep(.05, .95, dot(e, e));                        /* the light falls off towards the edges */
    c *= mix(.3, 1., smoothstep(-1.2, .1, vP.y + .35 * vP.x));              /* and stays low behind the caption */
    return uVoid * .6 + c;
  }
  /* f: the other version of the piece, coming with the turn of the board. x: its light, y: how far */
  vec3 both(sampler2D t, sampler2D o, vec2 k, vec2 f){ vec3 c = scene(t, k); return f.y > 0. ? mix(c, scene(o, vec2(f.x, 0.)), f.y) : c; }
  void main(){
    gl_FragColor = vec4(mix(both(uGA, uHA, uKA, uFA), both(uGB, uHB, uKB, uFB), uE), 1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb += grain();
  }`;
/* the floor: a pool of light where you look, the shadows in it, and what it mirrors, blurred by the polish */
const FLOOR = `
  vec2 uv = gl_FragCoord.xy / uRes, px = vec2(1.4, 3.2) / uRes * uBlur; vec4 m = vec4(0.);
  for (int i = -2; i <= 2; i++) for (int j = -1; j <= 1; j++) m += texture2D(uMirror, uv + vec2(float(j), float(i)) * px);
  m *= smoothstep(-.02, .3, uv.y) / 15.;                  /* fainter low on the screen, where the captions are */
  float r = length((vW.xz - uAt) * vec2(1., .8)) / uPool, pool = exp(-r * r * 2.2), sh = 1. - getShadowMask();
  vec3 lit = uLit * pool * (1. - sh * .82);
  gl_FragColor = vec4(lit + m.rgb * uShine * exp(-r * r * 1.5), clamp(pool * .34 + sh * .5 * pool, 0., .85));`;

/* ================================================================== stage */
/* `floor(key)`: the height, on screen, where the text of a stop begins; its title stays above it */
export function createStage(canvas, { stops, T, reduced, fine, floor }) {
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  gl.shadowMap.enabled = true; gl.shadowMap.type = VSMShadowMap; gl.shadowMap.autoUpdate = false; gl.autoClear = false;
  const scene = new Scene(), root = new Group(), camera = new PerspectiveCamera(FOV, 1, .05, 60); scene.add(root);      /* root: all that the floor mirrors */
  const aniso = gl.capabilities.getMaxAnisotropy(), ember = new Color(EMBER), void_ = new Color(VOID);
  let W = innerWidth, H = innerHeight, A = W / H, dpr = 1, portrait = A < 1;

  /* Quality adapts to the machine: a lower resolution when frames come in late. It never steps back up, so it never oscillates. */
  const LEVELS = [2, 1.5, 1.15, .9], perf = { acc: 0, n: 0, slow: 0 };
  let level = 0;

  /* ---------- light: white from the front, ember from behind ---------- */
  const fog = scene.fog = new Fog(VOID, 4.6, 10);
  const key = new DirectionalLight(0xffffff, 3.7), rim = new DirectionalLight(EMBER, 3.4), fill = new HemisphereLight(0xffffff, 0xffb9a0, .8);
  key.castShadow = true; key.shadow.mapSize.setScalar(fine ? 2048 : 1024); key.shadow.radius = fine ? 5 : 3; key.shadow.blurSamples = 14; key.shadow.bias = -.0004; key.shadow.normalBias = .02;
  Object.assign(key.shadow.camera, { left: -4.2, right: 4.2, top: 4.2, bottom: -4.2, near: .5, far: 18 });
  root.add(key, key.target, rim, rim.target, fill);

  /* ---------- pictures ---------- */
  const loader = new TextureLoader();
  const setup = (t) => { t.colorSpace = SRGBColorSpace; t.anisotropy = aniso; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; return t; };
  const blankC = document.createElement("canvas"); blankC.width = blankC.height = 4;
  { const x = blankC.getContext("2d"); x.fillStyle = "#141416"; x.fillRect(0, 0, 4, 4); }
  const blank = setup(new CanvasTexture(blankC));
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
  const load = (slot) => loader.load(slot.url, (t) => { slot.t = setup(t); slot.h = t.image.height; ambience(t.image, slot); tone(slot); gl.initTexture(t); });
  /* the mean colour of that light: what is far away melts into it */
  function tone(slot) {
    const d = slot.amb.image.getContext("2d").getImageData(0, 0, 64, 64).data, c = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) c[k] += d[i + k] / 255 / 4096;
    slot.tone = new Color().setRGB(...c, SRGBColorSpace).multiplyScalar(slot.gain);
  }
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

  /* ---------- behind everything, and the floor ---------- */
  const bg = { uGA: { value: blank }, uGB: { value: blank }, uHA: { value: blank }, uHB: { value: blank }, uFA: { value: new Vector2() }, uFB: { value: new Vector2() }, uKA: { value: new Vector2(0, 1) }, uKB: { value: new Vector2(0, 1) }, uPan: { value: new Vector2() }, uVoid: { value: void_ }, uEmber: { value: ember }, uAsp: { value: 1 }, uE: { value: 0 }, uTime: { value: 0 } };
  const back = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ uniforms: bg, vertexShader: BG_VS, fragmentShader: BG_FS, depthTest: false, depthWrite: false, fog: false }));
  back.frustumCulled = false; back.renderOrder = -2; scene.add(back);
  const mirror = new WebGLRenderTarget(4, 4, { type: HalfFloatType });
  const fl = { uMirror: { value: mirror.texture }, uRes: { value: new Vector2() }, uAt: { value: new Vector2() }, uLit: { value: new Color() }, uPool: { value: 3 }, uShine: { value: .34 }, uBlur: { value: 1 } };
  const groundM = new ShadowMaterial({ transparent: true, depthWrite: false, fog: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, premultipliedAlpha: true });
  groundM.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, fl);
    s.vertexShader = s.vertexShader.replace("void main() {", "varying vec3 vW;\nvoid main() {").replace(/}\s*$/, "  vW = (modelMatrix * vec4(position, 1.)).xyz;\n}");
    s.fragmentShader = s.fragmentShader.replace("void main() {", "varying vec3 vW; uniform sampler2D uMirror; uniform vec2 uRes, uAt; uniform vec3 uLit; uniform float uPool, uShine, uBlur;\nvoid main() {")
      .replace("gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );", FLOOR);
  };
  const ground = new Mesh(new PlaneGeometry(60, 140), groundM); ground.rotation.x = -Math.PI / 2; ground.position.z = -50; ground.receiveShadow = true; ground.renderOrder = -1; scene.add(ground);

  /* ---------- things ---------- */
  const inkM = new MeshStandardMaterial({ color: INK, roughness: .48 }), emberM = new MeshStandardMaterial({ color: EMBER, roughness: .5, emissive: 0xff2a10, emissiveIntensity: .22 });
  const nightM = new MeshStandardMaterial({ color: 0x1b1b1e, roughness: .55 }), edgeM = new MeshStandardMaterial({ color: 0xe9e8e4, roughness: .8 }), darkM = new MeshStandardMaterial({ color: 0x0c0c0d, roughness: .5 });
  /* a print: mostly its own light, so that its colours stay true, and a part of the light of the room, so that it belongs there */
  const print = () => new MeshLambertMaterial({ map: blank, emissiveMap: blank, color: new Color(.22, .22, .22), emissive: new Color(.74, .74, .74) });
  const show = (m, t) => { if (m.map !== t) { m.map = m.emissiveMap = t; } };
  const casts = (m) => { m.castShadow = m.receiveShadow = true; return m; };
  const ghost = (w, h, d, it) => { const m = new Mesh(new BoxGeometry(w, h, d)); m.visible = false; m.userData.it = it; return m; };        /* not drawn, only touched */
  /* a board, h high, a print on each side. `lean` hinges on its lower edge, `turn` on its axis */
  function board(w, h) {
    const g = new Group(), lean = new Group(), turn = new Group(), r = w.ratio[0] / w.ratio[1], a = print(), b = print(), e = w.motion ? darkM : edgeM;
    const body = casts(new Mesh(new BoxGeometry(r * h, h, THICK * h), [e, e, e, e, a, b])); body.position.y = h / 2;
    turn.add(body); lean.add(turn); g.add(lean); g.rotation.order = "YXZ";
    return { g, lean, turn, body, sides: [a, b], r, h };
  }
  /* 0: a sheet lying on the floor, picture up; 1: a board, standing. It hinges on the edge that touches the floor */
  const stand = (b, u) => { const a = (1 - u) * Math.PI / 2, k = mix(.06, 1, smooth(.02, .5, u)), t = THICK * b.h / 2 * k; b.lean.scale.z = k; b.lean.rotation.x = -a; b.lean.position.set(0, Math.abs(Math.sin(a)) * t, 0); };

  const items = stops.map((s, i) => {
    const it = { i, key: s.key, g: new Group(), tin: 0, tout: 0 };
    if (s.w) {
      const w = s.w, r = w.ratio[0] / w.ratio[1], h = r > 1.3 ? .92 : 1;
      Object.assign(it, { work: w, r, h, slots: w.tex.map((url) => ({ url, t: blank, amb: blank, gain: 0, tone: void_, h: 0 })), cur: 0, face: 0, turned: 0, from: 0, flip: 1, next: 0, hot: 0, up: 0, vel: 0, copies: [] });
      it.b = board(w, h); it.b.body.userData.it = it; it.g.add(it.b.g); it.slots.forEach(load);
    } else { it.letters = []; it.touch = ghost(1, 1, .34, it); it.g.add(it.touch); }
    root.add(it.g); return it;
  });
  const pieces = items.filter((it) => it.work); pieces.forEach((it, k) => { it.k = k; });
  const copy = (it, h) => { const b = board(it.work, h / Math.max(1, it.r * .82)); b.body.userData.it = it; b.it = it; it.copies.push(b); return b; };

  /* the turntable: the mark in slices in the middle, the works around it */
  const hero = items[0], TABLE = 1.36, DAIS = .1, SIZE = 1.14, CUTS = 7, table = new Group(), mark = new Group();
  { const d = casts(new Mesh(new CylinderGeometry(TABLE, TABLE, DAIS, 128), [emberM, nightM, nightM])); d.position.y = DAIS / 2; table.add(d); hero.g.add(table, mark); mark.position.y = DAIS; }
  const cuts = slices(markOutline(), CUTS, SIZE, .3).map(({ g, y }) => { const m = casts(new Mesh(g, [inkM, emberM])); m.userData.y = y; mark.add(m); return m; });
  hero.h = SIZE; hero.w = SIZE * 420 / 562; hero.touch.scale.set(hero.w, SIZE, 1); hero.touch.position.y = SIZE / 2 + DAIS;
  const ring = pieces.map((it, k) => {
    const b = copy(it, .5), a = k / pieces.length * TAU; b.g.position.set(Math.sin(a) * 1.04, DAIS, Math.cos(a) * 1.04); b.g.rotation.y = a; table.add(b.g); return b;
  });
  /* behind the last title, all of them once more, side by side on a tall plinth */
  const last = items[items.length - 1], shelf = new Group(), row = pieces.map((it) => copy(it, .52));
  { const gap = .07, wide = row.reduce((s, b) => s + b.r * b.h + gap, -gap), top = .74; let x = -wide / 2;
    row.forEach((b) => { b.g.position.set(x + b.r * b.h / 2, top, .02); x += b.r * b.h + gap; shelf.add(b.g); });
    const p = casts(new Mesh(new BoxGeometry(wide + .3, top, .62), [emberM, emberM, nightM, nightM, nightM, nightM])); p.position.y = top / 2; shelf.add(p); shelf.position.z = -1; last.g.add(shelf); }

  function write() {
    items.forEach((it) => {
      if (it.work || it === hero) return;
      const o = lettering(it.key === "intro" ? [T("wall.t1"), T("wall.t2")] : it.key === "end" ? [T("end.t1"), T("end.t2")] : [T("motion.t1")]);
      it.size = portrait ? 2 : 2.5; it.w = it.size; it.h = o.h * it.size;
      it.letters.forEach((l) => { it.g.remove(l.m); l.m.geometry.dispose(); });
      /* the lower line lands first, then the one that stands on it */
      it.letters = o.glyphs.map((g, n) => {
        const m = casts(new Mesh(extrude(g.solids, it.size, .27, .008), [inkM, emberM])); it.g.add(m);
        return { m, x: g.x * it.size, y: g.y * it.size, full: 0, late: (o.rows - 1 - g.row) * .3 + (g.x + .5) * .55 + (n * .618 % 1) * .06, side: n % 2 ? 1 : -1, hop: 9, u: g.x + .5 };
      });
      it.touch.scale.set(it.w, it.h, 1); it.touch.position.y = it.h / 2;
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
        const r = room(it), small = A < 1.05 || (W <= 900 && A < 1.35);
        if (it === hero) {
          const s = small ? Math.min(r.h * .56, r.w * .4) : .4;
          it.view = { x: 0, y: DAIS + it.h * .47, z, d: NEAR * it.h / s, yaw: 0, pitch: -.24, sx: small ? 0 : .17 * A, sy: small ? r.y + .03 : .1, air: 4 };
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
  const cam = new Vector3(), was = new Vector3(), v3 = new Vector3();
  let time = 0;
  /* from one view to the next: a walk between neighbours, over what is in the way; a flight when it is far */
  function look(v) {
    const a = items[v.a], b = items[v.b], e = v.e, o = {}, arc = Math.sin(Math.PI * clamp(e));
    VIEW.forEach((k) => { o[k] = mix(a.view[k], b.view[k], k === "air" && a === hero ? smooth(0, .3, e) : e); });
    const far = Math.abs(a.view.z - b.view.z), over = v.b - v.a > 1 ? clamp(far * .16, .9, 2.6) : !a.work ? a === hero ? 1.5 : 1.05 : b.work ? .1 : .3;
    const yaw = o.yaw - around.x * .16, pitch = Math.min(-.02, o.pitch + around.y * .07) - arc * over * .16;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const f = [-sy * cp, sp, -cy * cp], r = [cy, 0, -sy], u = [sy * sp, cp, cy * sp], k = o.d / NEAR;
    cam.set(o.x - f[0] * o.d - r[0] * o.sx * k - u[0] * o.sy * k, o.y - f[1] * o.d - r[1] * o.sx * k - u[1] * o.sy * k + arc * over, o.z - f[2] * o.d - r[2] * o.sx * k - u[2] * o.sy * k);
    cam.y = Math.max(.12, cam.y);
    camera.position.copy(cam); camera.rotation.set(pitch, yaw, 0, "YXZ");
    return o;
  }

  /* ---------- the animations ---------- */
  let kick = 0, turns = 0, nextTurn = 5.2, spin = 9;
  /* the mark: its slices fall into place, then now and then spin round one after the other. Leaving, it opens up */
  function moveMark(dt, away) {
    const T0 = hero.tin;
    if (reduced) { cuts.forEach((m) => { m.position.y = m.userData.y; m.rotation.y = 0; }); mark.rotation.y = -.4; return; }
    if ((nextTurn -= dt) < 0 && away < .02) { spin = 0; turns++; nextTurn = 7; }
    spin += dt;
    mark.rotation.y = -.42 + .24 * Math.sin(time * .45) + around.x * .3;
    cuts.forEach((m, k) => {
      const fall = clamp((T0 - k * .13) / .85), up = turns % 2 ? CUTS - 1 - k : k, s = easeIO((spin - up * .11) / 1.5), dir = turns % 2 ? -1 : 1;
      m.visible = T0 > k * .13;
      m.position.y = m.userData.y + (1 - drop(fall)) * 2.4 + away * k * .16;
      m.rotation.y = dir * TAU * s + (1 - easeOut(fall)) * 3.4 * (k % 2 ? 1 : -1) + away * (k - CUTS / 2) * .55;
    });
  }
  /* a title: letters fall, bounce, settle; now and then a wave runs through them; behind you they are knocked over */
  function moveTitle(it, dt, pos) {
    const on = pos > it.i - .9, gone = pos > it.i + .05;
    it.tin = clamp(it.tin + (on ? dt : -dt * 2.4), 0, 9); it.tout = clamp(it.tout + (gone ? dt : -dt * 1.8), 0, 2.4);
    if (reduced) { it.letters.forEach((l) => { l.m.visible = on; l.m.position.set(l.x, l.y, 0); }); return; }
    if (it.tin < 2.6 || it.tout > 0) it.wave = 0; else it.wave = (it.wave || 0) + dt;
    const w = (it.wave || 0) % 5.5;
    it.letters.forEach((l) => {
      const q = clamp((it.tin - l.late) / .95), h = 1 - drop(q), t = clamp((it.tout - (1 - l.u) * .35) / .7), a = (t < .72 ? Math.pow(t / .72, 2) : 1 - .06 * Math.sin((t - .72) / .28 * Math.PI)) * Math.PI / 2;
      const late = w - .6 - l.u * .7; if (it.wave > 0 && late > 0 && late < .06 && l.hop > 1) { l.hop = 0; l.full = 0; }
      l.hop += dt / .8; const j = clamp(l.hop), jump = 4 * j * (1 - j);
      l.m.visible = q > 0;
      l.m.position.set(l.x, l.y * Math.cos(a) + h * 3 + jump * (l.full ? .2 : .11) + Math.sin(a) * .13, -l.y * Math.sin(a) + .13 * (1 - Math.cos(a)));
      l.m.rotation.set(-a + h * .5 * l.side, (l.full ? TAU * easeIO(j) : .5 * Math.sin(TAU * j)) * l.side + h * 1.2 * l.side, h * .5 * l.side);
    });
  }
  /* a board swings up when you come near, a little too far, and settles */
  function moveBoard(it, dt, pos) {
    const want = pos > it.i - 1.7 ? 1 : 0;
    if (reduced) { it.up = 1; it.vel = 0; } else for (let t = Math.min(dt, .1); t > 0; t -= 1 / 90) { const s = Math.min(t, 1 / 90); it.vel += ((want - it.up) * 46 - it.vel * 6.4) * s; it.up += it.vel * s; if (it.up < 0) { it.up = 0; it.vel *= -.25; } }
    stand(it.b, it.up);
  }
  /* the other version is on the other side: the board turns round, with a small jump. Its hidden face is then ready for the next one */
  function vary(it, on, dt) {
    const n = it.slots.length;
    if (!reduced && (on || it.flip < 1)) {
      if (!it.next) it.next = time + 2.6;
      if (it.flip >= 1 && time > it.next && it.slots[(it.cur + 1) % n].t !== blank) { it.flip = 0; it.from = it.turned; }
      if (it.flip < 1 && (it.flip += dt / 1.5) >= 1) { it.flip = 1; it.turned = it.from + Math.PI; it.face ^= 1; it.cur = (it.cur + 1) % n; it.next = time + 3.4; sharpen(it); }
    } else it.next = 0;
    const t = clamp(it.flip);
    it.b.turn.rotation.y = it.flip < 1 ? it.from + Math.PI * easeIO(t) : it.turned % TAU;
    it.b.turn.position.y = it.flip < 1 ? .1 * Math.sin(Math.PI * t) : 0;
    show(it.b.sides[it.face], it.slots[it.cur].t); show(it.b.sides[it.face ^ 1], it.slots[(it.cur + 1) % n].t);
    it.copies.forEach((c) => { show(c.sides[0], it.slots[0].t); show(c.sides[1], it.slots[1 % n].t); });
  }
  /* the small ones, on the turntable and on the plinth: up one after the other, then each turns round in its turn */
  function moveCopies(list, t, beat) {
    list.forEach((c, k) => {
      const u = clamp((t - k * .12) / .9), s = reduced ? 1 : u >= 1 ? 1 : 1 - Math.pow(1 - u, 2.2) * Math.cos(u * 7.2);
      stand(c, Math.max(0, s));
      const P = list.length * beat, q = Math.max(0, t - 2.4 - k * beat) / P, f = reduced ? 0 : easeIO((q % 1) * P / 1.3);
      c.turn.rotation.y = Math.PI * ((Math.floor(q) + (t > 2.4 + k * beat ? f : 0)) % 2);
      c.turn.position.y = c.it.hot * .06 + (f > 0 && f < 1 && t > 2.4 + k * beat ? .07 * Math.sin(Math.PI * f) : 0);
    });
  }

  /* ---------- frame ---------- */
  const ray = new Raycaster(), ndc = new Vector2(), things = [...items.map((it) => it.work ? it.b.body : it.touch), ...pieces.flatMap((it) => it.copies.map((c) => c.body))];
  const far = { A: new Color(), B: new Color() }, dusk = new Color(EMBER).multiplyScalar(.036).add(void_);
  let busy = 0, view = { a: 0, b: 1, e: 0 }, segA = -1, segB = -1, hot = null, speed = 0, lit = -1, drawn = false, moving = true;
  const front = () => items[view.e < .5 ? view.a : view.b];
  const under = (cx, cy) => {
    ndc.set(cx / W * 2 - 1, 1 - cy / H * 2); camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera); ray.far = fog.far - .8;
    return ray.intersectObjects(things, false)[0];
  };
  /* the room upside down, into a texture: what the floor mirrors. Then the room */
  function paint() {
    root.scale.y = -1; back.visible = ground.visible = false;
    gl.setRenderTarget(mirror); gl.setClearColor(0x000000, 0); gl.clear();
    const shadows = gl.shadowMap.needsUpdate; gl.shadowMap.needsUpdate = false;
    if (level < 3) gl.render(scene, camera);
    root.scale.y = 1; back.visible = ground.visible = true; gl.shadowMap.needsUpdate = shadows;
    gl.setRenderTarget(null); gl.clear(); gl.render(scene, camera);
  }

  const R = {
    /* v: { a, b, e } = between which stops, and how far */
    frame(dt, v, mouse, ready) {
      const t0 = performance.now();
      time += reduced ? 0 : dt;
      view = v.b < v.a ? { a: v.b, b: v.a, e: 1 - v.e } : v;        /* going back is the same road, the other way */
      if (reduced) view = { ...view, e: view.e < .5 ? 0 : 1 };
      const a = items[view.a], b = items[view.b], e = view.e, pos = mix(view.a, view.b, e);
      if (segA !== view.a || segB !== view.b) { segA = view.a; segB = view.b; sharpen(a); sharpen(b); }
      busy = Math.sin(Math.PI * clamp(e));
      const drift = fine || reduced ? 0 : 1;                        /* no mouse: a slow sway of its own */
      around.x = reduced ? 0 : drift ? .5 * Math.sin(time * .45) : mouse.x; around.y = reduced ? 0 : drift ? .3 * Math.cos(time * .37) : mouse.y;
      const o = look(view), warm = 1 - mix(a.work ? 1 : 0, b.work ? 1 : 0, smooth(.25, .75, e));
      if (ready || reduced) hero.tin += dt;
      kick *= Math.exp(-dt * 1.5);

      table.rotation.y = reduced ? -.35 : -.35 + time * .13 + (table.userData.k = (table.userData.k || 0) + kick * dt * 4.5);
      moveMark(dt, view.a === 0 ? smooth(0, .75, e) : 0);
      moveCopies(ring, reduced ? 9 : hero.tin - .7, 1.5); moveCopies(row, reduced ? 9 : last.tin - .9, 1.1);
      items.forEach((it) => { if (!it.work && it !== hero) moveTitle(it, dt, pos); });
      moving = busy > .001 || !a.work;
      pieces.forEach((it) => {
        it.hot += ((hot === it && it !== front() ? 1 : 0) - it.hot) * (1 - Math.exp(-dt * 8));
        moveBoard(it, dt, pos); vary(it, it === front() && busy < .1 && it.up > .98, dt);
        it.b.g.rotation.y = it.ry * (1 - .5 * it.hot);
        if (it.flip < 1 || it.hot > .002 || Math.abs(it.vel) > .002) moving = true;
      });
      fog.near = o.d + 2.2; fog.far = o.d + o.air;
      items.forEach((it) => { it.g.visible = it.g.position.z < cam.z + 2.2 && cam.z - it.g.position.z < fog.far + .1; });       /* only what is near is drawn */

      key.target.position.set(o.x * .5, 0, o.z - .6); key.position.set(o.x * .5 - 3.6, 5.6, o.z + 5.2);
      rim.target.position.copy(key.target.position); rim.position.set(o.x * .5 + 4.4, 2.6, o.z - 4.2);
      bg.uTime.value = time % 3600; bg.uE.value = smooth(.15, .85, e); bg.uPan.value.set(around.x, around.y).multiplyScalar(-.018);
      [[a, "A"], [b, "B"]].forEach(([it, k]) => {
        const s = it.work && it.slots[it.cur], n = it.work && it.slots[(it.cur + 1) % it.slots.length], f = it.work && it.flip < 1 ? smooth(.25, .85, it.flip) : 0;
        bg["uG" + k].value = s ? s.amb : blank; bg["uK" + k].value.set(s ? s.gain : 0, s ? 0 : 1); bg["uH" + k].value = n ? n.amb : blank; bg["uF" + k].value.set(n ? n.gain : 0, f);
        far[k].copy(s ? s.tone : dusk); if (f) far[k].lerp(n.tone, f);
      });
      fog.color.lerpColors(far.A, far.B, bg.uE.value);
      fl.uAt.value.set(o.x, o.z - .1); fl.uPool.value = o.d * .95; fl.uLit.value.setRGB(mix(.03, .07, warm), mix(.03, .013, warm), mix(.032, .007, warm)); fl.uShine.value = mix(.3, .42, warm);

      speed = was.distanceTo(cam); was.copy(cam);
      if (moving || lit !== pos) gl.shadowMap.needsUpdate = true;       /* standing in front of a work, the shadows can stay as they are */
      lit = pos; drawn = true; paint();

      /* adapt */
      perf.acc += Math.max(dt, (performance.now() - t0) / 1000); perf.n++;
      if (perf.acc > 1.5) {
        perf.slow = perf.acc / perf.n > 1 / 42 ? perf.slow + 1 : 0; perf.acc = perf.n = 0;
        if (perf.slow >= 2 && level < LEVELS.length - 1 && busy < .02) {
          level++; perf.slow = 0;
          if (key.shadow.mapSize.x > 1024) { key.shadow.mapSize.setScalar(1024); key.shadow.radius = 3; ["map", "mapPass"].forEach((k) => { if (key.shadow[k]) { key.shadow[k].dispose(); key.shadow[k] = null; } }); }
          R.resize();
        }
      }
    },
    /* does anything move on its own right now? */
    get calm() { return fine && busy < .01 && !!front().work && !moving && speed < .0015; },
    /* what is under a point of the screen: a work, wherever it stands, or the title */
    hit(cx, cy) {
      hot = null;
      if (busy > .3) return null;
      const h = under(cx, cy), it = h && h.object.userData.it;
      if (!it) return null;
      if (it.work) { hot = it; return { key: it.key, x: cx, y: cy, work: it.work }; }
      if (it !== front()) return null;
      /* a letter jumps when the mouse passes over it */
      if (fine && !reduced && it.tin > 2) { v3.copy(h.point).sub(it.g.position); const l = it.letters.reduce((m, l) => { const d = Math.hypot(l.x - v3.x, (l.y + .15 - v3.y) * .8); return !m || d < m.d ? { l, d } : m; }, null); if (l && l.l.hop > 1.6 && l.l !== it.over) { l.l.hop = 0; l.l.full = 1; } it.over = l && l.l; }
      return { key: it.key, x: cx, y: cy, work: null };
    },
    point(on) { if (!on) hot = null; },
    /* a click on the mark or on a title */
    shock() { if (reduced) return; const f = front(); if (f === hero) { kick = 1; if (spin > 1.6) { spin = 0; turns++; nextTurn = 7; } } else if (f.letters) f.letters.forEach((l) => { if (l.hop > 1) { l.hop = -l.u * .8; l.full = 1; } }); },
    redraw() { write(); layout(); },
    resize() {
      const p = portrait; W = innerWidth; H = innerHeight; A = W / H; portrait = A < 1; dpr = Math.min(devicePixelRatio || 1, LEVELS[level]);
      camera.aspect = A; camera.updateProjectionMatrix(); gl.setPixelRatio(dpr); gl.setSize(W, H, false);
      const k = dpr * (fine ? .6 : .45); mirror.setSize(Math.round(W * k), Math.round(H * k)); fl.uRes.value.set(Math.round(W * dpr), Math.round(H * dpr)); fl.uBlur.value = dpr; bg.uAsp.value = A;
      if (p !== portrait) write();
      layout();
      if (drawn) { look(view); gl.shadowMap.needsUpdate = true; paint(); }      /* a new size wipes the canvas: never leave it empty */
    }
  };
  write(); R.resize();
  return R;
}

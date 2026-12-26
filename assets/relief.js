/* NOBODYHATERR® — the relief.
   There is no place here, only one object: a few thousand square columns floating in the void.
   Seen from the front and level, their tops ARE the artwork, sharp to the pixel. Raised, they are
   the mark, the titles, the living motion pieces and the closing question.
   Between two pieces the object is a trivision billboard: it splits into upright slats that turn
   one after the other, and the next piece is printed on their back. Behind it, the same artwork,
   huge and out of focus, lights the scene.

   Every stop is a "plate" (a texture + a grid of cells). All plates use the same columns; each column
   knows its cell in every plate, so going from A to B is only ever a matter of mixing two attributes. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Mesh, InstancedBufferGeometry, InstancedBufferAttribute, BoxGeometry, PlaneGeometry,
  ShaderMaterial, TextureLoader, CanvasTexture, SRGBColorSpace, NoColorSpace, LinearFilter, LinearMipmapLinearFilter,
  Vector2, Vector3, Vector4, Color
} from "./vendor/three.min.js";

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const RAD = Math.PI / 180;

const FOV = 32;
const SLATS = 14;                         /* blades of the billboard */
const STRAYS = 260;                       /* cubes that never settle */
const EMBER = new Color(0xff6a3d);
const ART = 0, RAISED = .75, MOTION = 1, GLYPH = 2;   /* RAISED: a still picture, part of which stands up and trembles */

const MARK = "M0 0H278V70A72 72 0 0 0 350 142H420V420H208A72 72 0 0 0 136 492V562H0V425H68.5A73.5 73.5 0 0 0 68.5 278H0Z M136 136H210A74 74 0 0 1 284 210V283H210A74 74 0 0 1 136 209Z";
const UI = "-apple-system, BlinkMacSystemFont, \"Segoe UI\", Helvetica, Arial, sans-serif";

/* ================================================================ shaders */
const COMMON = `
  uniform sampler2D uA, uB, uA2, uB2;
  uniform sampler2D uMA, uMB;     /* what stands up on a raised picture */
  uniform vec4 uGA, uGB;          /* plate: width, height, columns, rows */
  uniform vec4 uPA, uPB;          /* kind, inverted, mip of one cell, relief amplitude */
  uniform vec2 uRA, uRB;          /* variation ripple: radius, 0..1 strength */
  uniform vec2 uUp, uInk;         /* lettering of A and B: how far it has risen, how white it is */
  uniform vec2 uLit;              /* how much light and shade A and B receive (0 = the flat, true image) */
  uniform float uTime;
`;
const VS = `
  ${COMMON}
  attribute vec4 iA, iB, iR;      /* cell centre in plate A and B (uv), state (0 hidden, 1 cell, 2 stray); four randoms */
  uniform float uE, uMode, uQ, uDir, uStray, uRise;   /* turn progress; 0 slats, 1 stay in place; size morph; way round; loose cubes */
  uniform vec3 uMouse;            /* x, y, strength */
  uniform vec4 uShock;            /* x, y, age, strength */
  varying vec2 vUv;
  varying vec3 vPx;
  varying vec4 vS;                /* top?, height above the neighbour, sun, is B */
  varying vec3 vK;                /* lit, kind, glyph mask */
  varying vec2 vQ;
  varying float vSwap, vHot;
  varying vec2 vTurn;             /* facing, glint */

  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }

  vec3 texel(bool b, vec2 uv, float lod){
    vec4 G = b ? uGB : uGA; vec2 R = b ? uRB : uRA;
    bool v = R.y > 0. && length((uv - .5) * G.xy) < R.x;
    if (b) return v ? textureLod(uB2, uv, lod).rgb : textureLod(uB, uv, lod).rgb;
    return v ? textureLod(uA2, uv, lod).rgb : textureLod(uA, uv, lod).rgb;
  }
  /* height of a cell, 0..1 */
  float H(bool b, vec2 uv, float lodUp){
    vec4 P = b ? uPB : uPA; vec4 G = b ? uGB : uGA;
    if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return -.4;
    vec3 c = texel(b, uv, P.z + lodUp);
    float r = hash(floor(uv * G.zw) + 3.7);
    if (P.x > 1.5) {                                  /* lettering: a slow black swell, the glyphs stand out of it */
      vec2 q = (uv - .5) * G.xy;
      float sea = .5 + .5 * sin(q.x * 1.3 + uTime * .7 + 2.6 * noise(q * .8 + uTime * .12));
      sea = .05 + .16 * sea * sea + .11 * r * r;
      return mix(sea, .92 + .08 * noise(q * 1.5 - uTime * .25), smoothstep(.3, .7, c.r) * uRise * (b ? uUp.y : uUp.x));
    }
    float l = pow(dot(c, vec3(.2126, .7152, .0722)), .45);
    if (P.x > .6 && P.x < .9) {                       /* raised: only what the mask marks, trembling like the particles */
      float m = b ? textureLod(uMB, uv, 0.).r : textureLod(uMA, uv, 0.).r;
      float beat = pow(.5 + .5 * sin(uTime * 4.4), 3.);
      float band = noise(vec2(floor(uv.x * 24.) * 1.7, uTime * 2.6));
      float calm = 1. - .65 * smoothstep(.65, .9, m);   /* the figure trembles less than its halo, so it stays readable */
      return m * (.56 + calm * (.26 * l + .24 * band + .3 * beat * noise(uv * 9. + uTime) + .1 * r - .3));
    }
    if (P.y > .5) l = 1. - l;
    l = smoothstep(.08, .95, l);
    if (P.x > .5) {                                   /* motion: a signal runs through it */
      float x = floor(uv.x * 24.);
      float beat = pow(.5 + .5 * sin(uTime * 4.4), 3.);
      float band = noise(vec2(x * 1.7, uTime * 2.6));
      l *= .35 + .55 * band + .4 * beat * noise(uv * 9. + uTime);
      return l + .05 * r;
    }
    return l * (.86 + .14 * r) + .05 * r;
  }

  mat3 rot(vec3 a, float t){ float s = sin(t), c = cos(t), o = 1. - c;
    return mat3(o*a.x*a.x+c, o*a.x*a.y+a.z*s, o*a.z*a.x-a.y*s, o*a.x*a.y-a.z*s, o*a.y*a.y+c, o*a.y*a.z+a.x*s, o*a.z*a.x+a.y*s, o*a.y*a.z-a.x*s, o*a.z*a.z+c); }

  /* how far a slat has turned, 0..1: they start one after the other, and each one eases in and out */
  float turnOf(float slat){
    float o = slat / ${(SLATS - 1).toFixed(1)}; if (uDir < 0.) o = 1. - o;
    float t = clamp(uE * 2. - o, 0., 1.);
    return t * t * t * (t * (t * 6. - 15.) + 10.);
  }

  void main(){
    float slA = floor(iA.x * ${SLATS}.), slB = floor(iB.x * ${SLATS}.);
    float tA = turnOf(slA), tB = turnOf(slB);
    bool stray = iA.z > 1.5, inPlace = uMode > .5;
    bool b = inPlace || stray ? uE > .5 : tA >= .5;                         /* edge-on, the front gives way to the back */
    vec4 I = b ? iB : iA, G = b ? uGB : uGA, P = b ? uPB : uPA;
    if (stray) I.xy = mix(iA.xy, iB.xy, uQ);
    vec2 S = mix(uGA.xy, uGB.xy, uQ);                                       /* the board changes format as it turns */
    float angle = inPlace || stray ? 0. : (b ? tB - 1. : tA) * 3.14159265 * uDir;
    float moving = inPlace || uE <= 0. || uE >= 1. ? 0. : 1.;
    vec2 xy = (I.xy - .5) * S, cell = S / G.zw;
    float lit = b ? uLit.y : uLit.x;
    vec2 uv = stray ? fract(I.xy) : I.xy;

    /* relief */
    float amp = P.w, h = H(b, uv, 0.) * amp;
    vec2 dm = xy - uMouse.xy;
    float bump = uMouse.z * exp(-dot(dm, dm) * 2.6) * (.55 + .45 * hash(I.xy * 91.));
    float ds = distance(xy, uShock.xy) - uShock.z * 4.2;
    bump += uShock.w * exp(-ds * ds * 7.) * (.6 + .8 * iR.y);
    vec2 R = b ? uRB : uRA;
    float dr = length(xy) - R.x;
    bump += R.y * .34 * exp(-dr * dr * 16.) * (.5 + iR.y);
    bump *= 1. - moving;
    h += bump;
    float pushed = smoothstep(.01, .16, bump);                       /* a pushed pixel catches the light even on a level plate */
    bool raised = P.x > .6 && P.x < .9;
    if (raised) lit *= .8 * smoothstep(.015, .07, h);                /* what stays flat stays the true picture */
    float litL = max(lit, pushed);
    float roots = raised ? .1 : .1 + (.12 + .75 * iR.y * iR.y * iR.y) * lit;

    /* the column */
    float side = min(cell.x, cell.y);
    vec2 cs = cell * mix(1.003, .955, litL);
    float vis = stray ? uStray : min(I.z, 1.);
    if (b && !inPlace && !stray && tB < .5) vis = 0.;                       /* its slat on the back is not round yet */
    float up = step(.5, normal.z);
    if (P.x > 1.5 && !stray) {                                              /* lettering floats on a ragged raft */
      vec2 e = abs(I.xy - .5) * 2.;
      float d = length(pow(e, vec2(2.6))) + (noise(I.xy * G.xy * 2.2) - .5) * .5 + (iR.y - .5) * .24;
      vis *= 1. - smoothstep(.62, .8, d);
    }
    float zt = h, zb = -roots;
    if (stray) { zt = side * .5; zb = -zt; cs = vec2(side); vis *= .5 + iR.y; }
    vec2 nuv = uv + normal.xy / G.zw;
    bool inner = nuv.x > 0. && nuv.y > 0. && nuv.x < 1. && nuv.y < 1.;
    /* level: no sides between neighbours, so no seams; only the blades of the billboard show their edges as they turn */
    if (moving > .5) inner = inner && normal.z > -.5 && floor(nuv.x * ${SLATS}.) == floor(uv.x * ${SLATS}.);
    bool tucked = up < .5 && inner && !stray && litL < .002;
    vec3 L = vec3(position.xy * cs * vis, mix(zb, zt, position.z + .5));
    if (stray) L.z *= vis;
    vec3 W, N = normal;
    if (stray) {
      mat3 M = rot(normalize(vec3(iR.xy - .5, iR.z - .4) + 1e-3), uTime * (iR.y - .5) * .9 + iR.x * 6.);
      N = M * normal; L = M * L;
      W = vec3(xy, 0.) + vec3(sin(uTime * .23 + iR.x * 40.) * .16, cos(uTime * .19 + iR.w * 40.) * .16, (iR.w - .45) * 3.4);
      W += L;
    } else {
      W = vec3(xy, 0.) + L;
      if (angle != 0.) {                                                    /* turn about the upright axis of its slat */
        float c = cos(angle), s = sin(angle), ax = (((b ? slB : slA) + .5) / ${SLATS}. - .5) * S.x;
        vec2 r = vec2(W.x - ax, W.z + .05);
        W.x = ax + c * r.x + s * r.y; W.z = -.05 - s * r.x + c * r.y;
        N = vec3(c * normal.x + s * normal.z, normal.y, -s * normal.x + c * normal.z);
      }
    }
    /* a turning blade darkens as it leaves you, and catches one glint of light on the way */
    vec3 tn = vec3(sin(angle), 0., cos(angle));
    vTurn = stray ? vec2(1., 0.) : vec2(max(tn.z, 0.), pow(max(dot(tn, normalize(vec3(.42 * uDir * (b ? -1. : 1.), 0., 1.))), 0.), 160.) * moving * smoothstep(.02, .25, abs(angle)));

    /* light: one low sun with real cast shadows (marched through the relief), and contact shade */
    vec3 sun = normalize(vec3(-.62, .42, .5));
    float sh = 1.;
    if (lit > .01 && !stray) {
      for (int i = 1; i <= 5; i++) {
        float t = float(i) * float(i) * .035 + .03;
        vec2 q = uv + sun.xy * t / G.xy;
        float over = H(b, q, .5) * amp - (h + sun.z * t);
        sh = min(sh, 1. - smoothstep(0., .1, over));
      }
      float wide = H(b, uv, 2.6) * amp;
      sh *= 1. - .55 * smoothstep(0., .45, wide - h);
    }
    float nb = up > .5 ? h : H(b, uv + normal.xy / G.zw, 0.) * amp;
    vS = vec4(up, stray ? 1. : L.z - nb, sh * max(0., up > .5 ? 1. : dot(N, sun) * 1.35), b ? 1. : 0.);
    vPx = P.x > 1.5 ? vec3(0.) : texel(b, uv, P.z);
    if (P.x < 1.5) vS.z *= mix(1., .5 + .75 * hash(I.xy * 77.), pushed * (1. - lit));
    vK = vec3(litL, P.x, P.x > 1.5 ? smoothstep(.3, .7, texel(b, uv, P.z).r) * (stray ? 0. : 1.) * (b ? uInk.y : uInk.x) : 0.);
    /* embers only glow around the glyphs */
    vHot = P.x > 1.5 && !stray ? (.04 + 1.5 * pow(texel(b, uv, P.z + 3.2).r, 1.3) + .7 * texel(b, uv, P.z + 4.6).r) * uRise * (b ? uUp.y : uUp.x) * (.8 + .35 * noise(xy * 1.4 + uTime * .3)) : 0.;
    vUv = uv + position.xy / G.zw * (stray ? 0. : 1.);
    vQ = up > .5 ? position.xy : vec2(0.);
    vSwap = stray ? 1. : 0.;
    gl_Position = projectionMatrix * viewMatrix * vec4(W, 1.);
    if (vis < .02 || tucked) gl_Position = vec4(2., 2., 2., 1.);
  }`;
const FS = `
  ${COMMON}
  uniform vec3 uTint, uVoid; uniform float uDim;
  varying vec2 vUv; varying vec3 vPx; varying vec4 vS; varying vec3 vK; varying vec2 vQ; varying float vSwap, vHot;
  varying vec2 vTurn;             /* facing, glint */
  const vec3 EMBER = vec3(1., .145, .045);
  void main(){
    vec2 dx = dFdx(vUv), dy = dFdy(vUv);
    bool b = vS.w > .5, top = vS.x > .5;
    vec4 G = b ? uGB : uGA; vec2 R = b ? uRB : uRA;
    vec2 pc = (floor(vUv * G.zw) + .5) / G.zw;
    bool v = R.y > 0. && length((pc - .5) * G.xy) < R.x;
    vec3 c = vPx;
    if (top && vSwap < .5) {
      vec2 u = clamp(vUv, .0005, .9995);
      if (b) c = v ? textureGrad(uB2, u, dx, dy).rgb : textureGrad(uB, u, dx, dy).rgb;
      else c = v ? textureGrad(uA2, u, dx, dy).rgb : textureGrad(uA, u, dx, dy).rgb;
    }
    float lit = vK.x;
    vec3 o;
    if (vK.y > 1.5) {                                   /* lettering: black field, lit from under by embers */
      float g = vK.z;
      vec3 ink = mix(vec3(.012), vec3(.86, .85, .83), g);
      float deep = exp(-max(vS.y, 0.) * mix(7., 3.2, g));
      if (top) {
        o = ink * (.16 + .95 * vS.z);
        o += EMBER * (1. - g) * .05 * vHot * vHot;
      } else {
        o = mix(vec3(.02), vec3(.13, .115, .11), g) * (.25 + 1.3 * vS.z);
        o += EMBER * deep * mix(.42 * vHot * vHot, .9, g);
      }
    } else if (top) {
      o = c * mix(1., .2 + .9 * vS.z, lit);
    } else {
      float ao = smoothstep(-.02, .5, vS.y);
      vec3 s = vPx + .012;
      o = s * (.07 + .62 * vS.z + .16 * ao) * mix(.35, 1., ao);
      o += uTint * .03 * ao;
    }
    /* a hairline of light on the edges of the raised tops */
    float ed = max(abs(vQ.x), abs(vQ.y));
    if (top) o += (o * .5 + .006) * smoothstep(.4, .5, ed) * lit;
    if (vK.y > .9 && vK.y < 1.5) o *= 1.25;             /* screens emit */
    else if (vK.y > .6 && vK.y < .9) o *= 1. + .2 * lit;
    if (top) o = o * mix(.1, 1., vTurn.x) + (o * .7 + .025) * vTurn.y;
    o *= uDim;
    gl_FragColor = vec4(o, 1.);
    #include <colorspace_fragment>
  }`;
/* behind everything. For the lettering: the void, warmed by embers. For a piece: the piece itself, many times
   larger and out of focus, with the shadow of the board on it. */
const BG_VS = `varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 1., 1.); }`;
const BG_FS = `
  varying vec2 vP; uniform vec3 uTA, uTB, uVoid; uniform float uAsp, uGlow, uTime, uSweep, uDir, uAr; uniform vec2 uPan;
  uniform sampler2D uBA, uBB; uniform vec2 uBK, uBL; uniform vec4 uSh;
  /* a small image stretched over the whole screen: cubic B-spline, so no texel ever shows */
  vec3 soft(sampler2D t, vec2 uv){
    vec2 p = uv * 64. - .5, i = floor(p), f = p - i, g = 1. - f;
    vec2 w0 = g*g*g / 6., w1 = (4. - 6.*f*f + 3.*f*f*f) / 6., w3 = f*f*f / 6., w2 = 1. - w0 - w1 - w3;
    vec2 a = w0 + w1, b = w2 + w3, u = (i - .5 + w1 / a) / 64., v = (i + 1.5 + w3 / b) / 64.;
    return (texture2D(t, vec2(u.x, u.y)).rgb * a.x + texture2D(t, vec2(v.x, u.y)).rgb * b.x) * a.y
         + (texture2D(t, vec2(u.x, v.y)).rgb * a.x + texture2D(t, vec2(v.x, v.y)).rgb * b.x) * b.y;
  }
  vec3 scene(sampler2D t, vec3 tint, float amb, float gain){
    vec2 q = vec2(vP.x * uAsp, vP.y - .06);
    vec3 v = uVoid + tint * exp(-dot(q, q) * 1.5) * uGlow * .075;
    if (amb < .5) return v;
    vec2 uv = vP * vec2(min(uAr, 1.), min(1. / uAr, 1.)) * .4 + uPan;
    uv += .018 * vec2(sin(uv.y * 5. + uTime * .16), cos(uv.x * 6. - uTime * .13));
    vec3 c = soft(t, uv + .5) * gain;
    float l = dot(c, vec3(.2126, .7152, .0722));
    c = max(mix(vec3(l), c, 1.45), 0.);
    vec2 e = vP * vec2(.62, .72);
    c *= 1. - .85 * smoothstep(.05, .95, dot(e, e));                        /* the light falls off towards the edges */
    c *= mix(.35, 1., smoothstep(-1.3, 0., vP.y + .35 * vP.x));            /* and stays low behind the caption */
    return uVoid * .6 + c;
  }
  void main(){
    vec3 a = scene(uBA, uTA, uBK.x, uBL.x), b = scene(uBB, uTB, uBK.y, uBL.y);
    /* the new light follows the slats across */
    float k = smoothstep(0., 1., clamp(uSweep * 2.2 - (vP.x * uDir * .5 + .5) * 1.2, 0., 1.));
    vec3 c = mix(a, b, k);
    vec2 d = max(abs(vP - uSh.xy) - uSh.zw, 0.) * vec2(uAr, 1.);
    c *= 1. - .62 * exp(-dot(d, d) * 14.) * mix(uBK.x, uBK.y, k);
    float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb += n / 255.;
  }`;

/* ================================================================= relief */
export function createRelief(canvas, { stops, T, reduced, mobile, fine }) {
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, innerWidth / innerHeight, .04, 120);
  const N = stops.length;
  const void_ = new Color(0x09090a);
  const aniso = gl.capabilities.getMaxAnisotropy();

  /* Quality adapts to the machine: fewer, larger pixels and a lower resolution when frames come in late.
     It never steps back up, so it never oscillates. */
  const LEVELS = [{ n: 17000, dpr: 1.75 }, { n: 12000, dpr: 1.4 }, { n: 8000, dpr: 1.1 }, { n: 4800, dpr: .9 }];
  const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 8;
  let level = mobile || cores <= 4 || mem <= 4 ? 1 : 0;
  if ((mobile && cores <= 4) || mem <= 2) level = 2;
  const perf = { acc: 0, n: 0, slow: 0 };

  /* ---------- textures ---------- */
  const loader = new TextureLoader();
  const setup = (t, srgb) => {
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace; t.anisotropy = aniso;
    t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true;
    return t;
  };
  const blank = document.createElement("canvas"); blank.width = blank.height = 4;
  blank.getContext("2d").fillRect(0, 0, 4, 4);
  const blankTex = setup(new CanvasTexture(blank), true);

  /* average brightness (is this a dark or a light piece?) and its dominant colour */
  function analyse(img) {
    const c = document.createElement("canvas"); c.width = c.height = 24;
    const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, 24, 24);
    const d = x.getImageData(0, 0, 24, 24).data;
    let l = 0, r = 0, g = 0, b = 0, w = 1e-3;
    for (let i = 0; i < d.length; i += 4) {
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]), k = (mx - mn) * mx / 65025;
      l += (.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]) / 255;
      r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k; w += k;
    }
    const col = new Color(); col.setRGB(r / w / 255, g / w / 255, b / w / 255, SRGBColorSpace);
    return { inv: l / 576 > .5 ? 1 : 0, tint: col };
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
    x.putImageData(im, 0, 0);
    if (slot.amb && slot.amb !== blankTex) slot.amb.dispose();
    const t = slot.amb = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.minFilter = t.magFilter = LinearFilter; t.generateMipmaps = false;
    slot.gain = Math.min(1.1, .05 / (l / (n * n) + .02));  /* a white poster and a black one light the scene about as much */
  }
  const load = (url, slot, plate, i) => loader.load(url, (t) => {
    setup(t, true); slot.t = t; slot.w = t.image.width; slot.img = t.image;
    const a = analyse(t.image); slot.inv = a.inv; slot.tint = a.tint; ambience(t.image, slot);
    gl.initTexture(t);
  });

  /* ---------- plates ---------- */
  const plates = stops.map((s, i) => {
    const w = s.w, p = { i, key: s.key, work: w || null, slots: [], bg: null, cur: 0, next: 0, ripple: 0, rippling: false };
    if (w) {
      p.kind = w.d.raise ? RAISED : w.motion ? MOTION : ART;
      if (w.d.raise) loader.load(`assets/${w.d.raise}`, (t) => { p.mask = setup(t, false); gl.initTexture(t); });
      p.slots = w.tex.map(() => ({ t: blankTex, amb: blankTex, gain: 0, w: 720, inv: 0, tint: new Color(.1, .1, .1) }));
      w.tex.forEach((u, k) => load(u, p.slots[k], p, k));
      p.amp = p.lit = p.kind === ART ? 0 : .5;
    } else {
      p.kind = GLYPH;
      p.canvas = document.createElement("canvas");
      p.slots = [{ t: null, amb: blankTex, gain: 0, w: 1024, inv: 0, tint: EMBER.clone() }];
      p.amp = s.key === "hero" ? 1 : .62; p.lit = 1;
    }
    return p;
  });

  /* what the lettering plates say; the glyph is a height map */
  function draw(p) {
    const c = p.canvas, W = c.width, H = c.height, x = c.getContext("2d");
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = "#000"; x.fillRect(0, 0, W, H); x.fillStyle = "#fff";
    if (p.key === "hero") {
      const h = H * (portrait ? .5 : .66), k = h / 562;
      x.translate(W / 2 - 210 * k, H / 2 - h / 2); x.scale(k, k); x.fill(new Path2D(MARK), "evenodd");
      return;
    }
    const lines = p.key === "intro" ? [T("wall.t1"), T("wall.t2")] : p.key === "end" ? [T("end.t1"), T("end.t2")] : [T("motion.t1")];
    x.textBaseline = "alphabetic"; x.textAlign = "center";
    const font = (px) => { x.font = `800 ${px}px Archivo, ${UI}`; };
    font(100);
    const wide = Math.max(...lines.map((l) => x.measureText(l).width));
    const px = Math.min(100 * W * .8 / wide, H * .72 / lines.length); font(px);
    const lh = px * .92, y0 = H / 2 - lh * lines.length / 2 + px * .8;
    lines.forEach((l, i) => x.fillText(l, W / 2, y0 + i * lh));
  }

  let portrait = camera.aspect < 1;
  function sizePlates() {
    portrait = camera.aspect < 1;
    plates.forEach((p) => {
      if (p.work) {
        const [rw, rh] = p.work.ratio, r = rw / rh;
        p.h = p.work.motion ? 5.4 / r : r < .95 ? 4 : 3.6; p.w = p.h * r;
        return;
      }
      p.w = portrait ? 5.4 : 10.4; p.h = portrait ? (p.key === "hero" ? 7 : 3.9) : 5.8;
      p.canvas.width = 1024; p.canvas.height = Math.round(1024 * p.h / p.w);
      if (p.slots[0].t) p.slots[0].t.dispose();
      p.slots[0].t = setup(new CanvasTexture(p.canvas), false);
      draw(p);
    });
  }
  function redraw(only) { plates.forEach((p) => { if (p.canvas && (!only || p.key === only)) { draw(p); p.slots[0].t.needsUpdate = true; } }); }

  /* ---------- the columns ---------- */
  const U = {
    uA: { value: blankTex }, uB: { value: blankTex }, uA2: { value: blankTex }, uB2: { value: blankTex }, uMA: { value: blankTex }, uMB: { value: blankTex },
    uGA: { value: new Vector4(1, 1, 1, 1) }, uGB: { value: new Vector4(1, 1, 1, 1) },
    uPA: { value: new Vector4() }, uPB: { value: new Vector4() }, uRA: { value: new Vector2() }, uRB: { value: new Vector2() },
    uLit: { value: new Vector2() }, uTime: { value: 0 }, uE: { value: 0 }, uMode: { value: 0 }, uQ: { value: 0 }, uDir: { value: 1 }, uStray: { value: 1 }, uUp: { value: new Vector2(1, 1) }, uInk: { value: new Vector2(1, 1) }, uDim: { value: 1 }, uRise: { value: 0 },
    uMouse: { value: new Vector3() }, uShock: { value: new Vector4(0, 0, 9, 0) },
    uTint: { value: new Color() }, uVoid: { value: void_ }, uAsp: { value: 1 }, uGlow: { value: 1 },
    uTA: { value: new Color() }, uTB: { value: new Color() }, uBA: { value: blankTex }, uBB: { value: blankTex }, uBK: { value: new Vector2() }, uBL: { value: new Vector2() },
    uSh: { value: new Vector4(0, 0, 9, 9) }, uSweep: { value: 0 }, uAr: { value: 1 }, uPan: { value: new Vector2() }
  };
  const mat = new ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS });
  const bg = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ uniforms: U, vertexShader: BG_VS, fragmentShader: BG_FS, depthTest: false, depthWrite: false }));
  bg.frustumCulled = false; bg.renderOrder = -1; scene.add(bg);
  let mesh = null, seats = [];

  /* deal the same columns to every plate. From one plate to the next a column stays in the same region
     (sorted into columns by x, then into rows by y), so the swarm flows instead of scrambling. */
  function deal() {
    const n = LEVELS[level].n, total = n + STRAYS;
    const px = new Float32Array(n), py = new Float32Array(n), ids = Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < n; i++) { px[i] = Math.random(); py[i] = Math.random(); }
    seats = plates.map((p) => {
      p.cols = Math.round(Math.sqrt(n * p.w / p.h)); p.rows = Math.floor(n / p.cols);
      const a = new Float32Array(total * 4);
      ids.sort((i, j) => px[i] - px[j]);
      for (let c = 0; c <= p.cols; c++) {
        const col = ids.slice(c * p.rows, (c + 1) * p.rows).sort((i, j) => py[i] - py[j]);
        col.forEach((id, r) => {
          const on = c < p.cols, k = id * 4;
          a[k] = on ? (c + .5) / p.cols : Math.random(); a[k + 1] = on ? (r + .5) / p.rows : Math.random(); a[k + 2] = on ? 1 : 0;
          px[id] = a[k]; py[id] = a[k + 1];
        });
      }
      for (let i = n; i < total; i++) {                    /* strays drift around the plate, never over it */
        const k = i * 4, t = Math.random() * 6.283, d = .62 + Math.random() * Math.random() * .9;
        const m = Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t)));
        a[k] = .5 + Math.cos(t) / m * d; a[k + 1] = .5 + Math.sin(t) / m * d; a[k + 2] = 2;
      }
      return new InstancedBufferAttribute(a, 4);
    });
    const box = new BoxGeometry(1, 1, 1), g = new InstancedBufferGeometry();
    g.index = box.index; g.setAttribute("position", box.attributes.position); g.setAttribute("normal", box.attributes.normal);
    const r = new Float32Array(total * 4); for (let i = 0; i < r.length; i++) r[i] = Math.random();
    g.setAttribute("iR", new InstancedBufferAttribute(r, 4));
    g.setAttribute("iA", seats[0]); g.setAttribute("iB", seats[1]);
    g.instanceCount = total;
    if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
    mesh = new Mesh(g, mat); mesh.frustumCulled = false; scene.add(mesh);
    segA = segB = -1;
  }
  let segA = -1, segB = -1;

  /* ---------- camera ---------- */
  const fit = (w, h, fh, fw) => { const k = 2 * Math.tan(FOV * RAD / 2); return Math.max(h / (fh * k), w / (fw * k * camera.aspect)); };
  function layout() {
    plates.forEach((p) => {
      const c = p.cam = { t: new Vector3(), d: 10, th: 0, ph: 0 };
      if (p.key === "hero") { c.th = 44 * RAD; c.ph = -26 * RAD; c.d = portrait ? fit(4.9, 4.6, .62, .98) : fit(4.6, 4.2, .74, .7); c.t.set(portrait ? -.15 : -.1, portrait ? -.95 : -.62, .3); }
      else if (!p.work) { const end = p.key === "end"; c.th = 36 * RAD; c.ph = -13 * RAD; c.d = fit(p.w * .86, p.h * .6, .9, portrait ? .98 : .82) * (end ? 1.22 : 1); c.t.set(0, end ? (portrait ? -1.1 : -1.5) : portrait ? -.6 : -.55, 0); }     /* the question leaves room for its button */
      else { const wide = !portrait && p.kind !== MOTION && p.w > p.h * 1.5;                 /* a wide screen sits higher, clear of its caption */
        const lift = portrait ? .18 : .1; c.d = fit(p.w, p.h, portrait || wide ? .5 : .62, portrait ? .82 : .66); c.t.set(0, -p.h * (wide ? .17 : lift * (portrait ? 1 : .55)), 0); if (p.kind === MOTION) { c.th = 27 * RAD; c.ph = 17 * RAD; c.d *= portrait ? 1.04 : 1.14; }
        if (p.kind === RAISED) { c.th = 25 * RAD; c.ph = 9 * RAD; c.d *= 1.05; c.still = true; } }     /* tilted to show the relief, without swaying */
    });
  }
  const tgt = new Vector3(), dir = new Vector3(), up = new Vector3(), right = new Vector3(), F = new Vector3(), v3 = new Vector3();
  const m2 = new Vector2(), cursor = { p: new Vector2(9, 9), i: 0, on: false };
  let time = 0, rise = 0, busy = 0, view = { a: 0, b: 1, e: 0 }, shockAge = 9;

  function cast(cx, cy) {
    camera.updateMatrixWorld();
    v3.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1, .5).unproject(camera).sub(camera.position);
    const t = -camera.position.z / v3.z;
    if (!(t > 0) || t * v3.length() > 60) return null;
    return m2.set(camera.position.x + v3.x * t, camera.position.y + v3.y * t);
  }
  const front = () => plates[view.e < .5 ? view.a : view.b];
  const wobble = (p) => p.slots.length > 1 && !reduced;

  /* variations: a ripple crosses the plate and leaves the next one behind it */
  function vary(p, on, dt) {
    if (!wobble(p)) return;
    if (!on && !p.rippling) { p.next = 0; return; }
    if (!p.next) p.next = time + 2.2;
    const nx = (p.cur + 1) % p.slots.length;
    if (!p.rippling && time > p.next && p.slots[nx].t !== blankTex) { p.rippling = true; p.ripple = 0; }
    if (p.rippling) {
      p.ripple += dt / 1.7;
      if (p.ripple >= 1) { p.rippling = false; p.cur = nx; p.ripple = 0; p.next = time + 3; }
    }
  }
  function bind(p, side, k) {                     /* k: how much of its relief is up */
    const s = p.slots[p.cur], s2 = p.slots[(p.cur + 1) % p.slots.length];
    U["u" + side].value = s.t; U["u" + side + "2"].value = s2.t; U["uM" + side].value = p.mask || blankTex;
    U["uG" + side].value.set(p.w, p.h, p.cols, p.rows);
    U["uP" + side].value.set(p.kind, s.inv, Math.log2(Math.max(1, s.w / p.cols)), p.amp * k);
    U["uR" + side].value.set(p.rippling ? p.ripple * (Math.hypot(p.w, p.h) / 2 + .6) - .2 : 0, p.rippling ? Math.sin(Math.min(1, p.ripple * 1.15) * Math.PI) + .001 : 0);
    U["uT" + side].value.copy(s.tint); U["uB" + side].value = s.amb;
    const n = side === "A" ? "x" : "y";
    U.uBK.value[n] = p.kind === GLYPH ? 0 : 1; U.uBL.value[n] = s.gain; U.uLit.value[n] = p.lit * k;
  }

  /* where the board stands on screen, for the soft shadow it throws on the background */
  function shadow(w, h) {
    camera.updateMatrixWorld();
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (let i = 0; i < 4; i++) {
      v3.set((i & 1 ? .5 : -.5) * w, (i & 2 ? .5 : -.5) * h, 0).project(camera);
      x0 = Math.min(x0, v3.x); x1 = Math.max(x1, v3.x); y0 = Math.min(y0, v3.y); y1 = Math.max(y1, v3.y);
    }
    U.uSh.value.set((x0 + x1) / 2, (y0 + y1) / 2 - .07, (x1 - x0) / 2 * .94, (y1 - y0) / 2 * .94);
  }

  const R = {
    /* v: { a, b, e } = between which plates, and how far */
    frame(dt, v, mouse, ready) {
      const t0 = performance.now();
      time += dt; view = v;
      const A = plates[v.a], B = plates[v.b], e = v.e;
      if (segA !== v.a || segB !== v.b) {
        segA = v.a; segB = v.b;
        mesh.geometry.setAttribute("iA", seats[v.a]); mesh.geometry.setAttribute("iB", seats[v.b]);
      }
      busy = Math.sin(Math.PI * clamp(e));
      rise += ((ready ? 1 : 0) - rise) * (reduced ? 1 : 1 - Math.exp(-dt * 1.7));
      /* two titles: one sinks into the black field, the other comes up. Otherwise whatever stands lies down
         first, the level board turns its slats, and what has to stand gets up again. */
      const stay = A.kind === GLYPH && B.kind === GLYPH;
      const lo = stay || !A.amp ? 0 : .32, hi = stay || !B.amp ? 1 : .68;
      const kA = lo ? 1 - smooth(0, lo, e) : 1, kB = hi < 1 ? smooth(hi, 1, e) : 1;
      if (stay) { const m = mix(A.amp, B.amp, smooth(0, 1, e)); bind(A, "A", m / A.amp); bind(B, "B", m / B.amp); U.uLit.value.set(1, 1); }
      else { bind(A, "A", kA); bind(B, "B", kB); }
      U.uUp.value.set(stay ? 1 - smooth(0, .55, e) : kA, stay ? smooth(.45, 1, e) : kB);
      if (stay) U.uInk.value.copy(U.uUp.value); else U.uInk.value.set(1, 1);      /* lying down, a title stays printed on the board */
      vary(A, e < .08, dt); vary(B, e > .92, dt);
      U.uMode.value = stay || reduced ? 1 : 0;
      U.uE.value = stay || reduced ? e : clamp((e - lo) / (hi - lo));
      U.uDim.value = reduced ? smooth(0, .5, Math.abs(e - .5)) : 1;
      U.uDir.value = v.b < v.a ? -1 : 1;
      U.uQ.value = reduced ? (e > .5 ? 1 : 0) : smooth(lo, hi, e);
      U.uStray.value = mix(A.kind === GLYPH ? 1 - smooth(0, .4, e) : 0, B.kind === GLYPH ? smooth(.6, 1, e) : 0, e > .5 ? 1 : 0);
      if (stay) U.uStray.value = 1;
      U.uTime.value = time; U.uRise.value = rise; U.uSweep.value = e;
      U.uTint.value.copy(A.slots[A.cur].tint).lerp(B.slots[B.cur].tint, smooth(.35, .65, e));
      U.uAsp.value = Math.min(camera.aspect, 1.4) * .9; U.uAr.value = camera.aspect; U.uPan.value.set(mouse.x, mouse.y).multiplyScalar(reduced ? 0 : -.018);
      U.uGlow.value = 1 + .1 * Math.sin(time * .8);

      /* camera: an orbit around the plate; while the slats turn it steps aside a little, to see their edges */
      const ca = A.cam, cb = B.cam, q = smooth(.12, .88, e);
      const idle = reduced ? 0 : 1;
      const sway = (c) => c.th > .1 && !c.still ? Math.sin(time * .22) * .09 * idle : 0;
      const th = mix(ca.th, cb.th, q), ph = mix(ca.ph + sway(ca), cb.ph + sway(cb), q);
      tgt.lerpVectors(ca.t, cb.t, q);
      F.set(-Math.sin(ph), Math.cos(ph), 0);
      const d = mix(ca.d, cb.d, q) * (1 + (stay ? 0 : .1) * busy * idle);
      dir.copy(F).multiplyScalar(-Math.sin(th)); dir.z = Math.cos(th);
      up.copy(F).multiplyScalar(Math.cos(th)); up.z = Math.sin(th);
      right.crossVectors(up, dir);
      const sw = (front().kind === GLYPH ? .085 : .2) * d * idle;     /* the piece leans with the cursor: a pushed pixel shows its side */
      const step = stay ? 0 : busy * idle * .3 * d * U.uDir.value;
      camera.position.copy(tgt).addScaledVector(dir, d).addScaledVector(right, mouse.x * sw - step).addScaledVector(up, mouse.y * sw * .8);
      camera.up.copy(up); camera.lookAt(tgt);
      const near = d * .3;                                   /* as far as it can go: depth precision is what keeps the level tops seamless */
      if (Math.abs(camera.near - near) > 1e-3) { camera.near = near; camera.updateProjectionMatrix(); }
      shadow(mix(A.w, B.w, U.uQ.value), mix(A.h, B.h, U.uQ.value));

      /* the cursor pushes pixels out; without one, a slow ghost does, on the pieces that stand still */
      let want = cursor.on && busy < .2 && !reduced ? .6 : 0;
      if (want) { const h = cast((mouse.x + 1) / 2 * innerWidth, (1 - mouse.y) / 2 * innerHeight); if (h) cursor.p.copy(h); else want = 0; }
      else if (!fine && !reduced && busy < .05 && front().work) { want = .2; cursor.p.set(Math.sin(time * .5) * front().w * .38, Math.cos(time * .37) * front().h * .38); }
      cursor.i += (want - cursor.i) * (1 - Math.exp(-dt * 6));
      U.uMouse.value.set(cursor.p.x, cursor.p.y, cursor.i * (front().kind === GLYPH ? 1.1 : 1));
      shockAge += dt; U.uShock.value.z = shockAge; U.uShock.value.w = .75 * Math.exp(-shockAge * 1.5);
      gl.render(scene, camera);

      /* adapt */
      perf.acc += Math.max(dt, (performance.now() - t0) / 1000); perf.n++;
      if (perf.acc > 1.5) {
        perf.slow = perf.acc / perf.n > 1 / 42 ? perf.slow + 1 : 0; perf.acc = perf.n = 0;
        if (perf.slow >= 2 && level < LEVELS.length - 1 && busy < .02) { level++; perf.slow = 0; R.resize(true); }
      }
    },
    /* does anything move on its own right now? */
    get calm() { const p = front(); return busy < .01 && shockAge > 3 && !p.rippling && p.kind === ART && cursor.i < .01; },
    /* what is under a point of the screen */
    hit(cx, cy) {
      if (busy > .3) return null;
      const h = cast(cx, cy), p = front(); if (!h) return null;
      const u = h.x / p.w + .5, v = h.y / p.h + .5;
      if (u < 0 || v < 0 || u > 1 || v > 1) return null;
      return { key: p.key, x: h.x, y: h.y, work: p.work };
    },
    point(on) { cursor.on = on; },
    shock(h) { if (reduced) return; shockAge = 0; U.uShock.value.set(h.x, h.y, 0, 0); },
    redraw,
    resize(force) {
      camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
      gl.setPixelRatio(Math.min(devicePixelRatio, LEVELS[level].dpr)); gl.setSize(innerWidth, innerHeight, false);
      if (force || (camera.aspect < 1) !== portrait) { sizePlates(); deal(); }
      layout();
    }
  };
  R.resize(true);
  gl.compile(scene, camera);
  return R;
}

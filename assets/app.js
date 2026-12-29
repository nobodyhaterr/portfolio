/* NOBODYHATERR® — the page.
   One fixed WebGL canvas (assets/stage.js); the page scroll moves from one piece to the next.
   Content lives in assets/content.js. No build step: three.js is vendored in assets/vendor. */
import { createStage } from "./stage.js";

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
/* the language of the browser: French browsers read French, everyone else English */
const LANG = (navigator.language || "").toLowerCase().startsWith("fr") ? "fr" : "en";
const T = (k) => ((STR[LANG] && STR[LANG][k]) || STR.en[k] || k)
  .replace("{g}", String(graphics.length)).replace("{m}", String(motion.length));
const loc = (o) => (o ? o[LANG] || o.en : "");
function applyI18n(r = document) {
  $$("[data-i18n]", r).forEach((e) => { e.textContent = T(e.dataset.i18n); });
  $$("[data-i18n-html]", r).forEach((e) => { e.innerHTML = T(e.dataset.i18nHtml); });
  $$("[data-i18n-attr]", r).forEach((e) => e.dataset.i18nAttr.split(";").forEach((p) => { const [a, k] = p.split(":"); e.setAttribute(a, T(k)); }));
}

/* ================================================================= works */
/* `wall: true` puts a work in the opening scroll, `index: true` lists it in the Index; a work with neither is not shown. */
const onWall = (d) => d.wall !== false, inIndex = (d) => !!d.index;
const proj = S.projects.filter((d) => onWall(d) || inIndex(d)).map((d) => ({ kind: "p", d, ratio: d.ratio || [1, 1], tex: d.slides.map((s) => `assets/${s.src}-s.webp`) }));
const vids = S.videos.filter((d) => onWall(d) || inIndex(d)).map((d) => ({ kind: "v", d, ratio: [16, 9], tex: d.yt.map((id) => `assets/yt-${id}.webp`) }));
const graphics = proj.filter((w) => onWall(w.d)), motion = vids.filter((w) => onWall(w.d));
const works = [...graphics, ...motion, ...proj.filter((w) => !onWall(w.d)), ...vids.filter((w) => !onWall(w.d))];
works.forEach((w, n) => { w.no = n + 1; w.slug = slug(w.d.title); w.motion = w.kind === "v"; });
const hung = [...graphics, ...motion], listed = [...proj, ...vids].filter((w) => inIndex(w.d));   /* the index keeps the order of content.js */
hung.forEach((w, k) => { w.wallNo = k + 1; });
listed.forEach((w, k) => { w.ixNo = k + 1; });
const catOf = (w) => loc(w.d.cat);

/* Stops: STEP viewports of scroll each. */
const stops = [{ key: "hero" }, { key: "intro" }, ...graphics.map((w) => ({ key: "work", w }))];
if (motion.length) stops.push({ key: "motion" }, ...motion.map((w) => ({ key: "work", w })));
stops.push({ key: "end" });
stops.forEach((s, i) => { s.i = i; if (s.w) s.w.stop = i; });
const N = stops.length;
const stopOf = (key) => stops.findIndex((s) => s.key === key);

/* ================================================================== DOM */
const track = $("#track"), hud = $("#hud"), canvas = $("#gl"), bar = $("#bar");
const STEP = 1.4;                         /* viewports of scroll from one piece to the next */
const TAIL = 1.55;                        /* scroll left after the last stop, before the index arrives */
const SPAN = (N - 1) * STEP + TAIL;       /* the whole track, in viewports */
track.style.setProperty("--n", SPAN);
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
  if (s.w) { b.className = "th"; b.style.setProperty("--r", (s.w.ratio[0] / s.w.ratio[1]).toFixed(3)); b.innerHTML = `<img src="${esc(s.w.tex[0])}" alt="" decoding="async">`; }
  dots.appendChild(b);
});
$("#prog-t").textContent = pad(N - 1);

/* ============================================================== WebGL */
const state = {
  s: 0, sT: 0, vh: innerHeight, mouse: { x: 0, y: 0 }, mouseS: { x: 0, y: 0 }, hover: null,
  fade: 0, sheet: false, ready: false, visible: true, jump: null, queue: null
};
if (/[?&]palettes/.test(location.search)) await import("./palettes.js");      /* temporary, see that file */
const css = (v) => getComputedStyle(root).getPropertyValue(v).trim();
let gl = null;
try {
  gl = createStage(canvas, {
    stops, T, reduced: RM.matches, fine: FINE.matches,
    paint: { wall: css("--wall"), wall2: css("--wall-2"), solid: css("--solid"), mark: css("--mark") },
    floor: (key) => { const p = panels.find(({ i }) => i === stopOf(key)); return p ? p.el.offsetTop : 0; }
  });
} catch (e) { console.warn(e); root.classList.add("no-gl"); }

/* a phone can take the graphics card back at any time: flat blue and the mark until it returns, the page without 3D if it does not */
let gone = 0;
canvas.addEventListener("webglcontextlost", () => {
  root.classList.add("gl-lost"); clearTimeout(gone);
  gone = setTimeout(() => { root.classList.add("no-gl"); }, 5000);
});
canvas.addEventListener("webglcontextrestored", () => { clearTimeout(gone); root.classList.remove("gl-lost", "no-gl"); });

let revealed = false;
function reveal() {
  if (revealed) return; revealed = true;
  root.classList.remove("is-loading");
  setTimeout(() => { state.ready = true; }, 250);        /* then the works come out of the mark */
}
setTimeout(reveal, 1200);                 /* a deep link or a scrolled reload may skip the first frame */
if (!gl) reveal();

/* ================================================================= frame */
const FLIGHT = 1.9;                        /* seconds, when a link or a key takes you there */
const plateau = (f) => smooth(.1, .9, f);
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, .05); last = now;
  readScroll();
  let view;
  const j = state.jump;
  if (j) {                                /* straight from one piece to another, whatever lies between */
    j.t = Math.min(1, j.t + dt / FLIGHT * (state.queue != null ? 2.2 : 1));
    view = { a: j.a, b: j.b, e: smooth(0, 1, j.t) };
    /* captions: the old one leaves, the new one arrives, nothing in between */
    const side = Math.sign(j.b - j.a) * .5;
    state.s = view.e < .5 ? j.a + side * smooth(0, .3, view.e) : j.b - side * (1 - smooth(.7, 1, view.e));
    if (j.t >= 1) { state.s = j.b; state.jump = null; if (state.queue != null) { const q = state.queue; state.queue = null; go(q); } }
  } else {
    const k = RM.matches ? 1 : 1 - Math.exp(-dt * 4.2);
    state.s += (state.sT - state.s) * k;
    if (Math.abs(state.sT - state.s) < 1e-4) state.s = state.sT;
    const a = clamp(Math.floor(state.s), 0, N - 2);
    view = { a, b: a + 1, e: plateau(state.s - a) };
  }
  const m = RM.matches ? 1 : 1 - Math.exp(-dt * 5);
  state.mouseS.x += (state.mouse.x - state.mouseS.x) * m; state.mouseS.y += (state.mouse.y - state.mouseS.y) * m;
  updateHud();
  if (gl && !state.visible) onPaint(0);  /* a jump straight to the end of the page skips the fade */
  if (!gl || !state.visible || state.sheet) return;
  /* nothing moving: half the frames are enough */
  const still = !state.jump && gl.calm && Math.abs(state.sT - state.s) < 2e-3 && state.ready;
  state.skip = still ? !state.skip : false;
  if (state.skip) return;
  gl.frame(dt, view, state.mouseS, state.ready);
  onPaint(state.fade < .45 ? gl.paint : 0);
  if (!revealed) reveal();                /* the first frame is on screen: show it */
}

/* the room is painted: the menu and the status bar of phones follow. 1: behind the titles, 2: behind the works, 0: the rest of the page */
let painted = null;
function onPaint(n) {
  if (n === painted) return; painted = n;
  root.classList.toggle("on-1", n === 1); root.classList.toggle("on-2", n === 2);
  $("meta[name=theme-color]").content = css(["--void", "--wall", "--wall-2"][n]);
}

function readScroll() {
  const vh = track.offsetHeight / SPAN;
  state.vh = vh * STEP;                   /* one stop, in pixels */
  const y = scrollY, endY = (N - 1) * state.vh;
  state.sT = clamp(y / state.vh, 0, N - 1);
  /* fade the stage out while the index slides over it */
  state.fade = state.jump ? 0 : clamp((y - endY - vh * .08) / (vh * .62));
  state.visible = state.fade < 1;
  canvas.style.opacity = String(1 - state.fade);
  bar.classList.toggle("is-solid", y > endY + vh * .5);
}

/* ================================================================== HUD */
let lastStop = -1;
function updateHud() {
  const s = state.s;
  panels.forEach(({ el, i }) => {
    const d = s - i;
    let o = 1 - smooth(.08, .26, Math.abs(d));
    if (i === 0) o = 1 - smooth(.04, .22, s);
    if (el.dataset.stop === "end") o *= 1 - smooth(0, .35, state.fade);
    vis(el, o, d);
  });
  caps.forEach(({ el, i }) => vis(el, 1 - smooth(.08, .26, Math.abs(s - i)), s - i));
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
  el.style.transform = `translate3d(0, ${(-d * 90).toFixed(1)}px, 0)`;
  el.classList.toggle("on", o > .5);
}

/* ================================================================= input */
let at = null;                            /* where the mouse rests: the pieces move under it, so look again now and then */
setInterval(() => { if (at && gl && FINE.matches && !state.sheet && !document.hidden) pick(at); }, 250);
addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  state.mouse.x = e.clientX / innerWidth * 2 - 1; state.mouse.y = -(e.clientY / innerHeight) * 2 + 1;
  at = { clientX: e.clientX, clientY: e.clientY };
  if (!gl || !FINE.matches || state.sheet) return;
  pick(e);
}, { passive: true });
document.documentElement.addEventListener("pointerleave", () => { at = null; setHover(null); });
function pick(e) {
  const over = state.fade < .5 && document.elementFromPoint(e.clientX, e.clientY) === canvas;
  const hit = over ? gl.hit(e.clientX, e.clientY) : null;
  setHover(hit);
  return hit;
}
function setHover(h) {
  state.hover = h;
  if (gl) gl.point(!!h && FINE.matches);
  canvas.classList.toggle("is-hot", !!h);
}
let down = null;
canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener("pointerup", (e) => {
  if (!gl || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
  const hit = pick(e);
  if (!hit) return;
  if (hit.key === "end") toContact();                           /* the closing question leads to the form */
  else if (hit.work) openWork(hit.work, true);
  else gl.shock(hit);
});

const toContact = () => $("#contact").scrollIntoView({ behavior: RM.matches ? "auto" : "smooth" });
function go(i) {
  if (state.jump) { state.queue = i; return; }
  const from = Math.round(state.s), top = i * state.vh;
  if (gl && !RM.matches && from !== i) state.jump = { a: from, b: i, t: 0 };
  else if (Math.abs(state.sT - i) < .5 && state.fade < .1) { scrollTo({ top, behavior: RM.matches ? "auto" : "smooth" }); return; }
  scrollTo({ top, behavior: "instant" });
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
const here = () => state.queue != null ? state.queue : state.jump ? state.jump.b : Math.round(state.sT);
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
  if (e.key === "ArrowRight") { e.preventDefault(); go(Math.min(N - 1, here() + 1)); }
  if (e.key === "ArrowLeft") { e.preventDefault(); go(Math.max(0, here() - 1)); }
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
  const seen = $$("#acc details.in").length;
  $("#acc").innerHTML = [0, 1, 2, 3, 4, 5].map((i) => `<details${i === 0 ? " open" : ""} class="${[i === 0 && "is-open", i < seen && "in"].filter(Boolean).join(" ")}"><summary><span class="acc__n">${pad(i + 1)}</span><span class="acc__t"><span>${esc(T(`d${i}.t`))}</span></span></summary><p>${esc(T(`d${i}.p`))}</p></details>`).join("");
  $$("#acc details:not(.in)").forEach((d) => accIO.observe(d));
}

/* one discipline open at a time: the open one slides shut while the chosen one slides open */
function accSlide(d, open) {
  const from = d.offsetHeight;                 /* mid-slide, this is the animated height */
  if (d._a) { d._a.onfinish = null; d._a.cancel(); d._a = null; }
  d.classList.toggle("is-open", open);
  const sum = d.querySelector("summary");
  if (open) d.open = true;
  const to = open ? d.offsetHeight : sum.offsetHeight;
  if (RM.matches || from === to) { if (!open) d.open = false; return; }
  d.style.overflow = "clip";
  const a = d.animate({ height: [`${from}px`, `${to}px`] }, { duration: open ? 700 : 560, easing: "cubic-bezier(.22, 1, .36, 1)" });
  d._a = a;
  a.onfinish = () => { d._a = null; d.style.overflow = ""; if (!open) d.open = false; };
}
$("#acc").addEventListener("click", (e) => {
  const sum = e.target.closest("summary"); if (!sum) return;
  e.preventDefault();
  const d = sum.parentElement, open = !d.classList.contains("is-open");
  if (open) $$("#acc details.is-open").forEach((o) => { if (o !== d) accSlide(o, false); });
  accSlide(d, open);
});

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
/* disciplines: each row draws its line, then its number and title rise, one after another */
const accIO = new IntersectionObserver((es) => {
  es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top).forEach((e, k) => {
    const d = e.target;
    d.style.setProperty("--d", `${k * 110}ms`);
    d.classList.add("in", "rev"); accIO.unobserve(d);
    setTimeout(() => { d.classList.remove("rev"); d.style.removeProperty("--d"); }, 1800 + k * 110);   /* opening and closing stay immediate */
  });
}, { rootMargin: "0px 0px -10% 0px" });
io2 = new IntersectionObserver((es) => {
  es.forEach((e) => { if (e.isIntersecting) inSec = e.target.id; else if (inSec === e.target.id) inSec = null; });
  navCurrent();
}, { rootMargin: "-45% 0px -50% 0px" });
secs.forEach((s) => io2.observe(s));

/* ================================================================ lang */
function applyLang() {
  root.lang = LANG;
  applyI18n(); renderCaps(); renderIndex(); renderStatement(); renderAcc(); statementScroll();
  $$("button", dots).forEach((b) => { const s = stops[+b.dataset.go]; b.setAttribute("aria-label", s.w ? s.w.d.title : T(s.key === "intro" ? "wall.title" : s.key === "motion" ? "motion.title" : "contact.kicker")); });
  if (gl) gl.redraw();
  if (state.sheet && cur) { const i = slideI; buildSheet(cur); setSlide(i); }
}

/* ============================================================== resize */
addEventListener("resize", () => { if (gl) gl.resize(); });

/* the footer wordmark spans the full width, whatever the font metrics */
function fitWord() {
  const el = $(".foot__word"); if (!el) return;
  el.style.setProperty("--fw", "100px");
  const w = el.scrollWidth || 1, avail = el.parentElement.clientWidth - 2 * parseFloat(getComputedStyle(el.parentElement).paddingLeft);
  el.style.setProperty("--fw", (100 * avail / w).toFixed(2) + "px");
}
addEventListener("resize", fitWord);

/* ================================================================ boot */
applyLang();
readScroll(); state.s = state.sT;
route();
const fontsReady = document.fonts ? document.fonts.load('800 100px "Archivo"').catch(() => {}) : Promise.resolve();
fontsReady.then(() => { fitWord(); if (gl) gl.redraw(); });
requestAnimationFrame(frame);

/* ============================================================ the spring
   At the very bottom the page does not stop dead: pushing further stretches it a little,
   with growing resistance, and it glides back, without a bounce, as soon as you let go. */
(() => {
  const el = document.getElementById("after");
  if (!el || RM.matches) return;
  let pull = 0, shown = 0, raf = 0, held = 0, touchY = null, last = 0;
  const MAX = Math.min(220, innerHeight * .28);
  const atBottom = () => scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  const resist = (p) => MAX * (1 - Math.exp(-p / (MAX * 1.4)));        /* soft limit: the more you pull, the less it gives */
  const loop = (now) => {
    const holding = (touchY != null && pull > 0) || now - held < 140;
    const target = holding ? resist(pull) : 0;                         /* still pushing: follow; let go: return */
    if (!holding) pull = 0;
    const dt = Math.min(64, now - (last || now - 16)); last = now;
    shown += (target - shown) * (1 - Math.exp(-dt / (holding ? 90 : 220)));   /* eases toward the target, never past it */
    if (Math.abs(shown) < .15 && target === 0) {
      shown = 0; last = 0; el.style.transform = ""; raf = 0; return;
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

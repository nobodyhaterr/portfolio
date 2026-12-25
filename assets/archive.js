/* NOBODYHATERR® — "Loose": everything in assets/, spread out on a table.
   To add a piece: drop its image in assets/ (name.webp, and name-s.webp at about 640 px for the table)
   and add its name to FILES below. Titles come from content.js when the image belongs to a project. */
(() => {
  "use strict";
  const FILES = [
    "balkis-2", "balkis-1", "avatar-1", "avatar-2", "cryptogamique", "cryptogamique-2",
    "dead-insect-1", "dead-insect-2", "dead-insect-3", "dead-insect-4",
    "brambles-1", "brambles-2", "brambles-3",
    "joyfull-house-1", "joyfull-house-2", "joyfull-house-3",
    "none-tomorrows-1", "white-sleep-1",
    "yt-Zg6aavwdpsc", "yt-qzRsw6NLD0A", "yt-XBRtw_xuHo0", "yt-n5imnb0i5tM", "yt-YusqInEENJc"
  ];
  const EXTRA = { "yt-n5imnb0i5tM": "Particles effect audioreactive" };

  const S = window.SITE || { projects: [], videos: [] };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const RM = matchMedia("(prefers-reduced-motion: reduce)");
  const FINE = matchMedia("(hover: hover) and (pointer: fine)");

  let LANG = "en";
  try { LANG = localStorage.getItem("lang"); } catch (e) {}
  if (LANG !== "fr" && LANG !== "en") LANG = (navigator.language || "").toLowerCase().startsWith("fr") ? "fr" : "en";
  const T = {
    en: { back: "Back", title: "Everything, loose", kicker: "Archive", word: "Loose.", hint: "Everything, spread out on the table. Drag things around, open one to see it whole.",
      shuffle: "Shuffle", close: "Close", watch: "Watch on YouTube", count: (n) => `${n} pieces` },
    fr: { back: "Retour", title: "Tout, en vrac", kicker: "Archives", word: "En vrac.", hint: "Tout, étalé sur la table. Déplace les pièces, ouvre-en une pour la voir en entier.",
      shuffle: "Remélanger", close: "Fermer", watch: "Voir sur YouTube", count: (n) => `${n} pièces` }
  }[LANG];
  document.documentElement.lang = LANG;
  document.title = `${T.word.replace(".", "")} — nobodyhaterr`;
  $$("[data-t]").forEach((el) => { const v = T[el.dataset.t]; if (typeof v === "string") el.textContent = v; });

  /* who made what: slide src / video id -> project title */
  const owner = {};
  S.projects.forEach((p) => (p.slides || []).forEach((sl) => { owner[sl.src] = p.title; }));
  S.videos.forEach((v) => (v.yt || []).forEach((id) => { owner["yt-" + id] = v.title; }));
  const items = FILES.map((f, i) => {
    const yt = f.startsWith("yt-");
    return { f, i, yt, id: yt ? f.slice(3) : null, title: owner[f] || EXTRA[f] || "", small: yt ? `assets/${f}.webp` : `assets/${f}-s.webp`, big: `assets/${f}.webp` };
  });

  /* ---------- the table ---------- */
  const table = $("#table");
  table.innerHTML = items.map((it) => `
    <button class="vr__it${it.yt ? " is-yt" : ""}" type="button" role="listitem" data-i="${it.i}" aria-label="${it.title || "—"}">
      <img src="${it.small}" alt="" loading="lazy" decoding="async" draggable="false">
      ${it.yt ? '<i class="vr__play" aria-hidden="true"></i>' : ""}
    </button>`).join("");
  const els = $$(".vr__it", table);
  $(".vr__hint").insertAdjacentHTML("afterend", `<p class="vr__count">${T.count(items.length)}</p>`);

  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  let order = items.map((_, i) => i);
  let z = 10;

  function layout(first) {
    const W = table.clientWidth;
    const narrow = W < 640;
    const base = narrow ? W * .46 : Math.min(300, Math.max(170, W / 6.2));
    const cols = Math.max(2, Math.floor(W / (base * (narrow ? 1 : 1.08))));
    const cw = W / cols, ch = cw * (narrow ? 1.2 : 1.08);
    let maxY = 0;
    order.forEach((idx, k) => {
      const el = els[idx];
      const col = k % cols, row = Math.floor(k / cols);
      const w = base * (narrow ? .85 + rnd() * .25 : .78 + rnd() * .5) * (items[idx].yt ? 1.25 : 1);
      const x = col * cw + cw / 2 + (rnd() - .5) * cw * (narrow ? .25 : .5) - w / 2;
      const y = row * ch + ch / 2 + (rnd() - .5) * ch * .42 - w * .6;
      const r = (rnd() - .5) * (narrow ? 9 : 16);
      el.style.width = `${Math.round(w)}px`;
      el.dataset.x = x; el.dataset.y = y; el.dataset.r = r;
      el.style.zIndex = String(++z);
      place(el);
      maxY = Math.max(maxY, y + w * 1.45);
      if (first && !RM.matches) { el.style.transitionDelay = `${k * 45}ms`; }
    });
    table.style.height = `${Math.ceil(maxY + 80)}px`;
  }
  const place = (el, lift = 0) => {
    el.style.transform = `translate3d(${el.dataset.x}px, ${el.dataset.y}px, 0) rotate(${el.dataset.r}deg) scale(${1 + lift * .04})`;
  };

  layout(true);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    table.classList.add("is-in");
    setTimeout(() => els.forEach((el) => { el.style.transitionDelay = ""; }), 1600);
  }));
  let rw = table.clientWidth;
  addEventListener("resize", () => { if (Math.abs(table.clientWidth - rw) > 40) { rw = table.clientWidth; seed = 7; layout(); } });

  $("#shuffle").addEventListener("click", () => {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    table.classList.add("is-shuffling");
    layout();
    setTimeout(() => table.classList.remove("is-shuffling"), 1000);
  });

  /* ---------- drag (fine pointers), click to open ---------- */
  let drag = null;
  table.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".vr__it");
    if (!el || e.button) return;
    drag = { el, x0: e.clientX, y0: e.clientY, bx: +el.dataset.x, by: +el.dataset.y, moved: false, id: e.pointerId };
    if (FINE.matches) el.setPointerCapture(e.pointerId);
  });
  table.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id || !FINE.matches) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) { drag.moved = true; drag.el.classList.add("is-drag"); drag.el.style.zIndex = String(++z); }
    drag.el.dataset.x = drag.bx + dx; drag.el.dataset.y = drag.by + dy;
    drag.el.dataset.r = (+drag.el.dataset.r) * .96 + Math.max(-14, Math.min(14, (e.movementX || 0) * .6)) * .04;
    place(drag.el, 1);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { el, moved } = drag; drag = null;
    el.classList.remove("is-drag"); place(el);
    if (moved) { el.dataset.dragged = "1"; setTimeout(() => { delete el.dataset.dragged; }, 0); }
  };
  table.addEventListener("pointerup", end);
  table.addEventListener("pointercancel", end);
  table.addEventListener("click", (e) => {
    const el = e.target.closest(".vr__it");
    if (!el || el.dataset.dragged) return;
    open(+el.dataset.i);
  });

  /* ---------- viewer ---------- */
  const box = $("#box"), img = $("#box-img");
  let cur = -1, opener = null;
  function show(i) {
    cur = (i + items.length) % items.length;
    const it = items[cur];
    img.classList.remove("on");
    img.src = it.small;
    const hi = new Image(); hi.src = it.big;
    (hi.decode ? hi.decode() : Promise.resolve()).then(() => { if (items[cur] === it) img.src = it.big; }, () => {});
    img.onload = () => img.classList.add("on");
    img.alt = it.title;
    $("#box-n").textContent = `${String(cur + 1).padStart(2, "0")} / ${String(items.length).padStart(2, "0")}`;
    $("#box-t").textContent = it.title;
    const yt = $("#box-yt"); yt.hidden = !it.yt; if (it.yt) yt.href = `https://www.youtube.com/watch?v=${it.id}`;
  }
  function open(i) {
    opener = document.activeElement;
    show(i);
    box.hidden = false;
    requestAnimationFrame(() => box.classList.add("on"));
    document.body.style.overflow = "hidden";
    $(".vr__close", box).focus({ preventScroll: true });
  }
  function close() {
    box.classList.remove("on");
    document.body.style.overflow = "";
    setTimeout(() => { box.hidden = true; }, RM.matches ? 0 : 350);
    if (opener) opener.focus({ preventScroll: true });
  }
  $$("[data-close]", box).forEach((b) => b.addEventListener("click", close));
  $("#box-p").addEventListener("click", () => show(cur - 1));
  $("#box-nx").addEventListener("click", () => show(cur + 1));
  addEventListener("keydown", (e) => {
    if (box.hidden) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") show(cur - 1);
    else if (e.key === "ArrowRight") show(cur + 1);
    else if (e.key === "Tab") {
      const f = $$("button, a[href]:not([hidden])", box).filter((x) => !x.hidden && x.offsetParent);
      const a = f[0], b = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
      else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
    }
  });
  let sx = 0;
  box.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; }, { passive: true });
  box.addEventListener("touchend", (e) => { const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1)); });
})();

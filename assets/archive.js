/* NOBODYHATERR® — "Loose": everything in assets/, in a square grid, in no particular order.
   To add a piece: drop its image in assets/ (name.webp, and name-s.webp at about 640 px for the grid)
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
  const all = (s, r = document) => Array.from(r.querySelectorAll(s));
  const RM = matchMedia("(prefers-reduced-motion: reduce)");

  let LANG = "en";
  try { LANG = localStorage.getItem("lang"); } catch (e) {}
  if (LANG !== "fr" && LANG !== "en") LANG = (navigator.language || "").toLowerCase().startsWith("fr") ? "fr" : "en";
  const T = {
    en: { back: "Back", title: "Everything, loose", close: "Close", watch: "Watch on YouTube", count: (n) => `Loose · ${n} pieces`, doc: "Loose" },
    fr: { back: "Retour", title: "Tout, en vrac", close: "Fermer", watch: "Voir sur YouTube", count: (n) => `En vrac · ${n} pièces`, doc: "En vrac" }
  }[LANG];
  document.documentElement.lang = LANG;
  document.title = `${T.doc} — nobodyhaterr`;
  all("[data-t]").forEach((el) => { const v = T[el.dataset.t]; if (typeof v === "string") el.textContent = v; });

  /* who made what: slide src / video id -> project title */
  const owner = {};
  S.projects.forEach((p) => (p.slides || []).forEach((sl) => { owner[sl.src] = p.title; }));
  S.videos.forEach((v) => (v.yt || []).forEach((id) => { owner["yt-" + id] = v.title; }));
  const items = FILES.map((f) => {
    const yt = f.startsWith("yt-");
    return { f, yt, id: yt ? f.slice(3) : null, title: owner[f] || EXTRA[f] || "", small: yt ? `assets/${f}.webp` : `assets/${f}-s.webp`, big: `assets/${f}.webp` };
  });

  /* ---------- the grid: square tiles, edge to edge, in a different loose order on every visit ---------- */
  const seq = items.slice();
  for (let i = seq.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [seq[i], seq[j]] = [seq[j], seq[i]]; }
  const grid = $("#grid");
  grid.innerHTML = seq.map((it, k) => `
    <button class="vr__it${it.yt ? " is-yt" : ""}" type="button" role="listitem" data-k="${k}" aria-label="${it.title || "—"}" style="--d:${Math.min(k, 18) * 35}ms">
      <img src="${it.small}" alt="" loading="${k < 9 ? "eager" : "lazy"}" decoding="async" draggable="false">
      ${it.yt ? '<i class="vr__play" aria-hidden="true"></i>' : ""}
    </button>`).join("");
  $("#count").textContent = T.count(items.length);
  all(".vr__it img", grid).forEach((im) => {
    const done = () => im.parentNode.classList.add("is-in");
    if (im.complete) done(); else { im.onload = done; im.onerror = done; }
  });
  grid.addEventListener("click", (e) => { const el = e.target.closest(".vr__it"); if (el) open(+el.dataset.k); });

  /* ---------- viewer ---------- */
  const box = $("#box"), img = $("#box-img");
  let cur = -1, opener = null;
  function show(i) {
    cur = (i + seq.length) % seq.length;
    const it = seq[cur];
    img.classList.remove("on");
    img.src = it.small;
    const hi = new Image(); hi.src = it.big;
    (hi.decode ? hi.decode() : Promise.resolve()).then(() => { if (seq[cur] === it) img.src = it.big; }, () => {});
    img.onload = () => img.classList.add("on");
    img.alt = it.title;
    $("#box-n").textContent = `${String(cur + 1).padStart(2, "0")} / ${String(seq.length).padStart(2, "0")}`;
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
  all("[data-close]", box).forEach((b) => b.addEventListener("click", close));
  $("#box-p").addEventListener("click", () => show(cur - 1));
  $("#box-nx").addEventListener("click", () => show(cur + 1));
  addEventListener("keydown", (e) => {
    if (box.hidden) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") show(cur - 1);
    else if (e.key === "ArrowRight") show(cur + 1);
    else if (e.key === "Tab") {
      const f = all("button, a[href]", box).filter((x) => !x.hidden && x.offsetParent);
      const a = f[0], b = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
      else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
    }
  });
  let sx = 0;
  box.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; }, { passive: true });
  box.addEventListener("touchend", (e) => { const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1)); });
})();

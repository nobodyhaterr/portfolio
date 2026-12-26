/* NOBODYHATERR® — "Loose": everything in assets/, packed together at its own proportions, in no particular order.
   To add a piece: drop its image in assets/ (name.webp, and name-s.webp at about 640 px for the grid)
   and add [name, width, height] to FILES below (the size only gives the proportions; if it is missing
   the page measures the image itself). Titles come from content.js when the image belongs to a project. */
(() => {
  "use strict";
  const FILES = [
    ["balkis-2", 1080, 1350], ["balkis-1", 1080, 1350], ["avatar-1", 842, 1191], ["avatar-2", 842, 1191],
    ["cryptogamique", 1600, 1600], ["cryptogamique-2", 1600, 1600],
    ["dead-insect-1", 1200, 1200], ["dead-insect-2", 1200, 1200], ["dead-insect-3", 1200, 1200], ["dead-insect-4", 1200, 1200],
    ["brambles-1", 1000, 1000], ["brambles-2", 1200, 1200], ["brambles-3", 1200, 1200],
    ["joyfull-house-1", 1200, 1200], ["joyfull-house-2", 1200, 1200], ["joyfull-house-3", 1200, 1200],
    ["none-tomorrows-1", 1200, 1200], ["white-sleep-1", 1200, 1200],
    ["yt-Zg6aavwdpsc", 960, 540], ["yt-qzRsw6NLD0A", 960, 540], ["yt-XBRtw_xuHo0", 960, 540], ["yt-n5imnb0i5tM", 960, 540], ["yt-YusqInEENJc", 960, 540]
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
  const items = FILES.map((e) => {
    const [f, w, h] = Array.isArray(e) ? e : [e];
    const yt = f.startsWith("yt-");
    return { f, yt, ratio: w && h ? h / w : 0, id: yt ? f.slice(3) : null, title: owner[f] || EXTRA[f] || "", small: yt ? `assets/${f}.webp` : `assets/${f}-s.webp`, big: `assets/${f}.webp` };
  });

  /* ---------- the wall: each piece at its own proportions, packed like a masonry that interlocks:
     columns fill shortest-first, and some pieces (the wide stills, now and then a cover) take two
     columns where they fit without leaving a hole. A new loose order on every visit. ---------- */
  const seq = items.slice();
  for (let i = seq.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [seq[i], seq[j]] = [seq[j], seq[i]]; }
  seq.forEach((it, k) => { it.big2 = it.yt || (!it.ratio || Math.abs(it.ratio - 1) < .02) && k % 5 === 2; });
  const grid = $("#grid");
  grid.innerHTML = seq.map((it, k) => `
    <button class="vr__it${it.yt ? " is-yt" : ""}" type="button" role="listitem" data-k="${k}" aria-label="${it.title || "—"}" style="--d:${Math.min(k, 18) * 35}ms">
      <img src="${it.small}" alt="" loading="${k < 10 ? "eager" : "lazy"}" decoding="async" draggable="false">
      ${it.yt ? '<i class="vr__play" aria-hidden="true"></i>' : ""}
    </button>`).join("");
  const tiles = all(".vr__it", grid);
  $("#count").textContent = T.count(items.length);

  const GAP = 2;
  function pack() {
    const W = grid.clientWidth;
    const cols = W >= 1200 ? 4 : W >= 760 ? 3 : 2;
    const cw = (W - GAP * (cols - 1)) / cols;
    const h = new Array(cols).fill(0);
    seq.forEach((it, k) => {
      const r = it.ratio || 1;
      let span = 1, c = 0;
      /* first choice: one column, the shortest */
      for (let i = 1; i < cols; i++) if (h[i] < h[c] - .5) c = i;
      if (it.big2 && cols >= 2) {
        /* two columns where the pair is most level: the hole it leaves must stay small */
        /* ...and only near the lowest point of the wall, so the columns keep growing together */
        const low = Math.min(...h);
        let best = -1, bestTop = Infinity;
        for (let i = 0; i < cols - 1; i++) {
          const top = Math.max(h[i], h[i + 1]);
          if (Math.abs(h[i] - h[i + 1]) < cw * .22 && top - low < cw * .3 && top < bestTop) { best = i; bestTop = top; }
        }
        if (best >= 0 && k < seq.length - 2) { span = 2; c = best; }
      }
      const w = span === 2 ? cw * 2 + GAP : cw;
      const top = span === 2 ? Math.max(h[c], h[c + 1]) : h[c];
      const ht = w * r;
      const el = tiles[k];
      el.style.cssText = `--d:${Math.min(k, 18) * 35}ms; left:${(c * (cw + GAP)).toFixed(1)}px; top:${top.toFixed(1)}px; width:${w.toFixed(1)}px; height:${ht.toFixed(1)}px`;
      h[c] = top + ht + GAP; if (span === 2) h[c + 1] = h[c];
    });
    grid.style.height = `${Math.max(...h)}px`;
  }
  /* a piece without a known size is measured, then the wall is packed again */
  let again = 0;
  tiles.forEach((el, k) => {
    const im = el.querySelector("img"), it = seq[k];
    const done = () => {
      el.classList.add("is-in");
      if (!it.ratio && im.naturalWidth) { it.ratio = im.naturalHeight / im.naturalWidth; cancelAnimationFrame(again); again = requestAnimationFrame(pack); }
    };
    if (im.complete) done(); else { im.onload = done; im.onerror = () => el.classList.add("is-in"); }
  });
  pack();
  let lastW = grid.clientWidth;
  new ResizeObserver(() => { if (Math.abs(grid.clientWidth - lastW) > 1) { lastW = grid.clientWidth; pack(); } }).observe(grid);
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

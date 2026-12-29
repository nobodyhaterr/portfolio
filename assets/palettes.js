/* TEMPORARY: try the palettes on the preview, at /?palettes or /?palettes=2. Remove this file, and its line in app.js, once one is chosen.
   name, wall behind the titles, text on it, wall behind the works, text on it, letters, mark, small marks on black */
const P = [
  ["Sauge & crème", "#2c3b30", "#f1e8d3", "#e9dfc8", "#1d2a21", "#efe4cb", "#efe4cb", "#a9c2a2"],
  ["Bordeaux & rose poudré", "#5c0f24", "#fbe3e4", "#f0cdd0", "#3b0714", "#f3c6cb", "#f3c6cb", "#f0a3ad"],
  ["Noir, blanc & jaune acide", "#f1f1ee", "#0b0b0b", "#f1f1ee", "#0b0b0b", "#141414", "#e6ff1f", "#e6ff1f"],
  ["Violet électrique & gris froid", "#5a17f2", "#ffffff", "#d3d8e2", "#150b33", "#dfe3ec", "#dfe3ec", "#a184ff"],
  ["Rouge & papier", "#d0101c", "#ffffff", "#f3ede1", "#1b0a07", "#f7f1e6", "#f7f1e6", "#ff5147"],
  ["Bleu ciel & rouge", "#a9cbe8", "#14202b", "#eef2f4", "#14202b", "#d9210f", "#d9210f", "#8fc0ea"]
];
const VARS = ["--wall", "--on-wall", "--wall-2", "--on-wall-2", "--solid", "--mark", "--accent-ink"];
const n = Math.min(P.length, Math.max(1, +new URLSearchParams(location.search).get("palettes") || 1));
VARS.forEach((v, i) => document.documentElement.style.setProperty(v, P[n - 1][i + 1]));
document.documentElement.style.setProperty("--accent", P[n - 1][1]);
const bar = document.createElement("div");
bar.style.cssText = "position:fixed;z-index:60;left:50%;top:72px;transform:translateX(-50%);display:flex;gap:6px;padding:6px;border-radius:999px;background:rgb(10 10 10 / .82)";
bar.innerHTML = P.map((p, i) => `<a href="?palettes=${i + 1}" aria-label="${p[0]}" title="${p[0]}" ${i + 1 === n ? 'aria-current="true"' : ""} style="display:grid;place-items:center;width:40px;height:40px;border-radius:50%;font:700 14px/1 system-ui;background:linear-gradient(135deg, ${p[1]} 50%, ${p[3]} 50%);color:${p[2]};text-shadow:0 0 5px ${p[1]};box-shadow:${i + 1 === n ? "0 0 0 2px #fff" : "none"}">${i + 1}</a>`).join("");
document.body.appendChild(bar);

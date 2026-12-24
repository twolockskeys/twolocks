// Home. The field draws the 256 one-time backup keys as 16 groups of 16 on tilted orbits; the mark in the middle is
// drawn by glass.js (three.js) on capable desktops and is a still picture everywhere else.
// Nothing on this page signs or sends anything.
import { KEYS } from "../../lib/wots.mjs";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const USED = 3; // keys 0, 1 and 2 signed in the recorded run (data/proof.json)
const ORANGE = "255,122,47";

// ---- the field ----
const hero = document.getElementById("hero"), cv = document.getElementById("field");
if (cv) {
  const g = cv.getContext("2d"), cap = document.querySelector("#field-cap b");
  let w = 0, h = 0, cx = 0, cy = 0, unit = 0, seen = true, px = 0, py = 0, mx = 0, my = 0, spots = [], raf = 0, lastT = 0, clock = 0;
  // group k sits on ring RING[k]; the four rings turn at slightly different speeds
  const RINGS = [{ r: 0.62, n: 3, v: 0.016 }, { r: 0.98, n: 4, v: 0.012 }, { r: 1.36, n: 4, v: 0.009 }, { r: 1.78, n: 5, v: 0.007 }];
  const groups = [];
  RINGS.forEach((ring, q) => { for (let i = 0; i < ring.n; i++) groups.push({ ring: q, a: (i / ring.n) * Math.PI * 2 + q * 0.9 + 0.5 }); });
  const rnd = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
  const keys = Array.from({ length: KEYS }, (_, i) => ({ i, a: ((i % 16) / 16) * Math.PI * 2 + rnd(i) * 0.25, d: 0.5 + rnd(i + 300) * 0.5, s: 0.7 + rnd(i + 700) * 0.9 }));

  function size() {
    const b = hero.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    w = b.width; h = cv.offsetHeight; cv.width = w * dpr; cv.height = h * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const phone = w < 900;
    cx = phone ? w * 0.5 : w * 0.675; cy = phone ? h * 0.5 : h * 0.46; unit = phone ? Math.min(w * 0.42, 210) : Math.min(w * 0.235, 380);
  }
  function draw() {
    g.clearRect(0, 0, w, h);
    const tilt = 0.44, ox = mx * 14, oy = my * 8;
    g.lineWidth = 1;
    RINGS.forEach((r, q) => { g.strokeStyle = `rgba(237,234,230,${0.13 - q * 0.018})`; g.beginPath(); g.ellipse(cx + ox * (q + 1) * 0.4, cy + oy * (q + 1) * 0.4, unit * r.r, unit * r.r * tilt, -0.06, 0, Math.PI * 2); g.stroke(); });
    spots = [];
    groups.forEach((c, k) => {
      const r = RINGS[c.ring], a = c.a + clock * r.v, depth = (Math.sin(a) + 1) / 2; // 1 = near
      const x = cx + ox * (c.ring + 1) * 0.4 + Math.cos(a) * unit * r.r, y = cy + oy * (c.ring + 1) * 0.4 + Math.sin(a) * unit * r.r * tilt - Math.cos(a) * unit * r.r * 0.06;
      const sc = (0.72 + depth * 0.5) * Math.min(1, unit / 300), fade = 0.45 + depth * 0.55, R = 44 * sc;
      const hot = Math.hypot(px - x, (py - y) * 1.4) < 46;
      for (let j = 0; j < 16; j++) {
        const key = keys[k * 16 + j], ka = key.a + clock * 0.05, kx = x + Math.cos(ka) * R * key.d * 1.25, ky = y + Math.sin(ka) * R * key.d * 0.78, used = key.i < USED;
        g.strokeStyle = `rgba(237,234,230,${(hot ? 0.3 : 0.12) * fade})`; g.beginPath(); g.moveTo(x, y); g.lineTo(kx, ky); g.stroke();
        g.fillStyle = used ? `rgba(${ORANGE},1)` : `rgba(237,234,230,${(hot ? 1 : 0.35 + key.s * 0.3) * fade})`;
        g.beginPath(); g.arc(kx, ky, (used ? 3 : 1.1 + key.s) * sc, 0, 7); g.fill();
        if (used) { const p = reduce ? 0.5 : (clock * 0.45 + key.i * 0.33) % 1; g.strokeStyle = `rgba(${ORANGE},${0.75 * (1 - p)})`; g.beginPath(); g.arc(kx, ky, 5 + p * 13, 0, 7); g.stroke(); }
      }
      g.fillStyle = "#0E0D0C"; g.strokeStyle = `rgba(237,234,230,${hot ? 0.9 : 0.3 * fade})`; g.beginPath(); g.arc(x, y, 12.5 * sc + 1, 0, 7); g.fill(); g.stroke();
      g.fillStyle = `rgba(237,234,230,${fade})`; g.font = `600 ${Math.round(12 * sc + 1)}px "DM Mono", monospace`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(k.toString(16), x, y + 0.5);
      spots.push([k, hot]);
    });
    const on = spots.find((s) => s[1]), t = on ? `Keys ${on[0] * 16} to ${on[0] * 16 + 15}.` : "";
    if (cap.textContent !== t) cap.textContent = t;
  }
  function loop(t) {
    raf = 0;
    if (!seen || document.hidden) return;
    if (t - lastT > 32) { clock += Math.min(0.05, (t - lastT) / 1000); lastT = t; const f = 0.08; mx += (((px - cx) / w || 0) - mx) * f; my += (((py - cy) / h || 0) - my) * f; draw(); }
    raf = requestAnimationFrame(loop);
  }
  const wake = () => { if (!raf && !reduce) { lastT = performance.now(); raf = requestAnimationFrame(loop); } };
  px = -999; py = -999; size(); px = -999; draw(); wake();
  document.fonts?.ready.then(draw);
  addEventListener("resize", () => { size(); draw(); });
  hero.addEventListener("pointermove", (e) => { if (e.pointerType !== "mouse") return; const b = cv.getBoundingClientRect(); px = e.clientX - b.left; py = e.clientY - b.top; });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) wake(); }).observe(hero);
  document.addEventListener("visibilitychange", wake);

  const n = navigator, weak = n.connection?.saveData || (n.hardwareConcurrency && n.hardwareConcurrency < 4);
  if (!reduce && !weak && matchMedia("(min-width: 900px)").matches) addEventListener("load", () => setTimeout(async () => {
    try { const m = await import("./glass.js"); if (m.mount(document.getElementById("glass"), hero)) hero.classList.add("gl"); } catch { /* the still picture stays */ }
  }, 200));
}

// ---- tabs ----
document.querySelectorAll("[data-tabs]").forEach((root) => {
  const tabs = [...root.querySelectorAll("[role=tab]")];
  const pick = (t, focus) => { tabs.forEach((x) => { const on = x === t; x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; document.getElementById(x.getAttribute("aria-controls")).hidden = !on; }); if (focus) t.focus(); };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => pick(t));
    t.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); pick(tabs[(i + d + tabs.length) % tabs.length], true); } });
  });
});

// ---- the drill, drawn ----
const segs = document.getElementById("segs");
if (segs) {
  const list = Array.from({ length: KEYS }, () => segs.appendChild(document.createElement("i")));
  const el = (id) => document.getElementById(id), read = el("d-read");
  let used = 0, running = false;
  const sweep = (done) => {
    if (reduce) return done();
    let i = 0;
    const step = () => { list.forEach((s, k) => s.classList.toggle("lit", k <= i && k > i - 34)); i += 6; if (i < KEYS + 34) requestAnimationFrame(step); else { list.forEach((s) => s.classList.remove("lit")); done(); } };
    requestAnimationFrame(step);
  };
  const run = (fn) => { if (running) return; running = true; sweep(() => { running = false; fn(); el("kr-left").textContent = String(KEYS - used); el("kr-used").textContent = String(used); }); };
  el("d-local").addEventListener("click", () => run(() => { read.textContent = `All ${KEYS} keys rebuilt and compared. Cost: no key.`; }));
  el("d-chain").addEventListener("click", () => run(() => {
    if (used >= KEYS) { read.textContent = "All keys used. A real wallet would need a new backup first."; return; }
    list[used].classList.add("used"); used++;
    read.textContent = `Key ${used - 1} signed once and is spent. The wallet recorded today's date.`;
  }));
}

// ---- wallet rules ----
const SAY = { "0.1": "Lower: the everyday key signs, and it holds at once.", "0.5": "Today's rule: the everyday key may send up to 0.5 ETH.", 1: "Higher: the backup key signs, and that uses 1 of 256 keys." };
document.querySelectorAll("input[name=lim]").forEach((r) => r.addEventListener("change", () => { document.getElementById("lim-say").textContent = SAY[r.value]; }));

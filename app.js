/* Page logic: controls, plots and checks. The mathematics is in solver.js. */
"use strict";
const $ = id => document.getElementById(id);
const FIXED = { K0: 4, Kmax: 60 }, L = 12, T = 6, FRAMES = 240, BETA = 1;
const BASE = { Kth: 12, D: 2, k: 5, stimK: 60, stimW: 0.3, recovery: true, tau: 4, both: false, dx: 0.01 };

const PRESETS = {
  "Healthy cortex": [{}, "A pulse. Each point depolarizes, stays there for about a minute, then recovers. It travels at a constant speed and keeps its shape."],
  "Recovery fails": [{ recovery: false }, "The original one-variable model of 1963. Tissue that depolarizes never comes back, so the front leaves a permanent plateau behind it, as in tissue that has run out of energy."],
  "Vulnerable tissue": [{ Kth: 8 }, "A lower threshold makes tissue easier to recruit, so the wave travels faster."],
  "Stimulus too weak": [{ stimK: 10 }, "Potassium starts at 10 mM, below the 12 mM threshold. It is cleared and nothing spreads."],
  "Front retreats": [{ Kth: 40, recovery: false, stimW: 6 }, "With the threshold above the midpoint of 32 mM the exact speed is negative: healthy tissue wins and the depolarized region shrinks."],
  "Two waves collide": [{ both: true }, "The waves meet and wipe each other out, because each runs into tissue the other has just used up. Pulses of the linear wave equation would pass through."]
};
const SLIDERS = [
  ["Kth", "Threshold K<sub>θ</sub>", 8, 44, 1, v => v + " mM"],
  ["D", "Diffusion D", 1, 4, 0.1, v => v.toFixed(1) + "×10⁻⁹ m²/s"],
  ["k", "Release rate k", 2, 8, 0.1, v => v.toFixed(1) + " s⁻¹"],
  ["stimK", "Stimulus potassium", 4, 60, 1, v => v + " mM"],
  ["stimW", "Stimulus width", 0.1, 8, 0.1, v => v.toFixed(1) + " mm"],
  ["tau", "Recovery time τ", 2, 8, 0.5, v => v.toFixed(1) + " min"]
];

let state = { ...BASE }, run = null, frame = 80, timer = null;
const toK = u => FIXED.K0 + u * (FIXED.Kmax - FIXED.K0);
const params = () => ({ ...FIXED, Kth: state.Kth, D: state.D, k: state.k });

/* ---------- controls ---------- */
function buildControls() {
  $("controls").innerHTML = SLIDERS.map(([id, name, lo, hi, step]) =>
    `<label>${name} <output id="o_${id}"></output><input type="range" id="i_${id}" min="${lo}" max="${hi}" step="${step}"></label>`).join("") +
    `<label><input type="checkbox" id="i_recovery"> Tissue recovers</label>
     <label><input type="checkbox" id="i_both"> Stimulate both ends</label>
     <label>Grid spacing <select id="i_dx">${[0.01, 0.02, 0.04, 0.08, 0.16].map(h => `<option value="${h}">${h} mm</option>`).join("")}</select></label>`;
  SLIDERS.forEach(([id]) => $("i_" + id).addEventListener("input", e => change({ [id]: +e.target.value })));
  $("i_recovery").addEventListener("change", e => change({ recovery: e.target.checked }));
  $("i_both").addEventListener("change", e => change({ both: e.target.checked }));
  $("i_dx").addEventListener("change", e => change({ dx: +e.target.value }));
  for (const name in PRESETS) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = name;
    b.onclick = () => { state = { ...BASE, ...PRESETS[name][0] }; $("note").textContent = PRESETS[name][1]; mark("presets", name); refresh(); };
    $("presets").append(b);
  }
}
const mark = (box, name) => [...$(box).children].forEach(b => b.setAttribute("aria-pressed", b.textContent === name));
function change(part) {
  Object.assign(state, part);
  mark("presets", null); $("note").textContent = "Your own settings.";
  showValues(); clearTimeout(timer); timer = setTimeout(refresh, 120);
}
function showValues() {
  SLIDERS.forEach(([id, , , , , fmt]) => { $("i_" + id).value = state[id]; $("o_" + id).textContent = fmt(state[id]); });
  $("i_recovery").checked = state.recovery; $("i_both").checked = state.both; $("i_dx").value = state.dx;
  $("i_tau").disabled = !state.recovery;
}

/* ---------- run the solver, then redraw everything ---------- */
function refresh() {
  showValues();
  const amp = (state.stimK - FIXED.K0) / (FIXED.Kmax - FIXED.K0);
  run = SD.simulate(params(), { L, T, dx: state.dx, nFrames: FRAMES, recovery: state.recovery, beta: BETA, tau: state.tau,
    init: x => (x < state.stimW || (state.both && x > L - state.stimW) ? amp : 0) });
  run.image = mapImage(run);
  draw(); describe(); checks();
}

// Say in words what happened, from the frames themselves.
function describe() {
  const x = run.frames.map(u => SD.frontPosition(u, run.dx)), d = run.d;
  const good = x.map((v, i) => [i * T / FRAMES, v]).filter(([t, v]) => t >= 0.5 && v > 0.3 && v < L - 0.5);
  let text;
  if (state.both) text = `Exact front speed ${d.c.toFixed(2)} mm/min from each side.`;
  else if (good.length < 12) text = `No wave: the stimulus dies out. (An established front would move at ${d.c.toFixed(2)} mm/min without recovery.)`;
  else {
    const [t1, x1] = good[0], [t2, x2] = good[good.length - 1], s = (x2 - x1) / (t2 - t1);
    text = `Measured front speed ${s.toFixed(2)} mm/min. Exact speed without recovery ${d.c.toFixed(2)} mm/min.`;
    if (Math.abs(s - d.c) > 0.05 * Math.abs(d.c) && !state.recovery) text += " This grid is too coarse for the front.";
  }
  $("outcome").textContent = text;
}

/* ---------- drawing ---------- */
const RAMP = ["#ffffff", "#cce3fd", "#84b9f3", "#257de0", "#0e3d7e"].map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
function colour(u) {
  const s = Math.min(Math.max(u, 0), 1) * (RAMP.length - 1), i = Math.min(Math.floor(s), RAMP.length - 2);
  return RAMP[i].map((c, j) => c + (s - i) * (RAMP[i + 1][j] - c));
}
function setup(id) {
  const c = $(id), dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = +(c.dataset.h ||= c.getAttribute("height"));
  c.width = W * dpr; c.height = H * dpr; c.style.height = H + "px";
  const g = c.getContext("2d"); g.scale(dpr, dpr); g.font = "13px system-ui,sans-serif"; g.fillStyle = "#5c5c5c";
  return [g, W, H];
}
const M = { l: 58, r: 14, t: 10, b: 38 };
function axes(g, W, H, xs, ys, xlab, ylab, X, Y, grid) {
  g.strokeStyle = "#ececec"; g.fillStyle = "#5c5c5c"; g.lineWidth = 1;
  g.textAlign = "center"; xs.forEach(v => g.fillText(v, X(v), H - M.b + 17));
  g.fillText(xlab, (M.l + W - M.r) / 2, H - 4);
  g.textAlign = "right";
  ys.forEach(v => { g.fillText(v, M.l - 7, Y(v) + 4); if (grid) { g.beginPath(); g.moveTo(M.l, Y(v)); g.lineTo(W - M.r, Y(v)); g.stroke(); } });
  g.save(); g.translate(14, (M.t + H - M.b) / 2); g.rotate(-Math.PI / 2); g.textAlign = "center"; g.fillText(ylab, 0, 0); g.restore();
}
function curve(g, X, Y, q, dx) {
  g.strokeStyle = "#257de0"; g.lineWidth = 2; g.lineJoin = "round"; g.beginPath();
  q.forEach((v, i) => g.lineTo(X((i + 0.5) * dx), Y(v))); g.stroke();
}
function draw() {
  $("time").value = frame; $("tlabel").textContent = "t = " + (frame * T / FRAMES).toFixed(2) + " min";
  const xs = [0, 2, 4, 6, 8, 10, 12];
  let [g, W, H] = setup("profile");
  const X = v => M.l + v / L * (W - M.l - M.r);
  let Y = v => H - M.b - v / 65 * (H - M.b - M.t);
  axes(g, W, H, xs, [0, 20, 40, 60], "position x (mm)", "K (mM)", X, Y, true);
  g.strokeStyle = "#8a8a8a"; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(M.l, Y(state.Kth)); g.lineTo(W - M.r, Y(state.Kth)); g.stroke(); g.setLineDash([]);
  curve(g, X, Y, run.frames[frame].map(toK), run.dx);
  g.textAlign = "right"; g.fillStyle = "#5c5c5c"; g.fillText("threshold " + state.Kth + " mM", W - M.r - 2, Y(state.Kth) - 6);
  hover("profile", px => { const i = Math.floor((px - M.l) / (W - M.l - M.r) * run.n); return i >= 0 && i < run.n && `x = ${((i + 0.5) * run.dx).toFixed(2)} mm, K = ${toK(run.frames[frame][i]).toFixed(1)} mM`; });

  [g, W, H] = setup("rec");
  const Yw = v => H - M.b - v / 0.4 * (H - M.b - M.t);
  axes(g, W, H, xs, [0, 0.2, 0.4], "position x (mm)", "w (–)", X, Yw, true);
  curve(g, X, Yw, run.wframes[frame].map(v => Math.min(v, 0.42)), run.dx);
  hover("rec", px => { const i = Math.floor((px - M.l) / (W - M.l - M.r) * run.n); return i >= 0 && i < run.n && `x = ${((i + 0.5) * run.dx).toFixed(2)} mm, w = ${run.wframes[frame][i].toFixed(3)}`; });

  [g, W, H] = setup("map");
  const Yt = t => H - M.b - t / T * (H - M.b - M.t);
  axes(g, W, H, xs, [0, 1, 2, 3, 4, 5, 6], "position x (mm)", "time t (min)", X, Yt, false);
  g.drawImage(run.image, M.l, M.t, W - M.l - M.r, H - M.t - M.b);
  g.save(); g.beginPath(); g.rect(M.l, M.t, W - M.l - M.r, H - M.t - M.b); g.clip();
  g.strokeStyle = "#f47230"; g.lineWidth = 2.5; g.setLineDash([8, 6]); g.beginPath();   // exact-speed line, set just ahead of the front
  g.moveTo(X(state.stimW + 0.4), Yt(0)); g.lineTo(X(state.stimW + 0.4 + run.d.c * T), Yt(T)); g.stroke(); g.restore();
  g.strokeStyle = "#191919"; g.setLineDash([]); g.lineWidth = 1.5; g.beginPath(); g.moveTo(M.l, Yt(frame * T / FRAMES)); g.lineTo(W - M.r, Yt(frame * T / FRAMES)); g.stroke();
  g.strokeStyle = "#dcdcdc"; g.lineWidth = 1; g.strokeRect(M.l, M.t, W - M.l - M.r, H - M.t - M.b);
  hover("map", (px, py) => { const i = Math.floor((px - M.l) / (W - M.l - M.r) * run.n), j = Math.round((H - M.b - py) / (H - M.b - M.t) * FRAMES);
    return i >= 0 && i < run.n && j >= 0 && j <= FRAMES && `x = ${((i + 0.5) * run.dx).toFixed(2)} mm, t = ${(j * T / FRAMES).toFixed(2)} min, K = ${toK(run.frames[j][i]).toFixed(1)} mM`; });
}
// Space-time map: one row of pixels per stored frame, time running upwards.
function mapImage(s) {
  const c = document.createElement("canvas"); c.width = s.n; c.height = FRAMES + 1;
  const g = c.getContext("2d"), im = g.createImageData(s.n, FRAMES + 1);
  s.frames.forEach((u, j) => u.forEach((v, i) => { const o = 4 * ((FRAMES - j) * s.n + i), [r, gg, b] = colour(v); im.data.set([r, gg, b, 255], o); }));
  g.putImageData(im, 0, 0); return c;
}
const hover = (id, text) => { $(id).onmousemove = e => { $(id).title = text(e.offsetX, e.offsetY) || ""; }; };

/* ---------- sanity checks ---------- */
function checks() {
  const p = params(), r = [0.04, 0.02, 0.01, 0.005].map(dx => SD.frontTest(p, dx)), d = run.d;
  const scale = Math.sqrt(d.D * d.k / 2), tiny = 1e-4 * scale, ratio = r[2].error / r[3].error;
  const top = Math.max(1, ...run.frames[0]);
  const gap = Math.abs(run.storedChange - run.netSource) * (FIXED.Kmax - FIXED.K0);
  const rows = [
    ["Front speed matches the closed form", `${r[2].speed.toFixed(3)} against ${d.c.toFixed(3)} mm/min at 0.01 mm spacing`, r[2].error < 0.02 * scale],
    ["Front shape matches the closed form", `root-mean-square misfit ${(r[2].shape * (FIXED.Kmax - FIXED.K0)).toFixed(2)} mM over one front length`, r[2].shape < 0.02],
    ["Halving the grid divides the speed error by about 4", r[3].error < tiny ? "error already below 0.01% of the wave speed scale" : `divided by ${ratio.toFixed(2)} from 0.01 to 0.005 mm`, r[3].error < tiny || (ratio > 3 && ratio < 5)],
    ["Potassium stays between rest and plateau", `current run: ${toK(run.lo).toFixed(2)} to ${toK(run.hi).toFixed(2)} mM, allowed 4 to 60`, run.lo >= -1e-9 && run.hi <= top + 1e-9],
    ["Potassium budget closes", `change in store minus net release: ${gap.toExponential(1)} mM·mm`, gap < 1e-6]
  ];
  $("checks").tBodies[0].innerHTML = rows.map(([a, b, ok]) => `<tr><td>${a}</td><td>${b}</td><td class="${ok ? "ok" : "bad"}">${ok ? "✓ pass" : "✗ fail"}</td></tr>`).join("");
  $("conv").tBodies[0].innerHTML = r.map((q, i) => `<tr><td>${q.dx}</td><td>${q.speed.toFixed(4)}</td><td>${q.exact.toFixed(4)}</td><td>${q.error.toFixed(5)}</td><td>${i && q.error > tiny ? (r[i - 1].error / q.error).toFixed(2) + "×" : "–"}</td></tr>`).join("");
}

/* ---------- pre-computed sheets ---------- */
const CASES = {
  "Two waves collide": ["collide", "Two spots are stimulated. The rings grow, meet, and annihilate along the line between them."],
  "Wave passes an infarct": ["wrap", "One spot below the dead core. Two arms run round it, meet on the far side and cancel. The tissue is then quiet."],
  "Wave cycles round an infarct": ["cycle", "The same core, but the tissue on one side starts out refractory, so only one arm leaves. With nothing to cancel it, it returns to its start and goes round again, about every 7 to 8 minutes. Cycling of this kind was imaged around ischaemic lesions by Nakamura et al. (2010)."]
};
let sheet = null, f2 = 0;
async function unpack(name) {
  const s = SHEETS[name];
  if (!s.data) {
    const raw = Uint8Array.from(atob(s.gz), c => c.charCodeAt(0));
    s.data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  }
  return s;
}
async function openSheet(label) {
  mark("presets2", label); $("note2").textContent = CASES[label][1];
  sheet = await unpack(CASES[label][0]);
  $("time2").max = sheet.shape[0] - 1; f2 = Math.min(Math.round(2.5 / sheet.every), sheet.shape[0] - 1); drawSheet();
}
function drawSheet() {
  const [nt, n] = sheet.shape, S = SHEETS.side, c = document.createElement("canvas"); c.width = c.height = n;
  const q = c.getContext("2d"), im = q.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = sheet.data[(f2 * n + j) * n + i];
    im.data.set(v === 255 ? [138, 138, 138, 255] : [...colour(v / 200), 255], 4 * ((n - 1 - j) * n + i));
  }
  q.putImageData(im, 0, 0);
  const side0 = Math.min($("sheet").clientWidth - M.l - M.r, 432); $("sheet").dataset.h = side0 + M.t + M.b;
  const [g, , H] = setup("sheet"), X = v => M.l + v / S * side0, Y = v => H - M.b - v / S * side0, ticks = [0, 2, 4, 6, 8, 10, 12, 14];
  axes(g, M.l + side0 + M.r, H, ticks, ticks, "x (mm)", "y (mm)", X, Y, false);
  g.drawImage(c, M.l, M.t, side0, side0); g.strokeStyle = "#b9b9b9"; g.strokeRect(M.l, M.t, side0, side0);
  $("time2").value = f2; $("tlabel2").textContent = "t = " + (f2 * sheet.every).toFixed(2) + " min";
}

/* ---------- playing ---------- */
function player(button, step) {
  let id = null;
  const stop = () => { clearInterval(id); id = null; $(button).textContent = "Play"; };
  $(button).onclick = () => { if (id) return stop(); $(button).textContent = "Pause"; id = setInterval(step, 40); };
  return stop;
}
const stop1 = player("play", () => { frame = (frame + 1) % (FRAMES + 1); draw(); });
const stop2 = player("play2", () => { f2 = (f2 + 1) % sheet.shape[0]; drawSheet(); });
$("time").oninput = e => { stop1(); frame = +e.target.value; draw(); };
$("time2").oninput = e => { stop2(); f2 = +e.target.value; drawSheet(); };
window.addEventListener("resize", () => { draw(); if (sheet) drawSheet(); });

buildControls();
for (const name in CASES) { const b = document.createElement("button"); b.type = "button"; b.textContent = name; b.onclick = () => openSheet(name); $("presets2").append(b); }
$("presets").firstChild.click();
openSheet("Wave cycles round an infarct");

/* Finite-difference solver for the Hodgkin-Grafstein spreading-depolarization model.
   Units inside this file: millimetres, minutes, and scaled potassium
   u = (K - K0) / (Kmax - K0), so u = 0 is rest and u = 1 is the depolarized plateau.
     u_t = D u_xx + k u (1 - u)(u - a) - k w u
     w_t = (beta u - w) / tau            (only when recovery is on)            */
(function (root) {
  "use strict";

  // Convert the user's physical parameters to mm and minutes.
  function derive(p) {
    const D = p.D * 0.06;                 // 1e-9 m^2/s -> mm^2/min
    const k = p.k * 60;                   // 1/s -> 1/min
    const a = (p.Kth - p.K0) / (p.Kmax - p.K0);
    return { D, k, a,
      c: Math.sqrt(D * k / 2) * (1 - 2 * a),   // exact front speed, mm/min
      ell: Math.sqrt(2 * D / k) };             // exact front length, mm
  }

  // Exact travelling front (no recovery), centred on x = xc and facing right.
  const exactFront = (x, xc, ell) => 1 / (1 + Math.exp((x - xc) / ell));

  // Step limited by diffusion (stability) and by the reaction (accuracy).
  // `cfl` = D dt / dx^2 must stay below 0.5 for explicit Euler to be stable.
  const timeStep = (dx, d, cfl) => Math.min(cfl * dx * dx / d.D, 0.05 / d.k);

  /* Explicit Euler in time, centred differences in space, no-flux ends.
     opt: {L, T, dx, nFrames, recovery, beta, tau, cfl, init(x) -> u}
     Returns frames of u and w plus the numbers the sanity checks need. */
  function simulate(p, opt) {
    const d = derive(p), n = Math.round(opt.L / opt.dx), dx = opt.L / n;
    const steps = Math.ceil(opt.T / timeStep(dx, d, opt.cfl || 0.2) / opt.nFrames) * opt.nFrames;
    const dt = opt.T / steps, every = steps / opt.nFrames;
    const r = d.D * dt / (dx * dx), kdt = d.k * dt, a = d.a;
    const wdt = opt.recovery ? dt / opt.tau : 0, beta = opt.beta || 0;
    let u = new Float64Array(n), v = new Float64Array(n);
    const w = new Float64Array(n);
    for (let i = 0; i < n; i++) u[i] = opt.init((i + 0.5) * dx);
    const sum = q => { let s = 0; for (let i = 0; i < n; i++) s += q[i]; return s * dx; };
    const m0 = sum(u), frames = [Float32Array.from(u)], wframes = [Float32Array.from(w)];
    let source = 0, lo = Infinity, hi = -Infinity;
    for (let s = 1; s <= steps; s++) {
      let released = 0;
      for (let i = 0; i < n; i++) {
        const ui = u[i], left = i > 0 ? u[i - 1] : ui, right = i < n - 1 ? u[i + 1] : ui;
        const react = kdt * ui * ((1 - ui) * (ui - a) - w[i]);
        released += react;
        v[i] = ui + r * (left - 2 * ui + right) + react;
        w[i] += wdt * (beta * ui - w[i]);
      }
      source += released * dx;
      const t = u; u = v; v = t;
      if (s % every === 0) {
        frames.push(Float32Array.from(u)); wframes.push(Float32Array.from(w));
        for (let i = 0; i < n; i++) { if (u[i] < lo) lo = u[i]; if (u[i] > hi) hi = u[i]; }
      }
    }
    return { frames, wframes, n, dx, dt, steps, T: opt.T, L: opt.L, d, lo, hi,
             storedChange: sum(u) - m0, netSource: source };
  }

  // Rightmost place where u crosses 1/2 going down, by linear interpolation.
  function frontPosition(u, dx) {
    for (let i = u.length - 2; i >= 0; i--)
      if (u[i] >= 0.5 && u[i + 1] < 0.5)
        return (i + 0.5 + (u[i] - 0.5) / (u[i] - u[i + 1])) * dx;
    return NaN;
  }

  /* Closed-form test: start on the exact front, switch recovery off, let it run,
     and compare the measured speed and shape with the formula. The time step
     shrinks like dx^2 here, so halving dx should divide the error by about 4. */
  function frontTest(p, dx) {
    const d = derive(p), L = 4, T = Math.min(0.5, 1.5 / Math.max(Math.abs(d.c), 1e-9));
    const x0 = d.c >= 0 ? 1.2 : 2.8;
    const s = simulate(p, { L, T, dx, nFrames: 30, recovery: false, cfl: 0.05,
                            init: x => exactFront(x, x0, d.ell) });
    const x1 = frontPosition(s.frames[10], s.dx), x2 = frontPosition(s.frames[30], s.dx);
    const speed = (x2 - x1) / (T * 20 / 30);
    let ss = 0;
    s.frames[30].forEach((u, i) => { ss += (u - exactFront((i + 0.5) * s.dx, x2, d.ell)) ** 2; });
    return { dx, speed, exact: d.c, error: Math.abs(speed - d.c),
             shape: Math.sqrt(ss * s.dx / d.ell) };   // rms misfit over one front length
  }

  const api = { derive, exactFront, simulate, frontPosition, frontTest };
  if (typeof module !== "undefined") module.exports = api; else root.SD = api;
})(typeof self !== "undefined" ? self : this);

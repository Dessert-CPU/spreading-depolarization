// Command-line version of the sanity checks. Run: node scripts/test_solver.js
const assert = require("assert"), SD = require("../solver.js");
const base = { K0: 4, Kth: 12, Kmax: 60, D: 2, k: 5 };

for (const Kth of [8, 12, 20, 40]) {
  const p = { ...base, Kth }, d = SD.derive(p);
  const r = [0.04, 0.02, 0.01, 0.005].map(dx => SD.frontTest(p, dx));
  console.log(`threshold ${Kth} mM: exact speed ${d.c.toFixed(4)} mm/min`);
  r.forEach((q, i) => console.log(`   dx ${q.dx}  speed ${q.speed.toFixed(4)}  error ${q.error.toExponential(2)}` +
    (i ? `  ratio ${(r[i - 1].error / q.error).toFixed(2)}` : "") + `  shape ${q.shape.toExponential(1)}`));
  assert(r[2].error < 0.02 * Math.abs(d.c));
  const ratio = r[1].error / r[2].error; assert(ratio > 3 && ratio < 5);
}
const s = SD.simulate(base, { L: 12, T: 6, dx: 0.01, nFrames: 240, recovery: true, beta: 1, tau: 4,
                              init: x => (x < 0.3 ? 1 : 0) });
assert(s.lo >= 0 && s.hi <= 1);
assert(Math.abs(s.storedChange - s.netSource) < 1e-9);
console.log("bounds and potassium budget hold; all checks passed");

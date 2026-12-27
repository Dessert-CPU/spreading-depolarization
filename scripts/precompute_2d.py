"""Pre-compute the 2D cortical-sheet cases for the viewer (writes data2d.js).

Same equations, units and scheme as solver.js, on a square no-flux sheet:
    u_t = D lap(u) + k u (1-u)(u-a) - k w u,   w_t = (beta u - w)/tau
A masked disc is dead tissue (infarct core); no potassium crosses its edge.
Run:  python scripts/precompute_2d.py      (needs numpy and numba, about six minutes on two cores)
"""
import base64, gzip, json, pathlib, time
import numpy as np
from numba import njit, prange

K0, KTH, KMAX = 4.0, 12.0, 60.0          # mM
D, K = 2.0 * 0.06, 5.0 * 60              # mm^2/min, 1/min
BETA, TAU = 1.0, 4.0                     # -, min
A = (KTH - K0) / (KMAX - K0)
SIDE, DX, DT = 14.0, 0.02, 2.5e-4        # mm, mm, min
SHRINK = 5                               # keep every 5 x 5 block as one pixel


@njit(parallel=True, fastmath=True)
def advance(u, v, w, open_x, open_y, live, r, kdt, a, wdt, beta, steps):
    """Take `steps` (even) explicit Euler steps; faces touching dead cells carry no flux."""
    n = u.shape[0]
    for s in range(steps):
        p, q = (u, v) if s % 2 == 0 else (v, u)
        for i in prange(1, n - 1):
            for j in range(1, n - 1):
                c = p[i, j]
                flux = (open_y[i, j] * (p[i + 1, j] - c) + open_y[i - 1, j] * (p[i - 1, j] - c)
                        + open_x[i, j] * (p[i, j + 1] - c) + open_x[i, j - 1] * (p[i, j - 1] - c))
                q[i, j] = c + live[i, j] * (r * flux + kdt * c * ((1 - c) * (c - a) - w[i, j]))
                w[i, j] += live[i, j] * wdt * (beta * c - w[i, j])


def run(core_radius, stimulus, blocked, minutes, every):
    """Return uint8 frames of u (0..200 = 0..1, 255 = dead tissue)."""
    n = int(round(SIDE / DX)) + 2                       # one dead ghost cell on each side
    s = (np.arange(n) - 0.5) * DX - SIDE / 2
    x, y = np.meshgrid(s, s)
    live = (np.hypot(x, y) >= core_radius)
    live[[0, -1], :] = live[:, [0, -1]] = False
    f = np.float32
    open_x, open_y = np.zeros((n, n), f), np.zeros((n, n), f)
    open_x[:, :-1] = live[:, :-1] & live[:, 1:]
    open_y[:-1, :] = live[:-1, :] & live[1:, :]
    u = (stimulus(x, y) & live).astype(f)
    w = (0.4 * (blocked(x, y) & live)).astype(f)        # 0.4 is refractory: no wave can enter
    v, lv = u.copy(), live.astype(f)
    steps = int(round(every / DT)); steps += steps % 2
    m, out = (n - 2) // SHRINK, []
    dead = ~live[1:-1, 1:-1].reshape(m, SHRINK, m, SHRINK).any(axis=(1, 3))
    for k in range(int(round(minutes / every)) + 1):
        if k:
            advance(u, v, w, open_x, open_y, lv, f(D * DT / DX**2), f(K * DT), f(A),
                    f(DT / TAU), f(BETA), steps)
        small = u[1:-1, 1:-1].reshape(m, SHRINK, m, SHRINK).mean(axis=(1, 3))
        img = np.clip(np.round(small * 200), 0, 200).astype(np.uint8)
        img[dead] = 255
        out.append(img)
    return np.array(out)


def never(x, y): return np.zeros_like(x, bool)
def spot(cx, cy, r=0.4): return lambda x, y: np.hypot(x - cx, y - cy) < r
def two(x, y): return spot(-3.5, 0)(x, y) | spot(3.5, 0)(x, y)
def rim(x, y): return (np.abs(x) < 0.4) & (y < 0) & (y > -4.5)   # strip from core outward, below it
def left_of_rim(x, y): return (x <= -0.4) & (x > -2.6) & (y < 0)  # refractory patch: one-way block

CASES = {
    "collide": dict(core_radius=0.0, stimulus=two, blocked=never, minutes=5.0, every=0.05),
    "wrap":    dict(core_radius=2.5, stimulus=spot(0, -3.2), blocked=never, minutes=7.0, every=0.05),
    "cycle":   dict(core_radius=2.5, stimulus=rim, blocked=left_of_rim, minutes=24.0, every=0.1),
}

if __name__ == "__main__":
    data = {"side": SIDE, "dx": DX, "dt": DT}
    for name, case in CASES.items():
        t = time.time(); fr = run(**case)
        live = fr[-1][fr[-1] != 255]
        print(name, fr.shape, f"{time.time()-t:.0f}s", "active fraction at end", (live > 100).mean().round(3))
        data[name] = {"shape": fr.shape, "every": case["every"], "core": case["core_radius"],
                      "gz": base64.b64encode(gzip.compress(fr.tobytes(), 9)).decode()}
    out = pathlib.Path(__file__).resolve().parent.parent / "data2d.js"
    out.write_text("window.SHEETS=" + json.dumps(data) + ";\n")
    print("wrote", out, out.stat().st_size // 1024, "KB")

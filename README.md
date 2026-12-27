# Spreading depolarization viewer (MECH0790 Homework 1)

A web page that solves the Hodgkin–Grafstein model of spreading depolarization, a slow potassium wave in the cortex.

- `index.html`, `style.css`, `app.js`: the page, its controls, plots and sanity checks
- `solver.js`: the 1D finite-difference solver, the exact front, and the closed-form test
- `data2d.js`: pre-computed 2D cases, written by `scripts/precompute_2d.py`

## Reproduce

- Open `index.html` in a browser. There is nothing to install or build.
- Run the checks from the command line: `node scripts/test_solver.js`
- Rebuild the 2D cases: `pip install numpy numba`, then `python scripts/precompute_2d.py` (about six minutes on two cores)

Sources are listed at the bottom of the page.

AI use: the code was written with Claude (Anthropic).

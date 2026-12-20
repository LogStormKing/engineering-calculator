// Numerical methods behind ∫, d/dx and SOLVE. f is a real function that may throw or return NaN
// outside its domain. Each method gives a trustworthy number or throws, never a plausible wrong one.

const mathError = () => new Error('Math ERROR');

/** f with every failure turned into NaN, except unknown names: those are the user's typo. */
function quiet(f) {
  return (x) => {
    try {
      const y = f(x);
      return Number.isFinite(y) ? y : NaN;
    } catch (e) {
      if (/Undefined/.test(e?.message)) throw e;
      return NaN;
    }
  };
}

// ---- ∫ ----

// Gauss–Kronrod 7/15 nodes and weights.
const XK = [0.991455371120813, 0.949107912342759, 0.864864423359769, 0.741531185599394,
  0.586087235467691, 0.405845151377397, 0.207784955007898, 0];
const WK = [0.022935322010529, 0.063092092629979, 0.104790010322250, 0.140653259715525,
  0.169004726639267, 0.190350578064785, 0.204432940075298, 0.209482141084728];
const WG = [0.129484966168870, 0.279705391489277, 0.381830050505119, 0.417959183673469];

function gk15(f, a, b) {
  const c = (a + b) / 2;
  const h = (b - a) / 2;
  const mid = f(c);
  let kr = WK[7] * mid;
  let ga = WG[3] * mid;
  for (let i = 0; i < 7; i++) {
    const dx = h * XK[i];
    const s = f(c - dx) + f(c + dx);
    kr += WK[i] * s;
    if (i % 2 === 1) ga += WG[(i - 1) / 2] * s;
  }
  if (!Number.isFinite(kr)) throw mathError();
  return { a, b, val: kr * h, err: Math.abs((kr - ga) * h) };
}

const PANELS = 8;
const MAX_DEPTH = 40;
const MAX_INTERVALS = 20000;

/**
 * ∫ f dx from a to b: adaptive Gauss–Kronrod. Where the subdivision never settles there is a
 * singularity; then double-exponential quadrature decides whether the integral converges.
 */
export function integrate(f, a, b) {
  if (a === b) return 0;
  const h = (b - a) / PANELS;
  const todo = [];
  for (let i = 0; i < PANELS; i++) todo.push({ ...gk15(f, a + i * h, i === PANELS - 1 ? b : a + (i + 1) * h), depth: 0 });
  // Tolerance relative to the size of f, so integrals of very small quantities are accurate too.
  const tol = 1e-13 * todo.reduce((s, p) => s + Math.abs(p.val), 0);

  let total = 0;
  let size = 0;
  let unresolved = 0;
  let intervals = PANELS;
  while (todo.length) {
    const p = todo.pop();
    const settled = p.err <= Math.max(tol, 1e-14 * Math.abs(p.val));
    if (settled || p.depth >= MAX_DEPTH || intervals >= MAX_INTERVALS) {
      total += p.val;
      size += Math.abs(p.val);
      if (!settled) unresolved += p.err;
      continue;
    }
    const m = (p.a + p.b) / 2;
    todo.push({ ...gk15(f, p.a, m), depth: p.depth + 1 }, { ...gk15(f, m, p.b), depth: p.depth + 1 });
    intervals += 2;
  }
  if (unresolved <= 1e-11 * size) return total;
  const de = doubleExponential(f, a, b);
  if (de !== null) return de;
  if (unresolved <= 1e-5 * size) return total;
  throw mathError();
}

/**
 * Tanh–sinh quadrature, made for singularities at the ends of the interval.
 * Returns null when it does not converge (a divergent integral, or a singularity inside).
 */
function doubleExponential(f, a, b) {
  const g = quiet(f);
  const half = (b - a) / 2;
  // One node: distance from the nearer end keeps full precision next to a and b.
  const term = (t) => {
    const u = (Math.PI / 2) * Math.sinh(Math.abs(t));
    const gap = (2 * half) / (1 + Math.exp(2 * u)); // signed distance to the end
    const x = t < 0 ? a + gap : b - gap;
    if (gap === 0 || x === a || x === b) return null;
    return (g(x) * half * (Math.PI / 2) * Math.cosh(t)) / Math.cosh(u) ** 2;
  };
  let previous = null;
  for (let step = 0.5; step >= 1 / 128; step /= 2) {
    let sum = term(0);
    for (const side of [-1, 1]) {
      let last = 0;
      for (let k = 1; k * step < 6.1; k++) {
        const y = term(side * k * step);
        if (y === null) break;
        if (Number.isNaN(y)) return null;
        sum += y;
        last = y;
      }
      // The terms must die out towards the end; for 1/x they never do.
      if (Math.abs(last) > 1e-7 * Math.abs(sum)) return null;
    }
    sum *= step;
    if (previous !== null && Math.abs(sum - previous) <= 1e-11 * Math.abs(sum)) return sum;
    previous = sum;
  }
  return null;
}

// ---- d/dx ----

/**
 * Five-point central difference, with the step chosen per point: the best one depends on how close
 * a is to the edge of the domain. The estimate that changes least between steps wins.
 */
function bestSlope(g, a, fa) {
  let best = null;
  let previous = null;
  for (let h = 1e-2 * Math.max(1, Math.abs(a)), i = 0; i < 24; i++, h /= 3) {
    const p1 = g(a + h); const m1 = g(a - h); const p2 = g(a + 2 * h); const m2 = g(a - 2 * h);
    const d = (8 * (p1 - m1) - (p2 - m2)) / (12 * h);
    if (!Number.isFinite(d)) { previous = null; continue; }
    // Rounding in f itself, and in x ± h.
    const size = Math.max(Math.abs(fa), Math.abs(p1), Math.abs(m1), Math.abs(p2), Math.abs(m2));
    const noise = (Number.EPSILON * (size + Math.abs(a * d))) / h;
    if (previous !== null) {
      const err = Math.abs(d - previous) + noise;
      if (!best || err < best.err) best = { d, err, noise };
    }
    previous = d;
  }
  return best;
}

/** d/dx f at a. A point without a derivative (a corner, an edge, a pole) is a Math ERROR. */
export function derivativeAt(f, a) {
  const g = quiet(f);
  const fa = g(a);
  if (Number.isNaN(fa)) throw mathError();
  const best = bestSlope(g, a, fa);
  if (!best || best.err > 1e-4 * Math.max(Math.abs(best.d), 1e-3 * Math.abs(fa), 1e-12)) throw mathError();
  return Math.abs(best.d) <= 4 * best.noise ? 0 : best.d;
}

// ---- SOLVE ----

/** Is f(x) ≈ 0 a real root? Near a root f is much larger than at it; on a tail like 1/x it is not. */
function isRoot(g, x) {
  const y = Math.abs(g(x));
  if (Number.isNaN(y)) return false;
  const d = 1e-3 * Math.max(Math.abs(x), x === 0 ? 1 : 1e-300);
  const around = [g(x - d), g(x + d)].filter((v) => !Number.isNaN(v)).map(Math.abs);
  return around.length > 0 && y <= 1e-3 * Math.max(...around) && Math.max(...around) > 0;
}

/** 0.9999999999998 → 1 when the rounder value fits the equation at least as well. */
function polish(g, x) {
  const y = Math.abs(g(x));
  for (let digits = 3; digits <= 12; digits++) {
    const r = Number(x.toPrecision(digits));
    if (Math.abs(r - x) <= 1e-4 * Math.abs(x) && Math.abs(g(r)) <= y) return r;
  }
  return x;
}

/** Newton's method that shortens a step when it would overflow, leave the domain or get worse. */
function newtonFrom(g, start) {
  let x = start;
  let y = g(x);
  for (let i = 0; i < 200 && !Number.isNaN(y); i++) {
    if (y === 0) return x;
    const d = bestSlope(g, x, y)?.d ?? NaN; // rough is fine here, the step is checked below
    if (!Number.isFinite(d) || d === 0) return x;
    let step = -y / d;
    let next = x + step;
    let yNext = g(next);
    for (let k = 0; k < 60 && !(Math.abs(yNext) < Math.abs(y)); k++) {
      step /= 2;
      next = x + step;
      yNext = g(next);
    }
    if (!(Math.abs(yNext) < Math.abs(y)) || next === x) return x; // as good as it gets
    x = next;
    y = yNext;
  }
  return x;
}

/** Look outwards from guess for a change of sign and bisect it. */
function bracketFrom(g, guess) {
  const offsets = [0];
  for (let k = -6; k <= 9; k++) for (const m of [1, 2, 5]) offsets.push(m * 10 ** k);
  for (const side of [1, -1]) {
    let a = null;
    for (const o of offsets) {
      const b = { x: guess + side * o, y: g(guess + side * o) };
      if (a && !Number.isNaN(a.y) && !Number.isNaN(b.y) && a.y * b.y < 0) {
        let [lo, hi] = [a, b];
        for (let i = 0; i < 200; i++) {
          const x = (lo.x + hi.x) / 2;
          const y = g(x);
          if (x === lo.x || x === hi.x || Number.isNaN(y)) break;
          if (y * lo.y > 0) lo = { x, y }; else hi = { x, y };
        }
        const x = Math.abs(lo.y) < Math.abs(hi.y) ? lo.x : hi.x;
        if (isRoot(g, x)) return x; // a pole also changes sign
      }
      a = b;
    }
  }
  return null;
}

/** SOLVE: x with f(x) = 0, searched from guess. Throws "Can't Solve" when none is found. */
export function newton(f, guess) {
  const g = quiet(f);
  if (g(guess) === 0) return guess;
  for (const start of [guess, guess + 1, guess - 1, guess * 10 + 1, -guess * 10 - 1, 0.5]) {
    const x = newtonFrom(g, start);
    if (isRoot(g, x)) return polish(g, x);
    if (Math.abs(x) < 1e-6 && g(0) === 0 && isRoot(g, 0)) return 0; // creeping up on a multiple root at 0
  }
  const x = bracketFrom(g, guess);
  if (x !== null) return polish(g, x);
  throw new Error("Can't Solve");
}

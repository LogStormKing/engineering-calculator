// Calculator engine shared by typed mode and keypad mode.
// Numeric work: math.js. Symbolic work (EXTRA): nerdamer.
import { create, all } from 'mathjs';
import nerdamer from 'nerdamer';
import { formatValue, display, DISPLAY_DIGITS } from './format.js';
import {
  solveLinear, polyRoots, statSummary, estimateX, estimateY, normalP, normalQ, normalR,
  CONSTANTS, convert,
} from './modes.js';

// Functions that are NOT on the fx-991ES Plus. Results using them get an EXTRA badge.
export const EXTRA_FUNCS = ['diff', 'integrate', 'expand', 'factor', 'simplify', 'limit', 'ssolve'];

export const MEMORY_VARS = ['A', 'B', 'C', 'D', 'E', 'F', 'X', 'Y', 'M'];
const ANGLE_TO_RAD = { DEG: Math.PI / 180, RAD: 1, GRA: Math.PI / 200 };

export function createEngine() {
  const math = create(all);
  const state = {
    angle: 'DEG',
    scope: new Map(),
  };
  // Casio memory variables start at 0.
  for (const v of MEMORY_VARS) state.scope.set(v, 0);
  state.scope.set('Ans', 0);

  const k = () => ANGLE_TO_RAD[state.angle];
  const original = { arg: math.arg, log: math.log, sin: math.sin, cos: math.cos, tan: math.tan, asin: math.asin, acos: math.acos, atan: math.atan };
  const toRad = (x) => (typeof x === 'number' ? x * k() : math.multiply(x, k()));
  const fromRad = (x) => (typeof x === 'number' ? x / k() : math.divide(x, k()));
  // Exact zeros like Casio: sin(180°) = 0, not 1.2e-16.
  const clean = (y) => (typeof y === 'number' && Math.abs(y) < 1e-15 ? 0 : y);

  math.import(
    {
      sin: (x) => clean(original.sin(toRad(x))),
      cos: (x) => clean(original.cos(toRad(x))),
      tan: (x) => {
        if (typeof x === 'number' && Math.abs(Math.cos(x * k())) < 1e-15) throw new Error('Math ERROR');
        return clean(original.tan(toRad(x)));
      },
      asin: (x) => fromRad(original.asin(x)),
      acos: (x) => fromRad(original.acos(x)),
      atan: (x) => fromRad(original.atan(x)),
      // Casio: log(x) is base 10, log(a, b) is log base a of b, ln is natural.
      log: (a, b) => (b === undefined ? math.log10(a) : math.divide(original.log(b), original.log(a))),
      ln: (x) => original.log(x),
      nPr: (n, r) => math.permutations(n, r),
      nCr: (n, r) => math.combinations(n, r),
      // Pol / Rec: like the Casio, the two results also go to X and Y.
      Pol: (x, y) => {
        const r = Math.hypot(x, y);
        if (r === 0) throw new Error('Math ERROR');
        const t = clean(Math.atan2(y, x) / k());
        state.scope.set('X', r);
        state.scope.set('Y', t);
        return math.matrix([r, t]);
      },
      Rec: (r, t) => {
        const x = clean(r * Math.cos(t * k()));
        const y = clean(r * Math.sin(t * k()));
        state.scope.set('X', x);
        state.scope.set('Y', y);
        return math.matrix([x, y]);
      },
      // Rnd: round to what the display shows (Fix n decimals, Sci n digits, Norm 10 digits).
      Rnd: (x) => {
        if (display.kind === 'fix') return Number(x.toFixed(display.n));
        return Number(x.toPrecision(display.kind === 'sci' ? display.n : DISPLAY_DIGITS));
      },
      // DRG▶: 90° / (π/2)ʳ / 100ᵍ entered in a unit other than the current one.
      fromDeg: (x) => x * (Math.PI / 180) / k(),
      fromRad: (x) => x / k(),
      fromGra: (x) => x * (Math.PI / 200) / k(),
      Ran: () => Math.round(Math.random() * 1000) / 1000,
      RanInt: (a, b) => a + Math.floor(Math.random() * (b - a + 1)),
      // Abs of a vector is its length (VECTOR mode); otherwise element-wise absolute value.
      Abs: (x) => (isVector(x) ? math.norm(x) : math.abs(x)),
      // Casio ˣ√ key: index first, then radicand. xroot(3, -8) = -2.
      xroot: (n, x) => math.nthRoot(x, n),

      // ---- CMPLX ----
      polar: (r, t) => math.complex({ r, phi: t * k() }), // r∠θ, θ in the current angle unit
      arg: (z) => clean(original.arg(z) / k()),
      Conjg: (z) => math.conj(z),

      // ---- VECTOR ----
      // Casio: VctA × VctB is the cross product; 2-D vectors are treated as (x, y, 0).
      vmul: (a, b) => {
        if (isVector(a) && isVector(b)) return math.matrix(math.cross(to3(a), to3(b)));
        return math.multiply(a, b);
      },
      Dot: (a, b) => math.dot(a, b),
      Trn: (m) => math.transpose(m),

      // ---- EQN (typed mode helpers) ----
      eqn: (rows) => math.matrix(solveLinear(toArr(rows))),
      roots: (...c) => polyRoots(c.map(Number), math).map((r) => (r.im ? math.complex(r.re, r.im) : r.re)),

      // ---- STAT ----
      stat: (name) => {
        const v = statValues()[name];
        if (v === undefined || Number.isNaN(v)) throw new Error('Math ERROR');
        return v;
      },
      yhat: (x) => estimateY(state.stat.type, statValues(), x),
      xhat: (y) => {
        const r = estimateX(state.stat.type, statValues(), y);
        if (Array.isArray(r)) throw new Error('Math ERROR'); // quadratic: use xhat1 / xhat2
        return r;
      },
      xhat1: (y) => estimateX('quad', statValues(), y)[0],
      xhat2: (y) => estimateX('quad', statValues(), y)[1],
      // Typed mode: reg("lin", xs, ys) → [A, B, r]; reg("quad", xs, ys) → [A, B, C].
      reg: (type, xs, ys) => {
        const s = statSummary(type, toArr(xs), toArr(ys));
        return math.matrix(type === 'quad' ? [s.A, s.B, s.C] : [s.A, s.B, s.r]);
      },
      P: (t) => normalP(t),
      Q: (t) => normalQ(t),
      R: (t) => normalR(t),
      tnorm: (x) => {
        const s = statValues();
        if (!s.sigmax) throw new Error('Math ERROR');
        return (x - s.xbar) / s.sigmax;
      },

      // ---- CONST / CONV / DMS ----
      CONST: (n) => {
        const c = CONSTANTS[n - 1];
        if (!c) throw new Error('Syntax ERROR');
        return c[2];
      },
      CONV: (n, x) => convert(n, x),
      dms: (d, m = 0, s = 0) => d + Math.sign(d || 1) * (m / 60 + s / 3600),
    },
    { override: true },
  );

  function isVector(x) {
    if (Array.isArray(x)) return x.length > 0 && !Array.isArray(x[0]);
    return !!x?.isMatrix && x.size().length === 1;
  }
  function to3(x) {
    const a = toArr(x);
    if (a.length === 2) return [...a, 0];
    if (a.length !== 3) throw new Error('Math ERROR');
    return a;
  }
  function toArr(x) { return x?.isMatrix ? x.toArray() : x; }

  // STAT data, set by the keypad's STAT editor (or setStat in typed mode via the keypad).
  let statCache = null;
  function statValues() {
    if (!state.stat) throw new Error('Math ERROR');
    if (!statCache) statCache = statSummary(state.stat.type, state.stat.xs, state.stat.ys, state.stat.fs ?? null);
    return statCache;
  }

  // ---- Calculus functions with an expression argument (rawArgs) ----
  // The integration/summation variable is x (or X if only X appears).
  function pickVar(node) {
    const names = new Set(node.filter((n) => n.isSymbolNode).map((n) => n.name));
    if (names.has('x')) return 'x';
    if (names.has('X')) return 'X';
    return 'x';
  }
  function makeFn(node, scope, name) {
    const code = node.compile();
    const local = new Map();
    for (const key of scope.keys()) local.set(key, scope.get(key));
    return (v) => {
      local.set(name, v);
      const y = code.evaluate(local);
      if (typeof y !== 'number') {
        const n = math.number(y);
        if (typeof n !== 'number') throw new Error('Math ERROR');
        return n;
      }
      return y;
    };
  }
  const num = (node, scope) => math.number(node.compile().evaluate(scope));

  function integral(args, _m, scope) {
    // A 4th argument (tolerance, LineIO on the Casio) is accepted and ignored: we always use 1e-12.
    if (args.length !== 3 && args.length !== 4) throw new Error('Syntax ERROR: integral(f, a, b)');
    const f = makeFn(args[0], scope, pickVar(args[0]));
    return integrate(f, num(args[1], scope), num(args[2], scope));
  }
  integral.rawArgs = true;

  function ddx(args, _m, scope) {
    if (args.length !== 2) throw new Error('Syntax ERROR: ddx(f, a)');
    const f = makeFn(args[0], scope, pickVar(args[0]));
    return derivativeAt(f, num(args[1], scope));
  }
  ddx.rawArgs = true;

  function seriesOp(op) {
    const fn = function (args, _m, scope) {
      if (args.length !== 3) throw new Error(`Syntax ERROR: ${op === 'sum' ? 'sigma' : 'product'}(f, a, b)`);
      const f = makeFn(args[0], scope, pickVar(args[0]));
      const a = num(args[1], scope);
      const b = num(args[2], scope);
      if (!Number.isInteger(a) || !Number.isInteger(b) || b < a) throw new Error('Math ERROR');
      let acc = op === 'sum' ? 0 : 1;
      for (let i = a; i <= b; i++) acc = op === 'sum' ? acc + f(i) : acc * f(i);
      return acc;
    };
    fn.rawArgs = true;
    return fn;
  }

  // solve(f) finds x with f(x) = 0. solve(f, guess) starts from guess.
  function solve(args, _m, scope) {
    if (args.length < 1 || args.length > 2) throw new Error('Syntax ERROR: solve(f, guess)');
    const name = pickVar(args[0]);
    const f = makeFn(args[0], scope, name);
    const guess = args.length === 2 ? num(args[1], scope) : math.number(scope.get(name) ?? 0);
    const root = newton(f, guess);
    scope.set(name, root); // Casio stores the solution in the variable.
    return root;
  }
  solve.rawArgs = true;

  math.import(
    { integral, ddx, sigma: seriesOp('sum'), product: seriesOp('prod'), solve },
    { override: true },
  );

  // ---- EXTRA: symbolic math via nerdamer ----
  const EXTRA_RE = new RegExp(`^\\s*(${EXTRA_FUNCS.join('|')})\\s*\\((.*)\\)\\s*$`, 's');
  function symbolic(fnName, inner) {
    if (fnName === 'ssolve') {
      const [eq, v = 'x'] = splitTopLevel(inner);
      const expr = eq.includes('=') ? eq.replace(/(.*)=(.*)/, '($1)-($2)') : eq;
      return nerdamer.solve(expr, v.trim()).text();
    }
    return nerdamer(`${fnName}(${inner})`).text();
  }

  function evaluate(input) {
    const text = input.trim();
    if (!text) return null;
    const m = text.match(EXTRA_RE);
    if (m) {
      try {
        return { ok: true, extra: true, text: symbolic(m[1], m[2]) };
      } catch (e) {
        return { ok: false, extra: true, error: niceError(e) };
      }
    }
    try {
      const value = math.evaluate(text, state.scope);
      const result = Array.isArray(value?.entries) ? value.entries.at(-1) : value; // "a=1; a+2"
      if (result === undefined || typeof result === 'function') {
        return { ok: true, extra: false, text: 'Done', value: result };
      }
      state.scope.set('Ans', result);
      return { ok: true, extra: false, value: result, text: formatValue(result, math) };
    } catch (e) {
      return { ok: false, extra: false, error: niceError(e) };
    }
  }

  return {
    math,
    evaluate,
    get angle() { return state.angle; },
    setAngle(a) {
      if (!(a in ANGLE_TO_RAD)) throw new Error(`Unknown angle mode ${a}`);
      state.angle = a;
    },
    getVar: (n) => state.scope.get(n),
    setVar: (n, v) => state.scope.set(n, v),
    /**
     * SOLVE for any variable: finds value of `name` making `code` zero, starting at `guess`.
     * The root is stored in the variable, like the Casio.
     */
    solveFor(code, name, guess) {
      const node = math.parse(code);
      const f = makeFn(node, state.scope, name);
      const root = newton(f, guess);
      state.scope.set(name, root);
      return root;
    },
    /** STAT data: { type: '1var'|'lin'|..., xs, ys, fs? (frequencies) } or null. */
    setStat(data) {
      state.stat = data;
      statCache = null;
    },
    statValues: () => statValues(),
    /** Memory variables (A–F, X, Y, M) used in an expression, in order of appearance. */
    varsIn(code) {
      const names = [];
      try {
        math.parse(code).traverse((node) => {
          if (node.isSymbolNode && MEMORY_VARS.includes(node.name) && !names.includes(node.name)) names.push(node.name);
        });
      } catch { /* syntax errors surface when evaluating */ }
      return names;
    },
  };
}

// ---- Numerical methods ----

// Adaptive Gauss–Kronrod (7/15 points).
const XK = [0.991455371120813, 0.949107912342759, 0.864864423359769, 0.741531185599394,
  0.586087235467691, 0.405845151377397, 0.207784955007898, 0];
const WK = [0.022935322010529, 0.063092092629979, 0.104790010322250, 0.140653259715525,
  0.169004726639267, 0.190350578064785, 0.204432940075298, 0.209482141084728];
const WG = [0.129484966168870, 0.279705391489277, 0.381830050505119, 0.417959183673469];

function gk15(f, a, b) {
  const c = (a + b) / 2;
  const h = (b - a) / 2;
  let kr = WK[7] * f(c);
  let ga = WG[3] * f(c);
  for (let i = 0; i < 7; i++) {
    const dx = h * XK[i];
    const s = f(c - dx) + f(c + dx);
    kr += WK[i] * s;
    if (i % 2 === 1) ga += WG[(i - 1) / 2] * s;
  }
  return [kr * h, Math.abs((kr - ga) * h)];
}

export function integrate(f, a, b, tol = 1e-12, depth = 0) {
  if (a === b) return 0;
  const [val, err] = gk15(f, a, b);
  if (!Number.isFinite(val)) throw new Error('Math ERROR');
  if (err <= Math.max(tol, 1e-14 * Math.abs(val)) || depth > 40) return val;
  const m = (a + b) / 2;
  return integrate(f, a, m, tol / 2, depth + 1) + integrate(f, m, b, tol / 2, depth + 1);
}

// Five-point central difference.
export function derivativeAt(f, a) {
  const h = 1e-3 * Math.max(1, Math.abs(a));
  const d = (-f(a + 2 * h) + 8 * f(a + h) - 8 * f(a - h) + f(a - 2 * h)) / (12 * h);
  if (!Number.isFinite(d)) throw new Error('Math ERROR');
  return d;
}

// Newton's method with numeric derivative; tries a few starting points if needed.
export function newton(f, guess) {
  const starts = [guess, guess + 1, guess - 1, guess * 10 + 1, -guess * 10 - 1, 0.5];
  for (const start of starts) {
    let x = start;
    for (let i = 0; i < 200; i++) {
      const y = f(x);
      if (Math.abs(y) < 1e-14) return x;
      const d = derivativeAt(f, x);
      if (!Number.isFinite(d) || d === 0) break;
      const next = x - y / d;
      if (!Number.isFinite(next)) break;
      if (Math.abs(next - x) <= 1e-15 * Math.max(1, Math.abs(x))) {
        if (Math.abs(f(next)) < 1e-9 * Math.max(1, Math.abs(next))) return next;
        break;
      }
      x = next;
    }
  }
  throw new Error("Can't Solve");
}

function splitTopLevel(s) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

function niceError(e) {
  const msg = String(e?.message ?? e);
  if (/^(Math ERROR|Syntax ERROR|Can't Solve)/.test(msg)) return msg;
  if (/Undefined symbol/.test(msg)) return `Syntax ERROR: ${msg}`;
  if (/Unexpected|Parenthesis|Value expected|Unexpected end/.test(msg)) return `Syntax ERROR: ${msg}`;
  return `Math ERROR: ${msg}`;
}

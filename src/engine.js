// Calculator engine shared by typed mode and keypad mode.
// Numeric work: math.js. Symbolic work (EXTRA): nerdamer.
import { create, all } from 'mathjs';
import nerdamer from 'nerdamer';
import { formatValue, toFraction, display, DISPLAY_DIGITS } from './format.js';
import { integrate, derivativeAt, newton } from './numeric.js';
import { equationSteps } from './steps.js';
import { normalizeInput, parseExpression, splitTopLevel } from './input.js';
import {
  solveLinear, polyRoots, statSummary, estimateX, estimateY, normalP, normalQ, normalR,
  CONSTANTS, convert,
} from './modes.js';

// Functions that are NOT on the fx-991ES Plus. Results using them get an EXTRA badge.
export const EXTRA_FUNCS = ['diff', 'integrate', 'expand', 'factor', 'simplify', 'limit', 'ssolve'];

export const MEMORY_VARS = ['A', 'B', 'C', 'D', 'E', 'F', 'X', 'Y', 'M'];

/** The Casio holds numbers below 10^100 and above 10^-99: beyond that Math ERROR, or 0. */
export function inCasioRange(x) {
  if (Math.abs(x) >= 1e100) throw new Error('Math ERROR');
  return Math.abs(x) < 1e-99 ? 0 : x;
}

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
  const original = { pow: math.pow, arg: math.arg, log: math.log, sin: math.sin, cos: math.cos, tan: math.tan, asin: math.asin, acos: math.acos, atan: math.atan };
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
      // Casio: 0^0 is an error, and a negative base with an odd root stays real: (-8)^(1/3) = -2.
      pow: (a, b) => {
        if (a === 0 && b === 0) throw new Error('Math ERROR');
        if (typeof a === 'number' && typeof b === 'number' && a < 0 && !Number.isInteger(b)) {
          const f = toFraction(b, 1000);
          if (f && f.d % 2 === 1) return (f.n % 2 ? -1 : 1) * (-a) ** b;
        }
        return original.pow(a, b);
      },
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
      if (y?.isComplex) {
        if (Math.abs(y.im) > 1e-14 * Math.abs(y.re)) throw new Error('Math ERROR');
        return y.re;
      }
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
    // A 4th argument (tolerance, LineIO on the Casio) is accepted and ignored: we always use the best we can.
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
  // nerdamer's log is the natural logarithm; ours is base 10 and ln is natural.
  function toNerdamer(text) {
    return parseExpression(math, text).transform((n) => {
      if (!n.isFunctionNode) return n;
      const call = (name, arg) => new math.FunctionNode(name, [arg]);
      if (n.fn.name === 'ln') return call('log', n.args[0]);
      if (n.fn.name !== 'log') return n;
      if (n.args.length === 1) return call('log10', n.args[0]);
      return new math.ParenthesisNode(new math.OperatorNode('/', 'divide', [call('log', n.args[1]), call('log', n.args[0])]));
    }).toString({ implicit: 'show' });
  }
  const fromNerdamer = (text) => text
    .replace(/\blog\(/g, 'ln(')
    .replace(/\blog10\(/g, 'log(')
    .replace(/\^-([\w.]+)/g, '^(-$1)');

  function symbolic(fnName, inner) {
    const args = splitTopLevel(inner);
    if (fnName === 'ssolve') {
      const [eq, v = 'x'] = args;
      // Polynomials with rational roots or square roots come out tidier from the worked solution.
      const roots = equationSteps(eq, v.trim())?.roots;
      if (roots?.length) return `{${roots.join(', ')}}`;
      const sides = eq.split('=').map(toNerdamer);
      const expr = sides.length > 1 ? `(${sides[0]})-(${sides[1]})` : sides[0];
      return fromNerdamer(nerdamer.solve(expr, v.trim()).text());
    }
    return fromNerdamer(nerdamer(`${fnName}(${args.map(toNerdamer).join(',')})`).text());
  }

  function evaluate(input) {
    const text = normalizeInput(input).trim();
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
      const value = parseExpression(math, text).compile().evaluate(state.scope);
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
    parse: (text) => parseExpression(math, text),
    /** Memory variables and Ans as text, so they survive closing the app (like the Casio's do). */
    saveMemory: () => JSON.stringify(
      Object.fromEntries([...MEMORY_VARS, 'Ans'].map((n) => [n, state.scope.get(n)])),
      math.replacer,
    ),
    restoreMemory(text) {
      let saved;
      try { saved = JSON.parse(text, math.reviver); } catch { return; }
      for (const n of [...MEMORY_VARS, 'Ans']) {
        const x = saved?.[n];
        if (typeof x === 'number' || x?.isComplex || x?.isMatrix) state.scope.set(n, x);
      }
    },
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
      const node = parseExpression(math, code);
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

function niceError(e) {
  const msg = String(e?.message ?? e);
  if (/^(Math ERROR|Syntax ERROR|Can't Solve)/.test(msg)) return msg;
  if (/Undefined symbol/.test(msg)) return `Syntax ERROR: ${msg}`;
  if (/Unexpected|Parenthesis|Value expected|Unexpected end/.test(msg)) return `Syntax ERROR: ${msg}`;
  return `Math ERROR: ${msg}`;
}

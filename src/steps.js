// EXTRA — worked solutions: derivatives rule by rule, and polynomial equations with rational numbers.
// Expressions are kept in a small normal form, so every step comes out simplified:
//   num { n, d }           rational number n/d
//   sym { name }
//   add { xs }             sum
//   mul { c, fs }          rational c times the product of { b, e } (base, exponent); a division is
//                          a factor with a negative exponent
//   fn  { name, arg }
import { create, all } from 'mathjs';
import { parseExpression } from './input.js';
import { toFraction } from './format.js';

class Unsupported extends Error {}

let shared = null;
const math = () => (shared ??= create(all));

// ---------- rational numbers ----------
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };

function num(n, d = 1) {
  if (d === 0) throw new Unsupported();
  if (Number.isInteger(n) && Number.isInteger(d)) {
    if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) throw new Unsupported();
    const g = (gcd(n, d) || 1) * Math.sign(d);
    return { t: 'num', n: n / g || 0, d: d / g };
  }
  return { t: 'num', n: n / d, d: 1 };
}
const fromNumber = (x) => {
  const f = toFraction(x);
  return f ? num(f.n, f.d) : num(x);
};
const qAdd = (a, b) => num(a.n * b.d + b.n * a.d, a.d * b.d);
const qMul = (a, b) => num(a.n * b.n, a.d * b.d);
const isNum = (x, v) => x.t === 'num' && (v === undefined || (x.n === v && x.d === 1));
const isInt = (x) => x.t === 'num' && x.d === 1 && Number.isInteger(x.n);

const ZERO = num(0);
const ONE = num(1);
const sym = (name) => ({ t: 'sym', name });
const call = (name, arg) => ({ t: 'fn', name, arg });

// ---------- building simplified expressions ----------
function add(...terms) {
  let c = ZERO;
  const groups = new Map(); // like terms by their text, in order of appearance
  for (const x of terms.flatMap((t) => (t.t === 'add' ? t.xs : [t]))) {
    if (x.t === 'num') { c = qAdd(c, x); continue; }
    const [k, rest] = x.t === 'mul' ? [x.c, mul({ ...x, c: ONE })] : [ONE, x];
    const key = show(rest);
    const g = groups.get(key);
    groups.set(key, { k: g ? qAdd(g.k, k) : k, rest });
  }
  const xs = [...groups.values()].filter((g) => g.k.n !== 0).map((g) => mul(g.k, g.rest));
  if (c.n !== 0) xs.push(c);
  if (!xs.length) return ZERO;
  return xs.length === 1 ? xs[0] : { t: 'add', xs };
}

function mul(...factors) {
  let c = ONE;
  const powers = new Map(); // exponents by base
  const put = (b, e) => {
    const key = show(b);
    const p = powers.get(key);
    powers.set(key, { b, e: p ? add(p.e, e) : e });
  };
  for (const x of factors) {
    if (x.t === 'num') c = qMul(c, x);
    else if (x.t === 'mul') { c = qMul(c, x.c); for (const f of x.fs) put(f.b, f.e); } else put(x, ONE);
  }
  if (c.n === 0) return ZERO;
  const fs = [...powers.values()].filter((f) => !isNum(f.e, 0));
  if (!fs.length) return c;
  if (c.n === 1 && c.d === 1 && fs.length === 1 && isNum(fs[0].e, 1)) return fs[0].b;
  return { t: 'mul', c, fs };
}

function pow(b, e) {
  if (isNum(e, 0)) return ONE;
  if (isNum(e, 1)) return b;
  if (isInt(e)) {
    if (b.t === 'num') {
      if (b.n === 0 && e.n < 0) throw new Unsupported();
      const k = Math.abs(e.n);
      const p = num(b.n ** k, b.d ** k);
      return e.n > 0 ? p : num(p.d, p.n);
    }
    if (b.t === 'mul') return mul(pow(b.c, e), ...b.fs.map((f) => pow(f.b, mul(f.e, e))));
  }
  return { t: 'mul', c: ONE, fs: [{ b, e }] };
}

const neg = (a) => mul(num(-1), a);
const div = (a, b) => mul(a, pow(b, num(-1)));

// ---------- reading ----------
const FUNCTIONS = new Set(['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'ln', 'log', 'sqrt', 'cbrt', 'abs']);

function read(node) {
  if (node.isParenthesisNode) return read(node.content);
  if (node.isConstantNode && typeof node.value === 'number') return fromNumber(node.value);
  if (node.isSymbolNode) return sym(node.name);
  if (node.isOperatorNode) {
    const [a, b] = node.args.map(read);
    switch (node.fn) {
      case 'add': return add(a, b);
      case 'subtract': return add(a, neg(b));
      case 'multiply': return mul(a, b);
      case 'divide': return div(a, b);
      case 'pow': return pow(a, b);
      case 'unaryMinus': return neg(a);
      case 'unaryPlus': return a;
      default: throw new Unsupported();
    }
  }
  if (node.isFunctionNode) {
    const args = node.args.map(read);
    const { name } = node.fn;
    if (name === 'exp' && args.length === 1) return pow(sym('e'), args[0]);
    if (name === 'log' && args.length === 2) return div(call('ln', args[1]), call('ln', args[0]));
    if (FUNCTIONS.has(name) && args.length === 1) return call(name, args[0]);
  }
  throw new Unsupported();
}

const parse = (text) => read(parseExpression(math(), text));

// ---------- writing ----------
const isSum = (x) => x.t === 'add';
const isAtom = (x) => x.t === 'sym' || x.t === 'fn' || (isInt(x) && x.n >= 0);

function showPower(b, e) {
  const base = isAtom(b) ? show(b) : `(${show(b)})`;
  if (isNum(e, 1)) return isSum(b) ? `(${show(b)})` : show(b);
  return `${base}^${isAtom(e) && e.t !== 'fn' ? show(e) : `(${show(e)})`}`;
}

function show(x) {
  switch (x.t) {
    case 'num': return x.d === 1 ? String(x.n) : `${x.n}/${x.d}`;
    case 'sym': return x.name;
    case 'fn': return `${x.name}(${show(x.arg)})`;
    case 'add': return x.xs.map(show).reduce((s, t) => (t.startsWith('-') ? `${s} - ${t.slice(1)}` : `${s} + ${t}`));
    default: {
      const below = (f) => f.e.t === 'num' && f.e.n < 0;
      const top = x.fs.filter((f) => !below(f)).map((f) => showPower(f.b, f.e));
      const bottom = x.fs.filter(below).map((f) => showPower(f.b, num(-f.e.n, f.e.d)));
      const k = Math.abs(x.c.n);
      if (k !== 1 || !top.length) top.unshift(String(k));
      if (x.c.d !== 1) bottom.unshift(String(x.c.d));
      const under = bottom.length > 1 ? `(${bottom.join('*')})` : bottom[0];
      return `${x.c.n < 0 ? '-' : ''}${top.join('*')}${under ? `/${under}` : ''}`;
    }
  }
}

// ---------- derivatives ----------
function has(x, name) {
  switch (x.t) {
    case 'num': return false;
    case 'sym': return x.name === name;
    case 'fn': return has(x.arg, name);
    case 'add': return x.xs.some((t) => has(t, name));
    default: return x.fs.some((f) => has(f.b, name) || has(f.e, name));
  }
}

const sq = (x) => pow(x, num(2));
// Derivative of each function with respect to its argument u.
const OUTER = {
  sin: (u) => call('cos', u),
  cos: (u) => neg(call('sin', u)),
  tan: (u) => pow(call('cos', u), num(-2)),
  asin: (u) => div(ONE, call('sqrt', add(ONE, neg(sq(u))))),
  acos: (u) => neg(div(ONE, call('sqrt', add(ONE, neg(sq(u)))))),
  atan: (u) => div(ONE, add(sq(u), ONE)),
  sinh: (u) => call('cosh', u),
  cosh: (u) => call('sinh', u),
  tanh: (u) => pow(call('cosh', u), num(-2)),
  ln: (u) => div(ONE, u),
  log: (u) => div(ONE, mul(u, call('ln', num(10)))),
  sqrt: (u) => div(ONE, mul(num(2), call('sqrt', u))),
  cbrt: (u) => div(ONE, mul(num(3), sq(call('cbrt', u)))),
  abs: (u) => div(u, call('abs', u)),
};

/**
 * d/dx of an expression, rule by rule, inner parts first.
 * Returns { steps: [{ rule, detail, of, result, text }], result }, or null for unsupported input.
 */
export function derivativeSteps(text, x = 'x') {
  const steps = [];
  const step = (rule, of, result, detail = '') => {
    const s = { rule, detail, of: show(of), result: show(result) };
    s.text = `d/d${x}[${s.of}] = ${s.result}`;
    if (!steps.some((p) => p.text === s.text)) steps.push(s);
    return result;
  };
  const D = (f) => {
    if (!has(f, x)) return ZERO;
    if (f.t === 'sym') return ONE;
    if (f.t === 'add') return step('Sum rule', f, add(...f.xs.map(D)), 'differentiate each term');
    if (f.t === 'fn') {
      const u = f.arg;
      const outer = OUTER[f.name](u);
      if (u.t === 'sym') return step(`Derivative of ${f.name}`, f, outer);
      const du = D(u);
      return step('Chain rule', f, mul(outer, du), `u = ${show(u)},  ${f.name}(u)' = ${show(OUTER[f.name](sym('u')))} · u',  u' = ${show(du)}`);
    }
    // A product: take constants out, then quotient, product or power rule.
    const fixed = f.fs.filter((p) => !has(p.b, x) && !has(p.e, x));
    const moving = f.fs.filter((p) => !fixed.includes(p));
    const product = (fs, c = ONE) => mul({ t: 'mul', c, fs });
    const k = product(fixed, f.c);
    if (!isNum(k, 1)) {
      const rest = product(moving);
      return step('Constant multiple rule', f, mul(k, D(rest)), `the constant ${show(k)} stays in front`);
    }
    if (moving.length > 1) {
      const below = moving.filter((p) => p.e.t === 'num' && p.e.n < 0);
      const quotient = below.length > 0 && below.length < moving.length;
      const u = product(quotient ? moving.filter((p) => !below.includes(p)) : moving.slice(0, 1));
      const v = quotient ? product(below.map((p) => ({ b: p.b, e: neg(p.e) }))) : product(moving.slice(1));
      const [du, dv] = [D(u), D(v)];
      const parts = `u = ${show(u)},  v = ${show(v)},  u' = ${show(du)},  v' = ${show(dv)}`;
      return quotient
        ? step('Quotient rule', f, div(add(mul(du, v), neg(mul(u, dv))), sq(v)), `(u/v)' = (u'·v − u·v')/v²;  ${parts}`)
        : step('Product rule', f, add(mul(du, v), mul(u, dv)), `(u·v)' = u'·v + u·v';  ${parts}`);
    }
    const { b, e } = moving[0];
    if (!has(e, x)) {
      const outer = mul(e, pow(b, add(e, num(-1))));
      if (b.t === 'sym') return step('Power rule', f, outer, `(${x}ⁿ)' = n·${x}ⁿ⁻¹ with n = ${show(e)}`);
      const du = D(b);
      return step('Power rule and chain rule', f, mul(outer, du), `(uⁿ)' = n·uⁿ⁻¹·u' with n = ${show(e)},  u = ${show(b)},  u' = ${show(du)}`);
    }
    const de = D(e);
    if (!has(b, x)) {
      if (b.t === 'sym' && b.name === 'e') return step('Exponential rule', f, mul(f, de), `(e^u)' = e^u · u' with u' = ${show(de)}`);
      return step('Exponential rule', f, mul(f, call('ln', b), de), `(a^u)' = a^u · ln(a) · u' with u' = ${show(de)}`);
    }
    const db = D(b);
    return step('Logarithmic differentiation', f, mul(f, add(mul(de, call('ln', b)), div(mul(e, db), b))), 'u^v = e^(v·ln(u)), so (u^v)\' = u^v · (v\'·ln(u) + v·u\'/u)');
  };
  try {
    const f = parse(text);
    const result = D(f);
    if (!steps.length) step(has(f, x) ? `d/d${x} of ${x} is 1` : 'The derivative of a constant is 0', f, result);
    return { steps, result: show(result) };
  } catch (e) {
    if (e instanceof Unsupported || e instanceof SyntaxError) return null;
    throw e;
  }
}

// ---------- polynomial equations ----------

/** Coefficients [c0, c1, …] as rationals. */
function poly(f, x) {
  const times = (a, b) => {
    const out = new Array(a.length + b.length - 1).fill(ZERO);
    a.forEach((p, i) => b.forEach((q, j) => { out[i + j] = qAdd(out[i + j], qMul(p, q)); }));
    return out;
  };
  if (f.t === 'num') return [f];
  if (f.t === 'sym' && f.name === x) return [ZERO, ONE];
  if (f.t === 'add') {
    const ps = f.xs.map((t) => poly(t, x));
    return Array.from({ length: Math.max(...ps.map((p) => p.length)) }, (_, i) => ps.reduce((s, p) => (p[i] ? qAdd(s, p[i]) : s), ZERO));
  }
  if (f.t === 'mul') {
    return f.fs.reduce((acc, p) => {
      if (!isInt(p.e) || p.e.n < 0 || p.e.n > 20) throw new Unsupported();
      const base = poly(p.b, x);
      let out = acc;
      for (let i = 0; i < p.e.n; i++) out = times(out, base);
      return out;
    }, [f.c]);
  }
  throw new Unsupported();
}

const showPoly = (c, x) => show(add(...c.map((k, i) => mul(k, pow(sym(x), num(i)))).reverse()));

/** √n = s·√r with r square-free. */
function splitSquare(n) {
  let s = 1;
  let r = n;
  for (let p = 2; p * p <= r; p++) while (r % (p * p) === 0) { r /= p * p; s *= p; }
  return [s, r];
}

/** (p ± s·√r)/d as text, with i when the discriminant was negative. */
function showRoot(p, sign, s, r, d, imaginary) {
  let part;
  if (r === 1) part = imaginary ? `${s === 1 ? '' : s}i` : String(s);
  else part = `${s === 1 ? '' : `${s}*`}sqrt(${r})${imaginary ? '*i' : ''}`;
  const top = p === 0 ? `${sign < 0 ? '-' : ''}${part}` : `${p} ${sign < 0 ? '-' : '+'} ${part}`;
  if (d === 1) return top;
  return p === 0 ? `${top}/${d}` : `(${top})/${d}`;
}

/** A rational root n/d of a polynomial with whole-number coefficients, or null. */
function rationalRoot(c) {
  if (c[0] === 0) return [0, 1];
  const divisors = (n) => {
    const out = [];
    const m = Math.abs(n);
    if (m > 1e9) throw new Unsupported();
    for (let i = 1; i * i <= m; i++) if (m % i === 0) out.push(i, m / i);
    return [...new Set(out)].sort((a, b) => a - b);
  };
  for (const d of divisors(c.at(-1))) {
    for (const n of divisors(c[0])) {
      for (const p of [n, -n]) {
        if (gcd(p, d) !== 1) continue;
        const value = c.reduceRight((acc, k) => qAdd(qMul(acc, num(p, d)), num(k)), ZERO);
        if (value.n === 0) return [p, d];
      }
    }
  }
  return null;
}

/** c(x) / (d·x − n), known to leave no remainder. */
function divideOut(c, [n, d]) {
  const out = new Array(c.length - 1).fill(0);
  let carry = 0;
  for (let i = c.length - 1; i > 0; i--) {
    out[i - 1] = (c[i] + carry) / d;
    carry = out[i - 1] * n;
  }
  return out;
}

/**
 * Solve "left = right" (or "expression" = 0) for x when it is a polynomial with rational numbers.
 * Returns { steps: [{ rule, text }], roots: [text] }, or null when there is no exact method here.
 */
export function equationSteps(text, x = 'x') {
  try {
    const sides = text.split('=').map(parse);
    if (sides.length > 2) return null;
    const [left, right = ZERO] = sides;
    const steps = [];
    const step = (rule, line) => { if (steps.at(-1)?.text !== line) steps.push({ rule, text: line }); };
    step('The equation', `${show(left)} = ${show(right)}`);

    const c = poly(add(left, neg(right)), x);
    while (c.length > 1 && c.at(-1).n === 0) c.pop();
    step('Move everything to the left side', `${showPoly(c, x)} = 0`);
    if (c.length === 1) {
      step(c[0].n === 0 ? `True for every ${x}` : 'Never true: no solution', `${show(c[0])} = 0`);
      if (steps.length < 3) steps.push({ rule: c[0].n === 0 ? `True for every ${x}` : 'Never true: no solution', text: '' });
      return { steps, roots: [] };
    }

    // Whole-number coefficients, leading one positive, without a common factor (a linear equation
    // keeps it: 2x = 8 → x = 4 shows more than x = 4).
    const lcm = c.reduce((m, k) => (m * k.d) / gcd(m, k.d), 1);
    let w = c.map((k) => k.n * (lcm / k.d));
    const g = (w.length === 2 && lcm === 1 ? 1 : w.reduce(gcd, 0)) * Math.sign(w.at(-1));
    w = w.map((k) => k / g || 0);
    if (w.some((k) => !Number.isSafeInteger(k))) return null;
    const line = (p) => showPoly(p.map((k) => num(k)), x);
    step('Simplify the coefficients', `${line(w)} = 0`);

    const roots = [];
    const factors = [];
    while (w.length > 3) {
      const root = rationalRoot(w);
      if (!root) return null;
      w = divideOut(w, root);
      factors.push(`(${line([-root[0], root[1]])})`);
      roots.push(show(num(...root)));
      step(`Factor: ${x} = ${roots.at(-1)} is a root`, `${factors.join('*')}*(${line(w)}) = 0`);
    }
    if (factors.length) step('Solve the remaining factor', `${line(w)} = 0`);

    if (w.length === 2) {
      const [b, a] = w;
      step(`Keep ${x} on the left`, `${line([0, a])} = ${-b}`);
      const root = show(num(-b, a));
      if (a !== 1) step(`Divide by ${a}`, `${x} = ${root}`);
      roots.push(root);
    } else {
      const [cc, b, a] = w;
      const D = b * b - 4 * a * cc;
      if (!Number.isSafeInteger(D)) return null;
      const paren = (n) => (n < 0 ? `(${n})` : String(n));
      const meaning = D > 0 ? 'two real roots' : D === 0 ? 'one double root' : 'two complex roots';
      step(`Discriminant b² − 4ac: ${meaning}`, `${paren(b)}^2 - 4*${a}*${paren(cc)} = ${D}`);
      step(`Quadratic formula ${x} = (−b ± √D)/(2a)`, `${x} = (${-b || 0} ± sqrt(${D}))/${2 * a}`);
      const [s, r] = splitSquare(Math.abs(D));
      const found = [];
      if (D >= 0 && r <= 1) for (const sign of [1, -1]) found.push(show(num(-b + sign * s * (D ? 1 : 0), 2 * a)));
      else {
        const k = gcd(gcd(b, s), 2 * a);
        for (const sign of [1, -1]) found.push(showRoot(-b / k || 0, sign, s / k, r, (2 * a) / k, D < 0));
      }
      const unique = [...new Set(found)];
      step(unique.length > 1 ? 'The two roots' : 'The root', unique.map((q) => `${x} = ${q}`).join('   or   '));
      roots.push(...unique);
    }
    return { steps, roots: [...new Set(roots)] };
  } catch (e) {
    if (e instanceof Unsupported || e instanceof SyntaxError) return null;
    throw e;
  }
}

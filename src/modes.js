// Pure math behind the fx-991ES Plus modes: EQN, STAT, BASE-N, CONST, CONV, DMS, ENG.
// No DOM here, so everything can be unit-tested.

const EPS = 1e-12;
const mathErr = () => new Error('Math ERROR');

// ---------------- EQN ----------------

/**
 * Solve a linear system given as augmented rows: [[a, b, c], [d, e, f]] or 3×4.
 * Throws "Infinite Sol" or "No Solution" like the Casio.
 */
export function solveLinear(rows) {
  const n = rows.length;
  const m = rows.map((r) => r.slice());
  let rank = 0;
  const pivotCols = [];
  for (let col = 0; col < n && rank < n; col++) {
    let p = rank;
    for (let r = rank + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[p][col])) p = r;
    const scale = Math.max(...m.map((r) => Math.abs(r[col])), 1);
    if (Math.abs(m[p][col]) <= EPS * scale) continue;
    [m[rank], m[p]] = [m[p], m[rank]];
    for (let r = 0; r < n; r++) {
      if (r === rank) continue;
      const f = m[r][col] / m[rank][col];
      for (let c = col; c <= n; c++) m[r][c] -= f * m[rank][c];
    }
    pivotCols.push(col);
    rank++;
  }
  if (rank < n) {
    const inconsistent = m.slice(rank).some((r) => Math.abs(r[n]) > 1e-9 * Math.max(1, ...rows.map((x) => Math.abs(x[n]))));
    throw new Error(inconsistent ? 'No Solution' : 'Infinite Sol');
  }
  const x = new Array(n);
  pivotCols.forEach((col, i) => { x[col] = clean(m[i][n] / m[i][col]); });
  return x;
}

/**
 * Roots of a·x² + b·x + c (coeffs [a, b, c]) or a·x³ + b·x² + c·x + d.
 * Returns [{ re, im }], real roots first. Order for quadratics matches the Casio: (−b + √D)/2a first.
 */
export function polyRoots(coeffs, math) {
  const [a] = coeffs;
  if (!a) throw mathErr();
  if (coeffs.length === 3) {
    const [, b, c] = coeffs;
    const D = b * b - 4 * a * c;
    if (D >= 0) {
      const s = Math.sqrt(D);
      return [{ re: clean((-b + s) / (2 * a)), im: 0 }, { re: clean((-b - s) / (2 * a)), im: 0 }];
    }
    const s = Math.sqrt(-D) / (2 * Math.abs(a));
    const re = clean(-b / (2 * a));
    return [{ re, im: s }, { re, im: -s }];
  }
  const [, b, c, d] = coeffs;
  const roots = math.polynomialRoot(d, c, b, a).map((r) => (typeof r === 'number'
    ? { re: clean(r), im: 0 }
    : { re: clean(r.re), im: Math.abs(r.im) < 1e-10 ? 0 : clean(r.im) }));
  // Polish real roots with Newton for full precision.
  for (const r of roots) {
    if (r.im !== 0) continue;
    let x = r.re;
    for (let i = 0; i < 5; i++) {
      const f = ((a * x + b) * x + c) * x + d;
      const df = (3 * a * x + 2 * b) * x + c;
      if (!df) break;
      x -= f / df;
    }
    r.re = clean(x);
  }
  // Real roots first, in increasing order; complex pair after.
  return roots.sort((p, q) => (p.im !== 0) - (q.im !== 0) || (p.im === 0 ? p.re - q.re : 0));
}

function clean(x) {
  if (Math.abs(x) < 1e-13) return 0;
  const r = Math.round(x);
  return Math.abs(x - r) < 1e-12 * Math.max(1, Math.abs(x)) ? r : x;
}

// ---------------- STAT ----------------

export const STAT_TYPES = [
  { id: '1var', label: '1-VAR' },
  { id: 'lin', label: 'A+BX' },
  { id: 'quad', label: '_+CX²' },
  { id: 'log', label: 'ln X' },
  { id: 'eexp', label: 'e^X' },
  { id: 'abexp', label: 'A·B^X' },
  { id: 'pow', label: 'A·X^B' },
  { id: 'inv', label: '1/X' },
];

/**
 * All Sum / Var / MinMax / Reg values for the data. ys is ignored for 1-VAR.
 * fs are the FREQ column values (STAT Frequency On); every row counts once when omitted.
 */
export function statSummary(type, xs, ys = [], fs = null) {
  const ws = fs ?? xs.map(() => 1);
  if (ws.some((w) => !(w >= 0))) throw mathErr();
  const n = ws.reduce((a, b) => a + b, 0);
  if (!xs.length || !n) throw mathErr();
  const sum = (f) => xs.reduce((acc, x, i) => acc + ws[i] * f(x, ys[i]), 0);
  const used = (arr) => arr.filter((_, i) => ws[i] > 0);
  const out = {
    n,
    sumx: sum((x) => x),
    sumx2: sum((x) => x * x),
    minX: Math.min(...used(xs)),
    maxX: Math.max(...used(xs)),
  };
  out.xbar = out.sumx / n;
  out.sigmax = Math.sqrt(Math.max(0, out.sumx2 / n - out.xbar ** 2));
  out.sx = n > 1 ? Math.sqrt(Math.max(0, (out.sumx2 - n * out.xbar ** 2) / (n - 1))) : NaN;
  if (type === '1var') return out;

  if (ys.length !== xs.length) throw mathErr();
  Object.assign(out, {
    sumy: sum((_x, y) => y),
    sumy2: sum((_x, y) => y * y),
    sumxy: sum((x, y) => x * y),
    sumx3: sum((x) => x ** 3),
    sumx2y: sum((x, y) => x * x * y),
    sumx4: sum((x) => x ** 4),
    minY: Math.min(...used(ys)),
    maxY: Math.max(...used(ys)),
  });
  out.ybar = out.sumy / n;
  out.sigmay = Math.sqrt(Math.max(0, out.sumy2 / n - out.ybar ** 2));
  out.sy = n > 1 ? Math.sqrt(Math.max(0, (out.sumy2 - n * out.ybar ** 2) / (n - 1))) : NaN;
  Object.assign(out, regression(type, xs, ys, ws));
  return out;
}

function linearFit(xs, ys, ws) {
  const n = ws.reduce((a, b) => a + b, 0);
  const mx = xs.reduce((a, x, i) => a + ws[i] * x, 0) / n;
  const my = ys.reduce((a, y, i) => a + ws[i] * y, 0) / n;
  let sxx = 0; let sxy = 0; let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxx += ws[i] * (xs[i] - mx) ** 2;
    sxy += ws[i] * (xs[i] - mx) * (ys[i] - my);
    syy += ws[i] * (ys[i] - my) ** 2;
  }
  if (sxx === 0) throw mathErr();
  const B = sxy / sxx;
  return { A: my - B * mx, B, r: syy === 0 ? NaN : sxy / Math.sqrt(sxx * syy) };
}

export function regression(type, xs, ys, ws = xs.map(() => 1)) {
  const ln = (arr) => arr.map((v) => { if (v <= 0) throw mathErr(); return Math.log(v); });
  const fit = (a, b) => linearFit(a, b, ws);
  switch (type) {
    case 'lin': return fit(xs, ys);
    case 'log': return fit(ln(xs), ys);
    case 'inv': return fit(xs.map((x) => { if (x === 0) throw mathErr(); return 1 / x; }), ys);
    case 'eexp': { const f = fit(xs, ln(ys)); return { A: Math.exp(f.A), B: f.B, r: f.r }; }
    case 'abexp': { const f = fit(xs, ln(ys)); return { A: Math.exp(f.A), B: Math.exp(f.B), r: f.r }; }
    case 'pow': { const f = fit(ln(xs), ln(ys)); return { A: Math.exp(f.A), B: f.B, r: f.r }; }
    case 'quad': {
      // Weighted normal equations for y = A + Bx + Cx².
      const s = (p, q = 0) => xs.reduce((acc, x, i) => acc + ws[i] * x ** p * ys[i] ** q, 0);
      const rows = [
        [s(0), s(1), s(2), s(0, 1)],
        [s(1), s(2), s(3), s(1, 1)],
        [s(2), s(3), s(4), s(2, 1)],
      ];
      let sol;
      try { sol = solveLinear(rows); } catch { throw mathErr(); }
      return { A: sol[0], B: sol[1], C: sol[2] };
    }
    default: throw new Error(`Unknown regression ${type}`);
  }
}

/** ŷ: estimated y for x. */
export function estimateY(type, reg, x) {
  const { A, B, C } = reg;
  switch (type) {
    case 'lin': return A + B * x;
    case 'quad': return A + B * x + C * x * x;
    case 'log': return A + B * Math.log(x);
    case 'eexp': return A * Math.exp(B * x);
    case 'abexp': return A * B ** x;
    case 'pow': return A * x ** B;
    case 'inv': return A + B / x;
    default: throw mathErr();
  }
}

/** x̂: estimated x for y. For quadratic regression returns [x̂1, x̂2]. */
export function estimateX(type, reg, y) {
  const { A, B, C } = reg;
  switch (type) {
    case 'lin': return (y - A) / B;
    case 'quad': {
      const D = B * B - 4 * C * (A - y);
      if (D < 0) throw mathErr();
      return [(-B + Math.sqrt(D)) / (2 * C), (-B - Math.sqrt(D)) / (2 * C)];
    }
    case 'log': return Math.exp((y - A) / B);
    case 'eexp': return Math.log(y / A) / B;
    case 'abexp': return Math.log(y / A) / Math.log(B);
    case 'pow': return (y / A) ** (1 / B);
    case 'inv': return B / (y - A);
    default: throw mathErr();
  }
}

// Normal distribution (STAT → Distr): P(t) = area left of t, R(t) = area right of t, Q(t) = area from 0 to |t|.
export function erf(x) {
  const ax = Math.abs(x);
  let r;
  if (ax < 2.5) {
    let term = ax;
    let sum = ax;
    for (let n = 1; n < 100; n++) {
      term *= (-ax * ax) / n;
      const add = term / (2 * n + 1);
      sum += add;
      if (Math.abs(add) < 1e-17 * Math.abs(sum)) break;
    }
    r = (2 / Math.sqrt(Math.PI)) * sum;
  } else {
    r = 1 - erfcLarge(ax);
  }
  return x < 0 ? -r : r;
}

// erfc for x >= 2.5 by continued fraction (Lentz).
function erfcLarge(x) {
  const tiny = 1e-300;
  let f = x;
  let C = x;
  let D = 0;
  for (let n = 1; n < 300; n++) {
    const an = n / 2;
    D = x + an * D;
    D = Math.abs(D) < tiny ? tiny : D;
    C = x + an / C;
    C = Math.abs(C) < tiny ? tiny : C;
    D = 1 / D;
    const delta = C * D;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return Math.exp(-x * x) / (f * Math.sqrt(Math.PI));
}

export const normalP = (t) => 0.5 * (1 + erf(t / Math.SQRT2));
export const normalR = (t) => 1 - normalP(t);
export const normalQ = (t) => Math.abs(normalP(t) - 0.5);

// ---------------- BASE-N ----------------
// 32-bit two's complement, like the Casio. BIN is limited to 16 bits.

export const BASES = { DEC: 10, HEX: 16, BIN: 2, OCT: 8 };

export function formatBase(value, base) {
  if (!Number.isInteger(value)) throw mathErr();
  if (base === 10) {
    if (value < -2147483648 || value > 2147483647) throw mathErr();
    return String(value);
  }
  if (base === 2) {
    if (value < -32768 || value > 32767) throw mathErr();
    return ((value & 0xffff) >>> 0).toString(2).padStart(16, '0');
  }
  if (value < -2147483648 || value > 4294967295) throw mathErr();
  const u = value >>> 0;
  return base === 16 ? u.toString(16).toUpperCase().padStart(8, '0') : u.toString(8).padStart(11, '0');
}

export function parseBase(digits, base) {
  const s = digits.toUpperCase();
  const valid = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^[0-9]+$/, 16: /^[0-9A-F]+$/ }[base];
  if (!valid.test(s)) throw new Error('Syntax ERROR');
  if (base === 10) {
    const v = Number(s);
    if (v > 2147483647) throw mathErr();
    return v;
  }
  const v = parseInt(s, base);
  if (base === 2) {
    if (s.length > 16) throw mathErr();
    return v >= 0x8000 ? v - 0x10000 : v;
  }
  if (v > 0xffffffff) throw mathErr();
  return v | 0;
}

/**
 * Evaluate BASE-N tokens. Token kinds used: num (digit or A–F), op (+ - * /), bop (and or xor xnor),
 * fn (Not( Neg(), open, close, var (Ans).
 * Precedence, high to low: Not/Neg, × ÷, + −, and, or/xor/xnor. Division truncates.
 */
export function evalBaseN(tokens, base, ans = 0) {
  let i = 0;
  const peek = () => tokens[i];
  const wrap = (v) => {
    if (!Number.isFinite(v)) throw mathErr();
    if (v > 2147483647 || v < -2147483648) throw mathErr();
    return v;
  };

  function primary() {
    const t = peek();
    if (!t) throw new Error('Syntax ERROR');
    if (t.k === 'num' || t.k === 'bp') {
      // A prefix d / h / b / o enters the next number in that base, whatever the current base.
      const b = t.k === 'bp' ? Number(tokens[i++].c) : base;
      let s = '';
      while (peek() && peek().k === 'num') s += tokens[i++].c;
      if (!s) throw new Error('Syntax ERROR');
      return parseBase(s, b);
    }
    if (t.k === 'var' && t.c === 'Ans') { i++; return ans; }
    if (t.k === 'open' || t.k === 'fn') {
      i++;
      const v = orExpr();
      if (peek() && peek().k === 'close') i++;
      if (t.k === 'fn') {
        if (t.c === 'Not(') return wrap(~v);
        if (t.c === 'Neg(') return wrap(-v);
        throw new Error('Syntax ERROR');
      }
      return v;
    }
    if (t.k === 'op' && t.c === '-') { i++; return wrap(-primary()); }
    throw new Error('Syntax ERROR');
  }
  function mul() {
    let v = primary();
    while (peek() && peek().k === 'op' && (peek().c === '*' || peek().c === '/')) {
      const op = tokens[i++].c;
      const r = primary();
      if (op === '*') v = wrap(v * r);
      else { if (r === 0) throw mathErr(); v = wrap(Math.trunc(v / r)); }
    }
    return v;
  }
  function add() {
    let v = mul();
    while (peek() && peek().k === 'op' && (peek().c === '+' || peek().c === '-')) {
      const op = tokens[i++].c;
      const r = mul();
      v = wrap(op === '+' ? v + r : v - r);
    }
    return v;
  }
  function andExpr() {
    let v = add();
    while (peek() && peek().k === 'bop' && peek().c === 'and') { i++; v &= add(); }
    return v;
  }
  function orExpr() {
    let v = andExpr();
    while (peek() && peek().k === 'bop' && peek().c !== 'and') {
      const op = tokens[i++].c;
      const r = andExpr();
      v = op === 'or' ? v | r : op === 'xor' ? v ^ r : ~(v ^ r);
    }
    return v;
  }

  const v = orExpr();
  if (i < tokens.length) throw new Error('Syntax ERROR');
  // BIN works on 16 bits on the Casio.
  if (base === 2 && (v < -32768 || v > 32767)) throw mathErr();
  return v;
}

// ---------------- CONST (CODATA 2018) ----------------

export const CONSTANTS = [
  ['mp', 'proton mass', 1.67262192369e-27, 'kg'],
  ['mn', 'neutron mass', 1.67492749804e-27, 'kg'],
  ['me', 'electron mass', 9.1093837015e-31, 'kg'],
  ['mμ', 'muon mass', 1.883531627e-28, 'kg'],
  ['a0', 'Bohr radius', 5.29177210903e-11, 'm'],
  ['h', 'Planck constant', 6.62607015e-34, 'J s'],
  ['μN', 'nuclear magneton', 5.0507837461e-27, 'J T⁻¹'],
  ['μB', 'Bohr magneton', 9.2740100783e-24, 'J T⁻¹'],
  ['ħ', 'reduced Planck constant', 1.054571817e-34, 'J s'],
  ['α', 'fine-structure constant', 7.2973525693e-3, ''],
  ['re', 'classical electron radius', 2.8179403262e-15, 'm'],
  ['λc', 'Compton wavelength', 2.42631023867e-12, 'm'],
  ['γp', 'proton gyromagnetic ratio', 2.6752218744e8, 's⁻¹ T⁻¹'],
  ['λcp', 'proton Compton wavelength', 1.32140985539e-15, 'm'],
  ['λcn', 'neutron Compton wavelength', 1.31959090581e-15, 'm'],
  ['R∞', 'Rydberg constant', 10973731.56816, 'm⁻¹'],
  ['u', 'atomic mass unit', 1.6605390666e-27, 'kg'],
  ['μp', 'proton magnetic moment', 1.41060679736e-26, 'J T⁻¹'],
  ['μe', 'electron magnetic moment', -9.2847647043e-24, 'J T⁻¹'],
  ['μn', 'neutron magnetic moment', -9.6623651e-27, 'J T⁻¹'],
  ['μμ', 'muon magnetic moment', -4.4904483e-26, 'J T⁻¹'],
  ['F', 'Faraday constant', 96485.33212, 'C mol⁻¹'],
  ['e', 'elementary charge', 1.602176634e-19, 'C'],
  ['NA', 'Avogadro constant', 6.02214076e23, 'mol⁻¹'],
  ['k', 'Boltzmann constant', 1.380649e-23, 'J K⁻¹'],
  ['Vm', 'molar volume of ideal gas (273.15 K, 101.325 kPa)', 22.41396954e-3, 'm³ mol⁻¹'],
  ['R', 'molar gas constant', 8.314462618, 'J mol⁻¹ K⁻¹'],
  ['C0', 'speed of light in vacuum', 299792458, 'm s⁻¹'],
  ['C1', 'first radiation constant', 3.741771852e-16, 'W m²'],
  ['C2', 'second radiation constant', 1.438776877e-2, 'm K'],
  ['σ', 'Stefan–Boltzmann constant', 5.670374419e-8, 'W m⁻² K⁻⁴'],
  ['ε0', 'electric constant', 8.8541878128e-12, 'F m⁻¹'],
  ['μ0', 'magnetic constant', 1.25663706212e-6, 'N A⁻²'],
  ['Φ0', 'magnetic flux quantum', 2.067833848e-15, 'Wb'],
  ['g', 'standard gravity', 9.80665, 'm s⁻²'],
  ['G0', 'conductance quantum', 7.748091729e-5, 'S'],
  ['Z0', 'characteristic impedance of vacuum', 376.730313668, 'Ω'],
  ['t', 'Celsius temperature', 273.15, 'K'],
  ['G', 'Newtonian constant of gravitation', 6.6743e-11, 'm³ kg⁻¹ s⁻²'],
  ['atm', 'standard atmosphere', 101325, 'Pa'],
];

// ---------------- CONV ----------------

const lin = (k) => [(x) => x * k, (x) => x / k];
const pair = (a, b, [f, g]) => [[`${a}▶${b}`, f], [`${b}▶${a}`, g]];
export const CONVERSIONS = [
  ...pair('in', 'cm', lin(2.54)),
  ...pair('ft', 'm', lin(0.3048)),
  ...pair('yd', 'm', lin(0.9144)),
  ...pair('mile', 'km', lin(1.609344)),
  ...pair('n mile', 'm', lin(1852)),
  ...pair('acre', 'm²', lin(4046.8564224)),
  ...pair('gal(US)', 'ℓ', lin(3.785411784)),
  ...pair('gal(UK)', 'ℓ', lin(4.54609)),
  ...pair('pc', 'km', lin(3.0856775814913673e13)),
  ...pair('km/h', 'm/s', lin(1 / 3.6)),
  ...pair('oz', 'g', lin(28.349523125)),
  ...pair('lb', 'kg', lin(0.45359237)),
  ...pair('atm', 'Pa', lin(101325)),
  ...pair('mmHg', 'Pa', lin(133.322387415)),
  ...pair('hp', 'kW', lin(0.745699872)),
  ...pair('kgf/cm²', 'Pa', lin(98066.5)),
  ...pair('kgf·m', 'J', lin(9.80665)),
  ...pair('lbf/in²', 'kPa', lin(6.894757293168)),
  ...pair('°F', '°C', [(x) => (x - 32) / 1.8, (x) => x * 1.8 + 32]),
  ...pair('J', 'cal', lin(1 / 4.184)),
];

export function convert(n, x) {
  const c = CONVERSIONS[n - 1];
  if (!c) throw new Error('Syntax ERROR');
  return c[1](x);
}

// ---------------- DMS and ENG display ----------------

/** 12.5125 → 12°30'45" */
export function formatDMS(x) {
  if (!Number.isFinite(x) || Math.abs(x) >= 1e10) throw mathErr();
  const sign = x < 0 ? '-' : '';
  let total = Math.abs(x) * 3600; // seconds
  total = Math.round(total * 1e6) / 1e6;
  const d = Math.floor(total / 3600);
  const m = Math.floor((total - d * 3600) / 60);
  let s = total - d * 3600 - m * 60;
  s = Number(s.toPrecision(Math.max(1, 10 - String(d).length - 2)));
  return `${sign}${d}°${m}'${s}"`;
}

const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const sup = (s) => [...String(s)].map((c) => SUP[c] ?? c).join('');

/**
 * Engineering notation. shift 0: exponent multiple of 3 with 1 ≤ |mantissa| < 1000.
 * Each ENG press after the first moves the exponent down 3 (shift +1); SHIFT ENG moves it up (shift −1).
 */
export function formatEng(x, shift = 0) {
  if (!Number.isFinite(x)) throw mathErr();
  if (x === 0) return `0×10${sup(0)}`;
  const exp = Math.floor(Math.log10(Math.abs(Number(x.toPrecision(10))))) ;
  const e3 = Math.floor(exp / 3) * 3 - 3 * shift;
  const mant = x / 10 ** e3;
  const intDigits = Math.max(1, Math.floor(Math.log10(Math.abs(mant))) + 1);
  const decimals = Math.max(0, Math.min(20, 10 - intDigits));
  let m = mant.toFixed(decimals);
  if (m.includes('.')) m = m.replace(/\.?0+$/, '');
  return `${m}×10${sup(e3)}`;
}

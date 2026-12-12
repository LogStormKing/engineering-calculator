// Turns engine results into display text.

// Casio shows 10 significant digits on screen.
export const DISPLAY_DIGITS = 10;

/**
 * Display setting, same as SETUP on the fx-991ES Plus:
 *   { kind: 'norm', n: 1 }  Norm1: scientific when |x| < 0.01  or |x| >= 10^10
 *   { kind: 'norm', n: 2 }  Norm2: scientific when |x| < 10^-9 or |x| >= 10^10
 *   { kind: 'fix',  n: 0–9 }  fixed number of decimals
 *   { kind: 'sci',  n: 1–10 } fixed number of significant digits, always scientific
 */
export const display = { kind: 'norm', n: 1 };

export function setDisplay(kind, n) {
  const ok = (kind === 'norm' && (n === 1 || n === 2))
    || (kind === 'fix' && Number.isInteger(n) && n >= 0 && n <= 9)
    || (kind === 'sci' && Number.isInteger(n) && n >= 1 && n <= 10);
  if (!ok) throw new Error(`Invalid display setting ${kind} ${n}`);
  display.kind = kind;
  display.n = n;
}

export function displayLabel() {
  return display.kind === 'norm' ? `Norm${display.n}` : `${display.kind === 'fix' ? 'Fix' : 'Sci'}${display.n}`;
}

const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const sup = (s) => [...String(s)].map((c) => SUP[c] ?? c).join('');
const trimZeros = (s) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);

/** "1.414213562×10¹²" with `digits` significant digits. */
function scientific(x, digits, trim) {
  const [m, e] = x.toExponential(digits - 1).split('e');
  return `${trim ? trimZeros(m) : m}×10${sup(Number(e))}`;
}

/**
 * Format a real number for the display, following the current setting.
 * @param {number} x  a finite real number
 * @returns {string}
 */
export function formatNumber(x) {
  if (!Number.isFinite(x)) throw new Error('Math ERROR');
  if (display.kind === 'sci') return scientific(x, display.n, false);
  const ax = Math.abs(x);
  if (x === 0) return display.kind === 'fix' ? (0).toFixed(display.n) : '0';
  if (ax >= 1e10) return scientific(x, DISPLAY_DIGITS, true);
  if (display.kind === 'fix') {
    const s = x.toFixed(display.n);
    return Number(s) === 0 ? scientific(x, DISPLAY_DIGITS, true) : s; // too small for Fix → Casio shows Sci
  }
  const small = display.n === 1 ? 0.01 : 1e-9;
  if (ax < small) return scientific(x, DISPLAY_DIGITS, true);
  // Fit in 10 significant digits; toPrecision may round up to 10^10.
  const rounded = Number(x.toPrecision(DISPLAY_DIGITS));
  if (Math.abs(rounded) >= 1e10) return scientific(x, DISPLAY_DIGITS, true);
  // Decimals so that 10 significant digits are shown (leading "0." does not count).
  const exp = Math.floor(Math.log10(Math.abs(rounded)));
  const decimals = DISPLAY_DIGITS - exp - 1;
  return trimZeros(rounded.toFixed(Math.min(20, Math.max(0, decimals))));
}

/** Best fraction p/q for x, or null if x is not a "nice" rational (like Casio's S⇔D). */
export function toFraction(x, maxDen = 100000) {
  if (!Number.isFinite(x) || Number.isInteger(x)) return null;
  let [h0, h1, k0, k1] = [0, 1, 1, 0];
  let y = x;
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(y);
    [h0, h1] = [h1, a * h1 + h0];
    [k0, k1] = [k1, a * k1 + k0];
    if (k1 > maxDen) return null;
    if (Math.abs(x - h1 / k1) < 1e-12 * Math.max(1, Math.abs(x))) {
      if (k1 === 1) return null; // practically an integer (e.g. 9.000000000000002)
      // Casio limit: numerator and denominator together fit on the 10-digit display.
      if (String(Math.abs(h1)).length + String(k1).length > 10) return null;
      return { n: h1, d: k1 };
    }
    y = 1 / (y - a);
    if (!Number.isFinite(y)) return null;
  }
  return null;
}

export function formatValue(v, math) {
  if (typeof v === 'number') return formatNumber(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'string') return v;
  if (v && v.isComplex) {
    const re = Math.abs(v.re) < 1e-14 ? 0 : v.re;
    const im = Math.abs(v.im) < 1e-14 ? 0 : v.im;
    if (im === 0) return formatNumber(re);
    const imText = `${Math.abs(im) === 1 ? '' : formatNumber(Math.abs(im))}i`;
    if (re === 0) return (im < 0 ? '-' : '') + imText;
    return `${formatNumber(re)} ${im < 0 ? '-' : '+'} ${imText}`;
  }
  if (v && (v.isMatrix || Array.isArray(v))) {
    const arr = v.isMatrix ? v.toArray() : v;
    const row = (r) => (Array.isArray(r) ? `[${r.map((c) => formatValue(c, math)).join(', ')}]` : formatValue(r, math));
    return `[${arr.map(row).join(', ')}]`;
  }
  if (v && v.isUnit) return v.toString();
  if (v && (v.isBigNumber || v.isFraction)) return formatNumber(math.number(v));
  return math.format(v, { precision: DISPLAY_DIGITS });
}

const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };

/**
 * MathIO exact form of an irrational answer, like the Casio natural display:
 *   { kind: 'surd', sign, coef, rad, den }  →  sign·coef·√rad / den     (e.g. √2/2, 2√3)
 *   { kind: 'pi', n, d }                    →  n·π / d                   (e.g. π/3, 2π)
 * Returns null when x is rational (use toFraction) or has no simple form.
 */
export function exactForm(x) {
  if (!Number.isFinite(x) || x === 0 || toFraction(x) || Number.isInteger(x)) return null;
  const ok = (v) => Math.abs(v - x) <= 1e-12 * Math.abs(x);

  // a√b / c : x² must be a simple rational p/q, then √(p/q) = √(p·q) / q.
  const sq = toFraction(x * x, 10000) ?? (Number.isInteger(Math.round(x * x)) && Math.abs(x * x - Math.round(x * x)) < 1e-9 ? { n: Math.round(x * x), d: 1 } : null);
  if (sq && sq.n > 0) {
    let k = sq.n * sq.d;
    if (k < 1e9) {
      let a = 1;
      for (let p = 2; p * p <= k; p++) while (k % (p * p) === 0) { k /= p * p; a *= p; }
      if (k > 1) {
        const g = gcd(a, sq.d);
        const form = { kind: 'surd', sign: Math.sign(x), coef: a / g, rad: k, den: sq.d / g };
        if (ok(form.sign * form.coef * Math.sqrt(form.rad) / form.den)) return form;
      }
    }
  }
  // nπ / d
  const pf = toFraction(x / Math.PI, 1000);
  if (pf && Math.abs(pf.n) <= 1000 && ok((pf.n * Math.PI) / pf.d)) return { kind: 'pi', n: pf.n, d: pf.d };
  if (Number.isInteger(Math.round(x / Math.PI)) && ok(Math.round(x / Math.PI) * Math.PI)) return { kind: 'pi', n: Math.round(x / Math.PI), d: 1 };
  return null;
}

/** FACT: prime factorization of a positive integer as [[prime, power], …]. Null if not possible. */
export function factorize(x) {
  if (!Number.isInteger(x) || x < 2 || x > 9999999999) return null;
  const out = [];
  let n = x;
  for (let p = 2; p * p <= n; p += p === 2 ? 1 : 2) {
    let e = 0;
    while (n % p === 0) { n /= p; e++; }
    if (e) out.push([p, e]);
  }
  if (n > 1) out.push([n, 1]);
  return out;
}

/** 7/4 → { whole: 1, n: 3, d: 4 } (a b/c form). Null for proper fractions. */
export function toMixed(frac) {
  const whole = Math.trunc(frac.n / frac.d);
  if (!whole) return null;
  return { whole, n: Math.abs(frac.n % frac.d), d: frac.d };
}

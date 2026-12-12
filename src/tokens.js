// Keypad input is a list of tokens: { d: display text, c: engine code, k: kind }.
// Kinds: num, var, fn (ends with "("), open, close, op, post (², !, ⁻¹), frac (⌟), e10 (×10), comma, eq.

export const tok = (d, c = d, k = 'op') => ({ d, c, k });
export const num = (d) => tok(d, d, 'num');
export const v = (d, c = d) => tok(d, c, 'var');
export const fn = (d, c) => tok(d, c, 'fn');

/** The xʸ key opens "^(" — it needs a left operand, so it never gets an implicit "×" in front. */
export const isPower = (t) => t.k === 'fn' && t.c.startsWith('^');

// Token kinds that end an operand / start an operand (for implicit multiplication).
const ENDS = new Set(['num', 'var', 'close', 'post']);
const STARTS = new Set(['num', 'var', 'fn', 'open']);

/** Index just after the operand that starts at i (number, variable, or parenthesised group). */
function operandEnd(tokens, i) {
  let j = i;
  while (tokens[j] && tokens[j].c === '-') j++; // sign
  const t = tokens[j];
  if (!t) return -1;
  if (t.k === 'num') {
    while (tokens[j] && tokens[j].k === 'num') j++;
    return j;
  }
  if (t.k === 'var') return j + 1;
  if (t.k === 'fn' || t.k === 'open') {
    let depth = 0;
    for (; j < tokens.length; j++) {
      if (tokens[j].k === 'fn' || tokens[j].k === 'open') depth++;
      if (tokens[j].k === 'close' && --depth === 0) return j + 1;
    }
    return tokens.length; // unclosed: runs to the end, Casio closes it for you
  }
  return -1;
}

/** Index where the operand ending just before i starts. */
function operandStart(tokens, i) {
  let j = i - 1;
  const t = tokens[j];
  if (!t) return -1;
  if (t.k === 'num') {
    while (j > 0 && tokens[j - 1].k === 'num') j--;
    return j;
  }
  if (t.k === 'var') return j;
  if (t.k === 'close') {
    let depth = 0;
    for (; j >= 0; j--) {
      if (tokens[j].k === 'close') depth++;
      if ((tokens[j].k === 'fn' || tokens[j].k === 'open') && --depth === 0) return j;
    }
  }
  return -1;
}

/**
 * Turn keypad tokens into an engine expression.
 * - "a⌟b" is a fraction that binds tighter than × and ÷ (like the Casio template);
 *   "a⌟b⌟c" is the mixed number a + b/c.
 * - Implicit multiplication: 2π, 3A, 2sin(30), (1+2)(3+4).
 * - "×10" joins a number and its exponent: 3×10⁻⁵ → 3e-5.
 * - Unclosed parentheses are closed at the end.
 */
export function toCode(tokens) {
  const ts = groupInfix(groupPostfix(groupFractions(groupDMS(tokens))));
  let out = '';
  let depth = 0;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    const prev = ts[i - 1];
    if (t.k === 'e10') {
      out += prev && prev.k === 'num' ? 'e' : '1e';
      continue;
    }
    if (prev && ENDS.has(prev.k) && STARTS.has(t.k) && !(prev.k === 'num' && t.k === 'num') && !isPower(t)) out += '*';
    if (t.k === 'fn' || t.k === 'open') depth++;
    if (t.k === 'close') depth--;
    out += t.c;
  }
  return out + ')'.repeat(Math.max(0, depth));
}

function groupFractions(tokens) {
  let ts = tokens.slice();
  for (let i = ts.findIndex((t) => t.k === 'frac'); i !== -1; i = ts.findIndex((t) => t.k === 'frac')) {
    const start = operandStart(ts, i);
    const midEnd = operandEnd(ts, i + 1);
    if (start < 0 || midEnd < 0) throw new Error('Syntax ERROR');
    const a = ts.slice(start, i);
    const b = ts.slice(i + 1, midEnd);
    let group;
    let end = midEnd;
    if (ts[midEnd] && ts[midEnd].k === 'frac') {
      // mixed number a⌟b⌟c = a + b/c
      end = operandEnd(ts, midEnd + 1);
      if (end < 0) throw new Error('Syntax ERROR');
      const c = ts.slice(midEnd + 1, end);
      group = [tok('(', '(', 'open'), ...a, tok('+'), tok('(', '(', 'open'), ...b, tok(')', ')', 'close'),
        tok('/'), tok('(', '(', 'open'), ...c, tok(')', ')', 'close'), tok(')', ')', 'close')];
    } else {
      group = [tok('(', '(', 'open'), tok('(', '(', 'open'), ...a, tok(')', ')', 'close'), tok('/'),
        tok('(', '(', 'open'), ...b, tok(')', ')', 'close'), tok(')', ')', 'close')];
    }
    ts = [...ts.slice(0, start), ...group, ...ts.slice(end)];
  }
  return ts;
}

// Infix operators that become a two-argument function call around their neighbouring operands:
// "5P2" → nPr(5, 2), "2∠30" → polar(2, 30), "VctA·VctB" → Dot(..), "VctA×VctB" (VECTOR mode) → vmul(..).
const INFIX = { nPr: 'nPr(', nCr: 'nCr(', polar: 'polar(', dot: 'Dot(', vmul: 'vmul(' };

function groupInfix(tokens) {
  let ts = tokens;
  const next = () => ts.findIndex((t) => t.k in INFIX);
  for (let i = next(); i !== -1; i = next()) {
    const start = operandStart(ts, i);
    const end = operandEnd(ts, i + 1);
    if (start < 0 || end < 0) throw new Error('Syntax ERROR');
    const group = [fn(INFIX[ts[i].k], INFIX[ts[i].k]), ...ts.slice(start, i), tok(',', ',', 'comma'),
      ...ts.slice(i + 1, end), tok(')', ')', 'close')];
    ts = [...ts.slice(0, start), ...group, ...ts.slice(end)];
  }
  return ts;
}

// Postfix functions applied to the operand on their left: "3ŷ" → yhat(3), "5 in▶cm" → CONV(1, 5).
// The token's code is the opening of the call, e.g. "yhat(" or "CONV(1,".
function groupPostfix(tokens) {
  let ts = tokens;
  const next = () => ts.findIndex((t) => t.k === 'postfn');
  for (let i = next(); i !== -1; i = next()) {
    const start = operandStart(ts, i);
    if (start < 0) throw new Error('Syntax ERROR');
    const group = [fn(ts[i].c, ts[i].c), ...ts.slice(start, i), tok(')', ')', 'close')];
    ts = [...ts.slice(0, start), ...group, ...ts.slice(i + 1)];
  }
  return ts;
}

// Degrees-minutes-seconds: "12°30°45°" → dms(12, 30, 45). Each part is a number followed by °.
function groupDMS(tokens) {
  let ts = tokens;
  const next = () => ts.findIndex((t) => t.k === 'dms');
  for (let i = next(); i !== -1; i = next()) {
    const start = operandStart(ts, i);
    if (start < 0) throw new Error('Syntax ERROR');
    const parts = [ts.slice(start, i)];
    let end = i + 1;
    while (parts.length < 3) {
      const e = operandEnd(ts, end);
      if (e < 0 || !ts[e] || ts[e].k !== 'dms') break;
      parts.push(ts.slice(end, e));
      end = e + 1;
    }
    const args = parts.flatMap((p, j) => (j ? [tok(',', ',', 'comma'), ...p] : p));
    ts = [...ts.slice(0, start), fn('dms(', 'dms('), ...args, tok(')', ')', 'close'), ...ts.slice(end)];
  }
  return ts;
}

/** Split tokens at a top-level "=" (for SOLVE). Returns [left, right] or null. */
export function splitAtEquals(tokens) {
  const i = tokens.findIndex((t) => t.k === 'eq');
  return i < 0 ? null : [tokens.slice(0, i), tokens.slice(i + 1)];
}

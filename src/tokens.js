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

/** Index of the opening token that matches the ")" at i. -1 if there is none. */
function openerOf(tokens, i) {
  let depth = 0;
  for (let j = i; j >= 0; j--) {
    if (tokens[j].k === 'close') depth++;
    if ((tokens[j].k === 'fn' || tokens[j].k === 'open') && --depth === 0) return j;
  }
  return -1;
}

/** Index just after the group opened at i. */
function groupEnd(tokens, i) {
  let depth = 0;
  for (let j = i; j < tokens.length; j++) {
    if (tokens[j].k === 'fn' || tokens[j].k === 'open') depth++;
    if (tokens[j].k === 'close' && --depth === 0) return j + 1;
  }
  return tokens.length;
}

/**
 * Start of the postfix operator (², ⁻¹, !, or a whole "^(…)") that ends just before i.
 * -1 if there is none.
 */
function postfixStart(tokens, i) {
  const t = tokens[i - 1];
  if (t?.k === 'post') return i - 1;
  if (t?.k === 'close') {
    const open = openerOf(tokens, i - 1);
    if (open >= 0 && isPower(tokens[open])) return open;
  }
  return -1;
}

/**
 * Index just after the operand that starts at i: a number (with its ×10 exponent), a variable or a
 * (…) group, together with the powers and factorials on it. -1 if no operand starts there.
 */
function operandEnd(tokens, i) {
  let j = i;
  while (tokens[j] && tokens[j].c === '-') j++; // sign
  const t = tokens[j];
  if (!t) return -1;
  if (t.k === 'num') {
    while (tokens[j]?.k === 'num') j++;
    if (tokens[j]?.k === 'e10') {
      j++;
      while (tokens[j]?.c === '-') j++;
      while (tokens[j]?.k === 'num') j++;
    }
  } else if (t.k === 'var') j++;
  else if (t.k === 'fn' || t.k === 'open') j = groupEnd(tokens, j);
  else return -1;
  for (;;) {
    if (tokens[j]?.k === 'post') j++;
    else if (tokens[j] && isPower(tokens[j])) j = groupEnd(tokens, j);
    else return j;
  }
}

/** Index where the operand ending just before i starts (its powers included). */
export function operandStart(tokens, i) {
  let j = i;
  for (let p = postfixStart(tokens, j); p >= 0; p = postfixStart(tokens, j)) j = p;
  const t = tokens[j - 1];
  if (!t) return -1;
  if (t.k === 'var' || t.k === 'tpl') return j - 1;
  if (t.k === 'close') return openerOf(tokens, j - 1);
  if (t.k !== 'num') return -1;
  const digits = (n) => { while (n > 0 && tokens[n - 1].k === 'num') n--; return n; };
  j = digits(j);
  // "3×10⁻⁵" is one number.
  let e = j;
  while (tokens[e - 1]?.c === '-') e--;
  if (tokens[e - 1]?.k === 'e10' && tokens[e - 2]?.k === 'num') return digits(e - 1);
  return j;
}

/**
 * Turn keypad tokens into an engine expression.
 * - "a⌟b" is a fraction that binds tighter than × and ÷ (like the Casio template);
 *   "a⌟b⌟c" is the mixed number a + b/c.
 * - Implicit multiplication: 2π, 3A, 2sin(30), (1+2)(3+4).
 * - "×10" joins a number and its exponent: 3×10⁻⁵ → 3e-5.
 * - Unclosed parentheses are closed at the end of the statement.
 * - Casio priorities that differ from the engine's: 1÷2π = 1÷(2π), and 2^3² = (2^3)².
 */
export function toCode(tokens) {
  const ts = groupImplied(groupPowers(groupInfix(groupPostfix(groupFractions(groupDMS(closeAll(tokens)))))));
  let out = '';
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    const prev = ts[i - 1];
    if (t.k === 'e10') {
      if (prev?.k === 'num') out += 'e';
      else out += prev && ENDS.has(prev.k) ? '*1e' : '1e';
      continue;
    }
    if (prev && startsImplied(prev, t)) out += '*';
    out += t.c;
  }
  return out;
}

/** Is there an unwritten × between two neighbouring tokens? */
function startsImplied(prev, t) {
  return ENDS.has(prev.k) && STARTS.has(t.k) && !(prev.k === 'num' && t.k === 'num') && !isPower(t);
}

/** Close open parentheses at the end of every statement, like the Casio does. */
function closeAll(tokens) {
  const out = [];
  let depth = 0;
  const close = () => { for (; depth > 0; depth--) out.push(CLOSE); };
  for (const t of tokens) {
    if (t.k === 'sep') { close(); depth = 0; }
    if (t.k === 'fn' || t.k === 'open') depth++;
    if (t.k === 'close') depth--;
    out.push(t);
  }
  close();
  return out;
}

const OPEN = tok('(', '(', 'open');
const CLOSE = tok(')', ')', 'close');

/** Powers apply in the order they were entered: 3²⁻¹ = (3²)⁻¹. The engine would do 3^(2^-1). */
function groupPowers(tokens) {
  const ts = tokens.slice();
  for (let i = 1; i < ts.length; i++) {
    if (ts[i].k !== 'post' && !isPower(ts[i])) continue;
    const p = postfixStart(ts, i);
    if (p < 0 || !ts[p].c.startsWith('^')) continue;
    const start = operandStart(ts, i);
    if (start < 0) continue;
    ts.splice(i, 0, CLOSE);
    ts.splice(start, 0, OPEN);
    i += 2;
  }
  return ts;
}

/** A product written without × comes before ÷: 1÷2π = 1÷(2π), 6÷2(1+2) = 1. */
function groupImplied(tokens) {
  const ts = tokens.slice();
  for (let i = 0; i < ts.length; i++) {
    if (ts[i].k !== 'op' || ts[i].c !== '/') continue;
    let end = operandEnd(ts, i + 1);
    let factors = 1;
    while (end > 0 && ts[end] && startsImplied(ts[end - 1], ts[end])) {
      end = operandEnd(ts, end);
      factors++;
    }
    if (end < 0 || factors === 1) continue;
    ts.splice(end, 0, CLOSE);
    ts.splice(i + 1, 0, OPEN);
  }
  return ts;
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

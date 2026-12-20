// Expression editor for the keypad. In MathIO it holds templates (fraction, √, power, ∫, …) with
// slots you move through with ◀ ▶ ▲ ▼, like the fx-991ES Plus natural display.
// In LineIO it is a flat list of tokens. Either way toTokens() gives flat tokens for toCode().
import { tok, fn, operandStart } from './tokens.js';

/**
 * Template kinds and their slots, in cursor order.
 * frac: [numerator, denominator]   mixed: [whole, numerator, denominator]
 * sqrt, cbrt, abs: [x]   root: [index, radicand]   pow: [exponent]
 * logab: [base, x]   int: [f, a, b]   ddx: [f, a]   sigma: [f, a, b]
 */
export const TEMPLATES = {
  frac: 2, mixed: 3, sqrt: 1, cbrt: 1, abs: 1, root: 2, pow: 1, logab: 2, int: 3, ddx: 2, sigma: 3,
};

const newSeq = (parent = null) => ({ items: [], parent });

export function makeTemplate(type, parentSeq) {
  const node = { k: 'tpl', t: type, slots: [] };
  for (let i = 0; i < TEMPLATES[type]; i++) node.slots.push(newSeq({ node, slot: i, seq: parentSeq }));
  return node;
}

export class Editor {
  constructor() {
    this.clear();
  }

  clear() {
    this.root = newSeq();
    this.cur = { seq: this.root, i: 0 };
  }

  isEmpty() {
    return this.root.items.length === 0;
  }

  /** Insert a plain token at the cursor. */
  insert(t) {
    this.cur.seq.items.splice(this.cur.i, 0, t);
    this.cur.i++;
  }

  /**
   * Insert a template; the cursor goes to its first slot.
   * Fraction (Casio MathIO): a value typed just before the key becomes the numerator,
   * and the cursor goes straight to the denominator.
   */
  insertTemplate(type) {
    const node = makeTemplate(type, this.cur.seq);
    const { seq } = this.cur;
    let at = this.cur.i;
    if (type === 'frac') {
      const start = numeratorStart(seq.items, at);
      if (start >= 0) {
        node.slots[0].items = seq.items.splice(start, at - start);
        for (const it of node.slots[0].items) if (it.k === 'tpl') reparent(it, node.slots[0]);
        at = start;
      }
    }
    seq.items.splice(at, 0, node);
    const first = node.slots[0].items.length ? 1 : 0;
    this.cur = { seq: node.slots[first], i: 0 };
    return node;
  }

  /** Replace everything with a flat token list (cursor at the end). */
  setTokens(tokens) {
    this.clear();
    for (const t of tokens) this.insert(t);
  }

  moveToEnd() {
    this.cur = { seq: this.root, i: this.root.items.length };
  }

  moveToStart() {
    this.cur = { seq: this.root, i: 0 };
  }

  right() {
    const { seq, i } = this.cur;
    const item = seq.items[i];
    if (item?.k === 'tpl') { this.cur = { seq: item.slots[0], i: 0 }; return; }
    if (item) { this.cur.i++; return; }
    // End of a slot: go to the next slot, or leave the template.
    const p = seq.parent;
    if (!p) return;
    if (p.slot + 1 < p.node.slots.length) this.cur = { seq: p.node.slots[p.slot + 1], i: 0 };
    else this.cur = { seq: p.seq, i: p.seq.items.indexOf(p.node) + 1 };
  }

  left() {
    const { seq, i } = this.cur;
    const item = seq.items[i - 1];
    if (item?.k === 'tpl') {
      const last = item.slots[item.slots.length - 1];
      this.cur = { seq: last, i: last.items.length };
      return;
    }
    if (item) { this.cur.i--; return; }
    const p = seq.parent;
    if (!p) return;
    if (p.slot > 0) {
      const prev = p.node.slots[p.slot - 1];
      this.cur = { seq: prev, i: prev.items.length };
    } else this.cur = { seq: p.seq, i: p.seq.items.indexOf(p.node) };
  }

  /** ▲ / ▼ between numerator and denominator (and the slots stacked above/below in ∫ and Σ). */
  vertical(dir) {
    for (let seq = this.cur.seq; seq.parent; seq = seq.parent.seq) {
      const { node, slot } = seq.parent;
      const target = verticalTarget(node.t, slot, dir);
      if (target !== null) {
        const s = node.slots[target];
        this.cur = { seq: s, i: Math.min(this.cur.seq === seq ? this.cur.i : s.items.length, s.items.length) };
        return true;
      }
    }
    return false;
  }

  /** DEL: remove what is left of the cursor. An empty template is removed as a whole. */
  del() {
    const { seq, i } = this.cur;
    const item = seq.items[i - 1];
    if (item?.k === 'tpl') {
      if (isEmptyTemplate(item)) { seq.items.splice(i - 1, 1); this.cur.i--; } else this.left();
      return;
    }
    if (item) { seq.items.splice(i - 1, 1); this.cur.i--; return; }
    const p = seq.parent;
    if (!p) return;
    if (isEmptyTemplate(p.node)) {
      const at = p.seq.items.indexOf(p.node);
      p.seq.items.splice(at, 1);
      this.cur = { seq: p.seq, i: at };
    } else this.left();
  }

  /** Flat tokens for toCode(). Throws Syntax ERROR on an empty slot. */
  toTokens() {
    return flatten(this.root);
  }

  clone() {
    const e = new Editor();
    const map = new Map();
    e.root = cloneSeq(this.root, null, map);
    const curSeq = map.get(this.cur.seq) ?? e.root;
    e.cur = { seq: curSeq, i: this.cur.i };
    return e;
  }

  /** Plain data for saving: tokens as they are, templates as { tpl, slots }. */
  toJSON() {
    const plain = (seq) => seq.items.map((it) => (it.k === 'tpl' ? { tpl: it.t, slots: it.slots.map(plain) } : it));
    return plain(this.root);
  }

  static fromJSON(items) {
    const ed = new Editor();
    const fill = (seq, list) => {
      for (const it of list) {
        if (!it.tpl) { seq.items.push(it); continue; }
        const node = makeTemplate(it.tpl, seq);
        it.slots.forEach((s, i) => fill(node.slots[i], s));
        seq.items.push(node);
      }
    };
    fill(ed.root, items);
    ed.moveToEnd();
    return ed;
  }

  /** Does any token (at any depth) satisfy pred? */
  some(pred) {
    const walk = (seq) => seq.items.some((it) => (it.k === 'tpl' ? it.slots.some(walk) : pred(it)));
    return walk(this.root);
  }
}

function verticalTarget(type, slot, dir) {
  // Slots drawn above (−1) / below (+1) each other.
  const layouts = {
    frac: [[0, 1]],
    mixed: [[1, 2]],
    int: [[2, 1]], // upper limit above lower limit
    sigma: [[2, 1]],
  };
  for (const [top, bottom] of layouts[type] ?? []) {
    if (dir > 0 && slot === top) return bottom;
    if (dir < 0 && slot === bottom) return top;
  }
  return null;
}

/**
 * Start index of the value left of i that the fraction key takes as numerator: a number, a variable,
 * a (…) group or a template, with its powers. -1 if there is none.
 */
function numeratorStart(items, i) {
  let j = i;
  while (items[j - 1]?.k === 'post' || items[j - 1]?.t === 'pow') j--;
  return operandStart(items, j);
}

function reparent(node, seq) {
  for (const s of node.slots) s.parent.seq = seq;
}

function isEmptyTemplate(node) {
  return node.slots.every((s) => s.items.length === 0);
}

function cloneSeq(seq, parent, map) {
  const c = newSeq(parent);
  map.set(seq, c);
  c.items = seq.items.map((it) => {
    if (it.k !== 'tpl') return it; // tokens are immutable
    const node = { k: 'tpl', t: it.t, slots: [] };
    node.slots = it.slots.map((s, k) => cloneSeq(s, { node, slot: k, seq: c }, map));
    return node;
  });
  return c;
}

const OPEN = () => tok('(', '(', 'open');
const CLOSE = () => tok(')', ')', 'close');
const COMMA = () => tok(',', ',', 'comma');

function slot(seq) {
  if (!seq.items.length) throw new Error('Syntax ERROR');
  return flatten(seq);
}

export function flatten(seq) {
  const out = [];
  for (const it of seq.items) {
    if (it.k !== 'tpl') { out.push(it); continue; }
    const [a, b, c] = it.slots;
    const call = (name, ...args) => [fn(name, name), ...args.flatMap((x, i) => (i ? [COMMA(), ...x] : x)), CLOSE()];
    switch (it.t) {
      case 'frac': out.push(OPEN(), OPEN(), ...slot(a), CLOSE(), tok('/'), OPEN(), ...slot(b), CLOSE(), CLOSE()); break;
      case 'mixed': out.push(OPEN(), ...slot(a), tok('+'), OPEN(), ...slot(b), CLOSE(), tok('/'), OPEN(), ...slot(c), CLOSE(), CLOSE()); break;
      case 'sqrt': out.push(...call('sqrt(', slot(a))); break;
      case 'cbrt': out.push(...call('cbrt(', slot(a))); break;
      case 'abs': out.push(...call('Abs(', slot(a))); break;
      case 'root': out.push(...call('xroot(', slot(a), slot(b))); break;
      case 'pow': out.push(...call('^(', slot(a))); break;
      case 'logab': out.push(...call('log(', slot(a), slot(b))); break;
      case 'int': out.push(...call('integral(', slot(a), slot(b), slot(c))); break;
      case 'ddx': out.push(...call('ddx(', slot(a), slot(b))); break;
      case 'sigma': out.push(...call('sigma(', slot(a), slot(b), slot(c))); break;
      default: throw new Error(`Unknown template ${it.t}`);
    }
  }
  return out;
}

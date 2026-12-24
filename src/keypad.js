// Keypad mode: fx-991ES Plus style keys driving the shared engine.
// Calculation modes: COMP, CMPLX, STAT, BASE-N, EQN, MATRIX, TABLE, VECTOR.
// Input: MathIO (natural display with templates) or LineIO, chosen in SETUP.
import { tok, num, v, fn, toCode, splitAtEquals, isPower } from './tokens.js';
import {
  toFraction, formatValue, formatNumber, setDisplay, display, exactForm, factorize, toMixed,
} from './format.js';
import { MEMORY_VARS, inCasioRange } from './engine.js';
import { copyFrom } from './clipboard.js';
import {
  STAT_TYPES, formatBase, evalBaseN, CONSTANTS, CONVERSIONS, formatDMS, formatEng,
  solveLinear, polyRoots,
} from './modes.js';
import { Editor } from './editor.js';

const T = (t) => ({ t });
const A = (a, arg) => ({ a, arg });
const VAR = (name) => T(v(name));
const TPL = (type) => A('tpl', type);

// What a template key types in LineIO (no templates there).
const LINE_TOKENS = {
  frac: tok('⌟', '/', 'frac'),
  mixed: tok('⌟', '/', 'frac'),
  sqrt: fn('√(', 'sqrt('),
  cbrt: fn('∛(', 'cbrt('),
  abs: fn('Abs(', 'Abs('),
  root: fn('ˣ√(', 'xroot('),
  pow: fn('^(', '^('),
  logab: fn('log(', 'log('),
  int: fn('∫(', 'integral('),
  ddx: fn('d/dx(', 'ddx('),
  sigma: fn('Σ(', 'sigma('),
};

// One key: { id, m: [label, action], s?: SHIFT [label, action], al?: ALPHA [label, action], cls?, digit? }
// The upper keys sit on a 6-column grid in the same places as on the real calculator:
// at: [row, column, column span]. The four arrow keys form a round pad in columns 3–4 of rows 1–2.
const ROWS_TOP = [
  [
    { id: 'shift', at: [1, 1], m: ['SHIFT', A('shift')], cls: 'shift' },
    { id: 'alpha', at: [1, 2], m: ['ALPHA', A('alpha')], cls: 'alpha' },
    { id: 'mode', at: [1, 5, 2], m: ['MODE', A('menu', 'mode')], s: ['SETUP', A('menu', 'setup')], cls: 'ctl' },
    { id: 'calc', at: [2, 1], m: ['CALC', A('calc')], s: ['SOLVE', A('solve')], al: ['=', T(tok('=', '=', 'eq'))] },
    { id: 'int', at: [2, 2], m: ['∫□', TPL('int')], s: ['d/dx', TPL('ddx')], al: [':', T(tok(':', ';', 'sep'))] },
    { id: 'inv', at: [2, 5], m: ['x⁻¹', T(tok('⁻¹', '^(-1)', 'post'))], s: ['x!', T(tok('!', '!', 'post'))] },
    { id: 'logab', at: [2, 6], m: ['logₐb', TPL('logab')], s: ['Σ', TPL('sigma')] },
  ],
  [
    { id: 'frac', m: ['□⁄□', TPL('frac')], s: ['□□⁄□', TPL('mixed')] },
    { id: 'sqrt', m: ['√□', TPL('sqrt')], s: ['∛', TPL('cbrt')] },
    { id: 'x2', m: ['x²', T(tok('²', '^2', 'post'))], s: ['x³', T(tok('³', '^3', 'post'))] },
    { id: 'pow', m: ['xʸ', TPL('pow')], s: ['ˣ√', TPL('root')] },
    { id: 'log', m: ['log', T(fn('log(', 'log('))], s: ['10ˣ', A('tenPow')] },
    { id: 'ln', m: ['ln', T(fn('ln(', 'ln('))], s: ['eˣ', A('ePow')] },
  ],
  [
    { id: 'neg', m: ['(−)', T(tok('-', '-'))], al: ['A', VAR('A')] },
    { id: 'dmsk', m: ['°\'"', A('dms')], s: ['FACT', A('fact')], al: ['B', VAR('B')] },
    { id: 'hyp', m: ['hyp', A('hyp')], s: ['Abs', TPL('abs')], al: ['C', VAR('C')] },
    { id: 'sin', m: ['sin', A('trig', 'sin')], s: ['sin⁻¹', A('trig', 'asin')], al: ['D', VAR('D')] },
    { id: 'cos', m: ['cos', A('trig', 'cos')], s: ['cos⁻¹', A('trig', 'acos')], al: ['E', VAR('E')] },
    { id: 'tan', m: ['tan', A('trig', 'tan')], s: ['tan⁻¹', A('trig', 'atan')], al: ['F', VAR('F')] },
  ],
  [
    { id: 'rcl', m: ['RCL', A('rcl')], s: ['STO', A('sto')] },
    { id: 'eng', m: ['ENG', A('eng', 1)], s: ['←', A('eng', -1)] },
    { id: 'open', m: ['(', T(tok('(', '(', 'open'))] },
    { id: 'close', m: [')', T(tok(')', ')', 'close'))], s: [',', T(tok(',', ',', 'comma'))], al: ['X', VAR('X')] },
    { id: 'sd', m: ['S⇔D', A('sd')], s: ['ab/c⇔d/c', A('mixedToggle')], al: ['Y', VAR('Y')] },
    { id: 'mplus', m: ['M+', A('mplus', 1)], s: ['M−', A('mplus', -1)], al: ['M', VAR('M')] },
  ],
];
// Rows 3–5 fill all six columns in order.
ROWS_TOP.slice(1).forEach((row, r) => row.forEach((key, c) => { key.at = [r + 3, c + 1]; }));

// Round arrow pad: ▲ ◀ ▶ ▼ around the middle.
const NAV_KEYS = [
  { id: 'up', m: ['▲', A('up')], cls: 'nav n-up' },
  { id: 'left', m: ['◀', A('left')], cls: 'nav n-left' },
  { id: 'right', m: ['▶', A('right')], cls: 'nav n-right' },
  { id: 'down', m: ['▼', A('down')], cls: 'nav n-down' },
];

const D = (d, extra = {}) => ({ id: `d${d}`, m: [d, T(num(d))], cls: 'num', digit: Number(d), ...extra });
const ROWS_NUM = [
  [D('7', { s: ['CONST', A('menu', 'const')] }), D('8', { s: ['CONV', A('menu', 'conv')] }),
    D('9', { s: ['CLR', A('menu', 'clr')] }),
    { id: 'del', m: ['DEL', A('del')], cls: 'del' }, { id: 'ac', m: ['AC', A('ac')], cls: 'del' }],
  [D('4', { s: ['MATRIX', A('menu', 'matrix')] }), D('5', { s: ['VECTOR', A('menu', 'vector')] }), D('6'),
    { id: 'mul', m: ['×', T(tok('×', '*'))], s: ['nPr', T(tok('P', 'P', 'nPr'))], cls: 'op' },
    { id: 'div', m: ['÷', T(tok('÷', '/'))], s: ['nCr', T(tok('C', 'C', 'nCr'))], cls: 'op' }],
  [D('1', { s: ['STAT', A('menu', 'stat')] }), D('2', { s: ['CMPLX', A('menu', 'cmplx')] }),
    D('3', { s: ['BASE', A('menu', 'logic')] }),
    { id: 'add', m: ['+', T(tok('+'))], s: ['Pol', T(fn('Pol(', 'Pol('))], cls: 'op' },
    { id: 'sub', m: ['−', T(tok('−', '-'))], s: ['Rec', T(fn('Rec(', 'Rec('))], cls: 'op' }],
  [D('0', { s: ['Rnd', T(fn('Rnd(', 'Rnd('))] }),
    { id: 'dot', m: ['.', T(num('.'))], s: ['Ran#', T(v('Ran#', 'Ran()'))], al: ['RanInt', T(fn('RanInt#(', 'RanInt('))], cls: 'num' },
    { id: 'e10', m: ['×10ˣ', T(tok('×10', '', 'e10'))], s: ['π', T(v('π', 'pi'))], al: ['e', T(v('e'))], cls: 'num' },
    { id: 'ans', m: ['Ans', T(v('Ans'))], s: ['DRG▶', A('menu', 'drg')], cls: 'num' },
    { id: 'eq', m: ['=', A('eq')], cls: 'eq' }],
];

// Per-mode key changes. A face part set to null removes that label/action.
const NONE = [' ', A('none')];
const HEXD = (d) => ({ m: [d, T(num(d))], s: null, al: null });
const MODE_KEYS = {
  BASEN: {
    x2: { m: ['DEC', A('base', 10)], s: null }, pow: { m: ['HEX', A('base', 16)], s: null },
    log: { m: ['BIN', A('base', 2)], s: null }, ln: { m: ['OCT', A('base', 8)], s: null },
    neg: HEXD('A'), dmsk: HEXD('B'), hyp: HEXD('C'), sin: HEXD('D'), cos: HEXD('E'), tan: HEXD('F'),
    int: { m: NONE, s: null, al: null }, inv: { m: NONE, s: null }, logab: { m: NONE, s: null },
    frac: { m: NONE, s: null }, sqrt: { m: NONE, s: null }, eng: { m: NONE, s: null },
    dot: { m: NONE, s: null, al: null }, e10: { m: NONE, s: null, al: null }, sd: { m: NONE, s: null },
    calc: { s: null }, d0: { s: null }, ans: { s: null },
  },
  CMPLX: {
    eng: { m: ['i', T(v('i'))], s: null },
    neg: { s: ['∠', T(tok('∠', '', 'polar'))] },
  },
  VECTOR: {
    mul: { m: ['×', T(tok('×', '', 'vmul'))] },
  },
};

const MODES = ['COMP', 'CMPLX', 'STAT', 'BASEN', 'EQN', 'MATRIX', 'TABLE', 'VECTOR'];
const MODE_LABEL = { COMP: 'COMP', CMPLX: 'CMPLX', STAT: 'STAT', BASEN: 'BASE-N', EQN: 'EQN', MATRIX: 'MATRIX', TABLE: 'TABLE', VECTOR: 'VECTOR' };
const MODE_IND = { CMPLX: 'CMPLX', STAT: 'STAT', MATRIX: 'MAT', VECTOR: 'VCT', EQN: 'EQN', TABLE: 'TABLE' };
const BASE_NAME = { 10: 'Dec', 16: 'Hex', 2: 'Bin', 8: 'Oct' };
const MAT_DIMS = [[3, 3], [3, 2], [3, 1], [2, 3], [2, 2], [2, 1], [1, 3], [1, 2], [1, 1]];
const EQN_TYPES = [
  { label: 'anX+bnY=cn', n: 2, cols: ['a', 'b', 'c'] },
  { label: 'anX+bnY+cnZ=dn', n: 3, cols: ['a', 'b', 'c', 'd'] },
  { label: 'aX²+bX+c=0', n: 1, cols: ['a', 'b', 'c'] },
  { label: 'aX³+bX²+cX+d=0', n: 1, cols: ['a', 'b', 'c', 'd'] },
];

// Operators that need Ans in front when typed right after a result.
const NEEDS_LEFT = new Set(['op', 'post', 'postfn', 'frac', 'e10', 'nPr', 'nCr', 'polar', 'dot', 'vmul', 'fmt']);

// SETUP options kept by the keypad (angle and Fix/Sci/Norm live in the engine / format.js).
const OPTS_KEY = 'calc.keypad.v1';
const HISTORY_KEY = 'calc.keypad.history.v1';
const HISTORY_MAX = 50;
const DEFAULT_OPTS = { io: 'math', fracForm: 'improper', cplx: 'rect', freq: false, comma: false };

export function initKeypad(root, engine, { onSettings, onChange, onFormulas }) {
  const opts = { ...DEFAULT_OPTS, ...JSON.parse(localStorage.getItem(OPTS_KEY) || '{}') };
  const saveOpts = () => localStorage.setItem(OPTS_KEY, JSON.stringify(opts));

  const s = {
    mode: 'COMP',
    base: 10,
    ed: new Editor(),
    shift: false, alpha: false, hyp: false, sto: false, rcl: false,
    result: null, // { value, frac, showFrac, mixed, label, note, eng, dms, fact, polar, base, polrec }
    error: null, done: false,
    history: loadHistory(), // { mode, base, ed, text }, oldest first
    histIdx: -1,
    pending: null, // history entry whose result is not known yet
    showHistory: false,
    menu: null, // { title, items: [{ label, run }], digits?, buf?, onNumber?, list?, pages? }
    prompt: null, // { asks: [{ label, get, set }], i, done, saved }
    screen: null, // grid | list | table (mode screens); null = calculation line
    stat: null, // { type, rows: [[x, y?, freq?]] }
    msg: null,
  };
  const mathIO = () => opts.io === 'math';

  // ---------- history ----------
  function loadHistory() {
    try {
      return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]').map((h) => ({ ...h, ed: Editor.fromJSON(h.ed) }));
    } catch {
      return [];
    }
  }
  const saveHistory = () => localStorage.setItem(HISTORY_KEY, JSON.stringify(s.history));
  /** Only calculations of the current mode: a BASE-N line means something else in COMP. */
  const modeHistory = () => s.history.filter((h) => h.mode === s.mode);

  function remember(ed) {
    s.pending = { mode: s.mode, base: s.base, ed: ed.clone(), text: '' };
    s.history.push(s.pending);
    if (s.history.length > HISTORY_MAX) s.history.shift();
    s.histIdx = -1;
  }

  /** Once the last calculation has a result (or an error), note it in the history and save. */
  function settle() {
    if (!s.pending || s.prompt) return;
    if (s.error) s.pending.text = s.error;
    else if (s.done && s.result) s.pending.text = resultText(s.result, true);
    s.pending = null;
    saveHistory();
  }

  function recall(h) {
    s.menu = null;
    s.screen = null;
    clearAll();
    s.base = h.base;
    s.ed = h.ed.clone();
    s.ed.moveToEnd();
    s.showHistory = false;
  }

  // ---------- DOM ----------
  root.innerHTML = `
    <div class="kbar">
      <button type="button" data-act="history">History</button>
      <button type="button" data-act="copy">Copy</button>
      <button type="button" data-act="formulas" title="EXTRA — not on the fx-991ES Plus">Formulas <span class="badge">EXTRA</span></button>
    </div>
    <div class="lcd">
      <div class="ind"></div>
      <div class="line"></div>
      <div class="res"></div>
    </div>
    <div class="pads">
      <div class="pad top"></div>
      <div class="pad nums"></div>
      <div class="khist" hidden></div>
    </div>`;
  const lcd = root.querySelector('.lcd');
  const ind = root.querySelector('.ind');
  const line = root.querySelector('.line');
  const res = root.querySelector('.res');
  const histEl = root.querySelector('.khist');
  const bar = (act) => root.querySelector(`[data-act=${act}]`);
  bar('history').onclick = () => { s.showHistory = !s.showHistory; render(); };
  bar('copy').onclick = () => copyFrom(bar('copy'), copyText());
  bar('formulas').onclick = () => onFormulas(equation());

  /** "left = right" of the equation on the screen, or null. */
  function equation() {
    try {
      const sides = splitAtEquals(flat());
      return sides && sides.every((t) => t.length) ? sides.map(toCode).join(' = ') : null;
    } catch {
      return null;
    }
  }

  function keyButton(key) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `key ${key.cls ?? 'fn'}`;
    b.innerHTML = '<span class="lbl"><span class="ls"></span><span class="la"></span></span><span class="lm"></span>';
    b.addEventListener('click', () => press(key));
    key.el = b;
    return b;
  }

  function buildRows(container, rows) {
    for (const row of rows) {
      const r = document.createElement('div');
      r.className = 'krow';
      for (const key of row) r.append(keyButton(key));
      container.append(r);
    }
  }

  // Upper keys: grid with the round arrow pad in the middle of the first two rows.
  function buildTop(container) {
    for (const key of ROWS_TOP.flat()) {
      const b = keyButton(key);
      const [row, col, span = 1] = key.at;
      b.style.gridArea = `${row} / ${col} / span 1 / span ${span}`;
      container.append(b);
    }
    const pad = document.createElement('div');
    pad.className = 'navpad';
    for (const key of NAV_KEYS) pad.append(keyButton(key));
    container.append(pad);
  }
  buildTop(root.querySelector('.top'));
  buildRows(root.querySelector('.nums'), ROWS_NUM);
  const allKeys = [...ROWS_TOP.flat(), ...NAV_KEYS, ...ROWS_NUM.flat()];

  /** The key as it works in the current mode. */
  function face(key) {
    const o = MODE_KEYS[s.mode]?.[key.id] ?? {};
    const pick = (part) => (o[part] === undefined ? key[part] : o[part]);
    return { m: pick('m'), s: pick('s'), al: pick('al') };
  }

  function relabelKeys() {
    for (const key of allKeys) {
      const f = face(key);
      key.el.querySelector('.ls').textContent = f.s?.[0] ?? '';
      key.el.querySelector('.la').textContent = f.al?.[0] ?? '';
      key.el.querySelector('.lm').textContent = f.m[0];
      key.el.classList.toggle('muted', f.m[1].a === 'none');
    }
  }

  // ---------- key dispatch ----------
  function press(key) {
    s.msg = null;
    s.showHistory = false;
    if (s.menu) { menuKey(key); render(); return; }
    const f = face(key);
    const memVar = s.mode !== 'BASEN' && f.al && f.al[1].t?.k === 'var' && MEMORY_VARS.includes(f.al[1].t.c) ? f.al[1].t.c : null;
    if ((s.sto || s.rcl) && memVar) { stoRcl(memVar); render(); return; }

    let act = f.m[1];
    if (s.shift && f.s) act = f.s[1];
    else if (s.alpha && f.al) act = f.al[1];
    const keepsModifiers = act.a === 'shift' || act.a === 'alpha';
    if (!keepsModifiers) { s.shift = false; s.alpha = false; }
    if (act.a !== 'sto' && act.a !== 'rcl') { s.sto = false; s.rcl = false; }
    run(act);
    render();
  }

  function run(act) {
    if (act.t) return insert(act.t);
    const scr = s.screen;
    switch (act.a) {
      case 'none': break;
      case 'shift': s.shift = !s.shift; s.alpha = false; break;
      case 'alpha': s.alpha = !s.alpha; s.shift = false; break;
      case 'hyp': s.hyp = !s.hyp; break;
      case 'trig': {
        const inv = act.arg.startsWith('a');
        const base = inv ? act.arg.slice(1) : act.arg;
        const h = s.hyp ? 'h' : '';
        s.hyp = false;
        insert(fn(`${base}${h}${inv ? '⁻¹' : ''}(`, `${inv ? 'a' : ''}${base}${h}(`));
        break;
      }
      case 'tpl': insertTemplate(act.arg); break;
      case 'tenPow': insert(num('1')); s.ed.insert(num('0')); insertTemplate('pow'); break;
      case 'ePow': insert(v('e')); insertTemplate('pow'); break;
      case 'left': case 'right': case 'up': case 'down':
        if (scr) screenNav(act.a);
        else navigate(act.a);
        break;
      case 'del': if (scr?.type === 'grid') gridDel(); else if (!scr) del(); break;
      case 'ac': if (scr) screenAC(); else clearAll(); break;
      case 'eq': if (scr) screenEquals(); else equals(); break;
      case 'calc': if (!scr) startCalc(); break;
      case 'solve': if (!scr) startSolve(); break;
      case 'sd': toggleSD(); break;
      case 'mixedToggle': if (s.result?.frac) { s.result.mixed = !s.result.mixed; s.result.showFrac = true; } break;
      case 'sto': s.sto = true; s.rcl = false; break;
      case 'rcl': s.rcl = true; s.sto = false; break;
      case 'mplus': if (!scr) mPlus(act.arg); break;
      case 'eng': engKey(act.arg); break;
      case 'dms': dmsKey(); break;
      case 'fact': factKey(); break;
      case 'base': setBase(act.arg); break;
      case 'menu': openMenu(act.arg); break;
      default: break;
    }
  }

  /** Start a fresh expression after a result; operators continue from Ans. */
  function startFresh(needsLeft) {
    s.done = false;
    s.result = null;
    s.ed.clear();
    if (needsLeft && !s.prompt) s.ed.insert(v('Ans'));
  }

  function insert(t) {
    if (s.screen?.type === 'grid') { s.screen.input.push(t); return; }
    if (s.screen) return; // list / table screens take no input
    if (s.error) s.error = null;
    if (s.done) startFresh(NEEDS_LEFT.has(t.k) || isPower(t));
    s.ed.insert(t);
    s.histIdx = -1;
  }

  function insertTemplate(type) {
    if (!mathIO() || s.screen?.type === 'grid') { insert(LINE_TOKENS[type]); return; }
    if (s.screen) return;
    if (s.error) s.error = null;
    if (s.done) startFresh(type === 'pow');
    s.ed.insertTemplate(type);
    s.histIdx = -1;
  }

  function navigate(dir) {
    if (s.done || s.error) {
      if (dir === 'up' || dir === 'down') { replay(dir === 'up' ? -1 : 1); return; }
      // Casio: ◀ edits from the end, ▶ from the start.
      s.done = false;
      s.error = null;
      s.result = null;
      if (dir === 'left') s.ed.moveToEnd(); else s.ed.moveToStart();
      return;
    }
    if (dir === 'left') s.ed.left();
    else if (dir === 'right') s.ed.right();
    else if (!s.ed.vertical(dir === 'up' ? -1 : 1)) replay(dir === 'up' ? -1 : 1);
  }

  function replay(dir) {
    const history = modeHistory();
    if (s.prompt || !history.length) return;
    if (!s.done && !s.ed.isEmpty() && s.histIdx === -1) return;
    let i = s.histIdx === -1 ? history.length : s.histIdx;
    i = Math.min(history.length - 1, Math.max(0, i + dir));
    s.histIdx = i;
    s.ed = history[i].ed.clone();
    s.ed.moveToEnd();
    s.done = false;
    s.result = null;
    s.error = null;
  }

  function del() {
    if (s.done) { s.done = false; s.result = null; s.ed.moveToEnd(); }
    s.error = null;
    s.ed.del();
  }

  function clearAll() {
    s.ed.clear();
    Object.assign(s, {
      hyp: false, sto: false, rcl: false, result: null, error: null, done: false, prompt: null, histIdx: -1,
    });
  }

  function flash(text) {
    s.msg = text;
    setTimeout(() => { if (s.msg === text) { s.msg = null; render(); } }, 1800);
  }

  // ---------- evaluation ----------
  // The LCD shows only the error kind, like the Casio ("Math ERROR", "Syntax ERROR").
  const shortError = (e) => String(e?.message ?? e).split(':')[0];

  /** Flat tokens of the editor (Syntax ERROR if a template slot is empty). */
  function flat(ed = s.ed) {
    return ed.toTokens();
  }

  /** Evaluate tokens in the current mode. Returns { ok, value, polar?, polrec? } or { ok: false, error }. */
  function evaluate(tokens) {
    if (s.mode === 'BASEN') {
      try {
        const value = evalBaseN(tokens, s.base, Number(engine.getVar('Ans')) | 0);
        engine.setVar('Ans', value);
        return { ok: true, value };
      } catch (e) {
        return { ok: false, error: shortError(e) };
      }
    }
    const fmt = tokens.filter((t) => t.k === 'fmt').at(-1)?.c;
    let code;
    try {
      code = toCode(tokens.filter((t) => t.k !== 'fmt'));
    } catch {
      return { ok: false, error: 'Syntax ERROR' };
    }
    const ansBefore = engine.getVar('Ans');
    const r = engine.evaluate(code);
    if (!r.ok) return { ok: false, error: shortError(r.error) };
    let { value } = r;
    try {
      if (typeof value === 'number') value = inCasioRange(value);
      else if (value?.isComplex) { inCasioRange(value.re); inCasioRange(value.im); }
    } catch (e) {
      engine.setVar('Ans', ansBefore);
      return { ok: false, error: shortError(e) };
    }
    if (value?.isComplex) {
      if (Math.abs(value.im) < 1e-14) value = value.re;
      else if (s.mode !== 'CMPLX') return { ok: false, error: 'Math ERROR' }; // only CMPLX mode allows i
    }
    if (value?.isMatrix && s.mode === 'MATRIX') engine.setVar('MatAns', value);
    if (value?.isMatrix && s.mode === 'VECTOR') engine.setVar('VctAns', value);
    engine.setVar('Ans', value);
    // Pol( / Rec( as the last statement: show the two results as r, θ or X, Y.
    const stmts = splitStatements(tokens);
    const lastFn = stmts.at(-1)?.[0]?.c;
    const polrec = lastFn === 'Pol(' ? 'Pol' : lastFn === 'Rec(' ? 'Rec' : null;
    const polar = fmt ? fmt === 'polar' : opts.cplx === 'polar';
    return { ok: true, value, polar, polrec };
  }

  const splitStatements = (tokens) => {
    const out = [[]];
    for (const t of tokens) if (t.k === 'sep') out.push([]); else out.at(-1).push(t);
    return out;
  };

  function setResult(r, extra = {}) {
    if (!r.ok) { s.error = r.error; return false; }
    const real = typeof r.value === 'number' && s.mode !== 'BASEN';
    const frac = real ? toFraction(r.value) : null;
    const exact = real && mathIO() && display.kind === 'norm' ? exactForm(r.value) : null;
    s.result = {
      value: r.value, frac, exact, showFrac: !!(frac || exact), mixed: opts.fracForm === 'mixed',
      polar: r.polar, polrec: r.polrec, eng: null, dms: false, fact: false, ...extra,
    };
    s.error = null;
    return true;
  }

  function equals() {
    if (s.prompt) return promptEquals();
    if (s.mode === 'TABLE') return startTable();
    if (s.ed.isEmpty()) return;
    remember(s.ed);
    let tokens;
    try { tokens = flat(); } catch { s.error = 'Syntax ERROR'; return; }
    // Entered in degrees-minutes-seconds → answer shown in DMS too (Casio does the same).
    const dmsInput = tokens.some((t) => t.k === 'dms');
    if (setResult(evaluate(tokens), dmsInput ? { dms: true, showFrac: false } : {})) s.done = true;
  }

  function currentValue() {
    if (s.done || s.ed.isEmpty()) return { ok: true, value: engine.getVar('Ans') };
    try { return evaluate(flat()); } catch { return { ok: false, error: 'Syntax ERROR' }; }
  }

  function mPlus(sign) {
    const r = currentValue();
    if (!r.ok) { s.error = r.error; return; }
    if (typeof r.value !== 'number') { s.error = 'Math ERROR'; return; }
    engine.setVar('M', engine.getVar('M') + sign * r.value);
    engine.setVar('Ans', r.value);
    if (!s.done && !s.ed.isEmpty()) remember(s.ed);
    setResult({ ok: true, value: r.value }, { label: sign > 0 ? 'M+' : 'M−' });
    s.done = true;
  }

  function stoRcl(name) {
    const wasSto = s.sto;
    Object.assign(s, { sto: false, rcl: false, shift: false, alpha: false });
    if (wasSto) {
      const r = currentValue();
      if (!r.ok) { s.error = r.error; return; }
      engine.setVar(name, r.value);
      engine.setVar('Ans', r.value);
      s.ed.setTokens([v('Ans'), tok('→'), v(name)]);
      setResult({ ok: true, value: r.value });
      s.done = true;
    } else {
      const val = engine.getVar(name);
      s.ed.setTokens([v(name)]);
      setResult({ ok: true, value: val }, { label: `${name}=` });
      s.done = true;
    }
  }

  function toggleSD() {
    if (s.screen?.type === 'list') { s.screen.showFrac = !s.screen.showFrac; return; }
    const r = s.result;
    if (!r) return;
    r.eng = null;
    r.dms = false;
    r.fact = false;
    if (r.frac || r.exact) r.showFrac = !r.showFrac;
  }

  function engKey(dir) {
    const r = s.result;
    if (!s.done || !r || typeof r.value !== 'number') return;
    Object.assign(r, { showFrac: false, dms: false, fact: false });
    r.eng = r.eng === null ? 0 : r.eng + dir;
  }

  function dmsKey() {
    const r = s.result;
    if (s.done && r && typeof r.value === 'number') {
      r.dms = !r.dms;
      Object.assign(r, { eng: null, showFrac: false, fact: false });
      return;
    }
    insert(tok('°', '', 'dms'));
  }

  // FACT: prime factors of the integer answer, e.g. 360 → 2³×3²×5.
  function factKey() {
    const r = s.result;
    if (!s.done || !r || !factorize(r.value)) { s.error = 'Math ERROR'; s.done = false; s.result = null; return; }
    r.fact = !r.fact;
  }

  function setBase(b) {
    s.base = b;
    if (s.result) s.result.base = b; // the answer is shown in the new base
  }

  // ---------- CALC / SOLVE prompts ----------
  // A prompt asks for values one by one: "X?" then "=".
  function varAsk(name) {
    return { label: `${name}?`, get: () => engine.getVar(name), set: (val) => engine.setVar(name, val) };
  }

  function startCalc() {
    if (s.prompt || s.ed.isEmpty() || s.mode === 'BASEN') return;
    let tokens;
    let c;
    try { tokens = flat(); c = toCode(tokens); } catch { s.error = 'Syntax ERROR'; return; }
    const assign = tokens[0]?.k === 'var' && tokens[1]?.k === 'eq';
    // "Y = X² + 1": only the right side's variables are asked; Y receives the result.
    const vars = engine.varsIn(assign ? toCode(tokens.slice(2)) : c.replaceAll(';', '\n'));
    startPrompt(vars.map(varAsk), () => {
      if (setResult(evaluate(tokens))) s.done = true;
    });
  }

  function startSolve() {
    if (s.prompt || s.ed.isEmpty() || !['COMP', 'STAT', 'TABLE'].includes(s.mode)) return;
    let f;
    try {
      const tokens = flat();
      const parts = splitAtEquals(tokens);
      f = parts ? `(${toCode(parts[0])})-(${toCode(parts[1].length ? parts[1] : [num('0')])})` : toCode(tokens);
    } catch { s.error = 'Syntax ERROR'; return; }
    const vars = engine.varsIn(f);
    // Solve for X; an equation without X is solved for its first variable.
    const target = vars.includes('X') ? 'X' : vars[0];
    if (!target) { s.error = "Can't Solve"; return; }
    startPrompt([...vars.filter((n) => n !== target), target].map(varAsk), () => {
      const guess = engine.getVar(target);
      let root;
      try {
        root = engine.solveFor(f, target, typeof guess === 'number' ? guess : 0);
      } catch {
        s.error = "Can't Solve";
        return;
      }
      engine.setVar('Ans', root);
      const lr = engine.evaluate(f);
      const residual = lr.ok && typeof lr.value === 'number' ? formatNumber(Math.abs(lr.value) < 1e-15 ? 0 : lr.value) : '?';
      if (setResult({ ok: true, value: root }, { label: `${target}=`, note: `L−R = ${residual}` })) s.done = true;
    });
  }

  function startPrompt(asks, done) {
    s.done = false;
    s.error = null;
    s.result = null;
    remember(s.ed);
    s.prompt = { asks, i: 0, done, saved: s.ed.clone() };
    s.ed = new Editor();
    if (!asks.length) finishPrompt();
  }

  function promptEquals() {
    const p = s.prompt;
    if (!s.ed.isEmpty()) {
      let r;
      try { r = evaluate(flat()); } catch { r = { ok: false, error: 'Syntax ERROR' }; }
      if (!r.ok) { s.error = r.error; return; }
      p.asks[p.i].set(r.value);
    }
    s.ed = new Editor();
    p.i++;
    if (p.i >= p.asks.length) finishPrompt();
  }

  function finishPrompt() {
    const p = s.prompt;
    s.prompt = null;
    s.ed = p.saved;
    s.ed.moveToEnd();
    p.done();
  }

  // ---------- TABLE ----------
  const tableSettings = { start: 1, end: 5, step: 1 };

  function startTable() {
    if (s.ed.isEmpty()) return;
    let c;
    try { c = toCode(flat()); } catch { s.error = 'Syntax ERROR'; return; }
    const ask = (key, label) => ({ label, get: () => tableSettings[key], set: (val) => { tableSettings[key] = val; } });
    startPrompt([ask('start', 'Start?'), ask('end', 'End?'), ask('step', 'Step?')], () => {
      const { start, end, step } = tableSettings;
      const count = step === 0 ? Infinity : Math.floor((end - start) / step + 1e-9) + 1;
      if (!(count >= 1) || count > 30) { s.error = count > 30 ? 'Insufficient MEM' : 'Math ERROR'; return; }
      const saveX = engine.getVar('X');
      const rows = [];
      for (let i = 0; i < count; i++) {
        const x = Number((start + i * step).toPrecision(12));
        engine.setVar('X', x);
        const r = engine.evaluate(c);
        rows.push([x, r.ok && typeof r.value === 'number' ? r.value : 'ERROR']);
      }
      engine.setVar('X', saveX);
      s.screen = { type: 'table', rows, i: 0 };
    });
  }

  // ---------- mode screens: grid editor, result list, table ----------
  function openGrid(o) {
    s.screen = { type: 'grid', r: 0, c: 0, input: [], ...o };
  }

  function gridCommit() {
    const g = s.screen;
    if (!g.input.length) return true;
    const r = evaluate(g.input);
    if (!r.ok || typeof r.value !== 'number') { s.error = r.ok ? 'Math ERROR' : r.error; return false; }
    if (g.r >= g.data.length) g.data.push(g.newRow ? g.newRow() : new Array(g.cols.length).fill(null));
    g.data[g.r][g.c] = r.value;
    g.input = [];
    g.changed?.();
    return true;
  }

  function gridMove(dr, dc) {
    const g = s.screen;
    const maxRow = g.growable ? Math.min(g.data.length, g.maxRows - 1) : g.data.length - 1;
    g.r = Math.min(maxRow, Math.max(0, g.r + dr));
    g.c = Math.min(g.cols.length - 1, Math.max(0, g.c + dc));
  }

  function gridAdvance() {
    const g = s.screen;
    if (g.advance === 'down') { gridMove(1, 0); return; }
    if (g.c < g.cols.length - 1) gridMove(0, 1);
    else if (g.r < g.data.length - 1) { g.r++; g.c = 0; }
  }

  function gridDel() {
    const g = s.screen;
    s.error = null;
    if (g.input.length) { g.input.pop(); return; }
    if (g.growable && g.r < g.data.length) { g.data.splice(g.r, 1); g.changed?.(); }
  }

  function screenNav(dir) {
    const scr = s.screen;
    s.error = null;
    const d = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[dir];
    if (scr.type === 'grid') {
      if (gridCommit()) gridMove(...d);
    } else if (scr.type === 'table') {
      scr.i = Math.min(scr.rows.length - 1, Math.max(0, scr.i + d[0]));
    }
  }

  function screenEquals() {
    const scr = s.screen;
    if (scr.type === 'grid') {
      if (scr.input.length) { if (gridCommit()) gridAdvance(); return; }
      scr.onEquals?.();
      return;
    }
    if (scr.type === 'list' || scr.type === 'table') screenBack();
  }

  function screenAC() {
    const scr = s.screen;
    if (s.error) { s.error = null; return; }
    if (scr.type === 'grid') {
      if (scr.input.length) { scr.input = []; return; }
      scr.onExit?.();
      return;
    }
    screenBack();
  }

  function screenBack() {
    s.screen = s.screen.back ?? null;
    s.error = null;
  }

  // ---------- EQN ----------
  function openEqn(type) {
    const t = EQN_TYPES[type];
    const data = Array.from({ length: t.n }, () => new Array(t.cols.length).fill(0));
    openGrid({
      kind: 'eqn', eqnType: type, data, cols: t.cols, title: t.label, advance: 'right',
      onEquals: () => solveEqn(),
    });
  }

  function solveEqn() {
    const g = s.screen;
    let items;
    try {
      if (g.eqnType <= 1) {
        const x = solveLinear(g.data);
        items = x.map((val, i) => ({ label: `${'XYZ'[i]}=`, value: val }));
      } else {
        const roots = polyRoots(g.data[0], engine.math);
        items = roots.map((r, i) => ({
          label: `X${i + 1}=`,
          value: r.im ? engine.math.complex(r.re, r.im) : r.re,
        }));
      }
    } catch (e) {
      s.error = shortError(e);
      return;
    }
    s.screen = { type: 'list', items, back: g, showFrac: true };
  }

  // ---------- MATRIX / VECTOR ----------
  function storeMatrix(name, data, vector) {
    engine.setVar(name, engine.math.matrix(vector ? data[0].slice() : data.map((r) => r.slice())));
  }

  function editMatrix(name, rows, cols, keep) {
    const cur = engine.getVar(name);
    let data;
    if (keep && cur?.isMatrix) {
      const arr = cur.toArray();
      data = Array.isArray(arr[0]) ? arr.map((r) => r.slice()) : [arr.slice()];
    } else {
      data = Array.from({ length: rows }, () => new Array(cols).fill(0));
      storeMatrix(name, data, false);
    }
    openGrid({
      kind: 'matrix', name, data, cols: data[0].map((_, i) => String(i + 1)), title: name,
      advance: 'right', changed: () => storeMatrix(name, data, false), onExit: () => { s.screen = null; },
    });
  }

  function editVector(name, n, keep) {
    const cur = engine.getVar(name);
    let data;
    if (keep && cur?.isMatrix) data = [cur.toArray().slice()];
    else {
      data = [new Array(n).fill(0)];
      storeMatrix(name, data, true);
    }
    openGrid({
      kind: 'vector', name, data, cols: data[0].map((_, i) => String(i + 1)), title: name, advance: 'right',
      changed: () => storeMatrix(name, data, true), onExit: () => { s.screen = null; },
    });
  }

  // ---------- STAT ----------
  const isOneVar = () => s.stat?.type === '1var';

  function statCols() {
    const cols = isOneVar() ? ['X'] : ['X', 'Y'];
    if (opts.freq) cols.push('FREQ');
    return cols;
  }

  function openStatEditor() {
    const st = s.stat;
    const cols = statCols();
    // Rows keep the FREQ value in the last column; a new row starts with FREQ 1 (Casio).
    for (const r of st.rows) while (r.length < cols.length) r.push(1);
    openGrid({
      kind: 'stat', data: st.rows, cols, growable: true,
      newRow: () => cols.map((c) => (c === 'FREQ' ? 1 : null)),
      maxRows: isOneVar() ? 80 : 40, advance: 'down', title: STAT_TYPES.find((t) => t.id === st.type).label,
      changed: syncStat, onExit: () => { s.screen = null; },
    });
  }

  function syncStat() {
    if (!s.stat) return;
    const { type, rows } = s.stat;
    const ny = type === '1var' ? 1 : 2;
    const complete = rows.every((r) => r.slice(0, ny).every((x) => typeof x === 'number'));
    if (!complete) { engine.setStat({ type, xs: [], ys: [] }); return; }
    engine.setStat({
      type,
      xs: rows.map((r) => r[0]),
      ys: type === '1var' ? [] : rows.map((r) => r[1]),
      fs: opts.freq ? rows.map((r) => (typeof r[ny] === 'number' ? r[ny] : 1)) : null,
    });
  }

  function chooseStatType(id) {
    s.stat = { type: id, rows: [] };
    syncStat();
    openStatEditor();
  }

  // ---------- modes ----------
  function setMode(mode) {
    s.mode = mode;
    s.screen = null;
    s.base = 10;
    clearAll();
    relabelKeys();
    if (mode !== 'STAT') engine.setStat(null);
    if (mode === 'EQN') openMenu('eqnType');
    else if (mode === 'STAT') openMenu('statType');
    else if (mode === 'MATRIX') openMenu('matSel', 'dim');
    else if (mode === 'VECTOR') openMenu('vctSel', 'dim');
  }

  // ---------- menus ----------
  const item = (label, runFn) => ({ label, run: runFn });
  const insertItem = (label, t) => item(label, () => insert(t));
  const statVar = (label, name) => insertItem(label, v(label, `stat("${name}")`));
  const setOpt = (key, value, note) => () => {
    opts[key] = value;
    saveOpts();
    if (key === 'freq' && s.stat) { syncStat(); }
    if (note) flash(note);
  };

  function openMenu(name, arg) {
    const m = buildMenu(name, arg);
    if (m) s.menu = m;
  }

  function buildMenu(name, arg) {
    switch (name) {
      case 'mode':
        return { title: 'MODE', items: MODES.map((m) => item(MODE_LABEL[m], () => setMode(m))) };
      case 'setup':
        return {
          title: 'SETUP',
          pages: [
            [
              item('MthIO', setOpt('io', 'math', 'MathIO')), item('LineIO', setOpt('io', 'line', 'LineIO')),
              item('Deg', () => setAngle('DEG')), item('Rad', () => setAngle('RAD')), item('Gra', () => setAngle('GRA')),
              item('Fix', () => openMenu('digits', 'fix')), item('Sci', () => openMenu('digits', 'sci')),
              item('Norm', () => openMenu('digits', 'norm')),
            ],
            [
              item('ab/c', setOpt('fracForm', 'mixed', 'ab/c')), item('d/c', setOpt('fracForm', 'improper', 'd/c')),
              item('CMPLX', () => { s.menu = { title: 'CMPLX', items: [item('a+bi', setOpt('cplx', 'rect', 'a+bi')), item('r∠θ', setOpt('cplx', 'polar', 'r∠θ'))] }; }),
              item('STAT', () => { s.menu = { title: 'Frequency?', items: [item('ON', setOpt('freq', true, 'Frequency ON')), item('OFF', setOpt('freq', false, 'Frequency OFF'))] }; }),
              item('Disp', () => { s.menu = { title: 'Disp', items: [item('Dot', setOpt('comma', false, 'Dot')), item('Comma', setOpt('comma', true, 'Comma'))] }; }),
            ],
          ],
        };
      case 'digits': {
        const label = { fix: 'Fix 0~9?', sci: 'Sci 0~9?  (0 = 10 digits)', norm: 'Norm 1~2?' }[arg];
        return {
          title: label, items: [], digits: 1, buf: '',
          onNumber: (n) => {
            if (arg === 'norm' && n !== 1 && n !== 2) return false;
            setDisplay(arg, arg === 'sci' && n === 0 ? 10 : n);
            onSettings();
            return true;
          },
        };
      }
      case 'clr':
        return {
          title: 'CLEAR',
          items: ['Setup', 'Memory', 'All'].map((what) => item(what, () => {
            if (what !== 'Memory') {
              engine.setAngle('DEG');
              setDisplay('norm', 1);
              Object.assign(opts, DEFAULT_OPTS);
              saveOpts();
              onSettings();
            }
            if (what !== 'Setup') {
              for (const n of [...MEMORY_VARS, 'Ans']) engine.setVar(n, 0);
            }
            clearAll();
            flash(`${what} cleared`);
          })),
        };
      case 'drg':
        if (s.mode === 'BASEN') return null;
        return {
          title: 'DRG▶',
          items: [insertItem('°', tok('°', 'fromDeg(', 'postfn')), insertItem('ʳ', tok('ʳ', 'fromRad(', 'postfn')),
            insertItem('ᵍ', tok('ᵍ', 'fromGra(', 'postfn'))],
        };
      case 'const':
        return {
          title: 'CONST  01~40?', list: true, digits: 2, buf: '',
          items: CONSTANTS.map(([sym, desc], i) => item(`${String(i + 1).padStart(2, '0')} ${sym}  ${desc}`,
            () => insert(v(sym, `CONST(${i + 1})`)))),
          onNumber: (n) => {
            if (!CONSTANTS[n - 1]) return false;
            insert(v(CONSTANTS[n - 1][0], `CONST(${n})`));
            return true;
          },
        };
      case 'conv':
        return {
          title: 'CONV  01~40?', list: true, digits: 2, buf: '',
          items: CONVERSIONS.map(([label], i) => item(`${String(i + 1).padStart(2, '0')} ${label}`,
            () => insert(tok(label, `CONV(${i + 1},`, 'postfn')))),
          onNumber: (n) => {
            if (!CONVERSIONS[n - 1]) return false;
            insert(tok(CONVERSIONS[n - 1][0], `CONV(${n},`, 'postfn'));
            return true;
          },
        };
      case 'eqnType':
        return { title: 'EQN', items: EQN_TYPES.map((t, i) => item(t.label, () => openEqn(i))) };
      case 'statType':
        return { title: 'STAT type', items: STAT_TYPES.map((t) => item(t.label, () => chooseStatType(t.id))) };
      case 'matSel':
        return {
          title: 'Matrix?',
          items: ['MatA', 'MatB', 'MatC'].map((n) => item(n, () => {
            if (arg === 'dim' || !engine.getVar(n)?.isMatrix) openMenu('matDim', n);
            else editMatrix(n, 0, 0, true);
          })),
        };
      case 'matDim':
        return { title: `${arg}  (m×n)`, items: MAT_DIMS.map(([r, c]) => item(`${r}×${c}`, () => editMatrix(arg, r, c, false))) };
      case 'vctSel':
        return {
          title: 'Vector?',
          items: ['VctA', 'VctB', 'VctC'].map((n) => item(n, () => {
            if (arg === 'dim' || !engine.getVar(n)?.isMatrix) openMenu('vctDim', n);
            else editVector(n, 0, true);
          })),
        };
      case 'vctDim':
        return { title: `${arg}  (m)`, items: [item('3', () => editVector(arg, 3, false)), item('2', () => editVector(arg, 2, false))] };

      // SHIFT 1..5 menus only work in their mode, like the Casio.
      case 'stat': {
        if (s.mode !== 'STAT' || !s.stat) return null;
        const one = isOneVar();
        const reg = s.stat.type === 'quad'
          ? [statVar('A', 'A'), statVar('B', 'B'), statVar('C', 'C'), insertItem('x̂1', tok('x̂1', 'xhat1(', 'postfn')),
            insertItem('x̂2', tok('x̂2', 'xhat2(', 'postfn')), insertItem('ŷ', tok('ŷ', 'yhat(', 'postfn'))]
          : [statVar('A', 'A'), statVar('B', 'B'), statVar('r', 'r'), insertItem('x̂', tok('x̂', 'xhat(', 'postfn')),
            insertItem('ŷ', tok('ŷ', 'yhat(', 'postfn'))];
        const sub = (title, items) => () => { s.menu = { title, items }; };
        return {
          title: 'STAT',
          items: [
            item('Type', () => openMenu('statType')),
            item('Data', () => openStatEditor()),
            item('Sum', sub('Sum', one
              ? [statVar('Σx²', 'sumx2'), statVar('Σx', 'sumx')]
              : [statVar('Σx²', 'sumx2'), statVar('Σx', 'sumx'), statVar('Σy²', 'sumy2'), statVar('Σy', 'sumy'),
                statVar('Σxy', 'sumxy'), statVar('Σx³', 'sumx3'), statVar('Σx²y', 'sumx2y'), statVar('Σx⁴', 'sumx4')])),
            item('Var', sub('Var', one
              ? [statVar('n', 'n'), statVar('x̄', 'xbar'), statVar('σx', 'sigmax'), statVar('sx', 'sx')]
              : [statVar('n', 'n'), statVar('x̄', 'xbar'), statVar('σx', 'sigmax'), statVar('sx', 'sx'),
                statVar('ȳ', 'ybar'), statVar('σy', 'sigmay'), statVar('sy', 'sy')])),
            one
              ? item('Distr', sub('Distr', [insertItem('P(', fn('P(', 'P(')), insertItem('Q(', fn('Q(', 'Q(')),
                insertItem('R(', fn('R(', 'R(')), insertItem('▶t', tok('▶t', 'tnorm(', 'postfn'))]))
              : item('Reg', sub('Reg', reg)),
            item('MinMax', sub('MinMax', one
              ? [statVar('minX', 'minX'), statVar('maxX', 'maxX')]
              : [statVar('minX', 'minX'), statVar('maxX', 'maxX'), statVar('minY', 'minY'), statVar('maxY', 'maxY')])),
          ],
        };
      }
      case 'cmplx':
        if (s.mode !== 'CMPLX') return null;
        return {
          title: 'CMPLX',
          items: [insertItem('arg', fn('arg(', 'arg(')), insertItem('Conjg', fn('Conjg(', 'Conjg(')),
            insertItem('▶r∠θ', tok('▶r∠θ', 'polar', 'fmt')), insertItem('▶a+bi', tok('▶a+bi', 'rect', 'fmt'))],
        };
      case 'logic':
        if (s.mode !== 'BASEN') return null;
        return {
          title: 'BASE',
          pages: [
            [insertItem('and', tok(' and ', 'and', 'bop')), insertItem('or', tok(' or ', 'or', 'bop')),
              insertItem('xor', tok(' xor ', 'xor', 'bop')), insertItem('xnor', tok(' xnor ', 'xnor', 'bop')),
              insertItem('Not(', fn('Not(', 'Not(')), insertItem('Neg(', fn('Neg(', 'Neg('))],
            // Prefixes: enter the next number in another base.
            [insertItem('d', tok('d', '10', 'bp')), insertItem('h', tok('h', '16', 'bp')),
              insertItem('b', tok('b', '2', 'bp')), insertItem('o', tok('o', '8', 'bp'))],
          ],
        };
      case 'matrix':
        if (s.mode !== 'MATRIX') return null;
        return {
          title: 'MATRIX',
          items: [item('Dim', () => openMenu('matSel', 'dim')), item('Data', () => openMenu('matSel', 'data')),
            ...['MatA', 'MatB', 'MatC', 'MatAns'].map((n) => insertItem(n, v(n))),
            insertItem('det', fn('det(', 'det(')), insertItem('Trn', fn('Trn(', 'Trn('))],
        };
      case 'vector':
        if (s.mode !== 'VECTOR') return null;
        return {
          title: 'VECTOR',
          items: [item('Dim', () => openMenu('vctSel', 'dim')), item('Data', () => openMenu('vctSel', 'data')),
            ...['VctA', 'VctB', 'VctC', 'VctAns'].map((n) => insertItem(n, v(n))),
            insertItem('Dot', tok('·', '', 'dot'))],
        };
      default:
        return null;
    }
  }

  /** Menus with pages (SETUP, BASE) show one page at a time; ▼ / ▲ flip pages. */
  function menuItems(m) {
    return m.pages ? m.pages[m.page ?? 0] : m.items;
  }

  function setAngle(a) {
    engine.setAngle(a);
    onSettings();
  }

  function menuKey(key) {
    const m = s.menu;
    const act = face(key).m[1];
    if (act.a === 'ac') { s.menu = null; s.shift = false; return; }
    if (act.a === 'shift') { s.shift = !s.shift; return; }
    if (act.a === 'up' || act.a === 'down') {
      if (m.pages) { m.page = Math.min(m.pages.length - 1, Math.max(0, (m.page ?? 0) + (act.a === 'down' ? 1 : -1))); return; }
      const list = line.querySelector('.menu');
      if (list) list.scrollTop += act.a === 'up' ? -60 : 60;
      return;
    }
    if (act.a === 'del' && m.digits) { m.buf = m.buf.slice(0, -1); return; }
    if (key.digit === undefined) return;
    if (m.digits) {
      m.buf += key.digit;
      if (m.buf.length < m.digits) return;
      const n = Number(m.buf);
      m.buf = '';
      s.menu = null;
      if (!m.onNumber(n)) s.menu = m; // invalid number: stay in the menu
      return;
    }
    chooseItem(key.digit);
  }

  function chooseItem(n) {
    const it = s.menu && menuItems(s.menu)[n - 1];
    if (!it) return;
    s.menu = null;
    s.shift = false;
    it.run();
  }

  // ---------- rendering ----------
  const dec = (text) => (opts.comma ? String(text).replace(/\./g, ',') : String(text));

  function render() {
    settle();
    onChange();
    renderHistory();
    bar('copy').disabled = !copyText();
    const flags = [];
    if (s.shift) flags.push(['S', 'f-shift']);
    if (s.alpha) flags.push(['A', 'f-alpha']);
    if (MODE_IND[s.mode]) flags.push([MODE_IND[s.mode]]);
    if (s.mode === 'BASEN') flags.push([BASE_NAME[s.base]]);
    if (engine.getVar('M') !== 0) flags.push(['M']);
    if (s.sto) flags.push(['STO']);
    if (s.rcl) flags.push(['RCL']);
    if (s.hyp) flags.push(['hyp']);
    flags.push([engine.angle[0]]);
    if (display.kind !== 'norm') flags.push([display.kind === 'fix' ? 'FIX' : 'SCI']);
    flags.push([mathIO() ? 'Math' : 'Line', 'f-io']);
    ind.replaceChildren(...flags.map(([t, cls]) => {
      const e = document.createElement('span');
      e.textContent = t;
      if (cls) e.className = cls;
      return e;
    }));

    line.replaceChildren();
    res.replaceChildren();
    res.className = 'res';
    lcd.scrollTop = 0;

    if (s.menu) return renderMenu();
    if (s.screen) {
      if (s.screen.type === 'grid') renderGrid(s.screen);
      else if (s.screen.type === 'list') renderList(s.screen);
      else if (s.screen.type === 'table') renderTable(s.screen);
      if (s.error) setError();
      else if (s.msg) setMsg();
      return;
    }

    if (s.prompt) {
      const a = s.prompt.asks[s.prompt.i];
      const q = document.createElement('div');
      q.className = 'ask';
      q.textContent = `${a.label}   (now ${dec(formatValue(a.get(), engine.math))})`;
      line.append(q);
      renderEditor(line, s.ed, true);
      if (s.error) setError();
      return;
    }

    if (s.mode === 'TABLE') {
      const l = document.createElement('span');
      l.className = 'fx';
      l.textContent = 'f(X)=';
      line.append(l);
    }
    renderEditor(line, s.ed, !s.done && !s.error);
    if (s.msg) setMsg();
    else if (s.error) setError();
    else if (s.result) renderResult();
    const caretEl = line.querySelector('.caret');
    if (caretEl) caretEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    else line.scrollLeft = line.scrollWidth;
  }

  function setMsg() {
    res.textContent = s.msg;
    res.classList.add('msg');
  }

  function setError() {
    res.replaceChildren();
    res.classList.add('err');
    const t = document.createElement('div');
    t.className = 'etitle';
    t.textContent = s.error;
    const h = document.createElement('div');
    h.className = 'ehint';
    h.textContent = '[AC] Cancel  [◀][▶] Goto';
    res.append(t, h);
  }

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const caret = () => el('span', 'caret');

  /** Draw the editor: templates as 2-D layout (MathIO) or a flat line (LineIO). */
  function renderEditor(parent, ed, showCursor) {
    const box = el('div', 'toks');
    renderSeq(box, ed.root, ed, showCursor);
    parent.append(box);
  }

  function renderSeq(parent, seq, ed, showCursor) {
    const here = showCursor && ed.cur.seq === seq;
    if (!seq.items.length && seq.parent) {
      const empty = el('span', 'slot empty');
      if (here) empty.append(caret());
      parent.append(empty);
      return;
    }
    let exponent = false; // digits right after ×10 are drawn as a superscript: 3×10⁻⁵
    seq.items.forEach((it, i) => {
      if (here && i === ed.cur.i) parent.append(caret());
      if (it.k === 'tpl') { parent.append(renderTemplate(it, ed, showCursor)); exponent = false; return; }
      const span = el('span', null, it.k === 'num' ? dec(it.d) : it.d);
      if (it.k === 'e10') exponent = true;
      else if (exponent && (it.k === 'num' || it.c === '-')) span.className = 'exp';
      else exponent = false;
      if (it.k === 'post') span.className = 'sup';
      parent.append(span);
    });
    if (here && ed.cur.i === seq.items.length) parent.append(caret());
  }

  function renderTemplate(node, ed, showCursor) {
    const slot = (k, cls = 'slot') => {
      const e = el('span', cls);
      renderSeq(e, node.slots[k], ed, showCursor);
      return e;
    };
    const frac = (a, b) => {
      const f = el('span', 't-frac');
      f.append(slot(a, 'slot t-num'), slot(b, 'slot t-den'));
      return f;
    };
    const radical = (body, index) => {
      const r = el('span', 't-sqrt');
      if (index) r.append(index);
      r.append(el('span', 't-radsign', '√'));
      const b = el('span', 't-radbody');
      b.append(body);
      r.append(b);
      return r;
    };
    const wrap = el('span', `tpl t-${node.t}`);
    switch (node.t) {
      case 'frac': wrap.append(frac(0, 1)); break;
      case 'mixed': wrap.append(slot(0), frac(1, 2)); break;
      case 'sqrt': wrap.append(radical(slot(0))); break;
      case 'cbrt': wrap.append(radical(slot(0), el('span', 't-index', '3'))); break;
      case 'root': wrap.append(radical(slot(1), slot(0, 'slot t-index'))); break;
      case 'pow': wrap.append(slot(0, 'slot t-sup')); break;
      case 'abs': wrap.append('|', slot(0), '|'); break;
      case 'logab': wrap.append('log', slot(0, 'slot t-sub'), '(', slot(1), ')'); break;
      case 'int': {
        const lim = el('span', 't-lims');
        lim.append(slot(2, 'slot t-small'), slot(1, 'slot t-small'));
        wrap.append(el('span', 't-big', '∫'), lim, slot(0), el('span', 't-dx', 'dx'));
        break;
      }
      case 'ddx': {
        const at = el('span', 't-at');
        at.append('x=', slot(1, 'slot t-small'));
        wrap.append(el('span', 't-ddx', 'd/dx'), '(', slot(0), ')', at);
        break;
      }
      case 'sigma': {
        const col = el('span', 't-lims t-sigma');
        const bottom = el('span', 'slot t-small');
        bottom.append('x=', slot(1, 'slot'));
        col.append(slot(2, 'slot t-small'), el('span', 't-big', 'Σ'), bottom);
        wrap.append(col, '(', slot(0), ')');
        break;
      }
      default: break;
    }
    return wrap;
  }

  const fracEl = (top, bottom) => {
    const f = el('span', 'frac');
    const t = el('span');
    t.append(top);
    const b = el('span', null, String(bottom));
    f.append(t, b);
    return f;
  };
  const surdEl = (coef, rad) => {
    const span = el('span', 'surd');
    if (coef !== 1) span.append(String(coef));
    const r = el('span', 't-sqrt');
    r.append(el('span', 't-radsign', '√'), el('span', 't-radbody', String(rad)));
    span.append(r);
    return span;
  };

  /** Append a value to node: fraction, surd, π form, complex, matrix, BASE-N, ENG, DMS, FACT or plain. */
  function appendValue(node, value, o = {}) {
    if (o.base) { node.append(formatBase(value, o.base)); return; }
    if (value?.isMatrix) {
      const arr = value.toArray();
      const rows = Array.isArray(arr[0]) ? arr : [arr];
      const t = el('table', 'mat');
      for (const r of rows) {
        const tr = el('tr');
        for (const x of r) {
          // Matrix answers show simple fractions, like the Casio: 3/2 rather than 1.5.
          const f = typeof x === 'number' ? toFraction(x) : null;
          tr.append(el('td', null, f ? `${f.n}/${f.d}` : dec(formatValue(x, engine.math))));
        }
        t.append(tr);
      }
      node.append(t);
      return;
    }
    if (value?.isComplex && o.polar) {
      const r = Math.hypot(value.re, value.im);
      const unit = { DEG: Math.PI / 180, GRA: Math.PI / 200, RAD: 1 }[engine.angle];
      const th = Math.atan2(value.im, value.re) / unit;
      node.append(dec(`${formatNumber(r)}∠${formatNumber(Math.abs(th) < 1e-12 ? 0 : th)}`));
      return;
    }
    if (typeof value === 'number') {
      if (o.fact) {
        const parts = factorize(value).map(([p, e]) => (e > 1 ? `${p}${'⁰¹²³⁴⁵⁶⁷⁸⁹'[e] ?? `^${e}`}` : String(p)));
        node.append(parts.join('×'));
        return;
      }
      if (o.dms) { node.append(dec(formatDMS(value))); return; }
      if (o.eng !== null && o.eng !== undefined) { node.append(dec(formatEng(value, o.eng))); return; }
      if (o.showFrac) {
        const frac = toFraction(value);
        if (frac) {
          const neg = frac.n < 0 ? '−' : '';
          const mixed = o.mixed ? toMixed({ n: Math.abs(frac.n), d: frac.d }) : null;
          if (!mathIO()) { // LineIO: 5⌟4, 1⌟1⌟4
            node.append(mixed ? `${neg}${mixed.whole}⌟${mixed.n}⌟${mixed.d}` : `${neg}${Math.abs(frac.n)}⌟${frac.d}`);
            return;
          }
          node.append(neg);
          if (mixed) node.append(String(mixed.whole), fracEl(String(mixed.n), mixed.d));
          else node.append(fracEl(String(Math.abs(frac.n)), frac.d));
          return;
        }
        const ex = mathIO() && display.kind === 'norm' ? exactForm(value) : null;
        if (ex?.kind === 'surd') {
          if (ex.sign < 0) node.append('−');
          node.append(ex.den === 1 ? surdEl(ex.coef, ex.rad) : fracEl(surdEl(ex.coef, ex.rad), ex.den));
          return;
        }
        if (ex?.kind === 'pi') {
          if (ex.n < 0) node.append('−');
          const top = `${Math.abs(ex.n) === 1 ? '' : Math.abs(ex.n)}π`;
          node.append(ex.d === 1 ? top : fracEl(top, ex.d));
          return;
        }
      }
    }
    node.append(dec(formatValue(value, engine.math)));
  }

  /** A value as one line of text, in the form the display shows it. */
  function valueText(value, o) {
    if (o.base) return formatBase(value, o.base);
    const special = (value?.isComplex && o.polar)
      || (typeof value === 'number' && (o.fact || o.dms || (o.eng !== null && o.eng !== undefined)));
    if (special) { // already one line on the display
      const box = el('span');
      appendValue(box, value, o);
      return box.textContent;
    }
    if (typeof value === 'number' && o.showFrac) {
      const frac = toFraction(value);
      if (frac) {
        const mixed = o.mixed ? toMixed({ n: Math.abs(frac.n), d: frac.d }) : null;
        return mixed ? `${frac.n < 0 ? '−' : ''}${mixed.whole} ${mixed.n}/${mixed.d}` : `${frac.n}/${frac.d}`;
      }
      const ex = mathIO() && display.kind === 'norm' ? exactForm(value) : null;
      if (ex) {
        const [k, sign] = ex.kind === 'surd' ? [ex.coef, ex.sign] : [Math.abs(ex.n), ex.n];
        const d = ex.kind === 'surd' ? ex.den : ex.d;
        return `${sign < 0 ? '−' : ''}${k === 1 ? '' : k}${ex.kind === 'surd' ? `√${ex.rad}` : 'π'}${d === 1 ? '' : `/${d}`}`;
      }
    }
    return dec(formatValue(value, engine.math));
  }

  function resultText(r, withLabel) {
    if (r.polrec && r.value?.isMatrix) {
      const names = r.polrec === 'Pol' ? ['r', 'θ'] : ['X', 'Y'];
      return r.value.toArray().map((x, i) => `${names[i]}=${valueText(x, { showFrac: true })}`).join(', ');
    }
    const text = valueText(r.value, { ...r, base: s.mode === 'BASEN' ? (r.base ?? s.base) : null });
    return (withLabel && r.label ? r.label : '') + text;
  }

  /** What the Copy button copies: the result on the screen, or the solutions of EQN. */
  function copyText() {
    if (s.menu || s.error) return '';
    if (s.screen) {
      if (s.screen.type !== 'list') return '';
      return s.screen.items.map((it) => `${it.label}${valueText(it.value, { showFrac: s.screen.showFrac })}`).join(', ');
    }
    return s.done && s.result ? resultText(s.result, false) : '';
  }

  function renderHistory() {
    bar('history').classList.toggle('on', s.showHistory);
    histEl.hidden = !s.showHistory;
    if (!s.showHistory) return;
    const rows = modeHistory();
    histEl.replaceChildren();
    if (!rows.length) {
      histEl.append(el('div', 'khist-empty', `No calculations in ${MODE_LABEL[s.mode]} yet`));
      return;
    }
    for (const h of rows) {
      const b = el('button', 'khist-row');
      b.type = 'button';
      b.onclick = () => { recall(h); render(); };
      const q = el('div', 'khist-q');
      renderEditor(q, h.ed, false);
      b.append(q, el('div', 'khist-a', h.text));
      histEl.append(b);
    }
    const clear = el('button', 'khist-clear', 'Clear this history');
    clear.type = 'button';
    clear.onclick = () => {
      s.history = s.history.filter((h) => h.mode !== s.mode);
      s.histIdx = -1;
      saveHistory();
      render();
    };
    histEl.append(clear);
    histEl.scrollTop = histEl.scrollHeight;
  }

  function renderResult() {
    const r = s.result;
    if (r.note) res.append(el('div', 'note', dec(r.note)));
    // Pol / Rec: two lines, r and θ (or X and Y), also stored in X and Y.
    if (r.polrec && r.value?.isMatrix) {
      const [a, b] = r.value.toArray();
      const names = r.polrec === 'Pol' ? ['r=', 'θ='] : ['X=', 'Y='];
      [a, b].forEach((x, i) => {
        const row = el('div', 'val');
        row.append(el('span', 'rlabel', names[i]));
        appendValue(row, x, { showFrac: true });
        res.append(row);
      });
      return;
    }
    const main = el('div', 'val');
    if (r.label) main.append(el('span', 'rlabel', r.label));
    try {
      appendValue(main, r.value, {
        base: s.mode === 'BASEN' ? (r.base ?? s.base) : null,
        polar: r.polar, dms: r.dms, eng: r.eng, showFrac: r.showFrac, mixed: r.mixed, fact: r.fact,
      });
    } catch (e) {
      s.error = shortError(e);
      s.result = null;
      setError();
      return;
    }
    res.append(main);
  }

  function renderMenu() {
    const m = s.menu;
    const pageNote = m.pages ? `  ${(m.page ?? 0) + 1}/${m.pages.length} ▼▲` : '';
    line.append(el('div', 'mtitle', m.title + pageNote + (m.digits && m.buf ? `  ${m.buf}` : '')));
    const items = menuItems(m);
    if (!items.length) return;
    const box = el('div', `menu${m.list ? ' list' : ''}`);
    items.forEach((it, i) => {
      const b = el('button', null, m.list ? it.label : `${i + 1}:${it.label}`);
      b.type = 'button';
      b.onclick = () => { s.menu = null; s.shift = false; it.run(); render(); };
      box.append(b);
    });
    line.append(box);
  }

  const cellText = (x) => {
    if (x === null || x === undefined) return '';
    const t = dec(formatValue(x, engine.math));
    return t.length > 9 ? `${t.slice(0, 8)}…` : t;
  };

  /** Table rows that fit on the display next to the title, the header and the value line. */
  const gridRows = () => Math.min(4, Math.max(2, Math.floor((lcd.clientHeight - 92) / 20)));

  function renderGrid(g) {
    line.append(el('div', 'mtitle', g.title));
    const t = el('table', 'grid');
    const head = el('tr');
    head.append(el('th'));
    for (const c of g.cols) head.append(el('th', null, c));
    t.append(head);
    const totalRows = g.growable ? g.data.length + 1 : g.data.length;
    const visible = gridRows();
    const first = Math.max(0, Math.min(g.r - visible + 2, totalRows - visible));
    for (let r = first; r < Math.min(totalRows, first + visible); r++) {
      const tr = el('tr');
      tr.append(el('td', 'rl', String(r + 1)));
      g.cols.forEach((_, c) => {
        const td = el('td', 'cell', cellText(g.data[r]?.[c]));
        if (r === g.r && c === g.c) td.classList.add('sel');
        td.onclick = () => { if (gridCommit()) { g.r = r; g.c = c; } render(); };
        tr.append(td);
      });
      t.append(tr);
    }
    line.append(t);

    // Bottom line: what is being typed, or the full value of the selected cell.
    const bottom = el('div', 'gin');
    if (g.input.length) {
      const ed = new Editor();
      ed.setTokens(g.input);
      renderEditor(bottom, ed, true);
    } else {
      const val = g.data[g.r]?.[g.c];
      bottom.textContent = val === null || val === undefined ? '' : dec(formatValue(val, engine.math));
    }
    res.append(bottom);
    if (g.kind === 'eqn') res.append(el('div', 'note', '[=] on an empty entry: solve'));
  }

  function renderList(l) {
    for (const it of l.items) {
      const row = el('div', 'val');
      row.append(el('span', 'rlabel', it.label));
      appendValue(row, it.value, { showFrac: l.showFrac });
      line.append(row);
    }
  }

  function renderTable(tb) {
    const t = el('table', 'grid');
    const head = el('tr');
    head.append(el('th'), el('th', null, 'X'), el('th', null, 'F(X)'));
    t.append(head);
    const visible = gridRows();
    const first = Math.max(0, Math.min(tb.i - 1, tb.rows.length - visible));
    for (let r = first; r < Math.min(tb.rows.length, first + visible); r++) {
      const tr = el('tr');
      tr.append(el('td', 'rl', String(r + 1)));
      tb.rows[r].forEach((x, c) => {
        const td = el('td', 'cell', typeof x === 'number' ? cellText(x) : x);
        if (r === tb.i && c === 1) td.classList.add('sel');
        td.onclick = () => { tb.i = r; render(); };
        tr.append(td);
      });
      t.append(tr);
    }
    line.append(t);
    const fx = tb.rows[tb.i][1];
    res.append(el('div', 'gin', typeof fx === 'number' ? dec(formatValue(fx, engine.math)) : fx));
  }

  // ---------- physical keyboard ----------
  const byId = (id) => allKeys.find((k) => k.id === id);
  const KEYMAP = {
    Enter: 'eq', '=': 'eq', Backspace: 'del', Escape: 'ac', Delete: 'ac',
    ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
    '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '^': 'pow', '(': 'open', ')': 'close', '.': 'dot',
  };
  const HEX_KEYS = { a: 'neg', b: 'dmsk', c: 'hyp', d: 'sin', e: 'cos', f: 'tan' };
  function onKeyDown(ev) {
    if (root.hidden || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.target instanceof HTMLInputElement || document.querySelector('.help:not([hidden])')) return;
    if (ev.key === ',') { ev.preventDefault(); insert(tok(',', ',', 'comma')); render(); return; }
    let id = /^[0-9]$/.test(ev.key) ? `d${ev.key}` : KEYMAP[ev.key];
    if (!id && s.mode === 'BASEN') id = HEX_KEYS[ev.key.toLowerCase()];
    const key = id && byId(id);
    if (!key) return;
    ev.preventDefault();
    key.el.classList.add('pressed');
    setTimeout(() => key.el.classList.remove('pressed'), 120);
    press(key);
  }
  document.addEventListener('keydown', onKeyDown);

  relabelKeys();
  render();
  return { render };
}

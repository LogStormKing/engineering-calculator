import { createEngine } from './engine.js';
import { toFraction, formatNumber, setDisplay, display, displayLabel } from './format.js';
import { initKeypad } from './keypad.js';
import { initGraph } from './graph.js';
import { initFormulaBook } from './formulabook.js';
import { splitTopLevel } from './input.js';
import { derivativeSteps, equationSteps } from './steps.js';
import { copyFrom } from './clipboard.js';

const engine = createEngine();
const $ = (id) => document.getElementById(id);
const historyEl = $('history');
const input = $('input');

// [label, text to insert, caret offset from the end, extra?]
const CHIPS = [
  ['∫', 'integral(, 0, 1)', 8], ['d/dx', 'ddx(, 1)', 4], ['Σ', 'sigma(, 1, 10)', 8], ['Π', 'product(, 1, 5)', 7],
  ['SOLVE', 'solve(, 1)', 4], ['√', 'sqrt()', 1], ['xʸ', '^', 0], ['π', 'pi', 0], ['e', 'e', 0], ['i', 'i', 0],
  ['Ans', 'Ans', 0], ['log', 'log()', 1], ['ln', 'ln()', 1], ['nCr', 'nCr(, )', 3],
  ['diff', 'diff(, x)', 4, true], ['integrate', 'integrate(, x)', 4, true], ['simplify', 'simplify()', 1, true],
  ['expand', 'expand()', 1, true], ['factor', 'factor()', 1, true], ['ssolve', 'ssolve(, x)', 4, true],
  ['plot', 'plot()', 1, true], ['Formulas', () => book.open(), 0, true],
];

const HELP = [
  ['Basics', [
    ['+ − * / ^ !', 'arithmetic, power, factorial'],
    ['sqrt(x), cbrt(x), nthRoot(x, n)', 'roots'],
    ['log(x) · log(a, b) · ln(x)', 'log₁₀, log base a of b, natural log'],
    ['sin cos tan asin acos atan', 'use the DEG / RAD / GRA setting'],
    ['sinh cosh tanh …', 'hyperbolic'],
    ['nPr(n, r) · nCr(n, r)', 'permutations, combinations'],
    ['Pol(x, y) · Rec(r, θ)', 'polar ↔ rectangular; results also go to X and Y'],
    ['Rnd(x)', 'round to the digits shown (Fix / Sci / Norm)'],
    ['fromDeg(x) · fromRad(x) · fromGra(x)', 'DRG▶: an angle given in another unit'],
    ['1/2x = 1/(2x)', 'a product without * comes before /, like on the Casio'],
    ['a; b', 'several statements (the Casio “:”), last result shown'],
    ['abs, floor, round, Ran(), RanInt(a, b)', ''],
  ]],
  ['Calculus (fx-991ES Plus)', [
    ['integral(f, a, b)', '∫ f dx from a to b'],
    ['ddx(f, a)', 'd/dx f at x = a'],
    ['sigma(f, a, b)', 'Σ over integer x'],
    ['product(f, a, b)', 'Π over integer x (fx-991EX has it, the ES Plus does not)'],
    ['solve(f, guess)', 'x such that f(x) = 0, stored in x'],
  ]],
  ['Memory', [
    ['A = 5', 'store (A–F, X, Y, M, or any name)'],
    ['Ans', 'last answer'],
    ['f(x) = x^2 + 1', 'define your own function'],
  ]],
  ['Equations (EQN)', [
    ['eqn([[1,1,3],[1,-1,1]])', 'x + y = 3, x − y = 1 → [2, 1] (rows: coefficients | constant)'],
    ['roots(a, b, c) · roots(a, b, c, d)', 'quadratic / cubic roots, complex too'],
  ]],
  ['Complex (CMPLX)', [
    ['(1+2i)*(3-i), abs(z), arg(z), Conjg(z)', 'arg uses the angle setting'],
    ['polar(r, θ)', 'r∠θ as a complex number'],
  ]],
  ['Matrix and vector', [
    ['A = [[1,2],[3,4]]', 'matrix; [1,2,3] is a vector'],
    ['det(A) · inv(A) · A^-1 · Trn(A) · A*B', ''],
    ['vmul(a, b) · Dot(a, b) · Abs(v)', 'cross product, dot product, length'],
  ]],
  ['Statistics', [
    ['mean(…) · median(…) · std(…, "uncorrected")', 'std(…) alone is sx (sample), "uncorrected" is σx'],
    ['reg("lin", xs, ys)', '[A, B, r] — also "log", "eexp", "abexp", "pow", "inv"; "quad" gives [A, B, C]'],
    ['P(t) · Q(t) · R(t)', 'normal distribution areas'],
  ]],
  ['Base-N', [['hex(n) · bin(n) · oct(n) · 0xFF · 0b101', 'convert and enter other bases']]],
  ['Constants and units', [
    ['CONST(n)', 'the 40 Casio constants, e.g. CONST(28) = c (see SHIFT 7 on the keypad)'],
    ['CONV(n, x)', 'the 40 Casio conversions, e.g. CONV(1, 10) = 10 in → cm (SHIFT 8)'],
    ['dms(12, 30, 45)', '12°30\'45" as decimal degrees'],
  ]],
  ['EXTRA (not on the Casio)', [
    ['diff(f, x)', 'symbolic derivative; Steps on the answer shows the worked solution'],
    ['integrate(f, x)', 'symbolic integral'],
    ['simplify · expand · factor', 'algebra'],
    ['limit(f, x, a)', 'limit'],
    ['ssolve(eq, x)', 'exact roots, e.g. ssolve(x^2=4, x); Steps for polynomial equations'],
    ['plot(f)', 'draw f(x) in the Graph tab'],
    ['Formulas', 'saved formulas: fill in what you know, the empty variable is calculated'],
  ], true],
];

// ---------- state ----------
const STORE_KEY = 'calc.v1';
const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
let entries = saved.entries || [];
if (saved.angle) engine.setAngle(saved.angle);
if (saved.display) {
  try { setDisplay(saved.display.kind, saved.display.n); } catch { /* ignore bad saved value */ }
}
let recallIndex = -1;

// Memory variables and Ans are kept when the app closes.
const MEMORY_KEY = 'calc.memory.v1';
let savedMemory = localStorage.getItem(MEMORY_KEY);
engine.restoreMemory(savedMemory);
function persistMemory() {
  const now = engine.saveMemory();
  if (now !== savedMemory) localStorage.setItem(MEMORY_KEY, now);
  savedMemory = now;
}

function persist() {
  localStorage.setItem(STORE_KEY, JSON.stringify({
    entries: entries.slice(-200),
    angle: engine.angle,
    display: { ...display },
    mode: currentMode,
  }));
}

// ---------- rendering ----------
/** Worked solution for a diff(…) or ssolve(…) line, or null. */
const stepsCache = new Map();
function stepsOf(text) {
  const m = text.match(/^\s*(diff|ssolve)\s*\((.*)\)\s*$/s);
  if (!m) return null;
  if (!stepsCache.has(text)) {
    const args = splitTopLevel(m[2]).map((a) => a.trim());
    const solve = m[1] === 'diff' ? derivativeSteps : equationSteps;
    stepsCache.set(text, args.length <= 2 ? solve(args[0], args[1] || 'x') : null);
  }
  return stepsCache.get(text);
}

function renderSteps({ steps }) {
  const ol = document.createElement('ol');
  ol.className = 'steps';
  const part = (cls, text) => {
    const d = document.createElement('div');
    d.className = cls;
    d.textContent = text.replaceAll('*', '·');
    return d;
  };
  for (const s of steps) {
    const li = document.createElement('li');
    li.append(part('s-rule', s.rule));
    if (s.detail) li.append(part('s-detail', s.detail));
    if (s.text) li.append(part('s-text', s.text));
    ol.append(li);
  }
  return ol;
}

function renderEntry(entry) {
  const li = document.createElement('li');
  li.className = `entry-row${entry.extra ? ' extra' : ''}${entry.ok ? '' : ' error'}`;

  const q = document.createElement('div');
  q.className = 'q';
  q.textContent = entry.input;
  q.title = 'Click to edit';
  q.onclick = () => { input.value = entry.input; input.focus(); };

  const a = document.createElement('div');
  a.className = 'a';
  if (entry.extra) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = 'EXTRA';
    badge.title = 'Not available on the fx-991ES Plus';
    q.prepend(badge);
  }
  const out = document.createElement('span');
  // Numbers are re-formatted so a Norm/Fix/Sci change applies to old answers too.
  const shown = entry.ok && typeof entry.num === 'number' ? formatNumber(entry.num) : entry.text;
  out.textContent = entry.ok ? shown : entry.error;
  a.append(out);

  // S⇔D: toggle fraction / decimal when the answer is a simple rational.
  const frac = entry.ok && typeof entry.num === 'number' ? toFraction(entry.num) : null;
  if (frac) {
    let showFrac = true;
    const fracText = `${frac.n}/${frac.d}`;
    out.textContent = fracText;
    const sd = document.createElement('button');
    sd.className = 'sd';
    sd.textContent = 'S⇔D';
    sd.onclick = () => {
      showFrac = !showFrac;
      out.textContent = showFrac ? fracText : shown;
    };
    a.prepend(sd);
  }

  if (entry.ok && out.textContent) {
    const copy = document.createElement('button');
    copy.className = 'copy';
    copy.textContent = 'Copy';
    copy.onclick = () => copyFrom(copy, out.textContent);
    a.append(copy);
  }
  li.append(q, a);

  const worked = entry.ok && entry.extra ? stepsOf(entry.input) : null;
  if (worked) {
    const b = document.createElement('button');
    b.className = 'sd';
    b.textContent = 'Steps';
    b.setAttribute('aria-expanded', 'false');
    let list = null;
    b.onclick = () => {
      if (list) {
        list.remove();
        list = null;
      } else {
        list = renderSteps(worked);
        li.append(list);
        list.scrollIntoView({ block: 'nearest' });
      }
      b.setAttribute('aria-expanded', String(!!list));
    };
    a.prepend(b);
  }
  historyEl.append(li);
}

function renderAll() {
  historyEl.innerHTML = '';
  if (!entries.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.innerHTML = 'Type an expression and press <b>Enter</b>.<br>Tap <b>?</b> for the function list.';
    historyEl.append(li);
  }
  entries.forEach(renderEntry);
  historyEl.scrollTop = historyEl.scrollHeight;
}

function renderChips() {
  const box = $('chips');
  for (const [label, text, back, extra] of CHIPS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `chip${extra ? ' extra' : ''}`;
    b.textContent = label;
    if (extra) b.title = 'EXTRA — not on the fx-991ES Plus';
    b.onclick = () => (typeof text === 'function' ? text() : insert(text, back));
    box.append(b);
  }
}

function renderHelp() {
  const body = $('helpBody');
  for (const [title, rows, extra] of HELP) {
    const sec = document.createElement('section');
    if (extra) sec.className = 'extra';
    sec.innerHTML = `<h3>${title}${extra ? ' <span class="badge">EXTRA</span>' : ''}</h3>`;
    const dl = document.createElement('dl');
    for (const [code, desc] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = code;
      const dd = document.createElement('dd');
      dd.textContent = desc;
      dl.append(dt, dd);
    }
    sec.append(dl);
    body.append(sec);
  }
}

// ---------- actions ----------
function insert(text, back = 0) {
  const s = input.selectionStart ?? input.value.length;
  const e = input.selectionEnd ?? s;
  input.value = input.value.slice(0, s) + text + input.value.slice(e);
  const pos = s + text.length - back;
  input.focus();
  input.setSelectionRange(pos, pos);
}

function calculate() {
  const text = input.value;
  // EXTRA: plot(f) opens the Graph tab.
  const plotMatch = text.match(/^\s*plot\s*\((.+)\)\s*$/s);
  if (plotMatch) {
    graph.plot(plotMatch[1].trim());
    entries.push({ input: text.trim(), ok: true, extra: true, text: 'plotted → Graph' });
    input.value = '';
    persist();
    setMode('graph');
    return;
  }
  const r = engine.evaluate(text);
  if (!r) return;
  const num = typeof r.value === 'number' ? r.value : undefined;
  entries.push({ input: text.trim(), ok: r.ok, extra: r.extra, text: r.text, error: r.error, num });
  recallIndex = -1;
  input.value = r.ok ? '' : text; // keep the input on error so it can be fixed
  persist();
  persistMemory();
  renderAll();
}

$('form').addEventListener('submit', (ev) => { ev.preventDefault(); calculate(); });

input.addEventListener('keydown', (ev) => {
  if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
  const inputs = entries.map((e) => e.input);
  if (!inputs.length) return;
  ev.preventDefault();
  if (ev.key === 'ArrowUp') recallIndex = recallIndex < 0 ? inputs.length - 1 : Math.max(0, recallIndex - 1);
  else recallIndex = recallIndex < 0 ? -1 : recallIndex + 1;
  if (recallIndex >= inputs.length) recallIndex = -1;
  input.value = recallIndex < 0 ? '' : inputs[recallIndex];
});

// ---------- shared settings (top bar) ----------
const ANGLES = ['DEG', 'RAD', 'GRA'];
const angleBtn = $('angle');
const normBtn = $('norm');

// Called whenever angle or display setting changes, from the top bar or the keypad SETUP menu.
function settingsChanged() {
  angleBtn.textContent = engine.angle;
  normBtn.textContent = displayLabel();
  persist();
  renderAll();
  keypad.render();
}

angleBtn.onclick = () => {
  engine.setAngle(ANGLES[(ANGLES.indexOf(engine.angle) + 1) % 3]);
  settingsChanged();
};
// Norm1 ⇄ Norm2. From Fix/Sci, go back to Norm1.
normBtn.onclick = () => {
  setDisplay('norm', display.kind === 'norm' && display.n === 1 ? 2 : 1);
  settingsChanged();
};

$('helpBtn').onclick = () => { $('help').hidden = false; };
$('helpClose').onclick = () => { $('help').hidden = true; };
$('help').onclick = (ev) => { if (ev.target.id === 'help') $('help').hidden = true; };

// Clear typed history with Ctrl+L (like a terminal).
document.addEventListener('keydown', (ev) => {
  if (currentMode === 'typed' && ev.ctrlKey && ev.key.toLowerCase() === 'l') {
    ev.preventDefault(); entries = []; persist(); renderAll();
  }
});

// ---------- modes ----------
const book = initFormulaBook($('book'), engine);
const keypad = initKeypad($('keypad'), engine, {
  onSettings: settingsChanged, onChange: persistMemory, onFormulas: (equation) => book.open(equation),
});
const graph = initGraph($('graph'));
let currentMode = ['keypad', 'graph'].includes(saved.mode) ? saved.mode : 'typed';

function setMode(mode) {
  currentMode = mode;
  for (const m of ['typed', 'keypad', 'graph']) $(m).hidden = mode !== m;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.mode === mode));
  document.body.classList.toggle('wide', mode === 'graph');
  if (mode === 'typed') { renderAll(); input.focus(); }
  else if (mode === 'keypad') { document.activeElement?.blur(); keypad.render(); }
  else graph.resize();
  persist();
}
document.querySelectorAll('.tab').forEach((t) => { t.onclick = () => setMode(t.dataset.mode); });

renderChips();
renderHelp();
angleBtn.textContent = engine.angle;
normBtn.textContent = displayLabel();
setMode(currentMode);

// PWA offline support. Only in a normal browser build: the desktop (Tauri) and Android (Capacitor)
// apps already ship every file inside the app.
const nativeShell = '__TAURI_INTERNALS__' in window || 'Capacitor' in window;
if ('serviceWorker' in navigator && import.meta.env.PROD && !nativeShell) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

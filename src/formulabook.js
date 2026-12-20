// EXTRA — formula book window: pick or save a formula, fill in the known values, get the empty one.
import { STARTERS, formulaVars, solveFormula, readValue } from './formulas.js';
import { formatNumber } from './format.js';
import { copyFrom } from './clipboard.js';

const STORE_KEY = 'calc.formulas.v1';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (cls, text, onclick) => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.onclick = onclick;
  return b;
};

export function initFormulaBook(root, engine) {
  const own = JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); // [{ name, expr }]
  const save = () => localStorage.setItem(STORE_KEY, JSON.stringify(own));
  const typed = new Map(); // what was entered, per formula, until the app closes

  const box = el('div', 'help-inner book');
  root.replaceChildren(box);
  const close = () => { root.hidden = true; };
  root.addEventListener('click', (ev) => { if (ev.target === root) close(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !root.hidden) close(); });

  function show(title, ...content) {
    const h = el('h2', null, `${title} `);
    h.append(el('span', 'badge', 'EXTRA'));
    const x = button('close', '×', close);
    x.setAttribute('aria-label', 'Close');
    box.replaceChildren(x, h, ...content);
  }

  function textField(form, rowClass, label, value, placeholder) {
    const row = el('label', rowClass);
    const input = el('input');
    input.value = value;
    input.placeholder = placeholder;
    input.spellcheck = false;
    input.autocapitalize = 'off';
    row.append(el('span', null, label), input);
    form.append(row);
    return input;
  }

  function list(equation) {
    const rows = (formulas) => {
      const ul = el('div', 'f-list');
      for (const f of formulas) {
        const b = button('f-item', undefined, () => open(f));
        b.append(el('span', 'f-name', f.name), el('span', 'f-expr', f.expr));
        ul.append(b);
      }
      return ul;
    };
    const tools = el('div', 'f-tools');
    tools.append(button('f-btn', '+ New formula', () => edit()));
    if (equation) tools.append(button('f-btn', `+ Save ${equation}`, () => edit(null, equation)));
    const parts = [tools];
    if (own.length) parts.push(el('h3', null, 'My formulas'), rows(own));
    parts.push(el('h3', null, 'Examples'), rows(STARTERS));
    show('Formulas', ...parts);
  }

  function open(f) {
    const form = el('form', 'f-form');
    const values = typed.get(f.expr) ?? {};
    typed.set(f.expr, values);
    const field = (label, key, placeholder = '') => {
      const input = textField(form, 'f-row', label, values[key] ?? '', placeholder);
      input.oninput = () => { values[key] = input.value; };
    };
    const vars = formulaVars(f.expr);
    for (const name of vars) field(name, name);
    field('Start value', ' guess', '1');

    const out = el('div', 'f-out');
    const bar = el('div', 'f-tools');
    bar.append(el('button', 'f-btn go', 'Calculate'),
      button('f-btn', 'Clear', () => { typed.delete(f.expr); open(f); }), button('f-btn', 'Back', () => list()));
    if (own.includes(f)) bar.append(button('f-btn', 'Edit', () => edit(f)));
    form.append(bar, out);
    form.onsubmit = (ev) => {
      ev.preventDefault();
      out.className = 'f-out';
      try {
        const empty = vars.filter((n) => !values[n]?.trim());
        if (empty.length !== 1) throw new Error(`Leave exactly one variable empty (now ${empty.length}).`);
        const known = {};
        for (const n of vars) if (n !== empty[0]) known[n] = readValue(values[n]);
        const guess = values[' guess']?.trim() ? readValue(values[' guess']) : 1;
        const text = formatNumber(solveFormula(f.expr, known, empty[0], guess, engine.angle));
        const copy = button('copy', 'Copy', () => copyFrom(copy, text));
        out.replaceChildren(el('span', null, `${empty[0]} = ${text}`), copy);
      } catch (e) {
        out.classList.add('bad');
        out.textContent = e.message;
      }
    };
    show(f.name, el('div', 'f-expr big', f.expr),
      el('p', 'f-note', `Leave one variable empty: that one is calculated. With several solutions, the one near the start value is found. Angles in ${engine.angle}.`), form);
  }

  function edit(f, expr = '') {
    const form = el('form', 'f-form');
    const name = textField(form, 'f-row', 'Name', f?.name ?? '', 'e.g. Beam deflection');
    const formula = textField(form, 'f-row', 'Formula', f?.expr ?? expr, 'e.g. d = F*L^3/(3*E*I)');
    const out = el('div', 'f-out');
    const bar = el('div', 'f-tools');
    bar.append(el('button', 'f-btn go', 'Save'), button('f-btn', 'Cancel', () => (f ? open(f) : list())));
    if (f) {
      const del = button('f-btn danger', 'Delete', () => {
        if (del.textContent === 'Delete') { del.textContent = 'Tap again to delete'; return; }
        own.splice(own.indexOf(f), 1);
        save();
        list();
      });
      bar.append(del);
    }
    form.append(el('p', 'f-note', 'Write products with *: m*a, not ma. Names can be longer than one letter (v0, dT).'), bar, out);
    form.onsubmit = (ev) => {
      ev.preventDefault();
      const item = { name: name.value.trim(), expr: formula.value.trim() };
      try {
        if (!formulaVars(item.expr).length) throw new Error('The formula has no variables.');
      } catch (e) {
        out.className = 'f-out bad';
        out.textContent = e.message;
        return;
      }
      item.name ||= item.expr;
      if (f) own[own.indexOf(f)] = item; else own.push(item);
      save();
      open(item);
    };
    show(f ? 'Edit formula' : 'New formula', form);
    name.focus();
  }

  return {
    /** Open the list. `equation`: an equation on the keypad screen that can be saved, or null. */
    open(equation = null) {
      list(equation);
      root.hidden = false;
    },
  };
}

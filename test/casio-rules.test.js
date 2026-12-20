// Evaluation rules checked against the fx-991ES Plus calculation priority table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCode, tok, num, v, fn } from '../src/tokens.js';
import { createEngine } from '../src/engine.js';
import { Editor } from '../src/editor.js';

const KEYS = {
  '÷': tok('÷', '/'), '×': tok('×', '*'), '+': tok('+'), '−': tok('−', '-'), n: tok('-', '-'),
  '(': tok('(', '(', 'open'), ')': tok(')', ')', 'close'), '²': tok('²', '^2', 'post'), '!': tok('!', '!', 'post'),
  i: tok('⁻¹', '^(-1)', 'post'), 'π': v('π', 'pi'), X: v('X'), E: tok('×10', '', 'e10'), C: tok('C', 'C', 'nCr'),
  '^': fn('^(', '^('), '√': fn('√(', 'sqrt('), s: fn('sin(', 'sin('), f: tok('⌟', '/', 'frac'), ':': tok(':', ';', 'sep'),
};
const keys = (s) => [...s].map((c) => KEYS[c] ?? num(c));
const calc = (s) => {
  const e = createEngine();
  e.setVar('X', 4);
  const r = e.evaluate(toCode(keys(s)));
  assert.ok(r.ok, `${s} -> ${r.error}`);
  return r.value;
};
const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);

test('a product without × binds tighter than ÷', () => {
  close(calc('6÷2(1+2)'), 1);
  close(calc('1÷2π'), 1 / (2 * Math.PI));
  close(calc('1÷2X'), 1 / 8);
  close(calc('1÷2√4)'), 1 / 4);
  close(calc('1÷2X²'), 1 / 32);
  close(calc('1÷2π×3'), 3 / (2 * Math.PI));
  close(calc('8÷n2X'), -1);
  close(calc('1÷2X(3)'), 1 / 24);
});

test('a product without × keeps its place next to an unclosed parenthesis', () => {
  close(calc('1÷2(1+3'), 1 / 8);
  close(calc('1÷2s30'), 1);
});

test('an explicit × still goes left to right with ÷', () => {
  close(calc('6÷2×(1+2)'), 9);
  close(calc('1÷2×X'), 2);
});

test('powers are applied in the order they are entered', () => {
  close(calc('3²i'), 1 / 9);
  close(calc('2^3)²'), 64);
  close(calc('2^3)^2)'), 64);
  close(calc('2²!'), 24);
  close(calc('3!²'), 36);
  close(calc('n2²'), -4);
  close(calc('2^n1)'), 0.5);
});

test('×10 after something that is not a number multiplies', () => {
  close(calc('πE3'), Math.PI * 1000);
  close(calc('(1+2)E2'), 300);
  close(calc('3E5÷2E3'), 150);
});

test('LineIO fractions take a whole power as numerator and denominator', () => {
  close(calc('X²f2'), 8);
  close(calc('2f3²'), 2 / 9);
  close(calc('1E3f2'), 500);
});

test('nCr takes a whole power or factorial as an operand', () => {
  close(calc('3!C2'), 15);
});

test('parentheses are closed at the end of each statement', () => {
  close(calc('s30:2+3'), 5);
});

test('odd roots of negative numbers written as fractional powers are real', () => {
  const val = (s) => createEngine().evaluate(s).value;
  close(val('(-8)^(1/3)'), -2);
  close(val('(-8)^(2/3)'), 4);
  close(val('(-32)^(3/5)'), -8);
  assert.ok(val('(-4)^(1/2)').isComplex);
});

test('0^0 is a Math ERROR', () => {
  assert.match(createEngine().evaluate('0^0').error, /^Math ERROR/);
});

test('typed mode uses the same rule for products without ×', () => {
  const e = createEngine();
  e.setVar('x', 4);
  close(e.evaluate('6/2(1+2)').value, 1);
  close(e.evaluate('1/2x').value, 1 / 8);
  close(e.evaluate('1/2pi').value, 1 / (2 * Math.PI));
  close(e.evaluate('(1/2)x').value, 2);
  close(e.evaluate('1/2*x').value, 2);
});

test('the fraction key takes a whole power as numerator', () => {
  const e = createEngine();
  e.setVar('X', 4);
  const ed = new Editor();
  ed.insert(v('X'));
  ed.insert(KEYS['²']);
  ed.insertTemplate('frac');
  ed.insert(num('2'));
  close(e.evaluate(toCode(ed.toTokens())).value, 8);

  ed.clear();
  ed.insert(v('X'));
  ed.insertTemplate('pow');
  ed.insert(num('3'));
  ed.right();
  ed.insertTemplate('frac');
  ed.insert(num('2'));
  close(e.evaluate(toCode(ed.toTokens())).value, 32);
});

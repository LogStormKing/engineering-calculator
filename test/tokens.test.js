import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCode, tok, num, v, fn } from '../src/tokens.js';
import { createEngine } from '../src/engine.js';

const digits = (s) => [...s].map(num);
const FRAC = tok('⌟', '/', 'frac');
const OPEN = tok('(', '(', 'open');
const CLOSE = tok(')', ')', 'close');
const E10 = tok('×10', '', 'e10');
const calc = (tokens) => createEngine().evaluate(toCode(tokens)).value;

test('numbers and operators', () => {
  assert.equal(toCode([...digits('12'), tok('×', '*'), ...digits('3.5')]), '12*3.5');
});

test('fraction binds tighter than division', () => {
  // 1 ÷ 2⌟3  =  1 / (2/3)  =  1.5
  const t = [num('1'), tok('÷', '/'), num('2'), FRAC, num('3')];
  assert.equal(calc(t), 1.5);
});

test('mixed number', () => {
  // 1⌟1⌟2 = 1.5
  assert.equal(calc([num('1'), FRAC, num('1'), FRAC, num('2')]), 1.5);
});

test('fraction of parenthesised groups', () => {
  // (1+3)⌟(2) = 2
  assert.equal(calc([OPEN, num('1'), tok('+'), num('3'), CLOSE, FRAC, OPEN, num('2'), CLOSE]), 2);
});

test('implicit multiplication', () => {
  assert.equal(toCode([num('2'), v('π', 'pi')]), '2*pi');
  assert.equal(toCode([num('2'), fn('sin(', 'sin(')]), '2*sin()');
  assert.equal(toCode([OPEN, num('1'), CLOSE, OPEN, num('2'), CLOSE]), '(1)*(2)');
  assert.equal(toCode([v('A'), v('B')]), 'A*B');
});

test('×10 exponent', () => {
  assert.equal(calc([num('3'), E10, tok('−', '-'), num('5')]), 3e-5);
  assert.equal(calc([E10, num('3')]), 1000);
});

test('unclosed parentheses are closed', () => {
  assert.equal(toCode([fn('sin(', 'sin('), num('3'), num('0')]), 'sin(30)');
  assert.ok(Math.abs(calc([fn('sin(', 'sin('), num('3'), num('0')]) - 0.5) < 1e-12);
});

test('nPr / nCr infix', () => {
  // 2 × 5C2 = 20
  assert.equal(calc([num('2'), tok('×', '*'), num('5'), tok('C', 'C', 'nCr'), num('2')]), 20);
  assert.equal(calc([num('5'), tok('P', 'P', 'nPr'), num('2')]), 20);
});

test('xʸ gets no implicit multiplication', () => {
  assert.equal(toCode([v('X'), fn('^(', '^('), num('3')]), 'X^(3)');
  assert.equal(calc([num('2'), fn('^(', '^('), num('1'), num('0')]), 1024);
});

test('fraction rejects missing operand', () => {
  assert.throws(() => toCode([FRAC, num('2')]), /Syntax ERROR/);
});

test('DMS, postfix and mode infix operators', () => {
  const DMS = tok('°', '', 'dms');
  // 12°30°45° = 12.5125
  assert.equal(calc([num('1'), num('2'), DMS, num('3'), num('0'), DMS, num('4'), num('5'), DMS]), 12.5125);
  // 1°30° + 1 = 2.5
  assert.equal(calc([num('1'), DMS, num('3'), num('0'), DMS, tok('+'), num('1')]), 2.5);
  // 10 in▶cm = 25.4
  assert.equal(toCode([num('1'), num('0'), tok('in▶cm', 'CONV(1,', 'postfn')]), 'CONV(1,10)');
  // 2∠90 in DEG
  const z = createEngine().evaluate(toCode([num('2'), tok('∠', '', 'polar'), num('9'), num('0')])).value;
  assert.ok(Math.abs(z.im - 2) < 1e-12);
  // VctA × VctB → vmul
  assert.equal(toCode([v('VctA'), tok('×', '', 'vmul'), v('VctB')]), 'vmul(VctA,VctB)');
  assert.equal(toCode([v('VctA'), tok('·', '', 'dot'), v('VctB')]), 'Dot(VctA,VctB)');
});

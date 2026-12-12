import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '../src/engine.js';
import { toFraction, formatNumber, setDisplay } from '../src/format.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const val = (eng, s) => {
  const r = eng.evaluate(s);
  assert.ok(r.ok, `${s} -> ${r.error}`);
  return r.value;
};

test('basic arithmetic and precedence', () => {
  const e = createEngine();
  assert.equal(val(e, '2+3*4'), 14);
  assert.equal(val(e, '2^10'), 1024);
  assert.equal(val(e, '5!'), 120);
  close(val(e, 'sqrt(2)^2'), 2);
});

test('angle modes', () => {
  const e = createEngine();
  close(val(e, 'sin(30)'), 0.5);
  assert.equal(val(e, 'sin(180)'), 0);
  close(val(e, 'asin(1)'), 90);
  assert.equal(e.evaluate('tan(90)').ok, false);
  e.setAngle('RAD');
  close(val(e, 'sin(pi/6)'), 0.5);
  e.setAngle('GRA');
  close(val(e, 'cos(100)'), 0, 1e-12);
});

test('Casio log conventions', () => {
  const e = createEngine();
  close(val(e, 'log(1000)'), 3);
  close(val(e, 'log(2, 8)'), 3);
  close(val(e, 'ln(e)'), 1);
});

test('variables and Ans', () => {
  const e = createEngine();
  val(e, 'A = 7');
  assert.equal(val(e, 'A*2'), 14);
  assert.equal(val(e, 'Ans+1'), 15);
  assert.equal(val(e, 'E+1'), 1); // E is a memory variable (starts at 0), e is Euler
});

test('numeric integral, derivative, sigma, product', () => {
  const e = createEngine();
  e.setAngle('RAD');
  close(val(e, 'integral(x^2, 0, 3)'), 9);
  close(val(e, 'integral(sin(x), 0, pi)'), 2);
  close(val(e, 'integral(1/x, 1, e)'), 1);
  close(val(e, 'ddx(x^3, 2)'), 12, 1e-7);
  assert.equal(val(e, 'sigma(x, 1, 100)'), 5050);
  assert.equal(val(e, 'product(x, 1, 5)'), 120);
});

test('solve stores root in x', () => {
  const e = createEngine();
  close(val(e, 'solve(x^2 - 2, 1)'), Math.SQRT2);
  close(val(e, 'x'), Math.SQRT2);
  close(val(e, 'solve(x^3 - 2x - 5)'), 2.0945514815423265);
  assert.equal(e.evaluate('solve(x^2 + 1)').ok, false);
});

test('complex and nCr', () => {
  const e = createEngine();
  assert.equal(e.evaluate('(1+2i)*(3-i)').text, '5 + 5i');
  assert.equal(val(e, 'nCr(5, 2)'), 10);
  assert.equal(val(e, 'nPr(5, 2)'), 20);
});

test('EXTRA symbolic functions are tagged', () => {
  const e = createEngine();
  const d = e.evaluate('diff(sin(x^2), x)');
  assert.equal(d.extra, true);
  assert.equal(d.text, '2*x*cos(x^2)');
  assert.equal(e.evaluate('factor(x^2-5x+6)').text, '(-3+x)*(-2+x)');
  assert.equal(e.evaluate('ssolve(x^2=4, x)').text, '{2, -2}');
  assert.equal(e.evaluate('2+2').extra, false);
});

test('display settings Norm1 / Norm2 / Fix / Sci', () => {
  setDisplay('norm', 1);
  assert.equal(formatNumber(2 ** 0.5 * 1e12), '1.414213562×10¹²');
  assert.equal(formatNumber(1234.5), '1234.5');
  assert.equal(formatNumber(0.005), '5×10⁻³');
  assert.equal(formatNumber(1 / 3), '0.3333333333');
  assert.equal(formatNumber(9999999999.7), '1×10¹⁰');
  setDisplay('norm', 2);
  assert.equal(formatNumber(0.005), '0.005');
  assert.equal(formatNumber(1.5e-10), '1.5×10⁻¹⁰');
  setDisplay('fix', 3);
  assert.equal(formatNumber(Math.PI), '3.142');
  assert.equal(formatNumber(0), '0.000');
  setDisplay('sci', 4);
  assert.equal(formatNumber(123456), '1.235×10⁵');
  setDisplay('norm', 1);
});

test('fractions', () => {
  assert.deepEqual(toFraction(0.75), { n: 3, d: 4 });
  assert.deepEqual(toFraction(1 / 3), { n: 1, d: 3 });
  assert.equal(toFraction(Math.PI), null);
  assert.equal(toFraction(9.000000000000002), null);
});

test('mode functions available in the engine', () => {
  const e = createEngine();
  // CMPLX
  const z = e.evaluate('polar(2, 90)').value;
  assert.ok(Math.abs(z.re) < 1e-12 && Math.abs(z.im - 2) < 1e-12);
  close(val(e, 'arg(1+i)'), 45);
  // VECTOR
  assert.deepEqual(val(e, 'vmul([1,0,0], [0,1,0])').toArray(), [0, 0, 1]);
  assert.deepEqual(val(e, 'vmul([1,0], [0,1])').toArray(), [0, 0, 1]);
  assert.equal(val(e, 'Dot([1,2,3], [4,5,6])'), 32);
  assert.equal(val(e, 'Abs([3,4])'), 5);
  // EQN
  assert.deepEqual(val(e, 'eqn([[1,1,3],[1,-1,1]])').toArray(), [2, 1]);
  assert.deepEqual(val(e, 'roots(1,-3,2)'), [2, 1]);
  // STAT
  e.setStat({ type: 'lin', xs: [1, 2, 3], ys: [5, 7, 9] });
  close(val(e, 'stat("B")'), 2);
  close(val(e, 'yhat(10)'), 23);
  close(val(e, 'xhat(23)'), 10);
  close(val(e, 'P(0)'), 0.5);
  // CONST / CONV / DMS
  assert.equal(val(e, 'CONST(28)'), 299792458);
  close(val(e, 'CONV(1, 10)'), 25.4);
  close(val(e, 'dms(12, 30, 45)'), 12.5125);
});

test('exact forms, FACT, mixed fractions, Rnd, DRG, Pol/Rec, solveFor', async () => {
  const { exactForm, factorize, toMixed, setDisplay } = await import('../src/format.js');
  assert.deepEqual(exactForm(Math.SQRT2 / 2), { kind: 'surd', sign: 1, coef: 1, rad: 2, den: 2 });
  assert.deepEqual(exactForm(Math.sqrt(12)), { kind: 'surd', sign: 1, coef: 2, rad: 3, den: 1 });
  assert.deepEqual(exactForm(-Math.sqrt(3) / 3), { kind: 'surd', sign: -1, coef: 1, rad: 3, den: 3 });
  assert.deepEqual(exactForm(Math.PI / 3), { kind: 'pi', n: 1, d: 3 });
  assert.deepEqual(exactForm(2 * Math.PI), { kind: 'pi', n: 2, d: 1 });
  assert.equal(exactForm(0.5), null);
  assert.equal(exactForm(Math.E), null);
  assert.deepEqual(factorize(360), [[2, 3], [3, 2], [5, 1]]);
  assert.deepEqual(toMixed({ n: 7, d: 4 }), { whole: 1, n: 3, d: 4 });

  const e = createEngine();
  setDisplay('fix', 2);
  assert.equal(val(e, 'Rnd(10/3)*3'), 9.99);
  setDisplay('norm', 1);
  close(val(e, 'fromRad(pi/2)'), 90);
  close(val(e, 'fromGra(100)'), 90);
  val(e, 'Pol(1, 1)');
  close(e.getVar('X'), Math.SQRT2);
  close(e.getVar('Y'), 45);
  close(e.solveFor('A^2 - 9', 'A', 1), 3);
  close(e.getVar('A'), 3);
  close(val(e, 'integral(x, 0, 2, 1e-5)'), 2);
});

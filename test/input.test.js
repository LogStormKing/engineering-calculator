import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, inCasioRange } from '../src/engine.js';

const val = (s) => {
  const r = createEngine().evaluate(s);
  assert.ok(r.ok, `${s} -> ${r.error}`);
  return r.value;
};

test('pasted math symbols are understood', () => {
  assert.equal(val('3×4'), 12);
  assert.equal(val('6÷2'), 3);
  assert.equal(val('5−3'), 2);
  assert.equal(val('√(9)'), 3);
  assert.equal(val('√9+1'), 4);
  assert.equal(val('2√16'), 8);
  assert.equal(val('∛(27)'), 3);
  assert.equal(val('3²+2³'), 17);
  assert.equal(val('2⁻¹'), 0.5);
  assert.equal(val('1.5×10⁻³'), 0.0015);
  assert.equal(val('2π'), 2 * Math.PI);
});

test('Casio number range: overflow is an error, underflow is 0', () => {
  assert.equal(inCasioRange(9.99e99), 9.99e99);
  assert.throws(() => inCasioRange(1e100), /Math ERROR/);
  assert.throws(() => inCasioRange(-1e100), /Math ERROR/);
  assert.equal(inCasioRange(1e-100), 0);
  assert.equal(inCasioRange(1e-99), 1e-99);
});

test('memory survives a restart', () => {
  const a = createEngine();
  a.evaluate('A = 7');
  a.evaluate('B = 2+3i');
  a.evaluate('C = [[1,2],[3,4]]');
  a.evaluate('5+5');
  const b = createEngine();
  b.restoreMemory(a.saveMemory());
  assert.equal(b.getVar('A'), 7);
  assert.equal(b.evaluate('im(B)').value, 3);
  assert.equal(b.evaluate('det(C)').value, -2);
  assert.equal(b.getVar('Ans'), -2);
});

test('damaged saved memory is ignored', () => {
  const e = createEngine();
  e.restoreMemory('{broken');
  e.restoreMemory(null);
  e.restoreMemory('{"A":"text","B":3}');
  assert.equal(e.getVar('A'), 0);
  assert.equal(e.getVar('B'), 3);
});

test('symbolic results use the same log and ln names as the input', () => {
  const sym = (s) => { const r = createEngine().evaluate(s); assert.ok(r.ok, r.error); return r.text; };
  assert.equal(sym('diff(ln(x),x)'), 'x^(-1)');
  assert.match(sym('integrate(1/x,x)'), /^ln\(x\)$/);
  assert.equal(sym('diff(x^2,x)'), '2*x');
  assert.equal(sym('ssolve(x^2-2x-1=0,x)'), '{1 + sqrt(2), 1 - sqrt(2)}');
  // d/dx log10(x) = 1/(x ln 10)
  const e = createEngine();
  const d = e.evaluate('diff(log(x),x)');
  e.setVar('x', 2);
  const got = e.evaluate(d.text).value;
  assert.ok(Math.abs(got - 1 / (2 * Math.LN10)) < 1e-9, d.text);
});

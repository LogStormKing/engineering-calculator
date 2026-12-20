// SOLVE, ∫ and d/dx on inputs where a naive method gives a wrong number instead of an error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '../src/engine.js';

const run = (s, vars = {}) => {
  const e = createEngine();
  e.setAngle('RAD');
  for (const [k, x] of Object.entries(vars)) e.setVar(k, x);
  return e.evaluate(s);
};
const close = (s, want, eps = 1e-10) => {
  const r = run(s);
  assert.ok(r.ok, `${s} -> ${r.error}`);
  assert.ok(Math.abs(r.value - want) <= eps * Math.max(1, Math.abs(want)), `${s} = ${r.value}, want ${want}`);
};
const fails = (s, re) => {
  const r = run(s);
  assert.ok(!r.ok, `${s} gave ${r.text}`);
  assert.match(r.error, re);
};

test('SOLVE does not report a root where there is none', () => {
  for (const f of ['1/x', 'e^x', 'x^2+1', '1/x^2', 'e^(-x)']) fails(`solve(${f}, 1)`, /^Can't Solve/);
});

test('SOLVE survives overflow on the way to the root', () => {
  close('solve(e^x-1000, 0)', Math.log(1000));
  close('solve(e^x-1e-5, 5)', Math.log(1e-5));
  close('solve(ln(x)-5, 1)', Math.exp(5));
});

test('SOLVE finds multiple roots exactly', () => {
  assert.equal(run('solve(x^2, 3)').value, 0);
  assert.equal(run('solve(x^3, 1)').value, 0);
  assert.equal(run('solve(x^2-2x+1, 5)').value, 1);
});

test('SOLVE works for very small and very large roots', () => {
  const r = run('solve(1/(2*pi*sqrt(1e-3*x))-1000, 1e-6)');
  assert.ok(r.ok, r.error);
  assert.ok(Math.abs(r.value / 2.533029591058444e-5 - 1) < 1e-9, String(r.value));
  close('solve(x-1.5e12, 0)', 1.5e12);
  close('solve(x^3-2x-5, 0)', 2.0945514815423265);
  close('solve(cos(x)-x, 1)', 0.7390851332151607);
});

test('SOLVE still reports unknown names', () => {
  fails('solve(foo(x), 1)', /foo/);
});

test('divergent integrals are a Math ERROR', () => {
  for (const s of ['integral(1/x,0,1)', 'integral(1/x^2,0,1)', 'integral(1/(x-1),0,3)', 'integral(1/(x-1)^2,0,3)', 'integral(1/x,-1,1)', 'integral(tan(x),0,pi/2)']) fails(s, /^Math ERROR/);
});

test('integrals with an integrable singularity are accurate', () => {
  close('integral(1/sqrt(x),0,1)', 2);
  close('integral(ln(x),0,1)', -1);
  close('integral(x^(-0.9),0,1)', 10, 1e-9);
  close('integral(1/sqrt(1-x^2),0,1)', Math.PI / 2, 1e-6);
});

test('ordinary integrals stay exact', () => {
  close('integral(x,3,0)', -4.5);
  close('integral(e^(-x^2),-50,50)', Math.sqrt(Math.PI));
  close('integral(sin(x)/x,0,10)', 1.6583475942188740);
  close('integral(abs(x-1),0,3)', 2.5);
  close('integral(sin(50x),0,pi)', 0);
  const r = run('integral(1.6e-19*e^x,0,1)');
  assert.ok(Math.abs(r.value / (1.6e-19 * (Math.E - 1)) - 1) < 1e-10);
});

test('d/dx close to the edge of the domain', () => {
  close('ddx(1/x,0.001)', -1e6, 1e-8);
  close('ddx(ln(x),0.0005)', 2000, 1e-8);
  close('ddx(sqrt(x),1e-6)', 500, 1e-8);
  fails('ddx(1/x,0)', /^Math ERROR/);
  fails('ddx(cbrt(x),0)', /^Math ERROR/);
});

test('d/dx of ordinary functions', () => {
  close('ddx(x^3,2)', 12, 2e-12);
  close('ddx(sin(x),pi)', -1, 2e-12);
  close('ddx(e^x,10)', Math.exp(10), 1e-9);
  assert.equal(run('ddx(x^2-4x,2)').value, 0);
  assert.equal(run('ddx(5,2)').value, 0);
});

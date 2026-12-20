import { test } from 'node:test';
import assert from 'node:assert/strict';
import { derivativeSteps, equationSteps } from '../src/steps.js';
import { createEngine } from '../src/engine.js';

const FUNCS = ['5', 'x', 'x^3', '3x^2+2x-7', 'x*sin(x)', 'sin(x)/x', '(2x+1)^5', 'e^(x^2)', '2^x', 'x^x', 'ln(x^2+1)',
  'log(x)', 'log(2,x)', 'sqrt(x^2+3)', 'tan(3x)', 'asin(x/4)', 'acos(x/4)', 'atan(x)', '1/x', '-cos(2x)', 'cbrt(x)',
  'sinh(x)*cosh(x)', 'x^2*e^(-x)', '(x^2+1)/(x-5)', '4/(3x)', 'abs(x-3)', 'pi*x^2', 'exp(2x)', 'x^(1/3)', 'tanh(x)', '√(x)+x²'];

test('every derivative step is true, and the last one is the answer', () => {
  for (const f of FUNCS) {
    const r = derivativeSteps(f, 'x');
    assert.ok(r, f);
    assert.equal(r.steps.at(-1).result, r.result, f);
    for (const at of [0.7, 1.9]) {
      const e = createEngine();
      e.setAngle('RAD');
      e.setVar('x', at);
      for (const s of r.steps) {
        const got = e.evaluate(s.result);
        assert.ok(got.ok, `${f}: ${s.result} -> ${got.error}`);
        const want = e.evaluate(`ddx(${s.of}, ${at})`).value;
        assert.ok(Math.abs(got.value - want) < 1e-6 * Math.max(1, Math.abs(want)), `${f}: d/dx ${s.of} = ${s.result} (${got.value}, want ${want})`);
        assert.ok(s.rule);
      }
    }
  }
});

test('steps name the rules', () => {
  const rules = (f) => derivativeSteps(f, 'x').steps.map((s) => s.rule).join(' | ');
  assert.match(rules('x*sin(x)'), /Product rule/);
  assert.match(rules('sin(x)/x'), /Quotient rule/);
  assert.match(rules('sin(x^2)'), /Chain rule/);
  assert.match(rules('x^2+x^3'), /Sum rule/);
});

test('another variable, and other letters as constants', () => {
  assert.equal(derivativeSteps('a*t^2', 't').result, '2*a*t');
});

test('no steps for what we cannot explain', () => {
  assert.equal(derivativeSteps('foo(x)', 'x'), null);
  assert.equal(equationSteps('sin(x)=1', 'x'), null);
  assert.equal(equationSteps('x*y=1', 'x'), null);
});

test('linear equation', () => {
  const r = equationSteps('2x+3=11', 'x');
  assert.deepEqual(r.roots, ['4']);
  assert.deepEqual(r.steps.map((s) => s.text), ['2*x + 3 = 11', '2*x - 8 = 0', '2*x = 8', 'x = 4']);
  assert.deepEqual(equationSteps('x/3+1=x/2', 'x').roots, ['6']);
  assert.deepEqual(equationSteps('3x=1', 'x').roots, ['1/3']);
  assert.deepEqual(equationSteps('x+1=x+2', 'x').roots, []);
});

test('quadratic equation: two roots, double root, surds and complex roots', () => {
  assert.deepEqual(equationSteps('x^2-5x+6=0', 'x').roots, ['3', '2']);
  assert.deepEqual(equationSteps('x^2-2x+1', 'x').roots, ['1']);
  assert.deepEqual(equationSteps('x^2=8', 'x').roots, ['2*sqrt(2)', '-2*sqrt(2)']);
  assert.deepEqual(equationSteps('x^2-2x-1=0', 'x').roots, ['1 + sqrt(2)', '1 - sqrt(2)']);
  assert.deepEqual(equationSteps('x^2+2x+5=0', 'x').roots, ['-1 + 2i', '-1 - 2i']);
  assert.deepEqual(equationSteps('2x^2-2x-1=0', 'x').roots, ['(1 + sqrt(3))/2', '(1 - sqrt(3))/2']);
  assert.ok(equationSteps('x^2-5x+6=0', 'x').steps.some((s) => /Discriminant/.test(s.rule)));
});

test('roots satisfy the equation', () => {
  for (const eq of ['2x^2-2x-1', '0.5x^2+1.5x-7', 'x^2/3-x/7-2', 'x^3-6x^2+11x-6', '(x-1)(x+2)(x-3)(2x-1)', 'x^3-2x^2-5x+10', '3x^2+x+1', '-x^2+4x+3']) {
    const r = equationSteps(eq, 'x');
    for (const root of r.roots) {
      const e = createEngine();
      e.evaluate(`x = ${root}`);
      const y = e.evaluate(eq).value;
      const size = typeof y === 'number' ? Math.abs(y) : Math.hypot(y.re, y.im);
      assert.ok(size < 1e-9, `${eq} at ${root}: ${size}`);
    }
  }
});

test('higher degrees are factored with rational roots', () => {
  assert.deepEqual(equationSteps('x^3-6x^2+11x-6=0', 'x').roots.sort(), ['1', '2', '3']);
  assert.ok(equationSteps('x^3-6x^2+11x-6=0', 'x').steps.some((s) => /Factor/.test(s.rule)));
  assert.equal(equationSteps('x^3-x-1=0', 'x'), null); // no rational root: nothing exact to show
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formulaVars, solveFormula, readValue, STARTERS } from '../src/formulas.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a / b - 1) <= eps, `${a} != ${b}`);

test('variables of a formula, in reading order, without constants and function names', () => {
  assert.deepEqual(formulaVars('f = 1/(2*pi*sqrt(L*C))'), ['f', 'L', 'C']);
  assert.deepEqual(formulaVars('V2 = V1*e^(-t/(R*C))'), ['V2', 'V1', 't', 'R', 'C']);
});

test('a formula needs one = sign and valid math on both sides', () => {
  assert.throws(() => formulaVars('2*x + 1'), /=/);
  assert.throws(() => formulaVars('a = b = c'), /=/);
  assert.throws(() => formulaVars('a = (b'), /Syntax ERROR/);
  assert.throws(() => formulaVars('a = '), /Syntax ERROR/);
});

test('any variable can be the unknown', () => {
  near(solveFormula('V = I*R', { I: 2, R: 5 }, 'V'), 10);
  near(solveFormula('V = I*R', { V: 10, R: 5 }, 'I'), 2);
  near(solveFormula('f = 1/(2*pi*sqrt(L*C))', { f: 1000, L: 1e-3 }, 'C'), 2.533029591058444e-5);
  near(solveFormula('v^2 = v0^2 + 2*a*s', { v0: 0, a: 9.81, s: 20 }, 'v'), Math.sqrt(2 * 9.81 * 20));
});

test('the start value picks the solution', () => {
  near(solveFormula('y = x^2', { y: 9 }, 'x', 1), 3);
  near(solveFormula('y = x^2', { y: 9 }, 'x', -1), -3);
});

test('the angle setting applies', () => {
  near(solveFormula('Fx = F*cos(a)', { F: 10, a: 60 }, 'Fx', 1, 'DEG'), 5);
  near(solveFormula('Fx = F*cos(a)', { F: 10, a: Math.PI / 3 }, 'Fx', 1, 'RAD'), 5);
});

test('impossible values are an error, not a number', () => {
  assert.throws(() => solveFormula('V = I*R', { V: 10, R: 0 }, 'I'), /Can't Solve|Math ERROR/);
  assert.throws(() => solveFormula('x = a/b', { a: 1, b: 0 }, 'x'), /Math ERROR/);
});

test('every starter formula can be solved for every variable', () => {
  for (const { expr } of STARTERS) {
    const vars = formulaVars(expr);
    const known = Object.fromEntries(vars.map((n, i) => [n, 1.3 + i * 0.4]));
    // Make the values consistent: compute the variable alone on the left side.
    const left = vars[0];
    known[left] = solveFormula(expr, known, left);
    for (const target of vars) {
      const x = solveFormula(expr, known, target, known[target]);
      near(x, known[target], 1e-6);
    }
  }
});

test('values may be expressions and use a decimal comma', () => {
  assert.equal(readValue('1,5'), 1.5);
  assert.equal(readValue('4.7e-6'), 4.7e-6);
  assert.equal(readValue('2*3'), 6);
  near(readValue('4.7×10⁻⁶'), 4.7e-6);
  assert.throws(() => readValue('abc'), /Syntax ERROR/);
  assert.throws(() => readValue('sqrt(-1)'), /Math ERROR/);
});

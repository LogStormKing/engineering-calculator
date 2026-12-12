import { test } from 'node:test';
import assert from 'node:assert/strict';
import { create, all } from 'mathjs';
import {
  solveLinear, polyRoots, statSummary, estimateX, estimateY, normalP, normalQ, normalR, erf,
  formatBase, parseBase, evalBaseN, convert, CONSTANTS, CONVERSIONS, formatDMS, formatEng,
} from '../src/modes.js';

const math = create(all);
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);

test('EQN: linear systems', () => {
  assert.deepEqual(solveLinear([[1, 1, 3], [1, -1, 1]]), [2, 1]);
  assert.deepEqual(solveLinear([[2, 1, -1, 8], [-3, -1, 2, -11], [-2, 1, 2, -3]]), [2, 3, -1]);
  assert.throws(() => solveLinear([[1, 1, 2], [2, 2, 4]]), /Infinite Sol/);
  assert.throws(() => solveLinear([[1, 1, 2], [2, 2, 5]]), /No Solution/);
});

test('EQN: quadratic and cubic', () => {
  assert.deepEqual(polyRoots([1, -3, 2], math), [{ re: 2, im: 0 }, { re: 1, im: 0 }]);
  assert.deepEqual(polyRoots([1, 2, 5], math), [{ re: -1, im: 2 }, { re: -1, im: -2 }]);
  const cubic = polyRoots([1, -6, 11, -6], math).map((r) => r.re).sort();
  assert.deepEqual(cubic, [1, 2, 3]);
  const mixed = polyRoots([1, 0, 0, -1], math); // x³ = 1
  assert.equal(mixed[0].re, 1);
  assert.equal(mixed[0].im, 0);
  close(Math.abs(mixed[1].im), Math.sqrt(3) / 2);
  assert.throws(() => polyRoots([0, 1, 1], math), /Math ERROR/);
});

test('STAT: 1-VAR', () => {
  const s = statSummary('1var', [2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(s.n, 8);
  assert.equal(s.xbar, 5);
  assert.equal(s.sigmax, 2);
  close(s.sx, 2.138089935);
  assert.equal(s.sumx2, 232);
});

test('STAT: regressions', () => {
  const xs = [1, 2, 3, 4, 5];
  const lin = statSummary('lin', xs, xs.map((x) => 3 + 2 * x));
  close(lin.A, 3); close(lin.B, 2); close(lin.r, 1);
  close(estimateY('lin', lin, 10), 23);
  close(estimateX('lin', lin, 23), 10);

  const quad = statSummary('quad', xs, xs.map((x) => 1 - x + 2 * x * x));
  close(quad.A, 1); close(quad.B, -1); close(quad.C, 2);

  const ex = statSummary('eexp', xs, xs.map((x) => 2 * Math.exp(0.5 * x)));
  close(ex.A, 2); close(ex.B, 0.5);
  const ab = statSummary('abexp', xs, xs.map((x) => 3 * 1.5 ** x));
  close(ab.A, 3); close(ab.B, 1.5);
  const pw = statSummary('pow', xs, xs.map((x) => 4 * x ** 1.5));
  close(pw.A, 4); close(pw.B, 1.5);
  const lg = statSummary('log', xs, xs.map((x) => 1 + 2 * Math.log(x)));
  close(lg.A, 1); close(lg.B, 2);
  const inv = statSummary('inv', xs, xs.map((x) => 5 + 2 / x));
  close(inv.A, 5); close(inv.B, 2);
});

test('normal distribution', () => {
  close(erf(1), 0.8427007929497149, 1e-14);
  close(erf(3), 0.9999779095030014, 1e-14);
  close(normalP(1.96), 0.9750021048517795, 1e-12);
  close(normalR(1.96), 0.0249978951482205, 1e-10);
  close(normalQ(-1), 0.3413447460685429, 1e-12);
});

test('BASE-N', () => {
  assert.equal(formatBase(255, 16), '000000FF');
  assert.equal(formatBase(-1, 16), 'FFFFFFFF');
  assert.equal(formatBase(-1, 2), '1111111111111111');
  assert.equal(formatBase(-1, 8), '37777777777');
  assert.throws(() => formatBase(40000, 2), /Math ERROR/);
  assert.equal(parseBase('FFFFFFFF', 16), -1);
  assert.equal(parseBase('1111111111111111', 2), -1);
  const T = (k, c) => ({ k, c });
  const digits = (s) => [...s].map((c) => T('num', c));
  // 1A + 6 = 20 (HEX)
  assert.equal(evalBaseN([...digits('1A'), T('op', '+'), ...digits('6')], 16), 0x20);
  // 7 ÷ 2 × 2 = 6 (integer division)
  assert.equal(evalBaseN([T('num', '7'), T('op', '/'), T('num', '2'), T('op', '*'), T('num', '2')], 10), 6);
  // 1100 and 1010 = 1000, 1100 xor 1010 = 0110 (BIN)
  assert.equal(evalBaseN([...digits('1100'), T('bop', 'and'), ...digits('1010')], 2), 8);
  assert.equal(evalBaseN([...digits('1100'), T('bop', 'xor'), ...digits('1010')], 2), 6);
  assert.equal(evalBaseN([T('fn', 'Not('), ...digits('0'), T('close', ')')], 16), -1);
  assert.equal(evalBaseN([T('fn', 'Neg('), ...digits('5'), T('close', ')')], 10), -5);
  assert.throws(() => evalBaseN([...digits('2')], 2), /Syntax ERROR/);
  assert.throws(() => evalBaseN([T('num', '1'), T('op', '/'), T('num', '0')], 10), /Math ERROR/);
});

test('CONST and CONV tables have 40 entries', () => {
  assert.equal(CONSTANTS.length, 40);
  assert.equal(CONVERSIONS.length, 40);
  assert.equal(CONSTANTS[27][2], 299792458); // 28: C0
  close(convert(1, 1), 2.54); // in▶cm
  close(convert(37, 212), 100); // °F▶°C
  close(convert(38, 100), 212); // °C▶°F
  close(convert(19, 36), 10); // km/h▶m/s
});

test('DMS and ENG', () => {
  assert.equal(formatDMS(12.5125), '12°30\'45"');
  assert.equal(formatDMS(-0.5), '-0°30\'0"');
  assert.equal(formatEng(12345), '12.345×10³');
  assert.equal(formatEng(0.000047), '47×10⁻⁶');
  assert.equal(formatEng(12345, 1), '12345×10⁰');
  assert.equal(formatEng(12345, -1), '0.012345×10⁶');
});

test('STAT with frequencies equals repeated rows', () => {
  const a = statSummary('1var', [1, 2, 3], [], [2, 1, 3]);
  const b = statSummary('1var', [1, 1, 2, 3, 3, 3]);
  for (const k of ['n', 'sumx', 'xbar', 'sigmax', 'sx']) close(a[k], b[k]);
  const c = statSummary('lin', [1, 2, 3], [2, 4, 7], [1, 2, 1]);
  const d = statSummary('lin', [1, 2, 2, 3], [2, 4, 4, 7]);
  for (const k of ['A', 'B', 'r']) close(c[k], d[k]);
});

test('BASE-N prefixes', () => {
  const T = (k, c) => ({ k, c });
  // in HEX mode: d10 + 1 = B
  assert.equal(evalBaseN([T('bp', '10'), T('num', '1'), T('num', '0'), T('op', '+'), T('num', '1')], 16), 11);
  assert.equal(evalBaseN([T('bp', '2'), T('num', '1'), T('num', '1')], 10), 3);
});

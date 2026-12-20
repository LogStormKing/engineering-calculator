// EXTRA — formula book: fill in what you know, leave one variable empty, get that one.
import { createEngine } from './engine.js';

export const STARTERS = [
  { name: "Ohm's law", expr: 'V = I*R' },
  { name: 'Electric power', expr: 'P = V^2/R' },
  { name: 'Resonance frequency', expr: 'f = 1/(2*pi*sqrt(L*C))' },
  { name: 'Capacitor charging', expr: 'Vc = V*(1 - e^(-t/(R*C)))' },
  { name: "Newton's second law", expr: 'F = m*a' },
  { name: 'Speed under constant acceleration', expr: 'v^2 = v0^2 + 2*a*s' },
  { name: 'Distance under constant acceleration', expr: 's = v0*t + a*t^2/2' },
  { name: 'Kinetic energy', expr: 'Ek = m*v^2/2' },
  { name: 'Ideal gas law (SI)', expr: 'p*V = n*8.314462618*T' },
  { name: 'Heat', expr: 'Q = m*c*dT' },
  { name: 'Normal stress', expr: 'S = F/A' },
  { name: 'Reynolds number', expr: 'Re = rho*v*D/mu' },
];

const CONSTANTS = new Set(['e', 'pi', 'i']);

let shared = null;
const engine = () => (shared ??= createEngine());

function parse(text) {
  const sides = text.split('=');
  if (sides.length !== 2) throw new Error('A formula needs one = sign, e.g. F = m*a');
  return sides.map((s) => {
    if (!s.trim()) throw new Error('Syntax ERROR: one side is empty');
    try {
      return engine().parse(s);
    } catch (e) {
      throw new Error(`Syntax ERROR: ${e.message}`);
    }
  });
}

function namesIn(node) {
  const names = [];
  node.traverse((n, path) => {
    if (n.isSymbolNode && path !== 'fn' && !CONSTANTS.has(n.name) && !names.includes(n.name)) names.push(n.name);
  });
  return names;
}

/** Variable names in reading order. Throws a message for the user when the formula is not valid. */
export function formulaVars(text) {
  return [...new Set(parse(text).flatMap(namesIn))];
}

/**
 * The value of `target` when all other variables have the given values.
 * When there are several solutions, the one near `guess` is found.
 */
export function solveFormula(text, values, target, guess = 1, angle = 'DEG') {
  const eng = engine();
  eng.setAngle(angle);
  const [left, right] = parse(text);
  for (const [name, x] of Object.entries(values)) if (name !== target) eng.setVar(name, x);
  // "target = something": just calculate it.
  for (const [a, b] of [[left, right], [right, left]]) {
    if (a.isSymbolNode && a.name === target && !namesIn(b).includes(target)) {
      const r = eng.evaluate(b.toString());
      if (!r.ok) throw new Error(r.error);
      if (typeof r.value !== 'number') throw new Error('Math ERROR');
      return r.value;
    }
  }
  return eng.solveFor(`(${left})-(${right})`, target, guess);
}

/** A value typed into a field: a number or an expression. "1,5" is read as 1.5. */
export function readValue(text) {
  const r = engine().evaluate(text.trim().replace(/^([+-]?\d+),(\d+)$/, '$1.$2'));
  if (!r?.ok) throw new Error(r?.error ?? 'Syntax ERROR');
  if (typeof r.value !== 'number') throw new Error('Math ERROR');
  return r.value;
}

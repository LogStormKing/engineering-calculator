import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Editor } from '../src/editor.js';
import { toCode, tok, num, v } from '../src/tokens.js';
import { createEngine } from '../src/engine.js';

const calc = (ed) => createEngine().evaluate(toCode(ed.toTokens())).value;
const type = (ed, s) => { for (const ch of s) ed.insert(/[0-9.]/.test(ch) ? num(ch) : tok(ch, { '×': '*', '÷': '/' }[ch] ?? ch)); };

test('fraction template: 1 ÷ (2/3) = 1.5, cursor moves num → den → out', () => {
  const ed = new Editor();
  type(ed, '1÷');
  ed.insertTemplate('frac');
  type(ed, '2');
  ed.right(); // to denominator
  type(ed, '3');
  ed.right(); // leave
  assert.equal(ed.cur.seq, ed.root);
  assert.equal(calc(ed), 1.5);
});

test('▼ / ▲ between numerator and denominator', () => {
  const ed = new Editor();
  const node = ed.insertTemplate('frac');
  type(ed, '5');
  ed.vertical(1);
  assert.equal(ed.cur.seq, node.slots[1]);
  type(ed, '4');
  ed.vertical(-1);
  assert.equal(ed.cur.seq, node.slots[0]);
  assert.equal(calc(ed), 1.25);
});

test('nested: √(2) / 2 and powers', () => {
  const ed = new Editor();
  ed.insertTemplate('frac');
  ed.insertTemplate('sqrt');
  type(ed, '2');
  ed.right(); // out of √, still in numerator
  ed.right(); // to denominator
  type(ed, '2');
  ed.right();
  assert.ok(Math.abs(calc(ed) - Math.SQRT1_2) < 1e-12);

  const p = new Editor();
  type(p, '2');
  p.insertTemplate('pow');
  type(p, '10');
  p.right();
  type(p, '+1');
  assert.equal(calc(p), 1025);
});

test('integral, log_a b, mixed number', () => {
  const e1 = new Editor();
  e1.insertTemplate('int');
  e1.insert(v('X'));
  e1.insert(tok('²', '^2', 'post'));
  e1.right(); type(e1, '0');
  e1.right(); type(e1, '3');
  assert.ok(Math.abs(calc(e1) - 9) < 1e-9);

  const e2 = new Editor();
  e2.insertTemplate('logab');
  type(e2, '2'); e2.right(); type(e2, '8');
  assert.ok(Math.abs(calc(e2) - 3) < 1e-12);

  const e3 = new Editor();
  e3.insertTemplate('mixed');
  type(e3, '1'); e3.right(); type(e3, '1'); e3.right(); type(e3, '2');
  assert.equal(calc(e3), 1.5);
});

test('empty slot is a Syntax ERROR', () => {
  const ed = new Editor();
  ed.insertTemplate('frac');
  type(ed, '1');
  assert.throws(() => ed.toTokens(), /Syntax ERROR/);
});

test('DEL removes tokens and empty templates; ◀ walks back through slots', () => {
  const ed = new Editor();
  type(ed, '7');
  ed.insertTemplate('sqrt');
  ed.del(); // at start of empty √ slot → removes the template
  assert.equal(ed.root.items.length, 1);
  assert.equal(ed.cur.seq, ed.root);
  type(ed, '+');
  ed.insertTemplate('frac');
  type(ed, '1');
  ed.right();
  type(ed, '2');
  ed.right();
  ed.left(); // back into the denominator end
  assert.equal(ed.cur.i, 1);
  ed.left(); ed.left(); // denominator start → numerator end
  assert.equal(ed.cur.seq.parent.slot, 0);
});

test('clone keeps cursor and is independent', () => {
  const ed = new Editor();
  ed.insertTemplate('frac');
  type(ed, '3');
  const c = ed.clone();
  type(c, '4');
  assert.equal(ed.cur.seq.items.length, 1);
  assert.equal(c.cur.seq.items.length, 2);
  assert.equal(c.cur.seq.parent.slot, 0);
});

test('fraction after a value: the value becomes the numerator (Casio MathIO)', () => {
  const ed = new Editor();
  type(ed, '12');
  const node = ed.insertTemplate('frac');
  assert.equal(node.slots[0].items.length, 2);
  assert.equal(ed.cur.seq, node.slots[1]);
  type(ed, '3');
  ed.right();
  type(ed, '+1');
  assert.equal(calc(ed), 5);
});

test('an expression survives saving and loading', () => {
  const ed = new Editor();
  ed.insert(num('2'));
  ed.insertTemplate('sqrt');
  ed.insert(num('9'));
  ed.insertTemplate('frac'); // 9 becomes the numerator
  ed.insert(num('4'));
  const back = Editor.fromJSON(JSON.parse(JSON.stringify(ed)));
  assert.equal(toCode(back.toTokens()), toCode(ed.toTokens()));
  // It can be edited further: the cursor is at the end and the slots know their parents.
  back.left();
  back.insert(num('1'));
  back.right();
  back.insert(num('3'));
  assert.equal(toCode(back.toTokens()), '2*sqrt(((9)/(4))*1)*3');
});

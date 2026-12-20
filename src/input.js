// Text typed or pasted by the user → the engine's ASCII syntax.

const SUPERSCRIPT = { '⁻': '-', '⁺': '+', '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };

/** "3×√9 − 2²" → "3*sqrt(9) - 2^(2)". Plain ASCII input is returned unchanged. */
export function normalizeInput(text) {
  return text
    .replace(/[⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (s) => `^(${[...s].map((c) => SUPERSCRIPT[c]).join('')})`)
    .replace(/[×·⋅∙]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/π/g, ' pi ')
    .replace(/√\s*\(/g, ' sqrt(')
    .replace(/∛\s*\(/g, ' cbrt(')
    .replace(/√\s*([\d.]+|[a-z]\w*)/gi, ' sqrt($1)')
    .replace(/∛\s*([\d.]+|[a-z]\w*)/gi, ' cbrt($1)');
}

/**
 * Parse, giving products without × priority over ÷: 6/2(1+2) = 1 and 1/2x = 1/(2x), like the
 * Casio. math.js itself makes an exception for "number / number × something".
 */
export function parseExpression(math, text) {
  const fix = (node) => {
    const n = node.map(fix);
    const [a, b] = n.args ?? [];
    if (n.isOperatorNode && n.fn === 'multiply' && n.implicit && a.isOperatorNode && a.fn === 'divide') {
      const [p, q] = a.args;
      return new math.OperatorNode('/', 'divide', [p, new math.OperatorNode('*', 'multiply', [q, b], true)]);
    }
    return n;
  };
  return fix(math.parse(normalizeInput(text)));
}

/** Split at commas that are not inside brackets. */
export function splitTopLevel(s) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

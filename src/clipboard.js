// Copy text, with feedback on the button that was pressed.

/** "1.5×10⁻³" → "1.5e-3", so the result can be pasted into a spreadsheet or code. */
export function plainNumbers(text) {
  const digits = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  return text
    .replace(/×10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, e) => `e${[...e].map((c) => (c === '⁻' ? '-' : digits.indexOf(c))).join('')}`)
    .replace(/−/g, '-');
}

async function write(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Older web views: copy through a hidden text field.
    const t = document.createElement('textarea');
    t.value = text;
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    if (!ok) throw new Error('copy failed');
  }
}

export async function copyFrom(button, text) {
  button.dataset.label ??= button.textContent;
  let note = 'Copied';
  try { await write(plainNumbers(text)); } catch { note = 'Failed'; }
  button.textContent = note;
  setTimeout(() => { button.textContent = button.dataset.label; }, 1200);
}

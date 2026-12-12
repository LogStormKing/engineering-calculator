// EXTRA — function graphing. Not on the fx-991ES Plus.
// Pan by dragging, zoom with the wheel / pinch / buttons, trace by hovering or tapping.
// Roots, minima/maxima and intersections are found numerically and marked.
import { createEngine } from './engine.js';
import { formatNumber } from './format.js';

const COLORS = ['#5aa9ff', '#ff6b9a', '#4cd08a', '#f0b429', '#b98cff', '#ff8a4c'];
const MAX_FUNCS = 6;
const STORE_KEY = 'calc.graph.v1';

export function initGraph(root) {
  const engine = createEngine();
  engine.setAngle('RAD'); // graphs use radians

  const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
  const state = {
    funcs: saved?.funcs ?? [{ expr: 'x^2 - 2', on: true }, { expr: 'sin(x)', on: true }],
    view: saved?.view ?? { cx: 0, cy: 0, scale: 50 }, // scale = pixels per unit
    showPoints: saved?.showPoints ?? true,
    trace: null, // { x, y, fi, label }
  };

  root.innerHTML = `
    <div class="g-funcs"></div>
    <div class="g-tools">
      <button type="button" data-act="add" title="Add function">+ f(x)</button>
      <button type="button" data-act="zin" title="Zoom in">＋</button>
      <button type="button" data-act="zout" title="Zoom out">－</button>
      <button type="button" data-act="reset" title="Standard view">⌂</button>
      <label class="g-pts"><input type="checkbox" data-act="points"> roots · min/max · intersections</label>
      <span class="g-note">angles in radians</span>
    </div>
    <div class="g-wrap"><canvas></canvas><div class="g-info"></div></div>`;
  const funcsEl = root.querySelector('.g-funcs');
  const canvas = root.querySelector('canvas');
  const info = root.querySelector('.g-info');
  const ctx = canvas.getContext('2d');
  root.querySelector('[data-act=points]').checked = state.showPoints;

  // ---------- functions ----------
  let compiled = [];
  function compileAll() {
    compiled = state.funcs.map((f) => {
      if (!f.expr.trim()) return null;
      try {
        const code = engine.math.parse(f.expr.replace(/^\s*y\s*=/, '')).compile();
        const scope = new Map();
        const fn = (x) => {
          scope.set('x', x);
          const y = code.evaluate(scope);
          return typeof y === 'number' ? y : y?.isComplex && Math.abs(y.im) < 1e-12 ? y.re : NaN;
        };
        fn(0.5); // throws early on unknown symbols
        return fn;
      } catch {
        return 'error';
      }
    });
  }

  function renderFuncList() {
    funcsEl.replaceChildren();
    state.funcs.forEach((f, i) => {
      const row = document.createElement('div');
      row.className = 'g-func';
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = `g-swatch${f.on ? '' : ' off'}`;
      sw.style.background = COLORS[i];
      sw.title = f.on ? 'Hide' : 'Show';
      sw.onclick = () => { f.on = !f.on; changed(); };
      const label = document.createElement('span');
      label.className = 'g-label';
      label.textContent = `f${i + 1}(x) =`;
      const input = document.createElement('input');
      input.value = f.expr;
      input.spellcheck = false;
      input.placeholder = 'e.g. x^3 - 2x';
      input.oninput = () => { f.expr = input.value; compileAll(); markErrors(); draw(); persist(); };
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'g-del';
      del.textContent = '×';
      del.title = 'Remove';
      del.onclick = () => { state.funcs.splice(i, 1); changed(); };
      row.append(sw, label, input, del);
      funcsEl.append(row);
    });
    markErrors();
  }

  function markErrors() {
    funcsEl.querySelectorAll('.g-func').forEach((row, i) => {
      row.classList.toggle('bad', compiled[i] === 'error');
    });
  }

  function changed() {
    compileAll();
    renderFuncList();
    draw();
    persist();
  }

  function persist() {
    localStorage.setItem(STORE_KEY, JSON.stringify({ funcs: state.funcs, view: state.view, showPoints: state.showPoints }));
  }

  // ---------- coordinates ----------
  let W = 0;
  let H = 0;
  const toPx = (x, y) => [W / 2 + (x - state.view.cx) * state.view.scale, H / 2 - (y - state.view.cy) * state.view.scale];
  const toX = (px) => state.view.cx + (px - W / 2) / state.view.scale;
  const toY = (py) => state.view.cy - (py - H / 2) / state.view.scale;

  function resize() {
    const r = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    W = Math.max(100, r.width);
    H = Math.max(100, r.height);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  /** Grid step: 1, 2 or 5 × 10^k, about 80 px apart. */
  function niceStep() {
    const raw = 80 / state.view.scale;
    const p = 10 ** Math.floor(Math.log10(raw));
    const m = raw / p;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  }

  const label = (v) => {
    const t = Math.abs(v) < 1e-12 ? 0 : v;
    return String(Number(t.toPrecision(6)));
  };

  // ---------- analysis ----------
  function samples(f) {
    const n = Math.ceil(W);
    const xs = new Float64Array(n + 1);
    const ys = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) {
      xs[i] = toX(i);
      try { ys[i] = f(xs[i]); } catch { ys[i] = NaN; }
    }
    return { xs, ys };
  }

  function bisect(g, a, b) {
    let ga = g(a);
    for (let i = 0; i < 80; i++) {
      const m = (a + b) / 2;
      const gm = g(m);
      if (!Number.isFinite(gm)) return NaN;
      if (Math.sign(gm) === Math.sign(ga)) { a = m; ga = gm; } else b = m;
    }
    return (a + b) / 2;
  }

  // Golden-section search for a min (sign 1) or max (sign -1) of f on [a, b].
  function golden(f, a, b, sign) {
    const r = (Math.sqrt(5) - 1) / 2;
    let c = b - r * (b - a);
    let d = a + r * (b - a);
    for (let i = 0; i < 80; i++) {
      if (sign * f(c) < sign * f(d)) b = d; else a = c;
      c = b - r * (b - a);
      d = a + r * (b - a);
    }
    return (a + b) / 2;
  }

  // Extremum: where the (central-difference) derivative changes sign, found by bisection — far more
  // precise than golden section, which stalls near √ε. Falls back to golden section.
  function extremum(f, a, b, sign) {
    const h = Math.max(1e-7, (b - a) * 1e-4);
    const d = (x) => (f(x + h) - f(x - h)) / (2 * h);
    const da = d(a);
    const db = d(b);
    let x;
    if (Number.isFinite(da) && Number.isFinite(db) && da * db < 0) x = bisect(d, a, b);
    else x = golden(f, a, b, sign);
    // Snap values that are zero up to rounding noise (relative to the pixel size).
    return Math.abs(x) < 1e-6 / state.view.scale ? 0 : x;
  }

  function findPoints(visible) {
    const pts = [];
    const jump = H * 2 / state.view.scale; // larger jumps are asymptotes, not roots
    for (const { f, i: fi, s } of visible) {
      const { xs, ys } = s;
      for (let i = 0; i < xs.length - 1; i++) {
        const y0 = ys[i];
        const y1 = ys[i + 1];
        if (!Number.isFinite(y0) || !Number.isFinite(y1)) continue;
        if (y0 === 0) pts.push({ x: xs[i], y: 0, fi, kind: 'root' });
        else if (y0 * y1 < 0 && Math.abs(y1 - y0) < jump) {
          const x = bisect(f, xs[i], xs[i + 1]);
          if (Number.isFinite(x)) pts.push({ x, y: 0, fi, kind: 'root' });
        }
        if (i > 0) {
          const ym = ys[i - 1];
          if (!Number.isFinite(ym)) continue;
          const isMax = y0 > ym && y0 >= y1;
          const isMin = y0 < ym && y0 <= y1;
          if (isMax || isMin) {
            const x = extremum(f, xs[i - 1], xs[i + 1], isMin ? 1 : -1);
            const y = f(x);
            if (Number.isFinite(y)) pts.push({ x, y, fi, kind: isMin ? 'min' : 'max' });
          }
        }
      }
    }
    // Intersections of every pair.
    for (let a = 0; a < visible.length; a++) {
      for (let b = a + 1; b < visible.length; b++) {
        const A = visible[a];
        const B = visible[b];
        const g = (x) => A.f(x) - B.f(x);
        const { xs } = A.s;
        for (let i = 0; i < xs.length - 1; i++) {
          const d0 = A.s.ys[i] - B.s.ys[i];
          const d1 = A.s.ys[i + 1] - B.s.ys[i + 1];
          if (!Number.isFinite(d0) || !Number.isFinite(d1)) continue;
          if (d0 === 0 || (d0 * d1 < 0 && Math.abs(d1 - d0) < jump)) {
            const x = d0 === 0 ? xs[i] : bisect(g, xs[i], xs[i + 1]);
            const y = A.f(x);
            if (Number.isFinite(y)) pts.push({ x, y, fi: A.i, fj: B.i, kind: 'intersection' });
          }
        }
      }
    }
    return pts;
  }

  // ---------- drawing ----------
  let points = [];

  function draw() {
    if (!W) return;
    const css = getComputedStyle(root);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = css.getPropertyValue('--panel') || '#1d2128';
    ctx.fillRect(0, 0, W, H);

    // grid + labels
    const step = niceStep();
    ctx.lineWidth = 1;
    ctx.font = '11px system-ui, sans-serif';
    const [ox, oy] = toPx(0, 0);
    const x0 = Math.ceil(toX(0) / step) * step;
    for (let x = x0; x <= toX(W); x += step) {
      const [px] = toPx(x, 0);
      ctx.strokeStyle = 'rgba(255,255,255,.07)';
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, H); ctx.stroke();
      if (Math.abs(x) > step / 2) {
        ctx.fillStyle = 'rgba(232,234,238,.55)';
        ctx.fillText(label(x), px + 3, Math.min(H - 4, Math.max(12, oy + 13)));
      }
    }
    const y0 = Math.ceil(toY(H) / step) * step;
    for (let y = y0; y <= toY(0); y += step) {
      const [, py] = toPx(0, y);
      ctx.strokeStyle = 'rgba(255,255,255,.07)';
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(W, py); ctx.stroke();
      if (Math.abs(y) > step / 2) {
        ctx.fillStyle = 'rgba(232,234,238,.55)';
        ctx.fillText(label(y), Math.min(W - 40, Math.max(3, ox + 4)), py - 3);
      }
    }
    ctx.strokeStyle = 'rgba(232,234,238,.5)';
    ctx.beginPath(); ctx.moveTo(0, oy); ctx.lineTo(W, oy); ctx.moveTo(ox, 0); ctx.lineTo(ox, H); ctx.stroke();

    // curves
    const visible = [];
    state.funcs.forEach((f, i) => {
      const fn = compiled[i];
      if (!f.on || typeof fn !== 'function') return;
      const s = samples(fn);
      visible.push({ f: fn, i, s });
      ctx.strokeStyle = COLORS[i];
      ctx.lineWidth = 2;
      ctx.beginPath();
      let pen = false;
      for (let k = 0; k < s.xs.length; k++) {
        const y = s.ys[k];
        if (!Number.isFinite(y)) { pen = false; continue; }
        const py = toPx(0, y)[1];
        const prev = s.ys[k - 1];
        // Break the line at asymptotes (huge jump across the screen).
        if (pen && Number.isFinite(prev) && Math.abs(py - toPx(0, prev)[1]) > H * 2) pen = false;
        const cy = Math.max(-1e4, Math.min(1e4, py));
        if (pen) ctx.lineTo(k, cy); else ctx.moveTo(k, cy);
        pen = true;
      }
      ctx.stroke();
    });

    // points of interest
    points = state.showPoints ? findPoints(visible) : [];
    for (const p of points) {
      const [px, py] = toPx(p.x, p.y);
      ctx.fillStyle = p.kind === 'intersection' ? '#e8eaee' : COLORS[p.fi];
      ctx.strokeStyle = '#14171c';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // trace
    const t = state.trace;
    if (t) {
      const [px, py] = toPx(t.x, t.y);
      ctx.strokeStyle = 'rgba(232,234,238,.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, H); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = t.fi === null ? '#e8eaee' : COLORS[t.fi];
      ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill();
    }
    info.hidden = !t;
    if (t) info.textContent = `${t.label ? `${t.label}  ` : ''}x = ${formatNumber(t.x)}   y = ${formatNumber(t.y)}`;
  }

  // ---------- interaction ----------
  function traceAt(px, py) {
    // Snap to a marked point within 10 px.
    let best = null;
    for (const p of points) {
      const [qx, qy] = toPx(p.x, p.y);
      const d = Math.hypot(qx - px, qy - py);
      if (d < 10 && (!best || d < best.d)) best = { d, p };
    }
    if (best) {
      const { p } = best;
      const names = { root: 'root', min: 'minimum', max: 'maximum', intersection: `f${p.fi + 1} ∩ f${p.fj + 1}` };
      state.trace = { x: p.x, y: p.y, fi: p.kind === 'intersection' ? null : p.fi, label: p.kind === 'intersection' ? names.intersection : `f${p.fi + 1} ${names[p.kind]}` };
      return;
    }
    // Otherwise follow the curve closest to the pointer at this x.
    const x = toX(px);
    let near = null;
    state.funcs.forEach((f, i) => {
      const fn = compiled[i];
      if (!f.on || typeof fn !== 'function') return;
      let y;
      try { y = fn(x); } catch { return; }
      if (!Number.isFinite(y)) return;
      const d = Math.abs(toPx(0, y)[1] - py);
      if (!near || d < near.d) near = { d, y, i };
    });
    state.trace = near ? { x, y: near.y, fi: near.i, label: `f${near.i + 1}` } : null;
  }

  // Pointer position in canvas pixels (offsetX is unreliable when the page is scaled).
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const pointers = new Map();
  let pinch = null;
  let moved = false;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: pos(e)[0], y: pos(e)[1] });
    moved = false;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale: state.view.scale };
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') { traceAt(...pos(e)); draw(); }
      return;
    }
    const [ex, ey] = pos(e);
    const dx = ex - p.x;
    const dy = ey - p.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
    p.x = ex;
    p.y = ey;
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      state.view.scale = clampScale(pinch.scale * (d / pinch.d));
    } else if (pointers.size === 1) {
      state.view.cx -= dx / state.view.scale;
      state.view.cy += dy / state.view.scale;
    }
    state.trace = null;
    draw();
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!moved && e.type === 'pointerup') { traceAt(...pos(e)); draw(); }
    persist();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !pointers.size) { state.trace = null; draw(); }
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(...pos(e), e.deltaY < 0 ? 1.15 : 1 / 1.15);
  }, { passive: false });

  const clampScale = (s) => Math.min(1e7, Math.max(1e-4, s));
  function zoomAt(px, py, k) {
    const x = toX(px);
    const y = toY(py);
    state.view.scale = clampScale(state.view.scale * k);
    // keep the point under the cursor fixed
    state.view.cx = x - (px - W / 2) / state.view.scale;
    state.view.cy = y + (py - H / 2) / state.view.scale;
    draw();
    persist();
  }

  root.querySelector('.g-tools').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'add' && state.funcs.length < MAX_FUNCS) { state.funcs.push({ expr: '', on: true }); changed(); funcsEl.querySelector('.g-func:last-child input')?.focus(); }
    if (act === 'zin') zoomAt(W / 2, H / 2, 1.5);
    if (act === 'zout') zoomAt(W / 2, H / 2, 1 / 1.5);
    if (act === 'reset') { state.view = { cx: 0, cy: 0, scale: 50 }; draw(); persist(); }
  });
  root.querySelector('[data-act=points]').addEventListener('change', (e) => {
    state.showPoints = e.target.checked;
    draw();
    persist();
  });

  new ResizeObserver(() => resize()).observe(canvas.parentElement);
  compileAll();
  renderFuncList();

  return {
    /** Plot an expression from typed mode: replaces f1 if empty, otherwise adds it. */
    plot(expr) {
      const empty = state.funcs.findIndex((f) => !f.expr.trim());
      if (empty >= 0) state.funcs[empty] = { expr, on: true };
      else if (state.funcs.length < MAX_FUNCS) state.funcs.push({ expr, on: true });
      else state.funcs[MAX_FUNCS - 1] = { expr, on: true };
      changed();
    },
    resize,
  };
}

// Reusable DOM & formatting utilities for 3D Director Studio UI

export function showToast(message, type = 'info', durationMs = 2800) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const item = document.createElement('div');
  item.className = `toast ${type}`;
  item.textContent = message;
  container.appendChild(item);
  setTimeout(() => {
    item.style.opacity = '0';
    item.style.transition = 'opacity 0.2s ease';
    setTimeout(() => item.remove(), 220);
  }, durationMs);
}

export function formatTimecode(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const hundredths = Math.floor((s - Math.floor(s)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function formatRecTimer(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const tenths = Math.floor((s - Math.floor(s)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function fovToFocalMm(fovDeg) {
  // Approximate 35mm full-frame vertical sensor (24mm height)
  const rad = (Math.max(10, Math.min(120, fovDeg)) * Math.PI) / 180;
  return Math.round(12 / Math.tan(rad / 2));
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'dataset' && typeof v === 'object') {
      Object.assign(node.dataset, v);
    } else if (v === true) {
      node.setAttribute(k, '');
    } else {
      node.setAttribute(k, String(v));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function makeCard(title, children = [], rightEl = null) {
  const header = el('div', { className: 'card-title' }, [
    el('span', { text: title }),
    rightEl,
  ]);
  return el('div', { className: 'card' }, [header, ...children]);
}

export function makeRangeField({ label, min, max, step = 0.01, value = 0, format, onInput }) {
  const valSpan = el('span', {
    className: 'field-val',
    text: format ? format(value) : String(value),
  });
  const input = el('input', {
    type: 'range',
    min,
    max,
    step,
    value,
  });
  input.value = String(value);
  input.addEventListener('input', () => {
    const num = parseFloat(input.value);
    valSpan.textContent = format ? format(num) : String(num);
    if (onInput) onInput(num);
  });

  return el('div', { className: 'field' }, [
    el('div', { className: 'field-label' }, [el('span', { text: label }), valSpan]),
    input,
  ]);
}

export function makeVec3Field({ label, values = [0, 0, 0], step = 0.05, decimals = 2, onChange }) {
  const axes = [
    { key: 'x', label: 'X' },
    { key: 'y', label: 'Y' },
    { key: 'z', label: 'Z' },
  ];
  const inputs = [];
  const cells = axes.map((axis, idx) => {
    const inp = el('input', {
      type: 'number',
      step,
      value: Number(values[idx] ?? 0).toFixed(decimals),
    });
    inp.addEventListener('change', () => {
      const next = inputs.map((i) => parseFloat(i.value) || 0);
      if (onChange) onChange(next);
    });
    inputs.push(inp);
    return el('div', { className: 'vec3-cell' }, [
      el('span', { className: `vec3-axis ${axis.key}`, text: axis.label }),
      inp,
    ]);
  });

  return el('div', { className: 'field' }, [
    el('div', { className: 'field-label' }, [el('span', { text: label })]),
    el('div', { className: 'vec3-grid' }, cells),
  ]);
}

export function makeColorRow(label, colorHex, onInput) {
  const valSpan = el('span', { className: 'field-val', text: colorHex });
  const input = el('input', { type: 'color', value: colorHex });
  input.addEventListener('input', () => {
    valSpan.textContent = input.value;
    if (onInput) onInput(input.value);
  });
  return el('div', { className: 'field-row' }, [
    el('span', { className: 'field-label', text: label }),
    el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, [valSpan, input]),
  ]);
}

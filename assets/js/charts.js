// Minimal SVG charts with hover tooltips (no dependencies).
import { $ } from './util.js';

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

export function tipShow(html, ev) {
  const t = $('#tip'); t.innerHTML = html; t.classList.add('show');
  const r = t.getBoundingClientRect();
  let x = ev.clientX + 14, y = ev.clientY - r.height - 10;
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - 14;
  if (y < 8) y = ev.clientY + 16;
  t.style.left = x + 'px'; t.style.top = y + 'px';
}
export const tipHide = () => $('#tip').classList.remove('show');

/**
 * Bar chart. series: [{ values, cls }] — several series are drawn side by side.
 * opts: labels, fmt (axis), tip(i) -> html, height
 */
export function bars(el, { labels, series, fmt = v => v, tip, height = 230, highlight = -1 }) {
  const W = Math.max(el.clientWidth || 600, 280), H = height;
  const L = 52, R = 6, T = 10, B = 26;
  const max = niceMax(Math.max(0, ...series.flatMap(s => s.values)));
  const n = labels.length, cw = (W - L - R) / n;
  const gap = Math.min(10, cw * 0.28);
  const bw = (cw - gap) / series.length;
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const y = T + (H - T - B) * (1 - i / 4);
    g += `<line class="grid-l" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text x="${L - 8}" y="${y + 4}" text-anchor="end">${fmt(max * i / 4)}</text>`;
  }
  const every = Math.ceil(n / Math.floor((W - L) / 46));
  labels.forEach((lab, i) => {
    const x0 = L + i * cw + gap / 2;
    series.forEach((s, k) => {
      const v = s.values[i] || 0;
      const h = Math.max(v > 0 ? 2 : 0, (H - T - B) * v / max);
      const r = Math.min(6, bw / 2, h);
      const x = x0 + k * bw, y = H - B - h;
      g += `<path class="bar ${s.cls || ''}" data-i="${i}" ${highlight === i ? 'style="opacity:1"' : ''} d="M${x},${H - B}V${y + r}q0,-${r} ${r},-${r}H${x + bw - r - (series.length > 1 ? 1 : 0)}q${r},0 ${r},${r}V${H - B}Z"/>`;
    });
    if (i % every === 0) g += `<text x="${x0 + (cw - gap) / 2}" y="${H - 8}" text-anchor="middle">${lab}</text>`;
    g += `<rect data-i="${i}" x="${L + i * cw}" y="${T}" width="${cw}" height="${H - T - B}" fill="transparent" style="stroke:none"/>`;
  });
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" height="${H}">${g}</svg>`;
  if (tip) bindTip(el, tip);
}

/** Line chart with optional area fill under the first series. */
export function lines(el, { labels, series, fmt = v => v, tip, height = 240 }) {
  const W = Math.max(el.clientWidth || 600, 280), H = height;
  const L = 58, R = 10, T = 10, B = 26;
  const max = niceMax(Math.max(0, ...series.flatMap(s => s.values)));
  const n = labels.length;
  const X = i => L + (n === 1 ? 0 : (W - L - R) * i / (n - 1));
  const Y = v => T + (H - T - B) * (1 - v / max);
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const y = Y(max * i / 4);
    g += `<line class="grid-l" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text x="${L - 8}" y="${y + 4}" text-anchor="end">${fmt(max * i / 4)}</text>`;
  }
  const every = Math.ceil(n / Math.floor((W - L) / 54));
  labels.forEach((lab, i) => { if (i % every === 0 || (i === n - 1 && (n - 1) % every >= every / 2)) g += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${lab}</text>`; });
  series.forEach((s, k) => {
    const pts = s.values.map((v, i) => `${X(i)},${Y(v)}`).join(' ');
    if (k === 0 && s.area !== false) g += `<polygon class="area" points="${X(0)},${H - B} ${pts} ${X(n - 1)},${H - B}"/>`;
    g += `<polyline class="line ${s.cls || ''}" points="${pts}"/>`;
  });
  const cw = (W - L - R) / Math.max(1, n - 1);
  labels.forEach((_, i) => { g += `<rect data-i="${i}" x="${X(i) - cw / 2}" y="${T}" width="${cw}" height="${H - T - B}" fill="transparent" style="stroke:none"/>`; });
  g += `<line id="hoverLine" class="grid-l" x1="0" x2="0" y1="${T}" y2="${H - B}" style="opacity:0"/>`;
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" height="${H}">${g}</svg>`;
  if (tip) bindTip(el, tip, i => { const hl = el.querySelector('#hoverLine'); hl.setAttribute('x1', X(i)); hl.setAttribute('x2', X(i)); hl.style.opacity = 1; });
}

function bindTip(el, tip, onIdx) {
  const svg = el.querySelector('svg');
  svg.addEventListener('mousemove', ev => {
    const i = ev.target.dataset?.i;
    if (i == null) return tipHide();
    onIdx?.(+i);
    tipShow(tip(+i), ev);
  });
  svg.addEventListener('mouseleave', () => { tipHide(); const hl = el.querySelector('#hoverLine'); if (hl) hl.style.opacity = 0; });
}

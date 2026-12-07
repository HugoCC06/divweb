// Small helpers: DOM, dates, formatting.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- dates (all ISO yyyy-mm-dd strings, local calendar days) ----------
export const pad = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const todayISO = () => iso(new Date());
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const addMonths = (s, n) => { const d = parse(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, daysIn(d))); return iso(d); };
export const addYears = (s, n) => { const [y, m, d] = s.split('-').map(Number); const dd = (m === 2 && d === 29) ? 28 : d; return `${y + n}-${pad(m)}-${pad(dd)}`; };
export const daysIn = d => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
export const monthKey = s => s.slice(0, 7);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monShort = i => MON[i];
export const monthName = i => MONTH[i];
export function fmtDate(s, opts = {}) {
  if (!s) return '—';
  const d = parse(s);
  const y = opts.year === false ? '' : (opts.year || d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '');
  return `${d.getDate()} ${MON[d.getMonth()]}${y}`;
}
export function relDays(s) {
  const n = daysBetween(todayISO(), s);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

// ---------- numbers ----------
const SYM = { USD: '$', GBP: '£', EUR: '€' };
export const curSym = c => SYM[c] ?? '';
export function money(v, cur = 'USD', dp) {
  if (v == null || isNaN(v)) return '—';
  const abs = Math.abs(v);
  const d = dp ?? (abs > 0 && abs < 1 ? 3 : abs >= 100000 ? 0 : 2);
  const s = abs.toLocaleString('en-GB', { minimumFractionDigits: Math.min(d, 2), maximumFractionDigits: d });
  return `${v < 0 ? '−' : ''}${curSym(cur) || cur + ' '}${s}`;
}
export function compact(v, cur) {
  if (v == null || isNaN(v)) return '—';
  const a = Math.abs(v);
  const s = a >= 1e6 ? (a / 1e6).toFixed(2) + 'm' : a >= 1e4 ? (a / 1e3).toFixed(1) + 'k' : a.toFixed(a < 10 ? 2 : 0);
  return `${v < 0 ? '−' : ''}${cur ? curSym(cur) : ''}${s}`;
}
export const pct = (v, dp = 2) => (v == null || isNaN(v) ? '—' : `${(v * 100).toFixed(dp)}%`);
export const signedPct = (v, dp = 1) => (v == null || isNaN(v) ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(dp)}%`);
export const num = (v, dp = 2) => (v == null || isNaN(v) ? '—' : (+v).toLocaleString('en-GB', { maximumFractionDigits: dp }));

export const FREQ = { 52: 'Weekly', 12: 'Monthly', 4: 'Quarterly', 2: 'Semi-annual', 1: 'Annual' };

// deterministic colour per ticker for the little logo tiles
const PALETTE = ['#128765', '#3a63c9', '#b9730a', '#7a4fc4', '#c2412f', '#0e7c8c', '#5b6b2f', '#a63d7a', '#2f5f8a', '#8a5a2f'];
export function tickerColor(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; }
export function logo(sym) {
  const t = sym.replace(/\.L$/, '').replace(/-.*$/, '').slice(0, 4);
  return `<span class="logo" style="background:${tickerColor(sym)}${t.length > 3 ? ';font-size:9.5px' : ''}">${esc(t)}</span>`;
}
export function symCell(sym, name) {
  return `<div class="sym-cell">${logo(sym)}<div><b>${esc(sym)}</b><small>${esc(name || '')}</small></div></div>`;
}

let toastT;
export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400);
}

export function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function debounce(fn, ms = 120) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// Loads the static JSON produced by the GitHub Action and normalises it.
// UK prices/dividends arrive in pence (GBp); everything is converted to pounds here.

const BASE = new URL('../../data/', import.meta.url);
const cache = new Map();
let meta = null, index = null, indexMap = null, upcoming = null, screener = null;

async function getJSON(path) {
  const r = await fetch(new URL(path, BASE), { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

export function shardOf(sym) { const c = sym[0].toUpperCase(); return c >= 'A' && c <= 'Z' ? c : '0'; }

function normCur(c) { return c === 'GBp' || c === 'GBX' ? ['GBP', 0.01] : c === 'ZAc' ? ['ZAR', 0.01] : [c || 'USD', 1]; }

export function normalise(sym, r) {
  if (!r || r._n) return r;
  const [cur, k] = normCur(r.c);
  const out = { ...r, s: sym, c: cur, _n: true };
  if (k !== 1) {
    if (out.p != null) out.p *= k;
    out.ann *= k;
    out.last = [r.last[0], r.last[1] * k];
    out.h = r.h.map(([d, a, sp]) => (sp ? [d, a * k, sp] : [d, a * k]));
    out.pr = r.pr.map(([e, p, a, c]) => [e, p, a * k, c]);
    if (r.pend) out.pend = { ...r.pend, amt: r.pend.amt * k };
  }
  return out;
}

export async function loadMeta() {
  if (!meta) {
    try { meta = await getJSON('meta.json'); } catch { meta = { fx: { USD: 1, GBP: 1.27, EUR: 1.08 }, missing: true }; }
  }
  return meta;
}

export async function loadIndex() {
  if (!index) {
    const js = await getJSON('index.json').catch(() => ({ rows: [] }));
    index = js.rows.map(([s, n, x, t, f]) => ({ s, n, x, t, f, k: s.replace(/\.L$/, ''), nl: n.toLowerCase() }));
    indexMap = new Map(index.map(r => [r.s, r]));
  }
  return index;
}
export const indexEntry = s => indexMap?.get(s);

export async function getStock(sym) {
  const shard = shardOf(sym);
  if (!cache.has(shard)) cache.set(shard, getJSON(`stocks/${shard}.json`).catch(() => ({})));
  const recs = await cache.get(shard);
  return recs[sym] ? (recs[sym] = normalise(sym, recs[sym])) : null;
}

export async function getStocks(syms) {
  const out = {};
  await Promise.all([...new Set(syms)].map(async s => { out[s] = await getStock(s); }));
  return out;
}

export async function loadUpcoming() {
  if (!upcoming) {
    const rows = await getJSON('upcoming.json').catch(() => []);
    upcoming = rows.map(([s, ex, pay, amt, c, conf]) => { const [cur, k] = normCur(c); return { s, ex, pay, amt: amt * k, c: cur, conf }; });
  }
  return upcoming;
}

export async function loadScreener() {
  if (!screener) {
    const rows = await getJSON('screener.json').catch(() => []);
    screener = rows.map(([s, n, r, t, sec, c, p, ann, yl, f, stk, g5, nx]) => {
      const [cur, k] = normCur(c);
      return { s, n, r, t, sec, c: cur, p: p == null ? null : p * k, ann: (ann || 0) * k, yl, f, stk, g5, nx };
    });
  }
  return screener;
}

// Ranked search over the whole US + UK universe.
export async function search(q, limit = 12) {
  const idx = await loadIndex();
  q = q.trim();
  if (!q) return [];
  const Q = q.toUpperCase().replace(/^(LON|LSE|NYSE|NASDAQ)[:\s]+/, '');
  const ql = q.toLowerCase();
  const scored = [];
  for (const r of idx) {
    let sc = 0;
    if (r.s === Q || r.k === Q) sc = 100;
    else if (r.s.startsWith(Q) || r.k.startsWith(Q)) sc = 80 - (r.s.length - Q.length);
    else if (r.nl.startsWith(ql)) sc = 60;
    else if (ql.length > 2 && r.nl.includes(ql)) sc = 40;
    else continue;
    if (r.f === 2) sc += 6;
    if (r.t === 'stock') sc += 3;
    if (r.t === 'pref') sc -= 8;
    scored.push([sc, r]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1].s.length - b[1].s.length);
  return scored.slice(0, limit).map(x => x[1]);
}

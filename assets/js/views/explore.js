import { $, $$, esc, todayISO, addDays, fmtDate, relDays, money, pct, signedPct, symCell, FREQ } from '../util.js';
import { loadScreener } from '../data.js';

const PRESETS = {
  all: { label: 'All dividend payers', f: {} },
  kings: { label: 'Dividend Kings (50+ yrs)', f: { stk: 50 }, sort: 'stk' },
  aristo: { label: 'Aristocrats (25+ yrs)', f: { stk: 25 }, sort: 'stk' },
  monthly: { label: 'Monthly payers', f: { freq: '12' } },
  high: { label: 'High yield (6%+)', f: { yl: 6 } },
  growth: { label: 'Fast growers (10%+ a year)', f: { g5: 10 }, sort: 'g5' },
  uk: { label: 'UK payers', f: { region: 'UK' } },
  soon: { label: 'Going ex in the next 14 days', f: { soon: 14 }, sort: 'nx', dir: 1 },
};
const ui = { preset: 'all', region: 'all', type: 'all', freq: 'all', yl: '', stk: '', g5: '', soon: 0, q: '', sort: 'yl', dir: -1, limit: 60 };

export async function render(el) {
  const rows = await loadScreener();
  const today = todayISO();
  const ylMax = 0.4; // ignore broken yields above 40%
  let list = rows.filter(r => {
    if (ui.region !== 'all' && r.r !== ui.region) return false;
    if (ui.type !== 'all' && r.t !== ui.type) return false;
    if (ui.freq !== 'all' && String(r.f) !== ui.freq) return false;
    if (ui.yl && !(r.yl * 100 >= +ui.yl && r.yl <= ylMax)) return false;
    if (ui.stk && !(r.stk >= +ui.stk)) return false;
    if (ui.g5 && !(r.g5 * 100 >= +ui.g5)) return false;
    if (ui.soon && !(r.nx && r.nx >= today && r.nx <= addDays(today, ui.soon))) return false;
    if (ui.q) { const q = ui.q.toLowerCase(); if (!r.s.toLowerCase().includes(q) && !r.n.toLowerCase().includes(q) && !r.sec.toLowerCase().includes(q)) return false; }
    return true;
  });
  const key = { s: r => r.s, yl: r => (r.yl > ylMax ? -1 : r.yl ?? -1), stk: r => r.stk, g5: r => r.g5 ?? -9, nx: r => r.nx || '9999', ann: r => r.ann }[ui.sort];
  list.sort((a, b) => { const x = key(a), y = key(b); return (x > y ? 1 : x < y ? -1 : 0) * ui.dir; });
  const th = (k, l, n = true) => `<th class="sort ${n ? 'n' : ''}" data-k="${k}">${l}${ui.sort === k ? (ui.dir > 0 ? ' ↑' : ' ↓') : ''}</th>`;
  const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;

  el.innerHTML = `
    <h1>Explore</h1>
    <p class="sub">${rows.length.toLocaleString()} US and UK companies, ETFs and trusts paying a dividend right now.</p>
    <div class="presets">${Object.entries(PRESETS).map(([k, p]) => `<button class="preset ${ui.preset === k ? 'on' : ''}" data-p="${k}">${p.label}</button>`).join('')}</div>
    <div class="filters">
      <label class="field"><span>Search</span><input id="fq" value="${esc(ui.q)}" placeholder="Name, ticker or sector"></label>
      <label class="field"><span>Market</span><select id="fregion">${opt('all', 'US + UK', ui.region)}${opt('US', 'US only', ui.region)}${opt('UK', 'UK only', ui.region)}</select></label>
      <label class="field"><span>Type</span><select id="ftype">${opt('all', 'Everything', ui.type)}${opt('stock', 'Stocks', ui.type)}${opt('etf', 'ETFs', ui.type)}${opt('pref', 'Preferreds', ui.type)}</select></label>
      <label class="field"><span>Frequency</span><select id="ffreq">${opt('all', 'Any', ui.freq)}${opt('12', 'Monthly', ui.freq)}${opt('4', 'Quarterly', ui.freq)}${opt('2', 'Semi-annual', ui.freq)}${opt('1', 'Annual', ui.freq)}</select></label>
      <label class="field"><span>Min. yield %</span><input id="fyl" type="number" min="0" step="0.5" value="${ui.yl}" placeholder="0"></label>
    </div>
    <div class="card">
      <div class="card-h"><h2>${list.length.toLocaleString()} results</h2></div>
      <div class="tbl-wrap"><table>
        <thead><tr>${th('s', 'Company', false)}<th>Sector</th><th class="n">Price</th>${th('ann', 'Annual / share')}${th('yl', 'Yield')}<th>Pays</th>${th('g5', '5y growth')}${th('stk', 'Raises')}${th('nx', 'Next ex-date', false)}</tr></thead>
        <tbody>${list.slice(0, ui.limit).map(r => `<tr class="click" data-s="${esc(r.s)}">
          <td>${symCell(r.s, r.n)}</td><td class="muted small" style="max-width:160px;overflow:hidden;text-overflow:ellipsis">${esc(r.sec)}</td>
          <td class="n">${money(r.p, r.c)}</td><td class="n">${money(r.ann, r.c, 3)}</td><td class="n"><b>${r.yl > ylMax ? '<span class="muted" title="Unusual yield, check the data">n/a</span>' : pct(r.yl)}</b></td>
          <td>${FREQ[r.f] || ''}</td><td class="n ${r.g5 > 0 ? 'up' : r.g5 < 0 ? 'down' : ''}">${signedPct(r.g5)}</td><td class="n">${r.stk || '—'}</td>
          <td>${r.nx ? `${fmtDate(r.nx)} <span class="muted small">${relDays(r.nx)}</span>` : '—'}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">Nothing matches those filters.</td></tr>'}</tbody>
      </table></div>
      ${list.length > ui.limit ? `<div style="text-align:center;margin-top:14px"><button class="btn" id="more">Show more (${(list.length - ui.limit).toLocaleString()} left)</button></div>` : ''}
    </div>`;

  $$('.preset', el).forEach(b => (b.onclick = () => {
    const p = PRESETS[b.dataset.p];
    Object.assign(ui, { preset: b.dataset.p, region: 'all', type: 'all', freq: 'all', yl: '', stk: '', g5: '', soon: 0, q: '', sort: p.sort || 'yl', dir: p.dir || -1, limit: 60 });
    const f = p.f;
    if (f.stk) ui.stk = f.stk;
    if (f.freq) ui.freq = f.freq;
    if (f.yl) ui.yl = f.yl;
    if (f.g5) ui.g5 = f.g5;
    if (f.region) ui.region = f.region;
    if (f.soon) ui.soon = f.soon;
    render(el);
  }));
  const bindF = (id, k, ev = 'change') => $(`#${id}`, el).addEventListener(ev, e => { ui[k] = e.target.value; ui.preset = ''; ui.limit = 60; render(el).then(() => { if (ev === 'input') { const i = $(`#${id}`, el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); });
  bindF('fregion', 'region'); bindF('ftype', 'type'); bindF('ffreq', 'freq'); bindF('fyl', 'yl'); bindF('fq', 'q', 'input');
  $$('th.sort', el).forEach(t => (t.onclick = () => { const k = t.dataset.k; ui.dir = ui.sort === k ? -ui.dir : (k === 's' || k === 'nx' ? 1 : -1); ui.sort = k; render(el); }));
  $$('tr.click', el).forEach(tr => (tr.onclick = () => (location.hash = `#/s/${encodeURIComponent(tr.dataset.s)}`)));
  $('#more', el)?.addEventListener('click', () => { ui.limit += 100; render(el); });
}

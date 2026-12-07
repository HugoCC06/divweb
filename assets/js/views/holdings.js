import { $, $$, esc, todayISO, addDays, fmtDate, money, pct, signedPct, num, symCell, FREQ, download, toast } from '../util.js';
import { getStocks, loadIndex, indexEntry } from '../data.js';
import { holdings, upsertHolding, portfolio, save } from '../store.js';
import { summary, schedule, base, toBase } from '../engine.js';
import { holdingDialog } from '../ui.js';

let sortKey = 'income', sortDir = -1;

export async function render(el) {
  const hs = holdings();
  const recs = await getStocks(hs.map(h => h.s));
  const B = base();
  const today = todayISO();
  const sm = summary(hs, recs);

  const rows = sm.per.map(p => {
    const rec = p.rec;
    const next = rec ? schedule(rec, today, addDays(today, 400)) : [];
    const nEx = next.find(e => e.ex >= today);
    const nPay = next.find(e => e.pay >= today);
    const gain = p.cost ? (p.value - p.cost) / p.cost : null;
    return { ...p, s: p.h.s, n: rec?.n || '', sh: +p.h.sh, price: rec?.p, cur: rec?.c || 'USD', gain, nEx, nPay, f: rec?.f, act: rec?.act };
  });
  const keyFn = {
    s: r => r.s, sh: r => r.sh, value: r => r.value, gain: r => r.gain ?? -1e9, yld: r => r.yld ?? -1, yoc: r => r.yoc ?? -1,
    income: r => r.income, ex: r => r.nEx?.ex || '9999', pay: r => r.nPay?.pay || '9999',
  }[sortKey];
  rows.sort((a, b) => { const x = keyFn(a), y = keyFn(b); return (x > y ? 1 : x < y ? -1 : 0) * sortDir; });

  const th = (k, label, n = true) => `<th class="sort ${n ? 'n' : ''}" data-k="${k}">${label}${sortKey === k ? (sortDir > 0 ? ' ↑' : ' ↓') : ''}</th>`;
  el.innerHTML = `
    <div class="row" style="margin-bottom:18px">
      <div><h1>Holdings</h1><p class="sub" style="margin:0">${esc(portfolio().name)} · ${hs.length} positions · values in ${B}</p></div>
      <span class="spacer"></span>
      <label class="btn" style="cursor:pointer"><input type="file" id="csvIn" accept=".csv,text/csv" hidden>Import CSV</label>
      <button class="btn" id="csvOut" ${hs.length ? '' : 'disabled'}>Export CSV</button>
      <button class="btn primary" id="add"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Add holding</button>
    </div>
    ${hs.length ? `
    <div class="card">
      <div class="tbl-wrap"><table>
        <thead><tr>${th('s', 'Stock', false)}${th('sh', 'Shares')}<th class="n">Avg cost</th><th class="n">Price</th>${th('value', 'Value')}${th('gain', 'Gain')}${th('yld', 'Yield')}${th('yoc', 'Yield on cost')}${th('income', 'Annual income')}<th>Pays</th>${th('ex', 'Next ex-date', false)}${th('pay', 'Next payment', false)}<th>DRIP</th></tr></thead>
        <tbody>${rows.map(r => `
          <tr class="click" data-s="${esc(r.s)}">
            <td><a href="#/s/${encodeURIComponent(r.s)}" class="symlink">${symCell(r.s, r.n)}</a></td>
            <td class="n">${num(r.sh, 4)}</td>
            <td class="n">${r.h.cost != null ? money(+r.h.cost, r.cur) : '<span class="muted">—</span>'}</td>
            <td class="n">${money(r.price, r.cur)}</td>
            <td class="n">${money(r.value, B)}</td>
            <td class="n ${r.gain > 0 ? 'up' : r.gain < 0 ? 'down' : ''}">${signedPct(r.gain)}</td>
            <td class="n">${pct(r.yld)}</td>
            <td class="n">${pct(r.yoc)}</td>
            <td class="n"><b>${money(r.income, B)}</b></td>
            <td>${r.act ? FREQ[r.f] : r.rec ? '<span class="tag red">Suspended</span>' : '<span class="tag">None</span>'}</td>
            <td>${r.nEx ? `${fmtDate(r.nEx.ex)}${r.nEx.conf ? '' : ' <span class="muted small">est.</span>'}` : '—'}</td>
            <td>${r.nPay ? `${fmtDate(r.nPay.pay)}${r.nPay.conf >= 2 ? '' : ' <span class="muted small">est.</span>'}` : '—'}</td>
            <td><label class="switch" data-drip="${esc(r.s)}"><input type="checkbox" ${r.h.drip ? 'checked' : ''}><i></i></label></td>
          </tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td><td></td><td class="n">${sm.cost ? money(sm.cost, B, 0) : ''}</td><td></td><td class="n">${money(sm.value, B, 0)}</td>
          <td class="n ${sm.value > sm.cost ? 'up' : 'down'}">${sm.cost ? signedPct((sm.value - sm.cost) / sm.cost) : ''}</td>
          <td class="n">${pct(sm.yld)}</td><td class="n">${pct(sm.yoc)}</td><td class="n">${money(sm.annual, B)}</td><td colspan="4"></td></tr></tfoot>
      </table></div>
    </div>
    <p class="small muted mt">Click a row to edit. Income uses the current annual dividend rate and your withholding tax settings. CSV import expects columns: <code>symbol, shares, avg_cost, drip</code>.</p>`
    : `<div class="card empty" style="padding:56px 20px"><h3>No holdings in this portfolio</h3><p>Add positions one by one or import a CSV with <code>symbol, shares, avg_cost</code>.</p></div>`}`;

  $('#add', el).onclick = () => holdingDialog(null, () => render(el));
  $$('th.sort', el).forEach(t => (t.onclick = () => { const k = t.dataset.k; sortDir = sortKey === k ? -sortDir : (k === 's' || k === 'ex' || k === 'pay' ? 1 : -1); sortKey = k; render(el); }));
  $$('tr.click', el).forEach(tr => (tr.onclick = e => {
    if (e.target.closest('[data-drip], .symlink')) return;
    holdingDialog(tr.dataset.s, () => render(el));
  }));
  $$('[data-drip] input', el).forEach(inp => (inp.onchange = () => {
    const s = inp.closest('[data-drip]').dataset.drip;
    upsertHolding({ s, drip: inp.checked });
    toast(`DRIP ${inp.checked ? 'on' : 'off'} for ${s}`);
  }));
  $('#csvOut', el).onclick = () => {
    const lines = ['symbol,shares,avg_cost,drip', ...hs.map(h => `${h.s},${h.sh},${h.cost ?? ''},${h.drip ? 1 : 0}`)];
    download(`${portfolio().name}.csv`, lines.join('\n'), 'text/csv');
  };
  $('#csvIn', el).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const n = await importCSV(await f.text());
    toast(`Imported ${n} holding${n === 1 ? '' : 's'}`); render(el);
  };
}

export async function importCSV(text) {
  await loadIndex();
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return 0;
  const split = l => l.split(/[,;\t]/).map(x => x.trim().replace(/^"|"$/g, ''));
  let head = split(lines[0]).map(h => h.toLowerCase());
  let start = 1;
  const find = (...names) => head.findIndex(h => names.some(n => h.includes(n)));
  let iS = find('symbol', 'ticker', 'instrument'), iQ = find('shares', 'quantity', 'qty', 'units'), iC = find('avg', 'cost', 'price'), iD = find('drip');
  if (iS < 0 || iQ < 0) { iS = 0; iQ = 1; iC = 2; iD = 3; start = 0; }
  let n = 0;
  for (const l of lines.slice(start)) {
    const c = split(l);
    let s = (c[iS] || '').toUpperCase().replace(/^(LON|LSE)[:]/, '');
    const sh = parseFloat(c[iQ]);
    if (!s || !(sh > 0)) continue;
    if ((/^(LON|LSE):/.test(c[iS]?.toUpperCase() || '') || !indexEntry(s)) && !s.endsWith('.L') && indexEntry(s + '.L')) s += '.L';
    if (!indexEntry(s) && indexEntry(s.replace('-', '.'))) s = s.replace('-', '.'); // BRK-B -> BRK.B
    const cost = iC >= 0 && c[iC] !== '' && !isNaN(parseFloat(c[iC])) ? parseFloat(c[iC]) : null;
    const h = { s, sh, cost };
    if (iD >= 0) h.drip = /^(1|y|yes|true)$/i.test(c[iD] || '');
    upsertHolding(h);
    n++;
  }
  save();
  return n;
}

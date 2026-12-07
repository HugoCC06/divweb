import { $, $$, esc, todayISO, addDays, fmtDate, relDays, money, pct, signedPct, symCell, FREQ, toast } from '../util.js';
import { getStocks } from '../data.js';
import { state, toggleWatch } from '../store.js';
import { schedule } from '../engine.js';
import { picker } from '../ui.js';

export async function render(el) {
  const list = state.watchlist;
  const recs = await getStocks(list);
  const today = todayISO();
  const rows = list.map(s => {
    const r = recs[s];
    const nx = r ? schedule(r, today, addDays(today, 400)) : [];
    return { s, r, ex: nx.find(e => e.ex >= today), pay: nx.find(e => e.pay >= today) };
  }).sort((a, b) => (a.ex?.ex || '9999').localeCompare(b.ex?.ex || '9999'));

  el.innerHTML = `
    <div class="row" style="margin-bottom:18px">
      <div><h1>Watchlist</h1><p class="sub" style="margin:0">Stocks you’re tracking but don’t own, sorted by next ex-date.</p></div>
      <span class="spacer"></span>
      <div class="pick" style="width:320px;position:relative"><input class="input" id="wq" placeholder="Add a stock to watch…" autocomplete="off"><div class="results" id="wres"></div></div>
    </div>
    ${rows.length ? `<div class="card"><div class="tbl-wrap"><table>
      <thead><tr><th>Stock</th><th class="n">Price</th><th class="n">Yield</th><th class="n">Annual / share</th><th>Pays</th><th class="n">5y growth</th><th class="n">Raises</th><th>Next ex-date</th><th>Next payment</th><th></th></tr></thead>
      <tbody>${rows.map(({ s, r, ex, pay }) => `<tr class="click" data-s="${esc(s)}">
        <td>${symCell(s, r?.n)}</td>
        <td class="n">${money(r?.p, r?.c)}</td><td class="n"><b>${pct(r?.yl)}</b></td><td class="n">${r ? money(r.ann, r.c, 3) : '—'}</td>
        <td>${r?.act ? FREQ[r.f] : '—'}</td><td class="n ${r?.g5 > 0 ? 'up' : r?.g5 < 0 ? 'down' : ''}">${signedPct(r?.g5)}</td><td class="n">${r?.stk ?? '—'}</td>
        <td>${ex ? `${fmtDate(ex.ex)} <span class="muted small">${relDays(ex.ex)}</span>` : '—'}</td>
        <td>${pay ? `${fmtDate(pay.pay)} · ${money(pay.amt, r.c, 3)}` : '—'}</td>
        <td><button class="btn sm ghost" data-rm="${esc(s)}">Remove</button></td></tr>`).join('')}</tbody></table></div></div>`
      : '<div class="card empty" style="padding:56px 20px"><h3>Nothing on your watchlist</h3><p>Search above, or open any stock and press Watch.</p></div>'}`;

  picker($('#wq', el), $('#wres', el), r => { if (!state.watchlist.includes(r.s)) toggleWatch(r.s); toast(`Watching ${r.s}`); render(el); });
  $$('[data-rm]', el).forEach(b => (b.onclick = e => { e.stopPropagation(); toggleWatch(b.dataset.rm); render(el); }));
  $$('tr.click', el).forEach(tr => (tr.onclick = () => (location.hash = `#/s/${encodeURIComponent(tr.dataset.s)}`)));
}

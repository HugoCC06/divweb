import { $, esc, todayISO, addDays, fmtDate, relDays, money, pct, signedPct, num, logo, FREQ, toast, compact } from '../util.js';
import { getStock, loadIndex, indexEntry } from '../data.js';
import { holdings, state, toggleWatch } from '../store.js';
import { schedule, base, toBase, taxRate } from '../engine.js';
import { bars } from '../charts.js';
import { holdingDialog } from '../ui.js';

export async function render(el, [sym]) {
  await loadIndex();
  const ix = indexEntry(sym);
  const rec = await getStock(sym);
  const held = holdings().find(h => h.s === sym);
  const watching = state.watchlist.includes(sym);
  const B = base();
  const today = todayISO();
  const name = rec?.n || ix?.n || sym;

  const head = `
    <div class="stock-head">
      ${logo(sym)}
      <div>
        <h1>${esc(name)}</h1>
        <div class="muted">${esc(sym)} · ${esc(rec?.x || ix?.x || '')}${(rec?.t || ix?.t) === 'etf' ? ' · ETF' : (rec?.t || ix?.t) === 'pref' ? ' · Preferred' : ''}${rec?.sec ? ' · ' + esc(rec.sec) : ''}</div>
      </div>
      <span class="spacer"></span>
      ${rec?.p ? `<div style="text-align:right"><div class="price num">${money(rec.p, rec.c)}</div><div class="muted small">${rec.c !== B ? `≈ ${money(toBase(rec.p, rec.c), B)}` : 'Last price'}</div></div>` : ''}
      <div class="row">
        <button class="btn" id="watch">${watching ? 'Watching' : 'Watch'}</button>
        <button class="btn primary" id="own">${held ? 'Edit holding' : 'Add to portfolio'}</button>
      </div>
    </div>`;

  if (!rec) {
    el.innerHTML = head + `<div class="card empty" style="padding:48px 20px"><h3>${ix ? (ix.f === -1 ? 'Not checked yet' : 'No dividend') : 'Not found'}</h3>
      <p>${ix ? (ix.f === -1 ? 'This listing will be checked on the next data update.' : `${esc(name)} hasn’t paid a dividend. You can still add it to your portfolio to track its value.`) : `We couldn’t find ${esc(sym)} in the US or UK listings.`}</p></div>`;
    bind(el, sym);
    return;
  }

  const next = schedule(rec, today, addDays(today, 395));
  const nEx = next.find(e => e.ex >= today);
  const nPay = next.find(e => e.pay >= today);
  const perPay = rec.f ? rec.ann / rec.f : 0;
  const tax = taxRate(rec, true);

  // yearly totals
  const yrs = {};
  for (const [d, a, sp] of rec.h) { const y = +d.slice(0, 4); (yrs[y] ||= { r: 0, s: 0 }); yrs[y][sp ? 's' : 'r'] += a; }
  const thisYear = new Date().getFullYear();
  for (const e of next) if (+e.ex.slice(0, 4) === thisYear && !e.hist) (yrs[thisYear] ||= { r: 0, s: 0, p: 0 }).p = (yrs[thisYear].p || 0) + e.amt;
  const ys = Object.keys(yrs).map(Number).sort();
  const hist = rec.h.slice().reverse().slice(0, 24);

  el.innerHTML = head + `
    ${rec.act ? '' : '<div class="card" style="border-color:var(--neg);margin-bottom:16px"><b class="down">Dividend suspended.</b> <span class="muted">No regular payment for longer than the usual interval; projections are switched off.</span></div>'}
    <div class="grid g4">
      <div class="card kpi"><div class="l">Annual dividend</div><div class="v">${money(rec.ann, rec.c, rec.ann < 1 ? 4 : 2)}</div><div class="s">${pct(rec.yl)} yield · ${FREQ[rec.f] || '—'}</div></div>
      <div class="card kpi"><div class="l">Next ex-dividend date</div><div class="v">${nEx ? fmtDate(nEx.ex, { year: false }) : '—'}</div><div class="s">${nEx ? `${relDays(nEx.ex)} · ${nEx.conf ? '<span class="up">confirmed</span>' : 'estimated'}` : 'None scheduled'}</div></div>
      <div class="card kpi"><div class="l">Next payment</div><div class="v">${nPay ? money(nPay.amt, rec.c, 4) : '—'}</div><div class="s">${nPay ? `per share on ${fmtDate(nPay.pay)} · ${nPay.conf >= 2 ? '<span class="up">confirmed</span>' : 'estimated'}` : ''}</div></div>
      <div class="card kpi"><div class="l">Dividend growth (5y a year)</div><div class="v ${rec.g5 > 0 ? 'up' : rec.g5 < 0 ? 'down' : ''}">${signedPct(rec.g5)}</div><div class="s">${rec.stk ? `${rec.stk} year${rec.stk > 1 ? 's' : ''} of increases` : 'No current raise streak'}</div></div>
    </div>

    <div class="grid g21 mt">
      <div class="card">
        <div class="card-h"><h2>Dividends per share by year</h2><span class="spacer"></span>
          <div class="legend"><span><i style="background:var(--accent)"></i>Regular</span><span><i style="background:var(--ex)"></i>Special</span><span><i style="background:var(--line-strong)"></i>Still to come</span></div></div>
        <div id="yChart"></div>
      </div>
      <div class="card">
        <div class="card-h"><h2>Income calculator</h2></div>
        <div class="grid g2">
          <label class="field"><span>Shares</span><input id="cSh" type="number" min="0" step="any" value="${held?.sh ?? 100}"></label>
          <label class="field"><span>or invest (${B})</span><input id="cAmt" type="number" min="0" step="any" placeholder="10000"></label>
        </div>
        <div id="cOut" class="mt"></div>
      </div>
    </div>

    <div class="grid g2 mt">
      <div class="card">
        <div class="card-h"><h2>Upcoming schedule</h2><span class="spacer"></span><span class="muted small">Ex-dates and pay dates for the next year</span></div>
        <div class="tbl-wrap"><table><thead><tr><th>Ex-date</th><th>Pay date</th><th class="n">Per share</th>${held ? '<th class="n">You receive</th>' : ''}<th>Status</th></tr></thead>
        <tbody>${next.filter(e => e.pay >= today).slice(0, Math.max(4, rec.f + 1)).map(e => `<tr><td>${fmtDate(e.ex)}</td><td>${fmtDate(e.pay)}</td><td class="n">${money(e.amt, rec.c, 4)}</td>${held ? `<td class="n">${money(toBase(e.amt * held.sh * (1 - tax), rec.c), B)}</td>` : ''}<td>${e.conf >= 2 ? '<span class="tag green">Confirmed</span>' : e.conf ? '<span class="tag amber">Ex-date confirmed</span>' : '<span class="tag">Estimated</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No upcoming dividends.</td></tr>'}</tbody></table></div>
      </div>
      <div class="card">
        <div class="card-h"><h2>Key facts</h2></div>
        <dl class="facts">
          <div><dt>Frequency</dt><dd>${FREQ[rec.f] || '—'}</dd></div>
          <div><dt>Per payment (avg)</dt><dd>${money(perPay, rec.c, 4)}</dd></div>
          <div><dt>Forward yield</dt><dd>${pct(rec.yl)}</dd></div>
          <div><dt>Last dividend</dt><dd>${money(rec.last[1], rec.c, 4)} · ${fmtDate(rec.last[0])}</dd></div>
          <div><dt>Growth 1y</dt><dd>${signedPct(rec.g1)}</dd></div>
          <div><dt>Growth 10y (a year)</dt><dd>${signedPct(rec.g10)}</dd></div>
          <div><dt>Years of increases</dt><dd>${rec.stk ?? 0}</dd></div>
          <div><dt>Years paying</dt><dd>${rec.yrs ?? '—'}</dd></div>
          <div><dt>Ex-date to payment</dt><dd>~${rec.gap} days</dd></div>
          <div><dt>Withholding tax</dt><dd>${(tax * 100).toFixed(0)}% <a class="muted small" href="#/settings">change</a></dd></div>
          <div><dt>Currency</dt><dd>${rec.c}</dd></div>
          <div><dt>Data updated</dt><dd>${fmtDate(rec.u)}</dd></div>
        </dl>
      </div>
    </div>

    <div class="card mt">
      <div class="card-h"><h2>Payment history</h2><span class="spacer"></span><span class="muted small">Last ${hist.length} dividends (by ex-date)</span></div>
      <div class="tbl-wrap"><table><thead><tr><th>Ex-date</th><th>Est. pay date</th><th class="n">Amount</th><th class="n">Change</th><th></th></tr></thead>
      <tbody>${hist.map((h, i) => {
        const prev = hist.slice(i + 1).find(x => !x[2]);
        const ch = !h[2] && prev ? h[1] / prev[1] - 1 : null;
        return `<tr><td>${fmtDate(h[0], { year: true })}</td><td class="muted">${fmtDate(addDays(h[0], rec.gap), { year: true })}</td><td class="n">${money(h[1], rec.c, 4)}</td><td class="n ${ch > 0.001 ? 'up' : ch < -0.001 ? 'down' : 'muted'}">${ch == null || Math.abs(ch) < 0.001 ? '—' : signedPct(ch)}</td><td>${h[2] ? '<span class="tag amber">Special</span>' : ''}</td></tr>`;
      }).join('')}</tbody></table></div>
    </div>`;

  bars($('#yChart', el), {
    labels: ys.map(y => (y === thisYear ? `${y}` : `’${String(y).slice(2)}`)),
    series: [{ values: ys.map(y => yrs[y].r) }, { values: ys.map(y => yrs[y].s), cls: 'ex' }, { values: ys.map(y => yrs[y].p || 0), cls: 'alt' }].filter(s => s.values.some(v => v > 0)),
    fmt: v => compact(v, rec.c),
    tip: i => { const y = ys[i], t = yrs[y]; return `<div class="t">${y}</div><div class="r"><span>Regular</span><span>${money(t.r, rec.c, 4)}</span></div>${t.s ? `<div class="r"><span>Special</span><span>${money(t.s, rec.c, 4)}</span></div>` : ''}${t.p ? `<div class="r"><span>Still to come</span><span>${money(t.p, rec.c, 4)}</span></div>` : ''}`; },
  });

  const calc = () => {
    let sh = parseFloat($('#cSh', el).value) || 0;
    const amt = parseFloat($('#cAmt', el).value);
    if (amt > 0 && rec.p) { sh = amt / toBase(rec.p, rec.c); }
    const gross = toBase(rec.ann * sh, rec.c), net = gross * (1 - tax);
    $('#cOut', el).innerHTML = `
      ${amt > 0 ? `<div class="muted small" style="margin-bottom:8px">≈ ${num(sh, 2)} shares at ${money(rec.p, rec.c)}</div>` : ''}
      <div class="grid g2">
        <div class="kpi"><div class="l">A year</div><div class="v" style="font-size:22px">${money(net, B)}</div><div class="s">${tax ? `${money(gross, B)} before ${(tax * 100).toFixed(0)}% tax` : 'no withholding'}</div></div>
        <div class="kpi"><div class="l">Each payment</div><div class="v" style="font-size:22px">${money(rec.f ? net / rec.f : 0, B)}</div><div class="s">${FREQ[rec.f] || ''}</div></div>
      </div>`;
  };
  $('#cSh', el).oninput = () => { $('#cAmt', el).value = ''; calc(); };
  $('#cAmt', el).oninput = calc;
  calc();
  bind(el, sym);
}

function bind(el, sym) {
  $('#own', el).onclick = () => holdingDialog(sym, () => render(el, [sym]));
  $('#watch', el).onclick = () => { const on = toggleWatch(sym); toast(on ? `Watching ${sym}` : `Removed ${sym} from watchlist`); render(el, [sym]); };
}

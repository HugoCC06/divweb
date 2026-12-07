import { $, esc, todayISO, addDays, monthKey, monShort, parse, fmtDate, relDays, money, compact, pct, symCell } from '../util.js';
import { getStocks } from '../data.js';
import { holdings, portfolio, upsertHolding, settings } from '../store.js';
import { summary, portfolioEvents, base } from '../engine.js';
import { bars } from '../charts.js';
import { holdingDialog } from '../ui.js';

const SAMPLE = [['KO', 40], ['O', 120], ['JNJ', 15], ['MSFT', 8], ['ULVR.L', 60], ['LGEN.L', 900], ['BP.L', 500], ['SCHD', 150]];

export async function render(el) {
  const hs = holdings();
  if (!hs.length) return empty(el);
  const recs = await getStocks(hs.map(h => h.s));
  const B = base();
  const today = todayISO();
  const sm = summary(hs, recs);
  const evs = portfolioEvents(hs, recs, today, addDays(today, 365));
  const future = evs.filter(e => e.pay >= today);
  const next = future.slice().sort((a, b) => a.pay.localeCompare(b.pay))[0];
  const net = settings().net;

  // next 12 months, by pay month
  const months = [];
  const d0 = parse(today);
  for (let i = 0; i < 12; i++) { const d = new Date(d0.getFullYear(), d0.getMonth() + i, 1); months.push({ k: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, m: d.getMonth(), y: d.getFullYear(), v: 0, items: [] }); }
  for (const e of future) { const mo = months.find(m => m.k === monthKey(e.pay)); if (mo) { mo.v += e.value; mo.items.push(e); } }
  const next12 = months.reduce((a, m) => a + m.v, 0);
  const best = months.reduce((a, m) => (m.v > a.v ? m : a), months[0]);

  const upcoming = [];
  for (const e of evs) {
    if (e.ex >= today && e.ex <= addDays(today, 45)) upcoming.push({ kind: 'ex', date: e.ex, e });
    if (e.pay >= today && e.pay <= addDays(today, 45)) upcoming.push({ kind: 'pay', date: e.pay, e });
  }
  upcoming.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'pay' ? -1 : 1));

  const per = sm.per.filter(p => p.income > 0).sort((a, b) => b.income - a.income);
  const sectors = {};
  for (const p of per) { const k = p.rec?.sec || 'Other'; sectors[k] = (sectors[k] || 0) + p.income; }
  const secList = Object.entries(sectors).sort((a, b) => b[1] - a[1]);

  el.innerHTML = `
    <h1>${esc(portfolio().name)}</h1>
    <p class="sub">${hs.length} holding${hs.length > 1 ? 's' : ''} · figures in ${B}${net ? ', after withholding tax' : ', before tax'}</p>

    <div class="grid g4">
      <div class="card kpi hero"><div class="l">Forward annual income</div><div class="v">${money(sm.annual, B)}</div><div class="s">${money(sm.monthly, B)} a month on average</div></div>
      <div class="card kpi"><div class="l">Next 12 months${hs.some(h => h.drip) ? ' (with DRIP)' : ''}</div><div class="v">${money(next12, B)}</div><div class="s">Biggest month: ${monShort(best.m)} · ${money(best.v, B, 0)}</div></div>
      <div class="card kpi"><div class="l">Portfolio yield</div><div class="v">${pct(sm.yld)}</div><div class="s">${sm.yoc != null ? `Yield on cost ${pct(sm.yoc)}` : 'Add a cost basis to see yield on cost'}</div></div>
      <div class="card kpi"><div class="l">Next payment</div><div class="v">${next ? money(next.value, B) : '—'}</div><div class="s">${next ? `${esc(next.s)} · ${fmtDate(next.pay)} (${relDays(next.pay)})` : 'Nothing scheduled'}</div></div>
    </div>

    <div class="grid g21 mt">
      <div class="card">
        <div class="card-h"><h2>Income by month</h2><span class="spacer"></span><span class="muted small">Portfolio value ${money(sm.value, B, 0)}</span></div>
        <div id="mChart"></div>
      </div>
      <div class="card">
        <div class="card-h"><h2>Coming up</h2><span class="spacer"></span><a class="btn sm" href="#/calendar">Calendar</a></div>
        <div>${upcoming.slice(0, 6).map(u => evRow(u, B)).join('') || '<div class="empty">Nothing in the next 45 days.</div>'}</div>
      </div>
    </div>

    <div class="grid g2 mt">
      <div class="card">
        <div class="card-h"><h2>Where your income comes from</h2></div>
        <div class="bars-h">${per.slice(0, 8).map(p => `<a class="b" href="#/s/${encodeURIComponent(p.h.s)}"><b>${esc(p.h.s)}</b><div class="track"><div class="fill" style="width:${(100 * p.income / per[0].income).toFixed(1)}%"></div></div><span class="num" style="text-align:right">${money(p.income, B, 0)}</span></a>`).join('') || '<div class="empty">No dividend payers yet.</div>'}</div>
      </div>
      <div class="card">
        <div class="card-h"><h2>By sector</h2></div>
        <div class="bars-h">${secList.slice(0, 8).map(([k, v]) => `<div class="b"><span class="small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(k)}">${esc(k)}</span><div class="track"><div class="fill" style="width:${(100 * v / secList[0][1]).toFixed(1)}%;background:var(--blue)"></div></div><span class="num" style="text-align:right">${pct(v / sm.annual, 1)}</span></div>`).join('')}</div>
      </div>
    </div>`;
  el.querySelectorAll('.bars-h .b').forEach(b => (b.style.gridTemplateColumns = '120px 1fr 82px'));

  bars($('#mChart', el), {
    height: 300,
    labels: months.map(m => monShort(m.m)),
    series: [{ values: months.map(m => m.v) }],
    fmt: v => compact(v, B),
    tip: i => {
      const m = months[i];
      const rows = m.items.sort((a, b) => b.value - a.value).slice(0, 8).map(e => `<div class="r"><span>${esc(e.s)}${e.drip ? ' ·DRIP' : ''}</span><span>${money(e.value, B)}</span></div>`).join('');
      return `<div class="t">${monShort(m.m)} ${m.y} · ${money(m.v, B)}</div>${rows || 'No payments'}`;
    },
  });
}

function evRow(u, B) {
  const d = parse(u.date), e = u.e;
  const isPay = u.kind === 'pay';
  return `<a class="ev" href="#/s/${encodeURIComponent(e.s)}">
    <div class="date"><b>${d.getDate()}</b><span>${monShort(d.getMonth())}</span></div>
    <div class="what"><b>${esc(e.s)}</b> <span class="tag ${isPay ? 'green' : 'amber'}">${isPay ? 'Payment' : 'Ex-date'}</span>
      <div>${isPay ? `${e.shares.toLocaleString(undefined, { maximumFractionDigits: 2 })} shares × ${money(e.amt, e.cur, 4)}` : `Buy before ${fmtDate(e.ex, { year: false })} to qualify`}${e.conf ? '' : ' · estimated'}</div></div>
    <div class="amt">${isPay ? money(e.value, B) : `<span class="muted">${money(e.value, B)}</span>`}</div></a>`;
}

async function empty(el) {
  el.innerHTML = `
    <h1>Your dividend calendar</h1>
    <p class="sub">Every US and UK listed stock, ETF and trust. Add what you own and see exactly when you get paid.</p>
    <div class="card empty" style="padding:56px 20px">
      <h3>No holdings yet</h3>
      <p>Search for a stock above, or add your first holding.</p>
      <div class="row" style="justify-content:center;margin-top:16px">
        <button class="btn primary" id="eAdd">Add a holding</button>
        <button class="btn" id="eSample">Load a sample portfolio</button>
      </div>
    </div>`;
  $('#eAdd', el).onclick = () => holdingDialog(null, () => render(el));
  $('#eSample', el).onclick = async () => {
    const recs = await getStocks(SAMPLE.map(s => s[0]));
    let n = 0;
    for (const [s, sh] of SAMPLE) if (recs[s]) { upsertHolding({ s, sh, cost: +(recs[s].p * 0.85).toFixed(2), drip: s === 'O' || s === 'SCHD' }); n++; }
    if (!n) { const { toast } = await import('../util.js'); toast('Sample stocks aren’t in the data yet'); return; }
    render(el);
  };
}

import { $, $$, esc, iso, parse, todayISO, addDays, monthName, monShort, fmtDate, money, download, toast } from '../util.js';
import { getStocks, loadUpcoming, indexEntry, loadIndex } from '../data.js';
import { holdings, settings, state, portfolio } from '../store.js';
import { portfolioEvents, schedule, base, toBase, toICS } from '../engine.js';

const ui = { month: null, mode: 'both', scope: 'portfolio', layout: 'grid', sel: null, region: 'all' };

export async function render(el) {
  const today = todayISO();
  if (!ui.month) ui.month = today.slice(0, 8) + '01';
  const B = base();
  const m0 = parse(ui.month);
  const first = new Date(m0.getFullYear(), m0.getMonth(), 1);
  const last = new Date(m0.getFullYear(), m0.getMonth() + 1, 0);
  const ws = settings().weekStart;
  const gridStart = new Date(first); gridStart.setDate(first.getDate() - ((first.getDay() - ws + 7) % 7));
  const gridEnd = new Date(last); gridEnd.setDate(last.getDate() + ((ws + 6 - last.getDay()) % 7));
  const from = iso(gridStart), to = iso(gridEnd);

  // ---- collect events
  let evs = [], note = '';
  if (ui.scope === 'portfolio') {
    const hs = holdings();
    const recs = await getStocks(hs.map(h => h.s));
    evs = portfolioEvents(hs, recs, from, to).map(e => ({ ...e, money: e.value, moneyCur: B }));
    if (!hs.length) note = 'Your portfolio is empty. Add holdings, or switch to Market to see every company.';
  } else if (ui.scope === 'watchlist') {
    const recs = await getStocks(state.watchlist);
    for (const s of state.watchlist) for (const e of schedule(recs[s], from, to)) evs.push({ ...e, money: e.amt, moneyCur: e.cur, perShare: true });
    if (!state.watchlist.length) note = 'Your watchlist is empty. Open any stock and press “Watch”.';
  } else {
    await loadIndex();
    const up = await loadUpcoming();
    evs = up.filter(e => ((e.ex >= from && e.ex <= to) || (e.pay >= from && e.pay <= to)) && (ui.region === 'all' || (ui.region === 'UK') === e.s.endsWith('.L')))
      .map(e => ({ ...e, cur: e.c, money: e.amt, moneyCur: e.c, perShare: true }));
    const hi = addDays(today, 120), lo = addDays(today, -7);
    if (to < lo || from > hi) note = 'The market calendar covers the last week and the next four months.';
  }

  const byDay = {};
  const push = (d, kind, e) => (byDay[d] ||= []).push({ kind, e });
  for (const e of evs) {
    if (ui.mode !== 'ex') push(e.pay, 'pay', e);
    if (ui.mode !== 'pay') push(e.ex, 'ex', e);
  }
  for (const k in byDay) byDay[k].sort((a, b) => (a.kind === b.kind ? (b.e.money || 0) - (a.e.money || 0) : a.kind === 'pay' ? -1 : 1));

  const monthPays = evs.filter(e => e.pay.slice(0, 7) === ui.month.slice(0, 7));
  const monthTotal = ui.scope === 'portfolio' ? monthPays.reduce((a, e) => a + e.money, 0) : null;
  const dows = [...Array(7)].map((_, i) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][(i + ws) % 7]);

  const cells = [];
  for (let d = new Date(gridStart); d <= gridEnd; d.setDate(d.getDate() + 1)) {
    const k = iso(d);
    const items = byDay[k] || [];
    const pays = items.filter(x => x.kind === 'pay');
    const dayTotal = ui.scope === 'portfolio' ? pays.reduce((a, x) => a + x.e.money, 0) : 0;
    const max = 4;
    const chips = items.slice(0, items.length > max ? max - 1 : max).map(x => chip(x, k < today)).join('') + (items.length > max ? `<div class="chip more">+${items.length - max + 1} more</div>` : '');
    cells.push(`<div class="day ${d.getMonth() !== first.getMonth() ? 'out' : ''} ${k === today ? 'today' : ''} ${k === ui.sel ? 'sel' : ''} ${d.getDay() % 6 === 0 ? 'wknd' : ''}" data-d="${k}">
      <div class="dn"><b>${d.getDate()}</b>${dayTotal ? `<em>${money(dayTotal, B, 0)}</em>` : ''}</div>${chips}</div>`);
  }

  el.innerHTML = `
    <div class="cal-head">
      <div class="cal-title">${monthName(first.getMonth())} <span class="muted">${first.getFullYear()}</span></div>
      <div class="row">
        <button class="icon-btn" id="prev" aria-label="Previous month"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
        <button class="btn sm" id="tday">Today</button>
        <button class="icon-btn" id="next" aria-label="Next month"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button>
      </div>
      <span class="spacer"></span>
      <div class="seg" id="scope">${seg([['portfolio', esc(portfolio().name)], ['watchlist', 'Watchlist'], ['market', 'Market']], ui.scope)}</div>
      ${ui.scope === 'market' ? `<div class="seg" id="region">${seg([['all', 'All'], ['US', 'US'], ['UK', 'UK']], ui.region)}</div>` : ''}
      <div class="seg" id="mode">${seg([['both', 'Both'], ['pay', 'Pay dates'], ['ex', 'Ex-dates']], ui.mode)}</div>
      <div class="seg" id="layout">${seg([['grid', 'Month'], ['list', 'List']], ui.layout)}</div>
    </div>
    ${note ? `<div class="card small muted" style="padding:12px 16px;margin-bottom:12px">${note}</div>` : ''}
    <div class="row small muted" style="margin:-4px 0 12px;gap:16px">
      <span><span class="dot" style="background:var(--accent)"></span> Payment date</span>
      <span><span class="dot" style="background:var(--ex)"></span> Ex-dividend date (buy before this to get paid)</span>
      <span class="spacer"></span>
      ${monthTotal != null ? `<b class="num" style="color:var(--ink)">${monthName(first.getMonth())} income: ${money(monthTotal, B)}</b>` : ''}
      ${ui.scope === 'portfolio' ? '<button class="btn sm" id="ics">Export to calendar (.ics)</button>' : ''}
    </div>
    <div class="grid" style="grid-template-columns:minmax(0,1fr) ${ui.sel ? '300px' : '0'};gap:${ui.sel ? 16 : 0}px">
      <div>${ui.layout === 'grid'
        ? `<div class="cal">${dows.map(d => `<div class="dow">${d}</div>`).join('')}${cells.join('')}</div>`
        : listView(byDay, from, to, first, B)}</div>
      <div id="dayPanel">${ui.sel ? dayPanel(ui.sel, byDay[ui.sel] || [], B) : ''}</div>
    </div>`;

  const go = n => { const d = parse(ui.month); d.setMonth(d.getMonth() + n); ui.month = iso(d).slice(0, 8) + '01'; ui.sel = null; render(el); };
  $('#prev', el).onclick = () => go(-1);
  $('#next', el).onclick = () => go(1);
  $('#tday', el).onclick = () => { ui.month = today.slice(0, 8) + '01'; ui.sel = today; render(el); };
  for (const id of ['scope', 'mode', 'layout', 'region']) {
    $(`#${id}`, el)?.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; ui[id] = b.dataset.v; render(el); });
  }
  $$('.day', el).forEach(d => (d.onclick = () => { ui.sel = ui.sel === d.dataset.d ? null : d.dataset.d; render(el); }));
  $('#closeDay', el)?.addEventListener('click', () => { ui.sel = null; render(el); });
  $('#ics', el)?.addEventListener('click', async () => {
    const hs = holdings();
    const recs = await getStocks(hs.map(h => h.s));
    const list = portfolioEvents(hs, recs, today, addDays(today, 365)).filter(e => e.pay >= today);
    download(`${portfolio().name.replace(/[^\w\- ]/g, '')} dividends.ics`, toICS(list), 'text/calendar');
    toast(`Exported ${list.length} dividends`);
  });
}

const seg = (opts, on) => opts.map(([v, l]) => `<button data-v="${v}" class="${v === on ? 'on' : ''}">${l}</button>`).join('');

function chip({ kind, e }, past) {
  const amt = e.perShare ? '' : `<span>${money(e.money, e.moneyCur, 0)}</span>`;
  return `<div class="chip ${kind} ${past ? 'past' : ''}" title="${esc(e.s)} ${kind === 'pay' ? 'payment' : 'ex-dividend'}${e.conf ? '' : ' (estimated)'}">${esc(e.s)}${amt}</div>`;
}

function evLine({ kind, e }, B) {
  const name = indexEntry(e.s)?.n || e.rec?.n || '';
  const right = e.perShare ? `${money(e.amt, e.cur, 4)}<div class="muted small">per share</div>` : `${money(e.money, B)}<div class="muted small">${(e.shares || 0).toLocaleString(undefined, { maximumFractionDigits: 3 })} sh${e.drip ? ' · DRIP' : ''}</div>`;
  return `<a class="ev" href="#/s/${encodeURIComponent(e.s)}" style="grid-template-columns:1fr auto">
    <div class="what"><b>${esc(e.s)}</b> <span class="tag ${kind === 'pay' ? 'green' : 'amber'}">${kind === 'pay' ? 'Payment' : 'Ex-date'}</span>${e.conf ? '' : ' <span class="tag">Estimated</span>'}${e.special ? ' <span class="tag">Special</span>' : ''}
      <div>${esc(name)}</div><div>${kind === 'pay' ? `Ex-date ${fmtDate(e.ex)}` : `Pays ${fmtDate(e.pay)}`}</div></div>
    <div class="amt">${right}</div></a>`;
}

function dayPanel(day, items, B) {
  const tot = items.filter(x => x.kind === 'pay' && !x.e.perShare).reduce((a, x) => a + x.e.money, 0);
  return `<div class="card day-panel" style="position:sticky;top:84px">
    <div class="card-h"><h2>${fmtDate(day, { year: true })}</h2><span class="spacer"></span><button class="icon-btn" id="closeDay" aria-label="Close" style="width:32px;height:32px"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    ${tot ? `<div class="kpi" style="margin-bottom:8px"><div class="l">Paid to you this day</div><div class="v" style="font-size:22px">${money(tot, B)}</div></div>` : ''}
    <div style="max-height:60vh;overflow:auto">${items.map(x => evLine(x, B)).join('') || '<div class="empty">Nothing on this day.</div>'}</div></div>`;
}

function listView(byDay, from, to, first, B) {
  const days = Object.keys(byDay).filter(d => parse(d).getMonth() === first.getMonth()).sort();
  if (!days.length) return '<div class="card empty"><h3>Nothing this month</h3></div>';
  return `<div class="card">${days.map(d => `<div style="padding:6px 0 10px"><div class="small muted" style="font-weight:600;text-transform:uppercase;letter-spacing:.04em;margin-bottom:2px">${parse(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>${byDay[d].map(x => evLine(x, B)).join('')}</div>`).join('')}</div>`;
}

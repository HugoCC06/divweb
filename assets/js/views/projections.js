import { $, $$, esc, todayISO, addDays, money, compact, num, pct } from '../util.js';
import { getStocks } from '../data.js';
import { holdings, portfolio, state, save } from '../store.js';
import { project, portfolioEvents, summary, base } from '../engine.js';
import { lines } from '../charts.js';

const ui = state.proj ||= { years: 20, pg: 5, dgMode: 'own', dg: 5, contrib: 0, mode: 'holding', goal: 1000 };

export async function render(el) {
  const hs = holdings();
  const B = base();
  if (!hs.length) {
    el.innerHTML = `<h1>DRIP &amp; growth</h1><p class="sub">See how reinvesting dividends compounds your income.</p><div class="card empty" style="padding:56px 20px"><h3>Add some holdings first</h3><p>Projections are built from what you own.</p></div>`;
    return;
  }
  const recs = await getStocks(hs.map(h => h.s));
  const opts = { years: +ui.years, priceGrowth: ui.pg / 100, divGrowth: ui.dgMode === 'own' ? null : ui.dg / 100, contrib: +ui.contrib || 0, mode: ui.mode };
  const res = project(hs, recs, opts);
  const D = res.drip, P = res.plain;
  const last = D[D.length - 1], lastP = P[P.length - 1];
  const sm = summary(hs, recs);
  const goalYear = D.find(r => r.monthly >= ui.goal);

  // DRIP effect over the next 12 months (uses real schedules)
  const today = todayISO();
  const evs = portfolioEvents(hs, recs, today, addDays(today, 365));
  const added = {};
  for (const e of evs) if (e.drip) added[e.s] = (added[e.s] || 0) + e.drip;
  const dripRows = hs.filter(h => h.drip && recs[h.s]?.act);

  const seg = (id, opts, on) => `<div class="seg" id="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(on) ? 'on' : ''}">${l}</button>`).join('')}</div>`;

  el.innerHTML = `
    <h1>DRIP &amp; growth</h1>
    <p class="sub">${esc(portfolio().name)} · what reinvesting does to your income over time, in ${B}${state.settings.net ? ' after withholding tax' : ''}.</p>

    <div class="card">
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:16px;align-items:end">
        <label class="field"><span>Years: <b id="yv">${ui.years}</b></span><input id="years" type="range" min="1" max="40" value="${ui.years}" style="accent-color:var(--accent)"></label>
        <label class="field"><span>Share price growth % a year</span><input id="pg" type="number" step="0.5" value="${ui.pg}"></label>
        <label class="field"><span>Monthly top-up (${B})</span><input id="contrib" type="number" min="0" step="50" value="${ui.contrib}"></label>
        <label class="field"><span>Monthly income goal (${B})</span><input id="goal" type="number" min="0" step="100" value="${ui.goal}"></label>
      </div>
      <div class="row mt" style="gap:18px">
        <div><div class="small muted" style="margin-bottom:6px">Dividend growth</div>${seg('dgMode', [['own', 'Each stock’s 5y history'], ['fixed', 'Fixed rate']], ui.dgMode)}</div>
        ${ui.dgMode === 'fixed' ? `<label class="field" style="width:120px"><span>% a year</span><input id="dg" type="number" step="0.5" value="${ui.dg}"></label>` : ''}
        <div><div class="small muted" style="margin-bottom:6px">Reinvest</div>${seg('mode', [['holding', 'As set per holding'], ['all', 'All holdings'], ['none', 'None']], ui.mode)}</div>
      </div>
    </div>

    <div class="grid g4 mt">
      <div class="card kpi hero"><div class="l">Income in ${last.year}</div><div class="v">${money(last.income, B, 0)}</div><div class="s">${money(last.monthly, B, 0)} a month</div></div>
      <div class="card kpi"><div class="l">Without reinvesting</div><div class="v">${money(lastP.income, B, 0)}</div><div class="s">${last.income > lastP.income ? `DRIP adds ${money(last.income - lastP.income, B, 0)} a year` : 'Turn on DRIP to compare'}</div></div>
      <div class="card kpi"><div class="l">Portfolio value in ${last.year}</div><div class="v">${compact(last.value, B)}</div><div class="s">from ${compact(res.start, B)} today${last.contributed ? ` · ${compact(last.contributed, B)} topped up` : ''}</div></div>
      <div class="card kpi"><div class="l">${money(ui.goal, B, 0)}/month goal</div><div class="v">${goalYear ? goalYear.year : '—'}</div><div class="s">${goalYear ? `in ${goalYear.year - new Date().getFullYear()} years` : `not within ${ui.years} years`}</div></div>
    </div>

    <div class="grid g2 mt">
      <div class="card"><div class="card-h"><h2>Annual dividend income</h2><span class="spacer"></span><div class="legend"><span><i style="background:var(--accent)"></i>With DRIP</span><span><i style="background:var(--ink-3)"></i>Without</span></div></div><div id="incChart"></div></div>
      <div class="card"><div class="card-h"><h2>Portfolio value</h2><span class="spacer"></span><div class="legend"><span><i style="background:var(--accent)"></i>With DRIP</span><span><i style="background:var(--ink-3)"></i>Without (dividends kept as cash)</span></div></div><div id="valChart"></div></div>
    </div>

    <div class="grid g21 mt">
      <div class="card">
        <div class="card-h"><h2>Year by year</h2></div>
        <div class="tbl-wrap" style="max-height:420px;overflow:auto"><table>
          <thead><tr><th>Year</th><th class="n">Income</th><th class="n">Monthly</th><th class="n">Without DRIP</th><th class="n">Portfolio value</th><th class="n">Dividends to date</th></tr></thead>
          <tbody>${D.map((r, i) => `<tr><td>${r.year}</td><td class="n"><b>${money(r.income, B, 0)}</b></td><td class="n">${money(r.monthly, B, 0)}</td><td class="n muted">${money(P[i].income, B, 0)}</td><td class="n">${money(r.value, B, 0)}</td><td class="n">${money(r.cum, B, 0)}</td></tr>`).join('')}</tbody>
        </table></div>
      </div>
      <div class="card">
        <div class="card-h"><h2>DRIP over the next 12 months</h2></div>
        ${dripRows.length ? `<table><thead><tr><th>Holding</th><th class="n">Now</th><th class="n">New shares</th></tr></thead><tbody>${dripRows.map(h => `<tr><td><b>${esc(h.s)}</b></td><td class="n">${num(h.sh, 3)}</td><td class="n up">+${num(added[h.s] || 0, 3)}</td></tr>`).join('')}</tbody></table>
          <p class="small muted">Uses each stock’s actual payment dates and today’s price. ${state.settings.fractional ? 'Fractional shares on.' : 'Whole shares only; leftover cash carries over.'}</p>`
        : '<div class="empty">DRIP is off for every holding. Turn it on per holding in Holdings, or choose “All holdings” above to model it.</div>'}
        <p class="small muted">Today’s forward income: <b>${money(sm.annual, B)}</b> a year.</p>
      </div>
    </div>
    <p class="small muted mt">Projections assume today’s dividend schedule repeats, dividends grow at the chosen rate (own history is capped between −5% and 12%), and prices grow smoothly. They are illustrations, not forecasts.</p>`;

  const labels = D.map(r => String(r.year));
  lines($('#incChart', el), {
    labels, series: [{ values: D.map(r => r.income) }, { values: P.map(r => r.income), cls: 'alt', area: false }], fmt: v => compact(v, B),
    tip: i => `<div class="t">${D[i].year}</div><div class="r"><span>With DRIP</span><span>${money(D[i].income, B, 0)}</span></div><div class="r"><span>Without</span><span>${money(P[i].income, B, 0)}</span></div>`,
  });
  lines($('#valChart', el), {
    labels, series: [{ values: D.map(r => r.value) }, { values: P.map(r => r.value), cls: 'alt', area: false }], fmt: v => compact(v, B),
    tip: i => `<div class="t">${D[i].year}</div><div class="r"><span>With DRIP</span><span>${money(D[i].value, B, 0)}</span></div><div class="r"><span>Without (incl. cash)</span><span>${money(P[i].value, B, 0)}</span></div>`,
  });

  const upd = (k, v) => { ui[k] = v; save(); render(el); };
  $('#years', el).oninput = e => { $('#yv', el).textContent = e.target.value; };
  $('#years', el).onchange = e => upd('years', +e.target.value);
  for (const k of ['pg', 'contrib', 'goal', 'dg']) $(`#${k}`, el)?.addEventListener('change', e => upd(k, parseFloat(e.target.value) || 0));
  for (const k of ['dgMode', 'mode']) $(`#${k}`, el).addEventListener('click', e => { const b = e.target.closest('button'); if (b) upd(k, b.dataset.v); });
}

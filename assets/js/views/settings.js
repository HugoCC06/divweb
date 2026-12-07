import { $, $$, esc, fmtDate, download, toast } from '../util.js';
import { loadMeta } from '../data.js';
import { state, save, portfolio, renamePortfolio, deletePortfolio, exportJSON, importJSON, resetAll } from '../store.js';
import { setFx, fx } from '../engine.js';
import { openModal } from '../ui.js';

export async function render(el) {
  const s = state.settings;
  const meta = await loadMeta();
  const seg = (id, opts, on) => `<div class="seg" data-set="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(on) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const sw = (id, on) => `<label class="switch"><input type="checkbox" data-sw="${id}" ${on ? 'checked' : ''}><i></i></label>`;
  const F = fx();

  el.innerHTML = `
    <h1>Settings</h1>
    <p class="sub">Saved in this browser only. Use a backup file to move between devices.</p>
    <div class="grid g2">
      <div class="card">
        <div class="card-h"><h2>Display</h2></div>
        <div class="settings-row"><div class="txt"><b>Currency</b><span>Totals are converted at ${F.GBP ? `£1 = $${F.GBP.toFixed(3)}` : ''}${F.EUR ? `, €1 = $${F.EUR.toFixed(3)}` : ''}</span></div>${seg('base', [['GBP', '£ GBP'], ['USD', '$ USD'], ['EUR', '€ EUR']], s.base)}</div>
        <div class="settings-row"><div class="txt"><b>Theme</b></div>${seg('theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], s.theme)}</div>
        <div class="settings-row"><div class="txt"><b>Week starts on</b></div>${seg('weekStart', [[1, 'Monday'], [0, 'Sunday']], s.weekStart)}</div>
      </div>

      <div class="card">
        <div class="card-h"><h2>Tax</h2></div>
        <div class="settings-row"><div class="txt"><b>Show income after withholding tax</b><span>Applies to totals, the calendar and projections.</span></div>${sw('net', s.net)}</div>
        <div class="settings-row"><div class="txt"><b>US dividends withheld</b><span>15% with a W-8BEN for UK and Spanish residents, 30% without. 0% inside a SIPP.</span></div><input class="input" type="number" min="0" max="60" step="0.5" data-tax="US" value="${s.tax.US}"></div>
        <div class="settings-row"><div class="txt"><b>UK dividends withheld</b><span>The UK doesn’t withhold tax on dividends.</span></div><input class="input" type="number" min="0" max="60" step="0.5" data-tax="UK" value="${s.tax.UK}"></div>
      </div>

      <div class="card">
        <div class="card-h"><h2>DRIP</h2></div>
        <div class="settings-row"><div class="txt"><b>Reinvest by default</b><span>Turned on for newly added holdings.</span></div>${sw('drip', s.drip)}</div>
        <div class="settings-row"><div class="txt"><b>Fractional shares</b><span>Off = only whole shares are bought and leftover cash rolls into the next payment.</span></div>${sw('fractional', s.fractional)}</div>
      </div>

      <div class="card">
        <div class="card-h"><h2>Portfolio</h2></div>
        <div class="settings-row"><div class="txt"><b>Name</b></div><input class="input" id="pfName" style="width:200px" value="${esc(portfolio().name)}"></div>
        <div class="settings-row"><div class="txt"><b>Delete this portfolio</b><span>${state.portfolios.length < 2 ? 'You need at least one portfolio.' : 'Removes its holdings from this browser.'}</span></div><button class="btn danger" id="pfDel" ${state.portfolios.length < 2 ? 'disabled' : ''}>Delete</button></div>
      </div>

      <div class="card">
        <div class="card-h"><h2>Backup</h2></div>
        <div class="settings-row"><div class="txt"><b>Download a backup</b><span>All portfolios, watchlist and settings as one file.</span></div><button class="btn" id="bk">Download</button></div>
        <div class="settings-row"><div class="txt"><b>Restore from backup</b><span>Replaces what’s in this browser.</span></div><label class="btn" style="cursor:pointer"><input type="file" id="rs" accept=".json,application/json" hidden>Choose file</label></div>
        <div class="settings-row"><div class="txt"><b>Erase everything</b><span>Clears all data stored by this site in this browser.</span></div><button class="btn danger" id="reset">Erase</button></div>
      </div>

      <div class="card">
        <div class="card-h"><h2>About the data</h2></div>
        <p class="small" style="margin-top:0">${meta.updated ? `Last updated <b>${fmtDate(meta.updated.slice(0, 10), { year: true })}</b>. Tracking ${(meta.symbols || 0).toLocaleString()} US and UK listings, of which ${(meta.payers || 0).toLocaleString()} pay a dividend.` : 'No data has been built yet.'}</p>
        <p class="small muted">Dividend history and prices come from Yahoo Finance and refresh daily. Dates marked <i>estimated</i> are projected from each company’s past pattern until it announces them; announced dates show as <i>confirmed</i>. UK prices and dividends are shown in pounds (converted from pence). Not financial advice; check the company’s announcement before trading on an ex-date.</p>
      </div>
    </div>`;

  $$('[data-set]', el).forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const k = g.dataset.set;
    s[k] = k === 'weekStart' ? +b.dataset.v : b.dataset.v;
    save();
    if (k === 'theme') import('../main.js').then(m => m.applyTheme());
    render(el);
  }));
  $$('[data-sw]', el).forEach(i => (i.onchange = () => { s[i.dataset.sw] = i.checked; save(); toast('Saved'); }));
  $$('[data-tax]', el).forEach(i => (i.onchange = () => { s.tax[i.dataset.tax] = Math.max(0, parseFloat(i.value) || 0); save(); toast('Saved'); }));
  $('#pfName', el).onchange = e => { if (e.target.value.trim()) { renamePortfolio(e.target.value.trim()); toast('Renamed'); } };
  $('#pfDel', el).onclick = () => openModal(`<h2>Delete “${esc(portfolio().name)}”?</h2><p class="muted">Its ${portfolio().holdings.length} holdings will be removed from this browser. This can’t be undone unless you have a backup.</p><div class="actions"><button class="btn" data-close>Cancel</button><button class="btn primary" id="yes">Delete portfolio</button></div>`,
    (root, close) => { $('#yes', root).onclick = () => { deletePortfolio(); close(); toast('Portfolio deleted'); render(el); }; });
  $('#bk', el).onclick = () => download(`payday-backup-${new Date().toISOString().slice(0, 10)}.json`, exportJSON(), 'application/json');
  $('#rs', el).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { importJSON(await f.text()); toast('Backup restored'); render(el); } catch (err) { toast(err.message); }
  };
  $('#reset', el).onclick = () => openModal(`<h2>Erase everything?</h2><p class="muted">All portfolios, your watchlist and settings will be deleted from this browser.</p><div class="actions"><button class="btn" data-close>Cancel</button><button class="btn primary" id="yes">Erase</button></div>`,
    root => { $('#yes', root).onclick = resetAll; });
}

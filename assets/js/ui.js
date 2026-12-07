// Shared UI: modal, stock picker (autocomplete), add/edit holding dialog.
import { $, $$, esc, toast, money, curSym } from './util.js';
import { search, getStock, indexEntry, loadIndex } from './data.js';
import { holdings, upsertHolding, removeHolding, settings } from './store.js';

export function openModal(html, onMount) {
  const wrap = $('#modal');
  $('#modalBody').innerHTML = html;
  wrap.hidden = false;
  const close = () => { wrap.hidden = true; $('#modalBody').innerHTML = ''; document.removeEventListener('keydown', esc_); };
  const esc_ = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc_);
  wrap.onclick = e => { if (e.target === wrap) close(); };
  $$('[data-close]', wrap).forEach(b => (b.onclick = close));
  onMount?.($('#modalBody'), close);
  return close;
}

function flagTag(f) {
  return f === 2 ? '<span class="tag green">Pays dividend</span>'
    : f === 1 ? '<span class="tag red">Suspended</span>'
    : f === 0 ? '<span class="tag">No dividend</span>' : '<span class="tag">Not checked yet</span>';
}

/** Autocomplete over the full universe. onPick(entry) */
export function picker(input, list, onPick) {
  let items = [], sel = 0;
  const render = () => {
    if (!input.value.trim()) { list.classList.remove('open'); return; }
    list.innerHTML = items.length
      ? items.map((r, i) => `<div class="res ${i === sel ? 'sel' : ''}" data-i="${i}" role="option"><span class="sym">${esc(r.s)}</span><span class="nm">${esc(r.n)} <span class="muted small">· ${esc(r.x)}${r.t === 'etf' ? ' · ETF' : r.t === 'pref' ? ' · Preferred' : ''}</span></span>${flagTag(r.f)}</div>`).join('')
      : `<div class="res-empty">No US or UK listing matches “${esc(input.value)}”.</div>`;
    list.classList.add('open');
  };
  let seq = 0;
  input.addEventListener('input', async () => {
    const my = ++seq;
    const r = await search(input.value);
    if (my !== seq) return;
    items = r; sel = 0; render();
  });
  input.addEventListener('focus', () => { loadIndex(); if (items.length) render(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
    else if (e.key === 'Enter' && items[sel]) { e.preventDefault(); choose(items[sel]); }
    else if (e.key === 'Escape') { list.classList.remove('open'); input.blur(); }
  });
  list.addEventListener('mousedown', e => {
    const el = e.target.closest('.res'); if (!el) return;
    e.preventDefault(); choose(items[+el.dataset.i]);
  });
  input.addEventListener('blur', () => setTimeout(() => list.classList.remove('open'), 120));
  function choose(r) { list.classList.remove('open'); onPick(r); }
}

/** Add or edit a holding. */
export async function holdingDialog(sym = null, after) {
  await loadIndex();
  const existing = sym ? holdings().find(h => h.s === sym) : null;
  let chosen = sym ? (indexEntry(sym) || { s: sym, n: '' }) : null;
  let rec = sym ? await getStock(sym) : null;
  const cs = () => curSym(rec?.c || (chosen?.s?.endsWith('.L') ? 'GBP' : 'USD'));

  openModal(`
    <h2>${existing ? 'Edit holding' : 'Add a holding'}</h2>
    <p class="muted" style="margin:0">Dividend dates and amounts fill in automatically.</p>
    <div class="form">
      <label class="field pick"><span>Stock</span>
        <input id="hSym" placeholder="Ticker or company, e.g. KO, ULVR, Realty Income" value="${esc(chosen ? chosen.s : '')}" ${existing ? 'disabled' : ''} autocomplete="off">
        <div class="results" id="hRes"></div>
      </label>
      <div id="hInfo" class="small muted"></div>
      <div class="grid g2">
        <label class="field"><span>Shares</span><input id="hSh" type="number" min="0" step="any" value="${existing?.sh ?? ''}" placeholder="100"></label>
        <label class="field"><span>Average cost per share <b id="hCur">(${cs()})</b></span><input id="hCost" type="number" min="0" step="any" value="${existing?.cost ?? ''}" placeholder="optional"></label>
      </div>
      <label class="row" style="justify-content:space-between">
        <span><b style="font-weight:600">Reinvest dividends (DRIP)</b><br><span class="muted small">Buys more shares with each payment in projections.</span></span>
        <span class="switch"><input id="hDrip" type="checkbox" ${(existing ? existing.drip : settings().drip) ? 'checked' : ''}><i></i></span>
      </label>
    </div>
    <div class="actions">
      ${existing ? '<button class="btn danger ghost" id="hDel" style="margin-right:auto">Remove</button>' : ''}
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="hSave">${existing ? 'Save' : 'Add holding'}</button>
    </div>`, (root, close) => {
    const info = $('#hInfo', root);
    const showInfo = () => {
      if (!chosen) { info.textContent = ''; return; }
      if (!rec) { info.innerHTML = `${esc(chosen.n || chosen.s)} — no dividend history found. You can still track it.`; return; }
      info.innerHTML = rec.act
        ? `${esc(rec.n)} · price ${money(rec.p, rec.c)} · pays ${money(rec.ann, rec.c, 3)} a year (${(rec.yl * 100 || 0).toFixed(2)}%)`
        : `${esc(rec.n)} · dividend currently suspended`;
      $('#hCur', root).textContent = `(${cs()})`;
    };
    showInfo();
    if (!existing) {
      picker($('#hSym', root), $('#hRes', root), async r => {
        chosen = r; $('#hSym', root).value = r.s;
        rec = await getStock(r.s); showInfo(); $('#hSh', root).focus();
      });
      if (!sym) setTimeout(() => $('#hSym', root).focus(), 30); else setTimeout(() => $('#hSh', root).focus(), 30);
    }
    $('#hSave', root).onclick = () => {
      if (!chosen) { toast('Pick a stock first'); return; }
      const sh = parseFloat($('#hSh', root).value);
      if (!(sh > 0)) { toast('Enter how many shares you hold'); return; }
      const cost = $('#hCost', root).value === '' ? null : parseFloat($('#hCost', root).value);
      upsertHolding({ s: chosen.s, sh, cost, drip: $('#hDrip', root).checked });
      close(); toast(existing ? 'Holding updated' : `${chosen.s} added`); after?.();
    };
    $('#hDel', root)?.addEventListener('click', () => { removeHolding(sym); close(); toast(`${sym} removed`); after?.(); });
    root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id !== 'hSym') $('#hSave', root).click(); });
  });
}

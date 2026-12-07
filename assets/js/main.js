import { $, $$, esc, fmtDate } from './util.js';
import { loadMeta, loadIndex } from './data.js';
import { state, save, onChange, portfolio, addPortfolio } from './store.js';
import { setFx } from './engine.js';
import { picker, holdingDialog } from './ui.js';
import * as dashboard from './views/dashboard.js';
import * as calendar from './views/calendar.js';
import * as holdingsView from './views/holdings.js';
import * as watchlist from './views/watchlist.js';
import * as explore from './views/explore.js';
import * as stock from './views/stock.js';
import * as projections from './views/projections.js';
import * as settingsView from './views/settings.js';

const routes = { '': dashboard, calendar, holdings: holdingsView, watchlist, explore, projections, settings: settingsView, s: stock };

async function route() {
  const [, name = '', ...rest] = location.hash.replace(/^#/, '').split('/');
  const view = routes[name] || dashboard;
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === name));
  $('#side').classList.remove('open');
  const el = $('#view');
  el.innerHTML = '<div class="skeleton"></div>';
  try { await view.render(el, rest.map(decodeURIComponent)); }
  catch (e) { console.error(e); el.innerHTML = `<div class="card empty"><h3>Something went wrong</h3><p>${esc(e.message)}</p></div>`; }
  if (!rest.length) window.scrollTo(0, 0);
}
export const rerender = () => route();

function renderPortfolioSwitch() {
  const sel = $('#pfSelect');
  sel.innerHTML = state.portfolios.map(p => `<option value="${p.id}" ${p.id === state.active ? 'selected' : ''}>${esc(p.name)}</option>`).join('') + '<option value="__new">+ New portfolio…</option>';
}

async function init() {
  const meta = await loadMeta();
  setFx(meta.fx || {});
  if (meta.demo) {
    const bar = $('#demoBar'); bar.hidden = false;
    bar.textContent = 'Demo data: the first real data update hasn’t run yet. Figures are illustrative until it finishes (see README).';
  } else if (meta.missing) {
    const bar = $('#demoBar'); bar.hidden = false;
    bar.textContent = 'No dividend data found yet: run the “Update dividend data” GitHub Action once (see README).';
  }
  if (meta.updated) $('#dataStamp').innerHTML = `Data updated ${fmtDate(meta.updated.slice(0, 10))}<br>${(meta.payers || 0).toLocaleString()} dividend payers · ${(meta.symbols || 0).toLocaleString()} listings`;

  renderPortfolioSwitch();
  $('#pfSelect').onchange = e => {
    if (e.target.value === '__new') {
      const name = prompt('Name for the new portfolio', 'ISA');
      if (name) addPortfolio(name.trim()); else renderPortfolioSwitch();
    } else { state.active = e.target.value; save(); }
    renderPortfolioSwitch(); route();
  };
  onChange(renderPortfolioSwitch);

  picker($('#q'), $('#results'), r => { $('#q').value = ''; location.hash = `#/s/${encodeURIComponent(r.s)}`; });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('#q').focus(); }
  });
  $('#quickAdd').onclick = () => holdingDialog(null, route);
  $('#menuBtn').onclick = () => $('#side').classList.toggle('open');
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  window.addEventListener('hashchange', route);
  let w = innerWidth;
  window.addEventListener('resize', () => { if (Math.abs(innerWidth - w) > 60) { w = innerWidth; route(); } });
  route();
  loadIndex();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

export function applyTheme() {
  const t = state.settings.theme;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
applyTheme();
init();

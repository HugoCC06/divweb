// Everything the user enters lives in localStorage (no account needed).

const KEY = 'payday.v1';
const listeners = new Set();

const DEFAULTS = {
  settings: {
    base: 'GBP',          // display currency
    net: true,            // show income after withholding tax
    tax: { US: 15, UK: 0 }, // withholding % by where the stock is listed
    drip: false,          // default DRIP for new holdings
    fractional: true,     // DRIP buys fractional shares
    theme: 'auto',
    weekStart: 1,         // Monday
  },
  portfolios: [{ id: 'main', name: 'My portfolio', holdings: [] }],
  active: 'main',
  watchlist: [],
};

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (!raw) return structuredClone(DEFAULTS);
    return {
      ...structuredClone(DEFAULTS), ...raw,
      settings: { ...DEFAULTS.settings, ...raw.settings, tax: { ...DEFAULTS.settings.tax, ...(raw.settings?.tax || {}) } },
    };
  } catch { return structuredClone(DEFAULTS); }
}

export const state = load();

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
  listeners.forEach(fn => fn());
}
export const onChange = fn => listeners.add(fn);

export const settings = () => state.settings;
export function portfolio() {
  return state.portfolios.find(p => p.id === state.active) || state.portfolios[0];
}
export const holdings = () => portfolio().holdings;

export function upsertHolding(h) {
  const list = holdings();
  const i = list.findIndex(x => x.s === h.s);
  if (i >= 0) list[i] = { ...list[i], ...h }; else list.push({ drip: state.settings.drip, cost: null, ...h });
  save();
}
export function removeHolding(s) {
  const p = portfolio(); p.holdings = p.holdings.filter(h => h.s !== s); save();
}
export function toggleWatch(s) {
  const i = state.watchlist.indexOf(s);
  if (i >= 0) state.watchlist.splice(i, 1); else state.watchlist.push(s);
  save();
  return i < 0;
}

export function addPortfolio(name) {
  const id = 'p' + Date.now().toString(36);
  state.portfolios.push({ id, name, holdings: [] });
  state.active = id; save();
}
export function renamePortfolio(name) { portfolio().name = name; save(); }
export function deletePortfolio() {
  if (state.portfolios.length < 2) return false;
  state.portfolios = state.portfolios.filter(p => p.id !== state.active);
  state.active = state.portfolios[0].id; save(); return true;
}

export function exportJSON() { return JSON.stringify({ app: 'payday', version: 1, ...state }, null, 2); }
export function importJSON(text) {
  const js = JSON.parse(text);
  if (!Array.isArray(js.portfolios)) throw new Error('Not a Payday backup');
  Object.assign(state, { portfolios: js.portfolios, active: js.active || js.portfolios[0]?.id, watchlist: js.watchlist || [],
    settings: { ...state.settings, ...(js.settings || {}) } });
  save();
}
export function resetAll() { localStorage.removeItem(KEY); location.reload(); }

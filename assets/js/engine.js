// Dividend maths: schedules, currency, tax, DRIP.
import { addDays, addYears, todayISO, parse } from './util.js';
import { settings } from './store.js';

let FX = { USD: 1, GBP: 1.27, EUR: 1.08 };
export const setFx = fx => { FX = { ...FX, ...fx }; };
export const fx = () => FX;
export const base = () => settings().base;
export function toBase(v, cur, to = base()) { return v * (FX[cur] ?? 1) / (FX[to] ?? 1); }
export function taxRate(rec, force) {
  const s = settings();
  if (!(force ?? s.net)) return 0;
  return (s.tax[rec?.r] ?? 0) / 100;
}

/**
 * Per-share dividend events for one stock between two ISO dates (by ex-date or pay date).
 * Combines history (past), Yahoo-confirmed dates, projections, and extends projections forever.
 */
export function schedule(rec, from, to) {
  if (!rec) return [];
  const out = [];
  const inRange = e => (e.ex >= from && e.ex <= to) || (e.pay >= from && e.pay <= to);
  const lastHist = rec.h.length ? rec.h[rec.h.length - 1][0] : '0000';
  for (const [ex, amt, sp] of rec.h) {
    let pay = addDays(ex, rec.gap || 21), conf = 3;
    if (rec.pend && rec.pend.ex === ex) pay = rec.pend.pay;
    else if (rec.cx === ex && rec.cp) pay = rec.cp;
    else conf = 1;
    const e = { s: rec.s, ex, pay, amt, cur: rec.c, conf, special: !!sp, hist: true };
    if (inRange(e)) out.push(e);
  }
  if (rec.act) {
    const pr = rec.pr.filter(p => p[0] > lastHist);
    for (const [ex, pay, amt, conf] of pr) {
      const e = { s: rec.s, ex, pay, amt, cur: rec.c, conf, special: false, hist: false };
      if (inRange(e)) out.push(e);
    }
    // keep projecting a year at a time past the stored horizon
    if (pr.length && to > pr[pr.length - 1][0]) {
      const tmpl = pr.slice(0, Math.max(1, Math.min(rec.f, pr.length)));
      const lastEx = pr[pr.length - 1][0];
      for (let k = 1; k < 60; k++) {
        let any = false;
        for (const [ex, pay, amt] of tmpl) {
          const e2 = addYears(ex, k);
          if (e2 <= lastEx) { any = true; continue; }
          if (e2 > to) continue;
          any = true;
          const e = { s: rec.s, ex: e2, pay: addYears(pay, k), amt, cur: rec.c, conf: 0, special: false, hist: false };
          if (inRange(e)) out.push(e);
        }
        if (!any) break;
      }
    }
  }
  return out.sort((a, b) => a.ex.localeCompare(b.ex));
}

/**
 * Portfolio events with share counts, tax and (optionally) DRIP compounding applied.
 * Shares held at the ex-date earn the dividend; DRIP buys new shares on the pay date at the current price.
 */
export function portfolioEvents(hs, recs, from, to, { drip = true } = {}) {
  const today = todayISO();
  const s = settings();
  const all = [];
  for (const h of hs) {
    const rec = recs[h.s];
    if (!rec || !h.sh) continue;
    const start = from < today ? from : today; // need events from today to compound properly
    for (const e of schedule(rec, start, to)) all.push({ ...e, h, rec });
  }
  all.sort((a, b) => a.ex.localeCompare(b.ex) || a.s.localeCompare(b.s));

  const shares = Object.fromEntries(hs.map(h => [h.s, +h.sh || 0]));
  const cash = {};
  const pending = []; // DRIP purchases waiting for their pay date
  for (const e of all) {
    for (let i = pending.length - 1; i >= 0; i--) {
      if (pending[i].pay <= e.ex) { shares[pending[i].s] += pending[i].add; pending.splice(i, 1); }
    }
    const rec = e.rec;
    e.shares = e.ex < today ? +e.h.sh : shares[e.s];
    const t = taxRate(rec, true);
    e.grossN = e.amt * e.shares;
    e.netN = e.grossN * (1 - t);
    e.gross = toBase(e.grossN, e.cur);
    e.net = toBase(e.netN, e.cur);
    e.value = s.net ? e.net : e.gross;
    e.drip = false;
    if (drip && e.h.drip && e.pay >= today && rec.p > 0) {
      let add = e.netN / rec.p;
      if (!s.fractional) {
        cash[e.s] = (cash[e.s] || 0) + e.netN;
        add = Math.floor(cash[e.s] / rec.p);
        cash[e.s] -= add * rec.p;
      }
      if (add > 0) { pending.push({ s: e.s, pay: e.pay, add }); e.drip = add; }
    }
  }
  return all.filter(e => (e.ex >= from && e.ex <= to) || (e.pay >= from && e.pay <= to));
}

/** Headline numbers for a set of holdings. */
export function summary(hs, recs) {
  let value = 0, cost = 0, costKnown = 0, annual = 0, annualGross = 0;
  const per = [];
  for (const h of hs) {
    const rec = recs[h.s];
    const sh = +h.sh || 0;
    const price = rec?.p ?? null;
    const v = price != null ? toBase(price * sh, rec.c) : 0;
    const cur = rec?.c || 'USD';
    const c = h.cost != null && h.cost !== '' ? toBase(+h.cost * sh, cur) : null;
    const g = rec ? toBase((rec.ann || 0) * sh, cur) : 0;
    const n = g * (1 - taxRate(rec, true));
    const inc = settings().net ? n : g;
    value += v; annual += inc; annualGross += g;
    if (c != null) { cost += c; costKnown += inc; }
    per.push({ h, rec, value: v, cost: c, income: inc, yoc: c ? inc / c : null, yld: v ? inc / v : null });
  }
  return { value, cost, annual, annualGross, monthly: annual / 12, yld: value ? annual / value : 0, yoc: cost ? costKnown / cost : null, per };
}

/**
 * Long-term projection (monthly steps). Returns yearly rows for DRIP and no-DRIP scenarios.
 * opts: years, priceGrowth, divGrowth (null = each stock's own 5y growth, capped), contrib (monthly, base ccy), mode ('holding'|'all'|'none')
 */
export function project(hs, recs, opts) {
  const { years = 20, priceGrowth = 0.04, divGrowth = null, contrib = 0, mode = 'holding' } = opts;
  const today = parse(todayISO());
  const startMonth = today.getMonth() + 1; // projections start next month
  const pos = [];
  for (const h of hs) {
    const rec = recs[h.s];
    if (!rec || !(+h.sh) || !(rec.p > 0)) continue;
    const tmpl = new Array(12).fill(0);
    if (rec.act) {
      const firstYear = rec.pr.slice(0, Math.max(1, rec.f));
      for (const [, pay, amt] of firstYear) tmpl[parse(pay).getMonth()] += toBase(amt, rec.c);
    }
    let g = divGrowth;
    if (g == null) g = rec.g5 != null ? Math.max(-0.05, Math.min(0.12, rec.g5)) : 0.03;
    pos.push({ s: h.s, sh: +h.sh, p0: toBase(rec.p, rec.c), tmpl, g, tax: taxRate(rec), drip: mode === 'all' || (mode === 'holding' && h.drip) });
  }
  const total0 = pos.reduce((a, p) => a + p.sh * p.p0, 0);
  pos.forEach(p => { p.w = total0 ? (p.sh * p.p0) / total0 : 1 / pos.length; });

  function run(useDrip) {
    const sh = pos.map(p => p.sh);
    const rows = [];
    let cum = 0, contributed = 0, cash = 0;
    for (let y = 0; y < years; y++) {
      let income = 0;
      for (let mm = 0; mm < 12; mm++) {
        const m = y * 12 + mm;
        const month = (startMonth + m) % 12;
        pos.forEach((p, i) => {
          const price = p.p0 * Math.pow(1 + priceGrowth, (m + 1) / 12);
          const dps = p.tmpl[month] * Math.pow(1 + p.g, y);
          const inc = sh[i] * dps * (1 - p.tax);
          income += inc;
          if (useDrip && p.drip) sh[i] += inc / price; else cash += inc;
          if (contrib) sh[i] += (contrib * p.w) / price;
        });
        contributed += contrib;
      }
      cum += income;
      const value = pos.reduce((a, p, i) => a + sh[i] * p.p0 * Math.pow(1 + priceGrowth, (y + 1)), 0);
      rows.push({ year: today.getFullYear() + y + 1, income, value: value + cash, cum, contributed, cash, monthly: income / 12 });
    }
    return rows;
  }
  return { drip: run(true), plain: run(false), positions: pos, start: total0 };
}

/** iCalendar file for importing into Google Calendar / Apple Calendar / Outlook. */
export function toICS(events, label = 'Payday') {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const d = s => s.replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${label}//Dividend Calendar//EN`, 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${label} dividends`];
  for (const e of events) {
    for (const [kind, date] of [['Ex-dividend', e.ex], ['Payment', e.pay]]) {
      const amount = e.value != null ? ` — ${e.value.toFixed(2)} ${base()}` : '';
      lines.push('BEGIN:VEVENT', `UID:${e.s}-${kind[0]}-${date}@payday`, `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${d(date)}`, `DTEND;VALUE=DATE:${d(addDays(date, 1))}`,
        `SUMMARY:${e.s} ${kind.toLowerCase()}${kind === 'Payment' ? amount : ''}`,
        `DESCRIPTION:${e.s} ${kind} date. ${e.amt.toFixed(4)} ${e.cur} per share${e.conf ? ' (confirmed)' : ' (estimated)'}.`,
        'TRANSP:TRANSPARENT', 'END:VEVENT');
    }
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

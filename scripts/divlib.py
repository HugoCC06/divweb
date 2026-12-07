"""
Dividend analysis shared by the updater and the tests.

Takes a raw dividend history (ex-date, amount per share) and works out:
  - payment frequency, special dividends, whether the dividend is still active
  - forward annual dividend, yield, 1/5/10-year growth, years of consecutive increases
  - a projected schedule of ex-dates / pay dates / amounts for the next ~13 months,
    with any dates Yahoo has confirmed slotted in.
"""
from __future__ import annotations

import datetime as dt
from statistics import median

DAY = dt.timedelta(days=1)

# Typical gap between ex-date and payment date when we haven't observed one yet.
DEFAULT_GAP = {"US": 18, "UK": 28}


def d(s: str) -> dt.date:
    return dt.date.fromisoformat(s)


def iso(x: dt.date) -> str:
    return x.isoformat()


def add_years(x: dt.date, n: int = 1) -> dt.date:
    try:
        return x.replace(year=x.year + n)
    except ValueError:  # 29 Feb
        return x.replace(year=x.year + n, day=28)


def freq_from_interval(days: float) -> int:
    if days < 12:
        return 52
    if days < 45:
        return 12
    if days < 135:
        return 4
    if days < 270:
        return 2
    return 1


def infer_frequency(hist: list[tuple[dt.date, float]], today: dt.date) -> int:
    """Payments per year, from how many were paid in the last two years (robust to uneven
    interim/final gaps), falling back to the median gap for young histories."""
    last = hist[-1][0]
    n2 = len({x for x, _ in hist if x > last - 730 * DAY})
    gaps = [(b[0] - a[0]).days for a, b in zip(hist[-9:], hist[-8:]) if (b[0] - a[0]).days > 3]
    by_gap = freq_from_interval(median(gaps)) if gaps else 1
    if hist[0][0] > last - 700 * DAY:  # less than two years of history
        return by_gap
    per_year = n2 / 2
    best = min((1, 2, 4, 12, 52), key=lambda f: abs(per_year - f) / f)
    return best


def mark_specials(hist, freq):
    """True where a payment is an off-schedule extra (special / supplemental)."""
    period = 365.25 / freq
    out = []
    n = len(hist)
    for i, (date, amt) in enumerate(hist):
        window = [a for (dd, a) in hist if abs((dd - date).days) <= 800 and dd != date]
        med = median(window) if window else amt
        close_prev = i > 0 and (date - hist[i - 1][0]).days < 0.4 * period
        close_next = i < n - 1 and (hist[i + 1][0] - date).days < 0.4 * period
        differs = med > 0 and abs(amt - med) / med > 0.2
        squeezed = freq <= 12 and (close_prev or close_next) and differs
        # of a close pair, only the one further from the typical amount is the special
        if squeezed:
            nb = hist[i - 1][1] if close_prev else hist[i + 1][1]
            squeezed = abs(amt - med) >= abs(nb - med)
        out.append(bool(squeezed))
    return out


def ttm(regular, end: dt.date) -> float:
    start = end - 365 * DAY
    return sum(a for (x, a) in regular if start < x <= end)


def cagr(new: float, old: float, years: float):
    if old <= 0 or new <= 0:
        return None
    return round((new / old) ** (1 / years) - 1, 4)


def increase_streak(regular, today: dt.date):
    """Consecutive complete calendar years where the total regular dividend rose."""
    if not regular:
        return 0, 0
    totals: dict[int, float] = {}
    for x, a in regular:
        totals[x.year] = totals.get(x.year, 0) + a
    last_full = today.year - 1
    years = sorted(y for y in totals if y <= last_full)
    if not years:
        return 0, 0
    # years paying = run of consecutive years with a payment, ending last_full
    paying = 0
    y = last_full
    while y in totals:
        paying += 1
        y -= 1
    streak = 0
    y = last_full
    while y in totals and (y - 1) in totals and totals[y] > totals[y - 1] * 1.001:
        streak += 1
        y -= 1
    return streak, paying


def analyse(
    hist_raw: list[tuple[str, float]],
    today: dt.date,
    region: str = "US",
    price: float | None = None,
    confirmed_ex: str | None = None,
    confirmed_pay: str | None = None,
    known_gap: int | None = None,
) -> dict:
    """Build the per-stock dividend record. Returns {} if the stock has never paid."""
    hist = sorted({(d(x) if isinstance(x, str) else x): float(a) for x, a in hist_raw if a and a > 0}.items())
    if not hist:
        return {}

    freq = infer_frequency(hist, today)
    specials = mark_specials(hist, freq)
    regular = [h for h, s in zip(hist, specials) if not s]
    if not regular:
        regular = hist
    period = 365.25 / freq
    last_ex, last_amt = regular[-1]

    # Gap between ex-date and pay date
    gap = known_gap if known_gap is not None and 0 <= known_gap <= 75 else None
    cex = d(confirmed_ex) if confirmed_ex else None
    cpay = d(confirmed_pay) if confirmed_pay else None
    if cex and cpay and not (0 <= (cpay - cex).days <= 75):
        cpay = None  # Yahoo sometimes pairs a new ex-date with a stale pay date
    if cex and cpay and 0 <= (cpay - cex).days <= 120:
        gap = (cpay - cex).days
    if gap is None:
        gap = DEFAULT_GAP.get(region, 21)

    last_any = hist[-1][0]
    active = (today - max(last_ex, last_any)).days <= period * 1.6 + 30
    recent = [a for (x, a) in regular if x > last_ex - dt.timedelta(days=365 - period / 2)]
    variable = freq >= 4 and len(recent) >= 3 and (max(recent) / max(min(recent), 1e-9)) > 1.6
    if variable:
        last_amt = sum(recent) / len(recent)

    # ---- projection -------------------------------------------------------
    proj: list[dict] = []
    if active:
        # the last year's worth of regular payments is the template
        template = [h for h in regular if h[0] > last_ex - dt.timedelta(days=365 - period / 2)]
        horizon = today + 400 * DAY
        for (x, a) in template:
            amt = last_amt if freq >= 4 else a
            nx = add_years(x)
            k = 1
            while nx <= horizon:
                if nx > last_ex:
                    proj.append({"ex": nx, "amt": amt, "c": 0})
                k += 1
                nx = add_years(x, k)
        proj.sort(key=lambda r: r["ex"])

        # slot in a confirmed upcoming ex-date (if it isn't already in the history)
        if cex and cex > last_ex:
            if proj:
                j = min(range(len(proj)), key=lambda i: abs((proj[i]["ex"] - cex).days))
                if abs((proj[j]["ex"] - cex).days) <= period * 0.6:
                    proj[j]["ex"] = cex
                    proj[j]["c"] = 1
                else:
                    proj.append({"ex": cex, "amt": last_amt if freq >= 4 else proj[j]["amt"], "c": 1})
            else:
                proj.append({"ex": cex, "amt": last_amt, "c": 1})
            proj.sort(key=lambda r: r["ex"])

        for r in proj:
            if r["c"] and cpay and cex and r["ex"] == cex and cpay >= cex:
                r["pay"] = cpay
                r["c"] = 3  # 1 = ex confirmed, 2 = pay confirmed
            else:
                r["pay"] = r["ex"] + gap * DAY

    # Last confirmed payment date that is still in the future but whose ex-date already passed
    pending = None
    if cpay and cex and cex <= last_ex + 3 * DAY and cex == last_ex and cpay >= today:
        pending = {"ex": iso(cex), "pay": iso(cpay), "amt": round(last_amt, 6)}

    # ---- stats ------------------------------------------------------------
    annual = sum(r["amt"] for r in proj[:freq]) if len(proj) >= freq else ttm(regular, last_ex)
    if freq >= 4:
        annual = last_amt * freq if active else 0.0
    if not active:
        annual = 0.0
    now_ttm = ttm(regular, last_ex)
    g = {}
    for yrs in (1, 5, 10):
        old = ttm(regular, last_ex - dt.timedelta(days=round(365.25 * yrs)))
        g[yrs] = cagr(now_ttm, old, yrs)
    streak, paying = increase_streak(regular, today)

    cutoff = today - dt.timedelta(days=365 * 15)
    rec = {
        "f": freq,
        "act": active,
        "ann": round(annual, 6),
        "g1": g[1],
        "g5": g[5],
        "g10": g[10],
        "stk": streak,
        "yrs": paying,
        "gap": gap,
        "last": [iso(last_ex), round(last_amt, 6)],
        "h": [[iso(x), round(a, 6)] + ([1] if s else []) for (x, a), s in zip(hist, specials) if x >= cutoff],
        "pr": [[iso(r["ex"]), iso(r["pay"]), round(r["amt"], 6), r["c"]] for r in proj],
    }
    if pending:
        rec["pend"] = pending
    if price:
        rec["p"] = round(price, 4)
        rec["yl"] = round(annual / price, 5) if price > 0 else None
    return rec

"""
Generates DEMO data (clearly flagged in the UI) so the site can be previewed before the first
real data update has run. It drives the real updater with simulated Yahoo responses, so it also
works as an end-to-end test of the pipeline.

    python scripts/make_demo_data.py

The first real run of update_data.py detects demo data and replaces all of it.
"""
from __future__ import annotations

import datetime as dt
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import update_data as ud  # noqa: E402

TODAY = dt.date.today()

# symbol, name, exchange, type, region, currency, price, freq, latest amount, yearly growth,
# month of first payment, ex->pay gap, years paid, special (month, amount) or None
DEMO = [
    ("KO", "Coca-Cola Co", "NYSE", "stock", "US", "USD", 70.1, 4, 0.53, 0.05, 3, 15, 60, None),
    ("JNJ", "Johnson & Johnson", "NYSE", "stock", "US", "USD", 158.0, 4, 1.30, 0.05, 2, 17, 60, None),
    ("PG", "Procter & Gamble Co", "NYSE", "stock", "US", "USD", 165.0, 4, 1.06, 0.05, 1, 25, 60, None),
    ("PEP", "PepsiCo Inc", "NASDAQ", "stock", "US", "USD", 150.0, 4, 1.42, 0.06, 3, 30, 50, None),
    ("MSFT", "Microsoft Corp", "NASDAQ", "stock", "US", "USD", 430.0, 4, 0.91, 0.10, 2, 25, 20, None),
    ("AAPL", "Apple Inc", "NASDAQ", "stock", "US", "USD", 235.0, 4, 0.26, 0.04, 2, 4, 12, None),
    ("O", "Realty Income Corp", "NYSE", "stock", "US", "USD", 57.0, 12, 0.269, 0.03, 1, 15, 30, None),
    ("MAIN", "Main Street Capital Corp", "NYSE", "stock", "US", "USD", 58.0, 12, 0.255, 0.05, 1, 15, 15, (6, 0.30)),
    ("XOM", "Exxon Mobil Corp", "NYSE", "stock", "US", "USD", 112.0, 4, 0.99, 0.03, 2, 25, 40, None),
    ("ABBV", "AbbVie Inc", "NYSE", "stock", "US", "USD", 190.0, 4, 1.64, 0.06, 1, 30, 12, None),
    ("VZ", "Verizon Communications Inc", "NYSE", "stock", "US", "USD", 41.0, 4, 0.69, 0.02, 1, 25, 20, None),
    ("COST", "Costco Wholesale Corp", "NASDAQ", "stock", "US", "USD", 900.0, 4, 1.30, 0.12, 2, 14, 20, (12, 15.0)),
    ("SCHD", "Schwab US Dividend Equity ETF", "NYSE Arca", "etf", "US", "USD", 27.5, 4, 0.26, 0.08, 3, 5, 12, None),
    ("JPM", "JPMorgan Chase & Co", "NYSE", "stock", "US", "USD", 245.0, 4, 1.40, 0.10, 1, 25, 25, None),
    ("ULVR.L", "Unilever", "LSE", "stock", "UK", "GBp", 4500.0, 4, 39.0, 0.03, 2, 35, 25, None),
    ("BP.L", "BP", "LSE", "stock", "UK", "GBp", 390.0, 4, 6.3, 0.10, 2, 40, 20, None),
    ("SHEL.L", "Shell", "LSE", "stock", "UK", "GBp", 2600.0, 4, 28.0, 0.04, 2, 35, 15, None),
    ("LGEN.L", "Legal & General Group", "LSE", "stock", "UK", "GBp", 235.0, 2, 5.6, 0.05, 4, 50, 15, None),
    ("TSCO.L", "Tesco", "LSE", "stock", "UK", "GBp", 380.0, 2, 4.6, 0.08, 5, 40, 12, None),
    ("NG.L", "National Grid", "LSE", "stock", "UK", "GBp", 1000.0, 2, 16.0, 0.03, 6, 45, 25, None),
    ("BATS.L", "British American Tobacco", "LSE", "stock", "UK", "GBp", 3000.0, 4, 60.0, 0.02, 3, 40, 25, None),
    ("GSK.L", "GSK", "LSE", "stock", "UK", "GBp", 1450.0, 4, 16.0, 0.03, 2, 40, 25, None),
    ("TSLA", "Tesla Inc", "NASDAQ", "stock", "US", "USD", 340.0, 0, 0, 0, 0, 0, 0, None),
    ("AMZN", "Amazon.com Inc", "NASDAQ", "stock", "US", "USD", 220.0, 0, 0, 0, 0, 0, 0, None),
]
# UK semi-annual payers: interim is smaller than final
INTERIM_SHARE = 0.36


def history(freq, amount, growth, first_month, years, special):
    if not freq:
        return []
    out = []
    step = 12 // freq
    start_year = TODAY.year - years
    for y in range(start_year, TODAY.year + 1):
        factor = (1 + growth) ** (y - TODAY.year)
        for k in range(freq):
            m = (first_month - 1 + k * step) % 12 + 1
            day = 10 + (y + m) % 15
            date = dt.date(y, m, day)
            if date >= TODAY - dt.timedelta(days=3):
                continue
            amt = amount * factor
            if freq == 2:  # final (bigger) then interim (smaller)
                amt = amount * 2 * factor * ((1 - INTERIM_SHARE) if k == 0 else INTERIM_SHARE)
            out.append((date.isoformat(), round(amt, 4)))
        if special and dt.date(y, special[0], 20) < TODAY:
            out.append((dt.date(y, special[0], 20).isoformat(), round(special[1] * (1 + growth) ** (y - TODAY.year), 4)))
    return out


def main():
    universe = [{"s": s, "y": s, "n": n, "x": x, "t": t, "r": r} for (s, n, x, t, r, *_) in DEMO]
    by = {row[0]: row for row in DEMO}

    def fake_chart(y):
        row = by.get(y)
        if not row:
            return None
        (_, n, _, _, _, cur, price, freq, amt, g, m, _, yrs, sp) = row
        return {"price": price, "currency": cur, "name": n, "divs": history(freq, amt, g, m, yrs, sp)}

    def fake_calendar(y):
        row = by[y]
        hist = fake_chart(y)["divs"]
        nxt = sorted(dt.date.fromisoformat(d_).replace(year=dt.date.fromisoformat(d_).year + 1) for d_, _ in hist[-6:])
        nxt = [e for e in nxt if e > TODAY]
        if not nxt or (nxt[0] - TODAY).days > 45:  # only "announced" if it is close
            return (None, None)
        e = nxt[0]
        return (e.isoformat(), (e + dt.timedelta(days=row[11])).isoformat())

    sectors = {"KO": "Consumer Defensive", "JNJ": "Healthcare", "PG": "Consumer Defensive", "PEP": "Consumer Defensive",
               "MSFT": "Technology", "AAPL": "Technology", "O": "Real Estate", "MAIN": "Financial Services", "XOM": "Energy",
               "ABBV": "Healthcare", "VZ": "Communication Services", "COST": "Consumer Defensive", "SCHD": "ETF",
               "JPM": "Financial Services", "ULVR.L": "Consumer Defensive", "BP.L": "Energy", "SHEL.L": "Energy",
               "LGEN.L": "Financial Services", "TSCO.L": "Consumer Defensive", "NG.L": "Utilities", "BATS.L": "Consumer Defensive",
               "GSK.L": "Healthcare"}

    ud.fetch_chart = fake_chart
    ud.fetch_calendar = fake_calendar
    ud.fetch_sector = lambda y: sectors.get(y)
    ud.fetch_prices = lambda ys: {}
    ud.fetch_fx = lambda: {"USD": 1.0, "GBP": 1.27, "EUR": 1.08}

    ud.DATA.mkdir(exist_ok=True)
    (ud.DATA / "universe.json").write_text(json.dumps(universe))
    (ud.DATA / "meta.json").write_text(json.dumps({"demo": True}))
    for f in ud.STOCKS.glob("*.json"):
        f.unlink()
    sys.argv = [sys.argv[0], "--full"]
    ud.main()
    meta = json.loads((ud.DATA / "meta.json").read_text())
    meta["demo"] = True
    (ud.DATA / "meta.json").write_text(json.dumps(meta))
    print("demo data written (flagged as demo)")


if __name__ == "__main__":
    main()

"""
Daily dividend data updater. Runs in GitHub Actions (free) and writes static JSON into data/.

    python scripts/update_data.py            # normal daily run (1/7 of the universe + anything with a dividend soon)
    python scripts/update_data.py --full     # refresh every symbol (first run; takes 30-60 min)
    python scripts/update_data.py --limit 50 # quick test run

Data source: Yahoo Finance public chart endpoint (dividend history, price, currency) and
yfinance (confirmed upcoming ex-dividend / payment dates, sector). No API keys needed.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import random
import sys
import threading
import time
import zlib
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from divlib import analyse  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
STOCKS = DATA / "stocks"
UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
    "Accept": "application/json",
}
CHART = "https://query2.finance.yahoo.com/v8/finance/chart/{sym}"
SPARK = "https://query1.finance.yahoo.com/v7/finance/spark"

THREADS = 6
MAX_NEW_PER_RUN = 4000      # never-checked symbols handled per normal run
MAX_CALENDAR_PER_RUN = 1500  # confirmed-date lookups per run
MAX_PROFILE_PER_RUN = 1500   # sector lookups per run (filled in gradually)
SCHEMA = 4                   # bump to force a full refresh after a logic change

_local = threading.local()
_backoff_until = 0.0


def session() -> requests.Session:
    s = getattr(_local, "s", None)
    if s is None:
        s = requests.Session()
        s.headers.update(UA)
        _local.s = s
    return s


def get_json(url: str, params: dict | None = None, tries: int = 4):
    global _backoff_until
    for attempt in range(tries):
        wait = _backoff_until - time.time()
        if wait > 0:
            time.sleep(wait)
        try:
            r = session().get(url, params=params, timeout=20)
            if r.status_code == 429:
                _backoff_until = time.time() + 20 * (attempt + 1)
                continue
            if r.status_code == 404:
                return None
            r.raise_for_status()
            return r.json()
        except (requests.RequestException, ValueError):
            time.sleep(1.5 * (attempt + 1) + random.random())
    return None


# ---------------------------------------------------------------- fetchers (swappable in tests)

WINDOW_YEARS = 12  # Yahoo returns at most ~169 dividend events per request (oldest first), so page by window


def _chart_window(ysym: str, start: int, end: int):
    js = get_json(CHART.format(sym=ysym), {"period1": start, "period2": end, "interval": "1wk", "events": "div"})
    try:
        res = js["chart"]["result"][0]
    except (TypeError, KeyError, IndexError):
        return None, []
    divs = []
    for ev in (res.get("events") or {}).get("dividends", {}).values():
        try:
            divs.append((dt.datetime.fromtimestamp(int(ev["date"]), dt.timezone.utc).date().isoformat(), float(ev["amount"])))
        except (KeyError, TypeError, ValueError):
            pass
    return res.get("meta", {}), divs


def fetch_chart(ysym: str) -> dict | None:
    """Full dividend history + latest price + currency, fetched newest window first."""
    now = int(time.time()) + 86400
    span = int(WINDOW_YEARS * 365.25 * 86400)
    meta, divs = _chart_window(ysym, now - span, now)
    if meta is None:
        return None
    end = now - span
    first_trade = meta.get("firstTradeDate") or 0
    # keep paging back while the window was full of dividends (long-history payers), up to 1960
    while divs and end > max(first_trade, -315619200) and min(d for d, _ in divs) < dt.date.fromtimestamp(end + 400 * 86400).isoformat():
        _, older = _chart_window(ysym, end - span, end)
        if not older:
            break
        divs += older
        end -= span
    return {
        "price": meta.get("regularMarketPrice"),
        "currency": meta.get("currency"),
        "name": meta.get("longName") or meta.get("shortName"),
        "divs": sorted(set(divs)),
    }


_crumb_lock = threading.Lock()
_crumb: dict = {}


def _yahoo_auth(reset: bool = False):
    """Cookie + crumb needed by Yahoo's quoteSummary endpoint (shared by all threads)."""
    with _crumb_lock:
        if reset:
            _crumb.clear()
        if not _crumb:
            s = requests.Session()
            s.headers["User-Agent"] = UA["User-Agent"]
            try:
                s.get("https://fc.yahoo.com", timeout=20)
            except requests.RequestException:
                pass
            r = s.get("https://query1.finance.yahoo.com/v1/test/getcrumb", timeout=20)
            crumb = r.text.strip()
            if r.status_code != 200 or not crumb or "<" in crumb:
                raise RuntimeError(f"no crumb ({r.status_code})")
            _crumb.update(session=s, crumb=crumb)
        return _crumb["session"], _crumb["crumb"]


def fetch_summary(ysym: str) -> tuple[str | None, str | None, str | None]:
    """Announced ex-dividend date, payment date and sector."""
    for attempt in range(3):
        try:
            s, crumb = _yahoo_auth(reset=attempt > 0)
            r = s.get(f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{ysym}",
                      params={"modules": "calendarEvents,assetProfile", "crumb": crumb}, timeout=20)
            if r.status_code == 401:
                continue
            if r.status_code == 429:
                time.sleep(15 * (attempt + 1))
                continue
            if r.status_code == 404:
                return (None, None, None)
            res = r.json()["quoteSummary"]["result"][0]
            cal = res.get("calendarEvents") or {}

            def day(k):
                v = (cal.get(k) or {}).get("raw")
                return dt.datetime.fromtimestamp(int(v), dt.timezone.utc).date().isoformat() if v else None

            return (day("exDividendDate"), day("dividendDate"), (res.get("assetProfile") or {}).get("sector"))
        except Exception:  # noqa: BLE001
            time.sleep(2 + attempt * 3)
    return (None, None, None)


def fetch_calendar(ysym: str) -> tuple[str | None, str | None]:
    ex, pay, _ = fetch_summary(ysym)
    return (ex, pay)


def fetch_sector(ysym: str) -> str | None:
    return fetch_summary(ysym)[2]


def fetch_prices(ysyms: list[str]) -> dict[str, float]:
    """Batch latest prices (20 symbols per request)."""
    out: dict[str, float] = {}
    for i in range(0, len(ysyms), 20):
        chunk = ysyms[i : i + 20]
        js = get_json(SPARK, {"symbols": ",".join(chunk), "range": "1d", "interval": "1d"})
        if not js:
            continue
        try:
            if "spark" in js:
                for r in js["spark"]["result"]:
                    m = r["response"][0]["meta"]
                    if m.get("regularMarketPrice"):
                        out[r["symbol"]] = float(m["regularMarketPrice"])
            else:
                for sym, r in js.items():
                    closes = [c for c in (r.get("close") or []) if c]
                    if closes:
                        out[sym] = float(closes[-1])
        except (KeyError, IndexError, TypeError, ValueError):
            continue
    return out


def fetch_fx() -> dict[str, float]:
    """USD value of one unit of each currency."""
    fx = {"USD": 1.0}
    for cur, pair in (("GBP", "GBPUSD=X"), ("EUR", "EURUSD=X")):
        c = fetch_chart(pair)
        if c and c.get("price"):
            fx[cur] = round(float(c["price"]), 5)
    return fx


# ---------------------------------------------------------------- storage

def shard_of(sym: str) -> str:
    ch = sym[0].upper()
    return ch if "A" <= ch <= "Z" else "0"


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return default


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def load_records() -> dict[str, dict]:
    recs: dict[str, dict] = {}
    for f in STOCKS.glob("*.json"):
        recs.update(load_json(f, {}))
    return recs


# ---------------------------------------------------------------- main logic

def next_ex(rec: dict, today: dt.date):
    for ex, *_ in rec.get("pr", []):
        if ex >= today.isoformat():
            return dt.date.fromisoformat(ex)
    return None


def is_hot(rec: dict, today: dt.date) -> bool:
    if not rec or not rec.get("act"):
        return False
    if rec.get("pend"):
        return True
    for ex, pay, *_ in rec.get("pr", []):
        e = dt.date.fromisoformat(ex)
        if today - dt.timedelta(days=10) <= e <= today + dt.timedelta(days=30):
            return True
    return False


def build_record(u: dict, chart: dict, prev: dict, today: dt.date, cal=None, sector=None) -> dict:
    cx, cp = cal if cal else (prev.get("cx"), prev.get("cp"))
    rec = analyse(
        chart["divs"], today, region=u["r"], price=chart.get("price"),
        confirmed_ex=cx, confirmed_pay=cp, known_gap=prev.get("gap") if prev.get("gapObs") else None,
    )
    if not rec:
        return {}
    rec.update({"n": u["n"] or chart.get("name") or u["s"], "x": u["x"], "t": u["t"], "r": u["r"], "c": chart.get("currency") or ("GBp" if u["r"] == "UK" else "USD")})
    if cx:
        rec["cx"] = cx
    if cp:
        rec["cp"] = cp
    if cx and cp:
        rec["gapObs"] = 1
    elif prev.get("gapObs"):
        rec["gapObs"] = 1
    rec["sec"] = sector or prev.get("sec")
    if not rec["sec"]:
        rec.pop("sec")
    rec["u"] = today.isoformat()
    return rec


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--full", action="store_true")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()

    today = dt.date.today()
    universe = load_json(DATA / "universe.json", [])
    if not universe:
        sys.exit("data/universe.json is missing - run scripts/build_universe.py first")
    meta_prev = load_json(DATA / "meta.json", {})
    recs = {} if meta_prev.get("demo") else load_records()
    state: dict[str, str] = {} if meta_prev.get("demo") else load_json(DATA / "state.json", {})
    if meta_prev.get("schema") != SCHEMA:
        args.full = True
        print(f"data schema changed -> full refresh", flush=True)

    # ---- choose what to refresh
    slot = today.toordinal() % 7
    todo: list[dict] = []
    new = 0
    for u in universe:
        s = u["s"]
        if args.full:
            todo.append(u)
        elif s not in state:
            if new < MAX_NEW_PER_RUN:
                todo.append(u)
                new += 1
        elif zlib.crc32(s.encode()) % 7 == slot or is_hot(recs.get(s, {}), today):
            todo.append(u)
    if args.limit:
        todo = todo[: args.limit]
    print(f"{today}: refreshing {len(todo)} of {len(universe)} symbols", flush=True)

    # ---- dividend history
    fetched: dict[str, dict] = {}
    t0 = time.time()
    with ThreadPoolExecutor(THREADS) as pool:
        futs = {pool.submit(fetch_chart, u["y"]): u for u in todo}
        for i, f in enumerate(as_completed(futs), 1):
            u = futs[f]
            c = f.result()
            if c is not None:
                fetched[u["s"]] = c
                state[u["s"]] = today.isoformat()
            if i % 500 == 0:
                print(f"  {i}/{len(todo)}  ({time.time() - t0:.0f}s)", flush=True)

    by_sym = {u["s"]: u for u in universe}
    for s, c in fetched.items():
        r = build_record(by_sym[s], c, recs.get(s, {}), today)
        if r:
            recs[s] = r
        else:
            recs.pop(s, None)

    # ---- confirmed dates for anything with a dividend in the next ~60 days
    soon = [
        s for s, r in recs.items()
        if r.get("act") and (s in fetched or is_hot(r, today))
        and ((ne := next_ex(r, today)) is None or ne <= today + dt.timedelta(days=60) or r.get("pend"))
    ][:MAX_CALENDAR_PER_RUN]
    print(f"confirming dates for {len(soon)} payers", flush=True)
    with ThreadPoolExecutor(THREADS) as pool:
        futs = {pool.submit(fetch_summary, by_sym[s]["y"]): s for s in soon if s in by_sym}
        cals = {futs[f]: f.result() for f in as_completed(futs)}
    ok = sum(1 for v in cals.values() if v != (None, None, None))
    print(f"  got confirmed data for {ok} of {len(cals)}", flush=True)
    for s, (cx, cp, sec) in cals.items():
        if sec:
            recs[s]["sec"] = sec
        cal = (cx, cp)
        if cal == (None, None):
            continue
        c = fetched.get(s) or {"divs": [(h[0], h[1]) for h in recs[s]["h"]], "price": recs[s].get("p"), "currency": recs[s].get("c")}
        r = build_record(by_sym[s], c, recs[s], today, cal=cal)
        if r:
            if s not in fetched:  # history was truncated to 15y; keep long-run stats from the last full fetch
                for k in ("stk", "yrs", "g10"):
                    if k in recs[s]:
                        r[k] = recs[s][k]
            recs[s] = r

    # ---- sectors, filled in gradually
    missing = [s for s, r in recs.items() if r.get("act") and not r.get("sec") and s in by_sym][:MAX_PROFILE_PER_RUN]
    with ThreadPoolExecutor(THREADS) as pool:
        futs = {pool.submit(fetch_sector, by_sym[s]["y"]): s for s in missing}
        for f in as_completed(futs):
            sec = f.result()
            if sec:
                recs[futs[f]]["sec"] = sec

    # ---- fresh prices for every active payer not fetched today
    stale = [s for s, r in recs.items() if r.get("act") and s not in fetched and s in by_sym]
    prices = fetch_prices([by_sym[s]["y"] for s in stale])
    y2s = {by_sym[s]["y"]: s for s in stale}
    for y, p in prices.items():
        s = y2s.get(y)
        if s and p > 0:
            recs[s]["p"] = round(p, 4)
            recs[s]["yl"] = round(recs[s]["ann"] / p, 5) if recs[s].get("ann") else 0
    print(f"prices refreshed for {len(prices)} payers", flush=True)

    # ---- write output
    live = set(by_sym)
    recs = {s: r for s, r in recs.items() if s in live}
    shards: dict[str, dict] = {}
    for s, r in recs.items():
        shards.setdefault(shard_of(s), {})[s] = r
    for f in STOCKS.glob("*.json"):
        if f.stem not in shards:
            f.unlink()
    for k, v in shards.items():
        write_json(STOCKS / f"{k}.json", dict(sorted(v.items())))

    rows = []
    for u in universe:
        r = recs.get(u["s"])
        flag = 2 if r and r.get("act") else 1 if r else (0 if u["s"] in state else -1)
        rows.append([u["s"], u["n"], u["x"], u["t"], flag])
    write_json(DATA / "index.json", {"rows": rows})

    lo, hi = (today - dt.timedelta(days=7)).isoformat(), (today + dt.timedelta(days=120)).isoformat()
    upcoming = []
    for s, r in recs.items():
        if not r.get("act"):
            continue
        if r.get("pend"):
            pe = r["pend"]
            upcoming.append([s, pe["ex"], pe["pay"], pe["amt"], r["c"], 3])
        for ex, pay, amt, c in r.get("pr", []):
            if lo <= ex <= hi or lo <= pay <= hi:
                upcoming.append([s, ex, pay, amt, r["c"], c])
    upcoming.sort(key=lambda x: (x[1], x[0]))
    write_json(DATA / "upcoming.json", upcoming)

    # compact summary of every active payer for the Explore / screener page
    screener = []
    for s, r in sorted(recs.items()):
        if not r.get("act"):
            continue
        ne = next_ex(r, today)
        screener.append([s, r["n"], r["r"], r["t"], r.get("sec") or "", r["c"], r.get("p"), r.get("ann"), r.get("yl"),
                         r["f"], r.get("stk", 0), r.get("g5"), ne.isoformat() if ne else None])
    write_json(DATA / "screener.json", screener)

    write_json(DATA / "state.json", state)
    payers = sum(1 for r in recs.values() if r.get("act"))
    meta = {
        "updated": dt.datetime.now(dt.timezone.utc).replace(microsecond=0, tzinfo=None).isoformat() + "Z",
        "fx": {**{"USD": 1, "GBP": 1.27, "EUR": 1.08}, **(meta_prev.get("fx") or {}), **fetch_fx()},
        "symbols": len(universe),
        "payers": payers,
        "demo": False,
        "schema": SCHEMA,
    }
    write_json(DATA / "meta.json", meta)
    print(f"done: {payers} active dividend payers, {len(upcoming)} upcoming events", flush=True)


if __name__ == "__main__":
    main()

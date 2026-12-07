"""
Builds data/universe.json: every US-listed stock/ETF/preferred and the UK (LSE) universe.

US  : NASDAQ Trader symbol directory (NASDAQ, NYSE, NYSE American, NYSE Arca, Cboe BZX)
      -> covers every Dow, S&P 500, NASDAQ-100 and Russell name.
UK  : FTSE 100 + FTSE 250 (from Wikipedia) + FTSE AIM / SmallCap names in scripts/uk_extra.txt.
Add any missing ticker to scripts/us_extra.txt or scripts/uk_extra.txt (one "SYMBOL,Name" per line).

Run:  python scripts/build_universe.py
"""
from __future__ import annotations

import io
import json
import re
import sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "universe.json"
UA = {"User-Agent": "Mozilla/5.0 (compatible; dividend-calendar/1.0; +https://github.com)"}

NASDAQ_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt"
OTHER_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt"
WIKI = {
    "FTSE 100": "https://en.wikipedia.org/wiki/FTSE_100_Index",
    "FTSE 250": "https://en.wikipedia.org/wiki/FTSE_250_Index",
}
EXCH = {"A": "NYSE American", "N": "NYSE", "P": "NYSE Arca", "Z": "Cboe", "V": "IEX"}

SKIP_NAME = re.compile(r"\b(warrants?|rights?|(?<!common )units?|subunits?|when issued|contingent value)\b", re.I)
NAME_TAIL = re.compile(
    r"\s*[-–]?\s*(common stock|ordinary shares?|common shares?|american depositary shares?|"
    r"class [a-c] (common stock|ordinary shares?)|shares of beneficial interest|"
    r"common units representing.*|depositary shares?.*)\s*$",
    re.I,
)


def clean_name(name: str) -> str:
    n = name.strip()
    for _ in range(2):
        n = NAME_TAIL.sub("", n).strip(" -,")
    return n or name.strip()


def to_yahoo_us(sym: str) -> str | None:
    """NASDAQ Trader / CQS symbol -> Yahoo symbol."""
    if "$" in sym:  # preferred: BAC$L -> BAC-PL
        base, series = sym.split("$", 1)
        return f"{base}-P{series}"
    if any(ch in sym for ch in "+=^#"):  # warrants / units / rights / when-issued
        return None
    return sym.replace(".", "-")


def read_pipe(text: str) -> list[dict]:
    lines = [ln for ln in text.splitlines() if ln and not ln.startswith("File Creation Time")]
    head = lines[0].split("|")
    return [dict(zip(head, ln.split("|"))) for ln in lines[1:]]


def us_universe() -> list[dict]:
    out = []
    nas = read_pipe(requests.get(NASDAQ_URL, headers=UA, timeout=60).text)
    for r in nas:
        if r.get("Test Issue") == "Y" or SKIP_NAME.search(r["Security Name"]):
            continue
        y = to_yahoo_us(r["Symbol"])
        if not y:
            continue
        typ = "etf" if r.get("ETF") == "Y" else "stock"
        out.append({"s": r["Symbol"], "y": y, "n": clean_name(r["Security Name"]), "x": "NASDAQ", "t": typ, "r": "US"})

    oth = read_pipe(requests.get(OTHER_URL, headers=UA, timeout=60).text)
    for r in oth:
        if r.get("Test Issue") == "Y" or SKIP_NAME.search(r["Security Name"]):
            continue
        sym = r["ACT Symbol"]
        y = to_yahoo_us(sym)
        if not y:
            continue
        typ = "pref" if "$" in sym else ("etf" if r.get("ETF") == "Y" else "stock")
        disp = sym.replace("$", "-P") if "$" in sym else sym
        out.append({"s": disp, "y": y, "n": clean_name(r["Security Name"]), "x": EXCH.get(r["Exchange"], r["Exchange"]), "t": typ, "r": "US"})
    return out


def lse_yahoo(epic: str) -> str:
    epic = epic.strip().upper().rstrip(".")
    epic = epic.replace(".", "-")  # BT.A -> BT-A.L
    return f"{epic}.L"


def uk_from_wikipedia() -> list[dict]:
    import pandas as pd

    out = []
    for index, url in WIKI.items():
        try:
            html = requests.get(url, headers=UA, timeout=60).text
            tables = pd.read_html(io.StringIO(html))
        except Exception as e:  # noqa: BLE001
            print(f"  ! could not read {index}: {e}", file=sys.stderr)
            continue
        for t in tables:
            cols = {str(c).lower(): c for c in t.columns}
            tick = next((cols[c] for c in cols if "ticker" in c or "epic" in c), None)
            comp = next((cols[c] for c in cols if "company" in c or "name" in c), None)
            if tick is None or comp is None or len(t) < 50:
                continue
            for _, row in t.iterrows():
                epic = str(row[tick]).strip()
                if not epic or epic.lower() == "nan":
                    continue
                epic = epic.split(":")[-1]
                out.append({"s": lse_yahoo(epic), "y": lse_yahoo(epic), "n": str(row[comp]).strip(), "x": "LSE", "t": "stock", "r": "UK", "i": index})
            break
    return out


def extras(path: Path, region: str) -> list[dict]:
    out = []
    if not path.exists():
        return out
    for ln in path.read_text(encoding="utf-8").splitlines():
        ln = ln.strip()
        if not ln or ln.startswith("#"):
            continue
        sym, _, name = ln.partition(",")
        sym = sym.strip().upper()
        if region == "UK":
            y = sym if sym.endswith(".L") else lse_yahoo(sym)
            out.append({"s": y, "y": y, "n": name.strip() or sym, "x": "LSE", "t": "stock", "r": "UK"})
        else:
            out.append({"s": sym, "y": to_yahoo_us(sym) or sym, "n": name.strip() or sym, "x": "US", "t": "stock", "r": "US"})
    return out


def main() -> None:
    previous = {}
    if OUT.exists():
        previous = {u["s"]: u for u in json.loads(OUT.read_text())}

    rows: list[dict] = []
    try:
        rows += us_universe()
        print(f"US: {len(rows)} symbols")
    except Exception as e:  # noqa: BLE001
        print(f"  ! US list failed ({e}); keeping previous US symbols", file=sys.stderr)
        rows += [u for u in previous.values() if u.get("r") == "US"]
    uk = uk_from_wikipedia()
    if len(uk) < 200:
        print(f"  ! only {len(uk)} UK symbols from Wikipedia; merging previous UK list", file=sys.stderr)
        uk += [u for u in previous.values() if u.get("r") == "UK"]
    rows += uk
    rows += extras(ROOT / "scripts" / "uk_extra.txt", "UK")
    rows += extras(ROOT / "scripts" / "us_extra.txt", "US")

    seen: dict[str, dict] = {}
    for r in rows:
        if r["s"] not in seen:
            seen[r["s"]] = r
    final = sorted(seen.values(), key=lambda r: r["s"])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(final, separators=(",", ":"), ensure_ascii=False))
    print(f"Universe: {len(final)} symbols -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()

# Payday — Dividend Calendar

A dividend calendar and income tracker for **every US and UK listed stock, ETF and trust**: NASDAQ, NYSE, NYSE American, NYSE Arca and Cboe (so every Dow, S&P 500 and NASDAQ-100 name), plus the London Stock Exchange (FTSE 100, FTSE 250 and any extras you add).

Type a ticker and it already knows when the stock goes ex-dividend, when it pays, how much it pays, how often, and how fast the dividend has grown.

**It costs nothing to run.** It's a static website (free on GitHub Pages), and a GitHub Action refreshes the data every morning. There are no servers, API keys or subscriptions.

## Features

- **Search** about 10,000 US and UK listings by ticker or name (`KO`, `ULVR`, `LON:ULVR`, `realty income`)
- **Overview**: forward annual income, monthly average, yield, yield on cost, next payment, a 12-month income chart, upcoming ex-dates and payments, and income by holding and by sector
- **Calendar**: month grid or list view, showing pay dates, ex-dates or both, for your portfolio, your watchlist or the **whole market**. Click any day for details. Export to Google, Apple or Outlook Calendar (`.ics`)
- **Holdings**: shares, average cost, value, gain, yield, yield on cost, annual income, frequency, next ex-date and pay date, and a DRIP toggle per holding. Sortable. CSV import and export
- **Multiple portfolios** (for example an ISA, a SIPP and a GIA)
- **Stock page**: dividend history chart, special dividends flagged, upcoming schedule (confirmed or estimated), 1, 5 and 10-year growth, years of consecutive raises, years paying, and an income calculator
- **DRIP and growth**: reinvestment modelled over 1 to 40 years, with share-price growth, dividend growth (each stock's own history or a fixed rate), monthly top-ups and a monthly-income goal. Compares with and without DRIP. Also shows the exact shares DRIP buys over the next 12 months using real pay dates. Fractional or whole-share mode
- **Explore**: Dividend Kings, Aristocrats, monthly payers, high yield, fast growers, UK payers, and stocks going ex in the next 14 days, plus filters
- **Watchlist**
- **Tax and currency**: withholding tax per market (US 15% with a W-8BEN by default), display in £, $ or €, and UK pence converted to pounds automatically
- Light and dark mode, mobile layout, installable as an app, and works offline
- Your data stays in your browser (localStorage), with backup and restore to a file

## Put it online (about 10 minutes)

1. **Create a GitHub repo** (for example `dividend-calendar`) and upload everything in this folder, *including* the hidden `.github` folder and `.nojekyll`.
   - Easiest: on github.com click **Add file → Upload files** and drag the whole folder in. Or, from a terminal: `git init && git add . && git commit -m "Payday" && git branch -M main && git remote add origin https://github.com/YOU/dividend-calendar.git && git push -u origin main`
2. **Allow the bot to save data:** repo **Settings → Actions → General → Workflow permissions → "Read and write permissions"** → Save.
3. **Load the real data:** **Actions** tab → **Update dividend data** → **Run workflow** → tick **full** → Run. The first full run checks every listing and takes roughly 30–60 minutes. After that it runs by itself every day at 06:17 UTC and takes a few minutes.
4. **Turn on the website:** **Settings → Pages → Build and deployment → Source: "Deploy from a branch"**, Branch **main**, folder **/(root)** → Save. Your site goes live at `https://YOU.github.io/dividend-calendar/` within a minute or two.
5. Optional custom domain: Settings → Pages → Custom domain.

Until step 3 finishes, the site shows **demo data** with a banner saying so. The first real run replaces it automatically.

It also works on Netlify, Vercel or Cloudflare Pages (plain static site, no build command). Keep the GitHub Action running so the data stays fresh.

## How the data works

| File | What it is |
|---|---|
| `data/universe.json` | Every symbol tracked. Rebuilt every Monday from the NASDAQ Trader symbol directory (all US exchanges) and Wikipedia's FTSE 100 / 250 lists |
| `data/stocks/A.json` … `Z.json` | Per-stock dividend records, split by first letter so each page only loads what it needs |
| `data/upcoming.json` | Every ex-date and pay date across the market from the last week to 4 months ahead (the Market calendar) |
| `data/screener.json` | One-line summary of every payer (the Explore page) |
| `data/index.json` | Search index |

- Dividend history, prices and currency come from Yahoo Finance's public chart data. Announced ex-dates and pay dates come from Yahoo via `yfinance`.
- Each day the updater refreshes one-seventh of all listings, plus **every stock with a dividend in the next 30 days** and anything newly listed. Prices for all payers refresh daily. So upcoming dividends stay current and everything else is at most a week old.
- **Confirmed vs estimated:** once a company announces its dividend, its dates show as *confirmed*. Before that, dates are projected from its own pattern (for example last year's March payment, plus one year). Amounts use the latest regular dividend; for semi-annual UK payers they use the matching interim or final from last year. Special dividends are detected and left out of projections.
- **Adding a missing UK share** (for example from AIM): add a line to `scripts/uk_extra.txt` (`EPIC,Company name`). For US OTC tickers, use `scripts/us_extra.txt`. They're picked up on the next run.

## Run it on your computer

```bash
python -m http.server 8000        # then open http://localhost:8000
```
(Opening `index.html` directly with a double-click won't work, because browsers block data loading from `file://`.)

To build real data locally: `pip install -r requirements.txt`, then `python scripts/build_universe.py`, then `python scripts/update_data.py --full`.
`python scripts/make_demo_data.py` regenerates the demo data (and works as an end-to-end test of the updater).

## Customising

- **Name and branding:** `index.html` (title and the "Payday" text in the sidebar), `manifest.webmanifest`, `assets/icon.svg`
- **Colours and fonts:** variables at the top of `assets/css/app.css`
- **Update time:** the `cron` line in `.github/workflows/update-data.yml`

## Project layout

```
index.html                 app shell
assets/css/app.css         all styling (light and dark)
assets/js/main.js          router, search, portfolio switcher
assets/js/engine.js        schedules, currency, tax, DRIP and growth maths, .ics export
assets/js/data.js          loads and normalises the JSON data
assets/js/store.js         portfolios, watchlist and settings (localStorage)
assets/js/views/*.js       one file per page
scripts/divlib.py          frequency, special-dividend detection, growth, streaks, projections
scripts/build_universe.py  builds the US + UK symbol list
scripts/update_data.py     daily updater
.github/workflows/         the daily job
```

Not financial advice. Check the company's own announcement before trading around an ex-date.

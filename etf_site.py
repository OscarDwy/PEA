#!/usr/bin/env python3
"""
Construit le site (dossier site/) : ETF Amundi éligibles PEA + actions du SBF 120.
Les corrélations nettoyées et les facteurs de risque sont calculés par risk.py.

Sources
  - ETF : API publique du site amundietf.fr (celle de la fiche produit)
  - Cours de bourse et historiques des actions : Yahoo Finance (librairie yfinance)
  - Taux sans risque : €STR publié par la BCE

Usage
    pip3 install -r requirements.txt
    python3 etf_site.py              # télécharge tout et construit site/
    python3 etf_site.py --prices     # met à jour seulement les cours (rapide)
    python3 etf_site.py --offline    # reconstruit le site sans réseau, à partir du dossier data/
    python3 etf_site.py --sans-actions   # ETF uniquement

Fichiers facultatifs à côté du script
    isins.txt     un ISIN d'ETF par ligne (remplace la liste ISINS ci-dessous)
    actions.txt   la liste des actions (ISIN;symbole Yahoo;nom;secteur;pays;PEA)
    tickers.txt   pour forcer un symbole Yahoo : lignes "ISIN;SYMBOLE"
"""

import argparse
import bisect
import csv
import io
import json
import math
import re
import shutil
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

from risk import compute as compute_risk

API = "https://www.amundietf.fr/mapi/ProductAPI/getProductsData"
ECB = "https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT"
HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
WEB_DIR = HERE / "web"
SITE_DIR = HERE / "site"
EPOCH = date(1970, 1, 1).toordinal()
YEARS_BACK = 10                      # profondeur d'historique conservée
N_WEEKS = YEARS_BACK * 52 + 2

# Les 71 ETF Amundi à 0 € de frais d'achat chez BoursoBank (BoursoMarkets)
ISINS = [
    "LU1834983550", "LU1834983477", "FR0013412012", "LU1829219390", "FR0011869312",
    "LU1812092168", "FR0013411980", "FR0010655746", "FR0010010827", "FR0013412004",
    "LU1602144575", "LU2059756325", "LU1834988864", "FR001400KH45", "LU1681042864",
    "LU1681037518", "LU1598690169", "FR0013412285", "FR001400ZGS5", "FR0010717090",
    "LU1681038672", "FR0011871128", "FR001400U5Q4", "LU1681043599", "LU2655993207",
    "LU1646360971", "LU1646361276", "FR0013412038", "LU0908501058", "FR0007054358",
    "FR001400ZGP1", "LU2109787635", "LU1598689153", "LU2195226068", "FR0011869270",
    "LU2182388582", "LU1834987973", "LU1834988609", "FR001400KE06", "LU1834987890",
    "FR0010655712", "LU0252633754", "LU1834985845", "FR0013380607", "FR001400ZGQ9",
    "FR0011882364", "FR0007052782", "LU1681047079", "LU1681046931", "FR0014017NX3",
    "LU3180074463", "FR0011857234", "FR0010655704", "FR0011869304", "LU1834988781",
    "FR0011869320", "FR001400S9V0", "FR0011871078",
    # ajoutés en novembre 2026
    "FR0010405431",  # MSCI Greece Dist
    "LU1834983634",  # STOXX Europe 600 Basic Materials Acc
    "FR0013411998",  # PEA Japon (TOPIX) EUR Hedged Acc
    "FR0013412269",  # PEA US Tech Screened Acc
    "FR0013412020",  # PEA Emergent (MSCI Emerging) ESG Transition Acc
    "FR001400ZGO4",  # PEA Emergent (MSCI Emerging) ESG Transition S-Acc
    "LU1834986900",  # STOXX Europe 600 Healthcare Acc
    "LU1834988518",  # STOXX Europe 600 Technology Acc
    "FR0011871110",  # PEA Nasdaq-100 Acc
    "FR001400ZGR7",  # PEA Nasdaq-100 S-Acc
    "FR0011871136",  # PEA S&P 500 EUR Hedged Acc
    "FR0013412293",  # PEA S&P 500 Screened EUR Hedged Acc
    "FR0011440478",  # PEA Emergent EMEA ESG Transition
    # ajouté en décembre 2026
    "FR0013346681",  # PEA Euro Court Terme (monétaire)
]

# ETF récent -> ETF plus ancien qui suit le même indice (sert à prolonger son historique)
PROXY_HINTS = {"FR001400U5Q4": "LU1681043599"}   # PEA Monde (MSCI World) <- MSCI World Swap Acc

# Taux sans risque utilisé si la BCE ne répond pas (moyennes €STR estimées, novembre 2026)
RF_DEFAULT = {"cur": 0.022, "avg": {"52": 0.020, "156": 0.027, "260": 0.021},
              "src": "valeurs approchées", "date": ""}

CONTEXT = {
    "countryCode": "FRA", "countryName": "France", "googleCountryCode": "FR",
    "domainName": "www.amundietf.fr", "bcp47Code": "fr-FR", "languageName": "French",
    "gtmCode": "GTM-W6ZRWNR", "languageCode": "fr", "userProfileName": "INSTIT",
    "userProfileSlug": "instit", "portalProfileName": None, "portalProfileSlug": None,
}

HEADERS = {
    "Accept": "application/json, text/plain, */*",
    "Content-Type": "application/json",
    "Origin": "https://www.amundietf.fr",
    "Referer": "https://www.amundietf.fr/",
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
                  "(KHTML, like Gecko) Version/17.6 Safari/605.1.15",
}

CHARACTERISTICS = [
    "ISIN", "SHARE_MARKETING_NAME", "MNEMO", "TICKER", "TER", "AUM", "FUND_AUM_IN_EURO",
    "CURRENCY", "SHARE_TYPE", "DISTRIBUTION_POLICY", "FUND_REPLICATION_METHODOLOGY",
    "BENCHMARK_NAME", "ASSET_CLASS", "INVESTMENT_ZONE", "NAV", "NAV_DATE_DISPLAYED",
    "FUND_PEA", "SRRI", "NUMBER_OF_COMPONENTS", "FUND_BREAKDOWNS_AS_OF_DATE",
    "POSITION_AS_OF_DATE", "FIRST_COTATION_DATE",
]
CUM_PERIODS = ["ONE_MONTH", "THREE_MONTH", "SIX_MONTH", "YEAR_TO_DATE", "ONE_YEAR",
               "THREE_YEARS", "FIVE_YEARS", "TEN_YEARS", "SINCE_CREATION"]
BREAKDOWNS = ["INDEX_TOP10", "FUND_TOP10", "INDEX_SECTORS", "FUND_SECTORS",
              "INDEX_COUNTRIES", "FUND_COUNTRIES"]


# ----------------------------------------------------------------------------
# Téléchargements
# ----------------------------------------------------------------------------

def build_payload(isin):
    metrics = [{"indicator": "shareCumulativePerformance", "period": p} for p in CUM_PERIODS]
    hist = [{"indicator": i, "startDate": "1000-01-01T00:00:00.000Z",
             "endDate": "2050-01-01T00:00:00.000Z"}
            for i in ("officialNav", "countervalorisedAdjustedNAV", "adjustedBenchPrice")]
    return {"context": CONTEXT, "productIds": [isin], "productType": "PRODUCT",
            "characteristics": CHARACTERISTICS, "metrics": metrics, "historics": hist,
            "breakDown": {"aggregationFields": BREAKDOWNS}}


def fetch_all(isins, old):
    """Données Amundi, un ETF à la fois. En cas d'échec, on garde la version précédente."""
    import requests
    s = requests.Session()
    s.headers.update(HEADERS)
    raw = {}
    for n, isin in enumerate(isins, 1):
        ok = False
        for attempt in range(3):
            try:
                r = s.post(API, json=build_payload(isin), timeout=60)
                r.raise_for_status()
                prods = r.json().get("products") or []
                if prods:
                    raw[isin] = prods[0]
                    name = (prods[0].get("characteristics") or {}).get("SHARE_MARKETING_NAME")
                    print("[%d/%d] %s %s" % (n, len(isins), isin, name))
                    ok = True
                else:
                    print("[%d/%d] %s : aucune donnée renvoyée par Amundi" % (n, len(isins), isin))
                break
            except Exception as e:  # noqa: BLE001
                print("[%d/%d] %s erreur (%s), essai %d/3" % (n, len(isins), isin, e, attempt + 1))
                time.sleep(3)
        if not ok and isin in old:
            raw[isin] = old[isin]
            print("        -> données précédentes conservées")
        time.sleep(0.4)
    return raw


def _yf():
    try:
        import yfinance as yf
    except ImportError:
        print("yfinance absent (pip3 install yfinance) : pas de cours de bourse ni d'actions.")
        return None
    import logging
    logging.getLogger("yfinance").setLevel(logging.CRITICAL)
    return yf


def _forced_symbols():
    forced = {}
    f = HERE / "tickers.txt"
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            if ";" in line and not line.strip().startswith("#"):
                k, v = line.split(";", 1)
                forced[k.strip()] = v.strip()
    return forced


def _search_isin(yf, isin):
    try:
        quotes = yf.Search(isin, max_results=10).quotes
    except Exception:  # noqa: BLE001
        return []
    syms = [q.get("symbol") for q in quotes if q.get("symbol")]
    return sorted(syms, key=lambda x: not x.endswith(".PA"))   # Paris en premier


def _history(yf, sym, period):
    """Historique quotidien Yahoo : (jours, clôtures, clôtures ajustées des dividendes, capitalisation)."""
    try:
        t = yf.Ticker(sym)
        h = t.history(period=period, interval="1d", auto_adjust=False)
        if h is None or h.empty:
            return None
        days, close, adj = [], [], []
        has_adj = "Adj Close" in h.columns
        for idx, row in h.iterrows():
            c = row["Close"]
            if c is None or c != c or c <= 0:
                continue
            a = row["Adj Close"] if has_adj else c
            if a is None or a != a or a <= 0:
                a = c
            days.append(idx.date().toordinal() - EPOCH)
            close.append(float(c))
            adj.append(float(a))
        if not days:
            return None
        live, cap = None, None
        try:
            fi = t.fast_info
            live = fi.get("last_price")
            cap = fi.get("market_cap")
        except Exception:  # noqa: BLE001
            pass
        return {"d": days, "c": close, "a": adj,
                "live": float(live) if live else None, "cap": float(cap) if cap else None}
    except Exception:  # noqa: BLE001
        return None


def fetch_prices(raw):
    """Dernier cours coté sur Euronext Paris pour chaque ETF (Yahoo Finance)."""
    yf = _yf()
    if yf is None:
        return {}
    forced = _forced_symbols()
    out = {}
    items = [(isin, (p.get("characteristics") or {}).get("MNEMO")) for isin, p in raw.items()]
    for n, (isin, mnemo) in enumerate(items, 1):
        cands = [forced[isin]] if isin in forced else (["%s.PA" % mnemo] if mnemo else [])
        res, sym = None, None
        for sym in cands:
            res = _history(yf, sym, "5d")
            if res:
                break
        if not res and isin not in forced:
            for sym in _search_isin(yf, isin):
                res = _history(yf, sym, "5d")
                if res:
                    break
        if res:
            px = res["live"] or res["c"][-1]
            out[isin] = {"px": px, "date": date.fromordinal(res["d"][-1] + EPOCH).isoformat(),
                         "sym": sym, "at": datetime.now().strftime("%d/%m %H:%M")}
            print("[%d/%d] %s %.3f" % (n, len(items), sym, px))
        else:
            print("[%d/%d] %s (%s) : pas de cours, VL utilisée" % (n, len(items), isin, mnemo))
        time.sleep(0.2)
    return out


def load_stock_list():
    f = HERE / "actions.txt"
    out = []
    if not f.exists():
        return out
    for line in f.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        p = [x.strip() for x in line.split(";")]
        if len(p) < 6:
            continue
        out.append({"isin": p[0], "syms": [s for s in p[1].split("|") if s], "name": p[2],
                    "sector": p[3], "country": p[4], "pea": p[5].lower().startswith("o")})
    return out


def fetch_stocks(stocks, cache, quick=False):
    """Historiques des actions. quick=True : seulement les derniers jours, ajoutés au cache."""
    yf = _yf()
    if yf is None:
        return cache
    forced = _forced_symbols()
    now = datetime.now().strftime("%d/%m %H:%M")
    for n, s in enumerate(stocks, 1):
        isin = s["isin"]
        old = cache.get(isin)
        cands = [forced[isin]] if isin in forced else list(s["syms"])
        if old and old.get("sym") and old["sym"] not in cands:
            cands.insert(0, old["sym"])
        period = "5d" if (quick and old) else "%dy" % YEARS_BACK
        res, sym = None, None
        for sym in cands:
            res = _history(yf, sym, period)
            if res:
                break
        if not res and isin not in forced:
            for sym in _search_isin(yf, isin):
                res = _history(yf, sym, period)
                if res:
                    break
        if not res:
            print("[%d/%d] %s : pas de données Yahoo%s" % (n, len(stocks), s["name"],
                                                         " (cache conservé)" if old else ""))
            continue
        if quick and old:
            # on prolonge l'historique en cache avec les nouvelles clôtures
            last_d, last_c, last_a = old["d"][-1], old["c"][-1], old["a"][-1]
            for d, c in zip(res["d"], res["c"]):
                if d > last_d:
                    old["d"].append(d)
                    old["c"].append(c)
                    old["a"].append(last_a * c / last_c)
                elif d == last_d:
                    old["a"][-1] = old["a"][-1] * c / old["c"][-1]
                    old["c"][-1] = c
            old["live"] = res["live"]
            old["cap"] = res["cap"] or old.get("cap")
            old["at"] = now
        else:
            res["sym"] = sym
            res["at"] = now
            cache[isin] = res
        print("[%d/%d] %s %s %.2f" % (n, len(stocks), sym, s["name"], res["live"] or res["c"][-1]))
        time.sleep(0.2)
    return cache


def fetch_rf():
    """€STR (BCE) : taux actuel et moyennes sur 1, 3 et 5 ans."""
    try:
        import requests
        start = (date.today() - timedelta(days=6 * 366)).isoformat()
        r = requests.get(ECB, params={"format": "csvdata", "startPeriod": start},
                         headers={"Accept": "text/csv"}, timeout=30)
        r.raise_for_status()
        pts = []
        for row in csv.DictReader(io.StringIO(r.text)):
            try:
                pts.append((date.fromisoformat(row["TIME_PERIOD"]), float(row["OBS_VALUE"])))
            except (KeyError, ValueError):
                continue
        pts.sort()
        if len(pts) < 200:
            raise ValueError("série trop courte")
        last = pts[-1][0]
        avg = {}
        for weeks in (52, 156, 260):
            lim = last - timedelta(days=weeks * 7)
            vals = [v for d, v in pts if d > lim]
            avg[str(weeks)] = sum(vals) / len(vals) / 100
        out = {"cur": pts[-1][1] / 100, "avg": avg, "src": "€STR, BCE", "date": last.isoformat()}
        print("Taux sans risque (€STR) : %.2f %% ; moyenne 3 ans %.2f %%"
              % (out["cur"] * 100, avg["156"] * 100))
        return out
    except Exception as e:  # noqa: BLE001
        print("€STR indisponible (%s) : valeurs approchées utilisées." % e)
        return None


# ----------------------------------------------------------------------------
# Calculs sur une série quotidienne (jours = nombre de jours depuis le 01/01/1970)
# ----------------------------------------------------------------------------

def sig(v, n=5):
    if v is None or v != v or v in (float("inf"), float("-inf")):
        return None
    return float("%.*g" % (n, v))


def daynum(d):
    return d.toordinal() - EPOCH


def to_date(day):
    return date.fromordinal(day + EPOCH)


def shift_months(d, months):
    y, m = d.year, d.month + months
    while m <= 0:
        m += 12
        y -= 1
    while m > 12:
        m -= 12
        y += 1
    last = (date(y + (m == 12), (m % 12) + 1, 1) - timedelta(days=1)).day
    return date(y, m, min(d.day, last))


def at_or_before(days, vals, target):
    i = bisect.bisect_right(days, target) - 1
    return vals[i] if i >= 0 else None


def perf_metrics(days, vals):
    """Performances glissantes jusqu'à la dernière date, et par année civile."""
    out = dict.fromkeys(["D1", "W1", "MTD", "M1", "M3", "M6", "YTD", "Y1", "Y3", "Y5", "Y10",
                         "A3", "A5", "A10", "SI"])
    cal = {}
    if len(days) < 2:
        return out, cal
    last_d, last_v = days[-1], vals[-1]
    ld = to_date(last_d)

    def since(target):
        if target < days[0]:
            return None
        v = at_or_before(days, vals, target)
        return last_v / v - 1 if v else None

    out["D1"] = last_v / vals[-2] - 1
    out["W1"] = since(last_d - 7)
    out["MTD"] = since(daynum(date(ld.year, ld.month, 1)) - 1)
    out["YTD"] = since(daynum(date(ld.year, 1, 1)) - 1)
    for key, months in (("M1", 1), ("M3", 3), ("M6", 6), ("Y1", 12), ("Y3", 36), ("Y5", 60), ("Y10", 120)):
        out[key] = since(daynum(shift_months(ld, -months)))
    for key, src, yrs in (("A3", "Y3", 3), ("A5", "Y5", 5), ("A10", "Y10", 10)):
        if out[src] is not None:
            out[key] = (1 + out[src]) ** (1.0 / yrs) - 1
    out["SI"] = last_v / vals[0] - 1
    for y in range(ld.year - 10, ld.year):
        a, b = daynum(date(y, 1, 1)) - 1, daynum(date(y, 12, 31))
        if a >= days[0]:
            va, vb = at_or_before(days, vals, a), at_or_before(days, vals, b)
            if va and vb:
                cal[str(y)] = sig(vb / va - 1)
    return {k: sig(v) for k, v in out.items()}, cal


def drawdowns(days, vals):
    """Perte maximale sur 1, 3 et 5 ans (None si l'historique ne couvre pas la période)."""
    out = {}
    if not days:
        return out
    ld = to_date(days[-1])
    for key, yrs in (("1", 1), ("3", 3), ("5", 5)):
        start = daynum(shift_months(ld, -12 * yrs))
        if days[0] > start + 20:
            out[key] = None
            continue
        i = bisect.bisect_left(days, start)
        peak, mdd = vals[i], 0.0
        for v in vals[i:]:
            peak = max(peak, v)
            mdd = min(mdd, v / peak - 1)
        out[key] = sig(mdd)
    return out


def markers(days, vals):
    """Repères : écart au plus haut / plus bas 52 semaines, au plus haut historique, à la moyenne 200 j."""
    if len(days) < 2:
        return {}
    last = vals[-1]
    i = bisect.bisect_left(days, days[-1] - 365)
    yr = vals[i:]
    ma = sum(vals[-200:]) / 200.0 if len(vals) >= 200 else None
    return {"hi52": sig(last / max(yr) - 1), "lo52": sig(last / min(yr) - 1),
            "ath": sig(last / max(vals) - 1), "ma200": sig(last / ma - 1) if ma else None}


# ----------------------------------------------------------------------------
# ETF Amundi
# ----------------------------------------------------------------------------

ZONES = [  # (zone, mots-clés cherchés dans le nom puis dans l'indice) : l'ordre compte
    ("Zone euro", ["euro stoxx", "eurozone", " emu", "zone euro", "euro area"]),
    ("France", ["cac", "france", "sbf"]),
    ("Allemagne", ["dax", "germany", "allemagne"]),
    ("Espagne", ["ibex", "spain", "espagne"]),
    ("Italie", [" mib", "italy", "italie"]),
    ("Grèce", ["greece", "grèce", "grece"]),
    ("Europe", ["europe", "stoxx 600", "european"]),
    ("États-Unis", ["s&p", "nasdaq", "usa", " us ", "dow jones", "russell", "united states"]),
    ("Japon", ["japan", "japon", "topix", "nikkei"]),
    ("Inde", ["india", " inde "]),
    ("Chine", ["china", "chine", "chinese"]),
    ("Amérique latine", ["latin america", "amérique latine", "amerique latine", "latam"]),
    ("Asie", ["asia", " asie", "pacific", "pacifique"]),
    ("Émergents", ["emerging", "émergent", "emergent"]),
    ("Monde", ["world", "monde", "acwi", "all country", "global"]),
]
SECTOR_WORDS = ["bank", "financ", "health", "utilit", "energy", "oil", "tech", "consumer", "staples",
                "discretionary", "industrial", "real estate", "telecom", "communication", "materials",
                "basic resources", "insurance", "media", "automobile", "chemicals", "construction",
                "retail", "travel", "food", "personal", "semiconductor", "immobilier", "epra",
                "nareit", "reit"]
THEME_WORDS = ["water", " eau", "clean", "smart", "robot", "hydrogen", "defen", "cyber", "lithium",
               "battery", "digital", "metaverse", "artificial", "space", "millennial", "blockchain",
               "luxury", "luxe", "infrastructure", "biotech", "gold", "circular", "agri", "electric",
               "quantum", "autonomy"]
ESG_WORDS = ["esg", "sri", "screened", "paris aligned", "climate", "climat", "net zero", "transition",
             "pab", "ctb"]
FACTOR_WORDS = ["equal weight", "min vol", "minimum volatility", "value", "momentum", "quality",
                "small cap", "mid cap", "dividend", "factor", "low vol"]


def classify(name, bench, asset):
    def strip(t):
        return (" %s " % t).lower().replace("ex japan", "").replace("ex-japan", "")
    n_txt, b_txt = strip(name), strip(bench)
    txt = n_txt + b_txt
    zone = next((z for z, kws in ZONES if any(k in n_txt for k in kws)), None) \
        or next((z for z, kws in ZONES if any(k in b_txt for k in kws)), "Autre")
    if any(k in txt for k in ["leverage", "2x", " short", "inverse", " bear"]):
        cat = "Levier / short"
    elif (asset or "").lower() in ("fixed income", "bond", "money market") or any(
            k in txt for k in ["bond", "govt", "treasury", "obligat", "aggregate", "money market", "court terme", "estr", "€str"]):
        cat = "Obligations / monétaire"
    elif any(k in txt for k in SECTOR_WORDS):
        cat = "Sectoriel"
    elif any(k in txt for k in THEME_WORDS):
        cat = "Thématique"
    elif any(k in txt for k in FACTOR_WORDS):
        cat = "Facteurs / taille"
    else:
        cat = "Indice large"
    return zone, cat, any(k in txt for k in ESG_WORDS)


def family(bench, name):
    """Clé commune aux parts d'un même indice (Acc, Dist, S-Acc...)."""
    key = (bench or name).lower()
    key = re.sub(r"\b(index|net|ntr|nr|tr|total return|return|eur|usd|gross|daily)\b", " ", key)
    key = re.sub(r"[^a-z0-9]+", " ", key).strip()
    if "hedg" in name.lower() and "hedg" not in key:
        key += " hedged"          # une part couverte en change n'a pas le même comportement
    return key


def product_url(c, isin):
    slug = re.sub(r"[^a-z0-9]+", "-", (c.get("SHARE_MARKETING_NAME") or "").lower()).strip("-")
    asset = re.sub(r"[^a-z0-9]+", "-", (c.get("ASSET_CLASS") or "equity").lower()).strip("-")
    return "https://www.amundietf.fr/fr/professionnels/produits/%s/%s/%s" % (asset, slug, isin.lower())


def series_of(prod, indicator):
    for h in prod.get("historics") or []:
        if h.get("indicator") == indicator:
            pts = {}
            for p in h.get("historicalData") or []:
                v = p.get("data")
                if isinstance(v, (int, float)) and v > 0 and p.get("date") is not None:
                    pts[int(p["date"] // 86400000)] = float(v)
            days = sorted(pts)
            return days, [pts[d] for d in days]
    return [], []


def breakdown(prod, field):
    for b in prod.get("breakDowns") or []:
        if b.get("aggregationField") == field:
            rows = []
            for x in b.get("breakDownData") or []:
                w = x.get("adjustedWeight")
                if w in (None, 0):
                    w = x.get("weight")
                if w:
                    rows.append([x.get("aggregationName"), sig(w)])
            rows.sort(key=lambda r: -r[1])
            return rows
    return []


def pick(prod, kind, synthetic):
    """ETF synthétique : le panier détenu n'est pas l'exposition réelle, on prend l'indice."""
    order = ["INDEX_", "FUND_"] if synthetic else ["FUND_", "INDEX_"]
    for pre in order:
        rows = breakdown(prod, pre + kind)
        if rows:
            return rows, ("indice" if pre == "INDEX_" else "fonds")
    return [], None


def transform_etfs(raw, prices):
    out = []
    for isin, p in raw.items():
        c = p.get("characteristics") or {}
        repl = c.get("FUND_REPLICATION_METHODOLOGY") or ""
        synthetic = "indirect" in repl.lower() or "swap" in repl.lower()
        acc = (c.get("SHARE_TYPE") or "").lower() == "acc"
        nav_d, nav_v = series_of(p, "officialNav")
        adj_d, adj_v = series_of(p, "countervalorisedAdjustedNAV")
        days, vals = (nav_d, nav_v) if (acc and nav_d) else ((adj_d, adj_v) if adj_d else (nav_d, nav_v))
        if len(days) < 2:
            print("ETF ignoré (pas d'historique) : %s" % isin)
            continue
        bdays, bvals = series_of(p, "adjustedBenchPrice")
        name = c.get("SHARE_MARKETING_NAME") or isin
        bname = c.get("BENCHMARK_NAME") or ""
        zone, cat, esg = classify(name, bname, c.get("ASSET_CLASS"))
        perf, cal = perf_metrics(days, vals)
        top10, top_src = pick(p, "TOP10", synthetic)
        sectors, sec_src = pick(p, "SECTORS", synthetic)
        countries, cty_src = pick(p, "COUNTRIES", synthetic)
        if cat == "Obligations / monétaire":      # le panier détenu n'est qu'une garantie
            top10, sectors, countries = [], [["Monétaire", 1]], [["Monétaire", 1]]
            top_src = sec_src = cty_src = None
        px = c.get("NAV") or (nav_v[-1] if nav_v else None)
        a = {
            "id": isin, "k": "etf", "isin": isin, "name": name, "ticker": c.get("MNEMO") or "",
            "ter": c.get("TER"), "aum": c.get("FUND_AUM_IN_EURO") or c.get("AUM"),
            "ccy": c.get("CURRENCY") or "EUR", "type": c.get("SHARE_TYPE") or "",
            "repl": "Synthétique" if synthetic else ("Physique" if repl else ""),
            "bench": bname, "zone": zone, "cat": cat, "esg": esg,
            "pea": c.get("FUND_PEA"), "free": True,
            "px": sig(px, 7), "navDate": to_date(days[-1]).isoformat(),
            "start": to_date(days[0]).isoformat(),
            "bdDate": c.get("FUND_BREAKDOWNS_AS_OF_DATE") or "",
            "perf": perf, "cal": cal, "mdd": drawdowns(days, vals), "mk": markers(days, vals),
            "top10": top10[:10], "topSrc": top_src, "sectors": sectors, "secSrc": sec_src,
            "countries": countries, "ctySrc": cty_src,
            "fam": family(bname, name), "url": product_url(c, isin),
            "_d": days, "_v": vals, "_bd": bdays, "_bv": bvals,
        }
        q = prices.get(isin)
        if q and px and abs(q["px"] / px - 1) < 0.05:
            a["mkt"] = {"px": sig(q["px"], 7), "date": q["date"], "at": q["at"], "sym": q["sym"]}
        elif q:
            print("Cours ignoré pour %s (%s %.2f, VL %.2f) : écart trop grand"
                  % (name, q["sym"], q["px"], px or 0))
        out.append(a)
    return out


# ----------------------------------------------------------------------------
# Actions
# ----------------------------------------------------------------------------

def transform_stocks(stocks, cache):
    out = []
    for s in stocks:
        h = cache.get(s["isin"])
        if not h or len(h.get("d") or []) < 30:
            continue
        days, close, adj = h["d"], h["c"], h["a"]
        perf, cal = perf_metrics(days, adj)
        px = h.get("live") or close[-1]
        if abs(px / close[-1] - 1) > 0.25:
            px = close[-1]
        sym = h.get("sym") or ""
        out.append({
            "id": s["isin"], "k": "act", "isin": s["isin"], "name": s["name"],
            "ticker": sym.split(".")[0], "ter": None, "aum": h.get("cap"), "ccy": "EUR", "type": "",
            "repl": "", "bench": "", "zone": "France" if s["country"] == "France" else "Europe",
            "cat": "Action", "esg": False, "sector": s["sector"], "country": s["country"],
            "pea": s["pea"], "free": False,
            "px": sig(px, 7), "navDate": to_date(days[-1]).isoformat(),
            "start": to_date(days[0]).isoformat(), "bdDate": "",
            "mkt": {"px": sig(px, 7), "date": to_date(days[-1]).isoformat(), "at": h.get("at", ""), "sym": sym},
            "perf": perf, "cal": cal, "mdd": drawdowns(days, adj), "mk": markers(days, adj),
            "top10": [[s["name"], 1]], "topSrc": None, "sectors": [[s["sector"], 1]], "secSrc": None,
            "countries": [[s["country"], 1]], "ctySrc": None,
            "fam": "action " + s["isin"].lower(), "url": "",
            "_d": days, "_v": adj, "_bd": [], "_bv": [],
        })
    return out


# ----------------------------------------------------------------------------
# Séries hebdomadaires communes (moteur de calcul du site)
# ----------------------------------------------------------------------------

def week_of(day):
    return (day - 4) // 7          # semaines du lundi au dimanche


def build_weekly(assets):
    """Aligne tous les actifs sur un calendrier hebdomadaire commun (dernière valeur de chaque semaine)."""
    k_max = max(week_of(a["_d"][-1]) for a in assets)
    k_min = k_max - N_WEEKS + 1
    weeks = [k * 7 + 8 for k in range(k_min, k_max + 1)]      # vendredi de chaque semaine
    last_day = max(a["_d"][-1] for a in assets)
    for a in assets:
        by_week = {}
        for d, v in zip(a["_d"], a["_v"]):
            by_week[week_of(d)] = v
        first = min(by_week)
        cur, arr = None, []
        for k in range(first, k_max + 1):
            cur = by_week.get(k, cur)
            if k >= k_min:
                arr.append(cur)
        a["w0"] = max(first, k_min) - k_min
        a["w"] = arr
        a["wr"] = a["w0"]
        a["proxy"] = None
        a["stale"] = a["_d"][-1] < last_day - 10

    # prolongation de l'historique des parts récentes avec une part plus ancienne du même indice
    by_id = {a["id"]: a for a in assets}
    snap = {a["id"]: (a["w0"], list(a["w"])) for a in assets}
    for a in assets:
        if a["k"] != "etf" or a["w0"] == 0:
            continue
        hint = by_id.get(PROXY_HINTS.get(a["id"]))
        sibs = [hint] if hint else [b for b in assets
                                   if b["k"] == "etf" and b["fam"] == a["fam"] and b["id"] != a["id"]]
        sibs = [b for b in sibs if snap[b["id"]][0] < a["w0"] - 4]
        if not sibs:
            continue
        b = min(sibs, key=lambda x: (snap[x["id"]][0], -(x.get("aum") or 0)))
        b0, bw = snap[b["id"]]
        ratio = a["w"][0] / bw[a["w0"] - b0]
        a["w"] = [v * ratio for v in bw[:a["w0"] - b0]] + a["w"]
        a["w0"] = b0
        a["proxy"] = b["name"]
    for a in assets:
        a["w"] = [sig(v) for v in a["w"]]
    return weeks


# ----------------------------------------------------------------------------
# Écriture du site
# ----------------------------------------------------------------------------

def write_site(assets, weeks, rf, risk=None):
    if not (WEB_DIR / "index.html").exists():
        sys.exit("Dossier web/ introuvable à côté du script.")
    if SITE_DIR.exists():
        shutil.rmtree(str(SITE_DIR))
    shutil.copytree(str(WEB_DIR), str(SITE_DIR))
    hdir = SITE_DIR / "data" / "h"
    if hdir.exists():
        shutil.rmtree(str(hdir))
    hdir.mkdir(parents=True)
    first_day = weeks[0] - 7
    for a in assets:
        i = bisect.bisect_left(a["_d"], first_day)
        j = bisect.bisect_left(a["_bd"], first_day) if a["_bd"] else 0
        h = {"d": a["_d"][i:], "v": [sig(v) for v in a["_v"][i:]],
             "bd": a["_bd"][j:], "bv": [sig(v) for v in a["_bv"][j:]]}
        (hdir / ("%s.js" % a["id"])).write_text(
            "__H(%s,%s);" % (json.dumps(a["id"]), json.dumps(h, separators=(",", ":"))), encoding="utf-8")
    ld = to_date(max(a["_d"][-1] for a in assets))
    core = {
        "generated": datetime.now().strftime("%d/%m/%Y %H:%M"),
        "weeks": weeks,
        "years": [str(y) for y in range(ld.year - 10, ld.year)],
        "rf": rf,
        "assets": [{k: v for k, v in a.items() if not k.startswith("_")} for a in assets],
    }
    (SITE_DIR / "data" / "core.js").write_text(
        "window.DATA=" + json.dumps(core, ensure_ascii=False, separators=(",", ":")) + ";", encoding="utf-8")
    (SITE_DIR / "data" / "risk.js").write_text(
        "window.RISK=" + json.dumps(risk, ensure_ascii=False, separators=(",", ":")) + ";", encoding="utf-8")
    stamp = datetime.now().strftime("%Y%m%d%H%M")
    html = (WEB_DIR / "index.html").read_text(encoding="utf-8").replace("__V__", stamp)
    (SITE_DIR / "index.html").write_text(html, encoding="utf-8")
    return SITE_DIR / "index.html"


def load_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def main():
    ap = argparse.ArgumentParser(description="Construit le site ETF / actions PEA")
    ap.add_argument("--offline", action="store_true", help="reconstruit le site sans réseau")
    ap.add_argument("--prices", action="store_true", help="met à jour seulement les cours de bourse")
    ap.add_argument("--sans-actions", action="store_true", help="ETF uniquement")
    args = ap.parse_args()

    DATA_DIR.mkdir(exist_ok=True)
    raw_p, prices_p = DATA_DIR / "raw.json", DATA_DIR / "prices.json"
    stocks_p, rf_p = DATA_DIR / "stocks.json", DATA_DIR / "rf.json"
    raw, prices = load_json(raw_p, {}), load_json(prices_p, {})
    cache, rf = load_json(stocks_p, {}), load_json(rf_p, None)
    stocks = [] if args.sans_actions else load_stock_list()

    if (args.offline or args.prices) and not raw:
        sys.exit("Pas encore de données : lance d'abord python3 etf_site.py")

    if not args.offline:
        if not args.prices:
            f = HERE / "isins.txt"
            isins = [l.strip() for l in f.read_text().splitlines() if l.strip()] if f.exists() else ISINS
            raw = fetch_all(isins, raw)
            if not raw:
                sys.exit("Aucune donnée Amundi récupérée : l'API a peut-être changé.")
            raw_p.write_text(json.dumps(raw), encoding="utf-8")
            rf = fetch_rf() or rf
            if rf:
                rf_p.write_text(json.dumps(rf), encoding="utf-8")
        new = fetch_prices(raw)
        if new:
            # un cours manquant ponctuellement ne fait pas perdre celui de la veille
            lim = (date.today() - timedelta(days=7)).isoformat()
            for isin, p in prices.items():
                if isin not in new and isin in raw and p.get("date", "") >= lim:
                    new[isin] = p
            prices = new
        prices_p.write_text(json.dumps(prices), encoding="utf-8")
        if stocks:
            cache = fetch_stocks(stocks, cache, quick=args.prices)
            stocks_p.write_text(json.dumps(cache), encoding="utf-8")

    etfs = transform_etfs(raw, prices)
    acts = transform_stocks(stocks, cache)
    assets = etfs + acts
    if not assets:
        sys.exit("Aucun actif exploitable.")
    weeks = build_weekly(assets)
    rf = rf or RF_DEFAULT
    risk = compute_risk(assets, len(weeks))
    out = write_site(assets, weeks, rf, risk)
    n_px = sum(1 for a in etfs if a.get("mkt"))
    n_proxy = sum(1 for a in assets if a.get("proxy"))
    print("%d ETF (%d avec cours de bourse, %d avec historique prolongé), %d actions"
          % (len(etfs), n_px, n_proxy, len(acts)))
    print("Site : %s" % out)


if __name__ == "__main__":
    main()

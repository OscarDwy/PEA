"""
Risque du site : corrélations nettoyées, facteurs et backtest des méthodes.

Tout part des séries hebdomadaires construites par etf_site.py (a["w"], a["w0"]).

Corrélations
  Rendements hebdomadaires sur 5 ans, corrélation calculée sur les semaines communes
  à chaque paire. La matrice est ensuite nettoyée par la théorie des matrices aléatoires
  (Laloux, Cizeau, Bouchaud, Potters 1999) : les valeurs propres qui tombent dans la
  bande de Marchenko-Pastur sont du bruit et sont remplacées par leur moyenne, ce qui
  garde la trace. La bande est recalée sur la variance qui reste une fois les vrais
  facteurs retirés (le marché en premier).

Volatilités
  Sur la dernière année, séparément des corrélations.

Rendements attendus
  Moyenne des 3 dernières années, rapprochée de celle du portefeuille de variance minimale
  par l'estimateur de Bayes-Stein (Jorion 1986) : un titre qui a beaucoup monté par chance
  ne domine plus l'optimisation.

Méthodes comparées dans le backtest
  - meilleur Sharpe : matrice nettoyée et rendements Bayes-Stein (méthode du site)
  - meilleur Sharpe sur la matrice et les rendements bruts (ancienne version du site)
  - variance minimale
  - répartition égale
  - un seul ETF MSCI World
"""

import math

import numpy as np

WIN_CORR = 260          # 5 ans de rendements hebdomadaires pour les corrélations
WIN_VOL = 52            # 1 an pour les volatilités
MIN_WEEKS = 104         # historique minimum pour entrer dans la matrice
BT_WIN = 156            # backtest : 3 ans d'historique à chaque date
BT_STEP = 4             # backtest : on refait le portefeuille toutes les 4 semaines
BT_CAP = 0.25           # backtest : 25 % au plus par ligne

EUROPE = {"france", "germany", "united kingdom", "netherlands", "switzerland", "spain", "italy",
          "sweden", "denmark", "finland", "norway", "belgium", "ireland", "austria", "portugal",
          "greece", "luxembourg", "poland"}
EMERGING = {"china", "india", "taiwan", "korea", "south korea", "korea, republic of", "brazil",
            "south africa", "saudi arabia", "mexico", "indonesia", "thailand", "malaysia",
            "united arab emirates", "turkey", "chile", "kuwait", "qatar", "philippines",
            "hungary", "czech republic", "egypt", "colombia", "peru", "hong kong"}

# caractéristiques qui servent à donner un nom aux facteurs : (nom, fonction actif -> part)
def _share(rows, names):
    if not rows:
        return None
    return sum(w for n, w in rows if str(n).lower() in names)


TRAITS = [
    ("les États-Unis", lambda a: _share(a.get("countries"), {"united states", "usa"})),
    ("l'Europe", lambda a: _share(a.get("countries"), EUROPE)),
    ("les pays émergents", lambda a: _share(a.get("countries"), EMERGING)),
    ("le Japon", lambda a: _share(a.get("countries"), {"japan"})),
    ("la technologie", lambda a: _share(a.get("sectors"), {"information technology", "technology"})),
    ("la finance", lambda a: _share(a.get("sectors"), {"financials"})),
    ("la santé", lambda a: _share(a.get("sectors"), {"health care"})),
    ("l'énergie et les matières premières",
     lambda a: _share(a.get("sectors"), {"energy", "materials", "basic materials"})),
    ("les valeurs défensives",
     lambda a: _share(a.get("sectors"), {"consumer staples", "utilities", "telecommunications"})),
]


# ----------------------------------------------------------------------------
# Séries
# ----------------------------------------------------------------------------

def returns_matrix(assets, n_weeks):
    """Rendements hebdomadaires, une ligne par actif, NaN avant le début de l'historique."""
    R = np.full((len(assets), n_weeks), np.nan)
    for i, a in enumerate(assets):
        w = np.array(a["w"], dtype=float)
        r = w[1:] / w[:-1] - 1
        R[i, a["w0"] + 1:a["w0"] + 1 + len(r)] = r
    return R


def pairwise_corr(X):
    """Corrélations sur les semaines communes à chaque paire (X : actifs x semaines, NaN permis)."""
    m = ~np.isnan(X)
    Z = np.where(m, X, 0.0)
    n = m.astype(float) @ m.T.astype(float)
    sx = Z @ m.T.astype(float)                  # somme de x_i sur les semaines communes avec j
    sxx = (Z * Z) @ m.T.astype(float)
    sxy = Z @ Z.T
    with np.errstate(invalid="ignore", divide="ignore"):
        cov = sxy / n - (sx / n) * (sx.T / n)
        var_i = sxx / n - (sx / n) ** 2
        C = cov / np.sqrt(var_i * var_i.T)
    np.fill_diagonal(C, 1.0)
    return np.clip(np.nan_to_num(C), -1, 1), n


# ----------------------------------------------------------------------------
# Nettoyage
# ----------------------------------------------------------------------------

def clean_corr(C, n_obs):
    """Nettoyage par Marchenko-Pastur. Renvoie (C nettoyée, valeurs propres, vecteurs propres,
    nombre de vrais facteurs, borne haute du bruit)."""
    N = C.shape[0]
    lam, V = np.linalg.eigh(C)
    lam, V = lam[::-1], V[:, ::-1]
    q = N / float(n_obs)
    # le marché (première valeur propre) emporte une part de la variance : le bruit n'a que le reste
    sigma2 = max(1e-6, 1 - lam[0] / N)
    edge = sigma2 * (1 + math.sqrt(q)) ** 2
    k = min(int((lam > edge).sum()), max(1, N // 10))
    k = max(k, 1)
    clean = lam.copy()
    clean[k:] = lam[k:].mean()                  # même trace qu'avant
    Cc = (V * clean) @ V.T
    d = np.sqrt(np.diag(Cc))
    Cc = Cc / np.outer(d, d)
    np.fill_diagonal(Cc, 1.0)
    return Cc, lam, V, k, edge


def name_factors(assets, lam, V, k, N):
    """Facteurs au-dessus du bruit, avec un nom tiré des pays et secteurs des titres."""
    traits = [(name, np.array([f(a) if f(a) is not None else np.nan for a in assets], dtype=float))
              for name, f in TRAITS]
    out = []
    for j in range(k):
        v = V[:, j].copy()
        label, r_best, trait = None, 0.0, None
        if (v > 0).mean() > 0.9 or (v < 0).mean() > 0.9:
            if v.sum() < 0:
                v = -v
            label = "Le marché"
        else:
            for name, x in traits:
                ok = ~np.isnan(x)
                if ok.sum() < 10 or np.std(x[ok]) < 1e-9:
                    continue
                r = np.corrcoef(v[ok], x[ok])[0, 1]
                if abs(r) > abs(r_best):
                    r_best, label = r, name
            if label and abs(r_best) >= 0.45:
                if r_best < 0:
                    v = -v
                trait = label
                label = "%s%s contre le reste" % (label[0].upper(), label[1:])
            else:
                if v[np.argmax(np.abs(v))] < 0:
                    v = -v
                label = "Facteur %d (mélange de pays et secteurs)" % (j + 1)
        order = np.argsort(v)
        out.append({
            "label": label, "trait": trait, "share": round(float(lam[j] / N), 4), "lam": round(float(lam[j]), 4),
            "v": [round(float(x), 4) for x in v],
            "plus": [assets[i]["id"] for i in order[::-1][:4]],
            "minus": [assets[i]["id"] for i in order[:4]] if label != "Le marché" else [],
        })
    return out


# ----------------------------------------------------------------------------
# Rendements attendus
# ----------------------------------------------------------------------------

def bayes_stein(mu, S, T):
    """Rendements moyens rapprochés de celui du portefeuille de variance minimale (Jorion 1986).
    Plus les écarts entre titres sont petits face au bruit, plus on les rapproche.
    mu et S en unités hebdomadaires, T = nombre de semaines. Renvoie (mu corrigé, part retirée)."""
    N = len(mu)
    Si = np.linalg.pinv(S)
    one = np.ones(N)
    w0 = Si @ one / (one @ Si @ one)
    mu0 = float(w0 @ mu)
    d = mu - mu0
    q = T * float(d @ Si @ d)
    k = (N + 2) / ((N + 2) + q) if q > 0 else 1.0
    return mu0 + (1 - k) * d, k


# ----------------------------------------------------------------------------
# Optimisation sous contraintes : 0 <= w <= cap, somme = 1
# ----------------------------------------------------------------------------

def project(v, lo, hi):
    """Projection sur {lo <= w <= hi, somme(w) = 1} (recherche par dichotomie du décalage)."""
    a, b = (v - hi).min() - 1, (v - lo).max() + 1
    for _ in range(50):
        t = (a + b) / 2
        if np.clip(v - t, lo, hi).sum() > 1:
            a = t
        else:
            b = t
    return np.clip(v - (a + b) / 2, lo, hi)


def _fista(grad, L, w, lo, hi, iters=500, tol=1e-8):
    """Gradient projeté accéléré pour une fonction convexe à minimiser."""
    y, t = w.copy(), 1.0
    for _ in range(iters):
        w_new = project(y - grad(y) / L, lo, hi)
        t_new = (1 + math.sqrt(1 + 4 * t * t)) / 2
        y = w_new + (t - 1) / t_new * (w_new - w)
        done = np.abs(w_new - w).max() < tol
        w, t = w_new, t_new
        if done:
            break
    return w


def frontier(S, s, gamma, lo, hi, w0=None):
    """min wSw - gamma * w.s : variance minimale (gamma = 0), puis de plus en plus de risque."""
    n = len(s)
    w = project(np.full(n, 1.0 / n), lo, hi) if w0 is None else w0
    L = 2 * np.linalg.eigvalsh(S)[-1] + 1e-12
    return _fista(lambda x: 2 * S @ x - gamma * s, L, w, lo, hi)


def div_ratio(w, S, s):
    v = w @ S @ w
    return float(w @ s / math.sqrt(v)) if v > 0 else 0.0


def _ascent(f, grad, w, lo, hi, iters=200):
    """Montée de gradient projetée avec pas adaptatif (fonction à maximiser)."""
    step, fw = 0.1, f(w)
    for _ in range(iters):
        g = grad(w)
        g = g / (np.abs(g).max() + 1e-12)
        while step > 1e-7:
            w_new = project(w + step * g, lo, hi)
            f_new = f(w_new)
            if f_new > fw + 1e-12:
                break
            step /= 2
        else:
            break
        if np.abs(w_new - w).max() < 1e-7:
            w, fw = w_new, f_new
            break
        w, fw, step = w_new, f_new, step * 1.5
    return w


def max_sharpe_past(S, mu, lo, hi):
    """Sharpe maximal avec les rendements moyens passés (l'ancienne méthode du site)."""
    n = len(mu)

    def f(w):
        return float(w @ mu / math.sqrt(w @ S @ w))

    def grad(w):
        v = w @ S @ w
        return mu / math.sqrt(v) - (w @ mu) * (S @ w) / v ** 1.5
    return _ascent(f, grad, project(np.full(n, 1.0 / n), lo, hi), lo, hi)


# ----------------------------------------------------------------------------
# Backtest
# ----------------------------------------------------------------------------

def _universe_bt(assets):
    """Un ETF par indice (la part au plus long historique), sans levier ni short."""
    best = {}
    for i, a in enumerate(assets):
        if a["k"] != "etf" or a.get("cat") == "Levier / short" or a.get("pea") is False:
            continue
        b = best.get(a["fam"])
        if b is None or (a["w0"], a.get("type") != "Acc") < (assets[b]["w0"], assets[b].get("type") != "Acc"):
            best[a["fam"]] = i
    return sorted(best.values())


def _world(assets, idx):
    bad = ("hedg", "esg", "screened", "climate", "sri", "equal", "min vol", "momentum", "value", "quality",
           "small", "leverag", "paris", "ctb", "pab")
    cands = []
    for i in idx:
        txt = (assets[i]["name"] + " " + (assets[i].get("bench") or "")).lower()
        if (("msci world" in txt or " monde" in txt) and assets[i].get("cat") == "Indice large"
                and not any(b in txt for b in bad)):
            cands.append(i)
    print("ETF MSCI World pour le backtest : %s" % (", ".join(assets[i]["name"] for i in cands) or "aucun"))
    return min(cands, key=lambda i: assets[i]["w0"]) if cands else None


def _stats(r, rf):
    if len(r) < 26:
        return None
    v = np.cumprod(1 + r)
    years = len(r) / 52.18
    ann = v[-1] ** (1 / years) - 1
    vol = r.std(ddof=1) * math.sqrt(52)
    peak = np.maximum.accumulate(np.concatenate([[1], v]))
    mdd = (np.concatenate([[1], v]) / peak - 1).min()
    sh = (r.mean() * 52 - rf) / vol if vol > 0 else None
    return {"ann": round(ann, 4), "vol": round(vol, 4), "mdd": round(float(mdd), 4),
            "sh": round(sh, 3) if sh is not None else None}


def backtest(assets, R, rf):
    idx = _universe_bt(assets)
    if len(idx) < 6:
        return None
    T = R.shape[1]
    world = _world(assets, idx)
    methods = [("sharpe", "Meilleur Sharpe (méthode du site)"), ("past", "Meilleur Sharpe, ancienne version"),
               ("minvar", "Le plus protégé (variance minimale)"), ("eq", "Répartition égale"),
               ("world", "Un seul ETF MSCI World")]
    start = None
    for t in range(BT_WIN + 1, T):
        if sum(1 for i in idx if not np.isnan(R[i, t - BT_WIN:t]).any()) >= 8:
            start = t
            break
    if start is None or T - start < 52:
        return None
    rets = {m: [] for m, _ in methods}
    turn = {m: [] for m, _ in methods}
    prev = {m: None for m, _ in methods}
    t = start
    while t < T:
        live = [i for i in idx if not np.isnan(R[i, t - BT_WIN:t]).any()]
        X = R[live, t - BT_WIN:t]
        C, _ = pairwise_corr(X)
        Cc = clean_corr(C, BT_WIN)[0]
        s = R[live, t - WIN_VOL:t].std(axis=1, ddof=1) * math.sqrt(52)
        S = Cc * np.outer(s, s)
        n = len(live)
        lo, hi = np.zeros(n), np.full(n, max(BT_CAP, 1.0 / n))
        mu = np.nanmean(X, axis=1)
        mu_bs, _ = bayes_stein(mu, S / 52, BT_WIN)
        S_raw = np.cov(X) * 52
        W = {
            "sharpe": max_sharpe_past(S, mu_bs * 52 - rf, lo, hi),
            "past": max_sharpe_past(S_raw, mu * 52 - rf, lo, hi),
            "minvar": frontier(S, s, 0.0, lo, hi),
            "eq": np.full(n, 1.0 / n),
        }
        if world is not None and world in live:
            W["world"] = np.eye(n)[live.index(world)]
        end = min(t + BT_STEP, T)
        for m, _ in methods:
            if m not in W:
                rets[m].extend([np.nan] * (end - t))
                continue
            w = W[m].copy()
            full = np.zeros(len(assets))
            full[live] = w
            if prev[m] is not None:
                turn[m].append(float(np.abs(full - prev[m]).sum() / 2))
            for u in range(t, end):
                r = np.nan_to_num(R[live, u])
                pr = float(w @ r)
                rets[m].append(pr)
                w = w * (1 + r) / (1 + pr)
            full = np.zeros(len(assets))
            full[live] = w
            prev[m] = full
        t = end
    out = {"start": start, "step": BT_STEP, "win": BT_WIN, "cap": BT_CAP, "n": len(idx), "methods": []}
    for m, label in methods:
        r = np.array(rets[m])
        ok = ~np.isnan(r)
        if ok.sum() < 52:
            continue
        first = int(np.argmax(ok))
        r = r[first:]
        r = np.nan_to_num(r)
        st = _stats(r, rf)
        idxv = np.concatenate([[100], 100 * np.cumprod(1 + r)])
        out["methods"].append({"id": m, "label": label, "from": start + first, "stats": st,
                               "turnover": round(float(np.mean(turn[m])), 3) if turn[m] else None,
                               "v": [round(float(x), 2) for x in idxv]})
    return out


# ----------------------------------------------------------------------------
# Point d'entrée
# ----------------------------------------------------------------------------

def compute(assets, n_weeks, rf):
    """Données de risque pour le site."""
    R = returns_matrix(assets, n_weeks)
    T = R.shape[1]
    win = R[:, max(0, T - WIN_CORR):]
    have = (~np.isnan(win)).sum(axis=1)
    keep = [i for i in range(len(assets))
            if have[i] >= min(MIN_WEEKS, win.shape[1] - 1) and assets[i].get("cat") != "Levier / short"]
    sub = [assets[i] for i in keep]
    X = win[keep]
    C, n = pairwise_corr(X)
    n_obs = float(np.median(n[np.triu_indices(len(keep), 1)])) if len(keep) > 1 else win.shape[1]
    Cc, lam, V, k, edge = clean_corr(C, n_obs)
    vol = []
    for i in keep:
        r = R[i, T - WIN_VOL:]
        r = r[~np.isnan(r)]
        vol.append(round(float(r.std(ddof=1) * math.sqrt(52)), 4) if len(r) > 10 else None)
    factors = name_factors(sub, lam, V, k, len(keep))
    # rendements attendus : 3 ans de rendements hebdomadaires, corrigés par Bayes-Stein
    mu_raw = np.array([np.nanmean(R[i, T - BT_WIN:]) if (~np.isnan(R[i, T - BT_WIN:])).sum() > 26 else np.nan
                       for i in keep])
    ok = ~np.isnan(mu_raw) & np.array([v is not None for v in vol])
    mu = np.full(len(keep), np.nan)
    shrink = None
    if ok.sum() > 3:
        sv = np.array([v or 0 for v in vol])[ok]
        S_ok = Cc[np.ix_(ok, ok)] * np.outer(sv, sv) / 52
        mu_ok, shrink = bayes_stein(mu_raw[ok], S_ok, BT_WIN)
        mu[ok] = mu_ok * 52
    tri = Cc[np.triu_indices(len(keep), 1)]
    bt = backtest(assets, R, rf)
    print("Risque : %d titres, %d facteurs au-dessus du bruit (borne %.2f, N/T = %.2f)"
          % (len(keep), k, edge, len(keep) / n_obs))
    if shrink is not None:
        print("Rendements attendus : %.0f %% de l'écart entre titres retiré (Bayes-Stein)" % (100 * shrink))
    for f in factors:
        print("   %-45s %4.1f %% du risque" % (f["label"], 100 * f["share"]))
    if bt:
        for m in bt["methods"]:
            s = m["stats"]
            print("   backtest %-26s %5.1f %%/an  vol %4.1f %%  perte max %5.1f %%  Sharpe %s"
                  % (m["label"], 100 * s["ann"], 100 * s["vol"], 100 * s["mdd"], s["sh"]))
    return {
        "ids": [a["id"] for a in sub],
        "vol": vol,
        "mu": [round(float(x), 4) if not np.isnan(x) else None for x in mu],
        "shrink": round(float(shrink), 3) if shrink is not None else None,
        "corr": [round(float(x), 3) for x in tri],
        "nObs": round(n_obs), "edge": round(float(edge), 3), "k": k,
        "lam": [round(float(x), 4) for x in lam[:k]],
        "factors": factors,
        "bt": bt,
    }

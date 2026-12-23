"""
Risque du site : corrélations nettoyées et facteurs.

Tout part des séries hebdomadaires construites par etf_site.py (a["w"], a["w0"]).

Corrélations
  Rendements hebdomadaires sur 5 ans, corrélation calculée sur les semaines communes
  à chaque paire. La matrice est ensuite nettoyée par la théorie des matrices aléatoires
  (Laloux, Cizeau, Bouchaud, Potters 1999) : les valeurs propres qui tombent dans la
  bande de Marchenko-Pastur sont du bruit et sont remplacées par leur moyenne, ce qui
  garde la trace. La bande est recalée sur la variance qui reste une fois le marché retiré.

Facteurs
  Les vecteurs propres au-dessus du bruit, nommés d'après les pays et secteurs des titres.
"""

import math

import numpy as np

WIN_CORR = 260          # 5 ans de rendements hebdomadaires pour les corrélations
WIN_VOL = 52            # 1 an pour les volatilités
MIN_WEEKS = 104         # historique minimum pour entrer dans la matrice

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
# Point d'entrée
# ----------------------------------------------------------------------------

def compute(assets, n_weeks):
    """Données de risque pour le site."""
    R = returns_matrix(assets, n_weeks)
    T = R.shape[1]
    win = R[:, max(0, T - WIN_CORR):]
    have = (~np.isnan(win)).sum(axis=1)
    keep = [i for i in range(len(assets))
            if have[i] >= min(MIN_WEEKS, win.shape[1] - 1)
            and assets[i].get("cat") not in ("Levier / short", "Obligations / monétaire")]
    sub = [assets[i] for i in keep]
    C, n = pairwise_corr(win[keep])
    n_obs = float(np.median(n[np.triu_indices(len(keep), 1)])) if len(keep) > 1 else win.shape[1]
    _, lam, V, k, edge = clean_corr(C, n_obs)
    vol = []
    for i in keep:
        r = R[i, T - WIN_VOL:]
        r = r[~np.isnan(r)]
        vol.append(round(float(r.std(ddof=1) * math.sqrt(52)), 4) if len(r) > 10 else None)
    factors = name_factors(sub, lam, V, k, len(keep))
    print("Risque : %d titres, %d facteurs au-dessus du bruit (borne %.2f, N/T = %.2f)"
          % (len(keep), k, edge, len(keep) / n_obs))
    for f in factors:
        print("   %-45s %4.1f %% du risque" % (f["label"], 100 * f["share"]))
    return {"ids": [a["id"] for a in sub], "vol": vol, "nObs": round(n_obs),
            "edge": round(float(edge), 3), "k": k, "factors": factors}

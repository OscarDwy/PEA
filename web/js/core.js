"use strict";
/* ==========================================================================
   Socle commun : données, formats, état enregistré, frais, moteur de calcul
   ========================================================================== */

const A = DATA.assets;
const N = A.length;
const BY = new Map(A.map(a => [a.id, a]));
A.forEach((a, i) => { a.i = i; });
const T = DATA.weeks.length;
const VER = DATA.generated.replace(/\D/g, "");
const FAM = new Map();
A.forEach(a => { if (!FAM.has(a.fam)) FAM.set(a.fam, []); FAM.get(a.fam).push(a); });

/* Secteurs et pays : les sources les donnent en anglais */
const FR = {"information technology": "Technologie", "technology": "Technologie", "financials": "Finance", "industrials": "Industrie", "health care": "Santé",
  "consumer discretionary": "Conso. cyclique", "consumer staples": "Conso. de base", "energy": "Énergie", "materials": "Matériaux", "basic materials": "Matériaux",
  "utilities": "Services publics", "communication services": "Communication", "telecommunications": "Télécoms", "real estate": "Immobilier",
  "others": "Autres", "other": "Autres", "cash": "Liquidités",
  "united states": "États-Unis", "usa": "États-Unis", "germany": "Allemagne", "united kingdom": "Royaume-Uni", "netherlands": "Pays-Bas", "switzerland": "Suisse",
  "spain": "Espagne", "italy": "Italie", "japan": "Japon", "china": "Chine", "india": "Inde", "taiwan": "Taïwan", "korea": "Corée du Sud", "south korea": "Corée du Sud",
  "korea, republic of": "Corée du Sud", "brazil": "Brésil", "sweden": "Suède", "denmark": "Danemark", "finland": "Finlande", "norway": "Norvège", "belgium": "Belgique",
  "ireland": "Irlande", "austria": "Autriche", "greece": "Grèce", "australia": "Australie", "singapore": "Singapour", "mexico": "Mexique", "south africa": "Afrique du Sud",
  "saudi arabia": "Arabie saoudite", "united arab emirates": "Émirats arabes unis", "poland": "Pologne", "turkey": "Turquie", "indonesia": "Indonésie", "thailand": "Thaïlande",
  "malaysia": "Malaisie", "israel": "Israël", "new zealand": "Nouvelle-Zélande", "chile": "Chili", "kuwait": "Koweït", "hungary": "Hongrie", "czech republic": "Tchéquie",
  "egypt": "Égypte", "colombia": "Colombie", "peru": "Pérou"};
const frName = n => FR[String(n || "").toLowerCase()] || n;
A.forEach(a => {
  ["sectors", "countries"].forEach(f => { a[f] = (a[f] || []).map(([n, w]) => [frName(n), w]); });
  if (a.sector) a.sector = frName(a.sector);
  if (a.country) a.country = frName(a.country);
});

/* Couleurs des séries (palette validée pour fond sombre et daltonisme, ordre fixe) */
const SER = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#0ca30c", "#9085e9", "#e66767"];
const GREY = "#7d8896";

/* ---------- formats ---------- */
const nf = (v, d) => v.toLocaleString("fr-FR", {minimumFractionDigits: d, maximumFractionDigits: d});
const ok = v => v != null && isFinite(v);
const pct = (v, d = 2) => !ok(v) ? "–" : (v > 0 ? "+" : "") + nf(v * 100, d) + "\u00a0%";
const pctAbs = (v, d = 1) => !ok(v) ? "–" : nf(v * 100, d) + "\u00a0%";
const num = (v, d = 2) => !ok(v) ? "–" : nf(v, d);
const eur = v => !ok(v) ? "–" : nf(v, 0) + " €";
const eur2 = v => !ok(v) ? "–" : nf(v, 2) + " €";
const sgn = (v, f) => !ok(v) ? "–" : (v > 0 ? "+" : "") + f(v);
const cls = v => !ok(v) ? "muted" : v >= 0 ? "pos" : "neg";
const aumF = v => !ok(v) ? "–" : v >= 1e11 ? nf(v / 1e9, 0) + "\u00a0Md€" : v >= 1e9 ? nf(v / 1e9, 1) + "\u00a0Md€" : nf(v / 1e6, 0) + "\u00a0M€";
const terF = v => !ok(v) ? "–" : nf(v, 2) + " %";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const dmy = d => d ? d.split("-").reverse().join("/") : "";
const short = n => n.replace(/^Amundi\s+(IS\s+)?/i, "").replace(/\s+UCITS ETF/i, "").replace(/\s+-\s+/g, " ").replace(/\s+/g, " ").trim();
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const dayOf = iso => Math.floor(Date.parse(iso + "T00:00:00Z") / 864e5);
const dateOfDay = d => new Date(d * 864e5).toLocaleDateString("fr-FR", {timeZone: "UTC"});
const $ = id => document.getElementById(id);

const TIP = {
  sharpe: "Sharpe : (rendement moyen annualisé − taux sans risque) ÷ volatilité, sur rendements hebdomadaires. Il mesure le rendement obtenu par unité de risque : plus il est haut, mieux c'est.",
  vol: "Volatilité : ampleur des variations de prix sur un an, calculée sur les rendements hebdomadaires. Plus elle est haute, plus le prix bouge, dans les deux sens.",
  mu: "Rendement moyen annualisé sur la période (moyenne des rendements hebdomadaires × 52). C'est le numérateur du Sharpe.",
  mdd: "Perte max : la pire baisse entre un plus haut et le plus bas qui a suivi, sur la période.",
  ter: "TER : frais de gestion annuels de l'ETF, déjà prélevés dans son prix.",
  aum: "Encours : taille du fonds. Un gros encours va souvent avec une meilleure liquidité.",
  cap: "Capitalisation boursière de l'entreprise.",
  ytd: "Performance depuis le 1er janvier.",
  hi52: "Écart entre le dernier prix et le plus haut des 52 dernières semaines.",
  lo52: "Écart entre le dernier prix et le plus bas des 52 dernières semaines.",
  ath: "Écart entre le dernier prix et le plus haut de l'historique disponible.",
  ma200: "Écart avec la moyenne des 200 derniers jours de cotation. Positif : le prix est au-dessus de sa tendance de fond.",
  corr: "Corrélation sur un an, de −1 à 1. Proche de 1, les deux titres montent et baissent ensemble et se diversifient peu.",
  terpf: "Moyenne des TER pondérée par le poids de chaque ligne (0 pour une action), et coût annuel correspondant.",
  dep: "Total versé sur le PEA. Le PEA 18-25 ans est plafonné à 20 000 € de versements.",
  rf: "Taux sans risque : ce que rapporte un placement sans risque en euros (€STR). Par défaut, la moyenne sur la période choisie. Tu peux saisir ta propre valeur.",
  solid: "Le même achat, évalué sur 1, 3 et 5 ans. Une proposition solide améliore l'objectif sur chaque période disponible, pas seulement sur celle choisie.",
  twr: "Performance réelle de tes placements, corrigée de l'effet des versements (méthode pondérée par le temps).",
  pru: "Prix de revient unitaire : prix moyen payé pour une part, frais compris.",
  hist: "Période passée sur laquelle sont mesurés le rendement, la volatilité et le Sharpe qui servent au classement.",
  crit: "Tes règles personnelles : pays ou secteurs à éviter ou à limiter, titres à écarter. Elles s'appliquent à toutes les propositions du site.",
  dist: "Part du portefeuille qu'il faudrait déplacer pour coller exactement à ta cible. 0 % : tu y es.",
  ret: "Rendement moyen des 3 dernières années, corrigé pour ne pas surestimer les titres qui ont monté par chance (méthode de Bayes-Stein). Une estimation, pas une promesse.",
  bad: "La baisse à laquelle s'attendre environ une année sur vingt : 1,65 fois la volatilité. Une estimation, pas un plancher."
};
const q = (k, right) => `<span class="q${right ? " tipr" : ""}" data-tip="${TIP[k]}">?</span>`;

/* ---------- état enregistré dans le navigateur ---------- */
const STORE = "pea.v2";
const CRIT0 = () => ({rules: [], excl: [], noTheme: false, accOnly: false, terMax: null});
const DEFAULTS = () => ({
  v: 2, favs: [], tx: [],
  target: [],                                                   // ma cible : [{id, w}] (w en %)
  sc: {list: [{name: "Scénario 1", lines: [], init: false}], active: 0},
  set: {rf: null, add: 500, win: 3, stocks: false, sells: false, crit: CRIT0(),
    method: "sharpe", slider: null, locks: [], cap: 0.4, maxNew: 3, moreOpen: false}
});
/* complète un état lu (navigateur ou fichier importé) avec les réglages apparus depuis */
function normalize(s) {
  const def = DEFAULTS();
  s.set = Object.assign(def.set, s.set || {});
  s.set.crit = Object.assign(CRIT0(), s.set.crit || {});
  s.set.crit.rules = (s.set.crit.rules || []).filter(r => r && r.n && (r.f === "countries" || r.f === "sectors"));
  s.set.crit.excl = s.set.crit.excl || [];
  s.sc = s.sc && s.sc.list && s.sc.list.length ? s.sc : def.sc;
  s.favs = s.favs || []; s.tx = s.tx || [];
  s.target = Array.isArray(s.target) ? s.target.filter(x => x && x.id) : [];
  if (!s.target.length && s.sc.target != null && s.sc.list[s.sc.target]) {     // ancienne cible : un scénario désigné
    const l = s.sc.list[s.sc.target].lines.filter(x => x.id && x.amt > 0), tot = l.reduce((t, x) => t + x.amt, 0);
    if (tot) s.target = l.map(x => ({id: x.id, w: Math.round(x.amt / tot * 100)}));
  }
  delete s.sc.target;
  return s;
}
let S = (() => {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(STORE)); } catch (e) { /* stockage indisponible */ }
  if (!s) {
    s = DEFAULTS();
    try {                                  // reprise des données de l'ancienne version du site
      const old = JSON.parse(localStorage.getItem("etfpea.v1"));
      if (old) {
        s.favs = old.favs || [];
        const d = today();
        const lines = (old.pf && old.pf.lines || []).filter(l => l.isin && l.parts > 0);
        const dep = old.pf && +old.pf.deposits || 0;
        if (dep > 0) s.tx.push({u: "m0", k: "D", d, m: dep});
        lines.forEach((l, i) => s.tx.push({u: "m" + (i + 1), k: "A", d, id: l.isin, q: l.parts, p: +l.pru || (BY.get(l.isin) ? PX(BY.get(l.isin)) : 0), f: 0}));
      }
    } catch (e) { /* rien à reprendre */ }
  }
  return normalize(s);
})();
const favs = new Set(S.favs);
function save() { S.favs = [...favs]; try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* idem */ } }
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- prix et frais (BoursoBank, formule Découverte, sur un PEA) ---------- */
function PX(a) { return a ? (a.mkt && a.mkt.px != null ? a.mkt.px : a.px) : null; }
const pxSrc = a => a.mkt ? `Cours du ${dmy(a.mkt.date)}${a.mkt.at ? ` (relevé le ${a.mkt.at})` : ""}` : `Valeur liquidative Amundi du ${dmy(a.navDate)} (cours de bourse indisponible)`;
const FEES = {
  minBuy: 100,                                                  // montant minimum d'un ordre d'achat sur PEA
  std: amt => Math.round(Math.min(amt <= 500 ? 1.99 : amt * 0.006, amt * 0.005) * 100) / 100,   // plafond PEA : 0,5 %
  text: "Frais BoursoBank Découverte sur PEA : 0 € à l'achat des ETF BoursoMarkets, sinon 1,99 € jusqu'à 500 € puis 0,6 %, plafonnés à 0,5 % de l'ordre. Ordre d'achat de 100 € minimum."
};
const buyFee = (a, amt) => a.free ? 0 : FEES.std(amt);
const sellFee = (a, amt) => FEES.std(amt);
/* plus grand nombre de parts achetables avec ce budget, frais compris (0 si l'ordre minimum n'est pas atteint) */
function fit(a, cash) {
  const p = PX(a);
  if (!p || cash < FEES.minBuy) return null;
  let n = Math.floor(cash / p + 1e-9);
  while (n > 0 && n * p + buyFee(a, n * p) > cash + 1e-9) n--;
  if (n <= 0 || n * p < FEES.minBuy - 1e-9) return null;
  const amt = n * p;
  return {a, n, amt, fee: buyFee(a, amt)};
}

/* ---------- portefeuille déduit du journal d'opérations ---------- */
function portfolio(tx) {
  tx = tx || S.tx;
  const pos = new Map();
  let dep = 0, cash = 0, hasDep = false, fees = 0;
  const sorted = tx.map((t, i) => [t, i]).sort((x, y) => x[0].d < y[0].d ? -1 : x[0].d > y[0].d ? 1 : x[1] - y[1]).map(x => x[0]);
  for (const t of sorted) {
    if (t.k === "D") { dep += t.m; cash += t.m; hasDep = true; continue; }
    const p = pos.get(t.id) || {q: 0, cost: 0};
    if (t.k === "A") { p.q += t.q; p.cost += t.q * t.p + (t.f || 0); cash -= t.q * t.p + (t.f || 0); }
    else if (t.k === "V") { const qs = Math.min(t.q, p.q), pru = p.q > 0 ? p.cost / p.q : 0; p.cost -= pru * qs; p.q -= qs; cash += t.q * t.p - (t.f || 0); }
    fees += t.f || 0;
    pos.set(t.id, p);
  }
  const rows = [];
  pos.forEach((p, id) => { const a = BY.get(id); if (a && p.q > 1e-9 && PX(a)) rows.push({a, q: p.q, cost: p.cost, pru: p.cost / p.q, px: PX(a), value: p.q * PX(a)}); });
  rows.sort((x, y) => y.value - x.value);
  const total = rows.reduce((s, r) => s + r.value, 0);
  rows.forEach(r => { r.w = total ? r.value / total : 0; r.pnl = r.value - r.cost; });
  const cost = rows.reduce((s, r) => s + r.cost, 0);
  return {rows, total, cost, pnl: total - cost, dep, hasDep, fees, cash: hasDep ? Math.max(0, Math.round(cash * 100) / 100) : 0};
}
const itemsOf = rows => rows.map(r => [r.a, r.w]);

/* ==========================================================================
   Moteur : rendements hebdomadaires, moyennes, covariances, Sharpe
   ========================================================================== */
const WIN = {1: 52, 3: 156, 5: 260};
const RET = A.map(a => {
  const r = new Float64Array(T).fill(NaN);
  for (let t = Math.max(1, a.w0 + 1); t < T; t++) { const k = t - a.w0; if (k < a.w.length) r[t] = a.w[k] / a.w[k - 1] - 1; }
  return r;
});
const maxWeeks = a => T - 1 - a.w0;                      // nombre de rendements hebdomadaires disponibles
const covers = (a, W) => a.w0 <= T - 1 - W;

const _mom = new Map();
function moments(W) {
  if (_mom.has(W)) return _mom.get(W);
  if (_mom.size > 14) _mom.clear();
  const s = T - W, mu = new Float64Array(N), cov = new Float64Array(N * N), okv = new Uint8Array(N);
  const idx = [], C = [];
  for (let i = 0; i < N; i++) {
    if (!covers(A[i], W)) continue;
    const r = RET[i]; let m = 0;
    for (let t = s; t < T; t++) m += r[t];
    m /= W; mu[i] = m; okv[i] = 1;
    const c = new Float64Array(W);
    for (let t = 0; t < W; t++) c[t] = r[s + t] - m;
    idx.push(i); C.push(c);
  }
  for (let x = 0; x < idx.length; x++) {
    const cx = C[x], i = idx[x];
    for (let y = x; y < idx.length; y++) {
      const cy = C[y]; let v = 0;
      for (let t = 0; t < W; t++) v += cx[t] * cy[t];
      v /= (W - 1);
      const j = idx[y]; cov[i * N + j] = v; cov[j * N + i] = v;
    }
  }
  const out = {W, mu, cov, ok: okv};
  _mom.set(W, out);
  return out;
}
/* taux sans risque annuel pour une fenêtre de W semaines */
function rfOf(W) {
  if (S.set.rf != null && isFinite(S.set.rf)) return S.set.rf;
  const k = W <= 104 ? "52" : W <= 208 ? "156" : "260";
  const v = DATA.rf && DATA.rf.avg ? DATA.rf.avg[k] : null;
  return v != null ? v : (DATA.rf ? DATA.rf.cur : 0.02);
}
/* Statistiques d'un portefeuille [[actif, poids], ...] sur 1, 3 ou 5 ans.
   Si un actif n'a pas assez d'historique, la fenêtre est raccourcie (cut = true). */
function pstats(items, years) {
  items = items.filter(x => x[1] > 0 && maxWeeks(x[0]) >= 26);
  const tw = items.reduce((s, x) => s + x[1], 0);
  if (!items.length || !tw) return null;
  let W = WIN[years] || years, cut = false, lim = null;
  for (const [a] of items) if (maxWeeks(a) < W) { W = maxWeeks(a); cut = true; lim = a; }
  const M = moments(W);
  let m = 0, v = 0;
  for (const [a, w] of items) { m += w / tw * M.mu[a.i]; for (const [b, x] of items) v += w * x / (tw * tw) * M.cov[a.i * N + b.i]; }
  const vol = Math.sqrt(Math.max(v, 0) * 52), rf = rfOf(W);
  return {mu: m * 52, vol, sh: vol > 1e-9 ? (m * 52 - rf) / vol : null, W, cut, lim, rf};
}
const _ast = new Map();
function astats(a, years) {
  const k = a.i + "|" + years + "|" + S.set.rf;
  if (!_ast.has(k)) _ast.set(k, maxWeeks(a) >= WIN[years] ? pstats([[a, 1]], years) : null);
  return _ast.get(k);
}
/* Indice base 100 d'un portefeuille à poids constants, à partir de la semaine t0 (ou du début de l'historique commun) */
function pseries(items, t0) {
  items = items.filter(x => x[1] > 0);
  const tw = items.reduce((s, x) => s + x[1], 0);
  if (!items.length || !tw) return [];
  const s = Math.max(t0 || 0, ...items.map(x => x[0].w0));
  const out = [[s, 100]];
  let v = 100;
  for (let t = s + 1; t < T; t++) {
    let r = 0;
    for (const [a, w] of items) r += w / tw * RET[a.i][t];
    v *= 1 + r; out.push([t, v]);
  }
  return out;
}
function seriesStats(ser) {
  if (ser.length < 3) return {};
  const v = ser.map(p => p[1]), yrs = (ser[ser.length - 1][0] - ser[0][0]) / 52.18;
  let pk = v[0], mdd = 0;
  v.forEach(x => { pk = Math.max(pk, x); mdd = Math.min(mdd, x / pk - 1); });
  const cum = v[v.length - 1] / v[0] - 1;
  const r = v.slice(1).map((x, i) => x / v[i] - 1), m = r.reduce((s, x) => s + x, 0) / r.length;
  const sd = r.length > 4 ? Math.sqrt(r.reduce((s, x) => s + (x - m) * (x - m), 0) / (r.length - 1)) : null;
  return {cum, ann: yrs >= 0.9 ? Math.pow(1 + cum, 1 / yrs) - 1 : null, mdd, vol: sd != null ? sd * Math.sqrt(52) : null};
}
const weekAt = day => { let lo = 0, hi = T - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (DATA.weeks[m] < day) lo = m + 1; else hi = m; } return lo; };
const weekMs = t => DATA.weeks[t] * 864e5;
function corrOf(a, b) {
  const W = Math.min(52, maxWeeks(a), maxWeeks(b));
  if (W < 26) return null;
  const M = moments(W), d = Math.sqrt(M.cov[a.i * N + a.i] * M.cov[b.i * N + b.i]);
  return d > 0 ? M.cov[a.i * N + b.i] / d : null;
}
/* expositions agrégées : field = "sectors" | "countries" | "top10" */
function expo(items, field) {
  const m = new Map(), tw = items.reduce((s, x) => s + x[1], 0) || 1;
  items.forEach(([a, w]) => (a[field] || []).forEach(([n, x]) => m.set(n, (m.get(n) || 0) + w / tw * x)));
  return [...m.entries()].sort((x, y) => y[1] - x[1]);
}
const hhi = rows => { const t = rows.reduce((s, r) => s + r[1], 0); return t ? rows.reduce((s, r) => s + (r[1] / t) * (r[1] / t), 0) : null; };
const topOf = rows => { const t = rows.reduce((s, r) => s + r[1], 0); return rows.length && t ? [rows[0][0], rows[0][1] / t] : null; };
const topF = t => t ? `${esc(t[0])} ${pctAbs(t[1], 0)}` : "–";

/* ---------- critères personnels : pays et secteurs plafonnés, titres écartés ---------- */
const NAMES = {countries: [], sectors: []};                    // noms proposés, les plus présents d'abord
["countries", "sectors"].forEach(f => {
  const m = new Map();
  A.forEach(a => (a[f] || []).forEach(([n, w]) => m.set(n, (m.get(n) || 0) + w * (a.k === "etf" ? 1 : 0.02))));
  NAMES[f] = [...m.entries()].sort((x, y) => y[1] - x[1]).map(x => x[0]).filter(n => n !== "Autres" && n !== "Liquidités");
});
const CRIT_TOL = 0.03;                                         // « aucun » tolère 3 % : poussières d'indice
const shareOf = (a, f, n) => { const rows = a[f]; if (!rows || !rows.length) return null; const x = rows.find(r => r[0] === n); return x ? x[1] : 0; };
function critCtx(crit) {
  crit = crit || S.set.crit;
  const rules = (crit.rules || []).filter(r => r.n), caps = rules.filter(r => r.cap > 0), memo = new Map();
  const excl = new Set((crit.excl || []).map(id => BY.get(id)).filter(Boolean).map(a => a.fam));    // un titre écarté l'est avec les autres parts du même indice
  /* raison pour laquelle un titre est écarté des propositions, ou null */
  const why = a => {
    if (excl.has(a.fam)) return "excl";
    if (a.k === "etf") {
      if (crit.noTheme && (a.cat === "Sectoriel" || a.cat === "Thématique")) return "type";
      if (crit.accOnly && a.type !== "Acc") return "type";
      if (crit.terMax != null && a.ter > crit.terMax + 1e-9) return "frais";
    }
    for (const r of rules) {
      const x = shareOf(a, r.f, r.n);
      if (x == null) return "inconnu";
      if (!(r.cap > 0) && x > CRIT_TOL) return "regle";
    }
    return null;
  };
  /* part de chaque plafond dans un titre */
  const ex = a => { let v = memo.get(a.id); if (!v) { v = caps.map(r => shareOf(a, r.f, r.n) || 0); memo.set(a.id, v); } return v; };
  /* le portefeuille après achat respecte les plafonds, ou ne s'en éloigne pas davantage */
  const capsOK = (hold, lines) => {
    if (!caps.length) return true;
    let V0 = 0, V = 0; const H = caps.map(() => 0), X = caps.map(() => 0);
    hold.forEach(h => { V0 += h.value; ex(h.a).forEach((x, r) => { H[r] += h.value * x; }); });
    V = V0; lines.forEach(l => { V += l.amt; ex(l.a).forEach((x, r) => { X[r] += l.amt * x; }); });
    return caps.every((r, i) => { const af = (H[i] + X[i]) / V, bf = V0 > 0 ? H[i] / V0 : 0; return af <= r.cap + 1e-9 || af <= bf + 1e-9; });
  };
  return {crit, rules, caps, why, ex, capsOK, active: rules.length > 0 || excl.size > 0 || !!crit.noTheme || !!crit.accOnly || crit.terMax != null};
}
const ruleShare = (items, r) => { const t = items.reduce((s, x) => s + x[1], 0) || 1; return items.reduce((s, [a, w]) => s + w / t * (shareOf(a, r.f, r.n) || 0), 0); };
const capLabel = r => r.cap > 0 ? `${r.n} ${nf(r.cap * 100, 0)}\u00a0% max` : `Sans ${r.n}`;

/* ---------- historiques quotidiens, chargés à la demande ---------- */
const _hist = new Map(), _wait = new Map();
window.__H = (id, h) => { _hist.set(id, h); (_wait.get(id) || []).forEach(f => f(h)); _wait.delete(id); };
function loadHist(a) {
  return new Promise(res => {
    if (_hist.has(a.id)) return res(_hist.get(a.id));
    if (_wait.has(a.id)) { _wait.get(a.id).push(res); return; }
    _wait.set(a.id, [res]);
    const fallback = () => {                                    // à défaut : série hebdomadaire embarquée
      const h = {d: [], v: [], bd: [], bv: [], weekly: true};
      for (let t = a.wr; t < T; t++) { h.d.push(DATA.weeks[t]); h.v.push(a.w[t - a.w0]); }
      window.__H(a.id, h);
    };
    const s = document.createElement("script");
    s.src = `data/h/${a.id}.js?v=${VER}`;
    s.onerror = fallback;
    document.head.appendChild(s);
    setTimeout(() => { if (!_hist.has(a.id)) fallback(); }, 6000);
  });
}

/* ==========================================================================
   Éléments d'interface partagés
   ========================================================================== */
const charts = {};
Chart.defaults.color = "#8b97a6";
Chart.defaults.borderColor = "rgba(42,51,64,.9)";
Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
Chart.defaults.font.size = 11;
Chart.defaults.plugins.legend.labels.boxWidth = 10;
Chart.defaults.plugins.legend.labels.boxHeight = 10;
Chart.defaults.plugins.tooltip.backgroundColor = "#0b0f14";
Chart.defaults.plugins.tooltip.borderColor = "#2a3340";
Chart.defaults.plugins.tooltip.borderWidth = 1;

function killChart(key) { if (charts[key]) { charts[key].destroy(); delete charts[key]; } }
/* courbes : series = [{label, data:[{x: ms, y}], color, dash}] */
function lineChart(key, canvas, series, opt) {
  killChart(key);
  if (!canvas) return;
  opt = opt || {};
  const xs = [], ys = [];
  series.forEach(s => s.data.forEach(p => { xs.push(p.x); ys.push(p.y); }));
  const span = xs.length ? (Math.max(...xs) - Math.min(...xs)) / 864e5 : 0, amp = ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
  const xfmt = span < 150 ? {day: "numeric", month: "short", timeZone: "UTC"} : {month: "short", year: "2-digit", timeZone: "UTC"};
  const dec = amp < 4 ? 2 : amp < 20 ? 1 : 0;
  charts[key] = new Chart(canvas, {
    type: "line",
    data: {datasets: series.map(s => ({label: s.label, data: s.data, borderColor: s.color, backgroundColor: s.color,
      borderWidth: s.dash ? 1.5 : 2, borderDash: s.dash ? [5, 4] : [], pointRadius: 0, pointHoverRadius: 4, tension: 0, stepped: s.stepped || false}))},
    options: {responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
      interaction: {mode: "index", intersect: false},
      plugins: {legend: {display: series.length > 1, position: "bottom"},
        tooltip: {callbacks: {title: it => new Date(it[0].parsed.x).toLocaleDateString("fr-FR", {timeZone: "UTC"}),
          label: it => `${it.dataset.label} : ${opt.fmt ? opt.fmt(it.parsed.y) : num(it.parsed.y, 1)}`}}},
      scales: {x: {type: "linear", grid: {display: false}, ticks: {maxTicksLimit: 7,
          callback: v => new Date(v).toLocaleDateString("fr-FR", xfmt)}},
        y: {ticks: {callback: v => nf(v, dec) + (opt.unit || "")}}}}
  });
}
/* barres horizontales groupées : sets = [{label, color, map: Map(nom -> poids)}] */
function groupedBars(key, canvas, labels, sets) {
  killChart(key);
  if (!canvas) return;
  charts[key] = new Chart(canvas, {
    type: "bar",
    data: {labels, datasets: sets.map(s => ({label: s.label, backgroundColor: s.color, borderRadius: 4, maxBarThickness: 14,
      data: labels.map(l => +(((s.map.get(l)) || 0) * 100).toFixed(2))}))},
    options: {indexAxis: "y", responsive: true, maintainAspectRatio: false, animation: false,
      plugins: {legend: {display: sets.length > 1, position: "bottom"},
        tooltip: {callbacks: {label: c => `${c.dataset.label} : ${num(c.parsed.x, 1)} %`}}},
      scales: {x: {ticks: {callback: v => v + " %"}}, y: {grid: {display: false}}}}
  });
}
function barsHTML(rows, max) {
  max = max || Math.max(...rows.map(r => r[1]), 1e-6);
  return `<div class="bars">${rows.map(([n, w]) => `<div class="row"><div class="lb" title="${esc(n)}">${esc(n)}</div>
    <div class="track"><div class="fill" style="width:${Math.max(1, w / max * 100)}%"></div></div><div class="v num">${pctAbs(w)}</div></div>`).join("")
    || '<div class="muted">Non disponible</div>'}</div>`;
}
/* barre de répartition : entries = [[nom, poids]] (au plus 7, le reste regroupé) */
function allocHTML(entries) {
  let e = entries.filter(x => x[1] > 0).sort((x, y) => y[1] - x[1]);
  if (e.length > 7) { const rest = e.slice(6).reduce((s, x) => s + x[1], 0); e = e.slice(0, 6).concat([["Autres", rest]]); }
  const col = (n, i) => n === "Autres" ? GREY : SER[i % SER.length];
  return `<div class="alloc">${e.map(([n, w], i) => `<div style="flex:${Math.max(w, 0.004)};background:${col(n, i)}" title="${esc(n)} : ${pctAbs(w)}">${w >= 0.09 ? pctAbs(w, 0) : ""}</div>`).join("")}</div>
    <div class="legend">${e.map(([n, w], i) => `<div class="li"><i style="background:${col(n, i)}"></i><span title="${esc(n)}">${esc(n)}</span><b class="num">${pctAbs(w)}</b></div>`).join("")}</div>`;
}
function corrColor(c) { if (c == null) return "transparent"; const x = Math.max(0, Math.min(1, (c - 0.3) / 0.7)); return `rgba(57,135,229,${(0.08 + 0.6 * x).toFixed(2)})`; }
function corrTable(list) {
  return `<div style="overflow:auto"><table class="corr"><tr><th></th>${list.map(a => `<th title="${esc(a.name)}">${esc(a.ticker || short(a.name).slice(0, 8))}</th>`).join("")}</tr>
    ${list.map((a, i) => `<tr><th class="rh" title="${esc(a.name)}">${esc(short(a.name)).slice(0, 24)} <span class="muted">${esc(a.ticker || "")}</span></th>${list.map((b, j) => {
      const c = i === j ? null : corrOf(a, b);
      return `<td class="num" style="background:${i === j ? "var(--card2)" : corrColor(c)}">${i === j ? "–" : num(c)}</td>`; }).join("")}</tr>`).join("")}</table></div>`;
}
/* alertes de diversification pour un ensemble de lignes [{a, w}] */
function diversAlerts(rows) {
  const out = [], items = rows.map(r => [r.a, r.w]);
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const x = rows[i].a, y = rows[j].a, c = corrOf(x, y);
    if (x.fam === y.fam) out.push(["w", `<b>${esc(short(x.name))}</b> et <b>${esc(short(y.name))}</b> suivent le même indice : ils font doublon.`]);
    else if (c != null && c >= 0.95) out.push(["w", `<b>${esc(short(x.name))}</b> et <b>${esc(short(y.name))}</b> évoluent presque à l'identique (corrélation ${num(c)}) : ils se diversifient très peu.`]);
  }
  const c = topOf(expo(items, "countries")), s = topOf(expo(items, "sectors"));
  if (c && c[1] > 0.5) out.push(["w", `Plus de la moitié du portefeuille dépend d'un seul pays : <b>${esc(c[0])}</b> (${pctAbs(c[1], 0)}).`]);
  if (s && s[1] > 0.3) out.push(["w", `Le secteur <b>${esc(s[0])}</b> pèse ${pctAbs(s[1], 0)} du portefeuille.`]);
  const big = rows.find(r => r.w > 0.8 && rows.length > 1);
  if (big) out.push(["", `<b>${esc(short(big.a.name))}</b> représente ${pctAbs(big.w, 0)} du portefeuille.`]);
  const noPea = rows.filter(r => r.a.pea === false);
  if (noPea.length) out.push(["w", `${noPea.map(r => `<b>${esc(short(r.a.name))}</b>`).join(", ")} : non éligible au PEA.`]);
  if (!out.length) out.push(["ok", "Aucun doublon ni concentration marquée."]);
  return out.map(([k, t]) => `<div class="alert ${k}">${t}</div>`).join("");
}

/* ---------- sélecteur de titre (champ de recherche avec liste) ---------- */
const kindOf = a => a.k === "act" ? "Action" : (a.type || "ETF");
function pickerHTML(cur, ph) {
  return `<div class="pick"><input class="fld" type="text" autocomplete="off" spellcheck="false" value="${cur ? esc(short(cur.name)) : ""}" placeholder="${ph || "Chercher un ETF ou une action…"}"><div class="picklist" hidden></div></div>`;
}
function bindPicker(root, onPick, filter) {
  const inp = root.querySelector("input"), list = root.querySelector(".picklist");
  const show = () => {
    const s = inp.value.trim().toLowerCase();
    const items = A.filter(a => (!filter || filter(a)) && (!s || (a.name + " " + a.ticker + " " + a.isin + " " + (a.bench || "")).toLowerCase().includes(s)))
      .sort((x, y) => (x.k === y.k ? 0 : x.k === "etf" ? -1 : 1) || x.name.localeCompare(y.name, "fr")).slice(0, 60);
    list.innerHTML = items.map(a => `<div data-id="${a.id}"><span>${esc(short(a.name))}</span><small>${esc(kindOf(a))} · ${esc(a.ticker)}</small></div>`).join("")
      || `<div class="none">Aucun résultat</div>`;
    list.hidden = false;
  };
  inp.addEventListener("focus", () => { inp.select(); show(); });
  inp.addEventListener("input", show);
  list.addEventListener("mousedown", ev => {
    const d = ev.target.closest("[data-id]"); if (!d) return;
    ev.preventDefault();
    const a = BY.get(d.dataset.id); inp.value = short(a.name); list.hidden = true; inp.blur(); onPick(a);
  });
  inp.addEventListener("blur", () => setTimeout(() => { list.hidden = true; }, 150));
}

/* ---------- ouverture / fermeture des panneaux ---------- */
let _onClose = null;                                           // à exécuter à la fermeture du panneau ouvert
function show(id, onClose) {
  _onClose = onClose || null;
  $("veil").classList.add("show");
  ["drawer", "modal", "dialog"].forEach(x => $(x).classList.toggle("show", x === id));
}
function closeAll() {
  ["veil", "drawer", "modal", "dialog"].forEach(x => $(x).classList.remove("show"));
  if (_onClose) { const f = _onClose; _onClose = null; f(); }
}
$("veil").onclick = closeAll;
document.addEventListener("keydown", e => { if (e.key === "Escape") closeAll(); });
let _toastT = null;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(_toastT); _toastT = setTimeout(() => t.classList.remove("show"), 2600); }

/* ---------- onglets ---------- */
let MODE = "explore";
const RENDER = {};                                             // rempli par chaque fichier : RENDER.explore, RENDER.pf
function setMode(m) {
  MODE = m;
  document.body.className = "m-" + m;
  document.querySelectorAll("#modes .mode").forEach(b => b.classList.toggle("on", b.dataset.m === m));
  ["explore", "pf", "an"].forEach(x => { $(x).hidden = x !== m; });
  RENDER[m] && RENDER[m]();
  window.scrollTo(0, 0);
}
document.querySelectorAll("#modes .mode").forEach(b => { b.onclick = () => setMode(b.dataset.m); });

(() => {
  const nav = A.map(a => a.navDate).filter(Boolean).sort().pop();
  $("meta").textContent = `Cours du ${dmy(nav)}`;
  $("meta").title = `${A.filter(a => a.k === "etf").length} ETF, ${A.filter(a => a.k === "act").length} actions · mis à jour le ${DATA.generated}`;
  $("foot").innerHTML = `Sources : amundietf.fr (ETF), Yahoo Finance (cours et actions), BCE (taux sans risque : ${esc(DATA.rf.src)}).
    Les performances passées ne préjugent pas des performances futures. Pour les ETF synthétiques, top 10 et expositions sont ceux de l'indice répliqué.
    Volatilité, Sharpe et corrélations sont calculés sur les rendements hebdomadaires. Les classements et simulations reposent sur le passé et ne constituent pas un conseil en investissement.`;
})();

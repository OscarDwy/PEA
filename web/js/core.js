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
  "egypt": "Égypte", "colombia": "Colombie", "peru": "Pérou", "uae": "Émirats arabes unis", "luxembourg": "Luxembourg", "slovakia": "Slovaquie", "cayman island": "Îles Caïmans", "supranationals": "Autres", "": "Autres"};
const frName = n => FR[String(n || "").toLowerCase()] || n;
A.forEach(a => {
  ["sectors", "countries"].forEach(f => { a[f] = (a[f] || []).map(([n, w]) => [frName(n), w]); });
  if (a.sector) a.sector = frName(a.sector);
  if (a.country) a.country = frName(a.country);
});

/* Couleurs des séries (palette validée pour fond sombre et daltonisme, ordre fixe) */
const SER = ["#4c8dff", "#e8a33d", "#3fb68b", "#d66bb0", "#9a7bff", "#e5646e", "#5bc0d0", "#b5bcc6"];
const GREY = "#7a828d";

/* ---------- formats ---------- */
const nf = (v, d) => v.toLocaleString("fr-FR", {minimumFractionDigits: d, maximumFractionDigits: d});
const ok = v => v != null && isFinite(v);
const pct = (v, d = 2) => !ok(v) ? "–" : (v > 0 ? "+" : "") + nf(v * 100, d) + "\u00a0%";
const pctAbs = (v, d = 1) => !ok(v) ? "–" : nf(v * 100, d) + "\u00a0%";
const num = (v, d = 2) => !ok(v) ? "–" : nf(v, d);
const eur = v => !ok(v) ? "–" : nf(v, 0) + " €";
const eur2 = v => !ok(v) ? "–" : nf(v, 2) + " €";
const sgn = (v, f) => !ok(v) ? "–" : Math.abs(v) < 0.5 ? f(0) : (v > 0 ? "+" : "") + f(v);
const cls = v => !ok(v) || Math.abs(v) < 1e-9 ? "muted" : v >= 0 ? "pos" : "neg";
const aumF = v => !ok(v) ? "–" : v >= 1e11 ? nf(v / 1e9, 0) + "\u00a0Md€" : v >= 1e9 ? nf(v / 1e9, 1) + "\u00a0Md€" : nf(v / 1e6, 0) + "\u00a0M€";
const terF = v => !ok(v) ? "–" : nf(v, 2) + " %";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const dmy = d => d ? d.split("-").reverse().join("/") : "";
const short = n => n.replace(/^Amundi\s+(IS\s+)?/i, "").replace(/\s+UCITS ETF/i, "").replace(/\s+-\s+/g, " ").replace(/\s+/g, " ").trim();
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const dayOf = iso => Math.floor(Date.parse(iso + "T00:00:00Z") / 864e5);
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
  corr: "Corrélation sur un an, de −1 à 1. Proche de 1, les deux titres montent et baissent ensemble et se diversifient peu."
};
const q = (k, right) => `<span class="q${right ? " tipr" : ""}" data-tip="${TIP[k]}">?</span>`;

/* ---------- état enregistré dans le navigateur ---------- */
const STORE = "pea.v2";
const CRIT0 = () => ({rules: [], excl: [], noTheme: false, accOnly: false, terMax: null});
const VIS0 = () => ({t: {}, q: {}, risk: 2, only: false, sell: false});    // ma vision : thèmes voulus (1) ou limités (-1), leur pourcentage, risque, rien d'autre, ventes acceptées
const DEFAULTS = () => ({
  v: 2, favs: [], tx: [],
  target: [],                                                   // ma cible : [{id, w}] (w en %)
  sc: {list: [{name: "Scénario 1", lines: [], init: false}], active: 0},
  set: {rf: null, add: 500, crit: CRIT0(),
    locks: []},
  vis: VIS0()
});
/* complète un état lu (navigateur ou fichier importé) avec les réglages apparus depuis */
function normalize(s) {
  const def = DEFAULTS();
  s.set = Object.assign(def.set, s.set || {});
  s.vis = s.vis && s.vis.t ? Object.assign(VIS0(), s.vis) : VIS0();
  s.set.locks = s.set.locks || [];
  if (!s.demo && !s.set.own && s.set.add === 3000) s.set.add = 0;          // montant de l'ancien exemple, resté après la saisie du vrai PEA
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
const weekAt = day => { let lo = 0, hi = T - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (DATA.weeks[m] < day) lo = m + 1; else hi = m; } return lo; };
const weekMs = t => DATA.weeks[t] * 864e5;
function corrOf(a, b) {
  const W = Math.min(52, maxWeeks(a), maxWeeks(b));
  if (W < 26) return null;
  const M = moments(W), d = Math.sqrt(M.cov[a.i * N + a.i] * M.cov[b.i * N + b.i]);
  return d > 0 ? M.cov[a.i * N + b.i] / d : null;
}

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
      const last = dayOf((a.mkt && a.mkt.date) || a.navDate || today());   // la semaine en cours s'arrête au dernier cours connu
      for (let t = a.wr; t < T; t++) { h.d.push(Math.min(DATA.weeks[t], last)); h.v.push(a.w[t - a.w0]); }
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
Chart.defaults.color = "#98a0ab";
Chart.defaults.borderColor = "#23282f";
Chart.defaults.font.family = "Hanken Grotesk, system-ui, sans-serif";
Chart.defaults.font.size = 12;
Chart.defaults.plugins.legend.labels.boxWidth = 10;
Chart.defaults.plugins.legend.labels.boxHeight = 10;
Chart.defaults.plugins.tooltip.backgroundColor = "#252b33";
Chart.defaults.plugins.tooltip.borderColor = "#343b45";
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
      plugins: {legend: {display: series.length > 1 && !opt.bare, position: "bottom"},
        tooltip: {callbacks: {title: it => new Date(it[0].parsed.x).toLocaleDateString("fr-FR", {timeZone: "UTC"}),
          label: it => `${it.dataset.label} : ${opt.fmt ? opt.fmt(it.parsed.y) : num(it.parsed.y, 1)}`}}},
      scales: {x: {type: "linear", min: opt.bare ? Math.min(...xs) : undefined, max: opt.bare ? Math.max(...xs) : undefined, grid: {display: false}, ticks: {maxTicksLimit: 7,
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
function corrColor(c) { if (c == null) return "transparent"; const x = Math.max(0, Math.min(1, (c - 0.3) / 0.7)); return `rgba(76,141,255,${(0.08 + 0.6 * x).toFixed(2)})`; }
function corrTable(list) {
  return `<div style="overflow:auto"><table class="corr"><tr><th></th>${list.map(a => `<th title="${esc(a.name)}">${esc(a.ticker || short(a.name).slice(0, 8))}</th>`).join("")}</tr>
    ${list.map((a, i) => `<tr><th class="rh" title="${esc(a.name)}">${esc(short(a.name)).slice(0, 24)} <span class="muted">${esc(a.ticker || "")}</span></th>${list.map((b, j) => {
      const c = i === j ? null : corrOf(a, b);
      return `<td class="num" style="background:${i === j ? "var(--card2)" : corrColor(c)}">${i === j ? "–" : num(c)}</td>`; }).join("")}</tr>`).join("")}</table></div>`;
}

/* ---------- sélecteur de titre (champ de recherche avec liste) ---------- */
const kindOf = a => a.k === "act" ? "Action" : (a.type || "ETF");
function pickerHTML(cur, ph) {
  return `<div class="pick"><input class="fld" type="text" autocomplete="off" spellcheck="false" value="${cur ? esc(short(cur.name)) : ""}" placeholder="${ph || "Chercher un ETF ou une action…"}"><div class="picklist" hidden></div></div>`;
}
function bindPicker(root, onPick, filter, quiet) {              // quiet : la liste attend qu'on tape
  const inp = root.querySelector("input"), list = root.querySelector(".picklist");
  const show = () => {
    const s = inp.value.trim().toLowerCase(), rank = a => a.name.toLowerCase().includes(s) || a.ticker.toLowerCase() === s ? 0 : 1;   // le nom d'abord, puis les plus gros
    if (quiet && !s) { list.hidden = true; return; }
    const items = A.filter(a => (!filter || filter(a)) && (!s || (a.name + " " + a.ticker + " " + a.isin + " " + (a.bench || "")).toLowerCase().includes(s)))
      .sort((x, y) => (x.k === y.k ? 0 : x.k === "etf" ? -1 : 1) || (s ? rank(x) - rank(y) || (y.aum || 0) - (x.aum || 0) : x.name.localeCompare(y.name, "fr"))).slice(0, 60);
    list.innerHTML = items.map(a => `<div data-id="${a.id}"><span>${esc(short(a.name))}</span><small>${esc(kindOf(a))} · ${esc(a.ticker)}</small></div>`).join("")
      || `<div class="none">Aucun résultat</div>`;
    list.hidden = false;
  };
  inp.addEventListener("focus", () => { inp.select(); show(); });
  inp.addEventListener("input", show);
  const pick = d => { const a = BY.get(d.dataset.id); inp.value = short(a.name); list.hidden = true; inp.blur(); onPick(a); };
  list.addEventListener("mousedown", ev => { const d = ev.target.closest("[data-id]"); if (d) { ev.preventDefault(); pick(d); } });
  inp.addEventListener("keydown", ev => { const d = ev.key === "Enter" && !list.hidden && inp.value.trim() && list.querySelector("[data-id]"); if (d) { ev.preventDefault(); pick(d); } });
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
function toast(msg, ms) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(_toastT); _toastT = setTimeout(() => t.classList.remove("show"), ms || 2600); }

/* ---------- onglets ---------- */
let MODE = "explore";
const RENDER = {};                                             // rempli par chaque fichier : RENDER.explore, RENDER.pf
function setMode(m) {
  MODE = m;
  document.body.className = "m-" + m;
  document.querySelectorAll("#modes .mode").forEach(b => b.classList.toggle("on", b.dataset.m === m));
  ["pf", "vis", "explore", "met"].forEach(x => { $(x).hidden = x !== m; });
  ["pf", "vis", "met"].forEach(x => { if (x !== m) $(x).innerHTML = ""; });      // une page reconstruite à chaque ouverture : pas d'identifiants en double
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

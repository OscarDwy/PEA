"use strict";
/* ==========================================================================
   Moteur : ce que contient le PEA, ce qu'il risque, et les options proposées
   ========================================================================== */

/* ---------- zones ---------- */
const ZONES = {us: "États-Unis", eu: "Europe", em: "Émergents", jp: "Japon", ot: "Autres pays", cash: "Zone euro (monétaire)"};
const ZK = Object.keys(ZONES), ACT = ["us", "eu", "jp", "em"];      // ACT : les zones que le site répartit
const COUNTRY_ZONE = (() => {
  const m = {"États-Unis": "us", "Japon": "jp", "Monétaire": "cash"};
  "France,Allemagne,Royaume-Uni,Pays-Bas,Suisse,Espagne,Italie,Suède,Danemark,Finlande,Norvège,Belgique,Irlande,Autriche,Portugal,Grèce,Luxembourg".split(",").forEach(c => { m[c] = "eu"; });
  "Chine,Taïwan,Inde,Corée du Sud,Brésil,Mexique,Afrique du Sud,Arabie saoudite,Émirats arabes unis,Indonésie,Thaïlande,Malaisie,Philippines,Turquie,Chili,Koweït,Qatar,Pologne,Hongrie,Tchéquie,Égypte,Colombie,Pérou".split(",").forEach(c => { m[c] = "em"; });
  return m;
})();
const zoneOf = c => COUNTRY_ZONE[c] || "ot";
const isCash = a => a.cat === "Obligations / monétaire";

/* parts par zone d'un titre, ramenées à 100 % */
const _zm = new Map();
function zoneMix(a) {
  if (_zm.has(a.id)) return _zm.get(a.id);
  const z = {}; ZK.forEach(k => { z[k] = 0; });
  let tot = 0;
  (a.countries || []).forEach(([n, w]) => { z[zoneOf(n)] += w; tot += w; });
  if (tot > 0.2) ZK.forEach(k => { z[k] /= tot; });
  else { ZK.forEach(k => { z[k] = 0; }); z[isCash(a) ? "cash" : {"États-Unis": "us", "Japon": "jp", "Émergents": "em", "Asie": "em", "Chine": "em", "Inde": "em", "Amérique latine": "em", "Monde": "us", "Autre": "ot"}[a.zone] || "eu"] = 1; }
  _zm.set(a.id, z);
  return z;
}
function zonesOf(items) {
  const z = {}, tot = items.reduce((s, x) => s + x[1], 0) || 1;
  ZK.forEach(k => { z[k] = items.reduce((s, [a, w]) => s + w / tot * zoneMix(a)[k], 0); });
  return z;
}

/* ---------- un ETF large par zone ---------- */
const accum = a => /acc|capi/i.test(a.type || "") || /acc\b|capi/i.test(a.name);
const herf = a => (a.countries || []).reduce((s, x) => s + x[1] * x[1], 0);
function broadScore(a) {                                        // plus petit = plus large, moins cher, plus gros
  return (a.top10 || []).reduce((s, x) => s + x[1], 0) + herf(a) + 0.2 * (a.ter || 0) + 0.15 * Math.max(0, Math.log10(1e9 / Math.max(a.aum || 1e6, 1e6)))
    + (a.esg ? 0.05 : 0) + (/hedg/i.test(a.name) ? 0.3 : 0) + (accum(a) ? 0 : 0.1) + (/\bS\s*-\s*Acc/i.test(a.name + " " + a.type) ? 0.01 : 0);
}
const BROAD = {};
ZK.forEach(z => {
  BROAD[z] = A.filter(a => a.k === "etf" && a.pea !== false && PX(a) && !a.stale && zoneMix(a)[z] >= 0.85
    && (z === "cash" ? isCash(a) : a.cat === "Indice large" && maxWeeks(a) >= 104 && !/russell|small|mdax/i.test(a.name)))
    .sort((x, y) => broadScore(x) - broadScore(y));
});
/* l'ETF d'une zone : une part du même indice déjà détenue passe d'abord */
function refOf(z, held) {
  const out = new Set((S.set.crit.excl || []).map(id => (BY.get(id) || {}).fam)), best = BROAD[z].find(a => !out.has(a.fam)) || BROAD[z][0]; if (!best) return null;
  return (held && [...held].map(id => BY.get(id)).find(a => a && a.fam === best.fam)) || best;
}

/* ---------- rendements complétés ----------
   Un titre trop récent emprunte, avant sa création, les rendements des ETF larges de ses zones. */
const ZRET = {};
ZK.forEach(z => {
  const r = new Float64Array(T);
  if (z !== "cash") for (let t = 1; t < T; t++) {
    const a = BROAD[z].find(x => !isNaN(RET[x.i][t])) || (z === "ot" ? null : A.find(x => x.k === "etf" && x.cat !== "Levier / short" && zoneMix(x)[z] >= 0.7 && !isNaN(RET[x.i][t])));
    r[t] = a ? RET[a.i][t] : NaN;
  }
  ZRET[z] = r;
});
for (let t = 1; t < T; t++) {                                  // à défaut de tout ETF : moyenne des autres zones
  const k = ACT.map(z => ZRET[z][t]).filter(x => !isNaN(x)), m = k.length ? k.reduce((s, x) => s + x, 0) / k.length : 0;
  ZK.forEach(z => { if (isNaN(ZRET[z][t])) ZRET[z][t] = m; });
}
const _fill = new Map();
function fill(a) {
  if (_fill.has(a.id)) return _fill.get(a.id);
  const r = new Float64Array(T), z = zoneMix(a);
  if (isCash(a)) {                                              // l'ETF monétaire a suivi des obligations d'État avant : on ne garde que sa période calme
    for (let t = T - 1; t > 0 && Math.abs(RET[a.i][t]) < 0.003; t--) r[t] = RET[a.i][t];
  } else for (let t = 1; t < T; t++) { const x = RET[a.i][t]; r[t] = !isNaN(x) ? x : ZK.reduce((s, k) => s + z[k] * ZRET[k][t], 0); }
  _fill.set(a.id, r);
  return r;
}

/* ---------- le portefeuille rejoué avec ses poids actuels ---------- */
const VOLW = Math.min(156, T - 1);                              // 3 ans
const sdOf = r => { let m = 0, v = 0; const s = T - VOLW; for (let t = s; t < T; t++) m += r[t]; m /= VOLW; for (let t = s; t < T; t++) v += (r[t] - m) * (r[t] - m); return Math.sqrt(v / (VOLW - 1) * 52); };
function replay(items) {
  const tot = items.reduce((s, x) => s + x[1], 0) || 1, r = new Float64Array(T);
  items.forEach(([a, w]) => { const f = fill(a); for (let t = 1; t < T; t++) r[t] += w / tot * f[t]; });
  return r;
}
const wk = iso => weekAt(dayOf(iso));
const CRISES = [
  {id: "d20", name: "Krach de mars 2020", from: wk("2020-02-10"), to: wk("2020-05-01"), peak: true},
  {id: "d22", name: "Année 2022", from: wk("2021-12-31"), to: wk("2022-12-30")}
].filter(c => c.from > 1 && c.to > c.from + 4);
function drop(r, c) {                                           // pire baisse dans la période, ou résultat de l'année
  let v = 1, pk = 1, dd = 0;
  for (let t = c.from + 1; t <= c.to; t++) { v *= 1 + r[t]; pk = Math.max(pk, v); dd = Math.min(dd, v / pk - 1); }
  return c.peak ? dd : v - 1;
}
/* tout ce que l'écran affiche pour un ensemble de lignes (Map id -> valeur) */
function measure(values) {
  const items = [...values.entries()].map(([id, v]) => [BY.get(id), v]).filter(([a, v]) => a && v > 0.5);
  if (!items.length) return null;
  const tot = items.reduce((s, x) => s + x[1], 0), r = replay(items), vol = sdOf(r);
  const out = {items, tot, z: zonesOf(items), vol, ter: items.reduce((s, [a, v]) => s + v / tot * (a.ter || 0), 0), drops: {}};
  CRISES.forEach(c => { out.drops[c.id] = drop(r, c); });
  out.worst = Math.min(0, ...Object.values(out.drops));
  return out;
}

/* ---------- répartition entre zones ---------- */
/* chaque zone apporte la même part du risque */
function equalRisk(keys) {
  const R = keys.map(z => fill(refOf(z))), n = keys.length, S = [];
  const mean = R.map(r => { let m = 0; for (let t = T - VOLW; t < T; t++) m += r[t]; return m / VOLW; });
  for (let i = 0; i < n; i++) { S.push([]); for (let j = 0; j < n; j++) { let v = 0; for (let t = T - VOLW; t < T; t++) v += (R[i][t] - mean[i]) * (R[j][t] - mean[j]); S[i].push(v / (VOLW - 1)); } }
  const x = S.map((row, i) => 1 / Math.sqrt(row[i]));
  for (let it = 0; it < 200; it++) for (let i = 0; i < n; i++) {
    let c = 0; for (let j = 0; j < n; j++) if (j !== i) c += S[i][j] * x[j];
    x[i] = (-c + Math.sqrt(c * c + 4 * S[i][i] / n)) / (2 * S[i][i]);
  }
  const s = x.reduce((p, v) => p + v, 0), w = {};
  keys.forEach((z, i) => { w[z] = x[i] / s; });
  return w;
}
const ZKEYS = ACT.filter(z => refOf(z));

/* ---------- ma vision ----------
   Le départ est le PEA actuel (ou le portefeuille neutre). Chaque avis déplace le rendement attendu d'un
   marché ; le modèle de Black-Litterman propage l'effet aux marchés corrélés, puis on garde le portefeuille
   au meilleur rapport rendement/risque sous ces hypothèses. Sans avis, on retombe exactement sur le départ. */
const GRID = [
  ["Zones", ACT.filter(z => refOf(z)).map(z => [z, ZONES[z]])],
  ["Pays", [["FR0013380607", "France"], ["FR0011869320", "Inde"], ["FR0011871078", "Chine"]]],
  ["Secteurs et thèmes", [["FR0013412269", "Tech"], ["LU1834983477", "Banques"], ["LU1834986900", "Santé"], ["LU1834987890", "Industrie"], ["FR001400S9V0", "Luxe"], ["FR0011882364", "Eau"]]]
].map(([t, l]) => [t, l.filter(x => ZONES[x[0]] || (BY.get(x[0]) && PX(BY.get(x[0]))))]);
const assetOf = k => ZONES[k] ? refOf(k) : BY.get(k);
const labelOf = k => { for (const [, l] of GRID) { const x = l.find(y => y[0] === k); if (x) return x[1]; } return ZONES[k] || (BY.get(k) ? nick(BY.get(k)) : k); };
const NOTCH = 0.16, DELTA = 3, TAU = 0.05;                      // force d'un cran d'avis (en ratio de Sharpe), aversion au risque, incertitude du départ

/* poids de départ par marché, et part de monétaire */
function startOf(P, vis) {
  const w = {}; ACT.forEach(z => { w[z] = 0; });
  if (vis.from === "neutre" || !P.rows.length) return {w: equalRisk(ZKEYS), cash: 0};
  const own = new Set(GRID.flatMap(g => g[1].map(x => x[0])).concat(vis.add).filter(k => !ZONES[k]));
  let cash = 0;
  P.rows.forEach(({a, value}) => {
    const x = value / P.total, k = [...own].find(id => BY.get(id) && BY.get(id).fam === a.fam);
    if (isCash(a)) { cash += x; return; }
    if (k) { w[k] = (w[k] || 0) + x; return; }
    const z = zoneMix(a), eq = ACT.reduce((s, c) => s + z[c], 0); ACT.forEach(c => { w[c] += eq > 0 ? x * z[c] / eq : x / ACT.length; });
  });
  if (cash > 0.999) return {w: equalRisk(ZKEYS), cash};
  Object.keys(w).forEach(k => { w[k] /= 1 - cash; });
  return {w, cash};
}
function covOf(assets) {
  const R = assets.map(fill), m = R.map(r => { let s = 0; for (let t = T - VOLW; t < T; t++) s += r[t]; return s / VOLW; });
  return R.map((a, i) => R.map((b, j) => { let s = 0; for (let t = T - VOLW; t < T; t++) s += (a[t] - m[i]) * (b[t] - m[j]); return s / (VOLW - 1) * 52 * (i === j ? 1 : 0.9); }));
}
function linsolve(M, b) {
  const n = b.length, A2 = M.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let i = c + 1; i < n; i++) if (Math.abs(A2[i][c]) > Math.abs(A2[p][c])) p = i;
    [A2[c], A2[p]] = [A2[p], A2[c]];
    for (let i = 0; i < n; i++) if (i !== c) { const f = A2[i][c] / A2[c][c]; for (let k = c; k <= n; k++) A2[i][k] -= f * A2[c][k]; }
  }
  return A2.map((r, i) => r[n] / r[i]);
}
/* portefeuille qui découle des avis : {marché: poids}, monétaire compris */
function visionOf(P, vis) {
  const st = startOf(P, vis), V = k => +vis.v[k] || 0, keys = [...new Set(ACT.filter(z => refOf(z)).concat(Object.keys(st.w).filter(k => st.w[k] > 0.001), Object.keys(vis.v).filter(k => k !== "act" && V(k) && assetOf(k))))];
  const n = keys.length, S = covOf(keys.map(assetOf)), w0 = keys.map(k => st.w[k] || 0), pi = S.map(r => DELTA * r.reduce((s, x, j) => s + x * w0[j], 0)), views = keys.map((k, i) => i).filter(i => V(keys[i]));
  let mu = pi.slice();
  if (views.length) {
    const M = views.map(i => views.map(j => TAU * S[i][j] + (i === j ? TAU * S[i][i] : 0))), q = views.map(i => V(keys[i]) * NOTCH * Math.sqrt(S[i][i]) * (V(keys[i]) > 0 ? 1 : ZONES[keys[i]] ? Math.pow(Math.max(1, w0[i] / 0.25), 0.7) : 0.5)), l = linsolve(M, q);
    mu = pi.map((x, i) => x + TAU * views.reduce((s, j, k) => s + S[i][j] * l[k], 0));
  }
  // un avis positif se voit toujours, un avis seulement négatif réduit sans supprimer
  const unit = k => assetOf(k).k === "act" ? 0.025 : 0.05, lo = Float64Array.from(keys.map((k, i) => ZONES[k] ? (V(k) >= -1 ? 0.25 * w0[i] : 0) : V(k) > 0 ? V(k) * unit(k) : 0)), sLo = lo.reduce((s, x) => s + x, 0);
  if (sLo > 0.7) for (let i = 0; i < n; i++) lo[i] *= 0.7 / sLo;
  const hi = Float64Array.from(keys.map((k, i) => ZONES[k] ? 1 : V(k) > 0 ? Math.max(w0[i], V(k) * 2 * unit(k)) : w0[i]));
  const L = DELTA * S.reduce((s, r, i) => s + r[i], 0);
  let w = project(Float64Array.from(w0), lo, hi), y = Float64Array.from(w), t = 1;
  for (let it = 0; it < 4000; it++) {
    const g = y.map((_, i) => mu[i] - DELTA * S[i].reduce((s, x, j) => s + x * y[j], 0)), wn = project(y.map((v, i) => v + g[i] / L), lo, hi), tn = (1 + Math.sqrt(1 + 4 * t * t)) / 2; let d = 0;
    for (let i = 0; i < n; i++) { y[i] = wn[i] + (t - 1) / tn * (wn[i] - w[i]); d = Math.max(d, Math.abs(wn[i] - w[i])); }
    w = wn; t = tn; if (d < 1e-8) break;
  }
  const e = (1 - st.cash) * ({"-1": 0.8, "-2": 0.6}[V("act")] || 1), out = {};
  keys.forEach((k, i) => { if (w[i] > 0.004) out[k] = w[i]; });
  const sum = Object.values(out).reduce((s, x) => s + x, 0); Object.keys(out).forEach(k => { out[k] *= e / sum; });
  if (e < 0.999) out.cash = 1 - e;
  return out;
}

/* ---------- de la vision aux ordres ----------
   On cherche les montants qui s'approchent le plus des zones et des titres visés, en regardant à travers
   chaque ligne détenue. Sans ventes, les lignes actuelles sont un plancher. */
function proposeVision(P, set, vis) {
  const held = new Map(P.rows.map(r => [r.a.id, r])), budget = Math.max(0, +set.add || 0), V = P.total + budget;
  if (!(V > 0)) return null;
  const target = visionOf(P, vis), ids = new Set(held.keys()), locks = new Set(set.locks), titles = Object.keys(target).filter(k => !ZONES[k]).map(k => { const a = BY.get(k); return [...ids].map(id => BY.get(id)).find(x => x && x.fam === a.fam) || a; });
  const tw = Object.keys(target).filter(k => !ZONES[k]).map(k => target[k]), tz = zonesOf(Object.keys(target).map(k => [assetOf(k), target[k]])), list = [];
  const add = (a, o) => { if (!a) return; let x = list.find(y => y.a.id === a.id); if (!x) { x = {a, h: held.has(a.id) ? held.get(a.id).value / V : 0, lo: 0, hi: 0}; list.push(x); } Object.assign(x, o(x)); };
  held.forEach(h => add(h.a, x => ({lo: vis.sell && !locks.has(h.a.id) ? 0 : x.h, hi: x.h})));
  ACT.concat("cash").forEach(z => { if (target[z] > 1e-6) add(refOf(z, ids), () => ({hi: 1})); });
  titles.forEach(a => add(a, () => ({hi: 1})));
  if (list.reduce((s, x) => s + x.hi, 0) < 1) list.forEach(x => { x.hi = 1; });
  const F = list.map(x => ZK.map(z => zoneMix(x.a)[z]).concat(titles.map(a => a.id === x.a.id ? 1 : 0))), goal = ZK.map(z => tz[z]).concat(tw), q = ZK.map(z => z === "ot" ? 0.3 : 1).concat(titles.map(() => 1.5));
  const w = nearest(list, F, goal, q), ctx = {held, V, budget}, r = toOrders(list.map((x, i) => ({a: x.a, want: w[i] * V})), ctx), st = measure(r.after);
  if (!st) return {small: true, target};
  const gap = m => { const part = id => m.items.filter(x => x[0].id === id).reduce((s, x) => s + x[1] / m.tot, 0); return ZK.reduce((s, z) => s + (z === "ot" ? 0 : Math.abs(m.z[z] - tz[z])), 0) + titles.reduce((s, a, i) => s + Math.abs(part(a.id) - tw[i]), 0); };
  const now = measure(new Map(P.rows.map(x => [x.a.id, x.value]))), d0 = now ? gap(now) : 2, d1 = gap(st), reach = d0 < 0.05 || d1 < 0.05 ? 1 : Math.max(0, Math.min(1, 1 - d1 / d0));
  let need = null;                                              // sans vendre : le montant qui diluerait assez les lignes actuelles
  if (now) { const all = Math.max(...ACT.map(z => now.z[z] < 0.02 ? 0 : tz[z] > 0.01 ? now.z[z] * P.total / tz[z] : Infinity)); if (isFinite(all)) need = Math.max(0, all - P.total); }
  return Object.assign(r, {st, target, reach, need});
}
/* moindres carrés sous contraintes, avec un petit coût à la vente */
function nearest(list, F, goal, q) {
  const n = list.length, lo = Float64Array.from(list.map(x => x.lo)), hi = Float64Array.from(list.map(x => x.hi)), C = 0.02, sLo = lo.reduce((s, x) => s + x, 0);
  if (sLo > 1) for (let i = 0; i < n; i++) lo[i] /= sLo;
  const L = 2 * F.reduce((s, e) => s + e.reduce((p, v, k) => p + q[k] * v * v, 0), 0) + 1e-9;
  let w = project(Float64Array.from(list.map(x => x.h)), lo, hi), y = Float64Array.from(w), t = 1;
  for (let it = 0; it < 3000; it++) {
    const g = goal.map((v, k) => { let s = -v; for (let i = 0; i < n; i++) s += F[i][k] * y[i]; return 2 * q[k] * s; });
    const z = new Float64Array(n);
    for (let i = 0; i < n; i++) z[i] = y[i] - (F[i].reduce((s, e, k) => s + e * g[k], 0) - (y[i] < list[i].h - 1e-9 ? C : 0)) / L;
    const wn = project(z, lo, hi), tn = (1 + Math.sqrt(1 + 4 * t * t)) / 2; let d = 0;
    for (let i = 0; i < n; i++) { y[i] = wn[i] + (t - 1) / tn * (wn[i] - w[i]); d = Math.max(d, Math.abs(wn[i] - w[i])); }
    w = wn; t = tn;
    if (d < 1e-9) break;
  }
  return w;
}
/* projection sur {lo <= w <= hi, somme(w) = 1} */
function project(v, lo, hi) {
  let a = Infinity, b = -Infinity;
  for (let i = 0; i < v.length; i++) { a = Math.min(a, v[i] - hi[i]); b = Math.max(b, v[i] - lo[i]); }
  const out = new Float64Array(v.length);
  for (let it = 0; it < 60; it++) { const m = (a + b) / 2; let s = 0; for (let i = 0; i < v.length; i++) s += Math.min(hi[i], Math.max(lo[i], v[i] - m)); if (s > 1) a = m; else b = m; }
  for (let i = 0; i < v.length; i++) out[i] = Math.min(hi[i], Math.max(lo[i], v[i] - (a + b) / 2));
  return out;
}

/* ordres en parts entières, frais compris */
function toOrders(goal, ctx) {
  const {held, V, budget} = ctx, orders = [], after = new Map([...held].map(([id, h]) => [id, h.value]));
  let cash = budget;
  goal.forEach(({a, want}) => {
    const h = held.get(a.id); if (!h) return;
    const px = PX(a), extra = h.value - want; if (extra < Math.max(FEES.minBuy, 0.02 * V)) return;
    const n = want < px ? h.q : Math.min(h.q, Math.floor(extra / px + 1e-9)); if (!(n > 0)) return;
    const amt = n * px, fee = sellFee(a, amt);
    orders.push({k: "V", a, n, amt, fee}); cash += amt - fee; after.set(a.id, Math.max(0, h.value - amt));
  });
  const cost = (x, n) => n ? n * x.px + buyFee(x.a, n * x.px) : 0;
  let buys = goal.map(({a, want}) => ({a, px: PX(a), need: want - (after.get(a.id) || 0), n: 0})).filter(x => x.px && x.need > 0.005 * V).sort((x, y) => y.need - x.need);
  while (buys.length > 1 && buys.reduce((s, x) => s + Math.max(FEES.minBuy, Math.min(x.need, x.px)), 0) > cash) buys.pop();     // petit budget : moins de lignes
  const sum = buys.reduce((s, x) => s + x.need, 0), k = sum > 0 ? cash / sum : 0;
  let spent = 0;
  buys.forEach(x => {
    x.goal = x.need * k; x.min = Math.ceil(FEES.minBuy / x.px - 1e-9);
    let n = Math.max(x.min, Math.floor(x.goal / x.px + 1e-9));
    while (n >= x.min && spent + cost(x, n) > cash + 1e-9) n--;
    x.n = n >= x.min ? n : 0; spent += cost(x, x.n);
  });
  for (let g = 0; g < 2000; g++) {                              // le reste, une part à la fois, là où il manque le plus
    let best = null;
    buys.forEach(x => { const d = cost(x, x.n + 1) - cost(x, x.n); if (!x.n || spent + d > cash + 1e-9) return; const gap = x.goal - x.n * x.px; if (gap > x.px * -0.5 && (!best || gap > best.gap)) best = {x, d, gap}; });
    if (!best) break;
    best.x.n++; spent += best.d;
  }
  buys.filter(x => x.n).sort((x, y) => y.n * y.px - x.n * x.px).forEach(x => {
    const amt = x.n * x.px; orders.push({k: "A", a: x.a, n: x.n, amt, fee: buyFee(x.a, amt)}); after.set(x.a.id, (after.get(x.a.id) || 0) + amt);
  });
  return {orders, after, fees: orders.reduce((s, o) => s + o.fee, 0), left: Math.max(0, cash - spent)};
}

/* nom court d'un titre : l'indice suivi plutôt que le nom commercial (le code le suit toujours à l'écran) */
function nick(a) {
  if (a.k === "act") return a.name;
  if (isCash(a)) return "Fonds monétaire";
  let n = short(a.name).replace(/^PEA /, "").replace(/\s(UCITS ETF|Acc|Dist|Capi|S)\b/g, "").replace(/\sEUR\b/, "");
  const m = n.match(/^(.*?)\s*\((.+?)\)\s*(.*)$/); if (m) n = `${/msci|s&p|stoxx/i.test(m[2]) ? "" : m[1] + " "}${m[2]} ${m[3]}`;
  return n.replace(/\s+/g, " ").trim();
}

/* ---------- noms d'entreprises ----------
   Les ETF donnent « ALPHABET INC CL A » : on nettoie, et on réunit les doublons. */
const FIRM_FIX = {"TAIWAN SEMICONDUCTOR MANUFAC": "TSMC", "TAIWAN SEMICONDUCTOR": "TSMC", "ADVANCED MICRO DEVICES": "AMD", "META PLATFORMS": "Meta", "SPACE EXPLORATION TECH": "SpaceX", "NVIDIA": "Nvidia",
  "BANCO BILBAO VIZCAYA ARGENTA": "BBVA", "BANCO BILBAO VIZCAYA ARGENTARIA": "BBVA", "BANCO SANTANDER": "Santander", "MITSUBISHI UFJ FINANCIAL": "Mitsubishi UFJ", "SUMITOMO MITSUI FINANCIAL": "Sumitomo Mitsui",
  "SCHNEIDER ELECT": "Schneider Electric", "ROCHE GENUSS": "Roche", "ELI LILLY": "Eli Lilly", "BERKSHIRE HATHAWAY": "Berkshire Hathaway", "JPMORGAN CHASE": "JPMorgan", "LVMH MOET HENNESSY LOUIS VUI": "LVMH", "SAMSUNG ELECTRONIC": "Samsung", "SAMSUNG ELECTRONICS": "Samsung", "TOYOTA MOTOR": "Toyota", "ASTRAZENECA": "AstraZeneca", "NESTLE": "Nestlé", "COCA COLA": "Coca-Cola",
  "MICRON TECHNOLOGY": "Micron", "BAYERISCHE MOTOREN WERKE": "BMW", "UNICREDIT": "UniCredit", "MIZUHO FINANCIAL": "Mizuho", "INDUSTRIA DISENO TEXTIL": "Inditex", "ANHEUSER BUSCH INBEV": "AB InBev", "KONINKLIJKE AHOLD DELHAIZE": "Ahold Delhaize", "ABN AMRO BANK": "ABN Amro", "MEDIATEK": "MediaTek"};
const UPPER = new Set("ASML SAP HSBC BP AXA BMW BNP LVMH ING TSMC AMD RWE BASF KBC ABB UBS GSK IBM SK BHP SSE BAE ABN ENI ENEL NXP AIA HDFC ICICI BBVA KDDI DSV STMICRO UCB AIB MTN ACS CRH RELX".split(" "));
function firmKey(n) {
  return String(n).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)/g, " ").replace(/\s[-/]\s.*$/, " ").replace(/\.COM\b/g, " ").replace(/[^A-Z0-9&]+/g, " ")
    .replace(/\b(INC|CORP|CORPORATION|LTD|LIMITED|PLC|SA|S A|AG|SE|NV|SPA|CO|COMPANY|GROUP|GROEP|HOLDINGS?|HLDGS?|CL|CLASS|REG|NOM|A S|AS|AB|ASA|OYJ|THE|XETRA|MADRID|PARIS|PFD|JT|JPY50|Y50|ORD|SHS|ADR|SPONSORED|TBK PT|DE|A|B|C|H|GBP|HELSINKI|MILAN|NAMEN|SHARES|ABP|AMSTERDAM|NOK20|25P|BRUXELLES|LONDON|VOR|SME|NOMINATIVE|LM|REGR|CVA|SHRS|UBD|CPO)\b/g, " ").replace(/&\s*$/, "").replace(/\s+/g, " ").trim() || String(n).toUpperCase();
}
const FIRM = (() => {
  const stock = A.filter(a => a.k === "act").map(a => [firmKey(a.name), a.name]), memo = new Map();
  const pretty = k => k.split(" ").map(w => UPPER.has(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()).join(" ");
  return {name: raw => {
    if (!memo.has(raw)) { const k = firmKey(raw), x = stock.find(x => k === x[0] || k.startsWith(x[0] + " ") && x[0].length > 3); memo.set(raw, FIRM_FIX[k] || (x ? x[1] : pretty(k))); }
    return memo.get(raw);
  }};
})();

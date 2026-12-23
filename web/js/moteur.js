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
/* les parts des autres zones quand celle des États-Unis est imposée */
function withUS(us) {
  const rest = equalRisk(ZKEYS.filter(z => z !== "us")), w = {us};
  Object.keys(rest).forEach(z => { w[z] = rest[z] * (1 - us); });
  return w;
}

/* ---------- répartition visée ----------
   Le réglage fixe la part des États-Unis ; les autres zones se partagent le reste des actions à risque
   égal ; le monétaire prend ce qu'il faut pour rester sous la perte max. */
function aim(us, e) {
  const w = withUS(e > 0 ? Math.min(1, us / e) : 0), t = {ot: 0, cash: 1 - e};
  ACT.forEach(z => { t[z] = (w[z] || 0) * e; });
  return t;
}
/* part d'actions compatible avec la perte max, ou null si les États-Unis demandés n'y tiennent pas */
const _eq = new Map();
function equityShare(us, dd) {
  const key = us + "/" + dd; if (_eq.has(key)) return _eq.get(key);
  let e = 1;
  for (let k = 0; k < 12; k++) {
    const t = aim(us, Math.max(e, us)), m = measure(new Map(ACT.filter(z => t[z] > 0).map(z => [refOf(z).id, t[z] * 1000])));
    e = Math.min(1, dd / (m && m.worst < 0 ? -m.worst : 0.35));
  }
  const out = e >= us - 0.005 ? Math.max(e, us) : null;
  _eq.set(key, out);
  return out;
}

/* ---------- de la répartition visée aux ordres ----------
   On cherche les montants qui s'approchent le plus des zones visées, en regardant à travers chaque
   titre détenu. Vendre a un petit coût dans le calcul : on ne vend que si ça change vraiment quelque chose. */
function solve(target, ctx) {
  const {held, V, locks, conv} = ctx, ids = new Set(held.keys()), list = [];
  const add = (a, o) => { if (!a) return; let x = list.find(y => y.a.id === a.id); if (!x) { x = {a, h: held.has(a.id) ? held.get(a.id).value / V : 0, lo: 0, hi: 0}; list.push(x); } Object.assign(x, o(x)); };
  held.forEach(h => add(h.a, x => ({lo: locks.has(h.a.id) ? x.h : 0, hi: x.h})));
  ACT.concat("cash").forEach(z => { if (target[z] > 1e-6) add(refOf(z, ids), () => ({hi: 1})); });
  conv.forEach(c => add(BY.get(c.id), x => ({lo: Math.max(x.lo, c.w), hi: Math.max(x.h, c.w)})));
  let sLo = list.reduce((s, x) => s + x.lo, 0);
  if (sLo > 1) list.forEach(x => { x.lo /= sLo; });
  const sHi = list.reduce((s, x) => s + x.hi, 0);
  if (sHi < 1) list.forEach(x => { x.hi = 1; });
  const n = list.length, E = list.map(x => ZK.map(z => zoneMix(x.a)[z])), q = ZK.map(z => ({ot: 0.3, us: 6, cash: 3})[z] || 1), T0 = ZK.map(z => target[z] || 0);
  const lo = Float64Array.from(list.map(x => x.lo)), hi = Float64Array.from(list.map(x => x.hi)), C = 0.02;
  const L = 2 * E.reduce((s, e) => s + e.reduce((p, v, k) => p + q[k] * v * v, 0), 0) + 1e-9;
  let w = project(Float64Array.from(list.map(x => x.h)), lo, hi), y = Float64Array.from(w), t = 1;
  for (let it = 0; it < 3000; it++) {
    const g = ZK.map((_, k) => { let s = -T0[k]; for (let i = 0; i < n; i++) s += E[i][k] * y[i]; return 2 * q[k] * s; });
    const z = new Float64Array(n);
    for (let i = 0; i < n; i++) z[i] = y[i] - (E[i].reduce((s, e, k) => s + e * g[k], 0) - (y[i] < list[i].h - 1e-9 ? C : 0)) / L;
    const wn = project(z, lo, hi), tn = (1 + Math.sqrt(1 + 4 * t * t)) / 2; let d = 0;
    for (let i = 0; i < n; i++) { y[i] = wn[i] + (t - 1) / tn * (wn[i] - w[i]); d = Math.max(d, Math.abs(wn[i] - w[i])); }
    w = wn; t = tn;
    if (d < 1e-9) break;
  }
  return list.map((x, i) => ({a: x.a, want: w[i] * V}));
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

/* la proposition : elle respecte les réglages, ou elle dit ce qui l'en empêche */
function propose(P, set) {
  const held = new Map(P.rows.map(r => [r.a.id, r])), budget = Math.max(0, +set.add || 0), V = P.total + budget, p = set.prof;
  if (!(V > 0)) return null;
  const locks = new Set(set.locks.filter(id => held.has(id))), conv = p.conv.filter(c => BY.get(c.id) && PX(BY.get(c.id)));
  const ctx = {held, V, budget, locks, conv};
  let e = equityShare(p.us, p.dd), r, st;
  if (e == null) return {clash: true};
  for (let k = 0; k < 6; k++) {                                 // tant que la perte dépasse la limite, un peu plus de monétaire
    r = toOrders(solve(aim(p.us, e), ctx), ctx); st = measure(r.after);
    if (!st || -st.worst <= p.dd + 0.003) break;
    e = Math.max(p.us, e * 0.99 * p.dd / -st.worst);
  }
  if (!st) return {small: true};
  const part = id => st.items.filter(x => x[0].id === id).reduce((t, x) => t + x[1] / st.tot, 0);
  const ok = -st.worst <= p.dd + 0.012 && Math.abs(st.z.us - p.us) <= 0.04 && conv.every(c => part(c.id) >= c.w - 0.04);
  if (!ok && locks.size) return {locked: [...locks]};
  if (!ok) return V < 2000 ? {small: true} : {clash: true};
  return Object.assign(r, {st, need: noSale(P, r, aim(p.us, e))});
}
/* sans rien vendre : ce qu'il faudrait investir pour diluer les lignes actuelles jusqu'à la cible */
function noSale(P, r, t) {
  if (!r.orders.some(o => o.k === "V")) return null;
  const z = zonesOf(P.rows.map(x => [x.a, x.value])), all = Math.max(...ACT.map(k => z[k] * P.total < 1 ? 0 : t[k] > 0 ? z[k] * P.total / t[k] : Infinity));
  return isFinite(all) ? Math.max(0, all - P.total) : null;
}
/* les ordres pour passer à une stratégie : {zone ou titre: poids} */
function proposeFor(P, w, set) {
  const held = new Map(P.rows.map(x => [x.a.id, x])), budget = Math.max(0, +set.add || 0), V = P.total + budget;
  if (!(V > 0)) return null;
  const locks = new Set(set.locks.filter(id => held.has(id))), conv = Object.keys(w).filter(k => !ZONES[k] && w[k] > 0.004).map(id => ({id, w: w[id]}));
  const t = zonesOf(stratItems(w)), ctx = {held, V, budget, locks, conv}, r = toOrders(solve(t, ctx), ctx), st = measure(r.after);
  if (!st) return {small: true};
  const part = id => st.items.filter(x => x[0].id === id).reduce((q, x) => q + x[1] / st.tot, 0);
  const ok = ZK.every(z => z === "ot" || Math.abs(st.z[z] - t[z]) <= 0.05) && conv.every(c => part(c.id) >= c.w - 0.04);
  if (!ok) return locks.size ? {locked: [...locks]} : {small: true};
  return Object.assign(r, {st, need: noSale(P, r, t)});
}
/* une stratégie en titres : l'ETF large de chaque zone, plus les titres ajoutés */
const stratItems = w => Object.keys(w).filter(k => w[k] > 0.0005).map(k => [ZONES[k] ? refOf(k) : BY.get(k), w[k]]).filter(x => x[0]);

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

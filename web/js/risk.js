"use strict";
/* ==========================================================================
   Moteur de risque
   Corrélations nettoyées et volatilités 1 an : calculées chaque jour par risk.py.
   Ici : risque d'un portefeuille, vraie diversification, facteurs, optimisation
   et passage aux ordres en parts entières.
   ========================================================================== */

const RK = (() => {
  if (!window.RISK || !RISK.ids) return null;
  const n = RISK.ids.length, pos = new Map(RISK.ids.map((id, k) => [id, k]));
  const corr = (i, j) => i === j ? 1 : i < j ? RISK.corr[i * n - i * (i + 1) / 2 + j - i - 1] : RISK.corr[j * n - j * (j + 1) / 2 + i - j - 1];
  const vol = a => { const k = pos.get(a.id); return k == null ? null : RISK.vol[k]; };
  const has = a => pos.has(a.id) && vol(a) != null;

  /* matrice de covariance annuelle d'une liste d'actifs */
  function cov(list) {
    const m = list.length, S = new Float64Array(m * m), s = new Float64Array(m), k = list.map(a => pos.get(a.id));
    list.forEach((a, i) => { s[i] = vol(a); });
    for (let i = 0; i < m; i++) for (let j = i; j < m; j++) { const v = corr(k[i], k[j]) * s[i] * s[j]; S[i * m + j] = v; S[j * m + i] = v; }
    return {list, S, s, m};
  }
  const mv = (M, x) => { const m = x.length, y = new Float64Array(m); for (let i = 0; i < m; i++) { let t = 0; const o = i * m; for (let j = 0; j < m; j++) t += M.S[o + j] * x[j]; y[i] = t; } return y; };
  const dot = (x, y) => { let t = 0; for (let i = 0; i < x.length; i++) t += x[i] * y[i]; return t; };
  const variance = (M, w) => dot(w, mv(M, w));
  /* vraie diversification : (somme des risques des lignes ÷ risque du total)², c'est-à-dire le nombre
     de paris indépendants équivalent (1 si tout bouge ensemble, N pour N lignes indépendantes de même risque) */
  const bets = (M, w) => { const v = variance(M, w); return v > 0 ? Math.pow(dot(w, M.s) / Math.sqrt(v), 2) : null; };

  /* ---------- optimisation : lo <= w <= hi, somme(w) = 1 ---------- */
  function project(v, lo, hi) {
    let a = Infinity, b = -Infinity;
    for (let i = 0; i < v.length; i++) { a = Math.min(a, v[i] - hi[i]); b = Math.max(b, v[i] - lo[i]); }
    a -= 1; b += 1;
    const out = new Float64Array(v.length);
    for (let it = 0; it < 50; it++) {
      const t = (a + b) / 2; let s = 0;
      for (let i = 0; i < v.length; i++) s += Math.min(hi[i], Math.max(lo[i], v[i] - t));
      if (s > 1) a = t; else b = t;
    }
    const t = (a + b) / 2;
    for (let i = 0; i < v.length; i++) out[i] = Math.min(hi[i], Math.max(lo[i], v[i] - t));
    return out;
  }
  function topEig(M) {                                         // plus grande valeur propre (puissance itérée)
    let x = new Float64Array(M.m).fill(1 / Math.sqrt(M.m)), l = 0;
    for (let it = 0; it < 40; it++) { const y = mv(M, x); l = Math.sqrt(dot(y, y)); for (let i = 0; i < M.m; i++) x[i] = y[i] / (l || 1); }
    return l;
  }
  /* variance minimale (g = 0), puis de plus en plus de risque : min wSw − g·w.s */
  function frontierPoint(M, g, lo, hi, w0, L) {
    let w = w0 ? Float64Array.from(w0) : project(new Float64Array(M.m).fill(1 / M.m), lo, hi), y = Float64Array.from(w), t = 1;
    for (let it = 0; it < 400; it++) {
      const gr = mv(M, y), z = new Float64Array(M.m);
      for (let i = 0; i < M.m; i++) z[i] = y[i] - (2 * gr[i] - g * M.s[i]) / L;
      const wn = project(z, lo, hi), tn = (1 + Math.sqrt(1 + 4 * t * t)) / 2;
      let d = 0;
      for (let i = 0; i < M.m; i++) { y[i] = wn[i] + (t - 1) / tn * (wn[i] - w[i]); d = Math.max(d, Math.abs(wn[i] - w[i])); }
      w = wn; t = tn;
      if (d < 1e-8) break;
    }
    return w;
  }
  /* toute la courbe des meilleurs portefeuilles, de la variance minimale au plus risqué ;
     le point de diversification maximale est celui où les paris indépendants sont les plus nombreux */
  function frontier(M, lo, hi) {
    const L = 2 * topEig(M) + 1e-12;
    let gMax = 0;
    for (let i = 0; i < M.m; i++) gMax = Math.max(gMax, 4 * M.S[i * M.m + i] / M.s[i]);
    const pts = []; let w = null;
    for (let k = 0; k <= 28; k++) {
      const g = k === 0 ? 0 : gMax * Math.pow(10, -3.2 + 3.2 * k / 28);
      w = frontierPoint(M, g, lo, hi, w, L);
      const v = Math.sqrt(variance(M, w));
      if (pts.length && v < pts[pts.length - 1].vol + 2e-4) continue;   // même portefeuille qu'au point d'avant
      pts.push({g, w, vol: v, bets: bets(M, w)});
    }
    let best = 0;
    pts.forEach((p, i) => { if (p.bets > pts[best].bets) best = i; });
    return {pts, best};
  }
  function riskParity(M, lo, hi) {
    const x = new Float64Array(M.m);
    for (let i = 0; i < M.m; i++) x[i] = 1 / M.s[i];
    const b = 1 / M.m;
    for (let it = 0; it < 150; it++) {
      let d = 0;
      for (let i = 0; i < M.m; i++) {
        const Sii = M.S[i * M.m + i]; let c = 0;
        for (let j = 0; j < M.m; j++) if (j !== i) c += M.S[i * M.m + j] * x[j];
        const nx = (-c + Math.sqrt(c * c + 4 * Sii * b)) / (2 * Sii);
        d = Math.max(d, Math.abs(nx - x[i])); x[i] = nx;
      }
      if (d < 1e-10) break;
    }
    const t = x.reduce((s, v) => s + v, 0);
    return project(x.map(v => v / t), lo, hi);
  }

  /* ---------- facteurs : d'où vient le risque ---------- */
  function factors(items) {
    const ys = [];                                              // poids × volatilité, dans l'ordre de RISK.ids
    let tot = 0;
    items.forEach(([a, w]) => { if (has(a) && w > 0) { ys.push([pos.get(a.id), w * vol(a)]); tot += w; } });
    if (!ys.length) return null;
    ys.forEach(y => { y[1] /= tot; });
    // risque décomposé sur les facteurs (valeurs propres au-dessus du bruit) et sur le bruit restant
    const lamS = RISK.factors.reduce((s, f) => s + f.lam, 0), k = RISK.factors.length;
    const bulk = Math.max(0, (n - lamS) / Math.max(1, n - k));
    let yy = 0; for (const [, x] of ys) yy += x * x;
    let pp = 0;
    const parts = RISK.factors.map(f => { let p = 0; for (const [i, x] of ys) p += x * f.v[i]; pp += p * p; return {f, p, var: f.lam * p * p}; });
    const rest0 = bulk * Math.max(0, yy - pp), v = parts.reduce((s, x) => s + x.var, 0) + rest0;
    if (!(v > 0)) return null;
    const out = parts.map(x => ({f: x.f, share: x.var / v, dir: x.p}));
    const named = out.filter(x => !/^Facteur/.test(x.f.label));
    const rest = Math.max(0, 1 - named.reduce((s, x) => s + x.share, 0));
    return {named, rest};
  }

  return {has, vol, cov, variance, bets, project, frontier, frontierPoint, riskParity, factors, topEig, mv, dot};
})();

/* ==========================================================================
   Que faire : du portefeuille actuel aux ordres à passer
   ========================================================================== */
const METHODS = {
  div: {name: "Diversification maximale", tag: "recommandée",
    help: "Le plus de paris indépendants possible, sans prévoir les rendements. Le curseur va du plus calme au plus risqué."},
  rp: {name: "Parité de risque", tag: "",
    help: "Chaque ligne apporte la même part du risque total. Plus de lignes, chacune plus petite."},
  cible: {name: "Ma cible", tag: "",
    help: "Tu fixes la répartition voulue. Chaque versement va vers ce qui manque le plus."}
};

/* univers proposé : une part par indice (celle détenue, sinon capitalisante, puis la moins chère), sans levier */
function universe(opts, heldIds, CR) {
  const byFam = new Map();
  A.forEach(a => {
    if (!RK.has(a) || !PX(a)) return;
    if (heldIds.has(a.id)) { byFam.set(a.fam, a); return; }
    if (a.pea === false || a.cat === "Levier / short" || CR.why(a)) return;
    if (CR.caps.some(r => (shareOf(a, r.f, r.n) || 0) > r.cap + 1e-9)) return;     // plafond pays ou secteur
    if (a.k === "act" && !opts.stocks) return;
    const b = byFam.get(a.fam);
    if (b && heldIds.has(b.id)) return;
    const key = x => [x.type === "Acc" ? 0 : 1, x.free ? 0 : 1, x.ter || 0, -(x.aum || 0)];
    if (!b || key(a) < key(b)) byFam.set(a.fam, a);
  });
  return [...byFam.values()];
}

function planFor(opts) {
  const P = portfolio(), CR = critCtx(), locks = new Set(S.set.locks || []);
  const held = new Map(P.rows.map(r => [r.a.id, r]));
  const heldIds = new Set(held.keys());
  const outside = P.rows.filter(r => !RK.has(r.a));             // titres sans assez d'historique : laissés tels quels
  const list = universe(opts, heldIds, CR);
  const budget = Math.max(0, +opts.budget || 0);
  const V0 = P.rows.filter(r => RK.has(r.a)).reduce((s, r) => s + r.value, 0), V = V0 + budget;
  if (!list.length || V <= 0) return {empty: true, P};
  const cap = opts.cap || 0.4;
  const bounds = l => {
    const lo = new Float64Array(l.length), hi = new Float64Array(l.length);
    l.forEach((a, i) => {
      const h = held.get(a.id), keep = h && (locks.has(a.id) || !opts.sells);
      lo[i] = keep ? h.value / V : 0;
      hi[i] = Math.max(cap, lo[i]);
    });
    let s = 0; lo.forEach(x => { s += x; });
    if (s > 1) lo.forEach((x, i) => { lo[i] = x / s; });           // rien à investir : on garde l'existant
    return {lo, hi};
  };
  const solve = l => {
    const M = RK.cov(l), {lo, hi} = bounds(l);
    let w, fr = null;
    if (opts.method === "rp") w = RK.riskParity(M, lo, hi);
    else if (opts.method === "cible") w = targetWeights(l, lo, hi, V, held);
    else {
      fr = RK.frontier(M, lo, hi);
      const k = opts.slider == null ? fr.best : Math.round(opts.slider * (fr.pts.length - 1));
      w = fr.pts[Math.max(0, Math.min(fr.pts.length - 1, k))].w;
    }
    return {M, w, fr};
  };
  let sol = solve(list);
  // au plus maxNew nouvelles lignes : les plus grosses, puis on recalcule sur ce choix
  const fresh = list.map((a, i) => [a, sol.w[i]]).filter(([a, w]) => !heldIds.has(a.id) && w * V >= FEES.minBuy).sort((x, y) => y[1] - x[1]);
  const keepNew = new Set(fresh.slice(0, opts.maxNew).map(x => x[0].id));
  const small = list.filter(a => heldIds.has(a.id) || keepNew.has(a.id));
  const full = sol;
  if (small.length && small.length < list.length) sol = solve(small);
  const L = small.length ? small : list;

  // ventes éventuelles (lignes non verrouillées, écart assez grand pour valoir des frais)
  const orders = [];
  let cash = budget;
  const after = new Map(P.rows.map(r => [r.a.id, r.value]));
  if (opts.sells) L.forEach((a, i) => {
    const h = held.get(a.id); if (!h || locks.has(a.id)) return;
    const extra = h.value - sol.w[i] * V, px = PX(a);
    if (extra < Math.max(FEES.minBuy, 0.03 * V)) return;
    const nq = Math.min(h.q, Math.floor(extra / px + 1e-9)); if (nq < 1) return;
    const amt = nq * px, fee = sellFee(a, amt);
    orders.push({k: "V", a, n: nq, amt, fee}); cash += amt - fee; after.set(a.id, h.value - amt);
  });
  // achats en parts entières : on comble les plus gros manques d'abord, sans dépasser l'argent disponible
  const want = L.map((a, i) => ({a, px: PX(a), need: sol.w[i] * V - (held.get(a.id) ? held.get(a.id).value : 0), n: 0, isNew: !heldIds.has(a.id)}))
    .filter(x => x.need > 0 && x.px);
  const costOf = (x, n) => n * x.px + (n ? buyFee(x.a, n * x.px) : 0);
  let spent = 0;
  want.sort((x, y) => y.need - x.need).forEach(x => {
    let k = Math.floor(x.need / x.px + 1e-9);
    while (k > 0 && spent + costOf(x, k) > cash + 1e-9) k--;
    if (k > 0 && k * x.px < FEES.minBuy) k = 0;
    x.n = k; spent += costOf(x, k);
  });
  for (let guard = 0; guard < 500; guard++) {                   // le reste, une part à la fois
    let pick = null;
    for (const x of want) {
      const add = costOf(x, x.n + 1) - costOf(x, x.n);
      if (spent + add > cash + 1e-9) continue;
      if (x.n === 0 && (x.n + 1) * x.px < FEES.minBuy) {
        const k = Math.ceil(FEES.minBuy / x.px);
        if (k * x.px > x.need + x.px * 0.6 || spent + costOf(x, k) > cash + 1e-9) continue;
      }
      const gap = (x.need - x.n * x.px) / x.px;
      if (gap < 0.4) continue;
      if (!pick || gap > pick.gap) pick = {x, gap};
    }
    if (!pick) break;
    const x = pick.x;
    if (x.n === 0 && x.px < FEES.minBuy) { const k = Math.ceil(FEES.minBuy / x.px); spent += costOf(x, k); x.n = k; }
    else { spent += costOf(x, x.n + 1) - costOf(x, x.n); x.n++; }
  }
  want.filter(x => x.n > 0).sort((x, y) => y.n * y.px - x.n * x.px).forEach(x => {
    const amt = x.n * x.px;
    orders.push({k: "A", a: x.a, n: x.n, amt, fee: buyFee(x.a, amt)});
    after.set(x.a.id, (after.get(x.a.id) || 0) + amt);
  });
  const fees = orders.reduce((s, o) => s + o.fee, 0);
  const invested = orders.filter(o => o.k === "A").reduce((s, o) => s + o.amt, 0);
  return {P, orders, fees, invested, left: cash - spent, full, sol, list: L, outside, V,
    before: snapshot(new Map(P.rows.map(r => [r.a.id, r.value]))), after: snapshot(after), budget};
}

/* indicateurs d'un ensemble de lignes (id -> valeur) */
function snapshot(values) {
  const rows = [...values.entries()].map(([id, v]) => [BY.get(id), v]).filter(([a, v]) => a && v > 0.5);
  const tot = rows.reduce((s, x) => s + x[1], 0);
  if (!tot) return null;
  const items = rows.map(([a, v]) => [a, v / tot]);
  const inR = items.filter(([a]) => RK.has(a));
  let vol = null, b = null;
  if (inR.length) {
    const M = RK.cov(inR.map(x => x[0])), t = inR.reduce((s, x) => s + x[1], 0), w = Float64Array.from(inR.map(x => x[1] / t));
    vol = Math.sqrt(RK.variance(M, w)); b = RK.bets(M, w);
  }
  const us = expo(items, "countries").find(x => x[0] === "États-Unis");
  const top = items.slice().sort((x, y) => y[1] - x[1])[0];
  return {items, vol, bets: b, us: us ? us[1] : 0, top, bad: vol != null ? -1.65 * vol : null, fac: RK.factors(items)};
}

/* ma cible, ramenée à 100 % et regroupée par indice suivi */
function targetMap() {
  const m = new Map(); let tot = 0;
  (S.target || []).forEach(x => { const a = BY.get(x.id), w = +x.w || 0; if (a && w > 0) { m.set(a.fam, (m.get(a.fam) || 0) + w); tot += w; } });
  if (!tot) return null;
  m.forEach((v, k) => m.set(k, v / tot));
  return m;
}
/* méthode « Ma cible » : on se rapproche de la cible sans dépasser les bornes */
function targetWeights(list, lo, hi, V, held) {
  const t = targetMap(), w = new Float64Array(list.length);
  if (!t) return RK.project(lo, lo, hi);
  const famCount = new Map(); list.forEach(a => famCount.set(a.fam, (famCount.get(a.fam) || 0) + 1));
  list.forEach((a, i) => { w[i] = (t.get(a.fam) || 0) / famCount.get(a.fam); });
  return RK.project(w, lo, hi.map(() => 1));
}

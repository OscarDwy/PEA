"use strict";
/* ==========================================================================
   Investir : prochain achat, plan de versements, simulateur
   ========================================================================== */

let invTab = "next", scWin = 3, optN = 5, optCap = 40, optObj = null, dcaAmt = 100, dcaYears = 5, _invTimer = null;
const OBJ = {sharpe: "Meilleur Sharpe", vol: "Moins de volatilité", cible: "Suivre ma cible"};
const OBJ_HELP = {
  sharpe: "Le site cherche les achats qui donnent le plus de rendement pour le risque pris.",
  vol: "Le site cherche les achats qui font le moins varier la valeur de ton portefeuille.",
  cible: "Tu fixes la répartition que tu veux avoir à terme, le site propose les achats qui t'en rapprochent."
};
const ans = y => `${y} an${y > 1 ? "s" : ""}`;
const isAcc = a => a.k === "act" || a.type === "Acc" ? 1 : 0;

/* ---------- préparation du calcul ---------- */
function holdOf(P) { return P.rows.filter(r => maxWeeks(r.a) >= 26).map(r => ({a: r.a, q: r.q, value: r.value})); }
function envOf(hold, years) {
  let W = WIN[years], cut = null;
  hold.forEach(h => { if (maxWeeks(h.a) < W) { W = maxWeeks(h.a); cut = h.a; } });
  return {W, cut, years, M: moments(W), rf: rfOf(W)};
}
/* ma cible, ramenée à 100 % et regroupée par indice suivi */
function targetMap() {
  const m = new Map(); let tot = 0;
  S.target.forEach(x => { const a = BY.get(x.id), w = +x.w || 0; if (a && w > 0) { m.set(a.fam, (m.get(a.fam) || 0) + w); tot += w; } });
  if (!tot) return null;
  m.forEach((v, k) => m.set(k, v / tot));
  return m;
}
/* arrondit des poids [[actif, part]] en pourcentages entiers dont la somme fait 100 */
function toPercents(ws) {
  const out = ws.map(([a, w]) => ({id: a.id, w: Math.round(w * 100)})).filter(x => x.w > 0);
  const d = 100 - out.reduce((t, x) => t + x.w, 0);
  if (out.length && d) out.reduce((x, y) => y.w > x.w ? y : x).w += d;
  return out;
}
/* la part à acheter pour un indice : celle déjà détenue, sinon capitalisante, puis la moins chère en frais, puis celle qui laisse le moins de reste */
function bestClass(list, budget, held) {
  const aff = list.map(a => ({a, f: fit(a, budget)})).filter(x => x.f);
  if (!aff.length) return null;
  const h = aff.find(x => held.has(x.a.id));
  if (h) return h.a;
  aff.sort((x, y) => (isAcc(y.a) - isAcc(x.a)) || ((x.a.ter || 0) - (y.a.ter || 0)) || ((y.f.amt) - (x.f.amt)) || ((y.a.aum || 0) - (x.a.aum || 0)));
  return aff[0].a;
}
function candidatesFor(opts, held, budget, W, excl, CR, only) {
  const list = []; let nHist = 0, nPrice = 0, nCrit = 0;
  FAM.forEach((all, fam) => {
    if (excl && excl.has(fam)) return;
    if (only && !only.has(fam)) return;                          // on suit une cible : seuls ses titres sont achetés
    let c = all.filter(a => a.pea !== false && PX(a) && !a.stale && a.cat !== "Levier / short" && (opts.stocks || only || a.k === "etf"));
    if (!c.length) return;
    if (CR && CR.active) { c = c.filter(a => !CR.why(a)); if (!c.length) { nCrit++; return; } }
    const withHist = c.filter(a => covers(a, W));
    if (!withHist.length) { nHist++; return; }
    const b = bestClass(withHist, budget, held);
    if (!b) { nPrice++; return; }
    list.push(b);
  });
  return {list, nHist, nPrice, nCrit};
}

/* ---------- recherche des meilleurs achats (parts entières, frais compris) ---------- */
function searchBuys(hold, budget, opts, env, extra) {
  extra = extra || {};
  const mu = env.M.mu, cov = env.M.cov, rf = env.rf, feeBase = extra.feeBase || 0, tgt = extra.target;
  const V0 = hold.reduce((s, h) => s + h.value, 0);
  let base = 0, mh = 0;
  for (const h of hold) { mh += h.value * mu[h.a.i]; for (const k of hold) base += h.value * k.value * cov[h.a.i * N + k.a.i]; }
  const held = new Set(hold.map(h => h.a.id)), CR = extra.cr || critCtx(opts.crit);
  const cc = candidatesFor(opts, held, budget, env.W, extra.excl, CR, tgt ? new Set(tgt.keys()) : null), cands = cc.list, C = cands.length;
  // plafonds par pays ou secteur : poids après achat sous le plafond, ou pas plus haut qu'avant
  const nCap = CR.caps.length, capV = CR.caps.map(r => r.cap), capH = capV.map(() => 0);
  hold.forEach(h => CR.ex(h.a).forEach((x, r) => { capH[r] += h.value * x; }));
  const capB = capH.map(x => V0 > 0 ? x / V0 : 0);
  const g = cands.map(c => { let x = 0; for (const h of hold) x += cov[c.i * N + h.a.i] * h.value; return x; });
  const famHold = new Map(); hold.forEach(h => famHold.set(h.a.fam, (famHold.get(h.a.fam) || 0) + h.value));
  const famAll = tgt ? [...new Set([...tgt.keys(), ...famHold.keys()])] : null;
  const dist = (lines, V) => {
    let d = 0; const add = new Map();
    lines.forEach(l => add.set(l.a.fam, (add.get(l.a.fam) || 0) + l.amt));
    famAll.forEach(f => { d += Math.abs(((famHold.get(f) || 0) + (add.get(f) || 0)) / V - (tgt.get(f) || 0)); });
    add.forEach((v, f) => { if (!tgt.has(f) && !famHold.has(f)) d += v / V; });
    return d / 2;
  };
  const res = {top: [], bestK: {}, minVol: null, maxSh: null, nHist: cc.nHist, nPrice: cc.nPrice, nCrit: cc.nCrit, nCand: C, tested: 0, capped: 0};
  let thr = -Infinity;
  const consider = (lines, V, msum, vsum) => {
    for (let r = 0; r < nCap; r++) {
      let x = capH[r];
      for (const l of lines) x += l.amt * CR.ex(l.a)[r];
      if (x / V > capV[r] + 1e-9 && x / V > capB[r] + 1e-9) { res.capped++; return; }
    }
    let fees = feeBase, cost = 0;
    for (const l of lines) { fees += l.fee; cost += l.amt; }
    const m = msum / V, vol = Math.sqrt(Math.max(vsum, 0) * 52) / V;
    const sh = vol > 1e-9 ? (m * 52 - rf - fees / V) / vol : -Infinity;          // frais amortis sur un an
    const score = opts.obj === "vol" ? -vol - fees / V : opts.obj === "cible" && tgt ? -dist(lines, V) - fees / V : sh;
    res.tested++;
    const k = lines.length, bk = res.bestK[k];
    const keep = score > thr || !bk || score > bk.score || !res.minVol || vol < res.minVol.vol || !res.maxSh || sh > res.maxSh.sh;
    if (!keep) return;
    const o = {lines, cost, fees, score, vol, sh, k, V};
    if (!bk || score > bk.score) res.bestK[k] = o;
    if (!res.minVol || vol < res.minVol.vol) res.minVol = o;
    if (!res.maxSh || sh > res.maxSh.sh) res.maxSh = o;
    if (score > thr) {
      res.top.push(o);
      if (res.top.length > 400) { res.top.sort((x, y) => y.score - x.score); res.top.length = 80; thr = res.top[79].score; }
    }
  };
  // un seul ordre
  const full = cands.map(c => fit(c, budget));
  for (let i = 0; i < C; i++) {
    const x = full[i]; if (!x) continue;
    const ci = cands[i].i, a = x.amt;
    consider([x], V0 + a, mh + a * mu[ci], base + 2 * a * g[i] + a * a * cov[ci * N + ci]);
  }
  // deux ordres
  if (budget >= 2 * FEES.minBuy) {
    const SPL = [0.3, 0.4, 0.5, 0.6, 0.7], part = SPL.map(s => cands.map(c => fit(c, budget * s)));
    for (let i = 0; i < C; i++) for (let j = i + 1; j < C; j++) {
      const ci = cands[i].i, cj = cands[j].i, cij = cov[ci * N + cj]; let seen = "";
      for (let s = 0; s < SPL.length; s++) {
        const x = part[s][i]; if (!x) continue;
        const y = fit(cands[j], budget - x.amt - x.fee); if (!y) continue;
        const key = "|" + x.n + "/" + y.n; if (seen.includes(key)) continue; seen += key;
        const a = x.amt, b = y.amt;
        consider([x, y], V0 + a + b, mh + a * mu[ci] + b * mu[cj],
          base + 2 * a * g[i] + 2 * b * g[j] + a * a * cov[ci * N + ci] + b * b * cov[cj * N + cj] + 2 * a * b * cij);
      }
    }
  }
  // trois ordres, à partir des meilleures paires
  if (budget >= 3 * FEES.minBuy) {
    const pairs = res.top.filter(o => o.k === 2).sort((x, y) => y.score - x.score).slice(0, 8);
    const pos = new Map(cands.map((c, i) => [c.id, i]));
    for (const p of pairs) {
      const i = pos.get(p.lines[0].a.id), j = pos.get(p.lines[1].a.id);
      const x = fit(cands[i], budget / 3), y = fit(cands[j], budget / 3); if (!x || !y) continue;
      const ci = cands[i].i, cj = cands[j].i;
      for (let k = 0; k < C; k++) {
        if (k === i || k === j) continue;
        const z = fit(cands[k], budget - x.amt - x.fee - y.amt - y.fee); if (!z) continue;
        const ck = cands[k].i, a = x.amt, b = y.amt, c = z.amt;
        consider([x, y, z], V0 + a + b + c, mh + a * mu[ci] + b * mu[cj] + c * mu[ck],
          base + 2 * a * g[i] + 2 * b * g[j] + 2 * c * g[k] + a * a * cov[ci * N + ci] + b * b * cov[cj * N + cj] + c * c * cov[ck * N + ck]
          + 2 * a * b * cov[ci * N + cj] + 2 * a * c * cov[ci * N + ck] + 2 * b * c * cov[cj * N + ck]);
      }
    }
  }
  res.top.sort((x, y) => y.score - x.score);
  return res;
}

/* note d'un ensemble d'ordres quelconque, avec la même formule que la recherche */
function evalProp(hold, lines, feeBase, opts, env, tgt) {
  const mu = env.M.mu, cov = env.M.cov, pos = hold.map(h => [h.a, h.value]).concat(lines.map(l => [l.a, l.amt]));
  let V = 0, m = 0, v = 0, fees = feeBase || 0, cost = 0;
  for (const [a, x] of pos) { V += x; m += x * mu[a.i]; for (const [b, y] of pos) v += x * y * cov[a.i * N + b.i]; }
  lines.forEach(l => { fees += l.fee; cost += l.amt; });
  const vol = Math.sqrt(Math.max(v, 0) * 52) / V, sh = vol > 1e-9 ? (m / V * 52 - env.rf - fees / V) / vol : -Infinity;
  let score = sh;
  if (opts.obj === "vol") score = -vol - fees / V;
  else if (opts.obj === "cible" && tgt) {
    const fam = new Map(); pos.forEach(([a, x]) => fam.set(a.fam, (fam.get(a.fam) || 0) + x / V));
    let d = 0; new Set([...tgt.keys(), ...fam.keys()]).forEach(f => { d += Math.abs((fam.get(f) || 0) - (tgt.get(f) || 0)); });
    score = -d / 2 - fees / V;
  }
  return {score, vol, sh, fees, cost, V};
}
/* s'il reste de quoi acheter une part de plus sans dégrader l'objectif, on complète les ordres */
function topUp(hold, o, cash, opts, env, tgt, CR) {
  const tol = opts.obj === "sharpe" ? 0.01 : 0.002, ref = o.score, feeBase = o.sell ? o.sell.fee : 0;
  for (let guard = 0; guard < 500; guard++) {
    const left = cash - o.cost - o.fees; let best = null;
    o.lines.forEach((l, i) => {
      const px = PX(l.a), amt = l.amt + px, fee = buyFee(l.a, amt);
      if (px + fee - l.fee > left + 1e-9) return;
      const lines = o.lines.map((x, j) => j === i ? {a: l.a, n: l.n + 1, amt, fee} : x);
      if (CR && !CR.capsOK(hold, lines)) return;
      const e = evalProp(hold, lines, feeBase, opts, env, tgt);
      if (!best || e.score > best.e.score) best = {lines, e};
    });
    if (!best || best.e.score < ref - tol) break;
    o.lines = best.lines; Object.assign(o, best.e);
  }
  return o;
}

/* portefeuille après une proposition : [[actif, valeur]] */
function afterOf(hold, o) {
  const m = new Map(hold.map(h => [h.a.id, h.value]));
  if (o.sell) m.delete(o.sell.a.id);
  o.lines.forEach(l => m.set(l.a.id, (m.get(l.a.id) || 0) + l.amt));
  return [...m.entries()].map(([id, v]) => [BY.get(id), v]);
}
const weights = vals => { const t = vals.reduce((s, x) => s + x[1], 0) || 1; return vals.map(([a, v]) => [a, v / t]); };
function describe(items, tgt, CR) {
  const d = {st: {1: pstats(items, 1), 3: pstats(items, 3), 5: pstats(items, 5)}};
  d.rules = CR ? CR.rules.map(r => ruleShare(items, r)) : [];
  const c = expo(items, "countries"), s = expo(items, "sectors");
  d.topC = topOf(c); d.topS = topOf(s); d.conc = (hhi(c) || 0) + (hhi(s) || 0);
  if (tgt) {
    const fam = new Map(); items.forEach(([a, w]) => fam.set(a.fam, (fam.get(a.fam) || 0) + w));
    let x = 0; new Set([...tgt.keys(), ...fam.keys()]).forEach(f => { x += Math.abs((fam.get(f) || 0) - (tgt.get(f) || 0)); });
    d.dist = x / 2;
  }
  return d;
}

/* ---------- propositions pour un budget ---------- */
function propose(P, budget, opts) {
  const hold = holdOf(P), env = envOf(hold, opts.win), tgt = opts.obj === "cible" ? targetMap() : null, CR = critCtx(opts.crit);
  const out = {env, props: [], before: hold.length ? describe(weights(hold.map(h => [h.a, h.value])), tgt, CR) : null, budget, tgt, cr: CR,
               skipped: P.rows.filter(r => maxWeeks(r.a) < 26).map(r => r.a), offCrit: CR.active ? P.rows.filter(r => CR.why(r.a)).map(r => r.a) : []};
  if (opts.obj === "cible" && !tgt) { out.msg = "<b>Il manque ta cible</b>Renseigne-la dans le cadre « Ma cible » juste au-dessus : le site proposera ensuite les achats qui t'en rapprochent."; return out; }
  if (budget < FEES.minBuy) { out.msg = `Un ordre d'achat doit faire au moins ${FEES.minBuy} € sur un PEA BoursoBank : avec ${eur2(budget)}, aucun ordre n'est possible.`; return out; }
  const r = searchBuys(hold, budget, opts, env, {target: tgt, cr: CR});
  out.res = r;
  if (!r.top.length) {
    out.msg = tgt ? "<b>Aucun titre de ta cible n'est achetable avec ce montant</b>Leur part coûte plus que le montant disponible, ou tes critères les écartent. Augmente le versement ou ajuste ta cible."
      : CR.active ? "<b>Aucun achat ne respecte tes critères avec ce montant</b>Assouplis un critère ou augmente le versement." : "Aucun achat possible avec ce montant et ces réglages.";
    return out;
  }
  const main = opts.obj === "vol" ? "Volatilité la plus basse" : opts.obj === "cible" ? "Le plus proche de ma cible" : "Meilleur Sharpe";
  const picks = [[main, r.top[0]]];
  const alt = r.top[0].k === 1 ? r.bestK[2] : r.bestK[1];
  if (alt) picks.push([alt.k === 1 ? "En un seul ordre" : "En deux ordres", alt]);
  if (opts.obj === "vol" && r.maxSh) picks.push(["Meilleur Sharpe", r.maxSh]);
  if (opts.obj === "sharpe" && r.minVol) picks.push(["Volatilité la plus basse", r.minVol]);
  // le moins concentré parmi les meilleures options
  let lc = null;
  r.top.slice(0, 60).forEach(o => { const items = weights(afterOf(hold, o)); o._conc = (hhi(expo(items, "countries")) || 0) + (hhi(expo(items, "sectors")) || 0); if (!lc || o._conc < lc._conc) lc = o; });
  if (lc && opts.obj !== "cible") picks.push(["Le moins concentré", lc]);
  // avec la vente d'une ligne
  if (opts.sells && hold.length) {
    let best = null;
    for (const h of hold) {
      const amt = h.q * PX(h.a), fee = sellFee(h.a, amt);
      const rs = searchBuys(hold.filter(x => x !== h), budget + amt - fee, opts, env, {excl: new Set([h.a.fam]), feeBase: fee, target: tgt, cr: CR});
      const o = rs.top[0]; if (!o) continue;
      o.sell = {a: h.a, n: h.q, amt, fee, k: "V"};
      if (!best || o.score > best.score) best = o;
    }
    const margin = opts.obj === "sharpe" ? 0.03 : opts.obj === "vol" ? 0.003 : 0.02;
    if (best && best.score > r.top[0].score + margin) picks.push(["Avec une vente", best]);
  }
  const seen = new Map();
  picks.forEach(([label, o]) => {
    if (!o._full) { topUp(o.sell ? hold.filter(h => h.a.id !== o.sell.a.id) : hold, o, budget + (o.sell ? o.sell.amt : 0), opts, env, tgt, CR); o._full = true; }
    const key = (o.sell ? "V" + o.sell.a.id + ";" : "") + o.lines.map(l => l.a.id + ":" + l.n).sort().join(";");
    if (seen.has(key)) { seen.get(key).labels.push(label); return; }
    const items = weights(afterOf(hold, o));
    const p = {labels: [label], o, items, after: describe(items, tgt, CR), left: budget + (o.sell ? o.sell.amt : 0) - o.cost - o.fees};
    seen.set(key, p); out.props.push(p);
  });
  return out;
}

/* ==========================================================================
   Réglages communs : objectif, historique, critères, cible
   ========================================================================== */
function critChips(CR) {
  const c = CR.crit, out = [];
  c.rules.forEach((r, i) => { if (r.n) out.push([`r:${i}`, capLabel(r)]); });
  if (c.noTheme) out.push(["t:noTheme", "Sans ETF sectoriels ni thématiques"]);
  if (c.accOnly) out.push(["t:accOnly", "ETF capitalisants uniquement"]);
  if (c.terMax != null) out.push(["t:terMax", `Frais des ETF ${nf(c.terMax, 2)} % max`]);
  (c.excl || []).forEach(id => { const a = BY.get(id); if (a) out.push([`x:${id}`, `Sans ${short(a.name)}`]); });
  return out.map(([k, l]) => `<span class="cchip">${esc(l)}<button data-crm="${k}" title="Retirer ce critère" aria-label="Retirer : ${esc(l)}">×</button></span>`).join("");
}
function removeCrit(k) {
  const c = S.set.crit, t = k[0], v = k.slice(2);
  if (t === "r") c.rules.splice(+v, 1);
  else if (t === "x") c.excl = c.excl.filter(x => x !== v);
  else if (v === "terMax") c.terMax = null;
  else c[v] = false;
  save();
}
function critLine(CR) {
  return `${critChips(CR) || `<span class="muted">Aucun : tous les titres peuvent être proposés.</span>`}
    <button class="btn small" data-crit>${CR.active ? "Modifier" : "Ajouter un critère"}</button>`;
}
function bindCrit(root, rerender) {
  root.querySelectorAll("[data-crm]").forEach(b => { b.onclick = () => { removeCrit(b.dataset.crm); rerender(); }; });
  root.querySelectorAll("[data-crit]").forEach(b => { b.onclick = () => openCritDialog(rerender); });
}
function settingsHTML(withSells) {
  const s = S.set, CR = critCtx();
  return `<div class="setg">
    <div class="lb">Objectif</div>
    <div class="ct"><div class="seg" id="objSeg">${Object.entries(OBJ).map(([k, l]) => `<button data-o="${k}" class="${s.obj === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <span class="expl">${OBJ_HELP[s.obj]}</span></div>
    <div class="lb">Historique ${q("hist")}</div>
    <div class="ct"><div class="seg" id="winSeg">${[1, 3, 5].map(y => `<button data-w="${y}" class="${s.win === y ? "on" : ""}">${ans(y)}</button>`).join("")}</div>
      <label class="chk"><input type="checkbox" id="optStocks" ${s.stocks ? "checked" : ""}> Inclure les actions</label>
      ${withSells ? `<label class="chk" data-tip="Le site peut proposer de vendre une ligne entière pour acheter autre chose. Les frais de vente sont comptés."><input type="checkbox" id="optSells" ${s.sells ? "checked" : ""}> Autoriser une vente</label>` : ""}
      <span class="rf">Taux sans risque <input class="fld num" id="rfIn" inputmode="decimal" value="${s.rf != null ? nf(s.rf * 100, 2) : ""}" placeholder="${nf(rfOf(WIN[s.win]) * 100, 2)}"> % ${q("rf", true)}</span></div>
    <div class="lb">Mes critères ${q("crit")}</div>
    <div class="ct">${critLine(CR)}</div>
  </div>`;
}
function bindSettings(root, rerender) {
  root.querySelectorAll("#objSeg button").forEach(b => { b.onclick = () => { S.set.obj = b.dataset.o; save(); rerender(); }; });
  root.querySelectorAll("#winSeg button").forEach(b => { b.onclick = () => { S.set.win = +b.dataset.w; save(); rerender(); }; });
  root.querySelector("#optStocks").onchange = e => { S.set.stocks = e.target.checked; save(); rerender(); };
  const sl = root.querySelector("#optSells"); if (sl) sl.onchange = e => { S.set.sells = e.target.checked; save(); rerender(); };
  root.querySelector("#rfIn").onchange = e => {
    const v = parseFloat(e.target.value.replace(",", "."));
    S.set.rf = isFinite(v) ? v / 100 : null; save(); rerender();
  };
  bindCrit(root, rerender);
}
const later = f => { clearTimeout(_invTimer); _invTimer = setTimeout(f, 280); };

/* ---------- dialogue : mes critères ---------- */
const CAPS = [[0, "aucun"], [0.1, "10 % au plus"], [0.2, "20 % au plus"], [0.3, "30 % au plus"], [0.4, "40 % au plus"], [0.5, "50 % au plus"]];
function openCritDialog(done) {
  const dlg = $("dialog"), c = S.set.crit;
  const draw = () => {
    dlg.innerHTML = `<h2>Mes critères</h2>
      <p class="sub">Tes règles personnelles. Elles s'appliquent à toutes les propositions du site : prochain achat, plan de versements, composition automatique.</p>
      <h4>Pays et secteurs à éviter ou à limiter</h4>
      ${c.rules.map((r, i) => `<div class="rule" data-i="${i}">
        <span class="kind">${r.f === "countries" ? "Pays" : "Secteur"}</span>
        <select class="sel" data-k="n" aria-label="${r.f === "countries" ? "Pays" : "Secteur"}">${NAMES[r.f].map(n => `<option ${n === r.n ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
        <select class="sel" data-k="cap" aria-label="Limite">${CAPS.map(([v, l]) => `<option value="${v}" ${Math.abs((r.cap || 0) - v) < 1e-9 ? "selected" : ""}>${l}</option>`).join("")}</select>
        <button class="del" data-rm="${i}" title="Retirer">×</button></div>`).join("")}
      <div class="actions" style="margin-top:8px"><button class="btn small" id="crAddC">Ajouter un pays</button><button class="btn small" id="crAddS">Ajouter un secteur</button></div>
      <p class="hint"><b>Aucun</b> écarte tout titre investi à plus de 3 % dans ce pays ou ce secteur : sans États-Unis, un ETF Monde n'est donc plus proposé.
        <b>Un plafond</b> limite son poids dans l'ensemble de ton portefeuille après l'achat.<br>
        Les données n'ont pas de catégorie « IA » : pour l'éviter, limite le secteur Technologie et écarte les ETF thématiques ci-dessous.</p>
      <h4>Types de titres</h4>
      <label class="opt"><input type="checkbox" id="crTheme" ${c.noTheme ? "checked" : ""}> Sans ETF sectoriels ni thématiques</label>
      <label class="opt"><input type="checkbox" id="crAcc" ${c.accOnly ? "checked" : ""}> ETF capitalisants uniquement (dividendes réinvestis dans le fonds)</label>
      <div class="formrow" style="margin:8px 0 0">Frais annuels des ETF
        <select class="sel" id="crTer" style="width:auto">${[[null, "sans limite"], [0.15, "0,15 % au plus"], [0.25, "0,25 % au plus"], [0.35, "0,35 % au plus"], [0.5, "0,50 % au plus"]].map(([v, l]) =>
          `<option value="${v == null ? "" : v}" ${c.terMax === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <h4>Titres à ne plus proposer</h4>
      <div id="crPick">${pickerHTML(null, "Chercher un titre à écarter…")}</div>
      <div class="cchips">${(c.excl || []).map(id => { const a = BY.get(id); return a ? `<span class="cchip">${esc(short(a.name))}<button data-xrm="${id}" title="Proposer à nouveau">×</button></span>` : ""; }).join("")}</div>
      <div class="foot"><button class="btn quiet danger" id="crClear">Tout effacer</button><span class="sp"></span><button class="btn primary" id="crOk">Terminé</button></div>`;
    const re = () => { save(); draw(); };
    dlg.querySelectorAll(".rule").forEach(row => {
      const r = c.rules[+row.dataset.i];
      row.querySelector('[data-k="n"]').onchange = e => { r.n = e.target.value; re(); };
      row.querySelector('[data-k="cap"]').onchange = e => { r.cap = +e.target.value; re(); };
    });
    dlg.querySelectorAll("[data-rm]").forEach(b => { b.onclick = () => { c.rules.splice(+b.dataset.rm, 1); re(); }; });
    const add = f => {
      const used = new Set(c.rules.filter(r => r.f === f).map(r => r.n)), pref = f === "countries" ? "États-Unis" : "Technologie";
      c.rules.push({f, n: NAMES[f].includes(pref) && !used.has(pref) ? pref : NAMES[f].find(n => !used.has(n)) || NAMES[f][0], cap: 0}); re();
    };
    $("crAddC").onclick = () => add("countries");
    $("crAddS").onclick = () => add("sectors");
    $("crTheme").onchange = e => { c.noTheme = e.target.checked; re(); };
    $("crAcc").onchange = e => { c.accOnly = e.target.checked; re(); };
    $("crTer").onchange = e => { c.terMax = e.target.value === "" ? null : +e.target.value; re(); };
    bindPicker($("crPick"), a => { if (!c.excl.includes(a.id)) c.excl.push(a.id); re(); });
    dlg.querySelectorAll("[data-xrm]").forEach(b => { b.onclick = () => { c.excl = c.excl.filter(x => x !== b.dataset.xrm); re(); }; });
    $("crClear").onclick = () => { S.set.crit = CRIT0(); save(); closeAll(); };
    $("crOk").onclick = closeAll;
  };
  draw();
  show("dialog", done);
}

/* ---------- ma cible : la répartition visée ---------- */
/* prix de la part la moins chère d'un indice (parmi les parts éligibles au PEA) */
const cheapest = a => Math.min(...FAM.get(a.fam).filter(x => x.pea !== false && PX(x)).map(x => PX(x)), PX(a) || Infinity);
function targetHTML(P, budget) {
  const t = S.target, tot = t.reduce((s, x) => s + (+x.w || 0), 0), CR = critCtx();
  const blocked = CR.active ? t.map(x => BY.get(x.id)).filter(a => a && CR.why(a)) : [];
  const dear = t.map(x => BY.get(x.id)).filter(a => a && (+budget || 0) >= FEES.minBuy && cheapest(a) > budget);
  const famNow = new Map(); P.rows.forEach(r => famNow.set(r.a.fam, (famNow.get(r.a.fam) || 0) + r.w));
  return `<div class="panel tgt">
    <h3>Ma cible ${t.length ? `<span class="src">total ${nf(tot, 0)} %${Math.abs(tot - 100) > 0.5 ? ", ramené à 100 % dans les calculs" : ""}</span>` : ""}</h3>
    <p class="hint" style="margin:0 0 12px">La répartition que tu veux avoir à terme. Rien n'est vendu pour y arriver : chaque versement va vers ce qui manque le plus.</p>
    ${t.length ? `<div class="trow h"><span>Titre</span><span>Cible</span><span>Aujourd'hui</span><span>Prix d'une part</span><span></span></div>` + t.map((x, i) => {
        const a = BY.get(x.id);
        return `<div class="trow" data-i="${i}">${pickerHTML(a)}<span class="inl"><input class="fld num" type="number" min="0" max="100" step="5" value="${x.w}" aria-label="Poids cible"> %</span>
          <span class="num muted">${a ? pctAbs(famNow.get(a.fam) || 0, 0) : "–"}</span><span class="num ${a && dear.includes(a) ? "warn" : "muted"}">${a ? eur2(cheapest(a)) : "–"}</span>
          <button class="del" data-trm="${i}" title="Retirer">×</button></div>`; }).join("")
      : `<div class="welcome" style="padding:18px"><b>Pas encore de cible</b>Compose-la toi-même, ou laisse le site en proposer une à partir de tes critères.</div>`}
    ${blocked.length ? `<div class="alert w">${blocked.map(a => `<b>${esc(short(a.name))}</b>`).join(", ")} : dans ta cible mais écarté par tes critères, donc jamais proposé. Retire-le de la cible ou assouplis le critère.</div>` : ""}
    ${dear.length ? `<div class="alert w">${dear.map(a => `<b>${esc(short(a.name))}</b>`).join(", ")} : une seule part coûte plus que les ${eur2(budget)} disponibles, le site ne peut pas l'acheter avec ce montant.</div>` : ""}
    <div class="actions"><button class="btn ${t.length ? "" : "primary"}" id="tgAuto" data-tip="Calcule la répartition qui aurait donné le meilleur Sharpe sur ${ans(S.set.win)} : 5 titres au plus, 40 % au plus par titre, parmi les titres achetables avec ton versement et dans le respect de tes critères.">Proposer une cible</button>
      <button class="btn" id="tgAdd">Ajouter un titre</button>
      ${P.rows.length ? `<button class="btn quiet" id="tgMine" data-tip="Reprend la répartition actuelle de ton portefeuille comme point de départ.">Partir de mon portefeuille</button>` : ""}
      ${t.length ? `<span class="sp"></span><button class="btn quiet danger" id="tgClear">Vider la cible</button>` : ""}</div>
  </div>`;
}
function bindTarget(root, P, budget, rerender) {
  const re = () => { save(); rerender(); };
  root.querySelectorAll(".trow[data-i]").forEach(row => {
    const x = S.target[+row.dataset.i];
    bindPicker(row.querySelector(".pick"), a => { x.id = a.id; re(); });
    row.querySelector("input[type=number]").onchange = e => { x.w = Math.max(0, parseFloat(e.target.value) || 0); re(); };
  });
  root.querySelectorAll("[data-trm]").forEach(b => { b.onclick = () => { S.target.splice(+b.dataset.trm, 1); re(); }; });
  $("tgAdd").onclick = () => { S.target.push({id: "", w: S.target.length ? 10 : 100}); re(); const p = $("inv").querySelectorAll(".trow .pick input"); if (p.length) p[p.length - 1].focus(); };
  $("tgAuto").onclick = () => {
    const w = optimize({stocks: S.set.stocks, budget: Math.max(+budget || 0, FEES.minBuy)}, S.set.win, 5, 0.4, "sharpe");
    if (!w.length) return toast("Aucun titre achetable ne respecte tes critères sur cette période");
    S.target = toPercents(w); re(); toast("Cible proposée, à ajuster si besoin");
  };
  const mine = $("tgMine"); if (mine) mine.onclick = () => { S.target = toPercents(P.rows.map(r => [r.a, r.w])); re(); };
  const clr = $("tgClear"); if (clr) clr.onclick = () => { S.target = []; re(); };
}

function renderInv() {
  const el = $("inv");
  const tabs = [["next", "Prochain achat", "Quoi acheter maintenant"], ["plan", "Plan de versements", "Quoi acheter mois après mois"], ["sim", "Simulateur", "Essayer une répartition"]];
  el.innerHTML = `<div class="steps" id="invSteps">${tabs.map(([k, t, d]) => `<button data-t="${k}" class="${invTab === k ? "on" : ""}"><b>${t}</b><small>${d}</small></button>`).join("")}</div>
    <div id="invBody"></div>`;
  el.querySelectorAll("#invSteps button").forEach(b => { b.onclick = () => { invTab = b.dataset.t; renderInv(); }; });
  ({next: renderNext, plan: renderPlan, sim: renderSim})[invTab]();
}
RENDER.inv = renderInv;

/* ==========================================================================
   Prochain achat
   ========================================================================== */
function propCard(p, i, R, opts) {
  const o = p.o, B = R.before, A2 = p.after, y = opts.win, sb = B && B.st[y], sa = A2.st[y];
  const delta = (b, a, f, better) => { if (!ok(a) || !ok(b)) return ""; const d = a - b; return `<span class="d ${Math.abs(d) < 1e-9 ? "" : (d > 0) === (better === "up") ? "pos" : "neg"}">${f(d)}</span>`; };
  const row = (label, b, a, f, fd, better, tip) => `<span class="k">${label}${tip ? " " + q(tip) : ""}</span>
    <span class="v">${B ? f(b) + '<span class="to">→</span>' : ""}<b>${f(a)}</b></span>${B ? delta(b, a, fd, better) || '<span class="d"></span>' : '<span class="d"></span>'}`;
  const key = opts.obj === "vol" ? "vol" : "sh";
  const chips = [1, 3, 5].map(yy => {
    const b = B && B.st[yy], a = A2.st[yy];
    if (!a || a.cut && yy !== y) return "";
    if (!B || !b) return `<span class="tag">${ans(yy)} : ${key === "vol" ? pctAbs(a.vol) : num(a.sh)}</span>`;
    const d = a[key] - b[key], good = key === "vol" ? d < -1e-4 : d > 0.005;
    return `<span class="tag ${good ? "g" : "r"}">${ans(yy)} ${key === "vol" ? sgn(d * 100, v => nf(v, 1)) + " pt" : sgn(d, v => nf(v, 2))}</span>`;
  }).filter(Boolean);
  const solid = opts.obj !== "cible" && B && [1, 3, 5].filter(yy => B.st[yy] && A2.st[yy] && !A2.st[yy].cut).length >= 2 && [1, 3, 5].every(yy => {
    const b = B.st[yy], a = A2.st[yy]; if (!b || !a || a.cut) return true; return key === "vol" ? a.vol < b.vol - 1e-4 : a.sh > b.sh + 0.005; });
  const ordHTML = (l, sell) => `<div class="ord ${sell ? "sell" : ""}"><span class="side">${sell ? "Vente" : "Achat"}</span>
      <span class="nm" data-open="${l.a.id}" title="${esc(l.a.name)}">${num(l.n, l.n % 1 ? 3 : 0)} × ${esc(short(l.a.name))}</span><span class="amt num">${eur2(l.amt)}</span>
      <span class="det num">${esc(l.a.ticker)} · ${num(PX(l.a), 2)} € la part · frais ${eur2(l.fee)}${l.a.k === "act" ? " · action" : ""}</span></div>`;
  const ruleRows = R.cr.rules.slice(0, 3).map((r, k) => `<span class="k">${esc(r.n)}</span>
    <span class="v">${B ? pctAbs(B.rules[k], 0) + '<span class="to">→</span>' : ""}<b>${pctAbs(A2.rules[k], 0)}</b></span><span class="d lim">${r.cap > 0 ? "max " + nf(r.cap * 100, 0) + " %" : "aucun"}</span>`).join("");
  return `<div class="prop ${i === 0 ? "first" : ""}" data-p="${i}">
    <div class="lab"><b>${esc(p.labels[0])}</b>${p.labels.slice(1).map(l => `<span class="tag b">${esc(l)}</span>`).join("")}${solid ? `<span class="tag g" data-tip="${TIP.solid}">Solide</span>` : ""}</div>
    ${o.sell ? ordHTML(o.sell, true) : ""}${o.lines.map(l => ordHTML(l, false)).join("")}
    <div class="tot num"><span>Investi <b>${eur2(o.cost)}</b>${o.fees ? ` · frais <b>${eur2(o.fees)}</b>` : ""}</span><span>Reste <b>${eur2(Math.max(0, p.left))}</b></span></div>
    <div class="mets num">
      ${R.tgt ? row("Écart à ma cible", B && B.dist, A2.dist, v => pctAbs(v, 0), v => sgn(v * 100, x => nf(x, 0)) + " pt", "down", "dist") : ""}
      ${row(`Sharpe ${ans(y)}`, sb && sb.sh, sa && sa.sh, v => num(v), v => sgn(v, x => nf(x, 2)), "up", "sharpe")}
      ${row("Volatilité", sb && sb.vol, sa && sa.vol, pctAbs, v => sgn(v * 100, x => nf(x, 1)) + " pt", "down", "vol")}
      ${row("Rendement", sb && sb.mu, sa && sa.mu, v => pct(v, 1), v => sgn(v * 100, x => nf(x, 1)) + " pt", "up", "mu")}
      ${ruleRows}
      <span class="k">Pays principal</span><span class="v wide">${B ? `<span class="nw">${topF(B.topC)}<span class="to">→</span></span> ` : ""}<b class="nw">${topF(A2.topC)}</b></span>
      <span class="k">Secteur principal</span><span class="v wide">${B ? `<span class="nw">${topF(B.topS)}<span class="to">→</span></span> ` : ""}<b class="nw">${topF(A2.topS)}</b></span>
    </div>
    ${chips.length ? `<div class="solid">${B ? "Effet selon la période" : (key === "vol" ? "Volatilité" : "Sharpe")} ${q("solid")} ${chips.join("")}</div>` : ""}
    <div class="go"><button class="btn primary" data-done data-tip="Une fois l'ordre passé chez BoursoBank, enregistre-le ici : ton portefeuille se met à jour tout seul.">Ordre passé</button>
      <button class="btn tipr" data-sim data-tip="Ouvre le portefeuille obtenu dans le simulateur, sans rien enregistrer.">Simuler</button></div>
  </div>`;
}
function searchNote(R, ms) {
  const r = R.res; if (!r) return "";
  const pl = (n, one, many) => `${nf(n, 0)} ${n > 1 ? many : one}`;
  return `${pl(r.tested, "combinaison testée", "combinaisons testées")} parmi ${pl(r.nCand, "titre", "titres")}, en parts entières (${ms} ms).`
    + (r.nCrit ? ` ${pl(r.nCrit, "indice écarté", "indices écartés")} par tes critères.` : "") + (r.capped ? ` ${pl(r.capped, "combinaison", "combinaisons")} au-dessus de tes plafonds.` : "")
    + (r.nPrice ? ` ${pl(r.nPrice, "trop cher", "trop chers")} pour ce montant.` : "") + (r.nHist ? ` ${pl(r.nHist, "écarté", "écartés")} faute d'historique sur la période.` : "");
}
function renderNext() {
  const body = $("invBody"), P = portfolio(), s = S.set, budget = (+s.add || 0) + P.cash;
  body.innerHTML = `<div class="hero">
      <div class="ask">Je verse <input id="addAmt" type="number" min="0" step="10" value="${s.add}" aria-label="Montant versé"> €
        <span class="then">${P.cash > 0 ? `+ ${eur2(P.cash)} de liquidités = ` : ""}<b id="budgetTxt">${eur2(budget)} à investir</b></span></div>
      ${settingsHTML(true)}
    </div>
    ${s.obj === "cible" ? targetHTML(P, budget) : ""}
    <div id="nextOut"></div>`;
  bindSettings(body, renderNext);
  if (s.obj === "cible") bindTarget(body, P, budget, renderNext);
  const run = () => {
    const P2 = portfolio(), bud = (+S.set.add || 0) + P2.cash, opts = {obj: s.obj, win: s.win, stocks: s.stocks, sells: s.sells};
    const t0 = performance.now(), R = propose(P2, bud, opts), ms = Math.round(performance.now() - t0);
    const y = s.win, sb = R.before && R.before.st[y], out = $("nextOut");
    if (!out) return;
    const notes = [];
    if (R.env.cut) notes.push(`Calcul sur ${Math.round(R.env.W / 4.345)} mois au lieu de ${ans(y)} : <b>${esc(short(R.env.cut.name))}</b> n'a pas plus d'historique.`);
    if (R.skipped.length) notes.push(`${R.skipped.map(a => `<b>${esc(short(a.name))}</b>`).join(", ")} : moins de 6 mois d'historique, laissé de côté dans les calculs.`);
    if (R.before) R.cr.rules.forEach((r, k) => { if (r.cap > 0 && R.before.rules[k] > r.cap + 0.005) notes.push(`<b>${esc(r.n)}</b> pèse déjà ${pctAbs(R.before.rules[k], 0)} de ton portefeuille, au-dessus de ton plafond de ${nf(r.cap * 100, 0)} % : le site ne propose que des achats qui ne l'augmentent pas.`); });
    if (R.offCrit.length) notes.push(`Déjà dans ton portefeuille mais hors de tes critères : ${R.offCrit.map(a => `<b>${esc(short(a.name))}</b>`).join(", ")}. Le site n'en rachètera pas, et ne te demande pas de vendre.`);
    out.innerHTML = `
      ${R.before ? `<div class="now num"><span>Aujourd'hui, sur ${R.env.cut ? Math.round(R.env.W / 4.345) + " mois" : ans(y)}</span>
        <span>Sharpe<b>${num(sb && sb.sh)}</b></span><span>Volatilité<b>${pctAbs(sb && sb.vol)}</b></span><span>Rendement moyen annualisé<b>${pct(sb && sb.mu, 1)}</b></span>
        ${R.tgt ? `<span>Écart à ma cible<b>${pctAbs(R.before.dist, 0)}</b></span>` : ""}</div>`
        : `<div class="now"><span>Portefeuille vide : les propositions partent de zéro.</span></div>`}
      ${notes.map(n => `<div class="alert w" style="margin-bottom:10px">${n}</div>`).join("")}
      ${R.msg ? `<div class="welcome">${R.msg}</div>` : `<div class="props">${R.props.map((p, i) => propCard(p, i, R, opts)).join("")}</div>`}
      <p class="hint">${searchNote(R, ms)}
        ${FEES.text} Dans le classement, les frais sont déduits du rendement. Classement calculé sur le passé : le Sharpe historique favorise ce qui a le mieux marché récemment, d'où le contrôle sur plusieurs périodes. Ce n'est pas un conseil.</p>`;
    out.querySelectorAll("[data-open]").forEach(x => { x.onclick = () => openDrawer(x.dataset.open); });
    out.querySelectorAll(".prop").forEach(c => {
      const p = R.props[+c.dataset.p];
      c.querySelector("[data-done]").onclick = () => openOrdersDialog({deposit: +S.set.add || 0,
        orders: (p.o.sell ? [{k: "V", a: p.o.sell.a, n: p.o.sell.n, fee: p.o.sell.fee}] : []).concat(p.o.lines.map(l => ({k: "A", a: l.a, n: l.n, fee: l.fee})))});
      c.querySelector("[data-sim]").onclick = () => {
        S.sc.list.push({name: p.labels[0], init: true, lines: afterOf(holdOf(P2), p.o).map(([a, v]) => ({id: a.id, amt: Math.round(v)}))});
        S.sc.active = S.sc.list.length - 1; save(); invTab = "sim"; renderInv();
      };
    });
  };
  $("addAmt").oninput = e => {
    S.set.add = Math.max(0, parseFloat(e.target.value) || 0); save();
    $("budgetTxt").textContent = `${eur2(S.set.add + P.cash)} à investir`;
    later(run);
  };
  run();
}

/* ==========================================================================
   Plan de versements
   ========================================================================== */
function buildPlan(P, opts, monthly, months) {
  const hold = holdOf(P).map(h => Object.assign({}, h)), env = envOf(hold, opts.win), tgt = opts.obj === "cible" ? targetMap() : null, CR = critCtx(opts.crit);
  const items = () => weights(hold.map(h => [h.a, h.value]));
  const out = {steps: [], env, tgt, cr: CR, before: hold.length ? describe(items(), tgt, CR) : null};
  if (opts.obj === "cible" && !tgt) { out.msg = "<b>Il manque ta cible</b>Renseigne-la dans le cadre « Ma cible » juste au-dessus."; return out; }
  let cash = P.cash;
  for (let m = 1; m <= months; m++) {
    cash += monthly;
    const r = cash >= FEES.minBuy ? searchBuys(hold, cash, opts, env, {target: tgt, cr: CR}) : null, o = r && r.top[0];
    if (!o) { out.steps.push({m, cash}); continue; }
    o.lines.forEach(l => { const h = hold.find(x => x.a.id === l.a.id); if (h) { h.value += l.amt; h.q += l.n; } else hold.push({a: l.a, q: l.n, value: l.amt}); });
    cash -= o.cost + o.fees;
    out.steps.push({m, o, cash, st: pstats(items(), opts.win)});
  }
  out.hold = hold; out.cash = cash; out.after = hold.length ? describe(items(), tgt, CR) : null;
  return out;
}
function renderPlan() {
  const body = $("invBody"), P = portfolio(), s = S.set;
  body.innerHTML = `<div class="hero">
      <div class="ask">Je verse <input id="plAmt" type="number" min="0" step="10" value="${s.monthly}" aria-label="Montant mensuel"> € par mois pendant
        <div class="seg" id="plM" style="display:inline-flex;font-size:14px;font-weight:400">${[3, 6, 12, 24].map(n => `<button data-n="${n}" class="${s.months === n ? "on" : ""}">${n} mois</button>`).join("")}</div></div>
      ${settingsHTML(false)}
    </div>
    ${s.obj === "cible" ? targetHTML(P, (+s.monthly || 0) + P.cash) : ""}
    <div id="planOut"></div>`;
  bindSettings(body, renderPlan);
  if (s.obj === "cible") bindTarget(body, P, (+s.monthly || 0) + P.cash, renderPlan);
  body.querySelectorAll("#plM button").forEach(b => { b.onclick = () => { S.set.months = +b.dataset.n; save(); renderPlan(); }; });
  const run = () => {
    const out = $("planOut"); if (!out) return;
    const opts = {obj: s.obj, win: s.win, stocks: s.stocks, sells: false}, y = s.win;
    const R = buildPlan(P, opts, +S.set.monthly || 0, s.months);
    if (R.msg) { out.innerHTML = `<div class="welcome" style="margin-top:18px">${R.msg}</div>`; return; }
    const B = R.before, A2 = R.after, sb = B && B.st[y], sa = A2 && A2.st[y];
    const bought = R.steps.filter(x => x.o).length;
    const cmp = (l, b, a, f, tip) => `<div class="kpi" ${tip ? `data-tip="${TIP[tip]}"` : ""}><small>${l}</small><b>${f(a)}</b><div class="r">${B ? "aujourd'hui " + f(b) : ""}</div></div>`;
    out.innerHTML = `
      <div class="pfgrid">
        <div class="panel"><h3>Mois après mois</h3>
          <div class="planrow h"><span>Mois</span><span>Achat</span><span class="r">Montant</span><span class="r x">Reste</span><span class="r x">Sharpe</span><span class="r x">Volatilité</span></div>
          ${R.steps.map(x => `<div class="planrow"><span class="muted">Mois ${x.m}</span>
            <span class="what">${x.o ? x.o.lines.map(l => `<b data-open="${l.a.id}">${num(l.n, 0)} × ${esc(short(l.a.name))}</b> <small>${eur2(l.amt)}${l.fee ? ", frais " + eur2(l.fee) : ""}</small>`).join("<br>") : `<small>${R.tgt ? "Aucun titre de la cible achetable ce mois-ci" : "Pas d'ordre possible"}, le versement est reporté</small>`}</span>
            <span class="r num">${x.o ? eur2(x.o.cost) : "–"}</span><span class="r num x">${eur2(x.cash)}</span>
            <span class="r num x">${x.st ? num(x.st.sh) : "–"}</span><span class="r num x">${x.st ? pctAbs(x.st.vol) : "–"}</span></div>`).join("")}
          <div class="actions"><button class="btn" id="plSave" ${bought ? "" : "disabled"} data-tip="Ouvre le portefeuille obtenu à la fin du plan dans le simulateur.">Voir le résultat dans le simulateur</button></div>
          <p class="hint">Chaque mois, l'achat qui sert le mieux l'objectif, compte tenu de ce qui a déjà été acheté${R.cr.active ? " et de tes critères" : ""}.</p>
        </div>
        <div class="panel"><h3>À l'arrivée</h3>
          ${R.hold.length ? allocHTML(weights(R.hold.map(h => [short(h.a.name), h.value])).map(x => [x[0], x[1]])) : `<p class="hint">Aucun achat possible avec ces montants.</p>`}
        </div>
      </div>
      ${A2 ? `<div class="pfkpis num" style="margin-top:18px">
        ${cmp(`Sharpe ${ans(y)}`, sb && sb.sh, sa && sa.sh, v => num(v), "sharpe")}
        ${cmp("Volatilité", sb && sb.vol, sa && sa.vol, pctAbs, "vol")}
        ${cmp("Rendement moyen", sb && sb.mu, sa && sa.mu, v => pct(v, 1), "mu")}
        ${cmp("Pays principal", B && B.topC, A2.topC, topF)}
        ${cmp("Secteur principal", B && B.topS, A2.topS, topF)}
        <div class="kpi"><small>Versé sur la période</small><b>${eur((+S.set.monthly || 0) * s.months)}</b><div class="r">reste ${eur2(R.cash)} non investi</div></div>
      </div>` : ""}
      <p class="hint">Le plan est calculé avec les cours et l'historique d'aujourd'hui : refais-le à chaque versement, les prix auront bougé. ${FEES.text} Ce n'est pas un conseil.</p>`;
    out.querySelectorAll("[data-open]").forEach(x => { x.onclick = () => openDrawer(x.dataset.open); });
    $("plSave").onclick = () => {
      S.sc.list.push({name: `Plan ${s.months} mois`, init: true, lines: R.hold.map(h => ({id: h.a.id, amt: Math.round(h.value)}))});
      S.sc.active = S.sc.list.length - 1; save(); invTab = "sim"; renderInv();
    };
  };
  $("plAmt").oninput = e => { S.set.monthly = Math.max(0, parseFloat(e.target.value) || 0); save(); later(run); };
  run();
}

/* ==========================================================================
   Simulateur : scénarios, composition automatique, versements programmés
   ========================================================================== */
const scActive = () => S.sc.list[Math.min(S.sc.active, S.sc.list.length - 1)];
const realAsAmounts = () => portfolio().rows.map(r => ({id: r.a.id, amt: Math.round(r.value)}));
function scItems(sc) {
  const rows = sc.lines.map(l => ({a: BY.get(l.id), value: +l.amt || 0})).filter(r => r.a && r.value > 0);
  const tot = rows.reduce((s, r) => s + r.value, 0);
  rows.forEach(r => { r.w = tot ? r.value / tot : 0; });
  return {rows, tot, items: rows.map(r => [r.a, r.w])};
}
function addToScenario(id) {
  const sc = scActive();
  if (!sc.init) { sc.lines = realAsAmounts(); sc.init = true; }
  sc.lines.push({id, amt: 500}); save();
  toast("Ajouté au simulateur");
  if (MODE === "inv" && invTab === "sim") renderInv();
}

/* Poids continus qui maximisent le Sharpe (ou minimisent la volatilité), avec un nombre de titres et une part par titre plafonnés,
   dans le respect des critères personnels. Renvoie [[actif, poids]] ; .viol liste les plafonds impossibles à tenir. */
function optimize(opts, years, maxN, cap, obj) {
  const W = WIN[years], M = moments(W), rf = rfOf(W), CR = critCtx(opts.crit);
  const cands = candidatesFor({stocks: opts.stocks}, new Set(), opts.budget || 1e9, W, null, CR).list;
  const EX = CR.caps.map(r => { const v = new Float64Array(N); cands.forEach(c => { v[c.i] = shareOf(c, r.f, r.n) || 0; }); return v; });
  const over = (idx, w) => EX.map((v, r) => { let x = 0; for (let a = 0; a < idx.length; a++) x += w[a] * v[idx[a]]; return Math.max(0, x - CR.caps[r].cap); });
  const f = (idx, w) => {
    let m = 0, v = 0;
    for (let a = 0; a < idx.length; a++) { m += w[a] * M.mu[idx[a]]; for (let b = 0; b < idx.length; b++) v += w[a] * w[b] * M.cov[idx[a] * N + idx[b]]; }
    const vol = Math.sqrt(Math.max(v, 1e-12) * 52);
    let pen = 0; if (EX.length) over(idx, w).forEach(x => { pen += x; });
    return (obj === "vol" ? -vol : (m * 52 - rf) / vol) - 25 * pen;
  };
  if (!cands.length) return [];
  const minN = Math.ceil(1 / cap - 1e-9);
  maxN = Math.max(maxN, minN);
  let best = cands.reduce((x, c) => !x || f([c.i], [1]) > f([x.i], [1]) ? c : x, null);
  let set = [best], w = [1];
  while (set.length < maxN && set.length < cands.length) {
    const idx = set.map(c => c.i), cur = f(idx, w); let pick = null;
    for (const c of cands) {
      if (set.includes(c)) continue;
      for (let t = 0.05; t <= cap + 1e-9; t += 0.05) {
        const v = f(idx.concat(c.i), w.map(x => x * (1 - t)).concat(t));
        if (!pick || v > pick.v) pick = {c, t, v};
      }
    }
    if (!pick || (set.length >= minN && pick.v <= cur + 1e-6)) break;
    w = w.map(x => x * (1 - pick.t)).concat(pick.t); set.push(pick.c);
  }
  // respect de la part maximale par titre
  for (let it = 0; it < 50; it++) {
    const o = w.findIndex(x => x > cap + 1e-9); if (o < 0) break;
    const ex = w[o] - cap; w[o] = cap;
    const room = w.map((x, i) => i === o ? 0 : Math.max(0, cap - x)), tr = room.reduce((s, x) => s + x, 0);
    if (tr <= 0) break;
    w = w.map((x, i) => x + ex * room[i] / tr);
  }
  // ajustements par transferts entre lignes
  const idx = set.map(c => c.i);
  for (const step of [0.05, 0.02, 0.01]) {
    let moved = true, guard = 0;
    while (moved && guard++ < 200) {
      moved = false; const cur = f(idx, w);
      let bestMove = null;
      for (let i = 0; i < w.length; i++) for (let j = 0; j < w.length; j++) {
        if (i === j || w[i] - step < 0.03 - 1e-9 || w[j] + step > cap + 1e-9) continue;
        const w2 = w.slice(); w2[i] -= step; w2[j] += step;
        const v = f(idx, w2);
        if (v > cur + 1e-7 && (!bestMove || v > bestMove.v)) bestMove = {w2, v};
      }
      if (bestMove) { w = bestMove.w2; moved = true; }
    }
  }
  const out = set.map((c, i) => [c, w[i]]).sort((x, y) => y[1] - x[1]);
  out.viol = EX.length ? over(idx, w).map((x, r) => x > 0.005 ? CR.caps[r] : null).filter(Boolean) : [];
  return out;
}

function renderSim() {
  const body = $("invBody"), sc = scActive(), y = scWin;
  if (!sc.init) { sc.lines = realAsAmounts(); sc.init = true; save(); }
  if (!optObj) optObj = S.set.obj === "vol" ? "vol" : "sharpe";
  const Pr = portfolio(), R = {rows: Pr.rows, tot: Pr.total, items: itemsOf(Pr.rows)}, Sx = scItems(sc), CR = critCtx();
  const hasR = R.rows.length > 0, hasS = Sx.rows.length > 0;
  const dR = hasR ? describe(R.items) : null, dS = hasS ? describe(Sx.items) : null;
  const terOf = rows => rows.reduce((s, r) => s + r.w * (r.a.ter || 0), 0);
  const base = Sx.tot >= 500 ? Math.round(Sx.tot) : 1000;                       // somme répartie par la composition automatique
  const ck = (label, r, v, f, tip) => `<div class="kpi" ${tip ? `data-tip="${TIP[tip]}"` : ""}><small>${label}</small><b>${hasS ? f(v) : "–"}</b><div class="r">${hasR ? "mon portefeuille : " + f(r) : ""}</div></div>`;
  body.innerHTML = `
    <div class="scbar">${S.sc.list.map((x, i) => `<button class="sctab ${i === S.sc.active ? "on" : ""}" data-sc="${i}">${esc(x.name)}</button>`).join("")}
      <button class="btn quiet" id="scNew">+ Nouveau scénario</button></div>
    <div class="schead"><h2 id="scTitle">${esc(sc.name)}</h2>
      <button class="btn quiet" id="scRen">Renommer</button><button class="btn quiet" id="scDup">Dupliquer</button>
      ${S.sc.list.length > 1 ? `<button class="btn quiet danger" id="scDel">Supprimer</button>` : ""}
      <span class="sp"></span>
      <button class="btn tipr" id="scTarget" data-tip="Enregistre cette répartition comme « Ma cible » : dans Prochain achat, le site proposera les achats qui t'en rapprochent.">En faire ma cible</button></div>
    <p class="lead">Un scénario est un portefeuille d'essai : compose-le, puis compare-le au tien. Ton portefeuille réel n'est jamais modifié ici.</p>

    <div class="pfgrid" style="margin-top:14px">
      <div class="panel"><h3>Composition <span class="ctrlr"><span class="muted" style="font-size:12px;align-self:center">Statistiques sur</span>${[1, 3, 5].map(k => `<button class="chip ${scWin === k ? "on" : ""}" data-sw="${k}">${ans(k)}</button>`).join("")}</span></h3>
        <table class="tb comp"><tr><th>Titre</th><th>Montant (€)</th><th>Poids</th><th>Sharpe</th><th>Volatilité</th><th></th></tr>
        ${sc.lines.map((l, i) => { const a = BY.get(l.id), st = a ? astats(a, y) : null;
          return `<tr data-j="${i}"><td>${pickerHTML(a)}</td>
            <td><input class="fld num" data-g="amt" type="number" min="0" step="50" value="${l.amt || ""}"></td>
            <td class="num">${Sx.tot && a ? pctAbs((+l.amt || 0) / Sx.tot) : "–"}</td><td class="num">${num(st && st.sh)}</td><td class="num">${pctAbs(st && st.vol)}</td>
            <td><button class="del" data-dj="${i}" title="Retirer">×</button></td></tr>`; }).join("")}
        ${hasS ? `<tr class="total"><td>Total <span class="q" data-tip="Change le total : tous les montants sont ajustés en gardant les mêmes proportions.">?</span></td>
            <td><input class="fld num" id="scTot" type="number" min="0" step="100" value="${Math.round(Sx.tot)}"></td><td class="num">100 %</td><td></td><td></td><td></td></tr>` : ""}
        </table>
        <div class="actions"><button class="btn" id="scAdd">Ajouter un titre</button>
          ${hasR ? `<button class="btn quiet" id="scReset" data-tip="Remplace le contenu de ce scénario par ton portefeuille actuel.">Repartir de mon portefeuille</button>` : ""}</div>
      </div>
      <div class="panel"><h3>Laisser le site composer</h3>
        <p class="hint" style="margin:0 0 12px">Le site remplit ce scénario avec la répartition qui aurait donné le meilleur résultat sur ${ans(y)}.</p>
        <div class="frm wide">
          <label>Je cherche</label><div class="seg" id="opObj"><button data-o="sharpe" class="${optObj === "sharpe" ? "on" : ""}">Le meilleur Sharpe</button><button data-o="vol" class="${optObj === "vol" ? "on" : ""}">Le moins de volatilité</button></div>
          <label>Nombre de titres, au plus</label><div class="seg" id="opN">${[3, 4, 5, 6, 8].map(n => `<button data-n="${n}" class="${optN === n ? "on" : ""}">${n}</button>`).join("")}</div>
          <label>Part maximale par titre</label><div class="seg" id="opCap">${[25, 30, 40, 50].map(n => `<button data-n="${n}" class="${optCap === n ? "on" : ""}">${n} %</button>`).join("")}</div>
          <label>Mes critères</label><div class="critline">${critLine(CR)}</div>
        </div>
        <label class="chk" style="margin-top:12px"><input type="checkbox" id="opStocks" ${S.set.stocks ? "checked" : ""}> Inclure les actions</label>
        <p class="sumline">Résultat : ${optN} titres au plus, aucun au-dessus de <b>${optCap} %</b> du portefeuille. Sans cette part maximale, le calcul mettrait presque tout sur le titre qui a le mieux marché.</p>
        <div class="actions"><button class="btn primary" id="opRun">Composer le portefeuille</button><span class="muted" style="font-size:12px">répartit ${eur(base)}, remplace la composition actuelle</span></div>
        ${sc.note ? `<div class="alert w">${sc.note}</div>` : ""}
      </div>
    </div>

    ${hasS ? `
    <h2 class="sech">Ce scénario face à mon portefeuille</h2>
    <div class="pfkpis num">
      ${ck("Montant", R.tot, Sx.tot, eur)}
      ${ck(`Sharpe ${ans(y)}`, dR && dR.st[y] && dR.st[y].sh, dS && dS.st[y] && dS.st[y].sh, v => num(v), "sharpe")}
      ${ck("Volatilité", dR && dR.st[y] && dR.st[y].vol, dS && dS.st[y] && dS.st[y].vol, pctAbs, "vol")}
      ${ck("Rendement moyen", dR && dR.st[y] && dR.st[y].mu, dS && dS.st[y] && dS.st[y].mu, v => pct(v, 1), "mu")}
      ${ck("Pays principal", dR && dR.topC, dS && dS.topC, topF)}
      ${ck("Frais moyens des ETF", hasR ? terOf(R.rows) : null, hasS ? terOf(Sx.rows) : null, terF, "terpf")}
    </div>
    <div class="two" style="margin-top:18px;gap:18px">
      <div class="panel"><h3>Secteurs</h3><div style="position:relative;height:320px"><canvas id="scSec"></canvas></div></div>
      <div class="panel"><h3>Pays</h3><div style="position:relative;height:320px"><canvas id="scCty"></canvas></div></div>
    </div>
    <div class="pfgrid">
      <div class="panel"><h3>Historique simulé <span class="src">poids constants</span></h3>
        <div class="ba num" id="scStats"></div><div id="scTrunc"></div>
        <div style="position:relative;height:280px"><canvas id="scChart"></canvas></div></div>
      <div class="panel"><h3>Diversification ${q("corr")}</h3>
        ${Sx.rows.length > 1 ? corrTable(Sx.rows.map(r => r.a)) : `<p class="hint">Il faut au moins deux titres pour mesurer les corrélations.</p>`}
        <div class="alerts" style="margin-top:12px">${diversAlerts(Sx.rows)}</div></div>
    </div>
    <h2 class="sech">Et si je versais chaque mois dans ce scénario ?</h2>
    <div class="panel">
      <div class="formrow"><input class="fld num" id="dcaAmt" type="number" min="0" step="10" value="${dcaAmt}" style="width:90px;text-align:right"> € par mois, sur
        ${[1, 3, 5, 10].map(k => `<button class="chip ${dcaYears === k ? "on" : ""}" data-dy="${k}">${ans(k)}</button>`).join("")}</div>
      <div id="dcaOut"></div></div>` : `<div class="welcome" style="margin-top:18px"><b>Scénario vide</b>Ajoute un titre, ou laisse le site composer.</div>`}`;

  const re = () => { save(); renderSim(); }, edit = () => { delete sc.note; re(); };                 // edit : la composition a changé à la main
  body.querySelectorAll("[data-sc]").forEach(b => { b.onclick = () => { S.sc.active = +b.dataset.sc; re(); }; });
  $("scNew").onclick = () => { S.sc.list.push({name: `Scénario ${S.sc.list.length + 1}`, lines: realAsAmounts(), init: true}); S.sc.active = S.sc.list.length - 1; re(); };
  $("scDup").onclick = () => { S.sc.list.push({name: sc.name + " (copie)", lines: sc.lines.map(l => Object.assign({}, l)), init: true}); S.sc.active = S.sc.list.length - 1; re(); };
  const rst = $("scReset"); if (rst) rst.onclick = () => { sc.lines = realAsAmounts(); edit(); };
  $("scRen").onclick = () => {
    const h = $("scTitle");
    h.outerHTML = `<input class="fld titlefld" id="scNameIn" value="${esc(sc.name)}" maxlength="40" aria-label="Nom du scénario">`;
    const inp = $("scNameIn"); inp.focus(); inp.select();
    const done = keep => { if (keep) sc.name = inp.value.trim() || sc.name; re(); };
    inp.onblur = () => done(true);
    inp.onkeydown = ev => { if (ev.key === "Enter") inp.blur(); else if (ev.key === "Escape") { ev.stopPropagation(); inp.onblur = null; done(false); } };
  };
  $("scTarget").onclick = () => {
    if (!hasS) return toast("Ce scénario est vide");
    S.target = toPercents(Sx.rows.map(r => [r.a, r.w])); S.set.obj = "cible"; save();
    invTab = "next"; renderInv(); toast("Cible enregistrée : les propositions t'en rapprochent");
  };
  const del = $("scDel"); if (del) del.onclick = () => { const i = S.sc.active; S.sc.list.splice(i, 1); S.sc.active = Math.max(0, i - 1); re(); };
  $("scAdd").onclick = () => { sc.lines.push({id: "", amt: 500}); edit(); const p = body.querySelectorAll("tr[data-j] .pick input"); if (p.length) p[p.length - 1].focus(); };
  body.querySelectorAll("tr[data-j]").forEach(tr => {
    const l = sc.lines[+tr.dataset.j];
    bindPicker(tr.querySelector(".pick"), a => { l.id = a.id; edit(); });
    tr.querySelector('[data-g="amt"]').onchange = ev => { l.amt = parseFloat(ev.target.value) || 0; edit(); };
  });
  const tot = $("scTot"); if (tot) tot.onchange = ev => {
    const v = parseFloat(ev.target.value) || 0; if (!(v > 0) || !Sx.tot) return re();
    sc.lines.forEach(l => { l.amt = Math.round((+l.amt || 0) * v / Sx.tot); }); re();
  };
  body.querySelectorAll("[data-dj]").forEach(b => { b.onclick = () => { sc.lines.splice(+b.dataset.dj, 1); edit(); }; });
  body.querySelectorAll("[data-sw]").forEach(b => { b.onclick = () => { scWin = +b.dataset.sw; renderSim(); }; });
  body.querySelectorAll("#opObj button").forEach(b => { b.onclick = () => { optObj = b.dataset.o; renderSim(); }; });
  body.querySelectorAll("#opN button").forEach(b => { b.onclick = () => { optN = +b.dataset.n; renderSim(); }; });
  body.querySelectorAll("#opCap button").forEach(b => { b.onclick = () => { optCap = +b.dataset.n; renderSim(); }; });
  bindCrit(body, renderSim);
  $("opStocks").onchange = ev => { S.set.stocks = ev.target.checked; save(); };
  $("opRun").onclick = () => {
    const w = optimize({stocks: S.set.stocks}, y, optN, optCap / 100, optObj);
    if (!w.length) return toast(CR.active ? "Aucun titre ne respecte tes critères sur cette période" : "Aucun titre n'a assez d'historique sur cette période");
    sc.lines = w.map(([a, x]) => ({id: a.id, amt: Math.round(base * x)})).filter(l => l.amt > 0);
    sc.note = w.viol.length ? `Aucune répartition ne tient ce plafond avec les titres disponibles : <b>${w.viol.map(r => esc(capLabel(r))).join(", ")}</b>. Voici la plus proche.` : "";
    re(); toast("Portefeuille composé");
  };
  if (!hasS) return;

  [["scSec", "sectors"], ["scCty", "countries"]].forEach(([cid, field]) => {
    const sm = new Map(expo(Sx.items, field)), rm = new Map(hasR ? expo(R.items, field) : []);
    const labels = [...new Set([...sm.keys(), ...rm.keys()])].sort((a, b) => (sm.get(b) || 0) - (sm.get(a) || 0) || (rm.get(b) || 0) - (rm.get(a) || 0)).slice(0, 10);
    groupedBars(cid, $(cid), labels, (hasR ? [{label: "Mon portefeuille", color: GREY, map: rm}] : []).concat([{label: sc.name, color: SER[0], map: sm}]));
  });
  const want = T - 1 - WIN[y], iS = pseries(Sx.items, want), series = [{label: sc.name, data: iS.map(p => ({x: weekMs(p[0]), y: p[1]})), color: SER[0]}];
  let iR = [];
  if (hasR && iS.length) { iR = pseries(R.items, iS[0][0]); if (iR.length && iR[0][0] === iS[0][0]) series.push({label: "Mon portefeuille", data: iR.map(p => ({x: weekMs(p[0]), y: p[1]})), color: GREY, dash: true}); else iR = []; }
  lineChart("sc2", $("scChart"), series);
  const a = seriesStats(iS), b = seriesStats(iR);
  const kp = (l, x, yv, f, c) => `<div class="kpi"><span>${l}</span><b class="${c ? cls(x) : ""}">${f(x)}</b>${iR.length ? `<span class="ref muted">le mien ${f(yv)}</span>` : ""}</div>`;
  $("scStats").innerHTML = kp("Performance", a.cum, b.cum, v => pct(v, 1), true) + kp("Par an", a.ann, b.ann, v => pct(v, 1), true) + kp("Volatilité", a.vol, b.vol, pctAbs) + kp("Perte max", a.mdd, b.mdd, pctAbs);
  const lim = Sx.rows.reduce((x, r) => !x || r.a.w0 > x.w0 ? r.a : x, null);
  $("scTrunc").innerHTML = iS.length && iS[0][0] > want + 3 ? `<div class="alert w" style="margin-bottom:10px">Historique commun depuis le ${dateOfDay(DATA.weeks[iS[0][0]])} seulement : <b>${esc(short(lim.name))}</b> n'existait pas avant.</div>` : "";

  // versements programmés
  const dca = () => {
    const out = $("dcaOut"); if (!out) return;
    const ser = pseries(Sx.items, T - 1 - dcaYears * 52);
    if (ser.length < 12 || !dcaAmt) { out.innerHTML = `<p class="hint">Historique insuffisant.</p>`; return; }
    let units = 0, inv = 0, lastM = null, nb = 0; const val = [], put = [];
    ser.forEach(([t, v]) => {
      const d = new Date(weekMs(t)), key = d.getUTCFullYear() * 12 + d.getUTCMonth();
      if (key !== lastM && nb < dcaYears * 12) { units += dcaAmt / v; inv += dcaAmt; nb++; }
      lastM = key;
      val.push({x: weekMs(t), y: units * v}); put.push({x: weekMs(t), y: inv});
    });
    const fin = val[val.length - 1].y, short_ = ser[0][0] > T - 1 - dcaYears * 52 + 3;
    out.innerHTML = `<div class="ba num">
        <div class="kpi"><span>Total versé</span><b>${eur(inv)}</b></div><div class="kpi"><span>Valeur finale</span><b>${eur(fin)}</b></div>
        <div class="kpi"><span>Gain</span><b class="${cls(fin - inv)}">${sgn(fin - inv, eur)}</b></div><div class="kpi"><span>Rendement</span><b class="${cls(fin / inv - 1)}">${pct(fin / inv - 1, 1)}</b></div></div>
      ${short_ ? `<div class="alert w" style="margin-bottom:10px">Historique disponible depuis le ${dateOfDay(DATA.weeks[ser[0][0]])} seulement : la simulation démarre à cette date.</div>` : ""}
      <div style="position:relative;height:240px"><canvas id="dcaChart"></canvas></div>
      <p class="hint">${nf(dcaAmt, 0)} € investis la première semaine de chaque mois, ${Math.round(inv / dcaAmt)} versements.</p>`;
    lineChart("dca", $("dcaChart"), [{label: "Valeur", data: val, color: SER[2]}, {label: "Versé", data: put, color: GREY, dash: true}], {fmt: eur, unit: " €"});
  };
  $("dcaAmt").oninput = ev => { dcaAmt = parseFloat(ev.target.value) || 0; dca(); };
  body.querySelectorAll("[data-dy]").forEach(b => { b.onclick = () => { dcaYears = +b.dataset.dy; renderSim(); }; });
  dca();
}

/* démarrage */
setMode("explore");
renderTray();

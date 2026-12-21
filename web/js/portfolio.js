"use strict";
/* ==========================================================================
   Mon portefeuille : positions déduites du journal, performance réelle, expositions
   ========================================================================== */

let pfJournal = false;
const PEA_CAP = 20000;
const TXLAB = {A: "Achat", V: "Vente", D: "Versement"};

/* Valeur du portefeuille semaine après semaine, à partir du journal */
function realPerf(P) {
  const tx = S.tx.filter(t => t.d).map(t => Object.assign({day: dayOf(t.d)}, t)).sort((x, y) => x.day - y.day);
  if (!tx.length) return null;
  const t0 = weekAt(tx[0].day), pts = [];
  for (let t = t0; t < T; t++) {
    const lim = t === T - 1 ? Infinity : DATA.weeks[t];
    const q = new Map(); let cash = 0, dep = 0, flow = 0;
    for (const x of tx) {
      if (x.day > lim) break;
      if (x.k === "D") { cash += x.m; dep += x.m; }
      else if (x.k === "A") { q.set(x.id, (q.get(x.id) || 0) + x.q); cash -= x.q * x.p + (x.f || 0); flow += x.q * x.p + (x.f || 0); }
      else if (x.k === "V") { q.set(x.id, (q.get(x.id) || 0) - x.q); cash += x.q * x.p - (x.f || 0); flow -= x.q * x.p - (x.f || 0); }
    }
    let v = 0;
    q.forEach((n, id) => { const a = BY.get(id); if (!a || n <= 1e-9) return;
      const k = t - a.w0, last = a.w[a.w.length - 1];
      v += n * (k >= 0 && k < a.w.length ? PX(a) * a.w[k] / last : PX(a)); });
    // sans versement saisi, les achats nets tiennent lieu d'apports
    pts.push({t, x: weekMs(t), v: v + (P.hasDep ? Math.max(cash, 0) : 0), dep: P.hasDep ? dep : flow});
  }
  let twr = 1, okTwr = pts.length > 1;
  for (let i = 1; i < pts.length; i++) {
    const f = pts[i].dep - pts[i - 1].dep;
    if (pts[i - 1].v > 0) twr *= (pts[i].v - f) / pts[i - 1].v;
  }
  const last = pts[pts.length - 1];
  return {pts, twr: okTwr ? twr - 1 : null, gain: last.v - last.dep, since: tx[0].d};
}

/* portefeuille d'exemple : pour découvrir le site sans rien saisir */
function loadDemo() {
  const find = f => A.filter(a => a.k === "etf" && PX(a) && f((a.bench || "").toLowerCase(), a.name.toLowerCase()))
    .sort((x, y) => x.w0 - y.w0 || (y.aum || 0) - (x.aum || 0))[0];
  const picks = [
    [find((b, n) => b.includes("msci world") && !/hedg|esg|screened|swap/.test(n)) || find(b => b.includes("msci world")), 4200],
    [find((b, n) => b.includes("s&p 500") && !/hedg|equal|esg|screened/.test(n + b)), 2300],
    [find(b => b.includes("nasdaq-100") && !b.includes("leverag")), 1700]].filter(x => x[0]);
  const t0 = Math.max(0, T - 53), d0 = new Date(DATA.weeks[t0] * 864e5).toISOString().slice(0, 10);
  S.tx = [{u: uid(), k: "D", d: d0, m: 9700}];
  picks.forEach(([a, amt]) => {
    const k = t0 - a.w0, px = k >= 0 ? PX(a) * a.w[k] / a.w[a.w.length - 1] : PX(a), q = Math.max(1, Math.round(amt / px));
    S.tx.push({u: uid(), k: "A", d: d0, id: a.id, q, p: +px.toFixed(3), f: 0});
  });
  S.demo = true; S.set.add = Math.floor(portfolio().cash); save(); renderPf();
}

function renderPf() {
  const el = $("pf"), P = portfolio(), has = P.rows.length > 0;
  if (!S.tx.length) {
    el.innerHTML = `<div class="wrap"><div class="welcome">
      <h1>Mon PEA</h1>
      <p>Note tes versements et tes achats : le site calcule ta performance, ce que tu détiens vraiment derrière tes ETF, et les ordres à passer pour mieux diversifier.</p>
      <p class="muted">Tout reste dans ce navigateur : rien n'est envoyé nulle part.</p>
      <div class="actions"><button class="btn primary" id="txNew">Enregistrer une opération</button>
        <button class="btn" id="demo">Voir avec un portefeuille d'exemple</button>
        <button class="btn quiet" id="pfImport">Importer une sauvegarde</button></div></div></div>`;
    $("txNew").onclick = () => openTxDialog();
    $("demo").onclick = loadDemo;
    $("pfImport").onclick = importData;
    return;
  }
  const items = itemsOf(P.rows);
  const buys = new Map();
  S.tx.forEach(t => { if (t.k === "A") { if (!buys.has(t.id)) buys.set(t.id, []); buys.get(t.id).push(t); } });
  const since = r => { const b = (buys.get(r.a.id) || []).slice().sort((x, y) => x.d < y.d ? -1 : 1); if (!b.length) return "";
    return b.length === 1 ? `acheté le ${dmy(b[0].d)}` : `${b.length} achats depuis le ${dmy(b[0].d)}`; };
  const ter = P.rows.reduce((s, r) => s + r.w * (r.a.ter || 0), 0);
  const rp = realPerf(P), last = rp && rp.pts[rp.pts.length - 1];
  el.innerHTML = `<div class="wrap">
    ${S.demo ? `<div class="demo">Portefeuille d'exemple, pour voir comment marche le site. <button class="btn small" id="demoOff">L'effacer et saisir le mien</button></div>` : ""}
    <section class="sec" id="s1">
      <h1>Mon PEA</h1>
      <div class="sum num">
        <div><small>Valeur</small><b>${eur(P.total + P.cash)}</b><span>${P.hasDep ? `dont ${eur(P.cash)} de cash` : `${P.rows.length} ligne${P.rows.length > 1 ? "s" : ""}`}</span></div>
        <div><small>Plus ou moins-value</small><b class="${cls(P.pnl)}">${has ? sgn(P.pnl, eur) : "–"}</b><span>${has && P.cost ? pct(P.pnl / P.cost, 1) : ""}</span></div>
        <div><small>Performance ${q("twr")}</small><b class="${cls(rp && rp.twr)}">${rp ? pct(rp.twr, 1) : "–"}</b><span>${rp ? `depuis le ${dmy(rp.since)}` : ""}</span></div>
        <div><small>Versé ${q("dep")}</small><b>${eur(P.dep)}</b><span>reste ${eur(Math.max(0, PEA_CAP - P.dep))} avant le plafond</span><div class="prog"><div style="width:${Math.min(100, P.dep / PEA_CAP * 100)}%"></div></div></div>
        <div><small>Frais des ETF ${q("terpf", true)}</small><b>${has ? terF(ter) : "–"}</b><span>${has ? "environ " + eur(ter / 100 * P.total) + " par an" : ""}</span></div>
      </div>

      ${has ? `<div class="tscroll"><table class="tb lines">
        <thead><tr><th>Titre</th><th class="r">Parts</th><th class="r">PRU ${q("pru")}</th><th class="r">Cours</th><th class="r">Valeur</th><th class="r">Poids</th><th class="r">Plus ou moins-value</th></tr></thead>
        <tbody>${P.rows.map(r => `<tr><td class="nm"><button class="link" data-open="${r.a.id}">${esc(short(r.a.name))}</button><small>${esc(kindOf(r.a))} · ${since(r)}</small></td>
          <td class="r num">${num(r.q, r.q % 1 ? 3 : 0)}</td><td class="r num">${num(r.pru, 2)}</td>
          <td class="r num"><span data-tip="${pxSrc(r.a)}">${num(r.px, 2)}${r.a.mkt ? "" : ' <span class="tag y">VL</span>'}</span></td>
          <td class="r num">${eur(r.value)}</td><td class="r num">${pctAbs(r.w, 0)}</td>
          <td class="r num ${cls(r.pnl)}">${sgn(r.pnl, eur)} <span class="muted">${pct(r.pnl / r.cost, 1)}</span></td></tr>`).join("")}
        ${P.hasDep ? `<tr class="cash"><td>Cash</td><td></td><td></td><td></td><td class="r num">${eur(P.cash)}</td><td></td><td></td></tr>` : ""}</tbody>
      </table></div>` : `<p class="muted">Aucun titre pour l'instant.</p>`}
      <div class="actions">
        <button class="btn primary" id="txNew">Enregistrer une opération</button>
        <button class="btn" id="jrToggle">${pfJournal ? "Masquer l'historique" : `Historique (${S.tx.length})`}</button>
        <span class="sp"></span>
        <button class="btn quiet" id="pfExport" data-tip="Enregistre ton portefeuille dans un fichier, pour le garder ou le reprendre sur un autre appareil.">Exporter</button>
        <button class="btn quiet tipr" id="pfImport" data-tip="Remplace le portefeuille par celui d'un fichier exporté.">Importer</button>
      </div>
      ${pfJournal ? journalHTML() : ""}
      ${rp && rp.pts.length > 1 ? `<h3>Valeur dans le temps</h3><div class="chart" style="height:220px"><canvas id="rpChart"></canvas></div>
        <p class="hint">Un point par semaine. ${P.hasDep ? "" : "Aucun versement saisi : les achats comptent comme des versements."}</p>` : ""}
    </section>

    <section class="sec" id="s3">
      <h2>Investir</h2>
      <div id="plan"></div>
    </section>
  </div>`;

  $("txNew").onclick = () => openTxDialog();
  $("jrToggle").onclick = () => { pfJournal = !pfJournal; renderPf(); };
  $("pfExport").onclick = exportData;
  $("pfImport").onclick = importData;
  if ($("demoOff")) $("demoOff").onclick = () => { S.tx = []; S.demo = false; S.set.locks = []; save(); renderPf(); };
  el.querySelectorAll("[data-open]").forEach(x => { x.onclick = () => openDrawer(x.dataset.open); });
  el.querySelectorAll("[data-del]").forEach(b => { b.onclick = () => { S.tx = S.tx.filter(t => t.u !== b.dataset.del); save(); renderPf(); toast("Opération supprimée"); }; });
  el.querySelectorAll("[data-edit]").forEach(b => { b.onclick = ev => { ev.stopPropagation(); const t = S.tx.find(x => x.u === b.dataset.edit); if (t) openTxDialog(Object.assign({edit: true}, t)); }; });
  if (rp && rp.pts.length > 1) lineChart("rp", $("rpChart"), [
    {label: "Valeur", data: rp.pts.map(p => ({x: p.x, y: p.v})), color: SER[0]},
    {label: "Versé", data: rp.pts.map(p => ({x: p.x, y: p.dep})), color: GREY, dash: true, stepped: true}], {fmt: eur2, unit: " €"});
  renderPlan($("plan"));
}
RENDER.pf = renderPf;

/* onglet Analyse : ce que je détiens vraiment, puis la méthode et son backtest */
function renderAn() {
  const el = $("an"), P = portfolio(), has = P.rows.length > 0;
  const snap = has && RK ? snapshot(new Map(P.rows.map(r => [r.a.id, r.value]))) : null;
  el.innerHTML = `<div class="wrap">
    <section class="sec">
      <h1>Analyse</h1>
      ${has ? `<h2>Ce que je détiens vraiment</h2>${heldHTML(P, snap)}`
        : `<p class="muted">Ajoute tes lignes dans Mon portefeuille pour voir ce que tu détiens vraiment derrière tes ETF.</p>`}
    </section>
    <section class="sec">
      <h2>La méthode</h2>
      <div class="method">
        <p>Le site cherche le portefeuille qui rapporte le plus pour le risque que tu choisis : le meilleur ratio de Sharpe, sous tes contraintes (parts entières, frais, cadenas, plafond par ligne).</p>
        <p><b>Le risque</b> vient de 5 ans de cours hebdomadaires. Avec près de 200 titres, la matrice de corrélation brute est en grande partie du bruit : elle est nettoyée par la théorie des matrices aléatoires (loi de Marchenko-Pastur). Les volatilités sont mesurées sur la dernière année.</p>
        <p><b>Le rendement attendu</b> est la moyenne des 3 dernières années, rapprochée de la moyenne commune (estimateur de Bayes-Stein, Jorion 1986)${RISK && RISK.shrink != null ? ` : aujourd'hui, ${pctAbs(RISK.shrink, 0)} de l'écart entre titres est jugé dû au hasard et retiré` : ""}.</p>
      </div>
      ${backtestHTML()}
    </section>
  </div>`;
  el.querySelectorAll("[data-open]").forEach(x => { x.onclick = () => openDrawer(x.dataset.open); });
  drawBacktest();
}
RENDER.an = renderAn;

function journalHTML() {
  return `<div class="tscroll"><table class="tb jr"><thead><tr><th>Date</th><th>Opération</th><th class="r">Parts</th><th class="r">Prix</th><th class="r">Frais</th><th class="r">Montant</th><th></th></tr></thead><tbody>
    ${S.tx.map((t, i) => [t, i]).sort((x, y) => x[0].d < y[0].d ? 1 : x[0].d > y[0].d ? -1 : y[1] - x[1]).map(([t]) => {
      const a = BY.get(t.id), amt = t.k === "D" ? t.m : t.q * t.p + (t.k === "A" ? 1 : -1) * (t.f || 0);
      return `<tr><td>${dmy(t.d)}</td><td>${TXLAB[t.k]}${t.k === "D" ? "" : " · " + esc(a ? short(a.name) : t.id)}</td>
        <td class="r num">${t.k === "D" ? "" : num(t.q, t.q % 1 ? 3 : 0)}</td><td class="r num">${t.k === "D" ? "" : num(t.p, 2)}</td>
        <td class="r num">${t.k === "D" ? "" : eur2(t.f || 0)}</td><td class="r num">${eur2(amt)}</td>
        <td class="r"><button class="link" data-edit="${t.u}">Modifier</button> <button class="del" data-del="${t.u}" aria-label="Supprimer">×</button></td></tr>`; }).join("")}</tbody></table></div>`;
}

/* section 2 : vraie diversification, facteurs, expositions */
function heldHTML(P, snap) {
  const items = itemsOf(P.rows), b = snap && snap.bets, f = snap && snap.fac;
  const nLines = P.rows.length;
  const betTxt = b == null ? "" : nLines === 1 ? "Une seule ligne : un seul pari."
    : `Tes ${nLines} lignes se comportent comme <b>${num(b, 1)}</b> placement${b >= 1.95 ? "s" : ""} indépendant${b >= 1.95 ? "s" : ""}.`
      + (b < nLines * 0.6 ? " Elles montent et baissent en grande partie ensemble." : " Elles se complètent bien.");
  const facRows = f ? f.named.map(x => [x.f.label, x.share, x]).concat([["Autres facteurs et risque propre à chaque titre", f.rest, null]])
    .filter(x => x[1] >= 0.005).sort((x, y) => y[1] - x[1]) : [];
  const lean = x => !x || !x.f.trait ? "" : `<small class="${x.dir > 0 ? "" : "muted"}">${x.dir > 0 ? "tu en as plus que la moyenne" : "tu en as moins que la moyenne"}</small>`;
  return `<div class="held">
    <div class="bigstat">
      <div class="v num">${b == null ? "–" : num(b, 1)}</div>
      <div><b>Vraie diversification</b><p>${betTxt}</p>
        <details><summary>Comment c'est calculé</summary>
        <p>On additionne le risque de chaque ligne prise seule, on le divise par le risque du portefeuille entier, et on met au carré.
        Si tout bouge ensemble, on obtient 1. Avec des lignes indépendantes de même risque, on obtient leur nombre.
        Les corrélations viennent de 5 ans de cours hebdomadaires, nettoyées du bruit statistique par la théorie des matrices aléatoires (loi de Marchenko-Pastur).</p></details></div>
    </div>
    ${f ? `<h3>D'où vient ton risque</h3>
      <div class="bars">${facRows.map(([n, w, x]) => `<div class="row"><div class="lb">${esc(n)}${lean(x)}</div>
        <div class="track"><div class="fill" style="width:${Math.max(1, w * 100)}%"></div></div><div class="v num">${pctAbs(w, 0)}</div></div>`).join("")}</div>
      <p class="hint">Chaque ligne est un mouvement commun à de nombreux titres, trouvé dans les données (un vecteur propre de la matrice de corrélation). Le marché fait monter ou baisser presque tout en même temps.</p>` : ""}
    <div class="row3">
      <div><h3>Pays</h3>${barsHTML(expo(items, "countries").slice(0, 8))}</div>
      <div><h3>Secteurs</h3>${barsHTML(expo(items, "sectors").slice(0, 8))}</div>
      <div><h3>Entreprises</h3>${barsHTML(expo(items, "top10").slice(0, 8))}
        <p class="hint">À partir des 10 premières lignes de chaque ETF (${pctAbs(expo(items, "top10").reduce((s, x) => s + x[1], 0), 0)} du portefeuille).</p></div>
    </div>
    ${heldAlerts(P.rows, items)}
  </div>`;
}


/* ---------- dialogue : une opération ---------- */
function openTxDialog(pre) {
  const st = Object.assign({k: "A", d: today(), id: null, feeEdited: false}, pre || {});
  if (st.edit) st.feeEdited = true;                              // on garde les frais déjà saisis
  const dlg = $("dialog"), P = portfolio(st.edit ? S.tx.filter(t => t.u !== st.u) : S.tx), heldQ = new Map(P.rows.map(r => [r.a.id, r.q]));
  dlg.innerHTML = `<h2>${st.edit ? "Modifier l'opération" : "Enregistrer une opération"}</h2><p class="sub">${st.edit ? "Corrige la date, la quantité, le prix ou les frais : positions, PRU et performance sont recalculés." : "Reporte ici ce que tu as fait chez BoursoBank : le site en déduit tes positions, ton PRU et tes liquidités."}</p>
    <div class="frm">
      <label ${st.edit ? "hidden" : ""}>Type</label><div class="seg" id="txK" ${st.edit ? "hidden" : ""}>${Object.entries(TXLAB).map(([k, l]) => `<button data-k="${k}" class="${k === st.k ? "on" : ""}">${l}</button>`).join("")}</div>
      <label>Date</label><input class="fld" type="date" id="txD" value="${st.d}" max="${today()}">
      <label data-r="AV">Titre</label><div data-r="AV" id="txPick">${pickerHTML(st.id ? BY.get(st.id) : null)}</div>
      <label data-r="AV">Quantité</label><input data-r="AV" class="fld num" type="number" id="txQ" min="0" step="1" value="${st.q || ""}">
      <label data-r="AV">Prix d'exécution</label><div data-r="AV" class="inline"><input class="fld num" type="number" id="txP" min="0" step="0.001" value="${st.p || ""}"> €</div>
      <label data-r="AV">Frais</label><div data-r="AV" class="inline"><input class="fld num" type="number" id="txF" min="0" step="0.01" value="${st.edit ? (+st.f || 0).toFixed(2) : ""}"> € <span class="muted" id="txTot"></span></div>
      <label data-r="D">Montant versé</label><div data-r="D" class="inline"><input class="fld num" type="number" id="txM" min="0" step="10" value="${st.m || ""}"> €</div>
    </div>
    <div class="foot"><button class="btn quiet" data-x>Annuler</button><button class="btn primary" id="txOk">${st.edit ? "Enregistrer les modifications" : "Enregistrer"}</button></div>`;
  const syncK = () => {
    dlg.querySelectorAll("#txK button").forEach(b => b.classList.toggle("on", b.dataset.k === st.k));
    dlg.querySelectorAll("[data-r]").forEach(x => { x.hidden = !x.dataset.r.includes(st.k); });
  };
  const autoFee = () => {
    const a = BY.get(st.id), qv = +$("txQ").value, pv = +$("txP").value;
    if (a && qv > 0 && pv > 0) {
      if (!st.feeEdited) $("txF").value = (st.k === "A" ? buyFee(a, qv * pv) : sellFee(a, qv * pv)).toFixed(2);
      $("txTot").textContent = `soit ${eur2(qv * pv + (st.k === "A" ? 1 : -1) * (+$("txF").value || 0))}`;
    } else $("txTot").textContent = "";
  };
  dlg.querySelectorAll("#txK button").forEach(b => { b.onclick = () => { st.k = b.dataset.k; syncK(); autoFee(); }; });
  bindPicker($("txPick"), a => {
    st.id = a.id; $("txP").value = PX(a);
    if (st.k === "V" && heldQ.has(a.id)) $("txQ").value = heldQ.get(a.id);
    autoFee();
  }, a => st.k !== "V" || heldQ.has(a.id));
  $("txQ").oninput = autoFee; $("txP").oninput = autoFee;
  $("txF").oninput = () => { st.feeEdited = true; autoFee(); };
  dlg.querySelector("[data-x]").onclick = closeAll;
  $("txOk").onclick = () => {
    const d = $("txD").value || today(); let rec;
    if (st.k === "D") {
      const m = +$("txM").value; if (!(m > 0)) return toast("Indique le montant versé");
      rec = {u: st.edit ? st.u : uid(), k: "D", d, m};
    } else {
      const qv = +$("txQ").value, pv = +$("txP").value;
      if (!st.id) return toast("Choisis un titre");
      if (!(qv > 0) || !(pv > 0)) return toast("Indique la quantité et le prix");
      if (st.k === "V" && qv > (heldQ.get(st.id) || 0) + 1e-9) return toast("Tu ne détiens pas autant de parts");
      rec = {u: st.edit ? st.u : uid(), k: st.k, d, id: st.id, q: qv, p: pv, f: +$("txF").value || 0};
    }
    const at = st.edit ? S.tx.findIndex(t => t.u === st.u) : -1;
    if (at >= 0) S.tx[at] = rec; else S.tx.push(rec);
    save(); closeAll(); RENDER[MODE](); toast(st.edit ? "Opération modifiée" : "Opération enregistrée");
  };
  syncK(); autoFee(); show("dialog");
}

/* ---------- dialogue : confirmer les ordres d'une proposition ---------- */
function openOrdersDialog(o) {
  const dlg = $("dialog");
  dlg.innerHTML = `<h2>Ordre passé</h2><p class="sub">Corrige si besoin la quantité, le prix d'exécution et les frais affichés par BoursoBank, puis enregistre.</p>
    <div class="ordrow h"><span></span><span style="text-align:right">Quantité</span><span style="text-align:right">Prix</span><span style="text-align:right">Frais</span></div>
    ${o.orders.map((x, i) => `<div class="ordrow" data-i="${i}">
      <div class="who"><b>${x.k === "V" ? "Vente" : "Achat"} · ${esc(short(x.a.name))}</b><small>${esc(x.a.ticker)} · ${x.a.isin}</small></div>
      <input class="fld num" type="number" data-f="q" min="0" step="1" value="${x.n}">
      <input class="fld num" type="number" data-f="p" min="0" step="0.0001" value="${+PX(x.a).toFixed(4)}">
      <input class="fld num" type="number" data-f="f" min="0" step="0.01" value="${x.fee.toFixed(2)}"></div>`).join("")}
    <div class="frm" style="margin-top:16px">
      <label>Date</label><input class="fld" type="date" id="odD" value="${today()}" max="${today()}">
      <label>Nouveau versement</label><div class="inline"><input class="fld num" type="number" id="odM" min="0" step="10" value="${o.deposit || 0}"> € <span class="muted">versés sur le PEA pour cet achat</span></div>
    </div>
    <div class="foot"><button class="btn quiet" data-x>Annuler</button><button class="btn primary" id="odOk">Enregistrer dans mon portefeuille</button></div>`;
  dlg.querySelector("[data-x]").onclick = closeAll;
  $("odOk").onclick = () => {
    const d = $("odD").value || today(), m = +$("odM").value || 0, add = [];
    if (m > 0) add.push({u: uid(), k: "D", d, m});
    let bad = false;
    dlg.querySelectorAll(".ordrow[data-i]").forEach(r => {
      const x = o.orders[+r.dataset.i], g = f => +r.querySelector(`[data-f="${f}"]`).value;
      if (!(g("q") > 0) || !(g("p") > 0)) { bad = true; return; }
      add.push({u: uid(), k: x.k, d, id: x.a.id, q: g("q"), p: g("p"), f: g("f") || 0});
    });
    if (bad) return toast("Vérifie les quantités et les prix");
    // les ventes d'abord, pour que les liquidités suivent
    add.sort((x, y) => (x.k === "D" ? 0 : x.k === "V" ? 1 : 2) - (y.k === "D" ? 0 : y.k === "V" ? 1 : 2));
    S.tx.push(...add); save(); closeAll(); RENDER[MODE](); toast("Enregistré dans Mon portefeuille");
  };
  show("dialog");
}

/* ---------- sauvegarde ---------- */
function exportData() {
  save();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], {type: "application/json"}));
  a.download = `mon-pea-${today()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  toast("Sauvegarde téléchargée");
}
function importData() {
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = "application/json,.json";
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const o = JSON.parse(rd.result);
        if (!o || !Array.isArray(o.tx)) throw new Error("format");
        S = normalize({v: 2, favs: o.favs || [], tx: o.tx, sc: o.sc, set: o.set, target: o.target});
        favs.clear(); S.favs.forEach(x => favs.add(x));
        save(); RENDER[MODE](); toast("Portefeuille importé");
      } catch (e) { toast("Ce fichier n'est pas une sauvegarde du site"); }
    };
    rd.readAsText(f);
  };
  inp.click();
}

/* doublons et concentrations (la vraie diversification dit déjà si les lignes se ressemblent) */
function heldAlerts(rows, items) {
  const out = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++)
    if (rows[i].a.fam === rows[j].a.fam) out.push(`<b>${esc(short(rows[i].a.name))}</b> et <b>${esc(short(rows[j].a.name))}</b> suivent le même indice : c'est un doublon.`);
  const c = topOf(expo(items, "countries")), s = topOf(expo(items, "sectors"));
  if (c && c[1] > 0.5) out.push(`${pctAbs(c[1], 0)} du portefeuille dépend d'un seul pays : <b>${esc(c[0])}</b>.`);
  if (s && s[1] > 0.3) out.push(`Le secteur <b>${esc(s[0])}</b> pèse ${pctAbs(s[1], 0)} du portefeuille.`);
  const noPea = rows.filter(r => r.a.pea === false);
  if (noPea.length) out.push(`${noPea.map(r => `<b>${esc(short(r.a.name))}</b>`).join(", ")} : non éligible au PEA.`);
  return out.length ? `<div class="alerts">${out.map(t => `<div class="alert w">${t}</div>`).join("")}</div>` : "";
}

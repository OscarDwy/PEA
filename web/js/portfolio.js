"use strict";
/* ==========================================================================
   Mon portefeuille : positions déduites du journal, performance réelle, expositions
   ========================================================================== */

let pfAlloc = "etf", pfJournal = true, pfHist = 3, pfRef = null;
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

function renderPf() {
  const el = $("pf"), P = portfolio(), has = P.rows.length > 0;
  if (!S.tx.length) {
    el.innerHTML = `<div class="welcome"><b>Ton portefeuille est vide</b>
      Enregistre ton premier versement et tes achats : le site calcule ensuite le PRU, les liquidités, la performance et les expositions.<br>
      <button class="btn primary" id="txNew">Enregistrer une opération</button> <button class="btn quiet" id="pfImport">Importer une sauvegarde</button></div>`;
    $("txNew").onclick = () => openTxDialog();
    $("pfImport").onclick = importData;
    return;
  }
  const items = itemsOf(P.rows), st1 = pstats(items, 1), st3 = pstats(items, 3);
  const buys = new Map();                                       // achats par titre, pour afficher la date
  S.tx.forEach(t => { if (t.k === "A") { if (!buys.has(t.id)) buys.set(t.id, []); buys.get(t.id).push(t); } });
  const since = r => { const b = (buys.get(r.a.id) || []).slice().sort((x, y) => x.d < y.d ? -1 : 1); if (!b.length) return "";
    return b.length === 1 ? ` · acheté le ${dmy(b[0].d)} <a class="lnk" data-edit="${b[0].u}">modifier</a>` : ` · ${b.length} achats depuis le ${dmy(b[0].d)}`; };
  const ter = P.rows.reduce((s, r) => s + r.w * (r.a.ter || 0), 0);
  const rp = realPerf(P);
  const cutNote = st3 && st3.cut ? ` sur ${Math.round(st3.W / 4.345)} mois` : "";
  el.innerHTML = `
    <div class="pfkpis num">
      <div class="kpi"><small>Valeur totale</small><b>${eur(P.total + P.cash)}</b><div class="r">${P.hasDep ? `dont ${eur2(P.cash)} de liquidités` : `${P.rows.length} ligne${P.rows.length > 1 ? "s" : ""}`}</div></div>
      <div class="kpi" data-tip="Écart entre la valeur actuelle des titres et leur prix de revient (PRU × quantité)."><small>Plus ou moins-value</small><b class="${cls(P.pnl)}">${has ? sgn(P.pnl, eur2) : "–"}</b><div class="r">${has && P.cost ? pct(P.pnl / P.cost, 1) : ""}</div></div>
      <div class="kpi" data-tip="${TIP.sharpe}"><small>Sharpe 3 ans</small><b>${num(st3 && st3.sh)}</b><div class="r">allocation actuelle${cutNote}</div></div>
      <div class="kpi" data-tip="${TIP.vol}"><small>Volatilité 1 an</small><b>${pctAbs(st1 && st1.vol)}</b><div class="r">allocation actuelle</div></div>
      <div class="kpi" data-tip="${TIP.terpf}"><small>Frais moyens des ETF</small><b>${has ? terF(ter) : "–"}</b><div class="r">${has ? "≈ " + eur2(ter / 100 * P.total) + " par an" : ""}</div></div>
      <div class="kpi tipr" data-tip="${TIP.dep}"><small>Versements</small><b>${eur(P.dep)}</b><div class="r">reste ${eur(Math.max(0, PEA_CAP - P.dep))} avant le plafond</div><div class="prog"><div style="width:${Math.min(100, P.dep / PEA_CAP * 100)}%"></div></div></div>
    </div>

    <div class="pfgrid">
      <div class="panel"><h3>Mes positions</h3>
        ${has ? `<table class="tb tpos"><tr><th>Titre</th><th>Quantité</th><th>PRU ${q("pru")}</th><th>Cours</th><th>Valeur</th><th>Poids</th><th>Plus ou moins-value</th></tr>
        ${P.rows.map(r => `<tr><td class="nm"><b data-open="${r.a.id}">${esc(short(r.a.name))}</b><small>${esc(r.a.ticker)} · ${esc(kindOf(r.a))}${since(r)}</small></td>
          <td class="num">${num(r.q, r.q % 1 ? 3 : 0)}</td><td class="num">${num(r.pru, 2)}</td>
          <td class="num"><span data-tip="${pxSrc(r.a)}">${num(r.px, 2)}${r.a.mkt ? "" : ' <span class="tag y">VL</span>'}</span></td>
          <td class="num">${eur2(r.value)}</td><td class="num">${pctAbs(r.w)}</td>
          <td class="num ${cls(r.pnl)}">${sgn(r.pnl, eur2)} <span class="muted">(${pct(r.pnl / r.cost, 1)})</span></td></tr>`).join("")}
        ${P.hasDep ? `<tr class="cash"><td>Liquidités</td><td></td><td></td><td></td><td class="num">${eur2(P.cash)}</td><td></td><td></td></tr>` : ""}
        </table>` : `<p class="hint">Aucun titre en portefeuille pour l'instant.</p>`}
        <div class="actions">
          <button class="btn primary" id="txNew">Enregistrer une opération</button>
          <button class="btn" id="jrToggle">${pfJournal ? "Masquer l'historique" : `Historique des opérations (${S.tx.length})`}</button>
          <span class="sp"></span>
          <button class="btn quiet" id="pfExport" data-tip="Enregistre ton portefeuille dans un fichier, pour le sauvegarder ou le reprendre sur un autre appareil.">Exporter</button>
          <button class="btn quiet tipr" id="pfImport" data-tip="Remplace le portefeuille par celui d'un fichier exporté.">Importer</button>
        </div>
        ${pfJournal ? `<h3 style="margin-top:20px">Historique des opérations <span class="src">date, quantité, prix et frais modifiables</span></h3>
          <div class="tscroll"><table class="tb jr"><tr><th>Date</th><th>Opération</th><th>Quantité</th><th>Prix</th><th>Frais</th><th>Montant</th><th></th></tr>
          ${S.tx.map((t, i) => [t, i]).sort((x, y) => x[0].d < y[0].d ? 1 : x[0].d > y[0].d ? -1 : y[1] - x[1]).map(([t]) => {
            const a = BY.get(t.id), amt = t.k === "D" ? t.m : t.q * t.p + (t.k === "A" ? 1 : -1) * (t.f || 0);
            return `<tr><td>${dmy(t.d)}</td><td style="text-align:left;white-space:normal">${TXLAB[t.k]}${t.k === "D" ? "" : " · " + esc(a ? short(a.name) : t.id)}</td>
              <td class="num">${t.k === "D" ? "" : num(t.q, t.q % 1 ? 3 : 0)}</td><td class="num">${t.k === "D" ? "" : num(t.p, 3)}</td>
              <td class="num">${t.k === "D" ? "" : eur2(t.f || 0)}</td><td class="num">${eur2(amt)}</td>
              <td><a class="lnk" data-edit="${t.u}">Modifier</a><button class="del" data-del="${t.u}" title="Supprimer">×</button></td></tr>`; }).join("")}</table></div>` : ""}
        <p class="hint">Cours des ETF relevés sur Euronext Paris à la mise à jour du site (étiquette « VL » quand le cours manque). Tes données restent dans ce navigateur.</p>
      </div>
      <div class="panel"><h3>Répartition <span class="ctrlr">${[["etf", "Ligne"], ["zone", "Zone"], ["cat", "Type"]].map(([k, l]) =>
          `<button class="chip ${pfAlloc === k ? "on" : ""}" data-alloc="${k}">${l}</button>`).join("")}</span></h3>
        ${has ? allocHTML((() => { const m = new Map(); P.rows.forEach(r => { const k = pfAlloc === "etf" ? short(r.a.name) : r.a[pfAlloc]; m.set(k, (m.get(k) || 0) + r.w); }); return [...m.entries()]; })())
              : `<p class="hint">La répartition apparaîtra après ton premier achat.</p>`}
        ${has ? `<h3 style="margin-top:20px">Diversification ${q("corr")}</h3>
          ${P.rows.length > 1 ? corrTable(P.rows.map(r => r.a)) : ""}
          <div class="alerts" style="margin-top:10px">${diversAlerts(P.rows)}</div>` : ""}
      </div>
    </div>

    ${has ? `
    <div class="row3">
      <div class="panel"><h3>Secteurs</h3>${barsHTML(expo(items, "sectors").slice(0, 10))}</div>
      <div class="panel"><h3>Pays</h3>${barsHTML(expo(items, "countries").slice(0, 10))}</div>
      <div class="panel"><h3>Sociétés détenues</h3>${barsHTML(expo(items, "top10").slice(0, 10))}
        <p class="hint">Via les 10 premières lignes de chaque ETF, soit ${pctAbs(expo(items, "top10").reduce((s, x) => s + x[1], 0), 0)} du portefeuille.</p></div>
    </div>
    <div class="pfgrid">
      <div class="panel"><h3>Performance réelle <span class="src">depuis le ${dmy(rp.since)}</span></h3>
        <div class="ba num">
          <div class="kpi"><span>Versé</span><b>${eur2(rp.pts[rp.pts.length - 1].dep)}</b></div>
          <div class="kpi"><span>Valeur</span><b>${eur2(rp.pts[rp.pts.length - 1].v)}</b></div>
          <div class="kpi"><span>Gain</span><b class="${cls(rp.gain)}">${sgn(rp.gain, eur2)}</b></div>
          <div class="kpi tipr" data-tip="${TIP.twr}"><span>Performance</span><b class="${cls(rp.twr)}">${pct(rp.twr, 1)}</b></div></div>
        ${rp.pts.length > 1 ? `<div style="position:relative;height:260px"><canvas id="rpChart"></canvas></div>`
          : `<p class="hint">La courbe apparaîtra dès la semaine prochaine, quand il y aura deux points à relier.</p>`}
        <p class="hint">Un point par semaine, dividendes réinvestis. ${P.hasDep ? "" : "Aucun versement saisi : les achats tiennent lieu d'apports."}</p></div>
      <div class="panel"><h3>Si j'avais eu cette allocation <span class="ctrlr">${[[1, "1 an"], [3, "3 ans"], [5, "5 ans"], [10, "Max"]].map(([k, l]) =>
          `<button class="chip ${pfHist === k ? "on" : ""}" data-ph="${k}">${l}</button>`).join("")}</span></h3>
        <div class="formrow">Comparer à ${pickerHTML(pfRef ? BY.get(pfRef) : null, "un ETF ou une action…")}</div>
        <div class="ba num" id="pfStats"></div><div id="pfTrunc"></div>
        <div style="position:relative;height:240px"><canvas id="pfChart"></canvas></div>
        <p class="hint">Tes poids actuels appliqués au passé, à poids constants. Ce n'est pas ta performance réelle.</p></div>
    </div>` : ""}`;

  // événements
  $("txNew").onclick = () => openTxDialog();
  $("jrToggle").onclick = () => { pfJournal = !pfJournal; renderPf(); };
  $("pfExport").onclick = exportData;
  $("pfImport").onclick = importData;
  el.querySelectorAll("[data-open]").forEach(x => { x.onclick = () => openDrawer(x.dataset.open); });
  el.querySelectorAll("[data-del]").forEach(b => { b.onclick = () => { S.tx = S.tx.filter(t => t.u !== b.dataset.del); save(); renderPf(); toast("Opération supprimée"); }; });
  el.querySelectorAll("[data-edit]").forEach(b => { b.onclick = ev => { ev.stopPropagation(); const t = S.tx.find(x => x.u === b.dataset.edit); if (t) openTxDialog(Object.assign({edit: true}, t)); }; });
  el.querySelectorAll("[data-alloc]").forEach(b => { b.onclick = () => { pfAlloc = b.dataset.alloc; renderPf(); }; });
  el.querySelectorAll("[data-ph]").forEach(b => { b.onclick = () => { pfHist = +b.dataset.ph; renderPf(); }; });
  if (!has) return;

  if (rp.pts.length > 1) lineChart("rp", $("rpChart"), [
    {label: "Valeur", data: rp.pts.map(p => ({x: p.x, y: p.v})), color: SER[0]},
    {label: "Versé", data: rp.pts.map(p => ({x: p.x, y: p.dep})), color: GREY, dash: true, stepped: true}], {fmt: eur2, unit: " €"});

  const pk = el.querySelector(".formrow .pick");
  bindPicker(pk, a => { pfRef = a.id; renderPf(); });
  pk.querySelector("input").addEventListener("change", ev => { if (!ev.target.value.trim() && pfRef) { pfRef = null; renderPf(); } });
  const want = pfHist === 10 ? 0 : T - 1 - WIN[pfHist];
  const ser = pseries(items, want), ref = pfRef ? BY.get(pfRef) : null;
  const series = [{label: "Mon allocation", data: ser.map(p => ({x: weekMs(p[0]), y: p[1]})), color: SER[0]}];
  let sr = null;
  if (ref && ser.length) {
    const rs = pseries([[ref, 1]], ser[0][0]).filter(p => p[0] >= ser[0][0]);
    if (rs.length && rs[0][0] === ser[0][0]) { series.push({label: short(ref.name), data: rs.map(p => ({x: weekMs(p[0]), y: p[1]})), color: SER[1], dash: true}); sr = seriesStats(rs); }
  }
  lineChart("pfh", $("pfChart"), series);
  const sp = seriesStats(ser);
  const kp = (l, x, y, f, c) => `<div class="kpi"><span>${l}</span><b class="${c ? cls(x) : ""}">${f(x)}</b>${sr ? `<span class="ref" style="color:${SER[1]}">${f(y)}</span>` : ""}</div>`;
  $("pfStats").innerHTML = kp("Performance", sp.cum, sr && sr.cum, v => pct(v, 1), true) + kp("Par an", sp.ann, sr && sr.ann, v => pct(v, 1), true)
    + kp("Volatilité", sp.vol, sr && sr.vol, pctAbs) + kp("Perte max", sp.mdd, sr && sr.mdd, pctAbs);
  const lim = P.rows.reduce((x, r) => !x || r.a.w0 > x.w0 ? r.a : x, null);
  $("pfTrunc").innerHTML = ser.length && ser[0][0] > want + 3
    ? `<div class="alert w" style="margin-bottom:10px">Historique commun depuis le ${dateOfDay(DATA.weeks[ser[0][0]])} seulement : <b>${esc(short(lim.name))}</b> n'existait pas avant.</div>` : "";
}
RENDER.pf = renderPf;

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

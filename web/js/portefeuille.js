"use strict";
/* ==========================================================================
   Page Mon PEA : ce que contient le portefeuille aujourd'hui
   ========================================================================== */

const TXLAB = {A: "Achat", V: "Vente", D: "Versement"};
const UI = {view: "c", cmp: "z"};                               // vues choisies : répartition, comparaison
let NOW = null;                                                 // mesures du portefeuille d'aujourd'hui
const C_NOW = "#7a828d", C_ACC = "#4c8dff";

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

/* portefeuille d'exemple : ce que voit un nouveau visiteur */
function loadDemo() {
  const t0 = Math.max(0, T - 53), d0 = new Date(DATA.weeks[t0] * 864e5).toISOString().slice(0, 10);
  S.tx = [];
  [["FR001400U5Q4", 4200], ["FR0011871128", 2300], ["FR0011871110", 1700]].forEach(([id, amt]) => {
    const a = BY.get(id); if (!a) return;
    const k = t0 - a.w0, px = k >= 0 ? PX(a) * a.w[k] / a.w[a.w.length - 1] : PX(a);
    S.tx.push({u: uid(), k: "A", d: d0, id, q: Math.max(1, Math.round(amt / px)), p: +px.toFixed(3), f: 0});
  });
  S.demo = true; S.set.add = 3000; save();
}

/* ---------- répartition par zone, pays, secteur ou entreprise ---------- */
function split(st, view) {
  const m = new Map(), add = (n, v) => m.set(n, (m.get(n) || 0) + v), tot = st ? st.tot : 1;
  (st ? st.items : []).forEach(([a, val]) => {
    const w = val / tot;
    if (isCash(a)) return view === "f" ? 0 : add(view === "s" ? "Monétaire" : ZONES.cash, w);
    if (view === "z") return ZK.forEach(z => { const x = zoneMix(a)[z]; if (x) add(ZONES[z], w * x); });
    if (view === "f") return a.top10.forEach(([n, x]) => add(FIRM.name(n), w * x));
    const rows = view === "s" ? a.sectors : a.countries, sum = rows.reduce((s, x) => s + x[1], 0);
    if (sum > 0.2) rows.forEach(([n, x]) => add(n === "Hong Kong" ? "Chine" : n || "Autres", w * x / sum));
    else if (view === "s") add("Autres", w);
    else ZK.forEach(z => { if (zoneMix(a)[z]) add(ZONES[z], w * zoneMix(a)[z]); });
  });
  return m;
}
/* les plus gros noms d'une ou deux répartitions, triés sur la dernière, le reste réuni */
function topRows(maps, max, rest) {
  const last = maps[maps.length - 1], g = (m, n) => m.get(n) || 0, top = n => Math.max(...maps.map(m => g(m, n)));
  let names = [...new Set(maps.flatMap(m => [...m.keys()]))].filter(n => n !== "Autres" && top(n) >= 0.004).sort((x, y) => top(y) - top(x)).slice(0, max).sort((x, y) => g(last, y) - g(last, x) || top(y) - top(x));
  const rows = names.map(n => ({n, v: maps.map(m => g(m, n))}));
  if (rest) { const o = maps.map((m, k) => Math.max(0, [...m.values()].reduce((s, x) => s + x, 0) - rows.reduce((s, x) => s + x.v[k], 0))); if (Math.max(...o) > 0.004) rows.push({n: "Autres", v: o}); }
  return rows;
}
const share = (v, d) => v > 0 && v < 0.005 && !d ? "<\u00a01\u00a0%" : v ? pctAbs(v, d) : "–";
const barW = (v, max) => v ? Math.max(0.8, v / max * 100).toFixed(1) : 0;
const mix = t => { const a = [40, 58, 92], b = [76, 141, 255]; return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join()})`; };
function paintMap(M) {
  const el = $("world");
  if (!el.firstChild) el.innerHTML = `<svg viewBox="0 0 1000 ${MONDE.h - 26}" role="img" aria-label="Carte du monde"><path d="${MONDE.autres}"/>${Object.entries(MONDE.pays).map(([n, d]) => `<path data-n="${n}" d="${d}"><title></title></path>`).join("")}</svg>`;
  el.querySelectorAll("[data-n]").forEach(p => {
    const v = M.get(p.dataset.n) || 0;
    p.style.fill = v < 0.002 ? "" : mix(Math.min(1, Math.sqrt(v / 0.5))); p.firstChild.textContent = `${p.dataset.n} ${pctAbs(v, 1)}`;
  });
}

/* ---------- la page ---------- */
function renderPf() {
  if (!S.tx.length && !S.started) loadDemo();
  $("pf").innerHTML = `<div class="wrap">
    ${demoBar()}
    <div class="hero"><div><h1 class="num" id="tot"></h1><p id="gain" class="num"></p></div><button class="btn primary big" id="go">Améliorer mon PEA</button></div>
    <dl class="kpis2" id="kpis"></dl>
    <div class="board">
      <section class="box"><div class="boxh"><h2>Répartition</h2><div class="seg2" id="mapTabs"></div></div>
        <div id="world"></div><div id="bars"></div><div class="evo" id="evo" hidden></div></section>
      <section class="box"><div class="boxh"><h2>Mes lignes</h2></div><div id="side"></div></section>
    </div>${LEGAL}</div>`;
  $("go").onclick = () => setMode("am");
  bindDemo(); refresh();
}
RENDER.pf = renderPf;
const LEGAL = `<p class="small">Simulateur, pas un conseil en investissement. Données gardées dans ton navigateur.</p>`;
const demoBar = () => S.demo ? `<div class="demo"><span><b>Exemple</b></span><button class="link" id="mine">Saisir mon PEA</button></div>` : "";
function bindDemo() {
  if ($("mine")) $("mine").onclick = () => { S.tx = []; S.demo = false; S.started = true; S.set.locks = []; S.set.prof.conv = []; save(); setMode("pf"); const i = document.querySelector("#side .pick input"); if (i) i.focus(); };
}
function refresh() {
  NOW = measure(new Map(portfolio().rows.map(r => [r.a.id, r.value])));
  paint(); paintLines($("side"));
}
const segHTML = (id, items, cur, lab) => `<div class="seg2" id="${id}" role="group" aria-label="${lab}">${items.map(([v, l, off]) => `<button data-v="${v}" aria-pressed="${String(v) === String(cur)}"${off ? ' disabled title="Incompatible avec l\'autre réglage"' : ""}>${l}</button>`).join("")}</div>`;
const bindSeg = (id, f) => $(id).querySelectorAll("button").forEach(b => { b.onclick = () => f(b.dataset.v); });
const numOf = s => { const v = parseFloat(String(s).replace(/[\s\u202f\u00a0]/g, "").replace(",", ".")); return isFinite(v) && v > 0 ? v : 0; };
const KPI = [["Perte en krach", s => pct(s.worst, 0), "Pire résultat entre mars 2020 et l'année 2022, avec ces poids"], ["Volatilité", s => pctAbs(s.vol, 1), "Ampleur des variations sur un an"], ["Frais des ETF", s => terF(s.ter), "Par an, déjà compris dans les cours"]];

function paint() {
  const P = portfolio(), rp = realPerf(P);
  $("tot").textContent = eur(P.total + P.cash);
  $("gain").innerHTML = P.rows.length ? `<span class="${cls(Math.round(P.pnl))}">${sgn(P.pnl, eur)}${rp && rp.twr != null ? ` (${pct(rp.twr, 1)})` : ""}</span>${P.cash >= 1 ? ` <span class="muted">${eur(P.cash)} de liquidités</span>` : ""}` : `<span class="muted">Aucune ligne</span>`;
  $("go").hidden = !P.rows.length && !S.set.add;
  $("kpis").innerHTML = NOW ? [["États-Unis", s => pctAbs(s.z.us, 0), "À travers tous tes titres"]].concat(KPI).map(([l, f, tip]) => `<div title="${tip}"><dt>${l}</dt><dd class="num">${f(NOW)}</dd></div>`).join("") : "";
  $("mapTabs").innerHTML = [["c", "Pays"], ["s", "Secteurs"], ["f", "Entreprises"], ["t", "Évolution"]].map(([k, l]) => `<button data-v="${k}" aria-pressed="${UI.view === k}">${l}</button>`).join("");
  bindSeg("mapTabs", v => { UI.view = v; paint(); });
  const evo = UI.view === "t"; $("world").hidden = UI.view !== "c"; $("bars").hidden = evo; $("evo").hidden = !evo;
  if (evo) return paintEvo(P, rp);
  const M = split(NOW, UI.view), d = UI.view === "f" ? 1 : 0, rows = topRows([M], UI.view === "c" ? 9 : 12, UI.view !== "f"), max = Math.max(0.01, ...rows.map(x => x.v[0]));
  if (UI.view === "c") paintMap(M);
  $("bars").className = `br ${UI.view === "c" ? "c2" : ""}`;
  $("bars").innerHTML = rows.map(x => `<div class="b"><span class="n" title="${esc(x.n)}">${esc(x.n)}</span><span class="t"><i style="width:${barW(x.v[0], max)}%"></i></span><span class="v num">${share(x.v[0], d)}</span></div>`).join("") || `<p class="void">Aucune ligne</p>`;
}
function paintEvo(P, rp) {
  if (!rp || rp.pts.length < 2) { killChart("rp"); $("evo").innerHTML = `<p class="void">Disponible après une semaine</p>`; return; }
  $("evo").innerHTML = `<canvas id="evoChart"></canvas>`;
  lineChart("rp", $("evoChart"), [
    {label: "Valeur", data: rp.pts.map(p => ({x: p.x, y: p.v})), color: C_ACC},
    {label: P.hasDep ? "Versé" : "Investi", data: rp.pts.map(p => ({x: p.x, y: p.dep})), color: C_NOW, dash: true, stepped: true}], {fmt: eur2, unit: " €"});
}

const lockSVG = on => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="${on ? "M8 11V7a4 4 0 0 1 8 0v4" : "M8 11V7a4 4 0 0 1 7.5-2"}"/></svg>`;
let _add = {id: null, q: "", p: ""};                            // ligne en cours de saisie
function paintLines(el) {
  const P = portfolio(), locks = new Set(S.set.locks);
  el.innerHTML = `${P.rows.length ? `<table class="lt num"><thead><tr><th>Titre</th><th>Parts</th><th>PRU</th><th>Valeur</th><th></th></tr></thead><tbody>${P.rows.map(r => { const nm = esc(nick(r.a)), on = locks.has(r.a.id); return `<tr class="ln">
      <td class="nm"><button class="link" data-open="${r.a.id}">${nm}</button><small>${esc(r.a.ticker)}</small></td>
      <td><input class="num" inputmode="decimal" data-q="${r.a.id}" value="${num(r.q, r.q % 1 ? 2 : 0)}" aria-label="Parts de ${nm}"></td>
      <td>${nf(r.pru, 2)}<small>${nf(r.px, 2)}</small></td><td>${eur(r.value)}<small class="${cls(Math.round(r.pnl))}">${sgn(r.pnl, eur)}</small></td>
      <td class="ac"><button class="ic ${on ? "on" : ""}" data-lock="${r.a.id}" aria-pressed="${on}" aria-label="Ne pas vendre ${nm}" title="Ne jamais vendre">${lockSVG(on)}</button><button class="ic" data-del="${r.a.id}" aria-label="Retirer ${nm}" title="Retirer">×</button></td></tr>`; }).join("")}</tbody></table>` : ""}
    <div class="addf">${pickerHTML(_add.id ? BY.get(_add.id) : null, "Nom, code ou ISIN")}<input id="aQ" class="num" inputmode="decimal" placeholder="Parts" aria-label="Parts" value="${_add.q}"><input id="aP" class="num" inputmode="decimal" placeholder="Prix d'achat" aria-label="Prix d'achat" value="${_add.p}"><button class="btn primary" id="aOk">Ajouter</button></div>
    <div class="links"><button class="link" id="jr">Historique</button><button class="link" id="tx">Versement ou vente</button><button class="link" id="ex">Exporter</button><button class="link" id="im">Importer</button>${S.demo || P.rows.length ? "" : `<button class="link" id="dm">Exemple</button>`}</div>`;
  bindPicker(el.querySelector(".pick"), a => { _add.id = a.id; if (!numOf($("aP").value)) $("aP").value = _add.p = num(PX(a), 2); $("aQ").focus(); });
  $("aQ").oninput = e => { _add.q = e.target.value; }; $("aP").oninput = e => { _add.p = e.target.value; };
  const ok = () => {
    const a = BY.get(_add.id), qv = numOf($("aQ").value), pv = numOf($("aP").value);
    if (!a) return toast("Choisis un titre"); if (!qv || !pv) return toast("Parts et prix d'achat manquants");
    S.tx.push({u: uid(), k: "A", d: today(), id: a.id, q: qv, p: pv, f: 0}); S.started = true; _add = {id: null, q: "", p: ""};
    save(); refresh(); toast(`${nick(a)} ajouté`);
  };
  $("aOk").onclick = ok; ["aQ", "aP"].forEach(i => { $(i).onkeydown = e => { if (e.key === "Enter") ok(); }; });
  el.querySelectorAll("[data-q]").forEach(x => { x.onchange = () => setQty(x.dataset.q, numOf(x.value)); x.onkeydown = e => { if (e.key === "Enter") x.blur(); }; });
  el.querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openDrawer(b.dataset.open); });
  el.querySelectorAll("[data-lock]").forEach(b => { b.onclick = () => { const l = new Set(S.set.locks), id = b.dataset.lock; l.has(id) ? l.delete(id) : l.add(id); S.set.locks = [...l]; save(); refresh(); }; });
  el.querySelectorAll("[data-del]").forEach(b => { b.onclick = () => { const keep = S.tx.slice(), id = b.dataset.del; S.tx = S.tx.filter(t => t.id !== id); S.started = true; save(); refresh(); undo("Ligne retirée", () => { S.tx = keep; save(); refresh(); }); }; });
  $("jr").onclick = openJournal; $("tx").onclick = () => openTxDialog({k: "D"}); $("ex").onclick = exportData; $("im").onclick = importData;
  if ($("dm")) $("dm").onclick = () => { loadDemo(); renderPf(); };
}
/* corriger le nombre de parts : possible directement si la ligne vient d'un seul achat */
function setQty(id, qv) {
  const l = S.tx.filter(t => t.id === id);
  if (!qv) { paintSide(); return; }
  if (l.length === 1) { l[0].q = qv; save(); refresh(); } else { paintSide(); openJournal(); toast("Plusieurs opérations : à corriger ici"); }
}
function undo(msg, f) { toast(msg, 7000); const b = document.createElement("button"); b.className = "link"; b.textContent = "Annuler"; b.onclick = () => { f(); $("toast").classList.remove("show"); }; $("toast").append(" ", b); }

function openJournal() {
  const dlg = $("dialog");
  const draw = () => {
    dlg.innerHTML = `<h2>Historique</h2>${S.tx.length ? journalHTML() : `<p class="void">Aucune opération</p>`}
      <div class="foot"><button class="btn" id="jAdd">Ajouter</button><span class="sp"></span><button class="btn primary" id="jOk">Fermer</button></div>`;
    dlg.querySelectorAll("[data-del]").forEach(b => { b.onclick = () => { S.tx = S.tx.filter(t => t.u !== b.dataset.del); save(); draw(); }; });
    dlg.querySelectorAll("[data-edit]").forEach(b => { b.onclick = () => { const t = S.tx.find(x => x.u === b.dataset.edit); if (t) openTxDialog(Object.assign({edit: true}, t)); }; });
    $("jAdd").onclick = () => openTxDialog(); $("jOk").onclick = closeAll;
  };
  draw(); show("dialog", () => { if (MODE === "pf") refresh(); });
}
function journalHTML() {
  return `<div class="tscroll"><table class="tb jr"><thead><tr><th>Date</th><th>Opération</th><th class="r">Parts</th><th class="r">Prix</th><th class="r">Frais</th><th class="r">Montant</th><th></th></tr></thead><tbody>
    ${S.tx.map((t, i) => [t, i]).sort((x, y) => x[0].d < y[0].d ? 1 : x[0].d > y[0].d ? -1 : y[1] - x[1]).map(([t]) => {
      const a = BY.get(t.id), amt = t.k === "D" ? t.m : t.q * t.p + (t.k === "A" ? 1 : -1) * (t.f || 0);
      return `<tr><td>${dmy(t.d)}</td><td>${TXLAB[t.k]}${t.k === "D" ? "" : " · " + esc(a ? nick(a) : t.id)}</td>
        <td class="r num">${t.k === "D" ? "" : num(t.q, t.q % 1 ? 3 : 0)}</td><td class="r num">${t.k === "D" ? "" : num(t.p, 2)}</td>
        <td class="r num">${t.k === "D" ? "" : eur2(t.f || 0)}</td><td class="r num">${eur2(amt)}</td>
        <td class="r"><button class="link" data-edit="${t.u}">Modifier</button> <button class="del" data-del="${t.u}" aria-label="Supprimer">×</button></td></tr>`; }).join("")}</tbody></table></div>`;
}

/* ---------- dialogue : une opération ---------- */
function openTxDialog(pre) {
  const st = Object.assign({k: "A", d: today(), id: null, feeEdited: false}, pre || {});
  if (st.edit) st.feeEdited = true;                              // on garde les frais déjà saisis
  const dlg = $("dialog"), P = portfolio(st.edit ? S.tx.filter(t => t.u !== st.u) : S.tx), heldQ = new Map(P.rows.map(r => [r.a.id, r.q]));
  dlg.innerHTML = `<h2>${st.edit ? "Modifier l'opération" : "Enregistrer une opération"}</h2>
    <div class="frm">
      <label ${st.edit ? "hidden" : ""}>Type</label><div class="seg" id="txK" ${st.edit ? "hidden" : ""}>${Object.entries(TXLAB).map(([k, l]) => `<button data-k="${k}" class="${k === st.k ? "on" : ""}">${l}</button>`).join("")}</div>
      <label>Date</label><input class="fld" type="date" id="txD" value="${st.d}" max="${today()}">
      <label data-r="AV">Titre</label><div data-r="AV" id="txPick">${pickerHTML(st.id ? BY.get(st.id) : null)}</div>
      <label data-r="AV">Quantité</label><input data-r="AV" class="fld num" type="number" id="txQ" min="0" step="1" value="${st.q || ""}">
      <label data-r="AV">Prix d'exécution</label><div data-r="AV" class="inline"><input class="fld num" type="number" id="txP" min="0" step="0.001" value="${st.p || ""}"> €</div>
      <label data-r="AV">Frais</label><div data-r="AV" class="inline"><input class="fld num" type="number" id="txF" min="0" step="0.01" value="${st.edit ? (+st.f || 0).toFixed(2) : ""}"> € <span class="muted" id="txTot"></span></div>
      <label data-r="D">Montant versé</label><div data-r="D" class="inline"><input class="fld num" type="number" id="txM" min="0" step="10" value="${st.m || ""}"> €</div>
    </div>
    <div class="foot"><button class="btn quiet" data-x>Annuler</button><button class="btn primary" id="txOk">${st.edit ? "Enregistrer" : "Enregistrer"}</button></div>`;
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
    S.started = true;
    save(); closeAll(); RENDER[MODE](); toast(st.edit ? "Opération modifiée" : "Opération enregistrée");
  };
  syncK(); autoFee(); show("dialog");
}

/* ---------- dialogue : confirmer les ordres d'une proposition ---------- */
function openOrdersDialog(o) {
  const dlg = $("dialog");
  dlg.innerHTML = `<h2>Ordres passés</h2><p class="sub">Prix et frais réels à corriger si besoin</p>
    <div class="ordrow h"><span></span><span style="text-align:right">Quantité</span><span style="text-align:right">Prix</span><span style="text-align:right">Frais</span></div>
    ${o.orders.map((x, i) => `<div class="ordrow" data-i="${i}">
      <div class="who"><b>${x.k === "V" ? "Vente" : "Achat"} · ${esc(nick(x.a))}</b><small>${esc(x.a.ticker)} · ${x.a.isin}</small></div>
      <input class="fld num" type="number" data-f="q" min="0" step="1" value="${x.n}">
      <input class="fld num" type="number" data-f="p" min="0" step="0.0001" value="${+PX(x.a).toFixed(4)}">
      <input class="fld num" type="number" data-f="f" min="0" step="0.01" value="${x.fee.toFixed(2)}"></div>`).join("")}
    <div class="frm" style="margin-top:16px">
      <label>Date</label><input class="fld" type="date" id="odD" value="${today()}" max="${today()}">
      <label>Nouveau versement</label><div class="inline"><input class="fld num" type="number" id="odM" min="0" step="10" value="${o.deposit || 0}"> €</div>
    </div>
    <div class="foot"><button class="btn quiet" data-x>Annuler</button><button class="btn primary" id="odOk">Enregistrer</button></div>`;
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
    S.tx.push(...add); S.set.add = 0; S.started = true; save(); closeAll(); setMode("pf"); toast("Enregistré");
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
        S = normalize({v: 2, favs: o.favs || [], tx: o.tx, sc: o.sc, set: o.set, target: o.target, strat: o.strat, started: true});
        favs.clear(); S.favs.forEach(x => favs.add(x));
        save(); RENDER[MODE](); toast("Portefeuille importé");
      } catch (e) { toast("Ce fichier n'est pas une sauvegarde du site"); }
    };
    rd.readAsText(f);
  };
  inp.click();
}

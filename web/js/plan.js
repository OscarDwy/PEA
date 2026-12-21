"use strict";
/* ==========================================================================
   Que faire : réglages, ordres à passer, avant/après, carte du risque, backtest
   ========================================================================== */

let _plan = null;                                              // dernier calcul, pour le dialogue des ordres

function planOpts() {
  const s = S.set;
  return {budget: +s.add || 0, method: METHODS[s.method] ? s.method : "div", slider: s.slider, sells: !!s.sells,
    cap: s.cap || 0.4, maxNew: s.method === "cible" ? 99 : (s.maxNew || 3), stocks: !!s.stocks};
}

function renderPlan(box) {
  if (!box) return;
  if (!RK) { box.innerHTML = `<p class="muted">Les données de risque manquent : relance la mise à jour du site.</p>`; return; }
  const o = planOpts(), P = portfolio();
  const R = _plan = planFor(o);
  const sweet = R.full && R.full.fr ? R.full.fr : null;
  const sel = sweet ? (o.slider == null ? sweet.best : Math.round(o.slider * (sweet.pts.length - 1))) : null;
  const locks = new Set(S.set.locks || []);
  box.innerHTML = `<div class="plan">
    <div class="planset">
      <div class="fieldset">
        <label for="budget" class="lbl">Combien veux-tu investir ?</label>
        <div class="amount"><input id="budget" class="fld num" inputmode="decimal" value="${nf(o.budget, 0)}"><span>€</span>
          ${P.cash > 0 ? `<button class="btn small" id="allCash">Tout le cash (${eur(P.cash)})</button>` : ""}</div>
      </div>

      <div class="fieldset">
        <div class="lbl">Méthode</div>
        <div class="methods" role="radiogroup" aria-label="Méthode">${Object.entries(METHODS).map(([k, m]) => `
          <button role="radio" aria-checked="${o.method === k}" data-m="${k}" class="${o.method === k ? "on" : ""}">
            <span class="mh"><span>${m.name}</span><small>${m.tag}</small></span>
            ${o.method === k ? `<span class="mx">${m.help}</span>` : ""}</button>`).join("")}</div>
      </div>

      ${o.method === "div" && sweet && sweet.pts.length > 2 ? `<div class="fieldset">
        <label for="slider" class="lbl">Ton profil</label>
        <div class="sltxt" id="sliderTxt">${sliderText(sweet, sel)}</div>
        <input id="slider" type="range" min="0" max="${sweet.pts.length - 1}" step="1" value="${sel}">
        <div class="ends"><span>Plus calme</span><span>Plus risqué</span></div>
        ${o.slider != null && sel !== sweet.best ? `<button class="link" id="sliderReset">Revenir à la diversification maximale</button>` : ""}
      </div>` : ""}

      ${o.method === "cible" ? targetHTML(P) : ""}

      ${P.rows.length ? `<div class="fieldset">
        <div class="lbl">Tes lignes</div>
        <p class="hint">Cadenas fermé : le site ne proposera jamais de vendre cette ligne.</p>
        ${P.rows.map(r => { const on = locks.has(r.a.id); return `<div class="lockrow">
          <div class="nm">${esc(short(r.a.name))}<small class="num">${eur(r.value)} · ${pct(r.pnl / r.cost, 1)}</small></div>
          <button class="lock ${on ? "on" : ""}" data-lock="${r.a.id}" aria-pressed="${on}" aria-label="${on ? "Déverrouiller" : "Verrouiller"} ${esc(short(r.a.name))}">${lockSVG(on)}<span>${on ? "Je garde" : "Vendable"}</span></button></div>`; }).join("")}
        <label class="chk"><input type="checkbox" id="sells" ${o.sells ? "checked" : ""}> Autoriser des ventes si ça améliore le portefeuille</label>
      </div>` : ""}

      <details class="more" ${S.set.moreOpen ? "open" : ""}>
        <summary>Plus de réglages</summary>
        <div class="morebody">
          <label class="line">Part maximale par ligne
            <select class="sel" id="cap">${[0.2, 0.3, 0.4, 0.5, 0.6].map(v => `<option value="${v}" ${Math.abs(o.cap - v) < 1e-9 ? "selected" : ""}>${nf(v * 100, 0)} %</option>`).join("")}</select></label>
          ${o.method !== "cible" ? `<label class="line">Nouvelles lignes, au plus
            <select class="sel" id="maxNew">${[1, 2, 3, 4, 5].map(v => `<option ${o.maxNew === v ? "selected" : ""}>${v}</option>`).join("")}</select></label>` : ""}
          <label class="chk"><input type="checkbox" id="stocks" ${o.stocks ? "checked" : ""}> Proposer aussi des actions du SBF 120</label>
          <div class="lbl" style="margin-top:12px">Mes critères ${q("crit")}</div>
          <div class="cchips">${critLine(critCtx())}</div>
        </div>
      </details>
    </div>

    <div class="planres">${resultHTML(R, o)}</div>
  </div>
  ${backtestHTML()}`;

  bindPlan(box, R, sweet);
}

function sliderText(fr, k) {
  const p = fr.pts[k];
  return `${k === fr.best ? "Diversification maximale, " : ""}volatilité ${pctAbs(p.vol, 1)} par an`;
}
const lockSVG = on => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="${on ? "M8 11V7a4 4 0 0 1 8 0v4" : "M8 11V7a4 4 0 0 1 7.5-2"}"/></svg>`;

function resultHTML(R, o) {
  if (R.empty) return `<div class="card"><p class="muted">Indique un montant à investir pour obtenir des propositions.</p></div>`;
  const buys = R.orders.filter(x => x.k === "A"), sells = R.orders.filter(x => x.k === "V");
  const head = !R.orders.length
    ? (o.budget < FEES.minBuy ? `Rien à passer : un ordre d'achat doit faire au moins ${eur(FEES.minBuy)}.` : "Rien à passer : ton portefeuille est déjà proche du résultat de la méthode.")
    : `${R.orders.length} ordre${R.orders.length > 1 ? "s" : ""} à passer`;
  const B = R.before, Af = R.after;
  const row = (l, f, x, y, better) => `<tr><th scope="row">${l}</th><td class="r num">${B ? f(x) : "–"}</td><td class="r num ${B && y != null && x != null && better(y, x) ? "good" : ""}">${f(y)}</td></tr>`;
  return `<div class="card">
    <div class="ordhead"><h3>${head}</h3>${R.orders.length ? `<span class="muted num">${eur(R.invested)} investis · ${eur2(R.fees)} de frais · ${eur(Math.max(0, R.left))} restent en cash</span>` : ""}</div>
    ${R.orders.length ? `<div class="tscroll"><table class="tb ords"><thead><tr><th>Sens</th><th>Titre</th><th class="r">Parts</th><th class="r">Cours</th><th class="r">Montant</th><th class="r">Frais</th></tr></thead><tbody>
      ${sells.concat(buys).map(x => `<tr><td><span class="side ${x.k === "V" ? "sell" : ""}">${x.k === "V" ? "Vente" : "Achat"}</span></td>
        <td><button class="link" data-open="${x.a.id}">${esc(short(x.a.name))}</button><small class="muted"> ${esc(x.a.ticker)}</small></td>
        <td class="r num">${x.n}</td><td class="r num">${num(PX(x.a), 2)}</td><td class="r num">${eur2(x.amt)}</td><td class="r num">${eur2(x.fee)}</td></tr>`).join("")}
      </tbody></table></div>
      <div class="actions"><button class="btn primary" id="done">J'ai passé ces ordres</button>
        <span class="hint">Le site les ajoute à ton historique, avec les prix que tu as vraiment obtenus.</span></div>` : ""}
    ${R.outside.length ? `<p class="hint">${R.outside.map(r => esc(short(r.a.name))).join(", ")} : pas assez d'historique pour être pris en compte, laissé tel quel.</p>` : ""}
  </div>

  <div class="duo">
    <div><h3>Avant et après</h3>
      <table class="tb ba"><thead><tr><th></th><th class="r">Aujourd'hui</th><th class="r">Après</th></tr></thead><tbody>
        ${row("Vraie diversification", v => v == null ? "–" : num(v, 1), B && B.bets, Af && Af.bets, (y, x) => y > x + 0.05)}
        ${row("Volatilité par an", v => pctAbs(v, 1), B && B.vol, Af && Af.vol, (y, x) => y < x - 0.002)}
        ${row("Part des États-Unis", v => pctAbs(v, 0), B && B.us, Af && Af.us, () => false)}
        ${row("Plus grosse ligne", v => pctAbs(v, 0), B && B.top && B.top[1], Af && Af.top && Af.top[1], (y, x) => y < x - 0.01)}
        ${row(`Une mauvaise année ${q("bad", true)}`, v => v == null ? "–" : pct(v, 0), B && B.bad, Af && Af.bad, (y, x) => y > x + 0.005)}
      </tbody></table></div>
    <div><h3>Carte du risque</h3>
      <div class="chart" style="height:230px"><canvas id="mapChart" role="img" aria-label="Portefeuilles possibles selon leur volatilité et leur vraie diversification"></canvas></div>
      <p class="hint">La courbe : les meilleurs portefeuilles possibles avec tes réglages, du plus calme au plus risqué.</p></div>
  </div>`;
}

function backtestHTML() {
  const bt = RISK && RISK.bt;
  if (!bt) return "";
  const first = DATA.weeks[Math.max(0, bt.start - 1)], y0 = new Date(first * 864e5).getUTCFullYear();
  const order = ["maxdiv", "rp", "minvar", "eq", "world", "past"];
  const ms = bt.methods.slice().sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
  return `<div class="bt">
    <h3>Est-ce que ces méthodes auraient marché ?</h3>
    <p class="hint">Rejoué de ${y0} à aujourd'hui sur les ETF du site : toutes les 4 semaines, chaque méthode refait son portefeuille avec les seules données connues à cette date (3 ans de cours), ${nf(bt.cap * 100, 0)} % au plus par ligne.</p>
    <div class="duo">
      <div class="tscroll"><table class="tb"><thead><tr><th>Méthode</th><th class="r">Par an</th><th class="r">Volatilité</th><th class="r">Pire baisse</th><th class="r">Sharpe ${q("sharpe", true)}</th></tr></thead><tbody>
        ${ms.map(m => `<tr class="${m.id === "maxdiv" ? "hl" : ""}"><th scope="row">${esc(m.label)}</th><td class="r num">${pct(m.stats.ann, 1)}</td><td class="r num">${pctAbs(m.stats.vol, 1)}</td>
          <td class="r num">${pct(m.stats.mdd, 0)}</td><td class="r num">${num(m.stats.sh, 2)}</td></tr>`).join("")}</tbody></table></div>
      <div class="chart" style="height:230px"><canvas id="btChart" role="img" aria-label="Valeur de 100 € placés selon chaque méthode"></canvas></div>
    </div>
    <p class="hint">Les ETF qui ont fermé entre-temps n'y sont pas, ce qui flatte un peu tous les résultats. Les performances passées ne disent pas ce qui arrivera.</p>
  </div>`;
}

function bindPlan(box, R, fr) {
  const re = () => { save(); renderPlan(box); };
  const b = box.querySelector("#budget");
  b.onchange = () => { const v = parseFloat(b.value.replace(/\s/g, "").replace(",", ".")); S.set.add = isFinite(v) && v >= 0 ? v : 0; re(); };
  b.onkeydown = e => { if (e.key === "Enter") b.blur(); };
  const ac = box.querySelector("#allCash"); if (ac) ac.onclick = () => { S.set.add = Math.floor(portfolio().cash); re(); };
  box.querySelectorAll("[data-m]").forEach(x => { x.onclick = () => { S.set.method = x.dataset.m; re(); }; });
  const sl = box.querySelector("#slider");
  if (sl) {
    sl.oninput = () => { box.querySelector("#sliderTxt").textContent = sliderText(fr, +sl.value); };
    sl.onchange = () => { const k = +sl.value; S.set.slider = k === fr.best ? null : k / (fr.pts.length - 1); re(); };
  }
  const sr = box.querySelector("#sliderReset"); if (sr) sr.onclick = () => { S.set.slider = null; re(); };
  box.querySelectorAll("[data-lock]").forEach(x => { x.onclick = () => {
    const id = x.dataset.lock, l = new Set(S.set.locks || []);
    l.has(id) ? l.delete(id) : l.add(id); S.set.locks = [...l]; re(); }; });
  const sells = box.querySelector("#sells"); if (sells) sells.onchange = e => { S.set.sells = e.target.checked; re(); };
  const more = box.querySelector("details.more"); more.ontoggle = () => { S.set.moreOpen = more.open; save(); };
  box.querySelector("#cap").onchange = e => { S.set.cap = +e.target.value; re(); };
  const mn = box.querySelector("#maxNew"); if (mn) mn.onchange = e => { S.set.maxNew = +e.target.value; re(); };
  box.querySelector("#stocks").onchange = e => { S.set.stocks = e.target.checked; re(); };
  bindCrit(box, () => renderPlan(box));
  if (S.set.method === "cible") bindTarget(box, () => renderPlan(box));
  box.querySelectorAll("[data-open]").forEach(x => { x.onclick = () => openDrawer(x.dataset.open); });
  const done = box.querySelector("#done");
  if (done) done.onclick = () => openOrdersDialog({orders: R.orders, deposit: 0});
  drawMap(R);
  drawBacktest();
}

function drawMap(R) {
  const cv = $("mapChart"); if (!cv || !R.full) { killChart("map"); return; }
  const sets = [];
  const fr = R.full.fr;
  if (fr) sets.push({label: "Meilleurs portefeuilles", data: fr.pts.map(p => ({x: p.vol * 100, y: p.bets})), showLine: true, borderColor: "#3b4759", backgroundColor: "#3b4759", pointRadius: 0, borderWidth: 2, borderDash: [5, 4]});
  if (fr) sets.push({label: "Diversification maximale", data: [{x: fr.pts[fr.best].vol * 100, y: fr.pts[fr.best].bets}], pointRadius: 5, pointStyle: "circle", borderColor: "#8b97a6", backgroundColor: "transparent", borderWidth: 1.5});
  if (R.before && R.before.vol != null) sets.push({label: "Aujourd'hui", data: [{x: R.before.vol * 100, y: R.before.bets}], pointRadius: 6, backgroundColor: SER[1], borderColor: SER[1]});
  if (R.after && R.after.vol != null) sets.push({label: "Après les ordres", data: [{x: R.after.vol * 100, y: R.after.bets}], pointRadius: 6, backgroundColor: SER[0], borderColor: SER[0]});
  killChart("map");
  charts.map = new Chart(cv, {type: "scatter", data: {datasets: sets},
    options: {responsive: true, maintainAspectRatio: false, animation: false,
      plugins: {legend: {position: "bottom"}, tooltip: {callbacks: {label: c => `${c.dataset.label} : volatilité ${num(c.parsed.x, 1)} %, ${num(c.parsed.y, 1)} paris`}}},
      scales: {x: {title: {display: true, text: "Volatilité par an"}, ticks: {maxTicksLimit: 6, callback: v => nf(v, 1) + " %"}},
        y: {title: {display: true, text: "Vraie diversification"}, ticks: {maxTicksLimit: 5, callback: v => nf(v, 1)}}}}});
}

function drawBacktest() {
  const cv = $("btChart"), bt = RISK && RISK.bt; if (!cv || !bt) return;
  const col = {maxdiv: SER[0], eq: SER[2], world: SER[1], past: GREY};
  const lab = {past: "Meilleur Sharpe passé"};
  lineChart("bt", cv, bt.methods.filter(m => col[m.id]).map(m => ({
    label: lab[m.id] || m.label, color: col[m.id], dash: m.id === "past",
    data: m.v.map((v, k) => ({x: weekMs(Math.min(T - 1, m.from - 1 + k)), y: v}))})), {fmt: v => num(v, 0) + " €"});
}

/* ---------- critères personnels ---------- */
function critChips(CR) {
  const c = CR.crit, out = [];
  c.rules.forEach((r, i) => { if (r.n) out.push([`r:${i}`, capLabel(r)]); });
  if (c.noTheme) out.push(["t:noTheme", "Sans ETF sectoriels ni thématiques"]);
  if (c.accOnly) out.push(["t:accOnly", "ETF capitalisants uniquement"]);
  if (c.terMax != null) out.push(["t:terMax", `Frais des ETF ${nf(c.terMax, 2)} % max`]);
  (c.excl || []).forEach(id => { const a = BY.get(id); if (a) out.push([`x:${id}`, `Sans ${short(a.name)}`]); });
  return out.map(([k, l]) => `<span class="cchip">${esc(l)}<button data-crm="${k}" aria-label="Retirer : ${esc(l)}">×</button></span>`).join("");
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
  return `${critChips(CR) || `<span class="muted">Aucun.</span>`} <button class="btn small" data-crit>${CR.active ? "Modifier" : "Ajouter"}</button>`;
}
function bindCrit(root, rerender) {
  root.querySelectorAll("[data-crm]").forEach(b => { b.onclick = () => { removeCrit(b.dataset.crm); rerender(); }; });
  root.querySelectorAll("[data-crit]").forEach(b => { b.onclick = () => openCritDialog(rerender); });
}
const CAPS = [[0, "aucun"], [0.1, "10 % au plus"], [0.2, "20 % au plus"], [0.3, "30 % au plus"], [0.4, "40 % au plus"], [0.5, "50 % au plus"]];
function openCritDialog(done) {
  const dlg = $("dialog"), c = S.set.crit;
  const draw = () => {
    dlg.innerHTML = `<h2>Mes critères</h2>
      <p class="sub">Tes règles personnelles, appliquées à toutes les propositions.</p>
      <h4>Pays et secteurs à éviter ou à limiter</h4>
      ${c.rules.map((r, i) => `<div class="rule" data-i="${i}">
        <span class="kind">${r.f === "countries" ? "Pays" : "Secteur"}</span>
        <select class="sel" data-k="n" aria-label="${r.f === "countries" ? "Pays" : "Secteur"}">${NAMES[r.f].map(n => `<option ${n === r.n ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
        <select class="sel" data-k="cap" aria-label="Limite">${CAPS.map(([v, l]) => `<option value="${v}" ${Math.abs((r.cap || 0) - v) < 1e-9 ? "selected" : ""}>${l}</option>`).join("")}</select>
        <button class="del" data-rm="${i}" aria-label="Retirer">×</button></div>`).join("")}
      <div class="actions"><button class="btn small" id="crAddC">Ajouter un pays</button><button class="btn small" id="crAddS">Ajouter un secteur</button></div>
      <p class="hint"><b>Aucun</b> écarte tout titre investi à plus de 3 % dans ce pays ou ce secteur : sans États-Unis, un ETF Monde n'est plus proposé.
        <b>Un plafond</b> écarte les titres qui dépassent cette part.</p>
      <h4>Types de titres</h4>
      <label class="chk"><input type="checkbox" id="crTheme" ${c.noTheme ? "checked" : ""}> Sans ETF sectoriels ni thématiques</label>
      <label class="chk"><input type="checkbox" id="crAcc" ${c.accOnly ? "checked" : ""}> ETF capitalisants uniquement</label>
      <label class="line">Frais annuels des ETF
        <select class="sel" id="crTer">${[[null, "sans limite"], [0.15, "0,15 % au plus"], [0.25, "0,25 % au plus"], [0.35, "0,35 % au plus"], [0.5, "0,50 % au plus"]].map(([v, l]) =>
          `<option value="${v == null ? "" : v}" ${c.terMax === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <h4>Titres à ne plus proposer</h4>
      <div id="crPick">${pickerHTML(null, "Chercher un titre à écarter…")}</div>
      <div class="cchips">${(c.excl || []).map(id => { const a = BY.get(id); return a ? `<span class="cchip">${esc(short(a.name))}<button data-xrm="${id}" aria-label="Proposer à nouveau">×</button></span>` : ""; }).join("")}</div>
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

/* ---------- ma cible ---------- */
function targetHTML(P) {
  const t = S.target, tot = t.reduce((s, x) => s + (+x.w || 0), 0);
  const famNow = new Map(); P.rows.forEach(r => famNow.set(r.a.fam, (famNow.get(r.a.fam) || 0) + r.w));
  return `<div class="fieldset tgt">
    <div class="lbl">Ma cible ${t.length ? `<span class="muted">total ${nf(tot, 0)} %${Math.abs(tot - 100) > 0.5 ? ", ramené à 100 %" : ""}</span>` : ""}</div>
    ${t.map((x, i) => { const a = BY.get(x.id); return `<div class="trow" data-i="${i}">${pickerHTML(a)}
      <span class="inl"><input class="fld num" type="number" min="0" max="100" step="5" value="${x.w}" aria-label="Poids cible"> %</span>
      <span class="num muted" title="Aujourd'hui">${a ? pctAbs(famNow.get(a.fam) || 0, 0) : ""}</span>
      <button class="del" data-trm="${i}" aria-label="Retirer">×</button></div>`; }).join("")}
    <div class="actions"><button class="btn small" id="tgAdd">Ajouter un titre</button>
      ${P.rows.length ? `<button class="btn small quiet" id="tgMine">Partir de mon portefeuille</button>` : ""}
      ${t.length ? `<button class="btn small quiet danger" id="tgClear">Vider</button>` : ""}</div>
  </div>`;
}
function bindTarget(root, rerender) {
  const re = () => { save(); rerender(); };
  root.querySelectorAll(".trow[data-i]").forEach(row => {
    const x = S.target[+row.dataset.i];
    bindPicker(row.querySelector(".pick"), a => { x.id = a.id; re(); });
    row.querySelector("input[type=number]").onchange = e => { x.w = Math.max(0, parseFloat(e.target.value) || 0); re(); };
  });
  root.querySelectorAll("[data-trm]").forEach(b => { b.onclick = () => { S.target.splice(+b.dataset.trm, 1); re(); }; });
  $("tgAdd").onclick = () => { S.target.push({id: "", w: S.target.length ? 10 : 100}); re(); const p = root.querySelectorAll(".trow .pick input"); if (p.length) p[p.length - 1].focus(); };
  const mine = $("tgMine"); if (mine) mine.onclick = () => { const P = portfolio(); S.target = P.rows.map(r => ({id: r.a.id, w: Math.round(r.w * 100)})); re(); };
  const clr = $("tgClear"); if (clr) clr.onclick = () => { S.target = []; re(); };
}
function addToTarget(id) {
  const a = BY.get(id); if (!a) return;
  if (!S.target.some(x => x.id === id)) S.target.push({id, w: S.target.length ? 10 : 100});
  S.set.method = "cible"; save(); toast("Ajouté à ma cible");
}
setMode("pf");

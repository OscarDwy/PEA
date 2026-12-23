"use strict";
/* ==========================================================================
   Page Portefeuille : réglages, répartition, options, lignes
   ========================================================================== */

const TXLAB = {A: "Achat", V: "Vente", D: "Versement"};
const UI = {view: "c", tab: "prop", now: false};                // vue de la répartition, onglet de droite, carte d'aujourd'hui ou proposée
let NOW = null, PROP = null;                                    // mesures d'aujourd'hui, proposition
const C_NOW = "#7a828d", C_OPT = "#4c8dff";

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
  S.demo = true; S.set.add = 3000; S.set.sells = true; save();
}

/* ---------- répartition : poids par pays, secteur, entreprise ou titre ---------- */
function split(st, view) {
  const m = new Map(), add = (n, v) => m.set(n, (m.get(n) || 0) + v);
  if (st) st.items.forEach(([a, val]) => {
    const w = val / st.tot;
    if (view === "l") return add(nick(a), w);
    if (view === "f") return a.top10.forEach(([n, x]) => add(FIRM.name(n), w * x));
    const rows = view === "s" ? a.sectors : a.countries, tot = rows.reduce((s, x) => s + x[1], 0);
    if (tot > 0.2) rows.forEach(([n, x]) => add(n === "Hong Kong" ? "Chine" : n || "Autres", w * x / tot));
    else if (view === "s") add("Autres", w);
    else ZK.forEach(z => { if (zoneMix(a)[z]) add(ZONES[z], w * zoneMix(a)[z]); });
  });
  return m;
}
/* lignes affichées : les plus grosses des deux portefeuilles, le reste réuni */
function bars(now, sel, view, max) {
  const A0 = split(now, view), B0 = sel ? split(sel, view) : null, top = n => Math.max(A0.get(n) || 0, B0 ? B0.get(n) || 0 : 0);
  let names = [...new Set([...A0.keys(), ...(B0 ? B0.keys() : [])])].filter(n => n !== "Autres" && top(n) >= 0.0005).sort((x, y) => (B0 ? B0.get(y) || 0 : A0.get(y)) - (B0 ? B0.get(x) || 0 : A0.get(x)) || top(y) - top(x));
  if (names.length > max) names = names.sort((x, y) => top(y) - top(x)).slice(0, max - (view === "f" ? 0 : 1)).sort((x, y) => ((B0 || A0).get(y) || 0) - ((B0 || A0).get(x) || 0));
  const rows = names.map(n => ({n, a: A0.get(n) || 0, b: B0 ? B0.get(n) || 0 : null})), rest = (M, k) => (M ? [...M.values()].reduce((s, x) => s + x, 0) : 0) - rows.reduce((s, r) => s + (r[k] || 0), 0);
  if (view !== "f") { const a = rest(A0, "a"), b = B0 ? rest(B0, "b") : null; if (Math.max(a, b || 0) > 0.004) rows.push({n: "Autres", a, b}); }
  return {rows};
}
const mix = (t, grey) => { const a = [38, 43, 50], b = grey ? [200, 206, 214] : [76, 141, 255]; return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join()})`; };
function paintMap(M, grey) {
  const el = $("world");
  if (!el.firstChild) el.innerHTML = `<svg viewBox="0 0 1000 ${MONDE.h - 26}" role="img" aria-label="Carte du monde"><path d="${MONDE.autres}"/>${Object.entries(MONDE.pays).map(([n, d]) => `<path data-n="${n}" d="${d}"><title></title></path>`).join("")}</svg>`;
  el.querySelectorAll("[data-n]").forEach(p => {
    const v = M.get(p.dataset.n) || 0;
    p.style.fill = v < 0.002 ? "" : mix(0.18 + 0.82 * Math.min(1, Math.sqrt(v / 0.5)), grey); p.firstChild.textContent = `${p.dataset.n} ${pctAbs(v, 1)}`;
  });
}

/* ---------- la page ---------- */
function renderPf() {
  if (!S.tx.length && !S.started) loadDemo();
  $("pf").innerHTML = `<div class="wrap">
    <div class="hero"><div><h1 class="num" id="tot"></h1><p id="gain" class="num"></p></div>
      ${S.demo ? `<div class="demo"><span class="tagx">Exemple</span><button class="btn primary" id="mine">Saisir mon PEA</button></div>` : ""}</div>
    <section class="box setbar" id="setbar" aria-label="Réglages"></section>
    <div class="board">
      <section class="box"><div class="boxh"><div class="seg2" id="mapTabs"></div><div class="key" id="key"></div></div>
        <div id="world"></div><div id="bars"></div><div class="evo" id="evo" hidden></div></section>
      <section class="box"><div class="boxh"><div class="seg2" id="sideTabs"></div></div><div id="side"></div></section>
    </div>
    <p class="small">Simulateur, pas un conseil en investissement. Données gardées dans ton navigateur.</p>
  </div>`;
  if ($("mine")) $("mine").onclick = () => { S.tx = []; S.demo = false; S.started = true; S.set.locks = []; S.set.sells = false; UI.tab = "lines"; save(); renderPf(); const i = document.querySelector("#side .pick input"); if (i) i.focus(); };
  paintSet(); refresh();
}
RENDER.pf = renderPf;

/* tout recalculer (lignes ou réglages modifiés) */
function refresh() {
  const P = portfolio();
  NOW = measure(new Map(P.rows.map(r => [r.a.id, r.value])));
  PROP = propose(P, S.set);
  paint(); paintSide();
}
const segHTML = (id, items, cur, lab) => `<div class="seg2" id="${id}" role="group" aria-label="${lab}">${items.map(([v, l]) => `<button data-v="${v}" aria-pressed="${String(v) === String(cur)}">${l}</button>`).join("")}</div>`;
const bindSeg = (id, f) => $(id).querySelectorAll("button").forEach(b => { b.onclick = () => f(b.dataset.v); });
const numOf = s => { const v = parseFloat(String(s).replace(/[\s\u202f\u00a0]/g, "").replace(",", ".")); return isFinite(v) && v > 0 ? v : 0; };

/* ---------- réglages ---------- */
function paintSet() {
  const p = S.set.prof, near = (v, l) => l.reduce((b, x) => Math.abs(x - v * 100) < Math.abs(b - v * 100) ? x : b);
  const f = (l, h) => `<div class="f"><span>${l}</span>${h}</div>`;
  $("setbar").innerHTML = f("À investir", `<label class="money"><input id="budget" inputmode="numeric" class="num" aria-label="Montant à investir" value="${S.set.add ? nf(S.set.add, 0) : ""}" placeholder="0">€</label>`)
    + f("Perte max en krach", segHTML("sDD", [10, 15, 20, 25, 30].map(v => [v, `-${v}\u00a0%`]), near(p.dd, [10, 15, 20, 25, 30]), "Perte maximale acceptée"))
    + f("États-Unis, part des actions", segHTML("sUS", [0, 20, 30, 40, 60].map(v => [v, `${v}\u00a0%`]), near(p.us, [0, 20, 30, 40, 60]), "Part des États-Unis dans les actions"))
    + f("Ventes", segHTML("sV", [[0, "Non"], [1, "Oui"]], S.set.sells ? 1 : 0, "Ventes autorisées"))
    + f("Convictions", `<button class="money as" id="convs">${p.conv.length ? p.conv.map(c => BY.get(c.id)).filter(Boolean).map(a => esc(nick(a))).join(", ") : "Ajouter"}</button>`);
  const up = g => { g(); save(); paintSet(); refresh(); }, b = $("budget");
  b.onchange = () => up(() => { S.set.add = Math.round(numOf(b.value)); }); b.onkeydown = e => { if (e.key === "Enter") b.blur(); };
  bindSeg("sDD", v => up(() => { p.dd = v / 100; })); bindSeg("sUS", v => up(() => { p.us = v / 100; }));
  bindSeg("sV", v => up(() => { S.set.sells = v === "1"; }));
  $("convs").onclick = openConv;
}
function addConv(id) {
  const c = S.set.prof.conv;
  if (!c.some(x => x.id === id)) { if (c.length >= 3) return toast("3 convictions maximum"); c.push({id, w: 0.1}); }
  save(); toast("Ajouté aux convictions");
}
function openConv() {
  const dlg = $("dialog"), c = S.set.prof.conv;
  const draw = () => {
    dlg.innerHTML = `<h2>Convictions</h2><p class="sub">Titres à avoir dans la proposition, 3 maximum</p>
      ${c.map((x, i) => { const a = BY.get(x.id); return a ? `<div class="conv"><span>${esc(nick(a))} <small>${esc(a.ticker)}</small></span>${segHTML("cw" + i, [5, 10, 15, 20].map(w => [w, w + "\u00a0%"]), Math.round(x.w * 100), "Poids")}<button class="ic" data-cx="${i}" aria-label="Retirer">×</button></div>` : ""; }).join("")}
      ${c.length < 3 ? pickerHTML(null, "Action ou ETF") : ""}<div class="foot"><button class="btn primary" id="cOk">Fermer</button></div>`;
    c.forEach((x, i) => { if ($("cw" + i)) bindSeg("cw" + i, v => { x.w = v / 100; save(); draw(); }); });
    dlg.querySelectorAll("[data-cx]").forEach(b => { b.onclick = () => { c.splice(+b.dataset.cx, 1); save(); draw(); }; });
    const pk = dlg.querySelector(".pick"); if (pk) bindPicker(pk, a => { if (!c.some(x => x.id === a.id)) c.push({id: a.id, w: 0.1}); save(); draw(); }, a => a.pea !== false && !isCash(a));
    $("cOk").onclick = closeAll;
  };
  draw(); show("dialog", () => { if (MODE === "pf") { paintSet(); refresh(); } });
}

/* ---------- valeur et répartition ---------- */
const proposal = () => PROP && PROP.orders.length ? PROP : null;
function paint() {
  const P = portfolio(), o = proposal(), rp = realPerf(P);
  $("tot").textContent = eur(P.total + P.cash);
  $("gain").innerHTML = P.rows.length ? `<span class="${cls(Math.round(P.pnl))}">${sgn(P.pnl, eur)}${rp && rp.twr != null ? ` (${pct(rp.twr, 1)})` : ""}</span>${P.cash >= 1 ? ` <span class="muted">${eur(P.cash)} de liquidités</span>` : ""}` : `<span class="muted">Aucune ligne</span>`;
  $("mapTabs").innerHTML = [["c", "Pays"], ["s", "Secteurs"], ["f", "Entreprises"], ["l", "Titres"], ["t", "Évolution"]].map(([k, l]) => `<button data-v="${k}" aria-pressed="${UI.view === k}">${l}</button>`).join("");
  bindSeg("mapTabs", v => { UI.view = v; paint(); });
  const evo = UI.view === "t"; $("world").hidden = UI.view !== "c"; $("bars").hidden = evo; $("evo").hidden = !evo;
  const sw = (c, l) => `<i style="background:${c}"></i>${l}`, two = NOW && o, seeNow = two ? UI.now : !o;
  $("key").innerHTML = evo ? "" : two ? (UI.view === "c" ? segHTML("kSeg", [[1, sw(C_NOW, "Aujourd'hui")], [0, sw(C_OPT, "Proposé")]], UI.now ? 1 : 0, "Portefeuille affiché sur la carte") : `<span>${sw(C_NOW, "Aujourd'hui")}</span><span>${sw(C_OPT, "Proposé")}</span>`) : o ? `<span>${sw(C_OPT, "Proposé")}</span>` : "";
  if ($("kSeg")) bindSeg("kSeg", v => { UI.now = v === "1"; paint(); });
  if (evo) return paintEvo(P, rp);
  const {rows} = bars(NOW, o && o.st, UI.view, UI.view === "c" ? 10 : 12), max = Math.max(0.01, ...rows.map(r => Math.max(r.a, r.b || 0)));
  if (UI.view === "c") paintMap(split(seeNow ? NOW : o.st, "c"), two && seeNow);
  const d = UI.view === "f" ? 1 : 0, f = v => v > 0 && v < 0.005 && !d ? "<\u00a01\u00a0%" : v ? pctAbs(v, d) : "–", w = v => v ? Math.max(0.8, v / max * 100).toFixed(1) : 0;
  $("bars").className = `br ${UI.view === "c" ? "c2" : ""}`;
  $("bars").innerHTML = rows.map(r => `<div class="b"><span class="n" title="${esc(r.n)}">${esc(r.n)}</span><span class="t">${r.b == null ? `<i style="width:${w(r.a)}%;background:${C_OPT}"></i>` : `${NOW ? `<i style="width:${w(r.a)}%;background:${C_NOW}"></i>` : ""}<i style="width:${w(r.b)}%;background:${C_OPT}"></i>`}</span>
    ${r.b != null && NOW ? `<span class="v o num">${f(r.a)}</span>` : ""}<span class="v num">${f(r.b == null ? r.a : r.b)}</span></div>`).join("") || `<p class="void">Aucune ligne</p>`;
}
function paintEvo(P, rp) {
  if (!rp || rp.pts.length < 2) { killChart("rp"); $("evo").innerHTML = `<p class="void">Disponible après une semaine</p>`; return; }
  $("evo").innerHTML = `<canvas id="evoChart"></canvas>`;
  lineChart("rp", $("evoChart"), [
    {label: "Valeur", data: rp.pts.map(p => ({x: p.x, y: p.v})), color: C_OPT},
    {label: P.hasDep ? "Versé" : "Investi", data: rp.pts.map(p => ({x: p.x, y: p.dep})), color: C_NOW, dash: true, stepped: true}], {fmt: eur2, unit: " €"});
}

/* ---------- panneau de droite ---------- */
function paintSide() {
  $("sideTabs").innerHTML = [["prop", "Proposition"], ["lines", "Mes lignes"]].map(([k, l]) => `<button data-v="${k}" aria-pressed="${UI.tab === k}">${l}</button>`).join("");
  bindSeg("sideTabs", v => { UI.tab = v; paintSide(); });
  (UI.tab === "prop" ? sideProp : sideLines)($("side"));
}
function sideProp(el) {
  const o = PROP, C = checks(S.set.prof), cell = (s, f) => s ? f(s) : "–", miss = o ? C.filter(c => !c.ok(o.st)) : [];
  const mark = ok => `<span class="mk ${ok ? "y" : "n"}" title="${ok ? "Respecté" : "Pas respecté"}">${ok ? "✓" : "✕"}<span class="sr"> ${ok ? "respecté" : "pas respecté"}</span></span>`;
  const Z = ["us", "eu", "jp", "em", "ot", "cash"].filter(z => z !== "ot" || [NOW, o && o.st].some(s => s && s.z.ot > 0.015)).map(z => [ZONES[z], s => pctAbs(s.z[z], 0)]);
  const R = [["Volatilité", s => pctAbs(s.vol, 1), "Ampleur des variations sur un an"], ["Paris indépendants", s => num(s.bets, 1), "Lignes vraiment différentes les unes des autres"], ["Frais des ETF", s => terF(s.ter)]];
  const plain = ([l, f, tip]) => `<tr><th ${tip ? `title="${tip}"` : ""}>${l}</th><td>${cell(NOW, f)}</td><td class="p">${cell(o && o.st, f)}</td><td></td></tr>`;
  el.innerHTML = `<table class="cmp num"><thead><tr><th></th><th>Aujourd'hui</th><th class="p">Proposé</th><th>Réglage</th></tr></thead>
    <tbody>${C.map(c => `<tr class="ck"><th title="${c.tip}">${esc(c.l)}</th><td>${cell(NOW, c.v)}</td><td class="p">${cell(o && o.st, c.v)}</td><td>${c.want}${o ? mark(c.ok(o.st)) : ""}</td></tr>`).join("")}</tbody>
    <tbody>${Z.map(plain).join("")}</tbody><tbody>${R.map(plain).join("")}</tbody></table>
    ${miss.length ? `<div class="miss"><span>${miss.length > 1 ? `${miss.length} réglages non atteints` : "1 réglage non atteint"}</span>${!S.set.sells && NOW ? `<button class="btn" id="allow">Autoriser les ventes</button>` : S.set.locks.length ? `<span class="muted">lignes verrouillées</span>` : S.set.add < 1000 && !NOW ? `<span class="muted">montant trop faible</span>` : ""}</div>` : ""}
    <div id="ords">${ordersHTML(o)}</div>`;
  el.querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openDrawer(b.dataset.open); });
  if ($("allow")) $("allow").onclick = () => { S.set.sells = true; save(); paintSet(); refresh(); };
  if ($("done")) $("done").onclick = () => openOrdersDialog({orders: PROP.orders, deposit: portfolio().hasDep ? S.set.add : 0});
}
function ordersHTML(o) {
  if (!o) return "";
  if (!o.orders.length) return `<h2>Ordres</h2><p class="void">Aucun ordre</p>`;
  return `<h2>Ordres</h2><table class="ot num"><tbody>${o.orders.map(x => `<tr><td><span class="sd ${x.k === "V" ? "s" : ""}">${TXLAB[x.k]}</span></td><td class="nm"><button class="link" data-open="${x.a.id}">${esc(nick(x.a))}</button> <small>${esc(x.a.ticker)}</small></td><td>${num(x.n, x.n % 1 ? 2 : 0)} × ${nf(PX(x.a), 2)}</td><td>${eur(x.amt)}</td></tr>`).join("")}</tbody></table>
    <div class="otf"><span>Courtage <b class="num">${eur2(o.fees)}</b></span><span>Reste <b class="num">${eur(o.left)}</b></span>${S.demo ? "" : `<button class="btn" id="done">Ordres passés</button>`}</div>`;
}

const lockSVG = on => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="${on ? "M8 11V7a4 4 0 0 1 8 0v4" : "M8 11V7a4 4 0 0 1 7.5-2"}"/></svg>`;
let _add = {id: null, q: "", p: ""};                            // ligne en cours de saisie
function sideLines(el) {
  const P = portfolio(), locks = new Set(S.set.locks);
  el.innerHTML = `${P.rows.length ? `<table class="lt num"><thead><tr><th>Titre</th><th>Parts</th><th>PRU</th><th>Valeur</th><th></th></tr></thead><tbody>${P.rows.map(r => { const nm = esc(nick(r.a)), on = locks.has(r.a.id); return `<tr class="ln">
      <td class="nm"><button class="link" data-open="${r.a.id}">${nm}</button><small>${esc(r.a.ticker)}</small></td>
      <td><input class="num" inputmode="decimal" data-q="${r.a.id}" value="${num(r.q, r.q % 1 ? 2 : 0)}" aria-label="Parts de ${nm}"></td>
      <td>${nf(r.pru, 2)}<small>${nf(r.px, 2)}</small></td><td>${eur(r.value)}<small class="${cls(Math.round(r.pnl))}">${sgn(r.pnl, eur)}</small></td>
      <td class="ac"><button class="ic ${on ? "on" : ""}" data-lock="${r.a.id}" aria-pressed="${on}" aria-label="Ne pas vendre ${nm}" title="Ne pas vendre">${lockSVG(on)}</button><button class="ic" data-del="${r.a.id}" aria-label="Retirer ${nm}" title="Retirer">×</button></td></tr>`; }).join("")}</tbody></table>` : ""}
    <h2>Ajouter</h2><div class="addf">${pickerHTML(_add.id ? BY.get(_add.id) : null, "Nom, code ou ISIN")}<input id="aQ" class="num" inputmode="decimal" placeholder="Parts" aria-label="Parts" value="${_add.q}"><input id="aP" class="num" inputmode="decimal" placeholder="Prix d'achat" aria-label="Prix d'achat" value="${_add.p}"><button class="btn primary" id="aOk">Ajouter</button></div>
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
    S.tx.push(...add); S.set.add = 0; S.started = true; save(); closeAll(); RENDER[MODE](); toast("Enregistré");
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
        S = normalize({v: 2, favs: o.favs || [], tx: o.tx, sc: o.sc, set: o.set, target: o.target, started: true});
        favs.clear(); S.favs.forEach(x => favs.add(x));
        save(); RENDER[MODE](); toast("Portefeuille importé");
      } catch (e) { toast("Ce fichier n'est pas une sauvegarde du site"); }
    };
    rd.readAsText(f);
  };
  inp.click();
}

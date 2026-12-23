"use strict";
/* ==========================================================================
   Page Ma vision : un avis par marché, le portefeuille qui en découle, les ordres
   S.vis = {v: {marché: -2..2}, add: [titres ajoutés], from: "pea" | "neutre", sell}
   ========================================================================== */

const MARKS = ["− −", "−", "=", "+", "+ +"], SAY = ["très négatif", "négatif", "neutre", "positif", "très positif"];

function renderVis() {
  $("vis").innerHTML = `<div class="wrap">${demoBar()}
    <section class="setbar" id="vset" aria-label="Réglages"></section>
    <div class="board vis"><section class="box" id="grid"></section><div class="res"><section class="box" id="cmp"></section><section class="box" id="todo"></section></div></div>${LEGAL}
    <div class="mbar"><span id="mTxt"></span><button class="btn primary" id="mGo">Voir le résultat</button></div></div>`;
  $("mGo").onclick = () => $("cmp").scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  bindDemo(); paintVset(); paintGrid(); paintRes();
}
RENDER.vis = renderVis;

function paintVset() {
  const v = S.vis, f = (l, h) => `<div class="f"><span>${l}</span>${h}</div>`, has = portfolio().rows.length > 0;
  $("vset").innerHTML = f("À investir", `<label class="money"><input id="budget" inputmode="numeric" class="num" aria-label="Montant à investir" value="${S.set.add ? nf(S.set.add, 0) : ""}" placeholder="0">€</label>`)
    + (has ? f("Point de départ", segHTML("vFrom", [["pea", "Mon PEA"], ["neutre", "Neutre"]], v.from, "Point de départ")) + f("Vendre des lignes", segHTML("vSell", [[0, "Non"], [1, "Oui"]], v.sell ? 1 : 0, "Vendre des lignes")) : "");
  const b = $("budget"); b.onchange = () => { S.set.add = Math.round(numOf(b.value)); save(); paintVset(); paintRes(); }; b.onkeydown = e => { if (e.key === "Enter") b.blur(); };
  if (has) { bindSeg("vFrom", x => { v.from = x; save(); paintVset(); paintRes(); }); bindSeg("vSell", x => { v.sell = x === "1"; save(); paintVset(); paintRes(); }); }
}

/* ---------- la grille d'avis ---------- */
function paintGrid() {
  const v = S.vis, row = (k, n, own) => { const cur = v.v[k] || 0, a = !ZONES[k] && BY.get(k); return `<div class="vr"><span class="vn">${esc(n)}${own ? ` <button class="ic" data-rm="${k}" aria-label="Retirer ${esc(n)}">×</button>` : ""}</span>
    <div class="vc" role="group" aria-label="${esc(n)}">${MARKS.map((m, i) => k === "act" && i > 2 ? `<span></span>` : `<button data-k="${k}" data-v="${i - 2}" class="${cur === i - 2 ? "on v" + i : ""}" aria-pressed="${cur === i - 2}" aria-label="${esc(n)} : ${SAY[i]}">${m}</button>`).join("")}</div></div>`; };
  const n = Object.values(v.v).filter(Boolean).length;
  $("grid").innerHTML = `<div class="boxh"><h2>Ma vision</h2>${n ? `<button class="link" id="vReset">Tout remettre à neutre</button>` : ""}</div>
    ${GRID.map(([t, l]) => `<h3>${t}</h3>${l.map(([k, x]) => row(k, x)).join("")}`).join("")}
    <h3>Mes ajouts</h3>${v.add.filter(k => BY.get(k)).map(k => row(k, nick(BY.get(k)), true)).join("")}${v.add.length < 6 ? pickerHTML(null, "Une action, un pays, un secteur") : ""}
    <h3>Risque</h3>${row("act", "Actions")}`;
  $("grid").querySelectorAll("[data-k]").forEach(b => { b.onclick = () => { const x = +b.dataset.v; if (x) v.v[b.dataset.k] = x; else delete v.v[b.dataset.k]; save(); const y = [b.dataset.k, b.dataset.v]; paintGrid(); paintRes(); const f = $("grid").querySelector(`[data-k="${y[0]}"][data-v="${y[1]}"]`); if (f) f.focus({preventScroll: true}); }; });
  $("grid").querySelectorAll("[data-rm]").forEach(b => { b.onclick = () => { v.add = v.add.filter(k => k !== b.dataset.rm); delete v.v[b.dataset.rm]; save(); paintGrid(); paintRes(); }; });
  if ($("vReset")) $("vReset").onclick = () => { const was = Object.assign({}, v.v); v.v = {}; save(); paintGrid(); paintRes(); undo("Avis effacés", () => { v.v = was; save(); paintGrid(); paintRes(); }); };
  const pk = $("grid").querySelector(".pick"); if (pk) bindPicker(pk, a => { addVision(a.id); paintGrid(); paintRes(); }, a => a.pea !== false && a.cat !== "Levier / short" && !isCash(a));
}
/* un titre rejoint la grille avec un avis positif */
function addVision(id) {
  const v = S.vis, inGrid = GRID.some(g => g[1].some(x => x[0] === id));
  if (!inGrid && !v.add.includes(id)) { if (v.add.length >= 6) return toast("6 ajouts maximum"); v.add.push(id); }
  if (!v.v[id]) v.v[id] = 1;
  save();
}

/* ---------- le résultat ---------- */
function paintRes() {
  const P = portfolio(), o = proposeVision(P, S.set, S.vis), now = measure(new Map(P.rows.map(x => [x.a.id, x.value])));
  paintCmp(now, o && o.st, o); paintTodo(P, o);
  $("mTxt").innerHTML = o && o.reach != null && now ? `Vision atteinte<b class="num">${pctAbs(o.reach, 0)}</b>` : o && o.orders ? `${o.orders.length} ordre${o.orders.length > 1 ? "s" : ""}` : "";
}
function paintCmp(now, st, o) {
  const lines = s => { const m = new Map(); if (s) s.items.forEach(([a, v]) => m.set(nick(a), (m.get(nick(a)) || 0) + v / s.tot)); return m; };
  const maps = UI.cmp === "l" ? [lines(now), lines(st)] : [split(now, UI.cmp), split(st, UI.cmp)], rows = topRows(maps, 12, UI.cmp !== "l"), max = Math.max(0.01, ...rows.flatMap(x => x.v));
  const side = (v, k) => `<span class="c ${k}"><span class="t"><i style="width:${barW(v, max)}%"></i></span><b class="num">${share(v, 0)}</b></span>`, sell = S.vis.sell || !now;
  $("cmp").innerHTML = `<div class="boxh"><h2>Résultat</h2>${segHTML("cSeg", [["z", "Zones"], ["s", "Secteurs"], ["l", "Lignes"]], UI.cmp, "Répartition par")}</div>
    ${o && o.reach != null && now ? `<div class="rch"><div><span>Vision atteinte</span><b class="num">${pctAbs(o.reach, 0)}</b></div><div class="rt"><i style="width:${(o.reach * 100).toFixed(0)}%"></i></div>${!sell && o.reach < 0.9 ? `<small>${o.need && o.need < 150000 ? `100 % en investissant ${eur(Math.ceil(Math.max(o.need, S.set.add) / 100) * 100)}, ou avec des ventes` : "100 % seulement avec des ventes"}</small>` : ""}</div>` : ""}
    <div class="cr head"><span class="n"></span><span class="c a"><strong>Aujourd'hui</strong><em class="num">${now ? eur(now.tot) : "–"}</em></span><span class="c z"><strong>Après</strong><em class="num">${st ? eur(st.tot) : "–"}</em></span></div>
    ${rows.map(x => `<div class="cr"><span class="n">${esc(x.n)}</span>${side(x.v[0], "a")}${side(x.v[1], "z")}</div>`).join("")}
    <div class="cgap"></div>${KPI.map(([l, f, tip]) => `<div class="cr k"><span class="n" title="${tip}">${l}</span><span class="c a"><b class="num">${now ? f(now) : "–"}</b></span><span class="c z"><b class="num">${st ? f(st) : "–"}</b></span></div>`).join("")}`;
  bindSeg("cSeg", v => { UI.cmp = v; paintCmp(now, st, o); });
}
function paintTodo(P, o) {
  const el = $("todo"), msg = (t, h) => { el.innerHTML = `<h2>À faire</h2><p class="void">${t}</p>${h || ""}`; };
  if (!o) { msg("Remplis ton PEA ou un montant à investir", `<button class="btn" id="toFill">Remplir mon PEA</button>`); $("toFill").onclick = openFill; return; }
  if (o.small) return msg(`Achat minimum : ${eur(FEES.minBuy)}`);
  if (!o.orders.length) return msg(o.reach >= 0.9 ? "Rien, ton PEA correspond déjà" : S.set.add ? "Rien à passer" : "Montant à investir, ou ventes à autoriser");
  const grp = (k, t) => { const l = o.orders.filter(x => x.k === k); return l.length ? `<h3><span>${t}</span><span class="num">${eur(l.reduce((s, x) => s + x.amt, 0))}</span></h3>${l.map(x => `<div class="od"><div><button class="link" data-open="${x.a.id}">${esc(nick(x.a))}</button><small>${esc(x.a.ticker)}${isCash(x.a) && x.a.perf.Y1 != null ? `, ${pct(x.a.perf.Y1, 1)} sur 1 an` : ""}</small></div><span class="num">${num(x.n, x.n % 1 ? 2 : 0)} part${x.n >= 2 ? "s" : ""}</span><b class="num">${eur(x.amt)}</b></div>`).join("")}` : ""; };
  el.innerHTML = `<h2>À faire</h2>${grp("V", "Vendre")}${grp("A", "Acheter")}
    <dl class="tf"><div><dt>Courtage</dt><dd class="num">${eur2(o.fees)}</dd></div><div><dt>Non investi</dt><dd class="num">${eur(o.left)}</dd></div></dl>
    ${S.demo ? "" : `<button class="btn primary big" id="done">C'est fait</button>`}`;
  el.querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openDrawer(b.dataset.open); });
  if ($("done")) $("done").onclick = () => openOrdersDialog({orders: o.orders, deposit: P.hasDep ? S.set.add : 0});
}

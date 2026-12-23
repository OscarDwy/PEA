"use strict";
const TXLAB = {A: "Achat", V: "Vente", D: "Versement"};
const UI = {view: "c", tab: "opt", opt: null, prof: false};      // vue de la carte, onglet, option choisie, profil ouvert
let NOW = null, OPTS = [], SAME = false;                        // mesures d'aujourd'hui, options, « Plus dynamique » identique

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

/* ---------- la carte : rectangles proportionnels, les plus carrés possible ---------- */
function squarify(items, x, y, w, h) {
  const out = [], tot = items.reduce((s, i) => s + i.v, 0);
  if (!tot || w <= 0 || h <= 0) return out;
  let list = items.slice().sort((a, b) => b.v - a.v).map(i => ({i, a: i.v / tot * w * h}));
  const worst = (row, side) => { const s = row.reduce((t, r) => t + r.a, 0), k = row.map(r => r.a); return Math.max(side * side * Math.max(...k) / (s * s), s * s / (side * side * Math.min(...k))); };
  while (list.length) {
    const side = Math.min(w, h); let k = 1;
    while (k < list.length && worst(list.slice(0, k + 1), side) <= worst(list.slice(0, k), side)) k++;
    const row = list.slice(0, k), th = row.reduce((t, r) => t + r.a, 0) / side; let p = 0;
    row.forEach(r => { const len = r.a / th; out.push(w >= h ? {i: r.i, x, y: y + p, w: th, h: len} : {i: r.i, x: x + p, y, w: len, h: th}); p += len; });
    if (w >= h) { x += th; w -= th; } else { y += th; h -= th; }
    list = list.slice(k);
  }
  return out;
}
const SECT = {"Technologie": ["#3a5fd9", "#fff"], "Finance": ["#f0c04a", "#1a1608"], "Consommation": ["#cc4a30", "#fff"], "Industrie": ["#1d7d5e", "#fff"], "Santé": ["#e59bb0", "#241016"], "Communication": ["#7a5aa8", "#fff"],
  "Énergie et matériaux": ["#8f5a2b", "#fff"], "Immobilier et réseaux": ["#6fb6c4", "#0c1c20"], "Monétaire": ["#c9ccc4", "#1a1c1b"], "Autres": ["#5b645f", "#fff"]};
const SECT_OF = {"Conso. cyclique": "Consommation", "Conso. de base": "Consommation", "Énergie": "Énergie et matériaux", "Matériaux": "Énergie et matériaux", "Services publics": "Immobilier et réseaux", "Immobilier": "Immobilier et réseaux", "Télécoms": "Communication"};
const mainZone = a => { const z = zoneMix(a), k = ZK.slice().sort((x, y) => z[y] - z[x])[0]; return z[k] >= 0.8 ? k : null; };
const hue = a => { const k = mainZone(a); return k ? ZONES[k] : {c: "#8b948e", t: "#111413"}; };

const restName = z => ({eu: "Autres Europe", em: "Autres émergents"})[z] || "Autres pays";
/* cases de la carte pour une vue : {name, v, c, t, z} */
function mapItems(st, view, narrow) {
  const m = new Map(), add = (n, v, x) => { const o = m.get(n) || Object.assign({name: n, v: 0}, x); o.v += v; m.set(n, o); };
  st.items.forEach(([a, val]) => {
    const w = val / st.tot;
    if (view === "l") return add(short(a.name), w, {c: hue(a).c, t: hue(a).t});
    if (view === "f") return a.top10.forEach(([n, x]) => { const f = FIRM.name(n), z = ZONES[a.k === "act" ? mainZone(a) || "eu" : FIRM.zone(f)]; add(f, w * x, {c: z.c, t: z.t}); });
    const rows = view === "s" ? a.sectors : a.countries, tot = rows.reduce((s, x) => s + x[1], 0);
    if (!(tot > 0.2)) return view === "s" ? add("Autres", w, {c: SECT.Autres[0], t: SECT.Autres[1]}) : ZK.forEach(z => { if (zoneMix(a)[z]) add(ZONES[z].name, w * zoneMix(a)[z], {c: ZONES[z].c, t: ZONES[z].t, z}); });
    rows.forEach(([n, x]) => {
      if (view === "s") { const s = SECT_OF[n] || (SECT[n] ? n : "Autres"); add(s, w * x / tot, {c: SECT[s][0], t: SECT[s][1]}); }
      else { const z = zoneOf(n); add(n, w * x / tot, {c: ZONES[z].c, t: ZONES[z].t, z}); }
    });
  });
  let items = [...m.values()].filter(i => i.v > 0.0005);
  if (view === "f") return items.sort((a, b) => b.v - a.v).slice(0, narrow ? 10 : 16);
  if (view === "c") ZK.forEach(z => {                           // les petits pays d'une zone sont réunis
    const small = items.filter(i => i.z === z && (i.v < (narrow ? 0.026 : 0.0105) || i.name === "Autres")); if (small.length < 2) return;
    items = items.filter(i => !small.includes(i)).concat([{name: restName(z), v: small.reduce((s, i) => s + i.v, 0), c: ZONES[z].c, t: ZONES[z].t, z}]);
  });
  return items;
}
const _tiles = new Map();
function drawMap(st) {
  const box = $("map"), W = box.clientWidth, H = box.clientHeight, view = UI.view, seen = new Set();
  box.querySelectorAll(".void").forEach(x => x.remove());
  if (!st) { _tiles.forEach(e => e.remove()); _tiles.clear(); box.insertAdjacentHTML("beforeend", `<div class="void">Ajoute ta première ligne dans « Mes lignes » : ta carte apparaîtra ici.</div>`); return []; }
  let items = mapItems(st, view, W < 500), rects = [];
  const word = n => Math.max(...n.split(/[ -]/).map(x => x.length)) + 0.6, fits = r => word(r.i.name) * 12 * 0.56 <= r.w - 3 - 2 * (r.w < 93 ? 6 : 10) && r.h > 27;
  const lay = () => { rects = []; if (view === "c") squarify(ZK.map(z => ({v: items.filter(i => i.z === z).reduce((s, i) => s + i.v, 0), list: items.filter(i => i.z === z)})).filter(g => g.v > 0), 0, 0, W, H)
    .forEach(g => { rects = rects.concat(squarify(g.i.list, g.x, g.y, g.w, g.h)); });
  else rects = squarify(items, 0, 0, W, H); };
  lay();
  if (view === "c") for (let k = 0; k < 6; k++) {               // un pays trop petit pour son nom rejoint les « autres » de sa zone
    const r = rects.filter(x => !fits(x) && !/^Autres/.test(x.i.name)).sort((a, b) => a.i.v - b.i.v)[0]; if (!r) break;
    const z = r.i.z, name = restName(z), mates = items.filter(i => i.z === z && i !== r.i), o = mates.find(i => i.name === name) || mates.sort((a, b) => a.v - b.v)[0]; if (!o) break;
    items = items.filter(i => i !== r.i && i !== o).concat([{name: mates.length > 1 ? name : z === "ot" ? "Autres pays" : ZONES[z].name, v: o.v + r.i.v, c: o.c, t: o.t, z}]); lay();
  }
  if (view === "f") while (items.length > 5 && !rects.every(fits)) { items = items.slice(0, -1); lay(); }
  rects.forEach(r => {
    const {name, v, c, t} = r.i, w = Math.max(0, r.w - 3), h = Math.max(0, r.h - 3), pad = w < 90 ? 6 : 10, room = w - 2 * pad;
    const txt = !fits(r) && /^Autres/.test(name) ? "Autres" : name, lines = f => { let n = 1, x = 0; txt.split(/ |(?<=-)/).forEach(t => { const l = t.length * f * 0.56; if (x && x + l > room) { n++; x = 0; } x += l + f * 0.3; }); return n; };
    let fs = 20; while (fs > 11 && (word(txt) * fs * 0.56 > room || lines(fs) * fs * 1.15 > Math.max(h * 0.5, 24))) fs--;
    const nh = lines(fs) * fs * 1.15, okN = word(txt) * fs * 0.52 <= room && nh + 8 <= h, free = h - nh - 20, big = Math.min(76, room / 2.7, h / 2.2, free), okP = okN && big >= 13;
    const d = view === "f" && v < 0.1 ? 1 : 0, p = v < 0.01 && !d ? "< 1\u00a0%" : pctAbs(v, d), key = view === "l" || view === "c" ? name : view + name;
    let e = _tiles.get(key); seen.add(key);
    if (!e) { e = document.createElement("div"); e.className = "tile"; box.appendChild(e); _tiles.set(key, e); }
    e.title = `${name} : ${pctAbs(v, 1)}`;
    e.style.cssText = `left:${r.x.toFixed(1)}px;top:${r.y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;padding:${h < 40 ? 4 : 8}px ${pad}px;background-color:${c};color:${t}`;
    e.innerHTML = (okN ? `<div class="tn" style="font-size:${fs.toFixed(1)}px">${esc(txt)}</div>` : "") + (okP ? `<div class="tp" style="font-size:${big.toFixed(1)}px">${p}</div>` : "");
  });
  _tiles.forEach((e, k) => { if (!seen.has(k)) { e.remove(); _tiles.delete(k); } });
  box.setAttribute("aria-label", "Répartition : " + items.slice().sort((a, b) => b.v - a.v).slice(0, 6).map(i => `${i.name} ${pctAbs(i.v, 0)}`).join(", "));
  return items;
}

/* ---------- la page ---------- */
function renderPf() {
  if (!S.tx.length && !S.started) loadDemo();
  $("pf").innerHTML = `<div class="wrap">
    ${S.demo ? `<div class="demo"><span>Ceci est un exemple.</span><button class="link" id="mine">Remplir avec mon PEA</button></div>` : ""}
    <div class="hero"><h1 id="hl"></h1><div class="tot" id="tot"></div></div>
    <div class="board">
      <section class="mapcol">
        <div class="mapbar"><div class="tabs2" id="mapTabs"></div><span class="muted" id="mapCap"></span></div>
        <div class="map" id="map" role="img"></div>
        <div class="map evo" id="evo" hidden><canvas id="evoChart"></canvas></div>
        <div class="leg" id="leg"></div>
      </section>
      <section class="side" aria-label="Réglages"><div class="tabs2" id="sideTabs"></div><div id="side"></div></section>
      <dl class="mets" id="mets"></dl>
    </div>
    <p class="small">Tes données restent dans ton navigateur. Ce simulateur applique une méthode à des données passées : ce n'est pas un conseil en investissement.</p>
  </div>`;
  _tiles.clear();
  if ($("mine")) $("mine").onclick = () => { S.tx = []; S.demo = false; S.started = true; S.set.locks = []; UI.opt = null; UI.tab = "lines"; save(); renderPf(); };
  refresh();
}
RENDER.pf = renderPf;
let _rz = null;
window.addEventListener("resize", () => { clearTimeout(_rz); _rz = setTimeout(() => { if (MODE === "pf") paint(); }, 120); });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (MODE === "pf") paint(); });

/* tout recalculer (lignes, montant ou profil modifiés) */
function refresh() {
  const P = portfolio();
  NOW = measure(new Map(P.rows.map(r => [r.a.id, r.value])));
  OPTS = options(P, S.set).filter(o => o.st);
  const b = OPTS.find(o => o.id === "bal"), h = OPTS.find(o => o.id === "hot");
  SAME = !!(b && h && ZK.reduce((s, z) => s + Math.abs(b.st.z[z] - h.st.z[z]), 0) < 0.04);
  if (SAME) OPTS = OPTS.filter(o => o !== h);
  if (UI.opt && !OPTS.some(o => o.id === UI.opt)) UI.opt = null;
  paint(); paintSide();
}

/* titre, carte, légende et chiffres */
function paint() {
  const P = portfolio(), o = OPTS.find(x => x.id === UI.opt), st = o ? o.st : NOW, n = P.rows.length;
  let hl;
  if (!st) hl = "Que contient vraiment ton PEA ?";
  else if (o && !NOW) hl = `Un premier PEA, avec ${pctAbs(st.z.us, 0)} d'États-Unis.`;
  else if (o && o.id === "safe" && CRISES[0]) hl = `Dans un krach : ${pct(st.worst, 0)} au lieu de ${pct(NOW.worst, 0)}.`;
  else if (o && Math.abs(st.z.us - NOW.z.us) >= 0.015) hl = `Tu passes de ${nf(NOW.z.us * 100, 0)} à ${pctAbs(st.z.us, 0)} d'États-Unis.`;
  else if (o) hl = `Ta volatilité passe de ${nf(NOW.vol * 100, 1)} à ${pctAbs(st.vol, 1)}.`;
  else { const z = ZK.slice().sort((x, y) => st.z[y] - st.z[x])[0]; hl = `${n > 1 ? `Tes ${n} lignes, c'est` : "Ta ligne, c'est"} ${pctAbs(st.z[z], 0)} ${ZONES[z].of}.`; }
  $("hl").textContent = hl;
  $("tot").innerHTML = n ? `<b class="num">${eur(P.total + P.cash)}</b><span class="${cls(P.pnl)}">${sgn(P.pnl, eur)} depuis l'achat</span>${P.cash >= 1 ? `<span class="muted">dont ${eur(P.cash)} de cash</span>` : ""}` : "";

  const views = [["c", "Pays"], ["s", "Secteurs"], ["f", "Entreprises"], ["l", "Titres"], ["t", "Évolution"]];
  $("mapTabs").innerHTML = views.map(([k, l]) => `<button data-v="${k}" aria-pressed="${UI.view === k}" class="${UI.view === k ? "on" : ""}">${l}</button>`).join("");
  $("mapTabs").querySelectorAll("button").forEach(b => { b.onclick = () => { UI.view = b.dataset.v; paint(); }; });
  const evo = UI.view === "t"; $("map").hidden = evo; $("evo").hidden = !evo; $("leg").hidden = evo;
  if (evo) paintEvo(P);
  else {
    const items = drawMap(st);
    $("mapCap").textContent = !st ? "" : UI.view === "f" ? `Tes ${items.length} plus grosses entreprises, ${pctAbs(items.reduce((s, i) => s + i.v, 0), 0)} du PEA` : {c: "Les pays derrière tes titres", s: "Les secteurs derrière tes titres", l: "Le poids de chaque titre"}[UI.view];
    $("leg").innerHTML = st && UI.view !== "s" ? ZK.filter(z => st.z[z] > 0.004).map(z => `<span><i style="background:${ZONES[z].c}"></i>${ZONES[z].name} ${pctAbs(st.z[z], 0)}</span>`).join("") : "";
  }
  const was = t => o && NOW ? `aujourd'hui ${t}` : null, rp = n && !o ? realPerf(P) : null;
  const M = !st ? [] : [
    ["Volatilité par an", pctAbs(st.vol, 1), was(NOW && pctAbs(NOW.vol, 1)) || "l'ampleur des variations"],
    ["Paris indépendants", num(st.bets, 1), was(NOW && num(NOW.bets, 1)) || `pour ${st.items.length} ligne${st.items.length > 1 ? "s" : ""}`],
    ["Part des États-Unis", pctAbs(st.z.us, 0), was(NOW && pctAbs(NOW.z.us, 0)) || "à travers tous tes titres"],
    ["Frais des ETF", terF(st.ter), was(NOW && terF(NOW.ter)) || `${eur(st.ter / 100 * st.tot)} par an`]];
  if (rp && rp.twr != null) M.push(["Performance", pct(rp.twr, 1), `depuis le ${dmy(rp.since)}`]);
  else if (o && o.orders.length) M.push(["Courtage des ordres", eur2(o.fees), "tarif BoursoBank Découverte"]);
  $("mets").innerHTML = M.map(([l, v, s]) => `<div><dt>${l}</dt><dd class="num">${v}</dd><dd class="sub">${s}</dd></div>`).join("");
}
function paintEvo(P) {
  const rp = realPerf(P);
  $("mapCap").textContent = rp && rp.pts.length > 1 ? "Un point par semaine" : "";
  if (!rp || rp.pts.length < 2) { killChart("rp"); $("evo").innerHTML = `<div class="void">La courbe apparaîtra une semaine après ton premier achat.</div>`; return; }
  if (!$("evoChart")) $("evo").innerHTML = `<canvas id="evoChart"></canvas>`;
  lineChart("rp", $("evoChart"), [
    {label: "Valeur", data: rp.pts.map(p => ({x: p.x, y: p.v})), color: "#f0c04a"},
    {label: P.hasDep ? "Versé" : "Investi", data: rp.pts.map(p => ({x: p.x, y: p.dep})), color: GREY, dash: true, stepped: true}], {fmt: eur2, unit: " €"});
}

/* ---------- panneau de droite ---------- */
let paintSide = function () {
  const tabs = [["opt", "Améliorer"], ["lines", "Mes lignes"], ["risk", "Si ça chute"]];
  $("sideTabs").innerHTML = tabs.map(([k, l]) => `<button data-t="${k}" aria-pressed="${UI.tab === k}" class="${UI.tab === k ? "on" : ""}">${l}</button>`).join("");
  $("sideTabs").querySelectorAll("button").forEach(b => { b.onclick = () => { UI.tab = b.dataset.t; if (UI.tab === "lines" && UI.opt) { UI.opt = null; paint(); } paintSide(); }; });
  ({opt: sideOpt, lines: sideLines, risk: sideRisk})[UI.tab]($("side"));
};
const numOf = s => { const v = parseFloat(String(s).replace(/[\s\u202f\u00a0]/g, "").replace(",", ".")); return isFinite(v) && v > 0 ? v : 0; };

function profText(p) { return `Baisse de ${nf(p.dd * 100, 0)}\u00a0% au plus, ${HORIZONS[p.h][0].toLowerCase()}, ${nf(p.us * 100, 0)}\u00a0% d'États-Unis au plus${p.conv.length ? `, ${p.conv.length} conviction${p.conv.length > 1 ? "s" : ""}` : ""}`; }
function sideOpt(el) {
  const p = S.set.prof;
  el.innerHTML = `<div class="invest">
      <div class="amt"><label for="budget">J'investis</label><span><input id="budget" inputmode="numeric" class="num" value="${S.set.add ? nf(S.set.add, 0) : ""}" placeholder="0"> €</span></div>
      <label class="chk"><input type="checkbox" id="sells" ${S.set.sells ? "checked" : ""}> Ventes autorisées</label></div>
    <div class="prof">${UI.prof ? `<div class="profform">
        <label for="pDD">Quelle baisse supportes-tu ?</label><output id="oDD"></output><input type="range" id="pDD" min="10" max="50" step="5" value="${p.dd * 100}">
        <label for="pUS">États-Unis, au maximum</label><output id="oUS"></output><input type="range" id="pUS" min="0" max="75" step="5" value="${p.us * 100}">
        <label for="pH">J'aurai besoin de cet argent dans</label><select id="pH" class="sel">${HORIZONS.map((h, i) => `<option value="${i}" ${i === p.h ? "selected" : ""}>${h[0]}</option>`).join("")}</select>
        <div class="wide"><span class="lab">Mes convictions</span>${p.conv.map((c, i) => { const a = BY.get(c.id); return a ? `<div class="conv"><span>${esc(short(a.name))}</span><select class="sel" data-cw="${i}" aria-label="Poids">${[5, 10, 15, 20].map(w => `<option value="${w}" ${Math.round(c.w * 100) === w ? "selected" : ""}>${w} %</option>`).join("")}</select><button class="x" data-cx="${i}" aria-label="Retirer ${esc(short(a.name))}">×</button></div>` : ""; }).join("")}
          ${p.conv.length < 3 ? pickerHTML(null, "Ajouter une action ou un ETF sectoriel…") : ""}</div>
        <button class="btn2 wide" id="pOk">C'est bon</button></div>`
      : `<span>${profText(p)}.</span> <button class="link" id="pEdit">Modifier</button>`}</div>
    <div id="res"></div>`;
  const bud = $("budget");
  bud.onchange = () => { S.set.add = Math.round(numOf(bud.value)); bud.value = S.set.add ? nf(S.set.add, 0) : ""; save(); refreshRes(); };
  bud.onkeydown = e => { if (e.key === "Enter") bud.blur(); };
  $("sells").onchange = e => { S.set.sells = e.target.checked; save(); refreshRes(); };
  if (UI.prof) {
    const txt = () => { $("oDD").textContent = `1 000 € peuvent tomber à ${nf(1000 - +$("pDD").value * 10, 0)} €`; $("oUS").textContent = `${$("pUS").value}\u00a0%`; };
    txt(); $("pDD").oninput = txt; $("pUS").oninput = txt;
    const up = () => { p.dd = +$("pDD").value / 100; p.us = +$("pUS").value / 100; p.h = +$("pH").value; save(); refreshRes(); };
    ["pDD", "pUS", "pH"].forEach(i => { $(i).onchange = up; });
    el.querySelectorAll("[data-cw]").forEach(x => { x.onchange = () => { p.conv[+x.dataset.cw].w = +x.value / 100; save(); refreshRes(); }; });
    el.querySelectorAll("[data-cx]").forEach(x => { x.onclick = () => { p.conv.splice(+x.dataset.cx, 1); save(); refresh(); }; });
    const pk = el.querySelector(".pick"); if (pk) bindPicker(pk, a => addConv(a.id), a => a.pea !== false && !isCash(a));
    $("pOk").onclick = () => { UI.prof = false; paintSide(); };
  } else $("pEdit").onclick = () => { UI.prof = true; paintSide(); };
  paintRes();
}
function addConv(id) {
  const c = S.set.prof.conv;
  if (!c.some(x => x.id === id)) { if (c.length >= 3) return toast("Trois convictions au maximum"); c.push({id, w: 0.1}); }
  save(); toast("Ajouté à tes convictions"); if (MODE === "pf") refresh();
}
/* recalcule sans toucher aux champs en cours de saisie */
function refreshRes() { const keep = paintSide; paintSide = () => paintRes(); try { refresh(); } finally { paintSide = keep; } }

function paintRes() {
  const box = $("res"); if (!box) return;
  const o = OPTS.find(x => x.id === UI.opt), p = S.set.prof;
  const key = x => x.id === "safe" ? `krach ${pct(x.st.worst, 0)}` : `${pctAbs(x.st.z.us, 0)} d'États-Unis`;
  const bar = z => ZK.map(k => z[k] > 0.004 ? `<i style="width:${(z[k] * 100).toFixed(1)}%;background:${ZONES[k].c}"></i>` : "").join("");
  let h = OPTS.map(x => `<button class="opt2 ${x.id === UI.opt ? "on" : ""}" data-o="${x.id}" aria-pressed="${x.id === UI.opt}"><span class="r1"><b>${x.name}</b><em class="num">${key(x)}</em></span><span class="why">${x.why}</span><span class="zb">${bar(x.st.z)}</span></button>`).join("");
  if (!OPTS.length) h += `<p class="msg">Indique un montant à investir pour voir ce que tu pourrais acheter.</p>`;
  if (OPTS.length) {
    h += `<div class="ohead"><h2>Ordres à passer</h2>${o && NOW ? `<button class="link" id="back">Revenir à aujourd'hui</button>` : ""}</div>`;
    if (!o) h += `<p class="msg">Choisis une option pour voir quoi acheter.${SAME ? " Avec ces réglages, aller plus loin donnerait la même chose qu'« Équilibré »." : ""}</p>`;
    else if (!o.orders.length) h += `<p class="msg">Rien à passer : ${S.set.add ? `un achat doit faire au moins ${eur(FEES.minBuy)}, ou ton PEA est déjà proche de cette option.` : "indique un montant à investir ou autorise des ventes."}</p>`;
    else {
      const buy = o.orders.filter(x => x.k === "A").reduce((s, x) => s + x.amt, 0), notes = [];
      if (o.st.z.us > p.us + 0.03) notes.push(`Tu restes à ${pctAbs(o.st.z.us, 0)} d'États-Unis, au-dessus de ton maximum.${o.sells ? S.set.locks.length ? " Les lignes que tu gardes t'y maintiennent." : "" : " Pour descendre plus, autorise des ventes ou investis plus."}`);
      if (-o.st.worst > p.dd + 0.02) notes.push(`Dans un krach comme 2020, cette option aurait perdu ${nf(-o.st.worst * 100, 0)}\u00a0%, plus que ce que tu acceptes.`);
      h += `<div class="ords">${o.orders.map(x => `<div><span class="muted">${x.k === "V" ? "Vendre" : "Acheter"}</span><button class="link" data-open="${x.a.id}">${esc(short(x.a.name))}</button><span class="num">${num(x.n, x.n % 1 ? 2 : 0)} part${x.n >= 2 ? "s" : ""}</span><span class="num">${eur(x.amt)}</span></div>`).join("")}</div>
        <p class="msg">${eur(buy)} d'achats, ${eur2(o.fees)} de courtage, ${eur(o.left)} non investis.</p>
        ${notes.map(n => `<p class="msg warn">${n}</p>`).join("")}
        ${S.demo ? "" : `<button class="btn2" id="done">J'ai passé ces ordres</button>`}`;
    }
  }
  box.innerHTML = h;
  box.querySelectorAll("[data-o]").forEach(b => { b.onclick = () => { UI.opt = UI.opt === b.dataset.o ? null : b.dataset.o; paint(); paintRes(); }; });
  box.querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openDrawer(b.dataset.open); });
  if ($("back")) $("back").onclick = () => { UI.opt = null; paint(); paintRes(); };
  if ($("done")) $("done").onclick = () => { UI.opt = null; openOrdersDialog({orders: o.orders, deposit: portfolio().hasDep ? S.set.add : 0}); };
}

const lockSVG = on => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="${on ? "M8 11V7a4 4 0 0 1 8 0v4" : "M8 11V7a4 4 0 0 1 7.5-2"}"/></svg>`;
let _add = {id: null, q: "", p: ""};                            // ligne en cours de saisie
function sideLines(el) {
  const P = portfolio(), locks = new Set(S.set.locks);
  el.innerHTML = `<div class="lines">${P.rows.map(r => { const nm = esc(short(r.a.name)), on = locks.has(r.a.id); return `<div class="ln">
      <i style="background:${hue(r.a).c}"></i><div class="nm"><button class="link" data-open="${r.a.id}">${nm}</button><small><span class="nw">acheté ${eur2(r.pru)},</span> <span class="nw">cours ${eur2(r.px)}</span></small></div>
      <input class="num" inputmode="decimal" data-q="${r.a.id}" value="${num(r.q, r.q % 1 ? 2 : 0)}" aria-label="Parts de ${nm}">
      <div class="va num">${eur(r.value)}<small class="${cls(r.pnl)}">${sgn(r.pnl, eur)}</small></div>
      <button class="ic ${on ? "on" : ""}" data-lock="${r.a.id}" aria-pressed="${on}" aria-label="${on ? "Autoriser la vente de" : "Ne jamais vendre"} ${nm}" title="${on ? "Je garde cette ligne : le site ne proposera pas de la vendre" : "Garder cette ligne quoi qu'il arrive"}">${lockSVG(on)}</button>
      <button class="ic" data-del="${r.a.id}" aria-label="Retirer ${nm}">×</button></div>`; }).join("") || `<p class="msg">Aucune ligne pour l'instant. Tu trouves le nombre de parts et le prix d'achat dans l'appli de ta banque.</p>`}</div>
    <div class="addf"><div class="wide"><span class="lab">Ajouter un titre</span>${pickerHTML(_add.id ? BY.get(_add.id) : null, "Nom, code ou ISIN…")}</div>
      <label>Parts<input id="aQ" class="num" inputmode="decimal" value="${_add.q}"></label><label>Prix d'achat<input id="aP" class="num" inputmode="decimal" value="${_add.p}"></label>
      <button class="btn2 wide" id="aOk">Ajouter</button></div>
    <div class="links"><button class="link" id="jr">Historique</button><button class="link" id="tx">Versement ou vente</button><button class="link" id="ex">Exporter</button><button class="link" id="im">Importer</button>${S.demo || P.rows.length ? "" : `<button class="link" id="dm">Revoir l'exemple</button>`}</div>`;
  bindPicker(el.querySelector(".pick"), a => { _add.id = a.id; if (!numOf($("aP").value)) $("aP").value = num(PX(a), 2); $("aQ").focus(); });
  $("aQ").oninput = e => { _add.q = e.target.value; }; $("aP").oninput = e => { _add.p = e.target.value; };
  const ok = () => {
    const a = BY.get(_add.id), qv = numOf($("aQ").value), pv = numOf($("aP").value);
    if (!a) return toast("Choisis un titre dans la liste"); if (!qv || !pv) return toast("Indique les parts et le prix d'achat");
    S.tx.push({u: uid(), k: "A", d: today(), id: a.id, q: qv, p: pv, f: 0}); S.started = true; _add = {id: null, q: "", p: ""};
    save(); refresh(); toast(`${short(a.name)} ajouté`);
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
  if (l.length === 1) { l[0].q = qv; save(); refresh(); } else { paintSide(); openJournal(); toast("Plusieurs opérations sur ce titre : corrige celle qui est fausse"); }
}
function undo(msg, f) { toast(msg, 7000); const b = document.createElement("button"); b.className = "link"; b.textContent = "Annuler"; b.onclick = () => { f(); $("toast").classList.remove("show"); }; $("toast").append(" ", b); }

function sideRisk(el) {
  const rows = (NOW ? [["now", "Aujourd'hui", NOW]] : []).concat(OPTS.map(o => [o.id, o.name, o.st]));
  if (!rows.length) { el.innerHTML = `<p class="msg">Ajoute une ligne ou un montant à investir pour voir ce que ton PEA aurait perdu.</p>`; return; }
  const max = Math.max(0.1, ...rows.map(r => Math.max(...CRISES.map(c => Math.abs(r[2].drops[c.id])))));
  el.innerHTML = `<p class="msg">Avec ses poids d'aujourd'hui, ce que chaque portefeuille aurait fait dans deux mauvaises périodes.</p>
    ${CRISES.map(c => `<h2 class="cr">${c.name}</h2>${rows.map(([id, n, st]) => { const v = st.drops[c.id]; return `<div class="crow"><span>${n}</span><span class="tk"><i class="${id === UI.opt ? "sel" : id === "now" ? "now" : ""}" style="width:${(Math.abs(v) / max * 100).toFixed(1)}%"></i></span><span class="num">${pct(v, 0)}</span></div>`; }).join("")}`).join("")}
    <p class="msg">Une crise future peut être pire. Pour un titre trop récent, on prend les ETF larges de ses zones.</p>`;
}

function openJournal() {
  const dlg = $("dialog");
  const draw = () => {
    dlg.innerHTML = `<h2>Historique</h2><p class="sub">Toutes les opérations saisies. Le prix de revient et la performance en découlent.</p>${S.tx.length ? journalHTML() : `<p class="msg">Rien pour l'instant.</p>`}
      <div class="foot"><button class="btn" id="jAdd">Ajouter une opération</button><span class="sp"></span><button class="btn primary" id="jOk">Fermer</button></div>`;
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
      return `<tr><td>${dmy(t.d)}</td><td>${TXLAB[t.k]}${t.k === "D" ? "" : " · " + esc(a ? short(a.name) : t.id)}</td>
        <td class="r num">${t.k === "D" ? "" : num(t.q, t.q % 1 ? 3 : 0)}</td><td class="r num">${t.k === "D" ? "" : num(t.p, 2)}</td>
        <td class="r num">${t.k === "D" ? "" : eur2(t.f || 0)}</td><td class="r num">${eur2(amt)}</td>
        <td class="r"><button class="link" data-edit="${t.u}">Modifier</button> <button class="del" data-del="${t.u}" aria-label="Supprimer">×</button></td></tr>`; }).join("")}</tbody></table></div>`;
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
    S.started = true;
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
    S.tx.push(...add); S.set.add = 0; S.started = true; save(); closeAll(); RENDER[MODE](); toast("Enregistré dans Mon portefeuille");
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

"use strict";
/* ==========================================================================
   Page Construire : on touche seulement ce qui compte, ou on l'écrit, et le
   portefeuille se refait. S.vis = {t: {thème ou titre: 1 | -1}, q: {thème: part}, risk, only, sell}
   Un thème voulu vise q (ou une part automatique) ; un thème limité ne dépasse pas q (0 par défaut).
   ========================================================================== */

function renderVis() {
  $("vis").innerHTML = `<div class="wrap">${demoBar()}
    <div class="board vis"><div class="res"><section class="box" id="cash"></section><section class="box" id="wish"></section></div><div class="res"><section class="box" id="folio"></section><section class="box" id="mix"></section></div></div>${LEGAL}
    <div class="mbar"><span id="mTxt"></span><button class="btn primary" id="mGo">Voir le portefeuille</button></div></div>`;
  $("mGo").onclick = () => $("folio").scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  bindDemo(); rebuild(); paintMoney(); paintWish(); paintFolio();
}
RENDER.vis = renderVis;

/* ---------- ce que je veux, ce que j'évite ---------- */
let BUILT = null, LEVELS = [];                                  // portefeuille visé, et à chaque niveau de risque {B: visé, o: ordres, st: ce qu'on aurait vraiment après}
const budgetOf = P => (S.set.add || 0) + P.cash;
function rebuild() {
  const P = portfolio(), held = new Map(P.rows.map(x => [x.a.id, x])), m = budgetOf(P);
  LEVELS = RISKS.map((_, i) => { const B = build(Object.assign({}, S.vis, {risk: i}), held, P.total + m), o = ordersFor(P, B, m, !!S.vis.sell, S.set.locks); return {B, o, st: o && o.st || B.st}; });
  BUILT = LEVELS[S.vis.risk].B;
}
function setTheme(k, v) { delete S.vis.q[k]; if (v) S.vis.t[k] = v; else delete S.vis.t[k]; }
function changed() { save(); rebuild(); paintMoney(); paintWish(); paintFolio(); }
/* part affichée pour un choix : celle demandée, sinon celle obtenue */
const partOf = k => { const v = S.vis; return v.q[k] != null ? v.q[k] : v.t[k] < 0 ? 0 : BUILT.no.some(t => t.k === k) ? 0 : expoTo(themeOf(k), BUILT.st); };

/* ---------- l'argent disponible ---------- */
function paintMoney() {
  const P = portfolio(), v = S.vis, has = P.rows.length > 0, need = neededFor(P, BUILT, S.set.locks), add = S.set.add || 0, L = LEVELS[v.risk], mine = P.total + P.cash;
  const short = has && !v.sell && BUILT.on.some(x => offOf(x, L)), link = `<button class="link num" id="mNeed">${eur(need || 0)}</button>`;
  const hint = !has ? add < need ? `${link} pour acheter les ${BUILT.lines.length} lignes` : ""
    : !short ? need > 0 && need < add * 0.85 ? `${link} suffisent pour ta vision` : ""
    : need == null ? "Sans vendre, ta vision est hors d'atteinte" : need > add ? `Pour atteindre ta vision sans vendre : ${link}${add >= FEES.minBuy && need > add * 1.2 ? `, soit ${Math.ceil(need / add)} fois ${eur(add)}` : ""}` : "";
  $("cash").innerHTML = `<div class="boxh"><h2>Mon argent</h2></div>
    <div class="sum"><div><span>Mon PEA</span><b class="num">${eur(mine)}</b></div><i>+</i><div><span>J'ajoute</span><label class="money"><input id="budget" inputmode="numeric" class="num" aria-label="Montant que j'ajoute" value="${add ? nf(add, 0) : ""}" placeholder="0">€</label></div><i>=</i><div><span>Total</span><b class="num">${eur(mine + add)}</b></div></div>
    ${has ? `<div class="keep"><span>Mes lignes actuelles</span>${segHTML("vSell", [[0, "Je les garde"], [1, "Je peux vendre"]], v.sell ? 1 : 0, "Mes lignes actuelles")}</div>` : ""}
    <p class="hint" aria-live="polite">${hint}</p>`;
  const set = x => { S.set.add = Math.max(0, Math.round(x)); S.set.own = true; changed(); }, b = $("budget");
  b.onchange = () => set(numOf(b.value) || 0); b.onfocus = () => b.select(); b.onkeydown = e => { if (e.key === "Enter") b.blur(); };
  if ($("mNeed")) $("mNeed").onclick = () => set(need);
  if (has) bindSeg("vSell", x => { v.sell = x === "1"; changed(); });
}
/* un choix que les achats possibles ne tiennent pas encore */
function offOf(x, L) { if (BUILT.no.includes(x.t)) return false; const e = expoTo(x.t, L.st), g = expoTo(x.t, BUILT.st); return x.s < 0 ? e > Math.max(x.q || 0, g) + 0.02 : e < g - 0.045; }

function paintWish() {
  const v = S.vis, own = Object.keys(v.t).filter(k => !THEME.has(k) && BY.get(k)), n = Object.keys(v.t).length;
  const chip = t => { const s = v.t[t.k] || 0; return `<button class="ch ${s > 0 ? "yes" : s < 0 ? "no" : ""}" data-t="${t.k}" aria-label="${esc(t.n)} : ${s > 0 ? "je veux" : s < 0 ? "je limite" : "neutre"}">${s ? `<b>${s > 0 ? "+" : "−"}</b>` : ""}${esc(t.n)}</button>`; };
  $("wish").innerHTML = `<div class="boxh"><h2>Ma vision</h2>${n || v.risk !== 2 ? `<button class="link" id="wClr">Effacer</button>` : ""}</div>
    <form class="say" id="say"><input id="sayI" placeholder="US 20 % max, peur du luxe, de la France" aria-label="Écris ta vision" autocomplete="off"><button class="btn primary">OK</button></form>
    <div class="lgd"><span><i class="yes">+</i>Je veux</span><span><i class="no">−</i>Je limite</span></div>
    ${n ? `<div class="picks2">${Object.keys(v.t).filter(k => themeOf(k)).map(k => { const t = themeOf(k), y = v.t[k] > 0; return `<div class="pk3"><i class="${y ? "yes" : "no"}">${y ? "+" : "−"}</i><span class="n">${esc(t.n)}</span><span class="w">${y ? "vise" : "max"}</span><span class="stp"><button data-s="${k}" data-d="-5" aria-label="Baisser ${esc(t.n)}">−</button><input class="num" inputmode="numeric" data-p="${k}" value="${nf(partOf(k) * 100, 0)}" aria-label="${esc(t.n)}, pourcentage"><em>%</em><button data-s="${k}" data-d="5" aria-label="Augmenter ${esc(t.n)}">+</button></span><button class="ic" data-rm="${k}" aria-label="Retirer ${esc(t.n)}">×</button></div>`; }).join("")}</div>` : ""}
    ${THEMES.map(([t, l]) => `<h3>${t}</h3><div class="chs">${l.map(chip).join("")}</div>`).join("")}
    <h3>Un titre précis</h3>${own.length ? `<div class="chs">${own.map(k => chip(themeOf(k))).join("")}</div>` : ""}${pickerHTML(null, "Action ou ETF")}
    <h3>Risque</h3><div class="rk" id="wRisk" role="group" aria-label="Risque"><div class="rkh"><span></span><span>Volatilité</span><span>Krach</span><span>Rendement 10 ans</span></div>
      ${LEVELS.map((L, i) => { const B = L; const eq = 1 - B.st.z.cash; return `<button data-v="${i}" aria-pressed="${i === v.risk}"><span><b>${RISKS[i].n}</b><small>${eq > 0.995 ? RISKS[i].hot ? "marchés volatils" : "100 % actions" : `${pctAbs(eq, 0)} actions`}</small></span><span class="num">${pctAbs(B.st.vol, 0)}</span><span class="num">${pct(B.st.worst, 0)}</span><span class="num">${pct(B.st.perf[10], 1)}</span></button>`; }).join("")}</div>
    ${Object.values(v.t).some(x => x > 0) ? `<label class="only"><input type="checkbox" id="wOnly" ${v.only ? "checked" : ""}> Uniquement ce que je veux</label>` : ""}`;
  $("wish").querySelectorAll("[data-t]").forEach(b => { b.onclick = () => { const k = b.dataset.t, s = v.t[k] || 0, t = themeOf(k); setTheme(k, s === 0 ? 1 : s > 0 && !t.only ? -1 : 0); changed(); const f = $("wish").querySelector(`[data-t="${k}"]`); if (f) f.focus({preventScroll: true}); }; });
  const put = (k, x) => { x = Math.max(0, Math.min(1, x)); if (!x) v.t[k] = -1; v.q[k] = x; changed(); };   // vouloir 0 %, c'est ne pas en vouloir
  $("wish").querySelectorAll("[data-s]").forEach(b => { b.onclick = () => { const k = b.dataset.s, d = +b.dataset.d, now = partOf(k) * 100; put(k, (d > 0 ? Math.floor(now / 5 + 0.001) * 5 + 5 : Math.ceil(now / 5 - 0.001) * 5 - 5) / 100); const f = $("wish").querySelector(`[data-s="${k}"][data-d="${d}"]`); if (f) f.focus({preventScroll: true}); }; });
  $("wish").querySelectorAll("[data-p]").forEach(x => { x.onchange = () => put(x.dataset.p, numOf(x.value) / 100); x.onfocus = () => x.select(); x.onkeydown = e => { if (e.key === "Enter") x.blur(); }; });
  $("wish").querySelectorAll("[data-rm]").forEach(b => { b.onclick = () => { setTheme(b.dataset.rm, 0); changed(); }; });
  $("say").onsubmit = e => { e.preventDefault(); const x = $("sayI").value.trim(); if (!x) return; const r = readVision(x); if (!r.n) { toast("Rien reconnu : essaie « US 20 % max »"); return; } Object.keys(r.t).forEach(k => { setTheme(k, r.t[k]); if (r.q[k] != null) v.q[k] = r.q[k]; }); if (r.risk != null) v.risk = r.risk; if (r.only) v.only = true; changed(); $("sayI").focus({preventScroll: true}); };
  bindPicker($("wish").querySelector(".pick"), a => { setTheme(a.id, 1); changed(); }, a => a.pea !== false && a.cat !== "Levier / short" && !isCash(a), true);
  bindSeg("wRisk", x => { v.risk = +x; changed(); });
  if ($("wOnly")) $("wOnly").onchange = e => { v.only = e.target.checked; changed(); };
  if ($("wClr")) $("wClr").onclick = () => { const was = JSON.stringify(v); Object.assign(v, {t: {}, q: {}, risk: 2, only: false}); changed(); undo("Vision effacée", () => { S.vis = JSON.parse(was); changed(); }); };
}
function addVision(id) { setTheme(id, 1); save(); }

/* "peur du luxe, je veux de la France et pas d'US, du risque" -> {t: {lux: -1, fr: 1, us: -1}, risk: 3} */
const NEG = /peur|crain\w*|mefi\w*|evit\w*|\bpas\b|\bsans\b|\bmoins\b|\bcontre\b|aucun\w*|\bni\b|\bfuir\b|jamais|\bstop\b|\bzero\b|\b0 ?%|deteste/g;
const AFTER = /trop chere?s?\b|\bcheres?\b|\bchers?\b|baiss\w*|chut\w*|krach\w*|bulle|\bnon\b|s'effondr\w*|me fait peur|font peur/;           // se dit après le nom : « la tech va baisser »
const POS = /\bok pour\b|je veux|j'aime|\bcroi\w*|confian\w*|\bplus de\b|\bplus d'|davantage|favorable|optimiste|j'adore|\boui\b/g, SOFT = /invest\w*|\bmise\w*|\bmonter?\w*|\bavec\b/g;
const ALIAS = {"TotalEnergies": "total|totalenergies", "BNP Paribas": "bnp|bnp paribas", "Société Générale": "socgen|societe generale", "STMicroelectronics": "stmicro\\w*", "Dassault Systèmes": "dassault systemes", "L'Oréal": "l'oreal|loreal"};
function readVision(text) {
  const plain = x => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'"), out = {t: {}, q: {}, risk: null, only: false, n: 0};
  const order = ["la", "sov", "sma", "as"].map(k => THEME.get(k)).concat([...THEME.values()].filter(t => !["la", "sov", "sma", "as"].includes(t.k)));
  let mood = 1;
  plain(text).replace(/(peur[^.,;]*) mais pas /gi, "$1 mais je veux ").replace(/(\d) ?% (max\w*|min\w*|au plus|au moins)?/gi, (m, d, x) => d + "% " + (x || "")).replace(/\d ?%[^,.;]*/g, m => m.replace(/ et /gi, ", ")).split(/[,.;:!?\n]| mais | et (?=[^,.;]*\d+ ?%)/i).forEach(raw => {
    let c = raw.toLowerCase().replace(/pas peur/g, "je veux ").replace(/n(e |')(veux|crois|aime|souhaite) plus( de\b| d')?/g, m => "evite".padEnd(m.length)).replace(/(defense|souverainete|autonomie strategique) europeenne/g, "$1");
    const cues = [], late = c.search(AFTER);
    for (const m of c.matchAll(NEG)) cues.push([m.index, -1]);
    for (const m of c.matchAll(POS)) cues.push([m.index, 1]);
    for (const m of c.matchAll(SOFT)) if (!cues.some(x => x[1] < 0 && x[0] < m.index && m.index - x[0] < 24)) cues.push([m.index, 1]);
    cues.sort((a, b) => a[0] - b[0]);
    const moodAt = i => { if (late > i && !cues.some(x => x[0] > i && x[0] < late)) return -1; const before = cues.filter(x => x[0] <= i); return before.length ? before[before.length - 1][1] : cues.length ? 1 : mood; };
    // « 20 % max », « pas plus de 20 % », « au moins 30 % », « moins d'US »
    const pc = c.match(/(\d{1,3}) ?(%|pour ?cents?\b)/), val = pc ? Math.min(100, +pc[1]) / 100 : null, cap = /\bmax\w*|au plus|pas plus|plafon\w*|limit\w*|moins de \d|jusqu'a|pas depasser|inferieur/.test(c), floor = /\bmin(i|imum)?\b|au moins|au minimum/.test(c), calmed = c.replace(/(sans|peu|moins|pas)( trop)?( de| d'aucun)? (risque\w*|vol\w*)/g, " "), soft = !pc && /\bmoins (de |d')|pas trop|\bpeu (de |d')|redui\w*|diminu\w*|limit\w*|alleg\w*/.test(calmed);
    const set = (k, i) => {
      let s = moodAt(i), q = null;
      if (val != null) { if (cap || (!floor && cues.some(x => x[1] < 0) && s < 0)) { s = -1; q = val; } else { s = 1; q = val; } } else if (soft && !/un peu/.test(c)) { s = -1; q = 0.1; }
      if (s > 0 && q === 0) s = -1;
      if (s < 0 && THEME.has(k) && THEME.get(k).only) return;
      out.t[k] = s; if (q != null) out.q[k] = q; else delete out.q[k]; out.n++;
    };
    const rk = c.search(/risqu\w*|volatil\w*|\bvol\b|agressi\w*|offensi\w*/);
    if (/prudent\w*|securite|tranquille|defensif|(sans|peu|moins|pas)( trop)?( de| d'aucun)? (risque|vol)/.test(c)) { out.risk = 0; out.n++; } else if (/modere\w*|un peu de (risque|vol)|risque moyen/.test(c)) { out.risk = 1; out.n++; } else if (rk >= 0) { out.risk = moodAt(rk) > 0 ? 3 : 0; out.n++; }
    let left = c;                                               // un mot reconnu ne sert qu'une fois
    order.forEach(t => { left = left.replace(new RegExp(t.re.source, "g"), (m, ...x) => { set(t.k, x[x.length - 2]); return " ".repeat(m.length); }); });
    A.forEach(a => {                                            // les actions par leur nom ; un nom court doit être en capitales
      if (a.k !== "act") return;
      const nm = plain(a.name), i = nm.length < 5 ? raw.search(new RegExp("\\b" + nm.toUpperCase().replace(/[^A-Z0-9]/g, ".") + "\\b")) : left.search(new RegExp("\\b(" + (ALIAS[a.name] || nm.toLowerCase().replace(/[^a-z0-9]/g, ".")) + ")\\b"));
      if (i >= 0) set(a.id, i);
    });
    if (/uniquement|seulement|rien d'autre|\b(veux|ne [a-z' ]+) que (d(u|e|es)\b|l)/.test(c) && Object.values(out.t).some(x => x > 0)) out.only = true;
    if (pc) mood = 1; else if (cues.length) mood = cues[cues.length - 1][1];
  });
  return out;
}

/* ---------- le portefeuille ---------- */
function paintFolio() {
  const P = portfolio(), v = S.vis, B = BUILT, L = LEVELS[v.risk], o = L.o, st = L.st, now = measure(new Map(P.rows.map(x => [x.a.id, x.value]))), real = !!(o && o.st);
  const box = $("folio"), first = !box.firstChild;
  if (first) box.innerHTML = `<div class="boxh"><h2>Portefeuille proposé</h2></div><div id="fOn"></div><h3>Rendement par an</h3><dl class="pst" id="fRd"></dl><h3>Risque et frais</h3><dl class="pst" id="fKp"></dl><div id="fLn"></div><div class="ptop"><div id="pNum"></div><div id="pSeg"></div></div><div class="pch"><canvas id="pCh"></canvas></div>`;
  const pcs = (t, s) => pctAbs(expoTo(t, s), 0), full = B.on.reduce((s, x) => s + (x.s > 0 && x.q || 0), 0) > 1.001;
  // pourquoi un choix n'est pas tenu : pas assez d'argent neuf, plus de 100 % en tout, ou aucun titre pour faire mieux
  const note = x => { const g = expoTo(x.t, B.st), q = x.s < 0 ? x.q || 0 : x.q; return x.s < 0 ? offOf(x, L) ? `max ${pctAbs(q, 0)}` : g > q + 0.015 ? "le plus bas possible" : "" : q != null && g < q - 0.03 ? full ? "plus de 100 % en tout" : "le plus haut possible" : offOf(x, L) ? `visé ${pctAbs(g, 0)}` : q != null && g > q + 0.03 ? "le plus bas possible" : ""; };
  $("fOn").innerHTML = B.on.length ? `<div class="goals">${B.on.map(x => B.no.includes(x.t) ? `<div><b>${esc(x.t.n)}</b><span>aucun titre compatible</span></div>` : `<div><b>${x.s > 0 ? "+" : "−"} ${esc(x.t.n)}</b><span class="num">${now ? `${pcs(x.t, now)} → ` : ""}<em>${pcs(x.t, st)}</em></span>${note(x) ? `<small${offOf(x, L) ? ` class="off"` : ""}>${note(x)}</small>` : ""}</div>`).join("")}</div>` : "";
  paintPlan(P, B, o, real);
  $("fRd").innerHTML = kpiHTML(PERF, st, now); $("fKp").innerHTML = kpiHTML(KPI, st, now);
  paintPast(st, now, !first); paintMix(st, now);
  $("mTxt").innerHTML = `<b class="num">${pct(st.perf[10], 1)}</b> /an <b class="num">${pct(st.worst, 0)}</b> krach`;
}
/* les lignes avant et après, avec l'ordre à passer sur chacune */
function paintPlan(P, B, o, real) {
  const el = $("fLn"), tot = real ? [...o.after.values()].reduce((s, x) => s + x, 0) : 1, had = new Map(P.rows.map(x => [x.a.id, x])), by = new Map(real ? o.orders.map(x => [x.a.id, x]) : []);
  const rows = (real ? [...new Set([...o.after.keys(), ...by.keys()])].map(id => ({a: BY.get(id), w: (o.after.get(id) || 0) / tot, v: o.after.get(id) || 0, x: by.get(id), old: had.has(id) ? had.get(id).w : 0})) : B.lines.map(x => ({a: x.a, w: x.w, old: 0}))).sort((x, y) => y.w - x.w || y.old - x.old), max = Math.max(...rows.map(x => Math.max(x.w, x.old)));
  const act = x => x.x ? `<b class="${x.x.k === "A" ? "buy" : "sell"}">${x.x.k === "A" ? "Acheter" : "Vendre"} ${num(x.x.n, x.x.n % 1 ? 2 : 0)}</b><small class="num">${eur(x.x.amt)}</small>` : real ? `<span>Garder</span><small class="num">${eur(x.v)}</small>` : "";
  el.innerHTML = rows.map(x => `<div class="pl2"><div class="n"><button class="link" data-open="${x.a.id}">${esc(nick(x.a))}</button><small>${esc(x.a.ticker)}</small></div><span class="bars">${P.rows.length ? `<i class="old" style="width:${barW(x.old, max)}%"></i>` : ""}<i style="width:${barW(x.w, max)}%"></i></span><div class="do">${act(x)}</div><b class="num w">${pctAbs(x.w, 0)}</b>${x.x ? `<button class="ic pl" data-imp="${x.a.id}" aria-expanded="false" aria-label="Ce que change ${esc(nick(x.a))}">+</button>` : "<span></span>"}</div>`).join("")
    + (!real ? `<p class="void">${S.set.add ? `Achat minimum : ${eur(FEES.minBuy)}` : "Indique ce que tu ajoutes pour voir les achats"}</p>` : !o.orders.length ? `<p class="void">${budgetOf(P) >= 1 && budgetOf(P) < FEES.minBuy ? `Achat minimum : ${eur(FEES.minBuy)}` : budgetOf(P) < 1 && !S.vis.sell ? "Indique ce que tu ajoutes pour voir les achats" : "Rien à changer"}</p>`
      : `<dl class="tf"><div><dt>Frais de courtage</dt><dd class="num">${eur2(o.fees)}</dd></div><div><dt>Reste sur le PEA</dt><dd class="num">${eur(o.left)}</dd></div></dl>${S.demo ? "" : `<button class="btn primary big" id="done">C'est fait</button>`}`);
  el.querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openDrawer(b.dataset.open); });
  el.querySelectorAll("[data-imp]").forEach(x => { x.onclick = () => { const row = x.closest(".pl2"), open = x.getAttribute("aria-expanded") === "true"; x.setAttribute("aria-expanded", !open); x.textContent = open ? "+" : "−"; if (open) row.nextElementSibling.remove(); else row.insertAdjacentHTML("afterend", impact(P, by.get(x.dataset.imp))); }; });
  if ($("done")) $("done").onclick = () => openOrdersDialog({orders: o.orders, deposit: P.hasDep ? S.set.add : 0});
}
let _yrs = 10;
function paintPast(st, now, quick) {
  const START = 10000, from = Math.max(0, T - 1 - Math.round(_yrs * 52.18)), path = l => { const r = replay(l), o = [{x: weekMs(from), y: START}]; let v = START; for (let t = from + 1; t < T; t++) { v *= 1 + r[t]; o.push({x: weekMs(t), y: v}); } return o; };
  const a = path(st.items), b = now ? path(now.items) : null, e = x => x[x.length - 1].y, dot = (c, l) => `<span><i style="background:${c}"></i>${l}</span>`;
  if (!$("yrs")) { $("pSeg").innerHTML = segHTML("yrs", [[1, "1 an"], [5, "5 ans"], [10, "10 ans"]], _yrs, "Période"); }
  bindSeg("yrs", v => { _yrs = +v; $("pSeg").innerHTML = ""; paintPast(st, now); });
  $("pNum").innerHTML = `<h3>${eur(START)} il y a ${_yrs} an${_yrs > 1 ? "s" : ""}</h3><div class="pk2">${dot(C_ACC, "Proposé")}<em class="num">${eur(e(a))}</em>${b ? `${dot(C_NOW, "Ton PEA")}<em class="num">${eur(e(b))}</em>` : ""}</div>`;
  const sets = (b ? [{label: "Ton PEA", data: b, color: C_NOW}] : []).concat([{label: "Proposé", data: a, color: C_ACC}]), ch = charts.past;
  if (quick && ch && ch.canvas === $("pCh") && ch.data.datasets.length === sets.length) { sets.forEach((x, i) => { ch.data.datasets[i].data = x.data; }); ch.options.scales.x.min = a[0].x; ch.update("none"); }
  else lineChart("past", $("pCh"), sets, {fmt: eur, unit: " €", bare: true});
}

/* ---------- secteurs, entreprises et pays, avant et après ---------- */
let _mix = "s";
function paintMix(st, now) {
  const cols = (now ? [["Ton PEA", now]] : []).concat([["Proposé", st]]), el = $("mix");
  const maps = cols.map(c => split(c[1], _mix)), last = maps[maps.length - 1], f = _mix === "f", g = (m, n) => m.get(n) || 0;
  const firms = m => [...m.keys()].sort((x, y) => m.get(y) - m.get(x)).slice(0, 10), top = f ? firms(last) : null;
  const rows = f ? top.map(n => ({n, v: maps.map(m => g(m, n))})) : topRows(maps, 11, true), max = Math.max(0.001, ...rows.map(x => Math.max(x.v[0], x.v[x.v.length - 1])));
  const out = f && now ? firms(maps[0]).filter(n => !top.includes(n)) : [];
  el.innerHTML = `<div class="boxh"><h2>${now ? "Avant et après" : "Répartition"}</h2>${segHTML("mixV", [["s", "Secteurs"], ["f", "Top 10"], ["c", "Pays"]], _mix, "Répartition")}</div>
    <div class="mx" style="--n:${cols.length}"><div class="mxh"><span></span><span></span>${cols.map(c => `<span>${c[0]}</span>`).join("")}</div>
    ${rows.map((x, i) => `<div class="mxr"><span class="n">${f ? `<i>${i + 1}</i>` : ""}${esc(x.n)}</span><span class="bars">${now ? `<i class="old" style="width:${barW(x.v[0], max)}%"></i>` : ""}<i style="width:${barW(x.v[x.v.length - 1], max)}%"></i></span>${x.v.map(v => `<span class="num">${share(v, f ? 1 : 0)}</span>`).join("")}</div>`).join("")}</div>
    ${out.length ? `<div class="mxo"><h4>Sortent du top 10</h4>${out.map(n => `<p><span>${esc(n)}</span><span class="num">${share(g(maps[0], n), 1)} → <b>${share(g(last, n), 1)}</b></span></p>`).join("")}</div>` : ""}`;
  bindSeg("mixV", v => { _mix = v; paintMix(st, now); });
}
/* ce qu'un seul ordre change dans le portefeuille actuel : les plus gros mouvements */
function impact(P, x) {
  const m = new Map(P.rows.map(r => [r.a.id, r.value])), a = measure(m); m.set(x.a.id, Math.max(0, (m.get(x.a.id) || 0) + (x.k === "A" ? x.amt : -x.amt)));
  const b = measure(m);
  return `<div class="imp"><h4 class="one">Cet ordre seul</h4>${[["s", "Secteurs", 0], ["f", "Entreprises", 1], ["c", "Pays", 0]].map(([k, l, d]) => { const p = split(a, k), q = split(b, k), g = (y, n) => y.get(n) || 0, up = [...new Set([...p.keys(), ...q.keys()])].filter(n => n !== "Autres" && share(g(p, n), d) !== share(g(q, n), d)).sort((i, j) => Math.abs(g(q, j) - g(p, j)) - Math.abs(g(q, i) - g(p, i))).slice(0, 4).sort((i, j) => g(q, j) - g(p, j) - g(q, i) + g(p, i)); return `<div><h4>${l}</h4>${up.map(n => `<p><span>${esc(n)}</span><span class="num">${a ? `${share(g(p, n), d)} → ` : ""}<b>${share(g(q, n), d)}</b></span></p>`).join("")}</div>`; }).join("")}</div>`;
}

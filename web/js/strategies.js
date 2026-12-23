"use strict";
/* ==========================================================================
   Page Stratégies : on tire les barres, la courbe suit. Chaque stratégie est
   gardée et suivie avec les vrais cours à partir du jour de sa création.
   S.strat = [{u, name, w: {zone ou titre: poids}, log: [{d, w}]}]
   ========================================================================== */

const SK = ["us", "eu", "em", "jp", "cash"].filter(z => refOf(z));
const ST = {cur: 0, yrs: 10};                                   // stratégie affichée, période de la courbe (0 : suivi depuis la création)
const START = 10000;
const round1 = w => { const o = {}; Object.keys(w).forEach(k => { o[k] = Math.round(w[k] * 100) / 100; }); return o; };
const newStrat = (name, w) => ({u: uid(), name, w, log: [{d: today(), w: Object.assign({}, w)}]});
function seeds() {
  const base = w => Object.assign(Object.fromEntries(SK.map(z => [z, 0])), round1(w));
  return [newStrat("Équilibrée", base(equalRisk(ZKEYS))), newStrat("Sans États-Unis", base(withUS(0)))];
}

function renderStrat() {
  if (!S.strat || !S.strat.length) { S.strat = seeds(); save(); }
  ST.cur = Math.min(ST.cur, S.strat.length - 1);
  $("str").innerHTML = `<div class="wrap">${demoBar()}
    <div class="picks" id="picks"></div>
    <div class="board str"><section class="box" id="mixer"></section><section class="box" id="play"></section><section class="box" id="end"></section></div>${LEGAL}</div>`;
  bindDemo(); paintPicks(); paintMixer(); paintPlay();
}
RENDER.str = renderStrat;

/* ---------- mes stratégies ---------- */
function paintPicks() {
  $("picks").innerHTML = S.strat.map((s, i) => `<button class="pk" data-i="${i}" aria-pressed="${i === ST.cur}"><b>${esc(s.name)}</b><span class="lv num" data-l="${s.u}">…</span></button>`).join("")
    + (S.strat.length < 8 ? `<button class="pk new" id="add" aria-label="Nouvelle stratégie">+</button>` : "");
  $("picks").querySelectorAll("[data-i]").forEach(b => { b.onclick = () => { ST.cur = +b.dataset.i; paintPicks(); paintMixer(); paintPlay(); }; });
  if ($("add")) $("add").onclick = () => {
    const from = S.strat[ST.cur]; let n = S.strat.length + 1; while (S.strat.some(s => s.name === "Stratégie " + n)) n++;
    S.strat.push(newStrat("Stratégie " + n, Object.assign({}, from.w))); ST.cur = S.strat.length - 1; save(); renderStrat(); $("sName").select();
  };
  S.strat.forEach(s => live(s).then(p => {
    const el = document.querySelector(`[data-l="${s.u}"]`), v = p.length ? p[p.length - 1].y - 1 : 0; if (!el) return;
    el.innerHTML = p.length > 1 ? `<i class="${cls(v)}">${pct(v, 1)}</i> depuis le ${dmy(s.log[0].d).slice(0, 5)}` : "Départ aujourd'hui";
  }));
}

/* ---------- les barres ---------- */
function paintMixer() {
  const s = S.strat[ST.cur], P = portfolio(), now = measure(new Map(P.rows.map(x => [x.a.id, x.value]))), keys = SK.concat(Object.keys(s.w).filter(k => !ZONES[k] && BY.get(k)));
  const own = id => now ? now.items.filter(x => x[0].id === id).reduce((t, x) => t + x[1] / now.tot, 0) : 0;
  $("mixer").innerHTML = `<input class="sname" id="sName" value="${esc(s.name)}" maxlength="24" aria-label="Nom de la stratégie">
    ${keys.map(k => { const n = ZONES[k] || nick(BY.get(k)), m = ZONES[k] ? (now ? now.z[k] : 0) : own(k); return `<div class="sl" data-k="${k}"><i></i>${now ? `<u style="left:${(m * 100).toFixed(1)}%" title="Ton PEA : ${pctAbs(m, 0)}"></u>` : ""}<span>${esc(n)}</span><b class="num"></b>
      <input type="range" min="0" max="100" step="1" aria-label="${esc(n)}">${ZONES[k] ? "" : `<button class="ic" data-rm="${k}" aria-label="Retirer ${esc(n)}">×</button>`}</div>`; }).join("")}
    ${keys.length < SK.length + 4 ? pickerHTML(null, "Ajouter une action ou un ETF") : ""}
    <div class="mfoot">${now ? `<span class="mk2"><u></u>Ton PEA</span>` : "<span></span>"}${S.strat.length > 1 ? `<button class="link" id="sDel">Supprimer</button>` : ""}</div>`;
  $("mixer").querySelectorAll(".sl").forEach(el => { const r = el.querySelector("input"); r.oninput = () => { drag(s, el.dataset.k, +r.value / 100); syncMixer(s); paintPlay(true); }; r.onchange = () => keep(s); });
  $("mixer").querySelectorAll("[data-rm]").forEach(b => { b.onclick = () => { drag(s, b.dataset.rm, 0); delete s.w[b.dataset.rm]; keep(s); paintMixer(); paintPlay(); }; });
  $("sName").onchange = e => { s.name = e.target.value.trim() || s.name; save(); paintPicks(); };
  $("sName").onkeydown = e => { if (e.key === "Enter") e.target.blur(); };
  const pk = $("mixer").querySelector(".pick");
  if (pk) bindPicker(pk, a => { if (s.w[a.id] == null) { s.w[a.id] = 0; drag(s, a.id, 0.1); keep(s); } paintMixer(); paintPlay(); }, a => a.pea !== false && a.cat !== "Levier / short" && !isCash(a));
  if ($("sDel")) $("sDel").onclick = () => { const was = S.strat.slice(), at = ST.cur; S.strat = S.strat.filter(x => x !== s); ST.cur = Math.max(0, at - 1); save(); renderStrat(); undo("Stratégie supprimée", () => { S.strat = was; ST.cur = at; save(); renderStrat(); }); };
  syncMixer(s);
}
/* une barre bouge, les autres se partagent la différence dans les mêmes proportions */
function drag(s, k, v) {
  const o = Object.keys(s.w).filter(x => x !== k), sum = o.reduce((t, x) => t + s.w[x], 0), left = 1 - v;
  s.w[k] = v;
  if (sum > 1e-6) o.forEach(x => { s.w[x] *= left / sum; }); else { const z = o.filter(x => ZONES[x] && x !== "cash"); z.forEach(x => { s.w[x] = left / z.length; }); }
}
/* pourcentages entiers qui font toujours 100 */
function whole(w) {
  const k = Object.keys(w), o = {}, f = k.map(x => [x, w[x] * 100 - Math.floor(w[x] * 100 + 1e-9)]); let rest = 100;
  k.forEach(x => { o[x] = Math.floor(w[x] * 100 + 1e-9); rest -= o[x]; });
  f.sort((a, b) => b[1] - a[1]).slice(0, Math.max(0, rest)).forEach(([x]) => { o[x]++; });
  return o;
}
function syncMixer(s) {
  const o = whole(s.w);
  $("mixer").querySelectorAll(".sl").forEach(el => { const v = o[el.dataset.k] || 0, r = el.querySelector("input"); el.querySelector("i").style.width = v + "%"; el.querySelector("b").textContent = v + "\u00a0%"; if (document.activeElement !== r || +r.value !== v) r.value = v; });
}
/* enregistre : la nouvelle répartition compte à partir d'aujourd'hui, le parcours passé reste */
function keep(s) {
  const o = whole(s.w); Object.keys(o).forEach(k => { s.w[k] = o[k] / 100; });
  const l = s.log[s.log.length - 1], w = Object.assign({}, s.w);
  if (l.d === today()) l.w = w; else s.log.push({d: today(), w});
  save(); syncMixer(s); paintPicks();
}

/* ---------- la courbe ---------- */
let _pl = 0;
function paintPlay(fast) {
  const s = S.strat[ST.cur], P = portfolio(), items = stratItems(s.w), st = measure(new Map(items.map(([a, w]) => [a.id, w * START]))), now = measure(new Map(P.rows.map(x => [x.a.id, x.value]))), box = $("play");
  if (!box.firstChild || !fast) {
    box.innerHTML = `<div class="ptop"><div id="pNum"></div><div id="pSeg"></div></div><div class="pch"><canvas id="pCh"></canvas><p class="void" id="pMsg" hidden></p></div>`;
    $("end").innerHTML = `<dl class="pst" id="pSt"></dl><button class="btn primary big" id="apply">Passer à cette stratégie</button>`;
    $("pSeg").innerHTML = segHTML("yrs", [[0, "Suivi"], [1, "1 an"], [5, "5 ans"], [10, "10 ans"]], ST.yrs, "Période");
    bindSeg("yrs", v => { ST.yrs = +v; paintPlay(); });
    $("apply").onclick = () => openApply(s);
  }
  const col = (l, a, b, tip) => `<div title="${tip}"><dt>${l}</dt><dd class="num">${a}${b ? `<small>${b}</small>` : ""}</dd></div>`;
  $("pSt").innerHTML = KPI.map(([l, f, tip]) => col(l, f(st), now ? f(now) : "", tip)).join("");
  const id = ++_pl, draw = (a, b) => {
    if (id !== _pl || MODE !== "str") return;
    const e = x => x.length ? x[x.length - 1].y : null, line = (c, l) => `<span><i style="background:${c}"></i>${l}</span>`;
    $("pNum").innerHTML = `<strong class="num">${eur(e(a) || START)}</strong><div class="pk2">${line(C_ACC, esc(s.name))}${b && b.length ? `${line(C_NOW, "Ton PEA")}<em class="num">${eur(e(b))}</em>` : ""}</div><small>${ST.yrs ? `${eur(START)} placés il y a ${ST.yrs} an${ST.yrs > 1 ? "s" : ""}` : `${eur(START)} placés le ${dmy(s.log[0].d)}`}</small>`;
    const few = a.length < 2; $("pMsg").hidden = !few; $("pCh").style.visibility = few ? "hidden" : "";
    if (few) { $("pMsg").textContent = "Premier point au prochain jour de bourse"; return; }
    const sets = (b && b.length ? [{label: "Ton PEA", data: b, color: C_NOW}] : []).concat([{label: s.name, data: a, color: C_ACC}]), ch = charts.play;
    if (fast && ch && ch.canvas === $("pCh") && ch.data.datasets.length === sets.length) { sets.forEach((x, i) => { ch.data.datasets[i].data = x.data; }); ch.update("none"); }
    else lineChart("play", $("pCh"), sets, {fmt: eur, unit: " €", bare: true});
  };
  if (ST.yrs) {
    const from = Math.max(0, T - 1 - Math.round(ST.yrs * 52.18)), path = l => { const r = replay(l), o = [{x: weekMs(from), y: START}]; let v = START; for (let t = from + 1; t < T; t++) { v *= 1 + r[t]; o.push({x: weekMs(t), y: v}); } return o; };
    draw(path(items), now ? path(now.items) : null);
  } else Promise.all([live(s), livePea(s.log[0].d)]).then(([a, b]) => { const k = l => l.map(p => ({x: p.x, y: p.y * START})); draw(k(a), b ? k(b) : null); });
}

/* ---------- suivi : cours quotidiens depuis la création ---------- */
const wkday = d => { const x = new Date(d * 864e5).getUTCDay(); return x > 0 && x < 6; };
/* jours cotés après le départ, et cours de chaque titre ces jours-là */
function daily(assets, d0) {
  return Promise.all(assets.map(loadHist)).then(H => {
    const days = [...new Set(H.flatMap(h => h.d.filter(d => d > d0)))].filter(wkday).sort((a, b) => a - b);
    const px = H.map(h => { const o = new Map(); let i = 0; while (i + 1 < h.d.length && h.d[i + 1] <= d0) i++; o.set(d0, h.v[i]); days.forEach(d => { while (i + 1 < h.d.length && h.d[i + 1] <= d) i++; o.set(d, h.v[i]); }); return o; });
    return {days, at: (a, d) => px[assets.indexOf(a)].get(d)};
  });
}
const _live = new Map();
function live(s) {
  const key = JSON.stringify(s.log); if (_live.has(key)) return _live.get(key);
  const log = s.log.map(l => ({d: dayOf(l.d), it: stratItems(l.w)})), assets = [...new Set(log.flatMap(l => l.it.map(x => x[0])))], d0 = log[0].d;
  const p = daily(assets, d0).then(({days, at}) => {
    const out = [{x: d0 * 864e5, y: 1}]; let v = 1, prev = d0, k = 0;
    days.forEach(d => { while (k + 1 < log.length && log[k + 1].d < d) k++; v *= 1 + log[k].it.reduce((t, [a, w]) => t + w * (at(a, d) / at(a, prev) - 1), 0); prev = d; out.push({x: d * 864e5, y: v}); });
    return out;
  });
  _live.set(key, p);
  return p;
}
/* ton PEA sur la même période, sans l'effet des achats et des ventes */
function livePea(iso) {
  const tx = S.tx.filter(t => t.k !== "D" && BY.get(t.id)).map(t => ({d: dayOf(t.d), a: BY.get(t.id), q: t.k === "A" ? t.q : -t.q})).sort((x, y) => x.d - y.d), assets = [...new Set(tx.map(t => t.a))], d0 = dayOf(iso);
  if (!assets.length) return Promise.resolve(null);
  return daily(assets, d0).then(({days, at}) => {
    const q = new Map(), out = [{x: d0 * 864e5, y: 1}]; let v = 1, prev = d0, i = 0;
    days.forEach(d => {
      while (i < tx.length && tx[i].d < d) { q.set(tx[i].a, (q.get(tx[i].a) || 0) + tx[i].q); i++; }
      let a = 0, b = 0; q.forEach((n, x) => { a += n * at(x, prev); b += n * at(x, d); }); if (a > 0) v *= b / a;
      prev = d; out.push({x: d * 864e5, y: v});
    });
    return out;
  });
}

/* ---------- passer à une stratégie ---------- */
function openApply(s) {
  const dlg = $("dialog"), P = portfolio(), draw = () => {
    dlg.innerHTML = `<div class="apl"><label class="money"><span>À investir</span><input id="apB" inputmode="numeric" class="num" value="${S.set.add ? nf(S.set.add, 0) : ""}" placeholder="0">€</label><button class="close" id="apX" aria-label="Fermer">×</button></div><div id="apT"></div>`;
    $("apB").onchange = e => { S.set.add = Math.round(numOf(e.target.value)); save(); draw(); }; $("apB").onkeydown = e => { if (e.key === "Enter") e.target.blur(); };
    $("apX").onclick = closeAll;
    paintTodo(P, proposeFor(P, s.w, S.set), $("apT"), draw);
  };
  draw(); show("dialog");
}

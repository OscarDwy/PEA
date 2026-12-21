"use strict";
/* ==========================================================================
   Explorer : cartes, heatmap, risque et rendement, fiche d'un titre, comparateur
   ========================================================================== */

const PERIODS = [["D1", "1 j"], ["W1", "1 sem"], ["MTD", "MTD"], ["M1", "1 m"], ["M3", "3 m"], ["M6", "6 m"], ["YTD", "YTD"],
                 ["Y1", "1 an"], ["Y3", "3 ans"], ["Y5", "5 ans"], ["Y10", "10 ans"]];
const PLAB = Object.fromEntries([...PERIODS, ["SI", "Depuis l'origine"], ["A3", "3 ans ann."], ["A5", "5 ans ann."], ["A10", "10 ans ann."]]);
const CATS = ["Indice large", "Sectoriel", "Thématique", "Facteurs / taille", "Obligations / monétaire", "Levier / short", "Action"];
const SAT = new Set(["Sectoriel", "Thématique", "Facteurs / taille"]);
const AUM_STEPS = {etf: [0, 50e6, 100e6, 250e6, 500e6, 1e9, 3e9], act: [0, 5e8, 1e9, 5e9, 1e10, 5e10, 1e11]};

const E = {period: "Y1", q: "", sort: "perf", groupBy: "cat", view: "cards", uni: "etf", ter: 9, aum: 0, peaOnly: true,
           f: {zone: new Set(), cat: new Set(), sector: new Set(), repl: new Set(), type: new Set()},
           closed: new Set(), scH: 3, preset: "all", grp: true};
const picked = [];
const repChoice = new Map();
let heatSort = null;
const colorOf = id => SER[Math.max(0, picked.indexOf(id)) % SER.length];
const heldIds = () => new Set(portfolio().rows.map(r => r.a.id));

/* ---------- filtres ---------- */
const inUni = a => E.uni === "all" || a.k === E.uni;
const uniq = (list, k) => [...new Set(list.map(a => a[k] || "–"))].sort((x, y) => x.localeCompare(y, "fr"));

function buildFilters() {
  const pool = A.filter(inUni);
  const blocks = E.uni === "act" ? [["sector", "Secteur", uniq(pool, "sector")]]
    : [["zone", "Zone", uniq(pool, "zone")], ["cat", "Type", CATS.filter(c => pool.some(a => a.cat === c))]]
      .concat(E.uni === "etf" ? [["repl", "Réplication", uniq(pool, "repl")], ["type", "Distribution", uniq(pool, "type")]] : []);
  Object.values(E.f).forEach(s => s.clear());
  $("filters").innerHTML = blocks.map(([k, title, vals]) => {
    const cnt = {}; pool.forEach(a => { const v = a[k] || "–"; cnt[v] = (cnt[v] || 0) + 1; });
    return `<h4>${title}</h4>` + vals.filter(v => cnt[v]).map(v =>
      `<label class="opt"><input type="checkbox" data-k="${k}" value="${esc(v)}"> ${esc(v)}<span class="cnt">${cnt[v]}</span></label>`).join("");
  }).join("");
  $("filters").querySelectorAll("input").forEach(i => { i.onchange = () => { i.checked ? E.f[i.dataset.k].add(i.value) : E.f[i.dataset.k].delete(i.value); renderExplore(); }; });

  const g = E.uni === "act" ? [["sector", "Secteur"], ["", "Aucun"]] : [["cat", "Type"], ["zone", "Zone"], ["", "Aucun"]];
  if (!g.some(x => x[0] === E.groupBy)) E.groupBy = g[0][0];
  $("groupBy").innerHTML = g.map(([v, l]) => `<option value="${v}" ${v === E.groupBy ? "selected" : ""}>${l}</option>`).join("");

  $("terBox").hidden = E.uni === "act";
  $("grpWrap").hidden = E.uni === "act";
  $("aumH").textContent = E.uni === "act" ? "Capitalisation minimum" : "Encours minimum";
  const maxTer = Math.max(0.1, ...pool.map(a => a.ter || 0));
  const ter = $("ter"); ter.max = Math.ceil(maxTer * 20) / 20; ter.value = ter.max; E.ter = +ter.max;
  $("aum").value = 0; E.aum = 0;
  rangeLabels();
  $("pAll").textContent = `${pool.length} titres`;
  if (E.uni === "act" && (E.preset === "core" || E.preset === "sat")) setPreset("all");
  document.querySelectorAll('#presets [data-p="core"], #presets [data-p="sat"]').forEach(b => { b.hidden = E.uni === "act"; });
}
const aumSteps = () => AUM_STEPS[E.uni === "act" ? "act" : "etf"];
function rangeLabels() {
  $("terV").textContent = "≤ " + terF(+$("ter").value);
  $("aumV").textContent = +$("aum").value ? "≥ " + aumF(aumSteps()[+$("aum").value]) : "Tous";
}
function setPreset(p) {
  E.preset = p;
  document.querySelectorAll("#presets .preset").forEach(x => x.classList.toggle("on", x.dataset.p === p));
}
$("ter").oninput = () => { E.ter = +$("ter").value; rangeLabels(); renderExplore(); };
$("aum").oninput = () => { E.aum = aumSteps()[+$("aum").value]; rangeLabels(); renderExplore(); };
$("reset").onclick = () => { $("q").value = ""; E.q = ""; setPreset("all"); buildFilters(); renderExplore(); };
$("q").oninput = e => { E.q = e.target.value.trim().toLowerCase(); renderExplore(); };
$("sort").onchange = e => { E.sort = e.target.value; renderExplore(); };
$("groupBy").onchange = e => { E.groupBy = e.target.value; renderExplore(); };
$("grpShares").onchange = e => { E.grp = e.target.checked; renderExplore(); };
$("peaOnly").onchange = e => { E.peaOnly = e.target.checked; renderExplore(); };
document.querySelectorAll("#uni button").forEach(b => { b.onclick = () => {
  E.uni = b.dataset.u; document.querySelectorAll("#uni button").forEach(x => x.classList.toggle("on", x === b));
  buildFilters(); renderExplore(); }; });
document.querySelectorAll("#presets .preset").forEach(b => { b.onclick = () => { setPreset(b.dataset.p); renderExplore(); }; });
$("periods").innerHTML = PERIODS.map(([k, l]) => `<button class="chip ${k === E.period ? "on" : ""}" data-k="${k}">${l}</button>`).join("");
$("periods").querySelectorAll(".chip").forEach(b => { b.onclick = () => {
  E.period = b.dataset.k; $("periods").querySelectorAll(".chip").forEach(x => x.classList.toggle("on", x === b)); renderExplore(); }; });
document.querySelectorAll("#views .tab").forEach(t => { t.onclick = () => {
  E.view = t.dataset.v; document.querySelectorAll("#views .tab").forEach(x => x.classList.toggle("on", x === t)); renderExplore(); }; });

const siblings = a => FAM.get(a.fam).filter(x => x.id !== a.id);
function shareLabel(a) {
  if (/s\s*-\s*acc/i.test(a.name)) return "S-Acc";
  const same = FAM.get(a.fam).filter(x => x.type === a.type && !/s\s*-\s*acc/i.test(x.name)).length > 1;
  return (a.type || "?") + (same ? " " + a.ticker : "");
}
function filtered() {
  const held = heldIds();
  let l = A.filter(a => inUni(a)
    && (!E.q || [a.name, a.isin, a.ticker, a.bench, a.zone, a.cat, a.sector || ""].join(" ").toLowerCase().includes(E.q))
    && (!E.peaOnly || a.pea !== false)
    && Object.entries(E.f).every(([k, set]) => !set.size || set.has(a[k] || "–"))
    && (a.ter == null || a.ter <= E.ter + 1e-9) && (!E.aum || (a.aum || 0) >= E.aum)
    && (E.preset === "all" || (E.preset === "fav" && favs.has(a.id)) || (E.preset === "sat" && SAT.has(a.cat))
        || (E.preset === "core" && a.cat === "Indice large" && (a.ter == null ? 1 : a.ter) <= 0.25 && (a.aum || 0) >= 1e8)));
  if (E.grp && E.uni !== "act") {
    const score = a => (repChoice.get(a.fam) === a.id ? 4e15 : 0) + (held.has(a.id) ? 2e15 : 0) + (a.type === "Acc" && !/s\s*-\s*acc/i.test(a.name) ? 1e13 : 0) + (a.aum || 0);
    const best = new Map();
    l.forEach(a => { const b = best.get(a.fam); if (!b || score(a) > score(b)) best.set(a.fam, a); });
    l = l.filter(a => best.get(a.fam) === a);
  }
  return l;
}
function sorter() {
  const P = E.period;
  const nl = (f, dir) => (a, b) => { const x = f(a), y = f(b); if (!ok(x) && !ok(y)) return 0; if (!ok(x)) return 1; if (!ok(y)) return -1; return (x - y) * dir; };
  return {
    perf: nl(a => a.perf[P], -1), sh: nl(a => { const s = astats(a, 3); return s && s.sh; }, -1),
    vol: nl(a => { const s = astats(a, 1); return s && s.vol; }, 1), ter: nl(a => a.ter, 1), aum: nl(a => a.aum, -1),
    hi52: nl(a => a.mk.hi52, 1), name: (a, b) => a.name.localeCompare(b.name, "fr")
  }[E.sort];
}

/* ---------- rendu ---------- */
function renderExplore() {
  const list = filtered().sort(sorter());
  $("count").textContent = `${list.length} titre${list.length > 1 ? "s" : ""}`;
  const top = list.filter(a => ok(a.perf[E.period])).sort((a, b) => b.perf[E.period] - a.perf[E.period]).slice(0, 5);
  $("podium").innerHTML = top.map((a, i) => `<div class="pod" data-id="${a.id}">
    <div class="rk">N° ${i + 1} sur ${PLAB[E.period]}</div>
    <div class="nm" title="${esc(a.name)}">${esc(short(a.name))}</div>
    <div class="pv num ${cls(a.perf[E.period])}">${pct(a.perf[E.period], 1)}</div></div>`).join("");
  $("podium").querySelectorAll(".pod").forEach(p => { p.onclick = () => openDrawer(p.dataset.id); });
  $("vCards").hidden = E.view !== "cards"; $("vHeat").hidden = E.view !== "heat"; $("vScatter").hidden = E.view !== "scatter";
  if (E.view === "cards") renderCards(list);
  if (E.view === "heat") renderHeat(list);
  if (E.view === "scatter") renderScatter(list);
}
RENDER.explore = renderExplore;

function spark(a) {
  if (a._sp != null) return a._sp;
  const n = Math.min(53, a.w.length), v = a.w.slice(a.w.length - n);
  if (n < 4) return (a._sp = "");
  const mn = Math.min(...v), mx = Math.max(...v), W = 110, H = 38, p = 3;
  const X = i => (p + i / (n - 1) * (W - 2 * p)).toFixed(1), Y = x => (H - p - (x - mn) / ((mx - mn) || 1) * (H - 2 * p)).toFixed(1);
  const d = v.map((x, i) => (i ? "L" : "M") + X(i) + " " + Y(x)).join("");
  const c = v[n - 1] >= v[0] ? "#3fb950" : "#f85149";
  return (a._sp = `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${d}L${X(n - 1)} ${H}L${X(0)} ${H}Z" fill="${c}" opacity=".13"/><path d="${d}" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round"/></svg>`);
}
function tags(a) {
  const chips = [], t = [], mk = a.mk || {}, s1 = astats(a, 1);
  if (E.grp && a.k === "etf" && siblings(a).length)
    FAM.get(a.fam).forEach(x => chips.push(`<span class="sharechip ${x.id === a.id ? "on" : ""}" data-share="${x.id}" data-tip="Part ${esc(shareLabel(x))} : ${num(PX(x), 2)} €, TER ${terF(x.ter)}, encours ${aumF(x.aum)}">${esc(shareLabel(x))}</span>`));
  if (a.pea === false) t.push(`<span class="tag r" data-tip="Ce titre ne peut pas être logé dans un PEA.">Hors PEA</span>`);
  if (ok(mk.hi52) && mk.hi52 > -0.02) t.push(`<span class="tag g" data-tip="${TIP.hi52}">Proche du plus haut</span>`);
  else if (ok(mk.hi52) && mk.hi52 < -0.15) t.push(`<span class="tag r" data-tip="${TIP.hi52}">${pctAbs(mk.hi52, 0)} du plus haut</span>`);
  if (a.k === "etf" && ok(a.ter) && a.ter <= 0.15) t.push(`<span class="tag g" data-tip="${TIP.ter}">Frais bas</span>`);
  if (a.k === "etf" && (a.aum || 0) < 1e8) t.push(`<span class="tag y" data-tip="${TIP.aum}">Petit encours</span>`);
  if (s1 && s1.vol > 0.25) t.push(`<span class="tag r" data-tip="${TIP.vol}">Très volatil</span>`);
  if (a.esg) t.push(`<span class="tag" data-tip="Indice avec filtre ESG ou climat.">ESG</span>`);
  return chips.concat(t.slice(0, Math.max(1, 3 - chips.length))).join("");
}
function card(a, held) {
  const v = a.perf[E.period], s1 = astats(a, 1), s3 = astats(a, 3);
  const meta = a.k === "act" ? [a.ticker, a.sector, a.country] : [a.ticker, a.zone, a.repl, a.type];
  return `<div class="card ${picked.includes(a.id) ? "picked" : ""} ${held.has(a.id) ? "held" : ""}" data-id="${a.id}">
    <button class="star ${favs.has(a.id) ? "on" : ""}" title="Suivre">★</button>
    <button class="add" title="Ajouter à la comparaison">${picked.includes(a.id) ? "✓" : "+"}</button>
    <div class="nm" title="${esc(a.name)}">${esc(short(a.name))}</div>
    <div class="meta">${meta.filter(Boolean).map(esc).join(" · ")}</div>
    <div class="tags">${tags(a)}</div>
    <div class="bigrow"><div class="big num ${cls(v)}"><small>${PLAB[E.period]}</small>${pct(v, 1)}</div>${spark(a)}</div>
    <div class="stats num">
      <div data-tip="${TIP.ytd}"><span>YTD</span><b class="${cls(a.perf.YTD)}">${pct(a.perf.YTD, 1)}</b></div>
      <div data-tip="${TIP.vol}"><span>Vol. 1 an</span>${pctAbs(s1 && s1.vol)}</div>
      <div data-tip="${TIP.sharpe}"><span>Sharpe 3 a</span>${num(s3 && s3.sh)}</div>
      ${a.k === "act" ? `<div class="tipr" data-tip="${TIP.cap}"><span>Capi.</span>${aumF(a.aum)}</div>` : `<div class="tipr" data-tip="${TIP.ter}"><span>TER</span>${terF(a.ter)}</div>`}
    </div></div>`;
}
function renderCards(list) {
  const el = $("vCards");
  if (!list.length) { el.innerHTML = `<div class="empty">Aucun titre ne correspond aux filtres.</div>`; return; }
  const held = heldIds(), groups = new Map();
  if (!E.groupBy) groups.set("", list);
  else {
    const order = E.groupBy === "cat" ? CATS : uniq(list, E.groupBy);
    order.forEach(g => { const l = list.filter(a => (a[E.groupBy] || "–") === g); if (l.length) groups.set(g, l); });
  }
  el.innerHTML = [...groups].map(([g, l]) => `<div class="group ${E.closed.has(g) ? "closed" : ""}" data-g="${esc(g)}">
    ${g ? `<div class="ghead"><span class="caret">▾</span>${esc(g)} <span class="muted" style="font-weight:400">${l.length}</span></div>` : ""}
    <div class="grid">${l.map(a => card(a, held)).join("")}</div></div>`).join("");
  el.querySelectorAll(".ghead").forEach(h => { h.onclick = () => {
    const g = h.parentElement.dataset.g; E.closed.has(g) ? E.closed.delete(g) : E.closed.add(g); h.parentElement.classList.toggle("closed"); }; });
  el.onclick = ev => {
    const c = ev.target.closest(".card"); if (!c) return;
    const sh = ev.target.closest("[data-share]");
    if (sh) { repChoice.set(BY.get(sh.dataset.share).fam, sh.dataset.share); renderExplore(); return; }
    if (ev.target.closest(".add")) return togglePick(c.dataset.id);
    if (ev.target.closest(".star")) return toggleFav(c.dataset.id);
    openDrawer(c.dataset.id);
  };
}
function toggleFav(id) {
  favs.has(id) ? favs.delete(id) : favs.add(id); save();
  $("favN").textContent = favs.size;
  document.querySelectorAll(`.card[data-id="${id}"] .star`).forEach(b => b.classList.toggle("on", favs.has(id)));
  if (E.preset === "fav") renderExplore();
}
$("favN").textContent = favs.size;

/* ---------- heatmap ---------- */
function renderHeat(list) {
  const cols = [...PERIODS.map(p => p[0]), "A3", "A5"];
  const val = (a, k) => k === "VOL" ? (astats(a, 1) || {}).vol : k === "SH" ? (astats(a, 3) || {}).sh : a.perf[k];
  const rows = heatSort ? [...list].sort((a, b) => { const x = val(a, heatSort), y = val(b, heatSort);
    if (!ok(x) && !ok(y)) return 0; if (!ok(x)) return 1; if (!ok(y)) return -1; return heatSort === "VOL" ? x - y : y - x; }) : list;
  const scale = {}; [...cols, "SH"].forEach(k => { scale[k] = Math.max(...list.map(a => Math.abs(val(a, k) || 0)), 1e-6); });
  const bg = (v, k) => { if (!ok(v)) return "transparent"; const x = Math.min(1, Math.abs(v) / scale[k]);
    return v >= 0 ? `rgba(46,160,67,${(0.06 + x * 0.6).toFixed(2)})` : `rgba(218,54,51,${(0.06 + x * 0.6).toFixed(2)})`; };
  const th = (k, l, extra) => `<th data-k="${k}" class="${heatSort === k ? "on" : ""} ${extra || ""}">${l}${heatSort === k ? " ▼" : ""}</th>`;
  $("heat").innerHTML = `<thead><tr><th class="n">Titre</th>${cols.map(k => th(k, PLAB[k])).join("")}${th("VOL", "Vol. 1 an", "sep")}${th("SH", "Sharpe 3 ans")}</tr></thead>
    <tbody>${rows.map(a => `<tr data-id="${a.id}"><td class="n" title="${esc(a.name)}">${esc(short(a.name))}</td>
      ${cols.map(k => `<td class="num" style="background:${bg(a.perf[k], k)}">${pct(a.perf[k], 1)}</td>`).join("")}
      <td class="num sep">${pctAbs(val(a, "VOL"))}</td><td class="num" style="background:${bg(val(a, "SH"), "SH")}">${num(val(a, "SH"))}</td></tr>`).join("")}</tbody>`;
  $("heat").querySelectorAll("th[data-k]").forEach(h => { h.onclick = () => { heatSort = heatSort === h.dataset.k ? null : h.dataset.k; renderHeat(list); }; });
  $("heat").querySelectorAll("tbody tr").forEach(tr => { tr.onclick = () => openDrawer(tr.dataset.id); });
}

/* ---------- risque et rendement ---------- */
function renderScatter(list) {
  const ctrl = $("scCtrl");
  ctrl.innerHTML = [[1, "1 an"], [3, "3 ans"], [5, "5 ans"]].map(([k, l]) => `<button class="chip ${E.scH === k ? "on" : ""}" data-h="${k}">${l}</button>`).join("")
    + `<span class="muted" style="margin-left:10px;font-size:12px">Horizontalement la volatilité, verticalement le rendement moyen annualisé. Plus un point est en haut à gauche, meilleur est son Sharpe. Clic sur un point pour ouvrir la fiche.</span>`;
  ctrl.querySelectorAll(".chip").forEach(b => { b.onclick = () => { E.scH = +b.dataset.h; renderScatter(list); }; });
  const held = heldIds();
  const pt = a => { const s = astats(a, E.scH); return s ? {x: s.vol * 100, y: s.mu * 100, id: a.id, name: short(a.name), sh: s.sh} : null; };
  const mk = (label, color, f, r) => ({label, backgroundColor: color, borderColor: "#1a212b", borderWidth: 1.5, pointRadius: r, pointHoverRadius: r + 3, data: list.filter(f).map(pt).filter(Boolean)});
  const ds = [mk("ETF", SER[0], a => a.k === "etf" && !held.has(a.id), 5), mk("Actions", SER[1], a => a.k === "act" && !held.has(a.id), 5),
              mk("Dans mon portefeuille", SER[2], a => held.has(a.id), 8)].filter(d => d.data.length);
  killChart("sc");
  charts.sc = new Chart($("sc"), {type: "scatter", data: {datasets: ds},
    options: {responsive: true, maintainAspectRatio: false, animation: false,
      plugins: {legend: {position: "bottom"}, tooltip: {callbacks: {label: c => `${c.raw.name} : rendement ${num(c.raw.y, 1)} %, volatilité ${num(c.raw.x, 1)} %, Sharpe ${num(c.raw.sh)}`}}},
      scales: {x: {title: {display: true, text: "Volatilité (%)"}}, y: {title: {display: true, text: "Rendement moyen annualisé (%)"}}},
      onClick: (ev, els) => { if (els.length) openDrawer(ds[els[0].datasetIndex].data[els[0].index].id); },
      onHover: (ev, els) => { ev.native.target.style.cursor = els.length ? "pointer" : "default"; }}});
}

/* ---------- panier de comparaison ---------- */
function togglePick(id) {
  const i = picked.indexOf(id);
  if (i >= 0) picked.splice(i, 1);
  else { if (picked.length >= 8) return toast("8 titres au maximum dans une comparaison"); picked.push(id); }
  document.querySelectorAll(`.card[data-id="${id}"]`).forEach(c => { c.classList.toggle("picked", picked.includes(id)); c.querySelector(".add").textContent = picked.includes(id) ? "✓" : "+"; });
  renderTray();
  const d = $("drawer"); if (d.classList.contains("show") && d.dataset.id === id) openDrawer(id);
}
function renderTray() {
  $("tray").classList.toggle("show", picked.length > 0);
  $("pills").innerHTML = picked.map(i => `<div class="pill"><b style="background:${colorOf(i)}"></b><span>${esc(short(BY.get(i).name))}</span><button data-i="${i}" aria-label="Retirer">×</button></div>`).join("");
  $("pills").querySelectorAll("button").forEach(b => { b.onclick = () => togglePick(b.dataset.i); });
  $("trayGo").textContent = picked.length === 1 ? (BY.get(picked[0]).k === "etf" ? "Comparer à son indice" : "Voir") : `Comparer (${picked.length})`;
}
$("fltToggle").onclick = e => { const o = e.target.closest("aside").classList.toggle("open"); e.target.setAttribute("aria-expanded", o); e.target.textContent = o ? "Masquer les filtres" : "Filtres et tri"; };
$("trayClear").onclick = () => { [...picked].forEach(togglePick); };
$("trayGo").onclick = () => openCompare();

/* ---------- outils graphiques ---------- */
const WINDOWS = [["M6", "6 m"], ["YTD", "YTD"], ["Y1", "1 an"], ["Y3", "3 ans"], ["Y5", "5 ans"], ["Y10", "10 ans"], ["MAX", "Max"]];
function windowStart(lastDay, w) {
  if (w === "MAX") return -Infinity;
  const d = new Date(lastDay * 864e5);
  if (w === "YTD") return Date.UTC(d.getUTCFullYear() - 1, 11, 31) / 864e5;
  const [y, m] = {M6: [0, 6], Y1: [1, 0], Y3: [3, 0], Y5: [5, 0], Y10: [10, 0]}[w];
  return Date.UTC(d.getUTCFullYear() - y, d.getUTCMonth() - m, d.getUTCDate()) / 864e5;
}
function rebased(days, vals, start) {
  let i = 0; while (i < days.length && days[i] < start) i++;
  if (i >= days.length) return [];
  const b = vals[i], out = [];
  for (; i < days.length; i++) out.push({x: days[i] * 864e5, y: vals[i] / b * 100});
  return out;
}
const winButtons = cur => WINDOWS.map(([k, l]) => `<button class="chip ${k === cur ? "on" : ""}" data-w="${k}">${l}</button>`).join("");

/* ---------- fiche d'un titre ---------- */
let dWin = "Y1", dBench = true;
function riskTable(a) {
  const st = [1, 3, 5].map(y => astats(a, y));
  const row = (l, f, tip) => `<tr><td>${l} ${tip ? q(tip) : ""}</td>${st.map((s, i) => `<td class="num">${f(s, String([1, 3, 5][i]))}</td>`).join("")}</tr>`;
  return `<table class="ct"><tr><th></th><th>1 an</th><th>3 ans</th><th>5 ans</th></tr>
    ${row("Sharpe", s => num(s && s.sh), "sharpe")}${row("Volatilité", s => pctAbs(s && s.vol), "vol")}
    ${row("Rendement moyen", s => pct(s && s.mu, 1), "mu")}${row("Perte max", (s, y) => pctAbs(a.mdd[y]), "mdd")}</table>`;
}
function openDrawer(id) {
  const a = BY.get(id), d = $("drawer");
  if (!a) return;
  d.dataset.id = id;
  const inPick = picked.includes(id), act = a.k === "act";
  const perfKeys = ["D1", "W1", "MTD", "M1", "M3", "M6", "YTD", "Y1", "Y3", "Y5", "Y10", "SI"];
  d.innerHTML = `<button class="close" data-x aria-label="Fermer">×</button>
    <div class="dh">${esc(a.name)}</div>
    <div class="muted" style="font-size:12px">${esc(a.ticker)} · ${a.isin} · <span data-tip="${pxSrc(a)}">${num(PX(a), 2)} ${esc(a.ccy)}</span>${a.k === "etf" && a.mkt ? ` · VL ${num(a.px, 2)} au ${dmy(a.navDate)}` : ""}</div>
    <div class="badges">${act ? `<span class="badge">Action</span><span class="badge">${esc(a.sector)}</span><span class="badge">${esc(a.country)}</span><span class="badge">Capitalisation ${aumF(a.aum)}</span>`
      : `<span class="badge">${esc(a.cat)}</span><span class="badge">${esc(a.zone)}</span><span class="badge">${esc(a.repl)}</span><span class="badge">${esc(a.type)}</span>
         <span class="badge">TER ${terF(a.ter)}</span><span class="badge">Encours ${aumF(a.aum)}</span>`}
      <span class="badge ${a.pea === false ? "no" : ""}">${a.pea === false ? "Non éligible au PEA" : a.pea ? "Éligible PEA" : "Éligibilité PEA à vérifier"}</span>
      ${a.free ? `<span class="badge" data-tip="${FEES.text}">0 € de frais à l'achat</span>` : ""}
      ${a.url ? `<span class="badge"><a href="${a.url}" target="_blank" rel="noopener">Fiche Amundi</a></span>` : ""}</div>
    <div class="actions" style="margin-top:0">
      <button class="btn ${inPick ? "" : "primary"}" data-pick>${inPick ? "Retirer de la comparaison" : "Comparer"}</button>
      <button class="btn" data-sim>Ajouter au simulateur</button>
      <button class="btn quiet" data-fav>${favs.has(id) ? "★ Suivi" : "☆ Suivre"}</button>
      <button class="btn quiet" data-excl data-tip="Écarte ce titre, et les autres parts du même indice, des propositions de l'onglet Investir. Réversible dans « Mes critères ».">${S.set.crit.excl.includes(id) ? "Écarté des propositions · rétablir" : "Ne plus me le proposer"}</button></div>
    <div class="sect"><h3>Évolution <span class="src">${esc(a.bench)}</span></h3>
      <div class="ctrl">${winButtons(dWin)}${act ? "" : `<label><input type="checkbox" data-bench ${dBench ? "checked" : ""}> Indice</label>`}</div>
      <div class="chartbox"><canvas id="dChart"></canvas></div></div>
    <div class="sect"><h3>Performances</h3><div class="kpis num">${perfKeys.map(k =>
      `<div class="kpi"><span>${PLAB[k]}</span><b class="${cls(a.perf[k])}">${pct(a.perf[k], 1)}</b></div>`).join("")}</div></div>
    <div class="sect"><h3>Risque et rendement</h3>${riskTable(a)}
      ${a.proxy ? `<p class="note">Créé le ${dmy(a.start)}. Avant cette date, les calculs de risque utilisent l'historique de « ${esc(short(a.proxy))} », qui suit le même indice.</p>` : ""}</div>
    <div class="sect"><h3>Repères de marché</h3><div class="kpis num">
      <div class="kpi" data-tip="${TIP.hi52}"><span>Plus haut 52 sem.</span><b class="${cls(a.mk.hi52)}">${pct(a.mk.hi52, 1)}</b></div>
      <div class="kpi" data-tip="${TIP.lo52}"><span>Plus bas 52 sem.</span><b class="${cls(a.mk.lo52)}">${pct(a.mk.lo52, 1)}</b></div>
      <div class="kpi" data-tip="${TIP.ath}"><span>Plus haut historique</span><b class="${cls(a.mk.ath)}">${pct(a.mk.ath, 1)}</b></div>
      <div class="kpi tipr" data-tip="${TIP.ma200}"><span>Moyenne 200 j</span><b class="${cls(a.mk.ma200)}">${pct(a.mk.ma200, 1)}</b></div></div></div>
    <div class="sect"><h3>Années civiles</h3><div class="kpis num">${[...DATA.years].reverse().filter(y => ok(a.cal[y])).map(y =>
      `<div class="kpi"><span>${y}</span><b class="${cls(a.cal[y])}">${pct(a.cal[y], 1)}</b></div>`).join("") || '<span class="muted">Pas encore d\'année complète.</span>'}</div></div>
    ${act ? "" : `<div class="sect"><h3>Top 10 <span class="src">${a.topSrc ? a.topSrc : ""}${a.bdDate ? " au " + dmy(a.bdDate) : ""}</span></h3>${barsHTML(a.top10)}</div>
    <div class="two">
      <div class="sect"><h3>Secteurs <span class="src">${a.secSrc || ""}</span></h3>${barsHTML(a.sectors.slice(0, 12))}</div>
      <div class="sect"><h3>Pays <span class="src">${a.ctySrc || ""}</span></h3>${barsHTML(a.countries.slice(0, 12))}</div>
    </div>`}
    ${siblings(a).length ? `<div class="sect"><h3>Autres parts du même indice</h3><div class="famlist">${siblings(a).map(x =>
      `<div class="r" data-open="${x.id}"><span>${esc(short(x.name))} <span class="muted">· ${esc(x.type)}</span></span>
       <span class="num muted">${num(PX(x), 2)} € · TER ${terF(x.ter)} · ${aumF(x.aum)}</span></div>`).join("")}</div></div>` : ""}`;
  const draw = h => {
    if (d.dataset.id !== id || !$("dChart")) return;
    const s = windowStart(h.d[h.d.length - 1], dWin);
    const series = [{label: short(a.name), data: rebased(h.d, h.v, s), color: SER[0]}];
    if (!act && dBench && h.bd && h.bd.length) series.push({label: "Indice", data: rebased(h.bd, h.bv, Math.max(s, h.d[0])), color: GREY, dash: true});
    lineChart("d", $("dChart"), series);
  };
  const redraw = () => loadHist(a).then(draw);
  d.querySelectorAll("[data-w]").forEach(b => { b.onclick = () => { dWin = b.dataset.w; d.querySelectorAll("[data-w]").forEach(x => x.classList.toggle("on", x === b)); redraw(); }; });
  const cb = d.querySelector("[data-bench]"); if (cb) cb.onchange = ev => { dBench = ev.target.checked; redraw(); };
  d.querySelector("[data-pick]").onclick = () => togglePick(id);
  d.querySelector("[data-fav]").onclick = () => { toggleFav(id); openDrawer(id); };
  d.querySelector("[data-sim]").onclick = () => { addToScenario(id); closeAll(); };
  d.querySelector("[data-excl]").onclick = () => {
    const c = S.set.crit, was = c.excl.includes(id);
    c.excl = was ? c.excl.filter(x => x !== id) : c.excl.concat(id); save();
    toast(was ? "Ce titre peut de nouveau être proposé" : "Ce titre ne sera plus proposé");
    if (MODE === "inv") RENDER.inv();
    openDrawer(id);
  };
  d.querySelectorAll("[data-open]").forEach(r => { r.onclick = () => openDrawer(r.dataset.open); });
  d.querySelector("[data-x]").onclick = closeAll;
  show("drawer"); d.scrollTop = 0;
  redraw();
}

/* ---------- comparateur ---------- */
let cWin = "Y3", cBench = false;
function overlapHTML(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const m = new Set(list[j].top10.map(x => x[0])), ov = list[i].top10.filter(x => m.has(x[0])).map(x => x[0]), same = list[i].fam === list[j].fam;
    out.push(`<div class="alert ${same || ov.length >= 5 ? "w" : ""}"><b>${esc(short(list[i].name))}</b> et <b>${esc(short(list[j].name))}</b> :
      ${same ? "même indice. " : ""}${ov.length ? `${ov.length} société${ov.length > 1 ? "s" : ""} en commun dans les top 10 (${ov.slice(0, 4).map(esc).join(", ")}${ov.length > 4 ? "…" : ""})` : "aucune société commune dans les top 10"}</div>`);
  }
  return `<div class="alerts">${out.join("")}</div>`;
}
function openCompare() {
  const list = picked.map(i => BY.get(i)); if (!list.length) return;
  const solo = list.length === 1, m = $("modal");
  const head = `<tr><th></th>${list.map(a => `<th><span class="dot" style="background:${colorOf(a.id)}"></span>${esc(short(a.name))}</th>`).join("")}</tr>`;
  const tr = (label, f, fmt, best, colr) => {
    const vals = list.map(f), valid = vals.filter(ok);
    if (!valid.length) return "";
    const b = best && valid.length > 1 ? (best === "max" ? Math.max(...valid) : Math.min(...valid)) : null;
    return `<tr><td>${label}</td>${vals.map(v => `<td class="num ${colr ? cls(v) : ""} ${v === b ? "best" : ""}">${fmt(v)}</td>`).join("")}</tr>`;
  };
  const st = (a, y) => astats(a, y) || {};
  m.innerHTML = `<button class="close" data-x aria-label="Fermer">×</button>
    <div class="dh">${solo ? esc(short(list[0].name)) + (list[0].k === "etf" ? " face à son indice" : "") : "Comparaison de " + list.length + " titres"}</div>
    <div class="muted" style="font-size:12px;margin-bottom:6px">${solo ? esc(list[0].bench) : "En gras, la meilleure valeur de chaque ligne."}</div>
    <div class="sect"><h3>Évolution, base 100</h3>
      <div class="ctrl">${winButtons(cWin)}${solo ? "" : `<label><input type="checkbox" data-bench ${cBench ? "checked" : ""}> Afficher les indices</label>`}</div>
      <div class="chartbox tall"><canvas id="cChart"></canvas></div></div>
    <div class="two">
      <div class="sect"><h3>Performances</h3><table class="ct">${head}${["D1", "W1", "MTD", "M1", "M3", "M6", "YTD", "Y1", "Y3", "Y5", "Y10", "A3", "A5", "SI"]
        .map(k => tr(PLAB[k], a => a.perf[k], v => pct(v, 1), "max", true)).join("")}</table></div>
      <div><div class="sect"><h3>Risque et frais</h3><table class="ct">${head}
        ${tr(`Sharpe 3 ans ${q("sharpe")}`, a => st(a, 3).sh, v => num(v), "max")}${tr("Sharpe 5 ans", a => st(a, 5).sh, v => num(v), "max")}
        ${tr(`Volatilité 1 an ${q("vol")}`, a => st(a, 1).vol, pctAbs, "min")}${tr("Volatilité 3 ans", a => st(a, 3).vol, pctAbs, "min")}
        ${tr(`Perte max 3 ans ${q("mdd")}`, a => a.mdd["3"], pctAbs, "max")}${tr("Plus haut 52 sem.", a => a.mk.hi52, v => pct(v, 1), "max")}
        ${tr("TER", a => a.ter, terF, "min")}${tr("Encours ou capitalisation", a => a.aum, aumF, "max")}</table></div>
        <div class="sect"><h3>Années civiles</h3><table class="ct">${head}${[...DATA.years].reverse().map(y => tr(y, a => a.cal[y], v => pct(v, 1), "max", true)).join("")}</table></div></div>
    </div>
    ${solo ? "" : `<div class="two"><div class="sect"><h3>Corrélations sur 1 an ${q("corr")}</h3>${corrTable(list)}</div>
      <div class="sect"><h3>Sociétés en commun</h3>${overlapHTML(list)}</div></div>`}
    <div class="sect"><h3>Top 10</h3><div class="cols" style="grid-template-columns:repeat(${Math.min(list.length, 4)},1fr)">
      ${list.map(a => `<div class="colbox"><h4><span class="dot" style="background:${colorOf(a.id)}"></span>${esc(short(a.name))}</h4>${barsHTML(a.top10)}</div>`).join("")}</div></div>
    <div class="two">
      <div class="sect"><h3>Secteurs</h3><div class="chartbox tall"><canvas id="cSec"></canvas></div></div>
      <div class="sect"><h3>Pays</h3><div class="chartbox tall"><canvas id="cCty"></canvas></div></div>
    </div>`;
  const draw = hs => {
    if (!$("cChart")) return;
    const last = Math.max(...hs.map(h => h.d[h.d.length - 1]));
    const s = Math.max(windowStart(last, cWin), ...hs.map(h => h.d[0]));
    const series = [];
    list.forEach((a, i) => {
      series.push({label: short(a.name), data: rebased(hs[i].d, hs[i].v, s), color: colorOf(a.id)});
      if ((solo || cBench) && hs[i].bd && hs[i].bd.length) series.push({label: "Indice" + (solo ? "" : " " + short(a.name)), data: rebased(hs[i].bd, hs[i].bv, s), color: solo ? GREY : colorOf(a.id), dash: true});
    });
    lineChart("c", $("cChart"), series);
  };
  const redraw = () => Promise.all(list.map(loadHist)).then(draw);
  m.querySelectorAll("[data-w]").forEach(b => { b.onclick = () => { cWin = b.dataset.w; m.querySelectorAll("[data-w]").forEach(x => x.classList.toggle("on", x === b)); redraw(); }; });
  const cb = m.querySelector("[data-bench]"); if (cb) cb.onchange = ev => { cBench = ev.target.checked; redraw(); };
  m.querySelector("[data-x]").onclick = closeAll;
  show("modal"); m.scrollTop = 0; redraw();
  [["cSec", "sectors"], ["cCty", "countries"]].forEach(([cid, field]) => {
    const tot = new Map(); list.forEach(a => a[field].forEach(([k, w]) => tot.set(k, (tot.get(k) || 0) + w)));
    const labels = [...tot.entries()].sort((x, y) => y[1] - x[1]).slice(0, 12).map(x => x[0]);
    groupedBars(cid, $(cid), labels, list.map(a => ({label: short(a.name), color: colorOf(a.id), map: new Map(a[field])})));
  });
}

buildFilters();

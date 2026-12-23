"use strict";
/* ==========================================================================
   Page Améliorer : trois réglages, avant et après, ordres à passer
   ========================================================================== */

function renderAm() {
  const P = portfolio(), p = S.set.prof, near = (v, l) => l.reduce((b, x) => Math.abs(x - v * 100) < Math.abs(b - v * 100) ? x : b), f = (l, h) => `<div class="f"><span>${l}</span>${h}</div>`;
  const dds = [10, 15, 20, 25, 30], uss = [0, 10, 20, 30, 40, 60];
  $("am").innerHTML = `<div class="wrap">${demoBar()}
    <section class="setbar" aria-label="Réglages">
      ${f("À investir", `<label class="money"><input id="budget" inputmode="numeric" class="num" aria-label="Montant à investir" value="${S.set.add ? nf(S.set.add, 0) : ""}" placeholder="0">€</label>`)}
      ${f("États-Unis", segHTML("sUS", uss.map(v => [v, `${v}\u00a0%`, equityShare(v / 100, p.dd) == null]), near(p.us, uss), "Part des États-Unis"))}
      ${f("Perte max en krach", segHTML("sDD", dds.map(v => [v, `-${v}\u00a0%`, equityShare(p.us, v / 100) == null]), near(p.dd, dds), "Perte maximale acceptée"))}
      ${f("Convictions", `<button class="money as" id="convs">${p.conv.map(c => BY.get(c.id)).filter(Boolean).map(a => esc(nick(a))).join(", ") || "Ajouter"}</button>`)}</section>
    <div class="board am"><section class="box" id="cmp"></section><section class="box" id="todo"></section></div>${LEGAL}</div>`;
  const up = g => { g(); save(); renderAm(); }, b = $("budget");
  b.onchange = () => up(() => { S.set.add = Math.round(numOf(b.value)); }); b.onkeydown = e => { if (e.key === "Enter") b.blur(); };
  bindSeg("sUS", v => up(() => { p.us = v / 100; })); bindSeg("sDD", v => up(() => { p.dd = v / 100; }));
  $("convs").onclick = openConv; bindDemo();
  const now = measure(new Map(P.rows.map(x => [x.a.id, x.value]))), o = propose(P, S.set);
  paintCmp(now, o && o.st); paintTodo(P, o);
}
RENDER.am = renderAm;

/* ---------- avant / après ---------- */
function paintCmp(now, st) {
  const d = UI.cmp === "f" ? 1 : 0, rows = topRows([split(now, UI.cmp), split(st, UI.cmp)], UI.cmp === "f" ? 10 : 12, UI.cmp !== "f"), max = Math.max(0.01, ...rows.flatMap(x => x.v));
  const side = (v, m, k, dd) => `<span class="c ${k}"><span class="t"><i style="width:${barW(v, m)}%"></i></span><b class="num">${share(v, dd)}</b></span>`;
  const line = (n, a, b, m, dd, tip) => `<div class="cr"><span class="n" ${tip ? `title="${tip}"` : ""}>${esc(n)}</span>${side(a, m, "a", dd)}${side(b, m, "z", dd)}</div>`;
  $("cmp").innerHTML = `<div class="boxh"><h2>Avant, après</h2>${segHTML("cSeg", [["z", "Zones"], ["s", "Secteurs"], ["f", "Entreprises"]], UI.cmp, "Répartition par")}</div>
    <div><div class="cr head"><span class="n"></span>
      <span class="c a"><strong>Aujourd'hui</strong><em class="num">${now ? eur(now.tot) : "–"}</em></span><span class="c z"><strong>Proposé</strong><em class="num">${st ? eur(st.tot) : "–"}</em></span></div>
    ${rows.map(x => line(x.n, x.v[0], x.v[1], max, d)).join("")}
    <div class="cgap"></div>${KPI.map(([l, f, tip]) => `<div class="cr k"><span class="n" title="${tip}">${l}</span><span class="c a"><b class="num">${now ? f(now) : "–"}</b></span><span class="c z"><b class="num">${st ? f(st) : "–"}</b></span></div>`).join("")}</div>`;
  bindSeg("cSeg", v => { UI.cmp = v; paintCmp(now, st); });
}

/* ---------- ordres (affichés ici et depuis une stratégie) ---------- */
function paintTodo(P, o, el, again) {
  el = el || $("todo"); again = again || renderAm;
  const names = l => l.map(id => esc(nick(BY.get(id)))).join(", ");
  const msg = (t, h) => { el.innerHTML = `<h2>À faire</h2><p class="void">${t}</p>${h || ""}`; };
  if (!o) { msg("Montant ou lignes à saisir", `<button class="btn" id="toLines">Saisir mes lignes</button>`); $("toLines").onclick = () => { closeAll(); setMode("pf"); }; return; }
  if (o.small) return msg("Montant trop faible pour cette répartition");
  if (o.clash) return msg("Réglages incompatibles entre eux", S.set.prof.conv.length ? `<p class="void">Convictions à réduire, ou perte max à augmenter</p>` : "");
  if (o.locked) { msg(`Impossible en gardant ${names(o.locked)}`, `<button class="btn primary" id="unlock">Déverrouiller</button>`); $("unlock").onclick = () => { S.set.locks = []; save(); again(); }; return; }
  if (!o.orders.length) return msg("Rien, ton PEA correspond déjà");
  const grp = (k, t) => { const l = o.orders.filter(x => x.k === k); return l.length ? `<h3><span>${t}</span><span class="num">${eur(l.reduce((s, x) => s + x.amt, 0))}</span></h3>${l.map(x => `<div class="od"><div><button class="link" data-open="${x.a.id}">${esc(nick(x.a))}</button><small>${esc(x.a.ticker)}${isCash(x.a) && x.a.perf.Y1 != null ? `, ${pct(x.a.perf.Y1, 1)} sur 1 an` : ""}</small></div><span class="num">${num(x.n, x.n % 1 ? 2 : 0)} part${x.n >= 2 ? "s" : ""}</span><b class="num">${eur(x.amt)}</b></div>`).join("")}` : ""; };
  el.innerHTML = `<h2>À faire</h2>${grp("V", "Vendre")}${grp("A", "Acheter")}
    <dl class="tf"><div><dt>Courtage</dt><dd class="num">${eur2(o.fees)}</dd></div><div><dt>Non investi</dt><dd class="num">${eur(o.left)}</dd></div>${o.need > S.set.add ? `<div><dt>Même résultat sans vendre</dt><dd class="num">${eur(Math.ceil(o.need / 100) * 100)} à investir</dd></div>` : ""}</dl>
    ${S.demo ? "" : `<button class="btn primary big" id="done">C'est fait</button>`}`;
  el.querySelectorAll("[data-open]").forEach(b => { b.onclick = () => { closeAll(); openDrawer(b.dataset.open); }; });
  if ($("done")) $("done").onclick = () => openOrdersDialog({orders: o.orders, deposit: P.hasDep ? S.set.add : 0});
}

/* ---------- convictions ---------- */
function addConv(id) {
  const c = S.set.prof.conv;
  if (!c.some(x => x.id === id)) { if (c.length >= 3) return toast("3 convictions maximum"); c.push({id, w: 0.1}); }
  save(); toast("Ajouté aux convictions");
}
function openConv() {
  const dlg = $("dialog"), c = S.set.prof.conv;
  const draw = () => {
    dlg.innerHTML = `<h2>Convictions</h2><p class="sub">Titres à avoir absolument, 3 maximum</p>
      ${c.map((x, i) => { const a = BY.get(x.id); return a ? `<div class="conv"><span>${esc(nick(a))} <small>${esc(a.ticker)}</small></span>${segHTML("cw" + i, [5, 10, 15, 20].map(w => [w, w + "\u00a0%"]), Math.round(x.w * 100), "Poids")}<button class="ic" data-cx="${i}" aria-label="Retirer">×</button></div>` : ""; }).join("")}
      ${c.length < 3 ? pickerHTML(null, "Action ou ETF") : ""}<div class="foot"><button class="btn primary" id="cOk">Fermer</button></div>`;
    c.forEach((x, i) => { if ($("cw" + i)) bindSeg("cw" + i, v => { x.w = v / 100; save(); draw(); }); });
    dlg.querySelectorAll("[data-cx]").forEach(b => { b.onclick = () => { c.splice(+b.dataset.cx, 1); save(); draw(); }; });
    const pk = dlg.querySelector(".pick"); if (pk) bindPicker(pk, a => { if (!c.some(x => x.id === a.id)) c.push({id: a.id, w: 0.1}); save(); draw(); }, a => a.pea !== false && !isCash(a));
    $("cOk").onclick = closeAll;
  };
  draw(); show("dialog", () => { if (MODE === "am") { renderAm(); } });
}

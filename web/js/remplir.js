"use strict";
/* ==========================================================================
   Remplir son PEA d'un coup : fichier ou tableau copié depuis la banque, ou
   saisie ligne après ligne au clavier.
   ========================================================================== */

/* "1 234,56 €" ou "1,234.56" -> nombre */
function readNum(s) {
  let x = String(s).replace(/[\s\u00a0\u202f€%"']/g, ""); if (!/\d/.test(x)) return NaN;
  const c = x.lastIndexOf(","), p = x.lastIndexOf(".");
  if (c >= 0 && p >= 0) x = c > p ? x.replace(/\./g, "").replace(",", ".") : x.replace(/,/g, "");
  else x = x.replace(",", ".");
  return parseFloat(x);
}
/* lignes reconnues dans un texte : {found: [{a, q, p}], miss: [ISIN absents du catalogue]} */
function readPositions(text) {
  const found = [], miss = [], isin = /\b[A-Z]{2}[A-Z0-9]{9}\d\b/, rows = String(text).split(/\r?\n/).filter(l => l.trim());
  const push = (id, q, p) => { const a = BY.get(id); if (!a) { if (!miss.includes(id)) miss.push(id); return; } if (!(q > 0)) return; found.push({a, q, p: p > 0 ? p : PX(a)}); };
  const sep = l => [";", "\t", ","].find(c => l.split(c).length > 3), head = rows.findIndex(l => /isin/i.test(l) && !isin.test(l));
  if (head >= 0 && sep(rows[head])) {                           // un tableau avec ses titres de colonnes
    const c = sep(rows[head]), cut = l => { const o = []; let cur = "", q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === c && !q) { o.push(cur); cur = ""; } else cur += ch; } o.push(cur); return o; };
    const h = cut(rows[head]).map(x => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()), at = r => h.findIndex(x => r.test(x)), iI = at(/isin/), iQ = at(/quant|qte|parts/), iP = at(/buying|revient|\bpru\b|achat/);
    rows.slice(head + 1).forEach(l => { const x = cut(l), id = ((x[iI] || "").match(isin) || [])[0]; if (id) push(id, iQ >= 0 ? readNum(x[iQ]) : NaN, iP >= 0 ? readNum(x[iP]) : NaN); });
    if (found.length || miss.length) return {found, miss};
  }
  const flat = rows.join(" \t "), marks = [...flat.matchAll(new RegExp(isin.source, "g"))];      // sinon : après chaque ISIN, la quantité puis le prix de revient
  marks.forEach((m, i) => {
    const part = flat.slice(m.index + 12, i + 1 < marks.length ? marks[i + 1].index : undefined), n = part.split(/[;\t|]| {2,}/).map(x => x.trim()).filter(x => /^[+-]?[\d\s\u00a0\u202f.,]+\s*€?$/.test(x)).map(readNum).filter(x => !isNaN(x));
    push(m[0], n[0], n[1]);
  });
  return {found, miss};
}

function openFill() {
  const dlg = $("dialog"), list = [];                           // [{a, q, p}]
  let plus = S.demo || !S.set.add ? "" : nf(S.set.add, 0);        // ce que je peux ajouter
  const draw = () => {
    const tot = list.reduce((s, x) => s + x.q * PX(x.a), 0);
    dlg.innerHTML = `<button class="close" id="fX" aria-label="Fermer">×</button><h2>Remplir mon PEA</h2>
      <div class="addf fl">${pickerHTML(null, "Nom, code ou ISIN")}<input id="fQ" class="num" inputmode="decimal" placeholder="Parts" aria-label="Parts"><input id="fP" class="num" inputmode="decimal" placeholder="Prix d'achat" aria-label="Prix d'achat"><button class="btn" id="fOk">Ajouter</button></div>
      <div class="fr">${list.map((x, i) => `<div class="od"><div>${esc(nick(x.a))}<small>${esc(x.a.ticker)}</small></div><span class="num">${num(x.q, x.q % 1 ? 2 : 0)} × ${nf(x.p, 2)}</span><b class="num">${eur(x.q * PX(x.a))}</b><button class="ic" data-i="${i}" aria-label="Retirer ${esc(nick(x.a))}">×</button></div>`).join("")}</div>
      <p class="void" id="fMsg" aria-live="polite"></p>
      <details><summary>Importer depuis ma banque</summary><textarea id="fT" rows="4" placeholder="Colle ici le tableau de tes positions (avec les codes ISIN)" aria-label="Tableau de positions"></textarea><button class="btn" id="fF">Choisir un fichier CSV</button></details>
      <div class="plus"><span>Je peux ajouter</span><label class="money"><input id="fA" class="num" inputmode="numeric" placeholder="0" value="${plus}" aria-label="Je peux ajouter">€</label></div>
      <div class="foot"><span class="num">${list.length ? eur(tot) : ""}</span><span class="sp"></span><button class="btn primary big" id="fGo">${list.length ? `Enregistrer ${list.length} ligne${list.length > 1 ? "s" : ""}` : "Enregistrer"}</button></div>`;
    let cur = null;
    bindPicker(dlg.querySelector(".pick"), a => { cur = a; $("fP").value = num(PX(a), 2); $("fQ").focus(); }, null, true);
    const add = () => { const q = numOf($("fQ").value), p = numOf($("fP").value); if (!cur) return toast("Choisis un titre"); if (!q) return toast("Nombre de parts manquant"); put(cur, q, p || PX(cur)); draw(); dlg.querySelector(".pick input").focus(); };
    $("fOk").onclick = add; ["fQ", "fP"].forEach(i => { $(i).onkeydown = e => { if (e.key === "Enter") add(); }; });
    dlg.querySelectorAll("[data-i]").forEach(b => { b.onclick = () => { list.splice(+b.dataset.i, 1); draw(); }; });
    const take = t => { const r = readPositions(t); r.found.forEach(x => { const i = list.findIndex(y => y.a === x.a); if (i >= 0) list[i] = x; else list.push(x); }); draw(); $("fMsg").textContent = [r.found.length ? `${r.found.length} ligne${r.found.length > 1 ? "s" : ""} reconnue${r.found.length > 1 ? "s" : ""}` : "", r.miss.length ? `pas encore dans le catalogue : ${r.miss.join(", ")}` : ""].filter(Boolean).join(", ") || "Aucun code ISIN reconnu"; };
    $("fT").oninput = e => { if (e.target.value.length > 14) take(e.target.value); };
    $("fF").onclick = () => { const f = document.createElement("input"); f.type = "file"; f.accept = ".csv,.txt,text/csv"; f.onchange = () => { if (f.files[0]) f.files[0].text().then(take); }; f.click(); };
    $("fA").oninput = e => { plus = e.target.value; }; $("fA").onkeydown = e => { if (e.key === "Enter") $("fGo").click(); };
    $("fX").onclick = closeAll;
    $("fGo").onclick = () => {
      if (!list.length) return toast("Ajoute au moins une ligne");
      if (S.demo) { S.tx = []; S.demo = false; S.set.locks = []; S.vis = VIS0(); }
      S.set.add = Math.max(0, Math.round(numOf(plus) || 0)); S.set.own = true;
      const d = today(); list.forEach(x => S.tx.push({u: uid(), k: "A", d, id: x.a.id, q: x.q, p: +x.p.toFixed(4), f: 0})); S.started = true;
      save(); closeAll(); setMode("pf"); toast("PEA enregistré");
    };
  };
  const put = (a, q, p) => { const x = list.find(y => y.a === a); if (x) { x.p = (x.p * x.q + p * q) / (x.q + q); x.q += q; } else list.push({a, q, p}); };
  draw(); show("dialog"); const i = dlg.querySelector(".pick input"); if (i) i.focus();
}

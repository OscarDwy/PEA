"use strict";
/* Page Méthode : les règles, avec les chiffres du jour */
RENDER.met = function () {
  const w = equalRiskOf(ZKEYS.map(z => refOf(z))), zs = ZKEYS.map((z, i) => [z, w[i]]).sort((x, y) => y[1] - x[1]), row = (l, h) => `<section><h2>${l}</h2><div>${h}</div></section>`;
  $("met").innerHTML = `<div class="wrap metw"><h1>Méthode</h1>
    ${row("Exposition", "Pays, secteurs et entreprises réels derrière chaque ETF")}
    ${row("Je veux", "Le pourcentage choisi. Sinon 50 % du portefeuille pour une envie, 70 % pour deux, 80 % pour trois, 85 % au-delà. Une action pèse trois fois moins")}
    ${row("Je limite", "Jamais plus que le maximum choisi, 0 % par défaut. Secteurs : l'ETF large est remplacé par ses autres secteurs, ou par de grandes actions françaises")}
    ${row("Le reste", `Même risque dans chaque zone, sur 3 ans de cours
      <table class="tb num"><thead><tr><th>Zone</th><th class="r">Volatilité</th><th class="r">Poids</th><th>ETF</th></tr></thead><tbody>
      ${zs.map(([z, x]) => `<tr><td>${ZONES[z]}</td><td class="r">${pctAbs(sdOf(fill(refOf(z))), 1)}</td><td class="r">${pctAbs(x, 0)}</td><td class="nm"><button class="link" data-open="${refOf(z).id}">${esc(nick(refOf(z)))}</button> <small>${esc(refOf(z).ticker)}</small></td></tr>`).join("")}</tbody></table>`)}
    ${row("Risque", `Seule la volatilité est réglée, jamais le rendement
      <table class="tb num"><thead><tr><th>Niveau</th><th class="nm">Règle</th></tr></thead><tbody>
      ${[["Prudent", "Actions + fonds monétaire, dosés pour 6 % de volatilité"], ["Modéré", "Pareil, pour 10 % de volatilité"], ["Dynamique", "100 % actions, le même risque dans chaque zone"], ["Offensif", "100 % actions, sur des marchés plus volatils que leur zone : " + ["us", "em", "eu"].map(z => nick(BY.get(HOT[z][0]))).join(", ")]].map(([a, b]) => `<tr><td>${a}</td><td class="nm">${esc(b)}</td></tr>`).join("")}</tbody></table>`)}
    ${row("Rendement", "Par an, dividendes compris et frais des ETF déduits, avec les poids affichés du début à la fin. Avant la création d'un ETF, un ETF large de la même zone le remplace")}
    ${row("Luxe", "Mesuré sur les 10 premières lignes des ETF")}
    ${row("Perte en krach", "Mars 2020 ou année 2022, la pire des deux, avec les poids affichés")}
    ${row("Ordres", `Parts entières, ${eur(FEES.minBuy)} minimum par achat, frais BoursoBank Découverte. Avec un petit montant, seuls les achats qui rapprochent le plus de la vision sont proposés`)}
    ${row("Limites", "Le site ne juge pas ta vision. Tout est mesuré sur le passé")}
    ${row("Titres", "ETF Amundi et actions du SBF 120")}</div>`;
  $("met").querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openDrawer(b.dataset.open); });
};
setMode("pf");

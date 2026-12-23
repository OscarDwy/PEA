"use strict";
/* Page Méthode : les règles, avec les chiffres du jour */
RENDER.met = function () {
  const w = equalRisk(ZKEYS), zs = ZKEYS.slice().sort((x, y) => w[y] - w[x]), row = (l, h) => `<section><h2>${l}</h2><div>${h}</div></section>`;
  $("met").innerHTML = `<div class="wrap metw"><h1>Méthode</h1>
    ${row("Exposition", "Pays, secteurs et entreprises réels derrière chaque ETF")}
    ${row("Départ", "<b>Mon PEA</b> : tes lignes actuelles<br><b>Neutre</b> : même risque dans chaque zone, sur 3 ans de cours")}
    ${row("Portefeuille neutre", `<table class="tb num"><thead><tr><th>Zone</th><th class="r">Volatilité</th><th class="r">Poids</th><th>ETF</th></tr></thead><tbody>
      ${zs.map(z => `<tr><td>${ZONES[z]}</td><td class="r">${pctAbs(sdOf(fill(refOf(z))), 1)}</td><td class="r">${pctAbs(w[z], 0)}</td><td class="nm"><button class="link" data-open="${refOf(z).id}">${esc(nick(refOf(z)))}</button> <small>${esc(refOf(z).ticker)}</small></td></tr>`).join("")}</tbody></table>`)}
    ${row("Avis", "Modèle de Black-Litterman : un avis déplace le rendement attendu d'un marché et de ceux qui lui ressemblent")}
    ${row("Résultat", "Meilleur rapport rendement/risque si ta vision est juste")}
    ${row("Secteurs et pays", "Entre 5 et 10 % pour un avis positif, 10 et 20 % pour très positif, moitié moins pour une action")}
    ${row("Actions", "Négatif : 20 % en fonds monétaire. Très négatif : 40 %")}
    ${row("Vision atteinte", "Chemin parcouru entre ton PEA et le portefeuille visé")}
    ${row("Ordres", `Parts entières, ${eur(FEES.minBuy)} minimum par achat, frais BoursoBank Découverte`)}
    ${row("Perte en krach", "Mars 2020 ou année 2022, la pire des deux, avec les poids affichés")}
    ${row("Limites", "Le site ne juge pas tes avis. Risques mesurés sur le passé")}
    ${row("Titres", "ETF Amundi et actions du SBF 120")}</div>`;
  $("met").querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openDrawer(b.dataset.open); });
};
setMode("pf");

"use strict";
/* Page Méthode : les règles, avec les chiffres du jour */
RENDER.met = function () {
  const w = withUS(S.set.prof.us), zs = ZKEYS.slice().sort((x, y) => w[y] - w[x]);
  const row = (l, h) => `<section><h2>${l}</h2><div>${h}</div></section>`;
  $("met").innerHTML = `<div class="wrap metw"><h1>Méthode</h1>
    ${row("Exposition", "Pays, secteurs et entreprises réels derrière chaque ETF")}
    ${row("États-Unis", "Part choisie")}
    ${row("Autres zones", `Même risque pour chacune, sur 3 ans de cours
      <table class="tb num"><thead><tr><th>Zone</th><th class="r">Volatilité</th><th class="r">Poids</th><th>ETF</th></tr></thead><tbody>
      ${zs.map(z => `<tr><td>${ZONES[z]}</td><td class="r">${pctAbs(sdOf(fill(refOf(z))), 1)}</td><td class="r">${pctAbs(w[z], 0)}</td><td class="nm"><button class="link" data-open="${refOf(z).id}">${esc(nick(refOf(z)))}</button> <small>${esc(refOf(z).ticker)}</small></td></tr>`).join("")}</tbody></table>`)}
    ${row("Fonds monétaire", "Ajouté seulement si la perte max l'exige<br>Rapporte le taux sans risque en euros, éligible au PEA")}
    ${row("Crises testées", "Mars 2020 et année 2022, la pire des deux compte")}
    ${row("Convictions", "Poids choisi, le reste s'ajuste autour")}
    ${row("Ordres", `Parts entières, ${eur(FEES.minBuy)} minimum par achat, frais BoursoBank Découverte`)}
    ${row("Stratégies", "Poids constants, un titre trop récent emprunte le passé des ETF larges de ses zones<br><b>Suivi</b> : vrais cours depuis la création, mis à jour chaque soir")}
    ${row("Limites", "Passé seulement, aucune prévision de rendement")}
    ${row("Titres", "ETF Amundi et actions du SBF 120")}</div>`;
  $("met").querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openDrawer(b.dataset.open); });
};
setMode("pf");

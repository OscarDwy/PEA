"use strict";
/* Page Méthode : les règles, avec les chiffres du jour */
RENDER.met = function () {
  const w = equalRisk(ZKEYS), zs = ZKEYS.slice().sort((x, y) => w[y] - w[x]);
  const row = (l, h) => `<section><h2>${l}</h2><div>${h}</div></section>`;
  $("met").innerHTML = `<div class="wrap metw"><h1>Méthode</h1>
    ${row("Exposition", "Pays, secteurs et entreprises réels derrière chaque ETF")}
    ${row("Répartition", `Même risque dans chaque zone, sur 3 ans de cours
      <table class="tb num"><thead><tr><th>Zone</th><th class="r">Volatilité</th><th class="r">Poids</th><th>ETF</th></tr></thead><tbody>
      ${zs.map(z => `<tr><td>${ZONES[z]}</td><td class="r">${pctAbs(sdOf(fill(refOf(z))), 1)}</td><td class="r">${pctAbs(w[z], 0)}</td><td class="nm"><button class="link" data-open="${refOf(z).id}">${esc(nick(refOf(z)))}</button> <small>${esc(refOf(z).ticker)}</small></td></tr>`).join("")}</tbody></table>`)}
    ${row("États-Unis", "Plafond choisi, le reste réparti entre les autres zones")}
    ${row("Actions max", `<table class="tb num"><tbody>${HORIZONS.map(h => `<tr><td>${esc(h[0])}</td><td class="r">${pctAbs(h[1], 0)}</td></tr>`).join("")}</tbody></table>`)}
    ${row("Monétaire", "Ajouté jusqu'à respecter la perte max dans les crises testées")}
    ${row("Crises testées", "Mars 2020 et année 2022, avec les poids affichés")}
    ${row("Options", "<b>Prudent</b> : deux tiers de la perte max<br><b>Équilibré</b> : la perte max<br><b>Dynamique</b> : États-Unis au plafond, sans limite de perte")}
    ${row("Ordres", `Parts entières, ${eur(FEES.minBuy)} minimum par achat, frais BoursoBank Découverte`)}
    ${row("Paris indépendants", "Carré du ratio de diversification")}
    ${row("Limites", "Passé seulement, aucune prévision de rendement")}
    ${row("Titres", "ETF Amundi et actions du SBF 120")}</div>`;
  $("met").querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openDrawer(b.dataset.open); });
};
setMode("pf");

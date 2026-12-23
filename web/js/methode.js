"use strict";
/* Page Méthode : comment le site construit ses options, avec les chiffres du jour */
RENDER.met = function () {
  const w = equalRisk(ZKEYS), p = S.set.prof, zs = ZKEYS.slice().sort((x, y) => w[y] - w[x]);
  const vol = z => sdOf(fill(refOf(z))), full = measure(new Map(zs.map(z => [refOf(z).id, w[z] * 1000]))), bal = targets(p)[0].t;
  $("met").innerHTML = `<div class="wrap metw">
    <h1>Comment le site choisit</h1>
    <section><h2>Il regarde à travers tes ETF</h2>
      <p>Un ETF Monde contient surtout des entreprises américaines. Le site additionne donc les pays, les secteurs et les entreprises de toutes tes lignes, puis raisonne sur ce total.</p></section>
    <section><h2>Il donne le même risque à chaque zone</h2>
      <p>Une zone qui bouge beaucoup, ou qui suit les autres, reçoit moins d'argent. Personne ne sait quelle zone montera le plus, donc aucune ne domine. Avec les cours des trois dernières années :</p>
      <table class="tb"><thead><tr><th>Zone</th><th class="r">Volatilité</th><th class="r">Part</th><th>ETF utilisé</th></tr></thead><tbody>
      ${zs.map(z => `<tr><th><i class="sq" style="background:${ZONES[z].c}"></i>${ZONES[z].name}</th><td class="r num">${pctAbs(vol(z), 1)}</td><td class="r num">${pctAbs(w[z], 0)}</td><td class="nm"><button class="link" data-open="${refOf(z).id}">${esc(short(refOf(z).name))}</button></td></tr>`).join("")}</tbody></table>
      <p>Ton maximum d'États-Unis passe avant ce calcul. S'il est plus bas, le reste est partagé entre les autres zones.</p></section>
    <section><h2>Il dose les actions selon ta baisse maximale</h2>
      <p>Cette répartition, sans monétaire, aurait perdu ${nf(-full.worst * 100, 0)}\u00a0% dans sa pire période depuis 10 ans. Tu acceptes ${nf(p.dd * 100, 0)}\u00a0% et ton horizon est « ${HORIZONS[p.h][0].toLowerCase()} » : l'option Équilibré vise donc ${pctAbs(1 - bal.cash, 0)} d'actions${bal.cash > 0.005 ? ` et ${pctAbs(bal.cash, 0)} de monétaire` : ""}.</p>
      <p>Moins de 3 ans : 25\u00a0% d'actions au plus. De 3 à 5 ans : 50\u00a0%. De 5 à 8 ans : 75\u00a0%.</p></section>
    <section><h2>Il en tire des ordres</h2>
      <p>Le site cherche les achats qui rapprochent le plus ton PEA de la cible, en gardant tes convictions et les lignes que tu as verrouillées. Il compte en parts entières, avec les frais de BoursoBank et le minimum de ${eur(FEES.minBuy)} par achat. Vendre a un petit coût dans le calcul, pour éviter les ventes inutiles.</p></section>
    <section><h2>Lire les chiffres</h2>
      <p><b>Volatilité.</b> L'ampleur des variations sur un an. À 15\u00a0%, une année entre -15 et +15\u00a0% autour de la moyenne n'a rien d'exceptionnel.</p>
      <p><b>Paris indépendants.</b> Le nombre de paris vraiment différents dans ton PEA. Trois ETF qui montent et baissent ensemble comptent pour un seul.</p></section>
    <section><h2>Ce que ça ne fait pas</h2>
      <p>Le site ne prévoit pas les rendements. Ses calculs partent du passé, et une crise future peut être pire que celles de 2020 ou 2022. Les ETF viennent d'Amundi, les actions du SBF 120 ; iShares et BNP Paribas ne sont pas encore couverts.</p></section></div>`;
  $("met").querySelectorAll("[data-open]").forEach(b => { b.onclick = () => openDrawer(b.dataset.open); });
};
setMode("pf");

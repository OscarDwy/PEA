# Mon PEA

Un site pour suivre mon PEA et décider quoi acheter : les ETF Amundi éligibles au PEA et les actions du SBF 120, avec leurs cours mis à jour chaque soir.

Trois onglets :

- **Découverte** : tous les titres, avec filtres, fiches et comparateur.
- **Mon portefeuille** : versements, achats, ventes, performance, et les ordres à passer pour un montant donné, en parts entières et frais compris.
- **Analyse** : ce que le portefeuille contient vraiment, d'où vient son risque, et le backtest de la méthode.

Les positions restent dans le navigateur. Rien n'est envoyé à un serveur.

## La méthode

Le site cherche le portefeuille qui rapporte le plus pour le risque choisi : le meilleur ratio de Sharpe, sous contraintes (parts entières, frais, lignes à garder, plafond par ligne). Un curseur parcourt la frontière efficiente, du plus protégé au plus rentable.

- **Risque** : 5 ans de rendements hebdomadaires. Avec près de 200 titres pour 260 semaines, la matrice de corrélation brute est en grande partie du bruit. Elle est nettoyée par la théorie des matrices aléatoires : les valeurs propres qui tombent dans la bande de Marchenko-Pastur sont remplacées par leur moyenne (Laloux, Cizeau, Bouchaud et Potters, 1999). Les volatilités sont mesurées sur la dernière année.
- **Rendements attendus** : moyenne des 3 dernières années, rapprochée de celle du portefeuille de variance minimale par l'estimateur de Bayes-Stein (Jorion, 1986), pour qu'un titre qui a monté par chance ne domine pas l'optimisation.
- **Analyse** : pays, secteurs et entreprises derrière les ETF, facteurs de risque (vecteurs propres au-dessus du bruit) et vraie diversification (carré du ratio de diversification).
- **Backtest** : la méthode est rejouée toutes les 4 semaines depuis 2019 avec les seules données connues à chaque date, et comparée à l'ancienne version (matrice et rendements bruts), à la variance minimale, à la répartition égale et à un ETF MSCI World seul.

## Lancer le site en local

```
pip3 install -r requirements.txt
python3 etf_site.py
open site/index.html
```

`python3 etf_site.py --prices` met seulement les cours à jour, `--offline` reconstruit le site sans réseau.

Sur GitHub, le site est reconstruit chaque soir de semaine et publié sur GitHub Pages (`.github/workflows/site.yml`).

## Sources

amundietf.fr pour les ETF, Yahoo Finance pour les cours et les actions, BCE pour le taux sans risque (€STR).

Ce site applique une méthode à des données passées. Ce n'est pas un conseil en investissement.

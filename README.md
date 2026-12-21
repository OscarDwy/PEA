# Mon PEA

Un site pour suivre mon PEA et décider quoi acheter : les ETF Amundi éligibles au PEA et les actions du SBF 120, avec leurs cours mis à jour chaque soir.

Il se lit en trois étapes :

1. **Mon PEA** : versements, achats, ventes, plus ou moins-values, performance.
2. **Ce que je détiens vraiment** : les pays, secteurs et entreprises derrière les ETF, et combien de paris indépendants le portefeuille contient vraiment.
3. **Que faire** : les ordres à passer, en parts entières et frais compris, pour un montant donné.

Une page Explorer permet de parcourir et comparer tous les titres.

Les positions restent dans le navigateur. Rien n'est envoyé à un serveur.

## La méthode

Les rendements moyens passés changent beaucoup d'une période à l'autre, et un optimiseur qui s'en sert finit par acheter ce qui a le plus monté. Le site ne s'en sert donc pas pour choisir. Le backtest montre quand même ce qu'aurait donné cette approche.

- **Corrélations** : 5 ans de rendements hebdomadaires. Avec près de 200 titres pour 260 semaines, la matrice brute est en grande partie du bruit. Elle est nettoyée par la théorie des matrices aléatoires : les valeurs propres qui tombent dans la bande de Marchenko-Pastur sont remplacées par leur moyenne (Laloux, Cizeau, Bouchaud et Potters, 1999).
- **Volatilités** : sur la dernière année, estimées à part.
- **Facteurs** : les vecteurs propres au-dessus du bruit (le marché, puis des écarts entre régions ou secteurs), nommés d'après les pays et secteurs des titres qui y pèsent le plus.
- **Vraie diversification** : le carré du ratio de diversification, soit le nombre de placements indépendants équivalent.
- **Optimisation** : diversification maximale (Choueifaty et Coignard, 2008), qui revient au meilleur Sharpe si tous les titres ont le même Sharpe. Le curseur parcourt la frontière entre la variance minimale et des portefeuilles plus risqués. Parité de risque et cible personnelle sont aussi proposées.
- **Backtest** : chaque méthode est rejouée toutes les 4 semaines depuis 2019 avec les seules données connues à chaque date, et comparée à la répartition égale, à un ETF MSCI World seul et au Sharpe maximal calculé sur les rendements passés.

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

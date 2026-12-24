# Mon PEA

Un site pour voir ce que contient vraiment un PEA et décider quoi acheter : les ETF Amundi éligibles au PEA et les actions du SBF 120, avec leurs cours mis à jour chaque soir.

https://oscardwy.github.io/PEA/

- **Mon PEA** : les pays, secteurs et entreprises derrière les lignes, la performance, le risque.
- **Construire** : on touche ou on écrit seulement ce qu'on veut et ce qu'on limite (« US 20 % max », « 30 % de France »), le portefeuille se refait, montre ses secteurs, ses 10 premières entreprises et ses pays avant et après, et donne les ordres à passer, avec ou sans ventes.
- **Catalogue** : tous les titres, avec filtres, fiches et comparateur.
- **Méthode** : comment le site choisit, avec les chiffres du jour.

Les positions restent dans le navigateur. Rien n'est envoyé à un serveur.

## La méthode

1. Ce qui est voulu prend le pourcentage choisi, sinon 50 à 85 % du portefeuille selon le nombre d'envies.
2. Le reste est réparti entre les zones non évitées, avec la même part du risque pour chacune (*equal risk contribution*, sur trois ans de rendements hebdomadaires).
3. Chaque ETF est regardé en transparence (pays, secteurs, premières lignes) et remplacé s'il contient trop de ce qui est évité. À défaut d'ETF, le site prend les plus grandes actions du thème.
4. Un plafond sur un pays mélange deux portefeuilles, avec et sans ce pays, juste ce qu'il faut pour l'atteindre. Sur un secteur, les ETF larges sont remplacés zone par zone par des ETF sectoriels.
5. Le niveau de risque règle la volatilité, jamais le rendement : 6 % pour Prudent et 10 % pour Modéré, avec du monétaire ; 100 % actions pour Dynamique ; des marchés plus volatils (Nasdaq-100, Asie émergente, banques européennes) pour Offensif. Le rendement sur 1, 5 et 10 ans de chaque niveau est affiché à côté.
6. Les ordres partent de la valeur du PEA et du montant ajouté, en parts entières, 100 € minimum par achat, frais compris. Avec un petit budget, les combinaisons de lignes possibles sont comparées et la plus proche de la vision est gardée. Le site indique aussi le versement qu'il faudrait pour y arriver sans vendre. Sans ventes, le site cherche les achats qui rapprochent le plus de la vision (moindres carrés sous contraintes, gradient projeté).

Avant la création d'un ETF récent, le calcul utilise les ETF larges de ses zones.

## Lancer le site en local

```
pip3 install -r requirements.txt
python3 etf_site.py
open site/index.html
```

`python3 etf_site.py --prices` met seulement les cours à jour, `--offline` reconstruit le site sans réseau.

Sur GitHub, le site est reconstruit chaque soir de semaine et publié sur GitHub Pages (`.github/workflows/site.yml`).

## Sources

amundietf.fr pour les ETF, Yahoo Finance pour les cours et les actions, BCE pour le taux sans risque (€STR). Police Hanken Grotesk (licence OFL), contours des pays Natural Earth.

Ce site applique une méthode à des données passées. Ce n'est pas un conseil en investissement.

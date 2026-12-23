# Mon PEA

Un site pour voir ce que contient vraiment un PEA et décider quoi acheter : les ETF Amundi éligibles au PEA et les actions du SBF 120, avec leurs cours mis à jour chaque soir.

https://oscardwy.github.io/PEA/

- **Portefeuille** : la carte des pays, secteurs et entreprises derrière les lignes, puis trois options adaptées à la personne, avec les ordres à passer.
- **Catalogue** : tous les titres, avec filtres, fiches et comparateur.
- **Méthode** : comment le site choisit, avec les chiffres du jour.

Les positions restent dans le navigateur. Rien n'est envoyé à un serveur.

## La méthode

1. Le site regarde à travers les ETF et additionne les expositions par zone : États-Unis, Europe, Japon, émergents.
2. Il répartit les actions pour que chaque zone apporte la même part du risque (*equal risk contribution*, sur trois ans de rendements hebdomadaires), sous le maximum d'États-Unis choisi.
3. Il ajoute du monétaire selon la baisse acceptée et l'horizon. La baisse est mesurée en rejouant le portefeuille en 2020 et en 2022.
4. Il cherche les ordres qui rapprochent le plus le portefeuille de cette cible (moindres carrés sous contraintes, gradient projeté), puis les arrondit en parts entières, frais compris.

Le nombre de paris indépendants est le carré du ratio de diversification (Choueifaty et Coignard, 2008).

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

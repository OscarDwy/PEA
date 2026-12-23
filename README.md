# Mon PEA

Un site pour voir ce que contient vraiment un PEA et décider quoi acheter : les ETF Amundi éligibles au PEA et les actions du SBF 120, avec leurs cours mis à jour chaque soir.

https://oscardwy.github.io/PEA/

- **Mon PEA** : les pays, secteurs et entreprises derrière les lignes, la performance, le risque.
- **Stratégies** : des répartitions construites en tirant des barres, rejouées sur 10 ans puis suivies avec les vrais cours.
- **Améliorer** : trois réglages, l'avant et l'après, les ordres à passer. La proposition respecte toujours les réglages.
- **Catalogue** : tous les titres, avec filtres, fiches et comparateur.
- **Méthode** : comment le site choisit, avec les chiffres du jour.

Les positions restent dans le navigateur. Rien n'est envoyé à un serveur.

## La méthode

1. Le site regarde à travers les ETF et additionne les expositions par zone : États-Unis, Europe, Japon, émergents.
2. La part des États-Unis est choisie. Les autres zones se partagent le reste des actions à risque égal (*equal risk contribution*, sur trois ans de rendements hebdomadaires).
3. Il ajoute du monétaire jusqu'à rester sous la perte max choisie, mesurée en rejouant le portefeuille en 2020 et en 2022.
4. Il cherche les ordres qui rapprochent le plus le portefeuille de cette cible (moindres carrés sous contraintes, gradient projeté), puis les arrondit en parts entières, frais compris.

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

# Mon PEA

Un site pour voir ce que contient vraiment un PEA et décider quoi acheter : les ETF Amundi éligibles au PEA et les actions du SBF 120, avec leurs cours mis à jour chaque soir.

https://oscardwy.github.io/PEA/

- **Mon PEA** : les pays, secteurs et entreprises derrière les lignes, la performance, le risque.
- **Ma vision** : un avis par marché, de très négatif à très positif, le portefeuille qui en découle et les ordres à passer, avec ou sans ventes.
- **Catalogue** : tous les titres, avec filtres, fiches et comparateur.
- **Méthode** : comment le site choisit, avec les chiffres du jour.

Les positions restent dans le navigateur. Rien n'est envoyé à un serveur.

## La méthode

1. Le départ est le PEA actuel, vu à travers ses ETF, ou un portefeuille neutre où chaque zone apporte la même part du risque (*equal risk contribution*).
2. Les avis entrent dans le modèle de Black-Litterman (1992) : chacun déplace le rendement attendu d'un marché et, par les corrélations, celui des marchés proches.
3. Le portefeuille visé a le meilleur rapport rendement/risque sous ces hypothèses. Sans avis, il est identique au départ.
4. Le site cherche les ordres qui s'en approchent le plus (moindres carrés sous contraintes, gradient projeté), puis les arrondit en parts entières, frais compris. Sans ventes, les lignes actuelles servent de plancher.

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

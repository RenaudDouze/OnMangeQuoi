# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Priorité : Renaud et ses proches ; ensuite, toute personne qui arrive par un lien. L'application doit se comprendre sans explication de la part de Renaud.

Les membres d'un foyer qui décident ensemble des repas de la semaine.

## Product Purpose

Une liste et un planning de repas partagés en temps réel : ce qu'on mange, ce qu'on a aimé.

## Positioning

La mémoire des repas du foyer (notes, commentaires avant et après, photos, source), sans compte.

## Operating Context

Choix des repas et courses en début de semaine, consultation en cuisine sur téléphone.

## Capabilities and Constraints

- Statuts (Idée, Validée, Commandée, Rangée, Non complet, Fait), historique, cinq notes fixes au ton familier, filtres, statistiques, planning hebdomadaire, jusqu'à 10 photos par repas.
- PWA. Cloudflare Workers, Durable Objects, R2 ; TypeScript sans framework.
- Ni compte, ni mot de passe, ni chiffrement : qui a le code peut tout voir et modifier. Limitation de débit par IP.

## Brand Commitments

- Nom : OnMangeQuoi. Le ton familier des notes (« Mouais, ça change mais bon ») fait partie de la voix.
- Fait partie d'une seule famille douzeEnsemble, reconnaissable d'un produit à l'autre.
- La référence est l'identité actuelle du site douzeensemble.fr (dépôt `Website`) : monogramme, orange de marque, police Bricolage Grotesque auto-hébergée. L'application s'aligne dessus au fil des chantiers ; son apparence actuelle n'est pas forcément conforme.
- Interface en français.

## Evidence on Hand

- Captures dans `Website/realisations/onmangequoi/`, page de présentation sur douzeensemble.fr.
- Aucun témoignage, chiffre d'usage ou retour utilisateur disponible : ne pas en inventer.

## Product Principles

1. Aider à décider, pas à gérer une base de recettes.
2. Garder la mémoire de ce que le foyer a aimé.
3. Partager sans compte.
4. Le serveur fait foi : montrer quand une action est en cours.

## Accessibility & Inclusion

Cible : WCAG 2.2 AA. axe-core tourne dans les tests e2e.

Thème Auto / Clair / Sombre et réglages d'accessibilité (texte plus grand, contraste, animations réduites).

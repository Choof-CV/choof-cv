# Compatibilité React Native / Expo avec le workspace pnpm

| Élément | Valeur |
|---|---|
| Statut | **Documentation uniquement (LOT 01)** — vérification réelle au **LOT 05** |
| Décision | D-001 (acceptée le 23/09/2026) · risque R30 |

## Contexte

Le monorepo utilise pnpm, qui installe par défaut les dépendances de manière **isolée** : chaque paquet ne voit que ses propres dépendances, reliées par des liens symboliques vers `node_modules/.pnpm`. L'outil de build de React Native (Metro) a historiquement mal géré ces liens. Les versions récentes d'Expo annoncent une prise en charge des monorepos pnpm, **à vérifier** sur la version d'Expo qui sera retenue.

## Points à vérifier au LOT 05 (POC fil vidéo)

1. L'application Expo du POC se construit et démarre dans le workspace **sans** changer le mode d'installation.
2. Si ce n'est pas le cas, tester dans cet ordre, en retenant la solution la moins intrusive :
   - la configuration Metro recommandée par Expo pour les monorepos ;
   - `nodeLinker: hoisted` dans `pnpm-workspace.yaml` (modifie l'installation de **tout** le workspace : impact à mesurer sur l'API et l'admin) ;
   - des remontées ciblées (`publicHoistPattern`) limitées aux paquets React Native concernés.
3. **Une seule version de React par application** : la version imposée par le SDK Expo pour le mobile ne doit pas entrer en conflit avec celle de l'admin web. Déclarer React dans chaque application (jamais à la racine).
4. Paquets partagés consommés par Metro : format de module compatible (voir le risque sur CommonJS / ESM dans le cadrage).
5. Build iOS : nécessite un Mac ou le service de build Expo (D-003 à valider).

## Ce qui est appliqué au LOT 01

Aucun réglage spécifique. `pnpm-workspace.yaml` conserve le mode d'installation par défaut ; toute modification sera décidée au LOT 05 sur la base de mesures, et consignée dans `docs/TECHNICAL-DECISIONS.md`.

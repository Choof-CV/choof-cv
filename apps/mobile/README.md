# Application mobile CHOOF CV

Expo SDK 57 (React Native 0.86.3, React 19.2.3). Navigation (React Navigation 7, D-052), i18n FR/AR avec RTL natif
(i18next, `I18nManager` + rechargement, D-021), client API, primitives d'interface, et authentification MVP
(inscription, code de vérification, connexion, session persistante, déconnexion ; section 4 decies des décisions).
Les onglets des espaces candidat et recruteur restent des emplacements réservés.

## Tester sur iPhone avec Expo Go (API réelle)

L'API doit tourner **dans WSL** (elle y joint PostgreSQL) ; WSL (réseau NAT) n'étant pas joignable depuis le Wi-Fi,
un relais de développement sous Windows (`tools/lan-proxy.mjs`) transmet les requêtes de l'iPhone.

1. Services démarrés (`docs/LOCAL-RUNBOOK.md`, section 5), migrations appliquées (section 14.6).
2. Ubuntu (WSL), depuis `apps/api` : compiler puis lancer l'API sur toutes les interfaces de WSL :
   `node node_modules/typescript/bin/tsc -p tsconfig.build.json`, puis
   `HOST=0.0.0.0 node --env-file=<chemin du .env contenant DATABASE_PASSWORD_FILE> dist/main.js`.
   Les codes de vérification s'affichent dans ce terminal (« pilote journal », développement uniquement).
3. Windows, depuis `apps/mobile` : `node tools/lan-proxy.mjs 3001 3000` (relais Wi-Fi → API).
4. `apps/mobile/.env` : `EXPO_PUBLIC_API_URL=http://<adresse IP Wi-Fi du PC>:3001`.
5. Windows, depuis `apps/mobile` : `corepack pnpm exec expo start --lan`, puis scanner le QR code avec l'iPhone.

Le port 3000 de Windows doit être libre (aucune autre API lancée sous Windows), sinon la redirection de WSL échoue.

## Tests

`corepack pnpm --filter @choofcv/mobile test` : modules purs (catalogues i18n, règle de sens d'écriture,
client API et appels d'authentification contre un serveur HTTP local, messages d'erreur) exécutés par Node.
`typecheck` et `lint` couvrent aussi les écrans.

## Sens d'écriture (RTL) et limite d'Expo Go

**Mécanisme** (`src/state/LanguageProvider.tsx`, règle pure `src/i18n/direction.ts`) :

| Choix                    | Demande à `I18nManager`              | Ensuite                                                                                           |
| ------------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| العربية (affichage LTR)  | `allowRTL(true)`, `forceRTL(true)`   | Rechargement du JavaScript en développement ; en production, message « Redémarrez l'application » |
| Français (affichage RTL) | `allowRTL(false)`, `forceRTL(false)` | Idem                                                                                              |
| Sens déjà correct        | Aucune                               | Aucun rechargement                                                                                |

La langue est enregistrée (AsyncStorage) et réappliquée au démarrage. Si le sens affiché ne correspond pas
à la langue, la carte Langue affiche « Redémarrez l'application pour appliquer le sens d'écriture ».

**Limite d'Expo Go — constat vérifié dans son code source (branche `sdk-57` de `expo/expo`)** :

- iOS : `apps/expo-go/ios/Exponent/Kernel/Views/EXAppViewController.mm` appelle
  `EXTextDirectionController.setRTLPreferences` à **chaque chargement du projet** (`didFinishLoadingManifest`) et à
  **chaque retour au premier plan** (`appStateDidBecomeActive`). Ce code réécrit `RCTI18nUtil_allowRTL` et
  `RCTI18nUtil_forceRTL` d'après le manifeste : `forceRTL` vaut `extra.forcesRTL` s'il est vrai, sinon
  « la langue du téléphone s'écrit de droite à gauche » (si `extra.supportsRTL` est vrai).
- Android : `ExperienceActivity.kt` appelle `ExperienceRTLManager.setRTLPreferencesFromManifest` au chargement.

Conséquence : dans Expo Go, le `forceRTL` demandé par l'application est écrasé ; le RTL suit la **langue du
téléphone**, pas le choix fait dans l'application. Le basculement à chaud **ne peut pas être validé dans Expo Go**.

**Validation possible** :

1. Rendu RTL dans Expo Go (sans modifier le code) : choisir « العربية » dans l'application, régler la langue de
   l'iPhone sur l'arabe, rouvrir le projet. `extra.supportsRTL` étant vrai, Expo Go applique le RTL : l'interface,
   l'en-tête, le bouton retour et l'ordre des onglets doivent être inversés, sans message « Redémarrez ».
2. Basculement dans l'application (mécanisme complet) : uniquement dans un build de développement
   (`expo-dev-client`) ou un build de production, où Expo Go n'intervient pas.

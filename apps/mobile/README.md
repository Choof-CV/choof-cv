# Application mobile CHOOF CV

Expo SDK 58 (React Native 0.88.1, React 19.3.0). Les espaces candidat et recruteur
communiquent avec l’API réelle : authentification, profil, CV vidéo, découverte,
offres, candidatures, messagerie et Speed Meetings. Les limites de recette sont
consignées dans [le rapport de pré-livraison](../../docs/FINAL-V1-MVP-PRE-DELIVERY-REPORT.md).
Le catalogue arabe MVP couvre toutes les clés françaises et conserve leurs variables. Voir la limite RTL d’Expo Go ci-dessous.

## Tester sur iPhone avec Expo Go (API réelle)

L’iPhone et Windows doivent partager le même Wi-Fi. Consulter d’abord
[le runbook local](../../docs/LOCAL-RUNBOOK.md) pour PostgreSQL, stockage et migrations.
Si l’API répond déjà, conserver cette instance. Pour le traitement vidéo réel,
configurer `MEDIA_S3_*` et `VIDEO_FFMPEG_PATH` selon le `.env.example` racine ;
le seul adaptateur de vérification ne prouve pas un encodage.

1. À la racine du dépôt, compiler l’API avec `pnpm --filter @choofcv/api build`.
   Dans WSL, avec Node 24.12.0 et les variables locales du runbook, lancer
   `node --env-file=.env apps/api/dist/main.js` depuis la racine du dépôt.
   Vérifier `http://127.0.0.1:3000/health` sous Windows. Les codes de vérification
   sont disponibles dans le journal de développement de l’API, pas par SMS réel.
2. Sous Windows, utiliser `ipconfig` pour identifier l’adresse IPv4 Wi-Fi actuelle.
   Depuis `apps/mobile`, lancer `node tools/lan-proxy.mjs 3000 3000 <IP-Wi-Fi>`.
   Ce relais écoute uniquement sur cette adresse et transmet à l’API accessible
   sur le localhost de Windows, notamment via le transfert WSL.
   Ne pas lancer un second relais si le port répond déjà.
3. Dans `apps/mobile/.env` (ignoré par Git), définir
   `EXPO_PUBLIC_API_URL=http://<IP-Wi-Fi>:3000`. Cette URL est publique dans le
   bundle ; elle ne doit contenir aucun secret. Ne pas utiliser localhost,
   `127.0.0.1` ou `0.0.0.0` comme destination mobile.
4. Depuis `apps/mobile`, lancer `pnpm exec expo start --lan --port 8081`.
   **Après toute modification du `.env`, arrêter puis redémarrer Metro** : un
   serveur déjà démarré peut continuer à servir l’ancienne adresse dans le bundle.
5. Sur l’iPhone, ouvrir `http://<IP-Wi-Fi>:3000/health` dans Safari. Ensuite scanner
   le QR Expo et autoriser l’accès au réseau local. Si Safari échoue malgré une
   réponse sous Windows, vérifier le Wi-Fi, l’isolation des clients et les règles
   entrantes du pare-feu pour Node ; leur modification peut nécessiter un administrateur.

Le relais accepte aussi les ports personnalisés :
`node tools/lan-proxy.mjs <port-LAN> <port-API> <IP-Wi-Fi>`.
Le localhost est sa destination interne, jamais celle du téléphone. Si l’API tourne
nativement sous Windows et écoute déjà sur le LAN, le relais n’est pas nécessaire.
HTTP est réservé à cette recette locale ; le déploiement exige HTTPS.

## Exports de recette

Après un changement d’environnement, produire les deux plateformes avec un cache
renouvelé et un répertoire temporaire neuf, depuis `apps/mobile` :
`pnpm exec expo export --platform all --clear --output-dir <répertoire-temporaire-neuf>`.
Vérifier l’URL effectivement incluse dans les exports ; le succès de la commande
ne prouve ni la bonne configuration réseau ni une validation native iPhone.

## Builds Android et iOS (EAS)

Identifiant validé le 08/10/2026 : **`ma.choofcv.app`** (iOS `bundleIdentifier`, Android `package`), version
`1.0.0`, numéros de build 1 (`app.json`). Profils dans `eas.json` : `preview` (installation interne : APK Android,
iPhone enregistrés) et `production` (stores : AAB Android). Numéros de version gérés dans `app.json`.

Avant le premier build, à fournir par Choof CV (comptes à son nom, CDC §12.3) :

- compte Expo de l'organisation Choof CV, puis `eas init` (ajoute l'identifiant du projet à `app.json`) ;
- comptes Apple Developer et Google Play (signature, push APNs/FCM, publication) ;
- icône, icône adaptative Android et écran de démarrage validés (aucune image de marque n'est validée à ce jour) ;
- adresse **HTTPS** de l'API de préproduction pour `EXPO_PUBLIC_API_URL` : un build de recette ne doit pas
  dépendre de l'adresse IP du PC.

Commandes ensuite : `eas build --profile preview --platform all`, puis `eas build --profile production` et
`eas submit`. Contrairement à Expo Go, un build natif permet de tester les notifications push et le sens RTL.

## Tests

`corepack pnpm --filter @choofcv/mobile test` : modules purs (catalogues i18n, règle de sens d'écriture,
client API et appels d'authentification contre un serveur HTTP local, messages d'erreur) exécutés par Node.
`typecheck` et `lint` couvrent aussi les écrans.

## Sens d'écriture natif FR/AR

La langue est enregistrée dans AsyncStorage avant i18next et les préférences natives.
À chaque sélection et lancement, FR demande allowRTL(false) / forceRTL(false) ;
AR demande allowRTL(true) / forceRTL(true), indépendamment de la langue du téléphone.
La configuration Expo existante produit déjà android:supportsRtl="true".

React Native 0.88 conserve ces préférences (SharedPreferences Android, NSUserDefaults iOS).
I18nManager.isRTL est lu au démarrage du runtime : les setters ne changent pas le sens
actif. Quand il diffère du choix, les paramètres demandent de fermer complètement
l'application puis de la rouvrir. Ce mécanisme est identique en développement et en production ;
aucun reload JavaScript automatique ni boucle de redémarrage. Choisir AR puis FR avant fermeture
réapplique les flags FR et annule le RTL en attente. Textes et navigation suivent le sens natif.

**Expo Go** réinitialise les préférences RTL au chargement du projet et peut imposer le sens de
la langue du téléphone. Il ne valide donc pas le basculement du build CHOOF CV.
L'avertissement spécifique Expo Go apparaît uniquement dans Expo Go.
Voir [Expo : localisation](https://docs.expo.dev/guides/localization/) et
[React Native : I18nManager](https://reactnative.dev/docs/i18nmanager).

**Validation correcte** : utiliser un build natif autonome CHOOF CV. Tester aussi avec
le téléphone en arabe puis en français. Pour garantir un nouveau processus natif : Android,
Paramètres système > Applications > CHOOF CV > Forcer l'arrêt ; iOS, fermer depuis le sélecteur
d'applications, puis rouvrir. Une simple mise en arrière-plan ne suffit pas :

1. Sélectionner FR, fermer complètement, rouvrir : FR/LTR conservés.
2. Sélectionner AR, suivre le redémarrage demandé, vérifier AR/RTL ; fermer et rouvrir à nouveau.
3. Depuis AR/RTL, sélectionner FR et redémarrer : FR/LTR, sans RTL résiduel.
4. En AR/RTL, vérifier navigation principale, paramètres, profil, liste, formulaire, messaging,
   Speed Meeting et bouton retour, y compris l'ordre visuel et les éléments directionnels.

Les tests Node couvrent persistance, ordre des opérations, transitions et contrat de redémarrage
avec un modèle des flags natifs ; ils ne constituent pas une exécution native. Les tests du catalogue
contrôlent les 1 465 clés AR, les placeholders et l'absence de fallback FR.
Commandes : node --test "src/i18n/*.test.ts" src/services/languagePreferences.test.ts,
pnpm test, pnpm typecheck, pnpm lint.

Sur cet environnement Windows, le prebuild Android isolé confirme le manifeste RTL généré.
La compilation Android isolée a passé Java/Kotlin et la fusion du manifeste RTL, puis échoué
dans Ninja : chemin de dépendance AsyncStorage de plus de 260 caractères sous Windows.
La première tentative hors ligne manquait aussi du plugin KSP dans le cache ; la tentative réseau
a résolu cet artefact. Aucun APK final ni succès sur runtime natif ne sont revendiqués.
Aucun appareil ADB, émulateur ou environnement iOS n'est disponible : les quatre scénarios visuels
ci-dessus restent à valider physiquement. Le catalogue et les fonctionnalités métier sont inchangés.

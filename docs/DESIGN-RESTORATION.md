# Restauration de l'application originale CHOOF CV

7 octobre 2026. Source retrouvée : `C:/Users/omare/Desktop/CHOOFCV-auth/apps/mobile`. Les captures `CHOOFCV1.jfif` et `1.jfif` à `4.jfif` correspondent à cette application, et non au prototype `apps/feed-poc` du checkout courant.

## Travail effectué

L'application originale est copiée dans `apps/mobile`, sans ses secrets, caches, node_modules ni sorties de compilation. La source `CHOOFCV-auth` reste intacte. Composants, illustration SVG originale, icônes, couleurs, traductions FR/AR, navigation, accueil, inscription en trois étapes, lecture des documents, confirmation du mot de passe, OTP en six cases, connexion et écrans métier sont restaurés depuis leur code, sans reconstruction à partir de captures.

L'entrée habituelle de `apps/feed-poc` ouvre maintenant cette application pour que le projet déjà lancé retrouve l'interface originale. `EXPO_PUBLIC_APP_MODE=feed-poc` conserve le POC de mesure ; `EXPO_PUBLIC_APP_MODE=recipe` permet de retrouver le client minimal de recette ajouté précédemment. La copie de capture utilisée par l'accueil reconstitué n'est plus l'accueil principal.

Les dépendances sont les versions exactes de l'application originale, réinstallées depuis le cache local. Aucun script d'installation de paquet nouveau n'a été requis. Le lockfile inclut désormais `apps/mobile`.

La décision de licence D-053 a également été restaurée depuis `CHOOFCV-auth/license-policy.json` et son `docs/TECHNICAL-DECISIONS.md` : ce document enregistre une validation écrite de l'utilisateur le 2 octobre 2026 pour `react-native-svg` 15.15.4 et l'exception CC0-1.0 limitée à `mdn-data`. Il ne s'agit pas d'une approbation nouvelle ni d'une autorisation générale de CC0. L'inventaire est régénéré avec les dépendances restaurées.

## API et limites de compatibilité

La base PostgreSQL et le backend actuel ne sont pas remplacés par ceux de l'autre checkout. `recipeAuthApi.ts` traduit le contrat original des écrans d'authentification vers l'API de recette actuelle : inscription, challenge, renvoi, connexion, session dans SecureStore, récupération et logout. Le rôle serveur est normalisé ; les comptes admin sont refusés dans l'application et leur token révoqué. Les mots de passe provisoires nécessaires pour ouvrir la session après vérification restent uniquement en mémoire et ne sont pas journalisés. Redémarrer pendant l'inscription demande de reprendre le parcours.

La longueur minimale des mots de passe et les libellés sont alignés sur les douze caractères du backend actuel. La recette actuelle fonctionne par e-mail/Mailpit ; le SMS n'est pas configuré. Les écrans originaux contiennent encore des libellés d'identifiant e-mail/téléphone ; une inscription téléphonique est refusée par l'adaptateur. Les textes de consentement sont ceux du backend local, explicitement marqués comme documents de test. Une route `auth/consent-documents` expose les trois documents avec identifiant stable, version et hash du corps ; le backend conserve la version/date du consentement.

Les autres écrans métier de la source originale utilisent le contrat API de cet autre checkout. Restaurer leur code et leur design ne prouve pas leur compatibilité avec le backend ici : CV vidéo, offres/candidatures, messagerie, profil complet, référentiels, push et même le contrat des Speed Meetings originaux demandent une comparaison et une adaptation séparées. Les fonctionnalités de recette ajoutées dans cette session restent accessibles sur le web `/recruitment` et dans le mode `recipe`. Aucun endpoint manquant n'est remplacé par un faux succès.

## Tester sur le téléphone

Mise à jour : les pages entreprise, référentiels et notifications sont maintenant adaptées au backend local. Les données existantes de la fiche de Hiba ont été récupérées. Voir [MOBILE-PAGES-COMPATIBILITY.md](MOBILE-PAGES-COMPATIBILITY.md) pour les actions prises en charge, les vérifications et les autres parcours restant à adapter.

L'adresse locale `http://192.168.1.6:3000` est dans les fichiers `.env` ignorés des deux apps ; elle désigne le PC Wi-Fi, pas le téléphone. L'ancienne adresse `192.168.1.8` n'était plus assignée lors de cette restauration. Une modification d'IP du PC demande de mettre à jour ces fichiers puis de relancer Expo. Le PC et le téléphone doivent partager le réseau.

Contrôles réussis : 311 tests mobile (dont trois nouveaux tests de l'adaptateur), 61 tests API, typecheck du mobile et du point d'entrée POC, lint mobile/API, build API, export Hermes Android/iOS. Le type d'un accès au second résultat dans un ancien test discovery a été corrigé sans modifier sa vérification. Tous les composants du design original ont les mêmes hashes que la source sauvegardée. Un parcours de l'adaptateur exécuté contre l'API/PostgreSQL réels a vérifié documents/hashes, inscription, réception du code arabe dans Mailpit, vérification, login, lecture de session et logout. Deux comptes fictifs techniques ont été créés pendant ces essais. Le serveur Expo habituel a été redémarré avec cache vidé pour actualiser l'IP embarquée.

Avec le serveur Expo habituel déjà ouvert : recharger le bundle, puis vérifier que l'accueil et l'inscription sont ceux des captures. Si Metro conserve ses anciennes résolutions après la restauration des dépendances, arrêter son terminal et relancer avec cache vidé :

```powershell
pnpm.cmd --filter @choofcv/feed-poc start --clear
```

Pour lancer directement l'application originale restaurée dans son propre projet Expo :

```powershell
pnpm.cmd dev:mobile -- --clear
```

Le point d'entrée existant garde la configuration native du POC, tandis que `apps/mobile` possède celle de l'application originale. Toute génération d'app native doit être faite depuis `apps/mobile` et suivre sa configuration/permissions.

Vérification visuelle sur appareil non certifiée ici : voir `design-qa.md`. La restauration utilise les fichiers source originaux des écrans au lieu d'une imitation ; il reste à comparer l'affichage réellement rendu sur le téléphone aux captures fournies.

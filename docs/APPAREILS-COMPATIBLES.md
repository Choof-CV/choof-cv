# CHOOF CV — Appareils et versions compatibles

Référence : CDC v1.0, §12.2 « Compatibilité avec les versions récentes d'Android et iOS, liste précise à proposer
par le développeur », §20 « Quels appareils seront couverts ? ». Version du 12/10/2026 — **proposition à valider par
Choof CV**.

## 1. Versions minimales (imposées par la technologie)

| Système | Minimum | Cible de compilation | Origine |
| --- | --- | --- | --- |
| **iOS** | **iOS 16.4** | SDK iOS actuel d'Xcode | Modules Expo SDK 58 (`:ios => '16.4'`) ; React Native 0.88 accepte 15.1 mais Expo impose 16.4 |
| **Android** | **Android 7.0 (API 24)** | Android 16 (API 36) | React Native 0.88 (`minSdk = 24`, `targetSdk = 36`) |

Appareils concernés :

- **iPhone** : tous les iPhone qui reçoivent iOS 16.4 ou plus, soit l'**iPhone 8 / 8 Plus / X et plus récents**
  (y compris iPhone SE 2ᵉ et 3ᵉ génération). L'application est prévue pour iPhone (`supportsTablet: false`) : sur
  iPad, elle s'ouvre en mode iPhone.
- **Android** : téléphones sous Android 7.0 ou plus récent, avec les services nécessaires aux notifications push
  (Google Play Services) pour recevoir les notifications.

Ces minimums évoluent avec les mises à jour d'Expo (environ deux par an) : à revérifier à chaque mise à jour du SDK.

## 2. Versions recommandées (garantie de qualité)

| Système | Versions **garanties** (testées à chaque version) | Versions **acceptées** (fonctionnent, non testées à chaque version) |
| --- | --- | --- |
| iOS | les **deux dernières versions majeures** d'iOS | les versions antérieures, à partir d'iOS 16.4 |
| Android | **Android 12 à 16** | Android 7.0 à 11 |

Motif : les versions garanties couvrent la grande majorité des téléphones en usage ; les plus anciennes restent
installables, avec un risque plus élevé sur la vidéo (enregistrement, lecture HLS) et les performances.

## 3. Conditions matérielles et réseau

| Élément | Recommandation | Remarque |
| --- | --- | --- |
| Mémoire vive | 3 Go ou plus | En dessous : fil vidéo possiblement moins fluide |
| Espace libre | 500 Mo | Enregistrement et envoi du CV vidéo (fichier temporaire) |
| Caméra et micro | Caméra avant ou arrière, micro | Enregistrement du CV vidéo dans l'application |
| Écran | 4,7 pouces (iPhone SE) et plus | Maquettes conçues pour 390 points de large ; petits écrans à vérifier en recette |
| Réseau | 4G ou Wi-Fi ; 3G accepté | Streaming adaptatif 360p/540p/720p ; envoi par morceaux avec reprise |
| Langue du système | Indifférente | Français ou arabe choisi dans l'application ; arabe affiché de droite à gauche |

## 4. Appareils de recette proposés

Choix à confirmer par Choof CV selon le parc réel des utilisateurs au Maroc (proposition : privilégier Samsung et
les téléphones Android d'entrée et de milieu de gamme, très répandus).

| # | Appareil (ou équivalent) | Système | Pourquoi |
| --- | --- | --- | --- |
| 1 | iPhone récent (iPhone 15 ou plus) | Dernier iOS | Référence iOS |
| 2 | iPhone SE (2ᵉ ou 3ᵉ génération) | iOS 16 ou 17 | Petit écran, version ancienne garantie |
| 3 | Samsung Galaxy A (A15, A25, A35…) | Android 14 ou 15 | Milieu de gamme le plus courant |
| 4 | Téléphone Android d'entrée de gamme (3 Go de RAM) | Android 12 ou 13 | Performances du fil vidéo, réseau 3G |
| 5 | Google Pixel ou Samsung haut de gamme | Dernier Android | Référence Android |

Sur chaque appareil : parcours du plan de recette ([PLAN-DE-RECETTE.md](PLAN-DE-RECETTE.md)), en français et en
arabe, en Wi-Fi puis en 4G ou 3G.

## 5. Console d'administration (web)

Navigateurs récents : Chrome, Edge, Firefox et Safari (deux dernières versions), sur ordinateur, tablette et
téléphone (console responsive).

## 6. Ce qui reste à faire

- Valider cette liste avec Choof CV (Hiba Ghiati).
- Réaliser la recette sur les appareils retenus avec une version installable (comptes Expo, Apple et Google
  nécessaires, L-1) ; aujourd'hui, seuls des essais sur iPhone avec Expo Go ont été faits.

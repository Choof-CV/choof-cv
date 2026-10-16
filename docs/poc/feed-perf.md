# POC LOT 05 — Performance du feed vidéo vertical

> **Statut : PRÉPARATOIRE — AUCUNE MESURE RÉALISÉE.**
>
> - Le socle Expo / React Native est installé et le prototype se bundle pour Android et iOS.
> - **Aucune mesure Android ni iPhone n'a été faite** : pas d'appareil, pas d'Android SDK, pas de JDK, pas de ffmpeg, aucune vidéo générée.
> - Ce document ne contient aucun résultat et aucune conclusion GO/NO-GO. Les sections « Résultats » et « Conclusion GO/NO-GO » seront ajoutées après les mesures.

| Élément | Valeur |
|---|---|
| Branche | `poc/feed-perf` (D-034 : jamais fusionnée telle quelle) |
| Point de départ | `main` à `17a9098` |
| Contrat de mesure | **V1 finalisée** (`choofcv.poc.feed-perf/1`, `.adb/1`, `.server/1`, `.results/1`). `run_end` a été ajouté avant toute mesure (§4.4) |
| Versions installées | Expo SDK 57.0.25 (CLI 57.0.27), React Native 0.86.3, React 19.2.3, `expo-video` 57.0.5, TypeScript 6.0.3 |
| SHA mesuré | à renseigner au moment des mesures. Le POC doit d'abord être commité sur la branche (§3.6) |
| Données | synthétiques uniquement (mires et sons générés par ffmpeg) ; aucune donnée personnelle |
| Rapport | ce fichier ; seul ce rapport (et les mises à jour de documentation) pourra revenir dans `main` |

## 1. Objective

Vérifier, **avant** de construire le feed produit (LOT 10), que la pile retenue (D-002 : Expo / React Native, lecteur `expo-video`) tient un feed vidéo vertical plein écran à swipe sur un **Android d'entrée de gamme**, avec des critères chiffrés :

- fluidité du défilement (fil UI et fil JavaScript) ;
- démarrage rapide de chaque vidéo après un swipe (time-to-first-frame) grâce au préchargement ;
- peu de rebuffering, sur Wi-Fi et sur un profil mobile moyen simulé ;
- mémoire bornée après 100 swipes ;
- processus stable : une seule vidéo audible à la fois, aucun crash, aucun ANR, processus jamais tué.

Risques couverts : R09 (performance du feed), D-002 (choix Expo/RN, réexamen Flutter si NO-GO), R30 (compatibilité pnpm / Expo dans le monorepo).

## 2. Scope

**Dans le périmètre**
- Un prototype jetable : un seul écran de feed vertical, lecteur `expo-video`, vidéos HLS synthétiques servies localement.
- Le contrat de mesure V1, l'instrumentation, les outils de mesure et d'analyse, le protocole et ce rapport.
- La vérification de R30 (Expo SDK 57 dans le workspace pnpm), sur la branche uniquement.

**Hors périmètre**
- Toute fonctionnalité produit : comptes, API, CV, recrutement, upload, transcodage de production, CDN, analytics.
- Toute donnée personnelle ou vidéo réelle ; tout fournisseur externe ; tout réseau public.
- L'API NestJS : elle n'intervient jamais dans le POC. `POST /metrics` appartient au serveur de test du POC (§3.7).
- Toute modification de `main` autre que ce rapport, via une PR de documentation.
- Toute nouvelle décision d'architecture : un apprentissage validé sera réimplémenté proprement dans le lot concerné.

## 3. Architecture du POC

### 3.1 Fichiers

```
apps/feed-poc/
  package.json, app.json, tsconfig.json, tsconfig.tools.json, eslint.config.mjs, .gitignore
  index.ts, App.tsx               point d'entrée ; mode libre / run mesuré / erreur selon l'URL de lancement
  src/config.ts                   configuration fixe (serveur, clips, cache désactivé)
  src/feed/FeedScreen.tsx         FlatList paginée, élément actif, avance automatique, boucle requestAnimationFrame
  src/feed/FeedItem.tsx           page plein écran, VideoView « cover » sans contrôles
  src/feed/playerPool.ts          3 lecteurs réutilisés (précédent / courant / suivant)
  src/feed/catalog.ts             éléments synthétiques → playlists HLS locales (/r/<run_id>/…)
  src/metrics/types.ts            contrat de mesure V1 (aucun import React Native)
  src/metrics/runConfig.ts        URL de lancement → en-tête du run ; versions et SHA du build
  src/metrics/runController.ts    phases swipe → continuous_playback → run_end
  src/metrics/stallDetector.ts    règle de détection des stalls (§4.9)
  src/metrics/jsFps.ts            échantillonneur js_fps (§4.10)
  src/metrics/recorder.ts         événements en mémoire pendant le run
  src/metrics/exporter.ts         export après run_end : journal local toujours, POST /metrics optionnel
  src/metrics/session.ts          assemblage de la mesure d'un run (logique pure, entrées/sorties injectées)
  src/metrics/*.test.ts           tests node:test (TypeScript exécuté par Node 24, sans outil supplémentaire)
  tools/lib/analysis.mjs          analyse : validation, métriques par phase, capacités, seuils, verdicts
  tools/analyze.mjs               runs/<run_id>.jsonl (+ .adb.json, .server.jsonl) → results.json
  tools/hls-server.mjs            serveur HLS de test, POST /metrics, octets servis par run, profils réseau
  tools/parse-adb.mjs             gfxinfo, meminfo, pidof, tampon crash, journal filtré, JSONL depuis logcat
  tools/generate-hls.sh           génération ffmpeg (préparé, JAMAIS EXÉCUTÉ)
  tools/scenario-android.sh       scénario adb (préparé, JAMAIS EXÉCUTÉ)
  tools/*.test.mjs                tests node:test
```

Tous les fichiers de `src/metrics/` sont en TypeScript sans React Native. Ils sont testés par `node --test` : Node 24 exécute directement le TypeScript, les imports internes portent l'extension `.ts` et seule la syntaxe effaçable est admise (`erasableSyntaxOnly`). Metro résout ces imports, ce que les exports Android et iOS ont vérifié.

`src/metrics/package.json` ne contient que `{"type": "module"}`. C'est une portée de module Node limitée à ce dossier, qui évite l'avertissement `MODULE_TYPELESS_PACKAGE_JSON` et le traitement en CommonJS par TypeScript. Le paquet Expo, lui, reste sans `"type"` (§9.2). Les bundles sont identiques avec ou sans ce fichier.

### 3.2 Application

- Un seul écran, sans navigation, en portrait.
- **Liste** : `FlatList` du cœur de React Native, paginée (`pagingEnabled`, hauteur de page égale à celle de l'écran, `getItemLayout`). Fenêtre de rendu : `windowSize` 3, rendu initial 1, lots de 1.
- **Élément actif** : élément visible à au moins 80 % (`onViewableItemsChanged`).
- **Pool de 3 lecteurs** (`createVideoPlayer`), l'élément *i* utilisant toujours le lecteur *i* mod 3 :
  - courant : en lecture, avec le son ;
  - suivant : source chargée par `replaceAsync`, en pause, muet (préchargement) ;
  - précédent : en pause, muet.
- **Rendu** : `VideoView` en `contentFit="cover"` (vidéos 9:16), sans contrôles natifs.
- **Défilement pendant la lecture continue** : le défilement manuel est désactivé (`scrollEnabled=false`) ; seule l'avance automatique fait défiler le feed (`scrollToIndex`, cause `auto_advance`).
- **Modes selon l'URL de lancement** :
  - aucune URL : **mode libre**, aucune mesure ;
  - URL de run valide et cohérente avec le build : **run mesuré** ;
  - sinon : **« Run refusé »** avec la liste des erreurs, aucune mesure.
- `@shopify/flash-list` n'est pas utilisé. Il ne serait essayé qu'en variante, si la référence `FlatList` échouait aux seuils.

### 3.3 Serveur HLS de test (`tools/hls-server.mjs`)

**Contenu servi**
- En GET/HEAD, uniquement les fichiers `.m3u8`, `.ts`, `.m4s` et `.mp4` du dossier `apps/feed-poc/media/hls/`.
- Plage d'octets unique acceptée.
- En-têtes : `Cache-Control: no-store` et `X-Poc-Network-Profile`.

**Chemins refusés (404)**
- Encodage invalide, octet nul, antislash, `:`.
- Segments `.` ou `..`, fichiers ou dossiers cachés.
- Extension hors liste.
- Lien symbolique sortant du dossier (contrôle `realpath`).
- Préfixe de run invalide.

**Attribution au run : `/r/<run_id>/<chemin HLS>`**
- Chaque requête préfixée est enregistrée dans `runs/<run_id>.server.jsonl` (§4.5).
- Les URI relatives des playlists conservent le préfixe : toutes les requêtes du lecteur sont attribuées au run.

**`POST /metrics?run_id=<id>`** (§3.7)
- Validation stricte ; l'en-tête doit être le premier enregistrement ; corps limité à 1 Mio.
- Écriture dans `runs/<run_id>.jsonl` uniquement.

**Profils réseau**

| Profil | Débit | Latence ajoutée |
|---|---|---|
| `wifi` | aucune limitation artificielle | aucune |
| `mobile-avg` | ≈ 1500 kbit/s, partagé entre les réponses HLS en cours | ≈ 150 ms avant chaque réponse HLS servie |

- Écoute sur `127.0.0.1` par défaut ; seules les adresses de bouclage sont acceptées.
- Android y accède par `adb reverse`. Le chemin réseau iOS reste à définir.

> **Simulation contrôlée, pas un réseau mobile réel** : débit et latence appliqués au niveau applicatif, sans perte de paquets, gigue, variation de débit, état radio ni comportement TCP cellulaire. Les valeurs réellement obtenues sont mesurées avant chaque série et reportées dans l'en-tête du run.

### 3.4 Vidéos de test (`tools/generate-hls.sh`, non exécuté)

**Contenu**
- 20 clips de **15 s**, 30 images/s, au format **vertical 9:16**.
- Image : mire `testsrc2` teintée différemment pour chaque clip. Son : sinusoïde de fréquence propre à chaque clip.
- Ni texte, ni police, ni personne.

**Échelle HLS proposée**

| Rendition | Dimensions | Débit vidéo |
|---|---|---|
| 240p | 240×426 | 300 kbit/s |
| 360p | 360×640 | 600 kbit/s |
| 540p | 540×960 | 1200 kbit/s |
| 720p | 720×1280 | 2000 kbit/s |

Audio : AAC 64 kbit/s.

**Format HLS et reproductibilité**
- Segments MPEG-TS de 2 s, une image clé toutes les 2 s.
- Playlist maître listant les renditions de la plus basse à la plus haute.
- `GENERATION.txt` consigne la version de ffmpeg, les paramètres et les empreintes SHA-256.

**Licence de ffmpeg et de l'encodeur — AUCUNE DÉCISION PRISE, à valider avant toute génération**
- `libx264` (valeur par défaut du script) suppose une compilation de ffmpeg configurée en GPL.
- Alternative : `libopenh264`, dont le code est sous BSD-2-Clause. Conditions de brevet H.264 : **À VÉRIFIER**.
- Dans les deux cas, ffmpeg reste un outil local et les vidéos restent dans `apps/feed-poc/media/`, non versionné.

### 3.5 Cache vidéo

- `VideoSource.useCaching` (`expo-video` 57.0.5) est **forcé à `false`** dans le catalogue ; c'est aussi la valeur par défaut documentée.
- Le serveur envoie `Cache-Control: no-store`.
- Sur iOS, `expo-video` ne met de toute façon pas en cache les sources HLS.
- `getCurrentVideoCacheSize()` existe et permettrait de vérifier que le cache reste vide. Ce contrôle n'est pas encore intégré au run.

### 3.6 Identification d'un run

Un run reçoit tout par **une seule URL de lancement**, construite par `tools/scenario-android.sh` et ouverte par `adb shell am start -a android.intent.action.VIEW -d <url>` (schéma `choofcvfeedpoc`, déclaré dans `app.json`) :

```
choofcvfeedpoc://run?run_id=…&git_sha=…&build=release&warmup=0&swipes=100&interval_ms=3000&continuous_s=600
  &profile=wifi&measured_down_kbps=…&measured_rtt_ms=…&model=…&os_version=…&ram_gb=…&refresh_hz=…
  &external=process_liveness,memory,gfxinfo,server_bytes
```

| Élément | Source | Contrôle |
|---|---|---|
| `run_id` | argument du scénario | motif strict, noms réservés Windows refusés ; dossier `runs/<run_id>` inexistant ; doublon refusé par l'analyseur |
| SHA Git | `git rev-parse HEAD` (scénario) **et** SHA intégré au build (`EXPO_PUBLIC_FEED_POC_GIT_SHA`) | l'application refuse le run si les deux diffèrent ou si le build n'en a pas. Le scénario refuse si `apps/feed-poc` diffère de `HEAD` (fichiers modifiés ou non suivis, hors `runs/`) |
| Profil appareil | modèle, version d'Android et RAM lus par adb ; fréquence d'affichage fournie par l'opérateur (`REFRESH_HZ`) | valeurs validées par l'application ; jamais de numéro de série |
| Profil réseau | `PROFILE` (celui du serveur), débit et latence mesurés par l'opérateur | profils du journal serveur comparés au profil déclaré par l'analyseur |
| Scénario | swipes, intervalle, durée de lecture continue | mêmes valeurs pour l'application (phases) et le scénario (swipes) |
| Capacités externes | `external` | toute capacité non déclarée vaut `missing` |
| Phase | émise par l'application (§4.6), transmise au scénario par des marqueurs de journal | — |

**Build release mesuré et SHA embarqué**

Procédure prévue, non exécutée :
1. Commiter l'état mesuré sur `poc/feed-perf`. `git status --porcelain -- apps/feed-poc` doit être vide ; `runs/`, `media/`, `android/`, `ios/` et `.expo/` sont ignorés.
2. Dans le même shell :
   - `EXPO_PUBLIC_FEED_POC_GIT_SHA=$(git rev-parse HEAD)` (SHA complet, 40 caractères) ;
   - `EXPO_PUBLIC_APP_MODE=feed-poc`, pour sélectionner le POC au lieu du parcours métier de recette ;
   - `EXPO_NO_DOTENV=1`, pour qu'aucun fichier `.env` n'injecte de valeur ;
   - `EXPO_NO_TELEMETRY=1`.
3. Construire avec le cache du bundler vidé (le SHA est inliné au moment de la transformation du bundle).
4. Vérifier le SHA dans le bundle de l'APK : il y est lisible en clair, y compris en bytecode Hermes (vérifié sur un export avec une valeur de test).
5. Au lancement, l'application compare ce SHA à celui de l'URL de run et refuse le run en cas d'écart ou d'absence. Le scénario refuse un arbre `apps/feed-poc` différent de `HEAD`.

L'inlining a été vérifié sur des exports hors dépôt : la variable est remplacée par sa valeur dans le bundle (`inline-env-vars` de `babel-preset-expo`) ; sans elle, `BUILD_GIT_SHA` vaut `null` et le run est refusé.

Le même `run_id` relie :
- l'en-tête du run ;
- les URL `/r/<run_id>/` servies par le serveur ;
- `runs/<run_id>.jsonl`, `runs/<run_id>.server.jsonl` et `runs/<run_id>.adb.json` ;
- les collectes brutes dans `runs/<run_id>/`.

### 3.7 Export des mesures et rôle de `POST /metrics`

- **Pendant le run**, les événements restent **en mémoire** : ni réseau ni écriture de journal, pour ne pas perturber ce qui est mesuré. Seuls quelques marqueurs de phase `FEEDPOC_MARK|<run_id>|…` sont écrits, pour synchroniser le scénario.
- **Après `run_end`** :
  1. **Export local, toujours** : chaque ligne JSONL est écrite dans le journal de l'application (`FEEDPOC|<run_id>|<n>/<total>|<json>`). Le scénario collecte ce journal en continu, puis `parse-adb.mjs logcat-jsonl` reconstitue `runs/<run_id>/app-log.jsonl`. Une ligne manquante ou tronquée donne une erreur, jamais une reconstitution partielle.
  2. **`POST /metrics`, optionnel** : envoi par lots au serveur HLS de test du POC, **jamais à l'API NestJS**. Un échec d'envoi n'affecte ni le feed ni l'export local.
  3. Si `runs/<run_id>.jsonl` n'a pas été reçu, le scénario le recrée depuis le journal. S'il a été reçu, les deux sont comparés.

## 4. Measurement schema (contrat V1)

La source de vérité est `apps/feed-poc/src/metrics/types.ts`. Sa cohérence avec l'analyseur est testée (`tools/schema.test.mjs`). Un test d'intégration (`src/metrics/session.test.ts`) fait passer un run simulé par l'application puis par l'analyseur, et exige zéro problème de validité.

### 4.1 Fichiers d'un run (dossier `apps/feed-poc/runs/`)

| Fichier | Contenu | Producteur |
|---|---|---|
| `<run_id>.jsonl` | ligne 1 : en-tête ; puis un événement par ligne | application (`POST /metrics`, ou reconstitution depuis le journal) |
| `<run_id>.server.jsonl` | en-tête du journal ; puis une ligne par requête HLS préfixée | `hls-server.mjs` |
| `<run_id>/` | `meminfo-<point>.txt`, `pid-<point>.txt`, `gfxinfo*.txt`, `crash.txt`, `process-log.txt`, `device.txt`, `run-url.txt`, `app-log.txt`, `app-log.jsonl` | `scenario-android.sh` |
| `<run_id>.adb.json` | synthèse Android | `parse-adb.mjs bundle` |
| `results.json` | analyse | `analyze.mjs` |

Le `run_id` est unique : deux fichiers portant le même `run_id` font échouer l'analyse, avec une erreur explicite.

### 4.2 En-tête du run

`schema`, `run_id`, `git_sha` (celui du build), `expo_sdk`, `react_native`, `expo_video`, `device` (`platform`, `model`, `os_version`, `ram_gb`, `refresh_hz`), `build` (`type`, `js_dev` = `__DEV__`), `network_profile` (`name`, cibles `down_kbps` / `rtt_ms`, valeurs mesurées), `scenario` (`swipes`, `interval_ms`, `continuous_s`, `warmup`), `instrumentation` (les 8 capacités).

L'en-tête est construit par `buildRunHeader` et validé par le même validateur que l'analyseur ; c'est testé.

### 4.3 Capacités

- **Mesurées par l'application**, toujours `enabled` en run mesuré : `first_frame`, `playback_state`, `stall`, `js_fps`.
- **Mesurées hors application**, déclarées par le scénario : `process_liveness`, `memory`, `gfxinfo`, `server_bytes`.

**Règles de l'analyseur (anti-faux PASS)**

| Situation | Valeur | Statut du critère | Run |
|---|---|---|---|
| Capacité déclarée `missing` | `not-instrumented` | `NOT-INSTRUMENTED` | `INCOMPLETE` |
| Capacité `enabled`, donnée absente | `missing` | `MISSING` | `INCOMPLETE` |
| Capacité `missing`, données présentes | — | — | `INCOMPLETE` (problème de validité) |
| Donnée partielle (ex. stall non terminé) | `incomplete-data` | `INCOMPLETE-DATA` | `INCOMPLETE` |
| Trop peu d'échantillons | `insufficient-data` | `INSUFFICIENT-DATA` | `INCOMPLETE` |

### 4.4 Événements

Tous les événements portent `t_ms` (horloge monotone, `performance.now()`).

| Type | Champs | Émission |
|---|---|---|
| `session_start` | — | montage de l'écran du run ; il suit l'en-tête. **Il n'y a pas d'événement `run_start` séparé** |
| `phase_start` / `phase_end` | `phase`, `wall_ms` | contrôleur de phases (§4.6) |
| `item_active` | `index`, `cause` (`initial` / `swipe` / `auto_advance`) | élément visible à au moins 80 % |
| `first_frame` | `index`, `video_height?` | premier `VideoView.onFirstFrameRender` après chaque chargement de source. Les rappels suivants (changement de qualité) sont ignorés |
| `status` | `index`, `status` | `statusChange` de chaque lecteur du pool |
| `playing` | `index`, `playing` | `playingChange` de chaque lecteur du pool |
| `stall_start` / `stall_end` | `index` | règle §4.9 |
| `error` | `index?`, `message`, `fatal` | erreur du lecteur (message technique uniquement) |
| `js_fps` | `fps`, `max_frame_gap_ms`, `window_ms` | §4.10, phase `swipe` uniquement |
| **`run_end`** | `wall_ms` | **une seule fois, en dernier**, juste après `phase_end continuous_playback`. Rien ne peut le suivre |

**Pourquoi `run_end` est nécessaire.** Sans lui, un run tronqué (crash, export incomplet, arrêt de l'application) serait indiscernable d'un run terminé : son dernier événement serait pris pour la fin. Avec `run_end` :
- l'analyseur rend `INCOMPLETE` tout run où il est absent, répété ou suivi d'autres événements ;
- un stall encore ouvert à `run_end` reste ouvert, donc `INCOMPLETE`, jamais borné artificiellement ;
- l'application sait quand exporter : après `run_end`, donc hors période de mesure.

### 4.5 Journal d'octets du serveur

- En-tête : `{ schema, run_id, profile }`.
- Une ligne par requête : `t_start_wall_ms`, `t_end_wall_ms`, `method`, `path`, `rendition`, `status`, `body_bytes` (corps HLS), `header_bytes` (en-têtes HTTP, approximation), `completed`, `profile`.

### 4.6 Phases

| Phase | Début | Fin | Activations attendues | Mesures propres |
|---|---|---|---|---|
| lancement (hors phase) | `session_start` | première image de l'élément initial | une activation `initial` | premier lancement |
| `swipe` | première image de l'élément initial | `interval_ms` après l'activation du N-ième swipe | `scenario.swipes` activations `swipe` | time-to-first-frame, **js_fps**, **gfxinfo**, mémoire 0 / 20 / 50 / 100, pause de la précédente, stalls |
| `continuous_playback` | fin de la phase swipe | `continuous_s` après son début | activations `auto_advance` (fin de chaque vidéo) | stalls, time-to-first-frame des avances automatiques (sans seuil), mémoire de fin |

Un `auto_advance` ne peut pas être compté comme un swipe, pour trois raisons :
1. seul `RunController` en déclenche, et uniquement en phase continue ;
2. le défilement manuel y est désactivé ;
3. l'analyseur ne compte que les activations `swipe` de la phase swipe, et signale tout `auto_advance` hors de la phase continue, tout `swipe` hors de la phase swipe et tout `js_fps` hors de la phase swipe.

Tout cela est testé.

### 4.7 Données Android

`gfxinfo` (phase swipe), `meminfo[]` (points `swipe-000/020/050/100`, `continuous-end`), `process.pid_samples[]`, `process.crashes`, `anrs`, `lmk_kills`, `died_log`. Une donnée non collectée vaut `null` ou une liste vide, **jamais 0**.

### 4.8 Métriques par portée

- **`run`** :
  - `first_launch_ms`, `first_launch_video_height`, `activations`, `items_without_first_frame`, `max_concurrent_playing`, `playing_overlap_ms`, `stalls_outside_phases`, `errors`, `fatal_errors` ;
  - processus : `process_deaths`, `crashes`, `anrs`, `lmk_kills`, `process_died_log` ;
  - octets : `http_requests`, `hls_body_bytes`, `http_header_bytes`, `incomplete_responses`, `server_span_ms`, `data_mb_per_min` (exige au moins 60 s).
- **`swipe`** :
  - `duration_ms`, `swipes` ;
  - time-to-first-frame : `ttff_samples`, `ttff_preloaded`, `ttff_median_ms`, `ttff_p90_ms`, `ttff_max_ms` ;
  - `previous_pause_max_ms` ;
  - fil JavaScript : `js_fps_samples`, `js_fps_median`, `js_fps_p10`, `js_max_freeze_ms` ;
  - stalls : `stall_count`, `unterminated_stalls`, `stall_total_ms`, `stalled_share`, `stalls_per_minute`, `max_stall_ms` ;
  - fil UI : `ui_total_frames`, `ui_janky_share`, `ui_janky_share_legacy`, `ui_frame_time_p50_ms`, `ui_frame_time_p90_ms` ;
  - mémoire : `memory_swipe_20_mib`, `memory_swipe_100_mib`, `memory_growth_20_100`.
- **`continuous_playback`** : `duration_ms`, `auto_advances`, les métriques de stalls, `ttff_*` des avances automatiques, `memory_end_mib`.

**Règles de calcul**
- Médiane, p10 et p90 par interpolation linéaire entre rangs (« type 7 »). p10 et p90 exigent au moins 10 échantillons.
- Arrondi à 6 décimales.
- Une image rendue pendant le préchargement donne un time-to-first-frame de 0.
- Un swipe dont la vidéo précédente n'a jamais joué est ignoré pour `previous_pause_max_ms`.

### 4.9 Règle de détection des stalls (`src/metrics/stallDetector.ts`)

`expo-video` 57.0.5 n'expose **aucun événement de rebuffering**. La règle repose uniquement sur `statusChange`, dont la sémantique a été vérifiée dans le code natif installé :

| Plateforme | `status: "loading"` | `status: "readyToPlay"` | `playing` |
|---|---|---|---|
| Android (Media3 / ExoPlayer) | `STATE_BUFFERING` | `STATE_READY` | `ExoPlayer.isPlaying`, faux pendant le buffering |
| iOS (AVPlayer) | `timeControlStatus = waitingToPlayAtSpecifiedRate` (l'évaluation instantanée du débit est filtrée par `expo-video`) | lecteur prêt, tampon non vide | `timeControlStatus = playing` |

**Règle** : un stall de l'élément **actif** commence au passage de son statut à `loading` si les trois conditions suivantes sont réunies :
- sa première image a déjà été rendue ;
- sa lecture est demandée ;
- la vidéo n'est pas terminée.

Il se termine :
- au retour à `readyToPlay` ;
- sur une erreur ou un statut `idle` ;
- à la fin de la vidéo ;
- quand l'élément cesse d'être actif (swipe).

**Précisions**
- Le chargement avant la première image n'est pas un stall : il relève du time-to-first-frame.
- Une attente après une première image préchargée, donc une image figée, **est** un stall, tel que l'utilisateur le voit.
- Un stall ouvert à `run_end` rend le run `INCOMPLETE`.
- `bufferedPosition`, `currentTime` et `timeUpdate` ne sont **pas** utilisés : ils n'apportent pas de signal plus direct, et `timeUpdate` ajouterait du travail JavaScript pendant la mesure.

**« Lecture demandée »**
- Vrai à l'activation, puisque le POC lance toujours l'élément actif.
- Faux après une mise en pause volontaire (`setPlaybackRequested`), qui termine aussi un stall ouvert. Le POC ne met jamais l'élément actif en pause pendant un run.

**Durée minimale**
- `MIN_STALL_DURATION_MS` (`tools/lib/analysis.mjs`) vaut **0** : tous les stalls comptent, aucune valeur n'est décidée.
- Elle s'applique uniquement à l'analyse, jamais à l'enregistrement : les données brutes restent complètes et réanalysables.
- Les stalls terminés plus courts sont exclus des métriques et rapportés (`short_stalls_ignored`). Un stall non terminé compte toujours.
- `results.json` indique la valeur appliquée (`thresholds.min_stall_duration_ms`).

**Statut** : capacité `stall` **partiellement instrumentée**. C'est une détection **dérivée** du statut du lecteur, **pas une mesure native de rebuffering** ; la règle est vérifiée dans le code source d'`expo-video`, mais reste à confirmer sur appareil réel.

### 4.10 Fil JavaScript (`src/metrics/jsFps.ts`)

- **Fréquence d'échantillonnage** : un appel par rappel `requestAnimationFrame` du fil JavaScript, soit au plus la fréquence d'affichage.
- **Période** : pendant la phase `swipe` uniquement. La boucle s'arrête après la phase swipe.
- **Fenêtre** : 1 s. `fps` = images comptées × 1000 / durée réelle de la fenêtre ; `max_frame_gap_ms` = plus long intervalle entre deux rappels ; `window_ms` = durée réelle.
- **Agrégats** (analyseur) : `js_fps_median`, `js_fps_p10` (au moins 10 échantillons), `js_max_freeze_ms` (maximum de `max_frame_gap_ms`).
- **Données manquantes** : une fenêtre inachevée est abandonnée, jamais extrapolée. Sans échantillon, `missing` ; une capacité déclarée mais sans échantillon est un problème de validité.
- **Ce n'est pas le débit d'images natif** : le fil UI est mesuré par `gfxinfo`.

### 4.11 Capacités réellement instrumentées (`expo-video` 57.0.5 et outils)

| Capacité | Statut | Base réelle |
|---|---|---|
| Première image | **partially-instrumented** | `VideoView.onFirstFrameRender`. Il se répète lors d'un changement de qualité, d'où la déduplication. Son comportement hors écran (préchargement) reste à confirmer sur appareil |
| Lecture | **instrumented** | `playing` et `playingChange`, `status` et `statusChange` de chaque lecteur ; `play()` / `pause()` |
| Buffering / stall | **partially-instrumented** | aucun événement dédié : règle dérivée de `statusChange` (§4.9) |
| Qualité / rendition | **partially-instrumented** | `videoTrack.size.height` au moment de la première image, `videoTrackChange` disponible. Sur iOS, il faut une URI `.m3u8` ou `contentType: "hls"`. Seule la rendition de démarrage est exploitée |
| Changement de source | **instrumented** (API) | `replaceAsync` ; le changement n'est pas enregistré comme événement V1 |
| Cache | contrôlé (**not-instrumented** comme mesure) | `useCaching: false` ; `getCurrentVideoCacheSize()` disponible mais pas encore utilisé |
| Mémoire | **partially-instrumented** (Android, hors application) | `dumpsys meminfo`, format à confirmer. iOS : `not-instrumented` |
| Vivacité du processus | **partially-instrumented** (Android, hors application) | PID, tampon crash, journal filtré ; formats à confirmer, relevé aux seuls points de collecte. iOS : `not-instrumented` |
| Fil UI | **partially-instrumented** (Android) | `dumpsys gfxinfo` de la phase swipe ; format à confirmer |
| Octets servis | **instrumented** (serveur) | `runs/<run_id>.server.jsonl` |

## 5. Test protocol (méthodologie reproductible)

**Vidéos**
- 20 clips 9:16 de 15 s à 30 images/s, échelle 240p / 360p / 540p / 720p, segments de 2 s (§3.4).
- Générés une fois ; `GENERATION.txt` est versionné avec le rapport.

**Appareil et build**
- Android d'entrée de gamme : Android 11 à 13, 2 à 3 Go de RAM, 60 Hz. Appareil dédié, sans compte ni donnée personnelle.
- Build **release** produit depuis le SHA mesuré, avec `EXPO_PUBLIC_FEED_POC_GIT_SHA` ; `js_dev = false`.

**Préparation**
- Batterie ≥ 50 %, appareil refroidi, autres applications fermées.
- Luminosité fixe, mode avion avec Wi-Fi seul.
- Serveur HLS lancé avec le profil voulu.

**Réseau**
- `wifi` : aucune limitation.
- `mobile-avg` : simulation à ≈ 1500 kbit/s et +150 ms.
- Débit et latence réellement obtenus mesurés avant chaque série, puis passés au scénario.

**Runs**
- Un `run_id` unique par run.
- Un run de **chauffe** (`WARMUP=1`), exclu de l'analyse.
- Puis **3 runs retenus par profil**, par appareil et par SHA.
- Deux SHA ne sont jamais agrégés.

**Scénario Android (`tools/scenario-android.sh`)**
1. Arrêt de l'application, puis lancement par l'URL du run.
2. Attente du marqueur `phase_start swipe`.
3. Phase swipe :
   - point `swipe-000` (mémoire et PID), puis `gfxinfo reset` ;
   - **100 swipes vers l'avant toutes les 3 s** (`adb shell input swipe`) ;
   - points aux swipes 20, 50 et 100 ;
   - collecte `gfxinfo`.
4. **Lecture continue de 600 s** (`auto_advance`, défilement manuel verrouillé), puis point `continuous-end`.
5. Attente de l'export. Tampon crash et journal système filtré sur le package, lus depuis le début du run, sans effacement.
6. Reconstitution du JSONL depuis le journal, synthèse adb, puis `analyze.mjs`.

**Collecte serveur**
- `runs/<run_id>.server.jsonl` : octets HLS, en-têtes, rendition.
- `data_mb_per_min` porte sur l'ensemble du run.

**Mémoire** : TOTAL PSS de `dumpsys meminfo` aux points de collecte ; croissance mesurée entre les swipes 20 et 100.

**Conditions d'incomplétude** (run `INCOMPLETE`, jamais `PASS`)
- capacité absente, ou déclarée sans donnée ;
- `run_end` absent, répété ou suivi d'événements ;
- stall ouvert à la fin ;
- phase absente, non terminée ou trop courte ;
- nombre de swipes différent du scénario ;
- cause d'activation hors de sa phase, ou `js_fps` hors de la phase swipe ;
- build non release, ou `js_dev` actif ;
- profil `mobile-avg` non mesuré, ou profil du serveur différent ;
- ligne d'entrée invalide ;
- échantillons insuffisants.

**iPhone (indicatif)**
- Chemin réseau et chemin de build à définir.
- `process_liveness`, `memory` et `gfxinfo` sont déclarés `missing`.

**Vérifications manuelles** : enregistrement d'écran d'au moins un run par profil ; écran noir ≤ 300 ms ; aucun chevauchement audio audible.

## 6. Proposed thresholds

> **Statut : PROPOSED / TO BE VALIDATED** (`thresholds.status = "proposed-not-validated"`). Aucune valeur n'a été modifiée depuis la proposition initiale.
>
> Pour toutes les lignes :
> - **profil appareil** : Android d'entrée de gamme (§5), en build release ;
> - **nombre de runs** : au moins 3 runs retenus par profil réseau, par appareil et par SHA, plus 1 run de chauffe exclu ;
> - **règle GO/NO-GO** : chaque run retenu doit satisfaire le critère ; un seul run en échec rend le SHA `FAIL` (§7).
>
> iPhone : indicatif, hors verdict.

| Critère | Métrique (unité) | Phase | Wi-Fi | Mobile moyen | Règle de calcul |
|---|---|---|---|---|---|
| `ui_frame_time_p50` | temps d'image p50 gfxinfo (ms) | swipe | ≤ 18,18 | ≤ 18,18 | « 50th percentile » de `dumpsys gfxinfo` après reset (≈ médiane ≥ 55 fps) |
| `ui_frame_time_p90` | temps d'image p90 gfxinfo (ms) | swipe | ≤ 22,22 | ≤ 22,22 | « 90th percentile » (≈ p10 ≥ 45 fps) |
| `ui_janky_share` | images saccadées (part) | swipe | ≤ 0,10 | ≤ 0,10 | « Janky frames » ÷ « Total frames rendered » |
| `js_fps_median` | fil JavaScript (fps) | swipe | ≥ 50 | ≥ 50 | médiane des fenêtres de 1 s (§4.10) |
| `js_max_freeze_swipe` | gel JavaScript (ms) | swipe | ≤ 700 | ≤ 700 | maximum de `max_frame_gap_ms` |
| `ttff_median` | time-to-first-frame (ms) | swipe | ≤ 500 | ≤ 1000 | médiane sur les activations `swipe` (préchargée = 0) |
| `ttff_p90` | time-to-first-frame (ms) | swipe | ≤ 1000 | ≤ 2000 | p90 (au moins 10 échantillons) |
| `first_launch` | première vidéo (ms) | lancement | ≤ 1500 | ≤ 2500 | première image de l'élément initial − `session_start` |
| `stalled_share_swipe` / `_continuous` | rebuffering (part) | chaque phase | ≤ 0,005 | ≤ 0,02 | durée des stalls ÷ durée de la phase |
| `stalls_per_minute_swipe` / `_continuous` | stalls (/min) | chaque phase | ≤ 1 | ≤ 1 | nombre ÷ durée de la phase (au moins 60 s) |
| `max_stall_swipe` / `_continuous` | stall le plus long (ms) | chaque phase | ≤ 3000 | ≤ 3000 | maximum ; stall ouvert → `incomplete-data` |
| `memory_after_100` | TOTAL PSS (Mio) | swipe | ≤ 350 | ≤ 350 | point `swipe-100` |
| `memory_growth` | croissance (part) | swipe | ≤ 0,15 | ≤ 0,15 | (`swipe-100` − `swipe-020`) ÷ `swipe-020` |
| `one_video_per_item` | éléments sans image (nombre) | run | = 0 | = 0 | activations sans première image avant la suivante |
| `no_concurrent_playback` | lecteurs simultanés (nombre) | run | ≤ 1 | ≤ 1 | maximum de lecteurs à `playing = true` |
| `previous_paused` | pause de la précédente (ms) | swipe | ≤ 150 | ≤ 150 | maximum du délai swipe → `playing = false` de la précédente |
| `no_crash` | crashs (nombre) | run | = 0 | = 0 | tampon crash (Java et natif) |
| `process_alive` | disparitions / remplacements (nombre) | run | = 0 | = 0 | PID aux points de collecte |
| `no_anr` | ANR (nombre) | run | = 0 | = 0 | « ANR in <package> » |
| `mobile_start_rendition` | hauteur au lancement (px) | lancement | non applicable | ≤ 360 | `videoTrack.size.height` à la première image |
| *manuel* `black_screen` | écran noir (ms) | swipe | ≤ 300 | ≤ 300 | enregistrement d'écran |
| *manuel* `no_audio_overlap` | chevauchement audible | run | aucun | aucun | enregistrement d'écran |

- **Seul changement de structure, sans changement de valeur** : `js_max_freeze_continuous` est retiré, puisque le fil JavaScript n'est plus mesuré qu'en phase swipe (§4.10).
- `process_alive` et `no_anr` restent proposés.
- **Rapportés sans seuil** : `data_mb_per_min`, octets HLS et d'en-têtes, répartition par rendition ; `js_fps_p10` ; `lmk_kills` ; erreurs ; time-to-first-frame et mémoire de la lecture continue.

## 7. GO/NO-GO methodology

**Verdict automatique par run**
- `FAIL` : au moins un critère échoue.
- `INCOMPLETE` : un critère n'a pas de valeur numérique, une entrée est invalide ou une condition de §5 n'est pas remplie.
- `PASS` : tous les critères automatiques passent.
- `INVALID` : en-tête illisible.

**Verdict automatique par SHA Git** (Android uniquement)
- `FAIL` si un run retenu échoue.
- `PASS` si, pour chaque appareil et chaque profil, au moins 3 runs retenus passent, avec des versions identiques.
- `INCOMPLETE` sinon.

**Décision humaine, consignée dans ce rapport**
- **GO** : `PASS` sur l'Android d'entrée de gamme pour les deux profils, et vérifications manuelles conformes.
- **Critère en échec** : une seule itération d'optimisation, sur un nouveau SHA et une série complète.
- **NO-GO** : si un critère reste en échec après cette itération. Le NO-GO déclenche le réexamen de D-002 (Flutter) avant le LOT 10.
- Toute exception doit être justifiée et validée explicitement.

## 8. Known limitations

**Réseau**
- Réseau simulé (§3.3).
- Le chemin `adb reverse` passe par l'USB.

**Formats et mesures externes**
- Formats adb reconstitués sans appareil. Aucun kill mémoire réel n'est détecté à ce stade : on ne fait que le stocker.
- `gfxinfo` mesure la durée de rendu des images ; la conversion depuis les seuils en fps est une approximation.
- `header_bytes` est une approximation ; `data_mb_per_min` n'est pas réparti par phase.

**Instrumentation**
- Stalls : règle dérivée du statut (§4.9), à confirmer sur appareil.
- Première image hors écran et rendition : à confirmer.
- Le chevauchement audio n'est approché que par la lecture simultanée.
- L'écran noir est vérifié manuellement.

**Scénario**
- L'envoi d'un événement tardif d'un lecteur réassigné serait attribué au nouvel élément.
- Cadence adb d'environ 3,3 s ; `dumpsys meminfo` pendant la phase swipe.
- La reconstitution depuis logcat suppose que `console.log` reste écrit dans logcat en build release, à confirmer.

**Données et tests**
- Vidéos synthétiques.
- Le test du lien symbolique du serveur est ignoré sous Windows.

## 9. Pending validation/tools

### 9.1 Validations et outils

| Élément | Statut |
|---|---|
| Seuils (§6) et méthodologie (§7) | PROPOSED / TO BE VALIDATED |
| Appareil Android d'entrée de gamme | à fournir |
| Android SDK Platform-Tools (adb), JDK 17 et leurs licences | à valider, non installés |
| Build release Android | à faire (§9.3) |
| ffmpeg et encodeur (`libx264` avec compilation GPL, ou `libopenh264`, brevets À VÉRIFIER) | aucune décision, non installé, aucune vidéo générée |
| iPhone : chemin réseau et chemin de build | à définir |
| Commit du POC sur `poc/feed-perf` | nécessaire avant tout run (le SHA mesuré doit contenir le POC) |
| Confirmation des formats adb, de logcat en release et de la règle de stall sur appareil | au premier run de chauffe |

### 9.2 Format de module et R30 (appliqué)

**Format de module**
- `apps/feed-poc/package.json` n'a pas de `"type": "module"`.
- La configuration ESLint est en `eslint.config.mjs` ; les outils sont en `.mjs`.
- Aucune configuration Metro ni Babel n'a été nécessaire.
- Premier résultat R30 : `expo export` produit les bundles Android et iOS dans le workspace pnpm en installation isolée (versions installées en tête de rapport).

**Licences (D-050, D-051, branche uniquement)**
- Les 7 racines d'outillage (Babel, CLI et configuration Expo) sont contrôlées comme dépendances d'exécution ; leur sous-arbre reste de l'outillage.
- Cas Metro : `@expo/cli/build/metro-require/require.js` est embarqué dans le bundle.
- `CC-BY-4.0` est autorisée pour l'outillage seulement.
- La preuve sur bundle réel est faite : aucun paquet classé outillage seul n'est embarqué.

**Lockfile** : seul effet sur `apps/api`, la ligne `vitest` qui gagne `terser`, dépendance optionnelle résolue par pnpm. Les tests de `apps/api` sont inchangés.

### 9.3 Préparation du build release (vérifiée, non implémentée)

Aucune dépendance nouvelle n'est nécessaire pour les trois réglages suivants. Vérification faite sur les types et l'API installés d'Expo 57.

| Besoin | Moyen, sans dépendance nouvelle | Décision |
|---|---|---|
| Identifiant de package | `android.package` (et `ios.bundleIdentifier`) dans `app.json`, champs du schéma `ExpoConfig` | valeur à décider |
| SHA embarqué | `EXPO_PUBLIC_FEED_POC_GIT_SHA` au moment du build (§3.6) | procédure ci-dessus |
| HTTP clair vers `127.0.0.1` (Android release) | petit plugin de configuration local au POC, écrit avec `expo/config-plugins` (fourni par `expo`) : `withAndroidManifest`, puis soit `android:usesCleartextTraffic`, soit, de préférence, une configuration de sécurité réseau limitée à `127.0.0.1` / `localhost` (`withDangerousMod`). `expo-build-properties` n'est pas nécessaire | variante à choisir (préférence : limitée à localhost) |
| HTTP local (iOS) | `ios.infoPlist.NSAppTransportSecurity.NSAllowsLocalNetworking` dans `app.json` | avec le chemin iOS |

Les projets natifs générés par `expo prebuild` (`android/`, `ios/`) sont ignorés par Git.

## 10. Exact next step

1. Valider le contrat V1 finalisé (§4), la règle de stall (§4.9), la définition de js_fps (§4.10), les seuils (§6) et la méthodologie (§5, §7).
2. Décider :
   - l'identifiant de package Android ;
   - le réglage du HTTP clair en release ;
   - l'encodeur ffmpeg.
3. Valider les outils (adb, JDK 17, ffmpeg) et leurs licences, puis les installer un par un.
4. Commiter le POC sur `poc/feed-perf`. Générer les vidéos, produire le build release, puis faire un **run de chauffe** pour confirmer les formats adb, logcat et la règle de stall, avant toute série de mesures.

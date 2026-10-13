# CHOOF CV — Chiffrage de l'exploitation et choix des fournisseurs

Référence : CDC v1.0, §18 « Infrastructure : coût estimé pour 1 000, 10 000 et 100 000 utilisateurs », « Vidéo »,
« Services tiers », §19 « Hébergement : région et prestataire proposés par le développeur », §9.3 (direct).
Version du 12/10/2026. **Document d'aide à la décision** pour Choof CV (décisions O-001 hébergement, O-004 vidéo
en direct, O-005 SMS, O-006 e-mail).

> **Avertissement** : prix publics relevés en octobre 2026 (sources en fin de document), hors TVA, susceptibles de
> changer. Ce sont des **ordres de grandeur** fondés sur des hypothèses d'usage à confirmer : demander un devis aux
> fournisseurs retenus avant tout engagement. Conversion indicative : 1 € ≈ 10,8 MAD, 1 $ ≈ 10 MAD.

## 1. Hypothèses d'usage

| Hypothèse | 1 000 utilisateurs | 10 000 utilisateurs | 100 000 utilisateurs |
| --- | --- | --- | --- |
| Candidats avec un CV vidéo (60 %) | 600 | 6 000 | 60 000 |
| Stockage vidéo (≈ 25 Mo par CV : version compressée + 3 qualités HLS + miniature) | 15 Go | 150 Go | 1,5 To |
| Vidéos regardées par mois (≈ 8 Mo par lecture en 540p) | 5 000 → 40 Go | 50 000 → 400 Go | 500 000 → 4 To |
| Nouvelles inscriptions par mois (20 % de la base), dont 50 % par téléphone | 200 (100 SMS) | 2 000 (1 000 SMS) | 20 000 (10 000 SMS) |
| Vidéo en direct (Speed Meetings + entretiens), minutes-participant par mois | 5 000 | 50 000 | 500 000 |
| E-mails transactionnels par mois | ≈ 1 000 | ≈ 10 000 | ≈ 100 000 |

Minutes-participant : un entretien de 7 minutes à deux personnes = 14 minutes-participant.

## 2. Hébergement de l'API, de la base et des vidéos (O-001)

L'application est prête pour n'importe quel hébergeur compatible Docker + PostgreSQL 18 + stockage S3
([DEPLOIEMENT-ET-REPRISE.md](DEPLOIEMENT-ET-REPRISE.md)) : aucun verrouillage fournisseur.

| Option | 1 000 | 10 000 | 100 000 | Points forts | Points faibles |
| --- | --- | --- | --- | --- | --- |
| **A. Hetzner** (Allemagne/Finlande, UE) — serveurs dédiés vCPU + PostgreSQL géré par nous + Object Storage | ≈ **30 €/mois** (1 serveur 2 vCPU/8 Go + stockage + sauvegardes) | ≈ **65 €/mois** (API 4 vCPU/16 Go + base séparée) | ≈ **220 €/mois** (2 API + base 8 vCPU/32 Go + répartiteur) | Le moins cher ; trafic sortant du stockage ≈ 1 €/To (la vidéo coûte peu à diffuser) | Base de données à administrer soi-même (sauvegardes prévues par l'outil du projet) ; hors Maroc |
| **B. Scaleway** (Paris, UE) — base PostgreSQL **gérée** + Object Storage | ≈ **70 €/mois** | ≈ **160 €/mois** | ≈ **550 €/mois** | Base gérée (sauvegardes, mises à jour), entreprise française, UE | 2 à 3 fois plus cher que A |
| **C. Hébergeur au Maroc** (datacenter local) | Sur devis | Sur devis | Sur devis | Données au Maroc : pas de transfert international (loi 09-08) | Prix non publics ; vérifier le stockage S3 et l'offre PostgreSQL 18 |

**Conformité (loi 09-08)** : héberger hors du Maroc (options A et B) est un **transfert international** de données
personnelles : il faut le **déclarer ou le faire autoriser par la CNDP**, et l'encadrer par contrat avec
l'hébergeur. À valider par le conseil juridique avant le choix (voir sources).

**Recommandation** : **B (Scaleway, Paris)** pour le lancement si Choof CV préfère une base gérée sans
administration, ou **A (Hetzner)** si le budget prime (le projet fournit déjà sauvegarde, vérification et
restauration). Demander en parallèle **un devis à un hébergeur marocain** (option C) pour comparer, au vu de l'avis
juridique sur le transfert.

## 3. Vidéo en direct : entretiens et Speed Meetings (O-004)

| Fournisseur | Prix public | 1 000 (5 000 min) | 10 000 (50 000 min) | 100 000 (500 000 min) | Licence / réversibilité |
| --- | --- | --- | --- | --- | --- |
| **LiveKit Cloud** | Gratuit jusqu'à 5 000 min ; formule Ship 50 $/mois (150 000 min, puis 0,0005 $/min ; bande passante au-delà de 250 Go : 0,12 $/Go) | **0 $** | ≈ **65 $/mois** | ≈ **650 $/mois** (dont bande passante) | Logiciel **libre (Apache-2.0)** : peut être **hébergé par Choof CV** plus tard sans changer l'application |
| **Daily** | 10 000 min gratuites, puis 0,004 $/min | **0 $** | ≈ **160 $/mois** | ≈ **1 960 $/mois** (remises de volume possibles) | Service fermé |
| **Agora** | 10 000 min gratuites, puis 3,99 $ / 1 000 min (HD) | **0 $** | ≈ **160 $/mois** | ≈ **1 860 $/mois** | Service fermé |
| **Jitsi** (auto-hébergé) | Logiciel libre ; coût = serveurs | ≈ 30 € | ≈ 60–100 € | ≈ 300 €+ | Libre (Apache-2.0) ; **administration lourde** (qualité réseau, montée en charge) |

**Recommandation** : **LiveKit Cloud** — le moins cher à toutes les échelles, gratuit au lancement, licence libre
autorisée par la politique du projet (Apache-2.0), kit pour React Native, et possibilité de l'héberger soi-même
plus tard (réversibilité §12.3). L'application a déjà l'interface prévue (`LiveProvider`) : l'intégration remplace
le lien de visio externe actuel.

**Point technique important** : la vidéo en direct utilise un module natif (WebRTC) **absent d'Expo Go**. Il faudra
une **version de test installable** (EAS, compte Expo déjà créé) pour l'essayer : Android tout de suite, iPhone avec
le compte Apple.

## 4. Services tiers

| Service | Choix proposé | 1 000 | 10 000 | 100 000 | Remarque |
| --- | --- | --- | --- | --- | --- |
| **SMS** de vérification (O-005) | Twilio : 0,2244 $ par SMS vers le Maroc | ≈ **22 $/mois** | ≈ **225 $/mois** | ≈ **2 250 $/mois** | **Poste le plus cher** à grande échelle. Un **contrat direct avec un agrégateur marocain** est annoncé à 0,10–0,20 MAD par SMS (≈ 10 à 20 fois moins cher) : à demander. Encourager l'inscription par e-mail réduit aussi ce coût |
| **E-mail** transactionnel (O-006) | Brevo (gratuit jusqu'à 300 e-mails/jour) | **0 €** | **0 à 9 €/mois** | ≈ **30 à 70 €/mois** | Gmail (actuel) : réservé aux tests ; prendre un domaine Choof CV |
| **Notifications push** | APNs (Apple) et FCM (Google) | **0** | **0** | **0** | Gratuits ; code prêt |
| **Expo** (versions et mises à jour) | Free puis Starter / Production | **0 $** | **19 $/mois** | **199 $/mois** | Free : 15 versions Android + 15 iOS par mois, mises à jour pour 1 000 utilisateurs actifs |
| **Apple Developer** | Obligatoire pour l'App Store | 99 $/an | 99 $/an | 99 $/an | Au nom de Choof CV |
| **Google Play** | Obligatoire pour Play Store | 25 $ une fois | — | — | Au nom de Choof CV |
| **Nom de domaine** + certificat HTTPS | Registrar au choix ; certificat gratuit (Let's Encrypt) | ≈ 1–2 €/mois | idem | idem | `.ma` ou `.com` |

## 5. Synthèse mensuelle (recommandations : Scaleway, LiveKit, Twilio, Brevo, Expo)

| Poste | 1 000 utilisateurs | 10 000 utilisateurs | 100 000 utilisateurs |
| --- | --- | --- | --- |
| Hébergement (Scaleway) | ≈ 70 € | ≈ 160 € | ≈ 550 € |
| Vidéo en direct (LiveKit) | 0 $ | ≈ 65 $ | ≈ 650 $ |
| SMS (Twilio) | ≈ 22 $ | ≈ 225 $ | ≈ 2 250 $ |
| E-mail (Brevo) | 0 € | ≈ 9 € | ≈ 70 € |
| Expo | 0 $ | 19 $ | 199 $ |
| Apple (99 $/an), domaine | ≈ 10 € | ≈ 10 € | ≈ 10 € |
| **Total indicatif** | **≈ 100 €/mois (≈ 1 100 MAD)** | **≈ 480 €/mois (≈ 5 200 MAD)** | **≈ 3 600 €/mois (≈ 39 000 MAD)** |
| Total avec SMS par agrégateur marocain et Hetzner | ≈ 40 € | ≈ 170 € | ≈ 1 200 € |

Le SMS représente plus de la moitié du coût à 100 000 utilisateurs : c'est le levier d'économie principal.

## 6. Décisions demandées à Choof CV

1. **Hébergeur et région** (O-001), après avis juridique sur le transfert international (loi 09-08, CNDP).
2. **Fournisseur de vidéo en direct** (O-004) : recommandation LiveKit Cloud.
3. **SMS** (O-005) : Twilio pour démarrer, et demande de devis à un agrégateur marocain.
4. **E-mail** (O-006) : Brevo avec un domaine Choof CV.
5. **Ouverture des comptes au nom de Choof CV** (§12.3) : hébergeur, LiveKit, Twilio, Brevo, Apple, Google,
   domaine (Expo : fait, compte `choofcv`).

## Sources

- LiveKit Cloud, tarifs : https://livekit.com/pricing.md ; estimation des coûts :
  https://livekit.com/field-guides/guide/estimating-pricing-video-conference-livestream
- Daily, tarifs (relevés tiers) : https://frontdeskreview.com/software/video-api/daily/ ,
  https://trtc.io/blog/details/daily-co-pricing-2026
- Agora, tarifs officiels : https://www.agora.io/en/pricing/agora-rtc
- Twilio, SMS vers le Maroc : https://www.twilio.com/en-us/sms/pricing/ma ; agrégateurs locaux :
  https://sent.dm/fr/resources/sms-pricing/morocco-sms-pricing ; Plivo : https://www.plivo.com/sms/pricing/ma/
- Hetzner, hausse d'avril 2026 et Object Storage : https://agentdeals.dev/hetzner-pricing-2026 ,
  https://sliplane.io/blog/hetzner-object-storage-alternatives
- Scaleway (relevés tiers) : https://getdeploying.com/scaleway-vs-supabase ,
  https://www.iloveblogs.blog/post/scaleway-object-storage-vs-aws-s3-eu-pricing
- Expo, plans : https://expo.dev/pricing.md , https://docs.expo.dev/billing/plans/
- Brevo (relevés tiers) : https://dreamlit.ai/blog/brevo-review , https://moosend.com/blog/brevo-pricing/
- Loi 09-08, transfert international et cloud : https://upsilon-consulting.com/transfert-international-donnees-personnelles-maroc/ ,
  https://upsilon-consulting.com/loi-09-08-entreprises-etrangeres-maroc/ ; accord CNDP–Microsoft (exemple de
  procédure) : https://www.cndp.ma/wp-content/uploads/2023/11/CNDP-MICROSOFT-Communiqu_de_presse-20020406.pdf

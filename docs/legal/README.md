# Brouillons des documents d’inscription

Les trois textes sont des propositions adaptées aux fonctions observées, pas des textes approuvés. Tous les champs entre crochets doivent être complétés ou arbitrés. Aucun prestataire, pays d’hébergement, tarif, délai ou fondement juridique n’a été inventé.

Les copies administrateur restent `published=false` jusqu’à validation. Cette préparation ne débloque pas l’inscription publique, qui exige trois versions publiées, lues et acceptées.

Informations fournies par le propriétaire le 5 octobre 2026 : HKids ; DOUAR HARAKAT N 2153 TASSELTANT SAADA MARRAKECH ; hkidsmaroc@gmail.com ; Maroc. Elles ont été intégrées aux brouillons sans supposer de forme juridique ou d’immatriculation. Conservation : à définir, aucune durée choisie par le propriétaire.

Informations demandées : identité/adresse de société, contact confidentialité, pays servis, conservation par catégorie, prestataires/transferts, règles d’âge, visibilité/destinataires, retrait/suppression, fondements juridiques, modération/recours et modification des textes. Le consentement obligatoire doit être examiné plutôt que supposé valide à partir du CDC.

Références : [information des personnes, CNIL](https://cnil.fr/fr/conformite-rgpd-information-des-personnes-et-transparence), [conditions des traitements, CNDP](https://www.cndp.ma/conditions/), [formalités, CNDP](https://www.cndp.ma/formalites/). Applicabilité à confirmer ; aucune conformité acquise n’est revendiquée.

Après complétion et validation : Admin → Contenu, vérifier et publier les trois pages françaises, puis contrôler `/v1/auth/consent-documents?language=fr` et tester l’inscription. Aucun contournement des consentements n’est proposé.

## Démonstration locale autorisée

Le propriétaire a ensuite demandé le parcours de démonstration locale. Les trois fichiers `*.fr.demo.md` sont actifs uniquement dans la base de développement `choofcv_dev`, avec le marqueur `CHOOFCV_LOCAL_DEMO_ONLY`, des versions immuables et une trace d’import. Ils ne sont pas des textes juridiques approuvés. Les brouillons HKids demeurent dans les fichiers `*.fr.draft.md` ; leurs lignes administrateur antérieures ont aussi été sauvegardées dans `/home/omare/.choofcv/backups/legal-drafts-before-demo-1791239076295.json` avant remplacement des pages courantes locales. Ne pas déployer cette base ou ces documents pour une inscription publique.

Utiliser des données fictives, par exemple `candidat-demo@example.test`. L’écran indique TEST LOCAL. Lire chaque document, appuyer sur « J’ai lu et j’accepte ce document », puis créer le compte. Le code de vérification provient du terminal de l’API (pilote journal de développement), pas d’un vrai email/SMS. Aucun code fixe ou contournement de la vérification n’a été ajouté.

Vérification objective : le bundle retourne trois documents marqués ; une inscription HTTP avec leurs identifiants exacts et une adresse fictive `@example.test` retourne 202, canal EMAIL. Cela prouve l’accès à l’étape de vérification, pas une livraison email ou une inscription publique acceptée. Le test laisse un compte fictif en attente de vérification ; aucune donnée existante n’a été supprimée.

Avant ouverture réelle : retirer les pages de démonstration via Admin → Contenu, remettre les brouillons HKids à réviser, puis publier les seules versions définitives approuvées. Les versions de démonstration et leurs preuves restent identifiables ; elles ne deviennent pas des consentements légaux par changement de texte.

# Pages restaurées et API locale — 7 octobre 2026

Les trois routes bloquant les pages après connexion (`recruiter/company`, `referentials/sectors`, `notifications/unread-count`) utilisent désormais le contrat de l'application originale, sans modification de son design.

- Entreprise : lecture, création, modification, représentant, secteur, ville, taille, description et liens ; contrôle des références actives et invalidation de la vérification après modification. Logo JPEG/PNG/WebP limité à 5 Mo, contrôlé par signature et dimensions, enregistré dans PostgreSQL, consultable uniquement par son propriétaire et supprimable. L'inspection d'en-têtes provient du code original ; elle ne décode pas intégralement l'image.
- Référentiels : catalogues FR/AR déjà présents dans la base originale copiés dans le nouveau schéma à la migration, avec leurs identifiants et statuts. Lecture authentifiée, recherche, filtres, exclusion des éléments inactifs et compétences non approuvées. Les catalogues initialement absents restent vides ; aucune donnée métier fictive n'est ajoutée.
- Notifications : les notifications réelles des Speed Meetings du backend actuel alimentent liste, pagination, compteur, lecture individuelle et lecture globale. Les écritures partagent le verrou transactionnel du moteur des réunions. Les identifiants et curseurs d'un autre compte sont refusés. L'inscription des appareils est persistée et idempotente ; la livraison push externe n'est pas configurée.

La fiche entreprise originale du compte de Hiba a également été récupérée depuis `public.companies` et `public.company_members`, avec ses informations et sa décision de vérification existantes. Les tables originales restent intactes. Les nouveaux profils utilisent l'identifiant du propriétaire comme identifiant d'entreprise ; les anciennes offres ne sont pas migrées dans cette intervention.

Validation : typage, lint et build API ; 63 tests unitaires/API ; 12 tests d'intégration sur PostgreSQL dans un schéma temporaire, incluant entreprise/logo, références inactives, invalidation de vérification, pagination, isolation des comptes et appareils. Un contrôle sur le serveur local avec les clients originaux du mobile a accepté la fiche récupérée, les secteurs, les villes, la liste des notifications et le compteur. La session de contrôle a été retirée après vérification.

Discovery, offres/candidatures, messagerie et medias candidat sont maintenant integres. Voir [RESTORED-BUSINESS.md](RESTORED-BUSINESS.md) pour les parcours verifies et les limites. Les notifications originales et les compteurs reels sont consultes dans leurs tables existantes. Les regles de publication restent conservees.

Commande d'intégration avec la base locale existante :

```powershell
$env:CHOOFCV_TEST_EXISTING_DATABASE='true'
$env:pnpm_config_verify_deps_before_run='warn'
pnpm.cmd --filter @choofcv/api exec vitest run --config vitest.integration.config.mts test/integration/identity-meetings.test.ts
```

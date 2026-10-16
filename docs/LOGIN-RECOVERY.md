# Réparation locale de la connexion — 7 octobre 2026

Le compte recruteur concerné existait dans `public.users`, mais la nouvelle API ne consultait que `choofcv_v1.users`. Les tentatives échouaient puis atteignaient la limite de connexion.

Une récupération locale ciblée a conservé l'identifiant, le hash du mot de passe, le rôle, la vérification et la date de création du compte original. La source reste intacte. La récupération refuse les comptes suspendus, verrouillés ou en cours de suppression et les conflits avec un compte existant. Seule la limite de connexion de ce compte a été effacée. Aucun consentement ni validation d'entreprise n'a été inventé ; le profil entreprise nouvellement initialisé reste à compléter.

La vérification des mots de passe accepte désormais le format scrypt original (sel binaire, clé de 64 octets, coût fixé à 2^17), en plus du format actuel. Les tests couvrent les bons et mauvais mots de passe et le rejet de formats ou coûts inattendus.

L'API renvoie la durée réelle restante de la fenêtre de limitation dans `retryAfterSeconds` et `Retry-After`. La page de connexion affiche un compte à rebours et bloque les nouveaux envois pendant ce délai, sans modification de son style. Les identifiants invalides ont un message distinct de l'expiration de session.

Vérifications : build et typage API/mobile, lint, 63 tests API et 311 tests mobile avant l'ajout du test ciblé du message d'identifiants. Une session active du compte récupéré a été observée après le redémarrage de l'API. Mise à jour : les routes du profil entreprise, des référentiels et des notifications ont ensuite été adaptées ; voir `MOBILE-PAGES-COMPATIBILITY.md`.

## Login HTTP 400 — 8 octobre 2026

Le serveur du port 3000 tournait depuis `CHOOFCV-auth`, dont la connexion attend
`{ identifier, password }`. Le mobile de `CHOOFCV` utilise l'adaptateur de recette
et transmet `{ email, password }`. Le serveur rejetait donc un email valide avec
`VALIDATION_FAILED` sur le champ `identifier`.

La réparation consiste à lancer l'API du même dépôt que le mobile. Sous Windows,
à la racine de `CHOOFCV`, garder `pnpm dev:keepalive` actif dans un terminal pour maintenir WSL et PostgreSQL disponibles. Dans un autre terminal, après `pnpm --filter @choofcv/api build`, lancer
`pnpm --filter @choofcv/api start`. Le fichier `.env` racine utilise désormais
`HOST=127.0.0.1` ; le relais décrit dans `apps/mobile/README.md` expose cette API
sur l'adresse Wi-Fi du PC. Un serveur d'un autre dépôt ne doit pas occuper le port
3000. Les fichiers de secrets configurés pour ce poste sont lisibles par le
runtime Windows ; ne pas lancer directement le même `.env` dans WSL avec des
chemins de fichiers Windows.

Validation : build API et 12 tests d'authentification mobile réussis. Une adresse
de diagnostic inexistante reçoit 401 avec le message d'identifiants invalides,
ce qui confirme que le corps de connexion est accepté sans modifier la validation
ni les mots de passe des comptes.

## Compte candidat absent — 8 octobre 2026

Le compte candidat signalé existait dans `public.users`, actif et vérifié, mais
pas dans `choofcv_v1.users`. La récupération ciblée a conservé son UUID, son hash
scrypt original et ses dates exactes de vérification et de création. Les données
et le profil de la source restent conservés. Aucune modification du mot de passe,
de la vérification ou des consentements n'a été faite. Seul le compteur des
connexions échouées de ce compte a été effacé.

La transaction refuse les comptes suspendus, verrouillés, non vérifiés, en cours
de suppression et les conflits avec une identité existante. La vérification après
commit confirme la présence du compte candidat actif et l'égalité exacte du hash
et des dates avec la source. Le script local est `.local/recover-amar-account.mjs`.

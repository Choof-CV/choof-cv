# Conventions Git — CHOOF CV

## Dépôt

- Dépôt de référence : organisation GitHub **au nom de Choof CV** (CDC §12.3). Aucun dépôt ne doit être créé sur un compte personnel.
- Aucun `push` sans autorisation du propriétaire du projet.

## Branches

| Branche          | Usage                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------ |
| `main`           | Branche principale. Uniquement par pull request, CI verte et relecture (voir ci-dessous).  |
| `lot-XX/<sujet>` | Travail d'un lot de la roadmap (ex. `lot-02/environnement-local`).                         |
| `fix/<sujet>`    | Correction.                                                                                |
| `docs/<sujet>`   | Documentation seule.                                                                       |
| `poc/<sujet>`    | Prototype de POC (LOTS 05–07). **Jamais fusionnée** ; seul le rapport va dans `docs/poc/`. |

### Protection de `main`

**`main` n'est pas protégée par GitHub à ce jour.** La protection native (règles de branche, rulesets) n'est pas disponible pour un dépôt privé d'une organisation au plan GitHub Free. Le report de cette protection a été décidé le 23/09/2026 (option 3 de l'audit du LOT 01).

En attendant, les règles suivantes s'appliquent **par discipline** et ne sont pas imposées techniquement :

- aucune modification de `main` hors pull request ;
- fusion uniquement si les deux checks de CI sont verts : `Format, lint, typecheck, tests, licences` et `Détection de secrets (historique complet)` ;
- jamais de force push ni de suppression de `main` ;
- accès en écriture au dépôt limité au strict nécessaire.

## Commits

Format [Conventional Commits](https://www.conventionalcommits.org/) :

```text
<type>(<portée>): <résumé à l'impératif, en minuscules>
```

- Types : `feat`, `fix`, `docs`, `chore`, `build`, `ci`, `test`, `refactor`, `perf`.
- Portée : application ou paquet concerné (`config`, `api`, `mobile`, `admin`, `ci`, `docs`…).
- Exemple : `ci(secrets): analyser l'historique complet avec gitleaks`.
- Un commit = un changement cohérent et réversible.

## Avant chaque commit

```bash
pnpm check
```

```bash
pnpm secrets:scan:staged
```

## Pull requests

- Référencer le lot de la roadmap et, le cas échéant, les décisions (`D-xxx`, `O-xxx`, `Axx`).
- CI verte obligatoire (format, lint, typecheck, tests, licences, secrets).
- Toute nouvelle dépendance : licence autorisée par `license-policy.json`, inventaire régénéré (`pnpm licenses:inventory`), et validation écrite si la licence ou le service n'est pas déjà autorisé.
- Aucune fonctionnalité post-MVP (D-033), aucun secret, aucune donnée réelle.

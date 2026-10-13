# Local CDC/V1 implementation gaps — 5 October 2026

> Mise à jour du 6 octobre 2026 : voir [le lot de recette MVP locale](LOCAL-MVP-ACCEPTANCE-REPORT.md). Encodage/compression/miniature réels, effacement applicatif candidat avec reprise, filtres responsabilité/domaine et contrôles console ajoutés. Les preuves historiques ci-dessous décrivent le lot précédent ; elles ne remplacent pas les résultats et limites de ce nouveau lot. V1 reste NOT READY.

Repository: `C:\Users\omare\Desktop\CHOOFCV-auth`. Source of truth: CHOOF CV CDC v1.0, 18 September 2026, original DOCX, latest audit/checklist and hardening work. One local contracts/validation/instrumentation lot, priorities A–F. Existing responsive admin implementation was not redone. No dependencies added, credentials/provider choices, legal text, Arabic translation, production values, retention durations, pricing or hosting decisions invented. No commit/push/reset/stash/checkout/revert/discard performed.

## Technical result and practical boundaries

| Priority                     | Implemented mechanism                                                                                                                                                                                                                                                                                                                                                                                                             | Evidence / boundary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A — §6.1 / §11 consent       | Public no-store bundle of immutable legal snapshots; registration accepts exact IDs per kind. IDs are validated against kind and allowed language/fallback in the registration transaction; errors roll back the pending user and consents. Mobile displays the captured bodies in its reading sheet, requires each to be opened before checking acceptance, sends those IDs and resets the selection on language/reload changes. | Publication between display/acceptance keeps the old displayed snapshot; omitted, unknown and wrong-kind IDs fail. No silent current-version lookup. Older published versions remain acceptable even after replacement/withdrawal: mandatory expiry/reacceptance is an open legal decision. Provisional historical/unlinked records are preserved; legacy no-document API registration remains explicitly provisional. Mobile cannot register until all three approved documents exist.                                                              |
| B — §6.3 9:16                | Actual MP4/MOV display geometry after rotation must satisfy width × 16 = height × 9 at ingestion, verification processing and publication. Mobile rejects known non-9:16 proportions, accepting either axis order because picker metadata may precede rotation; server is authoritative. Existing retry/reconciliation and media cleanup remain.                                                                                  | Multiple exact resolutions and rotation accepted; 3:4, tall portrait, near-ratio, square and landscape rejected. Legacy drafts cannot bypass publication validation. Existing published media is not rewritten. Metadata/container verification is not encoding, normalization, compression, adaptive streaming, decode validation or device acceptance.                                                                                                                                                                                             |
| C — §7.3 filters             | Separate owned candidate preferences: declared sector from existing sectors, nullable remote-work preference, contract preferences from existing contract-types. Shared ordinary/relevance filtering supports sector, remote true/false, contract UUID, degree/education title and certification-only title searches. Mobile has preferences and filter controls. New data is included in own-data export.                        | Real API/DB tests show filters act, null does not imply false, isolation/authorization/invalid references, CDI/CDD/alternance test referentials, and export isolation. No production referentials or translations seeded. Responsibility level has no approved model/taxonomy; structured domain is absent. Education text search is not a structured domain filter.                                                                                                                                                                                 |
| D — §8 sector matching       | Engine version 2 reads declared candidate sector and offer sector. The métier/secteur component remains 20 points; when both dimensions are specified, uses their mean (the existing combined languages/education aggregation pattern). Sector-only offers use exact declared sector match. Without an offer sector, old métier rules are unchanged. Reasons retain required/declared sector IDs and each ratio.                  | Pure and API/DB tests prove sector points, missing values, unchanged six weights 30/20/15/15/10/10, saved explanation/version and recalculation. No sensitive features added. Existing provisional matching calibration and owner acceptance remain open; this is not approval of final business scoring policy.                                                                                                                                                                                                                                     |
| E — §7.1 cap                 | Reuses existing configurable `recruiter_settings.unverified_max_open_offers` and existing company lock/count semantics. Null blocks unverified publication/resume with `publication_limit_unconfigured`; 0 blocks publication; finite configured value enforces the cap; verified companies bypass it. UI error explains missing configuration.                                                                                   | Integration tests cover null, zero, finite cap, verified exemption including null; production cap remains null/unapproved. Test-only values are explicitly set in unrelated publishing fixtures. No business limit invented.                                                                                                                                                                                                                                                                                                                         |
| F — §12.1 / §13 / §14 events | API interceptor emits versioned JSON log events for verified registration, profile save, video upload/publish outcomes, offer-detail requests, application submissions, invitations, messages/attachments, meeting registration/check-in, and supported moderation actions. Fixed context, timestamp, event ID, process-scoped HMAC actor.                                                                                        | Tests include real HTTP interceptor registration, no event on failed validation, video failure, pseudonym stability/isolation and telemetry failure safety. No body/contact/token/URL in event context. These are successful API operations, including repeat/idempotent calls, not unique first actions or completed rendering. Profile save is not profile completion. Background processing outcomes, acquisition attribution, first-action/weekly KPI aggregation and durable collection are not implemented. Logging level can suppress events. |

No §15 journey is accepted solely by these tests. Staging, real devices, valid mockups, real providers and operator acceptance remain necessary.

## API / schema / local operation

- `GET /v1/auth/consent-documents?language=fr|ar`: public immutable published legal snapshots, FR fallback, no-store; absent texts omitted.
- `POST /v1/auth/register`: existing booleans plus `consentDocuments: { TERMS: uuid|null, PRIVACY: uuid|null, DATA_PROCESSING: uuid|null }`. Published texts require explicit IDs. Null/omission never binds a later current page.
- `GET/PUT /v1/candidate/profile/preferences`: candidate session only, no owner identifier accepted. Payload `{ sectorId: uuid|null, remoteWork: boolean|null, contractTypeIds: uuid[] }`. References must be active, contracts unique. Existing base-profile replacement does not overwrite these preferences.
- Recruiter ordinary and matching discovery share `sectorId`, `remoteWork`, `contractTypeId`, `educationQuery`, `certificationQuery`. Existing visibility, blocked-user/company and paging rules stay in place.
- New migration `20261013090000000_candidate_search_preferences.sql`: two preference tables with ownership/reference foreign keys. No defaults/taxonomy seeded. User deletion cascades these new tables; no permanent-erasure workflow is added. Down removes the new preference data: requires backup/review if ever used beyond disposable tests.
- Before local startup, apply pending migrations using the existing runbook after backing up the intended local DB and stopping writes. This lot migrated **only disposable test DBs**, not existing development/production data.
- Analytics emit through existing Pino at info level. Actor HMAC key is random per API process, never persisted/exported; cross-restart/weekly identity cannot be inferred. A durable pseudonym/collector, legal basis, retention and access policy remain external decisions. Logs are instrumentation, not a delivered KPI dashboard.
- Existing dev/admin startup commands remain unchanged. No admin source changes. No native signing or store submission: mobile exports are JavaScript/Hermes bundle checks only.

## Exact files changed by this lot

Baseline file hashes were captured before edits so this list excludes unrelated dirty-tree work. Created files are new paths; existing dirty files retain their prior work.

- `apps/api/db/migrations/20261013090000000_candidate_search_preferences.sql`
- `apps/api/src/account/account.repository.ts`
- `apps/api/src/analytics/analytics.interceptor.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/auth/auth.controller.ts`
- `apps/api/src/auth/auth.repository.ts`
- `apps/api/src/auth/auth.schemas.ts`
- `apps/api/src/auth/auth.service.ts`
- `apps/api/src/candidate-profile/candidate-profile.controller.ts`
- `apps/api/src/candidate-profile/candidate-profile.repository.ts`
- `apps/api/src/candidate-profile/candidate-profile.service.ts`
- `apps/api/src/candidate-profile/candidate-video.repository.ts`
- `apps/api/src/candidate-profile/candidate-video.service.ts`
- `apps/api/src/candidate-profile/search-preferences.schemas.ts`
- `apps/api/src/matching/matching.engine.ts`
- `apps/api/src/matching/matching.repository.ts`
- `apps/api/src/media/video-inspection.ts`
- `apps/api/src/media/video-processor.ts`
- `apps/api/src/recruiter/recruiter-discovery.repository.ts`
- `apps/api/src/recruiter/recruiter-discovery.schemas.ts`
- `apps/api/src/recruiter/recruiter-jobs.service.ts`
- `apps/api/test/analytics.test.ts`
- `apps/api/test/integration/candidate-video.int.test.ts`
- `apps/api/test/integration/consent-versions.int.test.ts`
- `apps/api/test/integration/matching.int.test.ts`
- `apps/api/test/integration/migrations.int.test.ts`
- `apps/api/test/integration/recruiter-discovery.int.test.ts`
- `apps/api/test/integration/recruiter.int.test.ts`
- `apps/api/test/matching.test.ts`
- `apps/api/test/video.test.ts`
- `apps/mobile/src/i18n/resources/fr.ts`
- `apps/mobile/src/screens/auth/RegisterScreen.tsx`
- `apps/mobile/src/screens/candidate/CandidateProfileScreen.tsx`
- `apps/mobile/src/screens/candidate/SearchPreferencesCard.tsx`
- `apps/mobile/src/screens/recruiter/discovery/DiscoveryFiltersPanel.tsx`
- `apps/mobile/src/services/auth/authErrors.ts`
- `apps/mobile/src/services/auth/consentDocuments.test.ts`
- `apps/mobile/src/services/auth/consentDocuments.ts`
- `apps/mobile/src/services/auth/types.ts`
- `apps/mobile/src/services/candidateProfile/preferences.test.ts`
- `apps/mobile/src/services/candidateProfile/preferences.ts`
- `apps/mobile/src/services/discovery/discovery.ts`
- `apps/mobile/src/services/discovery/types.ts`
- `apps/mobile/src/services/matching/matching.ts`
- `apps/mobile/src/services/recruiter/recruiter.test.ts`
- `apps/mobile/src/services/recruiter/recruiter.ts`
- `apps/mobile/src/services/videoCv/videoCv.test.ts`
- `apps/mobile/src/services/videoCv/videoCv.ts`
- `docs/DELIVERY-CHECKLIST.md`
- `docs/HARDENING-OPERATIONS.md`
- `docs/LOCAL-CDC-GAPS-REPORT.md`

Build exports/caches in ignored `dist/` or existing ignored dependency caches are not deliverables or tracked changes.

## Tests and validation

Focused API tests: video, matching, auth schemas/credentials and analytics. Focused mobile: exact document IDs, response validation, preferences/filter parameters, video ratio and publication errors. Integration: consent race, video validation/publication/retry preservation, ordinary discovery/preferences/export, publication caps, sector matching and full migration up/down/reapply/CLI behavior.

Initial regressions found (and corrected): engine-version expectations, migration inventory missing new tables, test publishing fixtures relying on null/unlimited cap, an unqualified requested-contract identifier that let an invalid reference reach a foreign-key error, and forbidden non-null assertions. Existing assertions were retained; fixtures/inventories were extended for the intended behavior.

| Validation command (repository root)                                                                                                                                                                                                                                                                               | Result                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm.cmd --filter @choofcv/api test test/video.test.ts test/matching.test.ts test/auth-credentials.test.ts test/analytics.test.ts`                                                                                                                                                                                | Initial 46 passed / 1 failed: stale engine-version assertion, corrected to version 2; covered by subsequent full suite.                          |
| `pnpm.cmd --filter @choofcv/api test`                                                                                                                                                                                                                                                                              | 26 files, 219 tests passed.                                                                                                                      |
| `pnpm.cmd --filter @choofcv/api test test/analytics.test.ts`                                                                                                                                                                                                                                                       | Latest expanded analytics suite: 3 passed, including real HTTP interception.                                                                     |
| `pnpm.cmd --filter @choofcv/mobile test`                                                                                                                                                                                                                                                                           | 271 passed.                                                                                                                                      |
| `node --test apps/mobile/src/services/auth/consentDocuments.test.ts apps/mobile/src/services/candidateProfile/preferences.test.ts apps/mobile/src/services/recruiter/recruiter.test.ts`                                                                                                                            | Latest focused verification after guard/error assertions: 13 passed.                                                                             |
| `pnpm.cmd --filter @choofcv/api test:integration test/integration/consent-versions.int.test.ts test/integration/recruiter.int.test.ts test/integration/recruiter-discovery.int.test.ts test/integration/candidate-video.int.test.ts test/integration/matching.int.test.ts test/integration/migrations.int.test.ts` | Initial: 74 passed, 5 failed, 24 skipped; failures corrected as described above. Consent suite: 7 passed.                                        |
| `pnpm.cmd --filter @choofcv/api test:integration test/integration/recruiter-discovery.int.test.ts test/integration/candidate-video.int.test.ts test/integration/matching.int.test.ts test/integration/migrations.int.test.ts`                                                                                      | 75 passed: discovery 15, video 25, matching 25, migrations 10.                                                                                   |
| `pnpm.cmd --filter @choofcv/api test:integration test/integration/recruiter-discovery.int.test.ts test/integration/recruiter.int.test.ts`                                                                                                                                                                          | Latest export and zero-cap checks: 37 passed (15 + 22). Six relevant integration suites total 104 unique passing tests across these invocations. |
| `pnpm.cmd --filter @choofcv/api typecheck`, `pnpm.cmd --filter @choofcv/api lint`, `pnpm.cmd --filter @choofcv/api build`                                                                                                                                                                                          | All passed; initial lint non-null assertion errors corrected.                                                                                    |
| `pnpm.cmd --filter @choofcv/mobile typecheck`, `pnpm.cmd --filter @choofcv/mobile lint`                                                                                                                                                                                                                            | Both passed; initial lint non-null assertion errors corrected.                                                                                   |
| `pnpm.cmd --filter @choofcv/admin test`, `pnpm.cmd --filter @choofcv/admin typecheck`, `pnpm.cmd --filter @choofcv/admin lint`, `pnpm.cmd --filter @choofcv/admin build`                                                                                                                                           | 14 tests passed; all other checks passed. Admin source hashes unchanged.                                                                         |
| `$env:CI='1'; pnpm.cmd --filter @choofcv/mobile exec expo export --platform android --platform ios --output-dir dist/cdc-gap-check`                                                                                                                                                                                | Final export passed: both 3.3 MB Hermes bundles and 24 assets. No native build/device acceptance implied.                                        |

Full unit suites preceded the final focused assertions/guard cleanups; the later targeted results are listed separately rather than claiming a fresh combined full run. Targeted `node node_modules/prettier/bin/prettier.cjs --check` passed for all changed TypeScript files and the report/operations document after formatting the new interceptor. `git diff --check` passed (existing CRLF normalization warnings only). A preliminary sandboxed `pnpm exec prettier --check` could not create its dependency-check temporary file outside the writable root; the direct local formatter check avoids that unrelated write. Known unrelated repository-wide formatting failures are not a release gate passed by this work.

Final Git summary: branch `main`, HEAD `4730be5`, 134 modified tracked files, 205 untracked files (104 collapsed status entries), zero staged files. This lot changes 51 source/document paths: 10 created, 41 modified; prior unrelated work is preserved. No forbidden Git mutation was performed.

## Remaining RED implementation

- Responsibility-level and declared education-domain model/referential/filter are now implemented and locally tested (6 October lot); approved business taxonomy remains open, not a missing filtering mechanism.
- Complete analytics/KPI semantics and durable aggregation: profile completion, first activation actions, acquisition source/cost/conversion, real video views/rendering, weekly returns, campaign metrics, crash/uptime dashboards and background video outcome tracking.
- Adaptive streaming remains RED; real local MP4 encoding/compression/thumbnail pipeline is implemented and tested in the 6 October lot. Integrated/private interviews and sponsored announcement/campaign implementation remain required by §7.5/§15 despite the §4 contradiction.
- Complete permanent erasure remains RED for old orphan media attribution, backup/log history and restoration, company-member accounts and evidence-retention handling. Ordinary candidate application/media erasure is implemented and tested; no universal/legal erasure acceptance claimed. Recruiter web remains undelivered under the unresolved decision.
- Native signed/submittable store builds and complete approved FR/AR content remain undelivered; local bundle output is not store readiness.

## External BLOCKED / OPEN

Blocked by external selection/access/acceptance: real SMS/email, APNs/FCM, live/media provider, production/staging HTTPS/cloud backups and media restore, store accounts/signing, validated mockups, real-device/staging/operator acceptance, ownership/access handover. These were not attempted.

Open owner/legal/business decisions: approved legal texts and reacceptance/expiry rules; O-038 finite unverified-company cap; responsibility/domain referentials and supplied contract/sector labels; provisional matching calibration; analytics provider/collector and durable pseudonym/legal basis/retention/KPI definitions/targets/attribution; retention/permanent-erasure policy; FR/AR content approval; sponsored/private-interview/recruiter-web contradictions; pricing, hosting region, operational/RPO/RTO and §19 decisions. Mandatory MVP items were not removed or declared post-MVP.

## Recommended next lot

Finish the structured professional-criteria model and referentials (responsibility level and domain) after approved definitions, then complete provider-neutral event coverage/collection with an approved privacy contract. In parallel, obtain the legal documents and finite company cap needed for existing flows to be genuinely testable. After external media/live infrastructure is supplied, implement its adapter and staging/device acceptance rather than declaring this local work a V1 release.

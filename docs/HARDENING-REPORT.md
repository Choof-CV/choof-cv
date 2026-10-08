# CHOOF CV hardening continuation — 5 October 2026

Repository: C:\Users\omare\Desktop\CHOOFCV-auth. Authority: original CDC v1.0 dated 18 September 2026, read from C:\Users\omare\Desktop\Cahier_des_charges_Choof_CV (1).docx. No commit, push, reset, checkout, stash, clean or discard was performed. Existing uncommitted lots were preserved. This is a local/test technical continuation, not MVP acceptance under CDC §15.

## A. Already implemented when Claude stopped

- Interrupted-upload error mapping, French retry guidance, retained preview and a reread to reconcile ambiguous upload outcomes were already present in VideoCvCard/videoCv. Publication already required a separate explicit API call. No byte-resumable upload exists.
- Provider-neutral API reporter/redaction and mobile sink/global-handler/API failure hooks were already present, with tests. HTTP/process/video/push reporting integration existed. The baseline suites passed: API 215 tests, mobile 266 tests.
- Consent version migration 10.B, immutable published content snapshots, registration linkage, admin version/consent endpoints, account export fields and integration tests already existed. Provisional records were explicitly unlinked when legal texts were absent. This continuation did not rewrite that mechanism or invent legal text.
- Delivery checklist and local runbook existed; operational backup/restore and reproducible measurements were unfinished.

## B. Continued work

Completed redaction gaps: entire private URLs, database/service credential URLs, quoted JSON credentials, error names, relative media URL fields and additional secret-key aliases. Applied the same text redactor to startup, storage and background error logs without changing business transitions. Added privacy regressions for API/mobile.

Audited upload retry/reconciliation and kept completed UI behavior. Added the missing initial-storage-failure regression: failed creation returns 503, creates no video row, leaves no cleanup queue entries and cannot be published. Existing integration coverage verifies processing/publication guards, storage/DB failure cleanup and replacement preservation. Reconciliation remains a heuristic based on ID/update timestamp; it is not idempotency or file-identity proof.

Validated consent linkage and migration lifecycle against disposable PostgreSQL. Legal content remains absent; no legal compliance or exact previously displayed document acceptance is asserted.

Implemented a disposable DB backup/restore and performance harness. Its first real restore revealed that https_urls_are_valid calls an unqualified helper under pg_restore's empty search_path. Added migration 10.C to pin the function-local search path; rollback resets it, reinstating the known restore limitation without data deletion. No constraints were disabled or tests weakened.

Added operations/handover documentation, links from existing runbook/checklist, raw evidence, and a loopback-only Windows-to-WSL Docker test helper.

## C. Exact files changed by this continuation

These are this continuation's files, not all pre-existing dirty-tree files. Several were already modified or untracked by Claude; their other work was retained.

- `apps/api/src/common/errors/redaction.ts`
- `apps/api/src/common/errors/error-reporter.ts`
- `apps/api/test/error-reporting.test.ts`
- `apps/mobile/src/services/errorReporting/redaction.ts`
- `apps/mobile/src/services/errorReporting/reporter.ts`
- `apps/mobile/src/services/errorReporting/errorReporting.test.ts`
- `apps/api/src/bootstrap/fatal.ts`
- `apps/api/src/candidate-profile/candidate-video.service.ts`
- `apps/api/src/candidate-profile/candidate-media.service.ts`
- `apps/api/src/company-space/company-space.service.ts`
- `apps/api/src/speed-meetings/speed-meeting-reminders.ts`
- `apps/api/src/messaging/messaging.service.ts`
- `apps/api/src/admin/admin.service.ts`
- `apps/api/src/recruiter/recruiter-discovery.service.ts`
- `apps/api/src/recruiter/recruiter-applications.service.ts`
- `apps/api/src/recruiter/company.service.ts`
- `apps/api/src/notifications/push-dispatcher.ts`
- `apps/api/db/migrations/20261012090000000_lot10c_restore_function_path.sql`
- `apps/api/test/integration/migrations.int.test.ts`
- `apps/api/test/integration/candidate-video.int.test.ts`
- `apps/api/test/integration/operations-hardening.int.test.ts`
- `scripts/local-docker-test-proxy.py`
- `docs/HARDENING-OPERATIONS.md`
- `docs/LOCAL-RUNBOOK.md`
- `docs/DELIVERY-CHECKLIST.md`
- `docs/evidence/hardening-evidence.json`
- `docs/HARDENING-REPORT.md`

## D. Exact tests/checks and results

Commands below ran from the repository root, using Windows Node v24.12.0 and pnpm.cmd; integration used DOCKER_HOST=tcp://127.0.0.1:23755 to WSL Docker. Disposable images remained pinned by the existing tests.

| Command | Result |
|---|---|
| pnpm.cmd --filter @choofcv/api test | Baseline 25 files / 215 tests passed; after continuation 25 files / 216 tests passed |
| pnpm.cmd --filter @choofcv/mobile test | Baseline 266 passed; final 267 passed, 0 skipped/failed |
| pnpm.cmd --filter @choofcv/api test test/error-reporting.test.ts test/migrations-files.test.ts | Final targeted checks: 2 files / 19 passed |
| node --test apps/mobile/src/services/errorReporting/errorReporting.test.ts | 9 passed |
| pnpm.cmd --filter @choofcv/api test:integration test/integration/consent-versions.int.test.ts test/integration/migrations.int.test.ts test/integration/candidate-video.int.test.ts test/integration/operations-hardening.int.test.ts | First run: existing 3 suites / 39 passed; new fixture setup failed (missing required city coordinates), corrected |
| pnpm.cmd --filter @choofcv/api test:integration test/integration/migrations.int.test.ts test/integration/consent-versions.int.test.ts test/integration/candidate-video.int.test.ts | Consent 6 and video 24 passed; migration inventory expected 18 instead of new 19 migrations, corrected |
| pnpm.cmd --filter @choofcv/api test:integration test/integration/migrations.int.test.ts | Final migration cycle: 10 passed; up/down/reapply, idempotence, lock and CLI checks retained |
| pnpm.cmd --filter @choofcv/api test:integration test/integration/operations-hardening.int.test.ts | Final 2 passed; performance and backup/restore, including rows/sequence state/migration history |
| pnpm.cmd --filter @choofcv/api typecheck | Passed after final code changes |
| pnpm.cmd --filter @choofcv/mobile typecheck | Passed after final code changes |
| pnpm.cmd --filter @choofcv/api lint | Passed |
| pnpm.cmd --filter @choofcv/mobile lint | Passed |
| pnpm.cmd format:check | Initial full check failed on 13 pre-existing formatting files; migrations.int.test.ts was subsequently formatted as part of its required edit. Final whole-repository formatting check: 12 unrelated files still fail; no changed continuation file is among them |
| pnpm.cmd exec prettier --check (explicit changed TS/Markdown/JSON paths) | Passed; final report/evidence additionally formatted and checked |

The initial backup fixture passed performance but pg_restore failed on the company check function; the new migration fixed that demonstrated defect. The final performance harness was run separately after other tests/checks stopped. Relevant final integration coverage totals 42 passing tests (6 consent + 24 video + 10 migrations + 2 operations), across separate invocations. Tests of real phone process termination, camera/network behavior and rendered screens were not performed. Existing assertions were retained; the migration inventory/latest-migration expectations changed only to cover the added migration.

Environment attempts: native Windows Docker CLI was absent; WSL Docker exists. Linux dependency installs in isolated copies stalled on downloads and were stopped only after verified process identity. Windows dependencies were never purged. Automatic review initially rejected installer termination due insufficient PID identity; a concise PID-specific read established identity and cleanup was then approved. The temporary Docker bridge was stopped after final checks. git diff --check passed (existing CRLF conversion notices only). Existing dev containers were not stopped or modified.

## E. Actual backup/restore evidence

Measured at 2026-10-05T18:02:12.903Z. New disposable PostgreSQL 18.6 container; source choofcv_it, separate target choofcv_restore_it. 59 public tables / 70 total rows matched by count and deterministic sorted-row hash. Restored sequence state comparison: true. Pending migrations: []. Actual successful commands inside that test container:

```sh
pg_dump -U choofcv_it -d choofcv_it --format=custom --no-owner --no-acl --file=/tmp/choofcv-test.dump
createdb -U choofcv_it choofcv_restore_it
pg_restore -U choofcv_it -d choofcv_restore_it --exit-on-error --single-transaction --no-owner --no-acl /tmp/choofcv-test.dump
```

Evidence: [evidence/hardening-evidence.json](evidence/hardening-evidence.json), including all table counts/hashes, sequences, command arguments and performance samples. Test containers and transient archive were stopped/removed by test lifecycle. No production DB or existing development DB was used. Private media objects, automatic cloud backup, retention/RPO/RTO and production recovery are not covered.

## F. Actual performance measurements

win32 10.0.19045; Intel(R) Core(TM) i5-6200U CPU @ 2.30GHz; 4 logical CPUs; Node v24.12.0; PostgreSQL 18.6 in local WSL Docker. Dataset: 2 users, 1 company, 1 visible profile/published video, 1 published offer/application/conversation, 1 text message plus system messages, 1 published meeting. One discarded warmup and 20 successful sequential samples per route. Median is the average of central samples; p95 uses nearest rank. Local HTTP round trip and server pino-http responseTime are distinguished. Times below are milliseconds.

| Route | Samples | Local median | Local p95 | Local max | Server median | Server p95 |
|---|---|---|---|---|---|---|
| login | 20 | 583.7 | 643.4 | 648.5 | 574.0 | 639.0 |
| candidate jobs feed | 20 | 12.7 | 14.9 | 15.0 | 6.0 | 9.0 |
| recruiter discovery | 20 | 23.1 | 29.5 | 33.3 | 18.0 | 25.0 |
| offer detail | 20 | 13.4 | 20.3 | 21.4 | 8.5 | 14.0 |
| candidate profile | 20 | 11.6 | 16.1 | 20.0 | 5.0 | 8.0 |
| messaging list | 20 | 17.7 | 23.4 | 24.9 | 12.5 | 17.0 |
| messaging messages | 20 | 13.6 | 19.1 | 25.5 | 9.0 | 13.0 |
| Speed Meeting list | 20 | 33.7 | 45.6 | 51.7 | 27.5 | 39.0 |
| Speed Meeting detail | 20 | 19.1 | 27.2 | 29.7 | 14.0 | 21.0 |

This is a tiny populated local fixture, not production-volume/concurrency acceptance. Media storage is a memory fixture, not a measured external provider. WAN/mobile latency, client rendering, video startup and device performance are not measured. **CDC screen <2s acceptance is not established.** Raw samples and reproducibility commands are retained.

## G. Documentation completed

[HARDENING-OPERATIONS.md](HARDENING-OPERATIONS.md): local installation, configuration/secrets, API/mobile startup, actual worker placement, migrations, backup, separate restore, rollback/recovery, incident basics, ownership/reversibility, handover checklist, verification commands, Windows/WSL evidence method, performance boundaries and external blockers. Existing LOCAL-RUNBOOK and DELIVERY-CHECKLIST link to the supplement. No production deployment or access transfer is represented as complete.

## H. Remaining technical blockers

Production infrastructure/staging, automated cloud and private-media backup, provider accounts/credentials, real push, SMS/email, live/video/encoding/adaptive streaming, web administration/recruiter delivery, store builds/submission, validated mockups and real-device acceptance remain as recorded in the CDC/checklist. Arabic/RTL O-015, company/sponsored announcements A1, private video interviews A2/D-013/O-004, and permanent erasure O-014 were not implemented by this continuation. No mandatory MVP feature was moved to post-MVP.

Technical limits needing later work: exact document-version acceptance displayed before registration versus current-at-registration linkage; provisional unlinked legal consent until texts exist; heuristic upload reconciliation without idempotency/file identity; process-kill/device acceptance; production-size/mobile performance; standalone worker separation; generic free-text privacy cannot be guaranteed by regex (report callers must keep contexts technical). Remaining unrelated formatter failures are documented, not silently fixed.

## I. Remaining open decisions

Infrastructure/region/provider O-001, backup/recovery O-013/O-029, storage D-009, video O-003/D-010/D-011, live D-013/O-004, SMS/e-mail O-005/O-006, push D-015, analytics O-019, legal content/conservation/erasure O-014, Arabic O-015, announcements A1, private interviews A2, admin web D-020, recruiter web A5, and existing business decisions remain open as documented. Operational/incident/recovery owners, credentials/access transfer, RPO/RTO/retention and exact consent reacceptance contract need owner/legal decisions. See TECHNICAL-DECISIONS.md and DELIVERY-CHECKLIST.md for the full existing decision register; no decision was silently resolved.

## J. Current git status --short

The intentional dirty tree below includes pre-existing lots. Captured after adding this report and final evidence; no staging/commit/push occurred.

```text
 M apps/api/package.json
 M apps/api/src/app.module.ts
 M apps/api/src/auth/auth.constants.ts
 M apps/api/src/auth/auth.controller.ts
 M apps/api/src/auth/auth.repository.ts
 M apps/api/src/auth/auth.schemas.ts
 M apps/api/src/auth/auth.service.ts
 M apps/api/src/auth/verification-sender.ts
 M apps/api/src/bootstrap/fatal.ts
 M apps/api/src/candidate-jobs/candidate-jobs.repository.ts
 M apps/api/src/candidate-jobs/candidate-jobs.schemas.ts
 M apps/api/src/candidate-jobs/candidate-jobs.service.ts
 M apps/api/src/candidate-profile/candidate-media.service.ts
 M apps/api/src/candidate-profile/candidate-video.repository.ts
 M apps/api/src/candidate-profile/candidate-video.schemas.ts
 M apps/api/src/candidate-profile/candidate-video.service.ts
 M apps/api/src/common/errors/problem-details.filter.ts
 M apps/api/src/common/errors/problem-details.ts
 M apps/api/src/invitations/invitations.repository.ts
 M apps/api/src/invitations/invitations.service.ts
 M apps/api/src/main.ts
 M apps/api/src/recruiter/company.repository.ts
 M apps/api/src/recruiter/company.schemas.ts
 M apps/api/src/recruiter/company.service.ts
 M apps/api/src/recruiter/recruiter-applications.service.ts
 M apps/api/src/recruiter/recruiter-discovery.controller.ts
 M apps/api/src/recruiter/recruiter-discovery.repository.ts
 M apps/api/src/recruiter/recruiter-discovery.schemas.ts
 M apps/api/src/recruiter/recruiter-discovery.service.ts
 M apps/api/src/recruiter/recruiter-jobs.repository.ts
 M apps/api/src/recruiter/recruiter-jobs.schemas.ts
 M apps/api/src/recruiter/recruiter-jobs.service.ts
 M apps/api/src/worker.ts
 M apps/api/test/candidate-jobs.test.ts
 M apps/api/test/integration/candidate-video.int.test.ts
 M apps/api/test/integration/migrations.int.test.ts
 M apps/api/test/invitations.test.ts
 M apps/api/test/migrations-files.test.ts
 M apps/api/test/recruiter-discovery.test.ts
 M apps/mobile/App.tsx
 M apps/mobile/app.json
 M apps/mobile/package.json
 M apps/mobile/src/components/AppText.tsx
 M apps/mobile/src/components/Button.tsx
 M apps/mobile/src/components/Card.tsx
 M apps/mobile/src/components/Checkbox.tsx
 M apps/mobile/src/components/ErrorState.tsx
 M apps/mobile/src/components/Input.tsx
 M apps/mobile/src/components/Loading.tsx
 M apps/mobile/src/components/Screen.tsx
 M apps/mobile/src/components/index.ts
 M apps/mobile/src/i18n/resources/fr.ts
 M apps/mobile/src/navigation/RootNavigator.tsx
 M apps/mobile/src/navigation/SpaceTabs.tsx
 M apps/mobile/src/navigation/types.ts
 M apps/mobile/src/screens/SettingsScreen.tsx
 M apps/mobile/src/screens/WelcomeScreen.tsx
 M apps/mobile/src/screens/auth/LoginScreen.tsx
 M apps/mobile/src/screens/auth/RegisterScreen.tsx
 M apps/mobile/src/screens/auth/VerifyScreen.tsx
 M apps/mobile/src/screens/candidate/CandidateProfileScreen.tsx
 M apps/mobile/src/screens/candidate/ProfileFields.tsx
 M apps/mobile/src/screens/candidate/jobs/ApplicationDetailScreen.tsx
 M apps/mobile/src/screens/candidate/jobs/ApplicationsScreen.tsx
 M apps/mobile/src/screens/candidate/jobs/JobDetailScreen.tsx
 M apps/mobile/src/screens/candidate/jobs/JobFiltersPanel.tsx
 M apps/mobile/src/screens/candidate/jobs/JobParts.tsx
 M apps/mobile/src/screens/candidate/jobs/JobsFeedScreen.tsx
 M apps/mobile/src/screens/candidate/media/ProfileMedia.tsx
 M apps/mobile/src/screens/candidate/sections/EducationsSection.tsx
 M apps/mobile/src/screens/candidate/sections/ExperiencesSection.tsx
 M apps/mobile/src/screens/candidate/sections/LanguagesSection.tsx
 M apps/mobile/src/screens/candidate/sections/SectionParts.tsx
 M apps/mobile/src/screens/candidate/sections/SkillsSection.tsx
 M apps/mobile/src/screens/candidate/video/VideoCvCard.tsx
 M apps/mobile/src/screens/candidate/video/VideoCvParts.tsx
 M apps/mobile/src/screens/recruiter/CompanyScreen.tsx
 M apps/mobile/src/screens/recruiter/ReceivedApplicationsScreen.tsx
 M apps/mobile/src/screens/recruiter/RecruiterApplicationDetailScreen.tsx
 M apps/mobile/src/screens/recruiter/RecruiterJobDetailScreen.tsx
 M apps/mobile/src/screens/recruiter/RecruiterJobEditorScreen.tsx
 M apps/mobile/src/screens/recruiter/RecruiterJobsScreen.tsx
 M apps/mobile/src/screens/recruiter/discovery/CandidateDetailScreen.tsx
 M apps/mobile/src/screens/recruiter/discovery/CandidateFavoritesScreen.tsx
 M apps/mobile/src/screens/recruiter/discovery/DiscoveryFeedScreen.tsx
 M apps/mobile/src/screens/recruiter/discovery/DiscoveryFiltersPanel.tsx
 M apps/mobile/src/screens/recruiter/discovery/FeedVideo.tsx
 M apps/mobile/src/screens/recruiter/invitations/SentInvitationsScreen.tsx
 M apps/mobile/src/services/api/client.ts
 M apps/mobile/src/services/api/index.ts
 M apps/mobile/src/services/auth/auth.test.ts
 M apps/mobile/src/services/auth/authApi.ts
 M apps/mobile/src/services/auth/authErrors.ts
 M apps/mobile/src/services/auth/tokenStorage.ts
 M apps/mobile/src/services/auth/types.ts
 M apps/mobile/src/services/candidateProfile/errors.ts
 M apps/mobile/src/services/candidateProfile/form.ts
 M apps/mobile/src/services/candidateProfile/index.ts
 M apps/mobile/src/services/candidateProfile/profile.test.ts
 M apps/mobile/src/services/candidateProfile/profileApi.ts
 M apps/mobile/src/services/discovery/discovery.test.ts
 M apps/mobile/src/services/discovery/discovery.ts
 M apps/mobile/src/services/discovery/discoveryApi.ts
 M apps/mobile/src/services/discovery/types.ts
 M apps/mobile/src/services/jobs/jobs.test.ts
 M apps/mobile/src/services/jobs/jobs.ts
 M apps/mobile/src/services/jobs/jobsApi.ts
 M apps/mobile/src/services/jobs/types.ts
 M apps/mobile/src/services/recruiter/recruiter.ts
 M apps/mobile/src/services/recruiter/recruiterApi.ts
 M apps/mobile/src/services/recruiter/types.ts
 M apps/mobile/src/services/videoCv/types.ts
 M apps/mobile/src/services/videoCv/videoCv.test.ts
 M apps/mobile/src/services/videoCv/videoCv.ts
 M apps/mobile/src/services/videoCv/videoCvApi.ts
 M apps/mobile/src/state/AppProviders.tsx
 M apps/mobile/src/state/SessionProvider.tsx
 M apps/mobile/src/theme/tokens.ts
 M docs/LICENSE-INVENTORY.md
 M docs/LOCAL-RUNBOOK.md
 M docs/MVP-SCOPE.md
 M docs/TECHNICAL-DECISIONS.md
 M docs/database/recruiter-discovery.md
 M license-policy.json
 M pnpm-lock.yaml
?? apps/api/db/migrations/20261005090000000_lot3j_messaging_notifications.sql
?? apps/api/db/migrations/20261006090000000_lot3k_admin_moderation.sql
?? apps/api/db/migrations/20261007090000000_lot8_matching.sql
?? apps/api/db/migrations/20261008090000000_lot9_speed_meetings.sql
?? apps/api/db/migrations/20261009090000000_lot9b_speed_meeting_hardening.sql
?? apps/api/db/migrations/20261010090000000_lot10_mvp_gaps.sql
?? apps/api/db/migrations/20261011090000000_lot10b_consent_versions.sql
?? apps/api/db/migrations/20261012090000000_lot10c_restore_function_path.sql
?? apps/api/db/staff.ts
?? apps/api/src/account/
?? apps/api/src/admin-platform/
?? apps/api/src/admin/
?? apps/api/src/auth/staff-only.decorator.ts
?? apps/api/src/common/errors/error-reporter.ts
?? apps/api/src/common/errors/redaction.ts
?? apps/api/src/company-space/
?? apps/api/src/matching/
?? apps/api/src/messaging/
?? apps/api/src/notifications/
?? apps/api/src/speed-meetings/
?? apps/api/test/error-reporting.test.ts
?? apps/api/test/integration/admin.int.test.ts
?? apps/api/test/integration/consent-versions.int.test.ts
?? apps/api/test/integration/lot10.int.test.ts
?? apps/api/test/integration/matching.int.test.ts
?? apps/api/test/integration/messaging.int.test.ts
?? apps/api/test/integration/operations-hardening.int.test.ts
?? apps/api/test/integration/speed-meetings.int.test.ts
?? apps/api/test/lot10.test.ts
?? apps/api/test/matching.test.ts
?? apps/api/test/messaging.test.ts
?? apps/api/test/speed-meetings.test.ts
?? apps/api/test/staff.test.ts
?? apps/mobile/src/components/Avatar.tsx
?? apps/mobile/src/components/Badge.tsx
?? apps/mobile/src/components/BottomSheet.tsx
?? apps/mobile/src/components/Chip.tsx
?? apps/mobile/src/components/Icon.tsx
?? apps/mobile/src/components/IconButton.tsx
?? apps/mobile/src/components/Illustration.tsx
?? apps/mobile/src/components/LargeHeader.tsx
?? apps/mobile/src/components/ProgressRing.tsx
?? apps/mobile/src/components/SearchBar.tsx
?? apps/mobile/src/components/SegmentedControl.tsx
?? apps/mobile/src/components/Toast.tsx
?? apps/mobile/src/screens/ContentPageScreen.tsx
?? apps/mobile/src/screens/UpdateRequired.tsx
?? apps/mobile/src/screens/account/
?? apps/mobile/src/screens/auth/ForgotPasswordScreen.tsx
?? apps/mobile/src/screens/companySpace/
?? apps/mobile/src/screens/matching/
?? apps/mobile/src/screens/messaging/
?? apps/mobile/src/screens/notifications/
?? apps/mobile/src/screens/recruiter/discovery/CandidateDismissalsScreen.tsx
?? apps/mobile/src/screens/speedMeetings/
?? apps/mobile/src/services/account/
?? apps/mobile/src/services/api/shape.ts
?? apps/mobile/src/services/auth/authResponses.test.ts
?? apps/mobile/src/services/auth/authResponses.ts
?? apps/mobile/src/services/auth/session.test.ts
?? apps/mobile/src/services/auth/session.ts
?? apps/mobile/src/services/candidateProfile/completion.test.ts
?? apps/mobile/src/services/candidateProfile/completion.ts
?? apps/mobile/src/services/candidateProfile/responses.test.ts
?? apps/mobile/src/services/candidateProfile/responses.ts
?? apps/mobile/src/services/companySpace/
?? apps/mobile/src/services/content/
?? apps/mobile/src/services/discovery/responses.test.ts
?? apps/mobile/src/services/discovery/responses.ts
?? apps/mobile/src/services/errorReporting/
?? apps/mobile/src/services/jobs/jobDates.test.ts
?? apps/mobile/src/services/jobs/responses.ts
?? apps/mobile/src/services/matching/
?? apps/mobile/src/services/messaging/
?? apps/mobile/src/services/notifications/
?? apps/mobile/src/services/push/
?? apps/mobile/src/services/recruiter/company.test.ts
?? apps/mobile/src/services/recruiter/jobsApplications.test.ts
?? apps/mobile/src/services/recruiter/pipeline.test.ts
?? apps/mobile/src/services/recruiter/responses.ts
?? apps/mobile/src/services/speedMeetings/
?? apps/mobile/src/services/videoCv/responses.test.ts
?? apps/mobile/src/services/videoCv/responses.ts
?? apps/mobile/src/state/NotificationsProvider.tsx
?? docs/DELIVERY-CHECKLIST.md
?? docs/HARDENING-OPERATIONS.md
?? docs/HARDENING-REPORT.md
?? docs/database/lot10-mvp-gaps.md
?? docs/database/speed-meetings.md
?? docs/evidence/
?? scripts/local-docker-test-proxy.py
?? ui-ux-prototype/
```

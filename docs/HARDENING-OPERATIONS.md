# Local operations and handover — 5 October 2026

> **Superseded on 12 October 2026** for deployment, procedures and handover by [DEPLOIEMENT-ET-REPRISE.md](DEPLOIEMENT-ET-REPRISE.md) and [PROCEDURES-EXPLOITATION.md](PROCEDURES-EXPLOITATION.md). Statements below about uploads are outdated: video uploads are now chunked and resumable, including after the app is closed (G-26).

Authority: CHOOF CV CDC v1.0, 18 September 2026, §§11–12, 15–16, 20. This document describes implemented local/test procedures. Production infrastructure, automatic cloud backups, staging and store delivery remain outstanding MVP requirements. No scope decision is changed here.

## Install and start locally

Use Node 24.12.x (repository engine: >=24.12.0 <25), pnpm 11.27.1 and Docker with Linux containers. Follow [LOCAL-RUNBOOK.md](LOCAL-RUNBOOK.md) for WSL, local PostgreSQL, SeaweedFS and Mailpit setup. Install dependencies in the OS that executes Node; do not reuse Windows `node_modules` with Linux Node. An isolated Linux copy is acceptable for tests; preserve the working repository and its uncommitted changes. Windows PowerShell can use `pnpm.cmd` when execution policy blocks `pnpm.ps1`.

From the repository root:

```sh
corepack enable
pnpm install --frozen-lockfile
# Configure a local .env using .env.example and the runbook; preserve any existing .env.
pnpm dev:up
pnpm --filter @choofcv/api db:migrate
pnpm --filter @choofcv/api build
pnpm --filter @choofcv/api start
```

In separate terminals (the standalone worker currently runs lifecycle/heartbeat only; video processing, push dispatch and meeting reminder timers are hosted in the API process):

```sh
pnpm --filter @choofcv/api start:worker
EXPO_PUBLIC_API_URL=http://<local-computer-LAN-address>:3000 pnpm --filter @choofcv/mobile start
```

Set `HOST=0.0.0.0` only when local device access requires it; use a trusted development network. The mobile API URL is the server origin; service calls already include `/v1`. Run `curl --fail http://127.0.0.1:3000/health`; API docs are `/docs` and `/openapi.json` when enabled. These commands start local software; they do not deploy or provide an accepted iPhone/Android build.

## Environment and secrets

`.env.example` is the maintained configuration reference; keep real values out of Git and logs. Required DB configuration: `DATABASE_PASSWORD_FILE` (secret file outside the repository), and `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER` when overriding local defaults. Local defaults: 127.0.0.1:5432, database/role `choofcv_dev`. API controls: `NODE_ENV`, `HOST`, `PORT`, `LOG_LEVEL`, `OPENAPI_ENABLED`.

Docker setup reads `CHOOFCV_POSTGRES_SECRETS_DIR` and `CHOOFCV_S3_SECRETS_DIR`. Media configuration uses `MEDIA_S3_ENDPOINT`, `MEDIA_S3_REGION`, `MEDIA_S3_BUCKET`, `MEDIA_S3_ACCESS_KEY_FILE`, `MEDIA_S3_SECRET_KEY_FILE`; without media configuration, media routes return 503. No cloud storage provider is implied. Verification codes are e-mailed through SMTP when `SMTP_HOST`, `SMTP_FROM` and optionally `SMTP_USER` / `SMTP_PASSWORD_FILE`, `SMTP_PORT`, `SMTP_TLS` are set (D-058); without them codes go to the API log in development and registration returns 503 in production. Local check: start `compose.mailpit.yaml`, set `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `SMTP_TLS=none`, register with an e-mail address and read the code at http://127.0.0.1:8025. Verification SMS go through Twilio when `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN_FILE` and `TWILIO_FROM` (or `TWILIO_MESSAGING_SERVICE_SID`) are set (D-060); without them SMS codes go to the API log in development and phone registration returns 503 in production. Test setup chosen by Omar (D-060): Gmail SMTP with an app password for e-mail, a Twilio trial account for SMS (trial accounts only deliver to numbers verified in the Twilio console). Choof CV must still confirm the launch providers (O-005, O-006) and open the accounts in its name (§12.3). Mobile reads `EXPO_PUBLIC_API_URL`; it is public configuration, never a place for secrets. Inspect `apps/api/src/config/app-config.ts` before adding configuration; an external error provider has not been selected.

## Migrations and recovery

API startup never applies migrations. Migration `20261012090000000_lot10c_restore_function_path.sql` pins the company URL-check function search path: the backup drill demonstrated that its unqualified helper call failed during `pg_restore` COPY. Its Down section resets the function path and therefore reinstates that known restore limitation; it does not erase data. From the root, `pnpm --filter @choofcv/api db:migrate` applies all pending migrations transactionally; `pnpm --filter @choofcv/api db:rollback` reverses **one** migration. Before a local schema change, stop API/worker writes and take a backup. Review the migration's Down section and potential loss of newly created data before rollback. A failed migration rolls back its transaction; inspect the migration tracking table rather than editing it. The migration suite verifies up/down/reapply and advisory locking on disposable PostgreSQL.

Consent linkage uses `content_page_versions`: immutable published snapshots with kind, language, revision, SHA-256 and publication metadata; `user_consents` references the snapshot. Updates/deletes of snapshots are blocked. The subsequent local CDC lot adds `GET /v1/auth/consent-documents` (no-store) and explicit snapshot IDs in registration: a later publication never replaces the displayed version. Mobile renders those captured bodies and requires all three documents to be opened and accepted. No legal content is created. Legacy registration without published documents can still record provisional, unlinked consent; this is incomplete legal evidence, and mobile registration is blocked until all documents are available. Omission of a published document ID is rejected transactionally. A mandatory reacceptance/expiry policy for older versions remains a legal/business decision; none is invented. See [LOCAL-CDC-GAPS-REPORT.md](LOCAL-CDC-GAPS-REPORT.md).

Recover data by restoring into a new isolated database, verifying it, and only then deciding whether to reconfigure local API/worker database variables. Keep the original source database intact. Start API, verify health and representative reads, then restart the worker. Database recovery does not recover private media bytes: matching media/object backups are needed before claiming full recovery. Do not use `docker compose down -v` for recovery. Do not reset, stash, discard or clean the working tree. This continuation makes no commit or push.

## Reproducible test database backup and restore

Operational backup and restore of the database **and** private files (automatic scheduling, verification, restore into a new database, drill): see [BACKUP-RESTORE.md](BACKUP-RESTORE.md). The section below is the earlier disposable-database drill.

From a Linux checkout with its own installed dependencies and Docker:

```sh
CHOOFCV_EVIDENCE_DIR="$PWD/docs/evidence" pnpm --filter @choofcv/api test:integration test/integration/operations-hardening.int.test.ts
```

The harness creates a **new disposable PostgreSQL 18.6 container**, migrates and populates `choofcv_it`, measures HTTP calls, then runs these exact commands **inside that test container**:

```sh
pg_dump -U choofcv_it -d choofcv_it --format=custom --no-owner --no-acl --file=/tmp/choofcv-test.dump
createdb -U choofcv_it choofcv_restore_it
pg_restore -U choofcv_it -d choofcv_restore_it --exit-on-error --single-transaction --no-owner --no-acl /tmp/choofcv-test.dump
```

Do not substitute the existing development container or a production host. This script has no environment-based production connection: both databases are created in its own container. Local container socket authentication means no password argument is printed. The test compares row counts and deterministic sorted row hashes for **every public table**, then verifies zero pending migrations on the restored database. Constraints/triggers/schema objects are restored by pg_restore; migration integration tests separately verify their behavior. The harness also compares public sequence definitions and last values independently. The dump includes the restored migration history.

Output: `docs/evidence/hardening-evidence.json` when the environment variable is supplied. The archive is intentionally transient and contains only synthetic data; it disappears with the disposable container. On failure, no source database is overwritten. Fix the failure and rerun from a fresh test container. Production backup scheduling, encryption, retention, off-site copies, media backup, RPO/RTO, alerting, credentials and recovery ownership remain unimplemented pending infrastructure decisions O-001/O-013/O-029 and storage D-009. This local drill does not satisfy automatic production backup requirements.

### Windows tests with WSL Docker (method used for this evidence)

When Docker is installed only in WSL but dependencies are installed for Windows, use the included temporary loopback-only bridge in one PowerShell terminal:

```powershell
wsl.exe -d Ubuntu-24.04 -- python3 /mnt/c/Users/omare/Desktop/CHOOFCV-auth/scripts/local-docker-test-proxy.py
```

In a second PowerShell terminal at the repository root:

```powershell
$env:DOCKER_HOST = 'tcp://127.0.0.1:23755'
$env:CHOOFCV_EVIDENCE_DIR = Join-Path $PWD 'docs/evidence'
pnpm.cmd --filter @choofcv/api test:integration test/integration/operations-hardening.int.test.ts
```

Port 23755 must be free. The bridge binds only 127.0.0.1 and forwards the local WSL Docker socket; it is a test helper, not a deployed service. Stop it with Ctrl+C when testing finishes. Clear the temporary variables with `Remove-Item Env:DOCKER_HOST, Env:CHOOFCV_EVIDENCE_DIR` in that second terminal. All test containers are created and stopped by the harness; existing development services are untouched. Adapt only the local repository path/distro name when needed. Run the timing harness after other checks finish to avoid competing test load.

## Performance measurement

The same harness measures login, candidate jobs feed, recruiter discovery, offer detail, candidate profile, messaging list/messages, and Speed Meeting list/detail. It seeds a visible candidate with a published video, an offer, application, conversation/message and published meeting; measured lists must contain data. Each route gets one discarded warmup and 20 successful sequential samples; median, nearest-rank p95 and maximum are recorded. Login sessions created for timing are revoked after each sample. Fixture setup and backup time are excluded.

The evidence records two timings: the Supertest local HTTP round trip (including local transport/JSON handling), and pino-http `responseTime` (server request receipt through response finish, including API/DB work, in milliseconds). These are not WAN/mobile-network latency, rendering, video playback, concurrent-load acceptance, or production-volume benchmarks. Raw sorted samples and machine/database/dataset metadata are retained in the evidence. The memory media implementation is only a test fixture; no provider performance is claimed. Run the harness by itself for comparable timings and record OS/hardware, Node, database version, dataset size and load. Results from integration tests running concurrently must be labelled accordingly.

For screen acceptance, measure on actual Android/iPhone devices with the agreed average mobile connection: start immediately before the user action/request and stop when usable screen content is rendered. Record API client `durationMs` separately (response/JSON completion), device/network conditions, cold/warm behavior, pagination, sample count, median/p95 and failures. This repository already records API call durations in its client result. Successful timings alone do not prove screen latency <2s. No CDC <2s acceptance is asserted by this document.

## Error and interrupted-upload operations

API error reporting defaults to redacted local logs through an interchangeable `ErrorReporter`; mobile defaults to a redacted console sink through `createErrorReporter`. Replace/restore the API reporter with `setErrorReporter`; supply a different mobile sink without changing callers. No SDK, external account, credentials or paid dependency is introduced. Unexpected HTTP errors, process exceptions and worker failures have reporting hooks; expected client 4xx responses are not incidents by default. Names, messages, stacks and contexts are redacted; storage/worker/startup logs use the same text redactor. Keep arbitrary personal free text out of reporting contexts: regex redaction cannot identify every possible name or sensitive narrative.

Interrupted upload guidance and reconciliation are already present: network/timeout/ambiguous responses trigger a reread; confirmed state is displayed, otherwise the preview remains with retry guidance. Publication remains a separate explicit API action and requires a valid processed draft. Retry sends the complete file; there is no resumable byte upload. Reconciliation is heuristic (`id`/`updatedAt`), not an idempotency key or proof of file identity, so concurrent edits and process-kill cases still need device acceptance. Existing video integration tests cover storage/DB failure cleanup, processing/publication guards and replacement preservation.

## Incident basics and handover

For a local incident, record UTC timestamp, affected route, request ID, status/error code and failing component; use redacted logs, never payloads/tokens/media URLs. Stop writes if data integrity is uncertain. Check health, DB connectivity, worker state and local storage configuration. For upload errors, reread the video state before retry; never publish automatically. For migration errors, use the recovery procedure above. For abuse reports, preserve evidence and use the existing moderation API; never delete evidence manually. Route account-data requests through the existing request mechanism; permanent erasure remains O-014 and is not implemented here. Production incident contacts, notification duties and escalation windows require owner/legal decisions.

Handover package: current source plus dirty-tree inventory, CDC and scope/decision documents, this runbook, versioned migrations, OpenAPI, verification results, error reporter replacement points and test evidence. Hiba Ghiati/Choof CV must own repository, infrastructure and store/service accounts under CDC §12.3; their actual creation/access transfer is not claimed. Do not send secrets in documentation; transfer them through a separately approved secure channel. Designate operational, backup/recovery, moderation and legal owners before launch; no person is assigned implicitly here. Existing external dependencies and open decisions remain in [TECHNICAL-DECISIONS.md](TECHNICAL-DECISIONS.md) and [DELIVERY-CHECKLIST.md](DELIVERY-CHECKLIST.md).

## Verification commands

```sh
pnpm --filter @choofcv/api test
pnpm --filter @choofcv/api test:integration test/integration/consent-versions.int.test.ts test/integration/migrations.int.test.ts test/integration/candidate-video.int.test.ts
CHOOFCV_EVIDENCE_DIR="$PWD/docs/evidence" pnpm --filter @choofcv/api test:integration test/integration/operations-hardening.int.test.ts
pnpm --filter @choofcv/mobile test
pnpm --filter @choofcv/api typecheck
pnpm --filter @choofcv/mobile typecheck
pnpm --filter @choofcv/api lint
pnpm --filter @choofcv/mobile lint
pnpm format:check
```

No completed test implies staging, stores, real push/SMS/email/live/streaming, Arabic/RTL acceptance, announcements, private video interview delivery, web consoles, legal validation, permanent erasure, mockup approval, or real-device acceptance. All remain in scope as recorded by the CDC and open decisions.

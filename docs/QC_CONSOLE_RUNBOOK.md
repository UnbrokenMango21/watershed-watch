# QC Console Runbook

## Architecture and trust boundary

The QC console is the Next.js app in `web/`. Reviewers sign in with Firebase
Email/Password and read Firestore through the browser SDK under
`firebase/firestore.rules`. The browser has no write permission. All Approve,
Request Correction, and Reject writes go through
`POST /api/submissions/{submissionId}/review`, which verifies the ID token,
checks the current Auth user and custom claim, and calls
`web/lib/reviewSubmission.mjs`. That module owns the single Firestore transaction
and immutable audit event.

Development resources are confined to `central-pa-watershed-dev`, Firestore
`(default)` in `nam7`. No production project or ArcGIS publication is part of
this runbook.

## Environment

Copy `web/.env.example` to ignored `web/.env.local` and set these public Web SDK
values from the registered dev Web app:

```text
NEXT_PUBLIC_FIREBASE_API_KEY
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
NEXT_PUBLIC_FIREBASE_PROJECT_ID
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
NEXT_PUBLIC_FIREBASE_APP_ID
```

Retrieve the source values without guessing:

```bash
firebase apps:list WEB --project central-pa-watershed-dev
firebase apps:sdkconfig WEB <web-app-id> --project central-pa-watershed-dev
```

The API uses Application Default Credentials. In Firebase App Hosting this is
the runtime service account. For local live-project work, set
`GOOGLE_APPLICATION_CREDENTIALS` to an untracked dev service-account file or run
`gcloud auth application-default login`. Never put Admin credentials, passwords,
or real `.env` files in Git.

## Local startup against the dev project

```bash
npm ci
npm ci --prefix web
npm --prefix web run dev -- --hostname 127.0.0.1
```

Open `http://127.0.0.1:3000/review`. Sign-in persists through Firebase Auth;
there is no signup route or form.

## Test identities and sites

The live development project keeps one persistent human Firebase Auth account:
the project admin account. It is an `ADMIN` and is used for manual end-to-end checks.
Automated role separation never depends on persistent live test accounts.

Dry runs are credential-free:

```bash
node scripts/provision_test_users.mjs
node scripts/seed_test_sites.mjs
node scripts/seed_qc_smoke_data.mjs
node scripts/ensure_dev_admin.mjs
node scripts/cleanup_dev_auth_users.mjs
```

`provision_test_users.mjs` and `seed_qc_smoke_data.mjs` refuse `--apply`
unless both Auth and Firestore emulator hosts are set. They create/use
emulator-only `COLLECTOR`, `QC_REVIEWER`, and `ADMIN` identities so security
tests continue to prove role separation without polluting live Firebase Auth.

`ensure_dev_admin.mjs` defaults to dry-run and supports only the designated
administrator and supervisor. Apply requires verified Firebase email/provider ownership,
an independently confirmed existing UID, a specific role-grant confirmation and a private
verification/approval reference. It cannot create accounts, change passwords or reactivate
a suspended identity. Privilege grants still require the specific operator approval gate.

`audit_auth_accounts.mjs` is read-only and inventories all Auth accounts and Firestore UID
references. Reports stay in ignored `artifacts/identity/` with mode `0600`; stdout contains
counts only. `--firebase-cli-credentials` can reuse the existing CLI operator session in
memory when ADC is unavailable. Never print `firebase login:list --json` or credential stores.

`cleanup_dev_auth_users.mjs` has no deletion path. It can disable only explicit, reviewed,
history-free fixtures from a fresh complete private inventory and approval manifest. Both
designated identities, unknown users and historical attribution are protected. The former
blanket delete-all-except-admin flags are refused. See
[`IDENTITY_ACCOUNT_AUDIT_2026-10-15.md`](IDENTITY_ACCOUNT_AUDIT_2026-10-15.md) for the
verified inventory, identity-verification gate and manifest format.

The site script can seed controlled `TEST-*` catalog fixtures where needed.
Those fixtures and emulator smoke submissions are test data, not public
scientific evidence.

## Emulator workflow

Terminal 1:

```bash
firebase emulators:start --project central-pa-watershed-dev --only auth,firestore
```

Terminal 2:

```bash
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
node scripts/provision_test_users.mjs --apply
node scripts/seed_test_sites.mjs --apply
node scripts/seed_qc_smoke_data.mjs --apply
```

Terminal 3:

```bash
export NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
export GOOGLE_CLOUD_PROJECT=central-pa-watershed-dev
npm --prefix web run dev -- --hostname 127.0.0.1
```

`NEXT_PUBLIC_USE_FIREBASE_EMULATORS` must never be set in a deployed backend.

## Tests

```bash
npm ci
npm ci --prefix tests/firestore-rules
npm ci --prefix tests/validation-firestore
npm ci --prefix tests/review
npm run test:contracts
firebase emulators:exec --project central-pa-watershed-dev --only firestore,storage \
  "node tests/firestore-rules/run-tests.cjs && node tests/firestore-rules/run-storage-tests.cjs && node tests/validation-firestore/run-tests.cjs"
firebase emulators:exec --project central-pa-watershed-dev --only firestore,functions \
  "npm run test:trigger"
firebase emulators:exec --project central-pa-watershed-dev --only firestore \
  "npm run test:review"
npm ci --prefix web
npm --prefix web run typecheck
npm --prefix web run build
```

The Android, iOS, legacy Expo, and hygiene commands are also encoded in
`.github/workflows/mobile-ci.yml`.

## Reviewer access

Reviewer accounts are provisioned by an administrator; there is no sign-up or access-request link in
1.0. Access needs all three: an enabled Firebase Auth account, a `QC_REVIEWER` or `ADMIN` custom claim,
and an active `users/{uid}` profile with a reviewer role (`scripts/ensure_dev_admin.mjs` and
`scripts/provision_test_users.mjs` write both). The review API (`reviewerAccessProblem` in
`web/lib/reviewSubmission.mjs`) checks all three. The Firestore and Storage read rules check the claim
and the active profile but cannot see the Auth `disabled` flag, so a disabled account can keep reading
with its already-issued ID token until that token expires (at most about an hour).

To suspend a reviewer, in this order: set the profile's `active` to false first (reads and decisions
stop at once), then remove the claim or disable the account, and revoke refresh tokens. Disabling the
Auth account alone stops decisions immediately but not reads. `scripts/verify_reviewer_access.mjs`
fails for any account that has a reviewer claim but is disabled or lacks an active profile.

The live Firestore rules (read back 2026-10-16) already require an active reviewer profile. This
release adds the stricter checks in `firebase/firestore.rules` and `firebase/storage.rules`: the profile
role must equal the token's role claim and its `access_version` must match the token's, so a suspension
or revocation closes access immediately. Deploy them only after confirming every live reviewer and
admin has an active profile whose role matches their claim (`scripts/verify_reviewer_access.mjs`).

## Review lifecycle

The active queue contains only `PENDING_REVIEW`; the unfiltered queue pages oldest `updated_at` first. Site, collector and history views page by document ID (no extra composite index) and sort the loaded records on screen.
Reviewers inspect the immutable current revision and send its
`expectedRevisionId`. Approve moves to `APPROVED`; Request Correction requires a
reason and moves to `NEEDS_CORRECTION`; Reject requires a reason and moves to
`REJECTED`. A stale or competing decision returns HTTP 409. An identical retry
by the same reviewer with the same normalized reason is successful and writes no
second audit event.

## Site history and supervisor export

`/review/sites/{siteId}` lists every submission and every stored revision for one site,
newest collection first, with status, the collector name the queue already shows, the
stored canonical readings and a link to each record. Open it from a record with
**All submissions for this site**. It is read-only.

`/export` (app bar **Data export**) downloads a private CSV for QC reviewers and
administrators: approved records only (the current human-approved revision, matching the
publisher's eligibility check) or all revisions with status columns, for all sites or one.
The site history page offers the same two downloads for its site. One row per reading,
with canonical value and unit, entered value and unit, analysis stage and time, site and
dates. Account IDs, reviewer comments, free-text notes and messages are omitted. Text
cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with an
apostrophe.

Both features are client reads under `firebase/firestore.rules`: a `site_id` equality
or `status in [...]` filter paged by document ID, plus per-submission `revisions` and
`measurements` reads. The rules already restrict these to an active `QC_REVIEWER` or
`ADMIN`, proven by the rules suite; no rule change or composite index is needed. The CSV
is built in the browser, so no new server route exists. Treat downloaded files as
private research data.

## Development deployment

The intended host is Firebase App Hosting because this is a dynamic Next.js app
with a Node API route. Static Firebase Hosting alone cannot execute the review
API. App Hosting requires Blaze; see the
[Firebase App Hosting cost documentation](https://firebase.google.com/docs/app-hosting/costs).

The live dev backend is:

- backend: `qc-console-dev`
- region: `us-central1`
- runtime: Node.js 22
- root: `web`
- URL: `https://review.watershedwatch.app` (the built-in `qc-console-dev--central-pa-watershed-dev.us-central1.hosted.app` address serves the same backend; `scripts/ops/redirect_default_domains.mjs` points it at the real domain)
- repository: `UnbrokenMango21/watershed-watch`
- deploys: from `main`, with the deploy script described in [RUNBOOK.md](RUNBOOK.md)
- runtime service account: `firebase-app-hosting-compute@central-pa-watershed-dev.iam.gserviceaccount.com`

Initial connected verification used build and rollout `build-2026-08-14-006` at
SHA `da70670a7af0e109eb55f83060e4831cdd759fe6`; the build reached `READY` and
the rollout reached `SUCCEEDED`.

Create it once only if it does not already exist:

```bash
firebase apphosting:backends:create \
  --project central-pa-watershed-dev \
  --backend qc-console-dev \
  --primary-region us-central1 \
  --root-dir web \
  --app 1:652403958133:web:c59e5003a134740586f33c \
  --runtime nodejs22 \
  --non-interactive
```

Set the six `NEXT_PUBLIC_FIREBASE_*` variables on that backend from
`firebase apps:sdkconfig`. The runtime service account has only
`roles/datastore.user` and `roles/firebaseauth.viewer` for the review API. Do
not grant Owner or Editor. Create a rollout from the pushed branch:

```bash
firebase apphosting:rollouts:create qc-console-dev \
  --project central-pa-watershed-dev \
  --git-branch codex/qc-console-production-v1
```

Then run every item in `docs/QC_CONSOLE_LIVE_TEST.md` against the HTTPS URL.

## Storage state

The registered Web SDK names `central-pa-watershed-dev.firebasestorage.app`, but
the Cloud Storage JSON API currently returns 404 for that bucket and there is no
Cloud Storage for Firebase rules release. The only real bucket is the regional
App Hosting source bucket
`firebaseapphosting-sources-652403958133-us-central1` (`STANDARD`,
`US-CENTRAL1`). This is not a QC-console blocker: the console does not upload
media, and mobile photo/audio capture remains intentionally deferred.

## Troubleshooting

- `Could not load the default credentials`: configure dev ADC; Firebase CLI
  login alone is not Admin SDK ADC.
- `must be on the Blaze plan`: upgrade only `central-pa-watershed-dev`, then
  retry backend creation.
- `401`: sign out and back in; the ID token is invalid, expired, or revoked.
- `403`: verify the current Auth user is enabled and has exactly
  `QC_REVIEWER` or `ADMIN`, then refresh the token by signing in again.
- `409`: another reviewer decided the record or its current revision changed;
  refresh before acting.
- Queue index error: deploy the checked-in Firestore indexes with
  `firebase deploy --only firestore:indexes --project central-pa-watershed-dev`.
- Never work around a rules denial with a browser-side Admin credential.

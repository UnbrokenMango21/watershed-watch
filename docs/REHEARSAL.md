# Journey rehearsal

A repeatable rehearsal of the path from field collection to public dashboard, on local emulators with invented data. It never reaches production Firebase, the production publisher or any ArcGIS service.

Run it with Node 24, Java 21 and `npm ci` in the root and `web/`:

```
bash scripts/rehearsal/run.sh --with-web   # review decisions through the real Next.js review route
bash scripts/rehearsal/run.sh              # same, with the review domain module and route access check in-process
```

`run.sh` starts the Auth, Firestore and Functions emulators under `demo-watershed-rehearsal`, clears outbound proxy settings, and runs `scripts/rehearsal/journey.mjs` (steps 2 to 5) and `scripts/rehearsal/dashboard.mjs` (step 6). Results and the table below are written to `$REHEARSAL_OUT` (default `/tmp/watershed-rehearsal`). A failed hand-off marks the steps that depend on it BLOCKED. CI runs it in `.github/workflows/journey-rehearsal.yml`.

What each layer uses:

- Collector and spreadsheet: HTTP callable requests with Auth emulator ID tokens to `collectorWorkspace`, so the deployed wrapper (token revocation check, membership level) runs, not only the module.
- Validation: the real `validateSubmittedObservation` Firestore trigger in the Functions emulator.
- Review: `POST /api/submissions/{id}/review` on `next start` (with `--with-web`).
- Publication: `publishApprovedSubmission` with a recording stub client (the `arcgis` parameter the orchestrator accepts). `fetch` to any non-loopback host fails the step. The deployed publisher is not registered in the emulator (`publisherConfigured` is false there), so approval alone never publishes.
- Dashboard: demo mode through `MockDashboardDataSource`; the rehearsed record through the production `ArcgisDashboardDataSource` reading fake anonymous views that expose only `public: true` fields from `config/arcgis_publication_schema.json`.

## Results, 2026-12-18

Base commit 50b2a4a (chatgpt/workspace-release-hardening). Local Linux, Node 24.24.0, firebase-tools 15.37.0. Review via the Next.js route.

| Step | Check | Result | Evidence |
| --- | --- | --- | --- |
| 1.1 | iOS: offline field collection, then sync | BLOCKED | No Xcode here. CI job "iOS native" (mobile-ci.yml) runs only the unit scheme `PAWatershedWatch` (PAWatershedWatchTests). Offline and sync logic is covered at unit level only, for example `testRemoteListenerDoesNotMaskPendingCorrectionSyncState`, `testFieldDraftCloudSyncStopsOnceItsRevisionIsQueuedForSubmission`, `testFieldAndLabDraftPersistsSameIdentityAndNeverSubmitsPendingWork` in ModelTests.swift. The end-to-end `WorkflowUITests` (first run to submission, web lab hand-off, draft survives relaunch) run only from `scripts/dev.sh ios-ui` on a Mac, not in CI. Last completed CI run 50177327349: both iOS native jobs passed (unit tests and unsigned archive). |
| 1.2 | Android: offline field collection, then sync | BLOCKED | No /dev/kvm and no Android SDK in this environment, so no emulator can boot. `IsolatedCollectionDeviceTest.registrationOfflineDraftSubmissionAndValidation` covers registration, offline draft, submission and validation against the emulators, but it is opt-in (`-e isolatedCollection true`). android-deferred.yml runs `connectedDebugAndroidTest` without that argument, so CI skips it; CI covers Room persistence (`LocalDataInstrumentedTest`) and unit tests only. |
| 2.1 | Emulator-only safety guard (demo project, loopback hosts, no credentials) | PASS | project=demo-watershed-rehearsal; firestore=127.0.0.1:8080; auth=127.0.0.1:9099; functions=127.0.0.1:5001 |
| 2.2 | Seed invented accounts and site in the emulators | PASS | 5 accounts, 1 site |
| 3.1 | Field collector saves a draft through the Collector callable (HTTP, Functions emulator) | PASS | submission 3ba489a4... status=DRAFT |
| 3.2 | Volunteer without lab access is refused | PASS | PERMISSION_DENIED The Collector is for lab members. Ask an administrator for lab access. |
| 3.3 | Submit is blocked while lab work is pending | PASS | INVALID_ARGUMENT Resolve the pending laboratory work before submission. |
| 3.4 | Collector clients cannot write review state directly (Firestore rules, REST as the field user) | PASS | HTTP 403, status still DRAFT |
| 3.5 | Spreadsheet reads many visits in one call; one version serves both screens | PASS | rows[0].PH=7.1, missing row reported, versions match |
| 3.6 | Lab spreadsheet edit: review-state field is refused | PASS | INVALID_ARGUMENT Unsupported fields. Reload the page and try again. |
| 3.7 | Supervisor edits a value in the sheet and becomes a science editor | PASS | science_editors includes reviewer A; desktop_revision_id set |
| 3.8 | Lab completes lab results (nitrate, sediment with analysis time and method) | PASS | saved; before-image in draftHistory; sediment 0 kept |
| 3.9 | Stale spreadsheet save is refused (another device changed the visit) | PASS | ABORTED This visit changed on another device. Reload it before saving. |
| 3.10 | Spreadsheet export builds an Excel workbook on the server | PASS | 7741 byte .xlsx |
| 3.11 | Lab submits; status SUBMITTED | PASS | revision 1 5c193c15... |
| 3.12 | Validation trigger (Functions emulator) moves the visit to PENDING_REVIEW | PASS | status=PENDING_REVIEW; quality=90.94444444444444; flags W0/E0 |
| 4.1 | A lab member (COLLECTOR role) cannot review | PASS | HTTP 403 |
| 4.2 | Reviewer A edited the visit, so cannot approve it | PASS | HTTP 409: You edited this observation. Another reviewer must decide it. |
| 4.3 | Correction request needs a reason; Reviewer B returns it with one | PASS | no reason: 400; with reason: 200 NEEDS_CORRECTION |
| 4.4 | Lab corrects as revision 2; revision 1 stays unchanged | PASS | RESUBMITTED -> PENDING_REVIEW; rev 1 hash unchanged; history pH [7.2, 7.1] |
| 4.5 | Approval of the superseded revision is refused | PASS | HTTP 409 |
| 4.6 | Reviewer B (independent) approves revision 2; audit written; science untouched | PASS | APPROVED; audit doc present; revision hash unchanged; replay idempotent |
| 4.7 | Approval does not publish: no publisher runs in the emulator | PASS | after 5 s: status APPROVED, 0 publication jobs, published_at null |
| 5.1 | Publisher refuses a revision that is not the approved one | PASS | Live submission no longer points to the approved revision |
| 5.2 | Isolated publish of the approved revision through the stub (dry run) | PASS | PUBLISHED; job attempt 1; 5 measurements; 0 outbound requests |
| 5.3 | Published rows fit the publication schema and the public projection holds nothing private | PASS | observation ph=7.2; nitrate=1.3; no private values in public fields |
| 5.4 | Replay is idempotent and does not call ArcGIS again | PASS | idempotent=true, stub calls unchanged |
| 6.1 | Demo mode is explicit and visibly labeled | PASS | NEXT_PUBLIC_DASHBOARD_DATA_MODE=demo selects the mock source; banner "Demo mode"; all sites named Demo |
| 6.2 | Demo mode: a latest reading and a chart series for one site | PASS | DEMO-SC-01 latest pH 7.42; 6-point pH series |
| 6.3 | Demo mode: the chart CSV download has a header and one row per point | PASS | 6 rows, first: DEMO-SC-01,Demo Spring Creek Site,pH,2026-05-12,7.24,pH |
| 6.4 | Rehearsed reading loads through the production adapter from public-only views | PASS | site RH67E3; latest pH 7.2 (approved revision 2, not 7.1) |
| 6.5 | Rehearsed reading appears in the site chart series, zero kept | PASS | pH series [7.2]; sediment series [0] |
| 6.6 | Rehearsed reading in the CSV download | PASS | RH67E3,Rehearsal public site,pH,2026-12-15,7.2,pH |

Steps 3 to 6 were also run without `--with-web` (review through the domain module): 31 of 31 PASS.

Mutation check: with the science editor rule in `web/lib/reviewSubmission.mjs` disabled, the rehearsal failed at 4.2 (Reviewer A, who edited the visit, could approve it), 4.3 failed because the visit was already approved, and 4.4 to 5.4 and 6.4 to 6.6 were BLOCKED. The file was restored afterwards.

## Notes from the run

- The Firestore trigger for validation only registers when no HTTPS proxy is set for firebase-tools: in this sandbox the CLI sent its loopback `POST /emulator/v1/.../eventarcTrigger` through the proxy and got `request blocked`, so `validateSubmittedObservation` was never registered. `run.sh` unsets proxy variables for that reason. GitHub runners have no proxy.
- The publisher has no built-in dry-run or test endpoint mode. The stub injection is the isolated mode. A deployed test publisher would need a separate ArcGIS Online organization or test FeatureServer, its own OAuth client, `ENABLE_ARCGIS_PUBLICATION_FUNCTION=true` only in a demo or test Firebase project, and the provisioning script run against that test service. None of that exists or was created here.
- Dashboard screenshots are not possible locally (no browser). The visual-qa (demo) job in public-dashboard-visual-qa.yml covers the rendered demo page on pull requests that change `public-dashboard/`.
- The quality score is stored unrounded (for example 90.94444444444444). Not a defect for the rehearsal; noted for display code.

## What is not rehearsed

- Native phone writes and offline queue replay against the emulators (step 1, above).
- The Chrome collector UI itself (`scripts/verify_collector.sh`, CI job "Collector and independent review in Chrome").
- Real ArcGIS hosted views and their sharing (needs the human-approved publication gate).

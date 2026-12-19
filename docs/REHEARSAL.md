# Journey rehearsal

A repeatable rehearsal of the path from field collection to public dashboard, on local emulators with invented data. It never reaches production Firebase, the production publisher or any ArcGIS service.

Run it with Node 24, Java 21 and `npm ci` in the root and `web/`:

```
bash scripts/rehearsal/run.sh --with-web   # review decisions through the real Next.js review route
bash scripts/rehearsal/run.sh              # same, with the review domain module and route access check in-process
```

`run.sh` starts the Auth, Firestore, Functions and Storage emulators under `demo-watershed-rehearsal`, clears outbound proxy settings, and runs `scripts/rehearsal/journey.mjs` (steps 2 to 5 and 7) and `scripts/rehearsal/dashboard.mjs` (step 6). Results and the table below are written to `$REHEARSAL_OUT` (default `/tmp/watershed-rehearsal`). A failed hand-off marks the later steps of its chain BLOCKED. Steps 2 to 5, steps 7.1 to 7.8 (except 7.7) and step 7.7 are separate chains, because step 7 works on its own visits. CI runs it in `.github/workflows/journey-rehearsal.yml`.

What each layer uses:

- Collector and spreadsheet: HTTP callable requests with Auth emulator ID tokens to `collectorWorkspace`, so the deployed wrapper (token revocation check, membership level) runs, not only the module.
- Validation: the real `validateSubmittedObservation` Firestore trigger in the Functions emulator.
- Review: `POST /api/submissions/{id}/review` on `next start` (with `--with-web`).
- Publication: `publishApprovedSubmission` with a recording stub client (the `arcgis` parameter the orchestrator accepts). `fetch` to any non-loopback host fails the step. The deployed publisher is not registered in the emulator (`publisherConfigured` is false there), so approval alone never publishes.
- Phones (step 7): the documents the iOS app writes (`saveFieldDraft` and the final `sync()` batch, the same shapes as `tests/phone-writes/phone_paths.test.mjs`) and draft photos under the Storage path the rules expect, sent through the Firebase client SDK signed in to the Auth emulator with each account's own ID token. Each phone is its own client app instance, so "phone A" and "phone B" are two devices for one collector. This replays the apps' writes against the deployed rules; it does not run Swift or Kotlin code.
- Account deletion: `deleteMyAccount` over the callable protocol on the Functions emulator, with the Storage emulator as the default bucket.
- Dashboard: demo mode through `MockDashboardDataSource`; the rehearsed record through the production `ArcgisDashboardDataSource` reading fake anonymous views that expose only `public: true` fields from `config/arcgis_publication_schema.json`.

## Results, 2026-12-18 (merged base)

Code at `claude/journey-rehearsal` 5e5a825, which merges base be9199a (chatgpt/workspace-release-hardening). Local Linux, Node 24.24.0, firebase-tools 15.37.0, Java 21, fresh `next build` of `web/`. Review via the Next.js route. Rows 1.1 and 1.2 were not re-run and are carried over from the previous run.

| Step | Check | Result | Evidence |
| --- | --- | --- | --- |
| 1.1 | iOS: offline field collection, then sync | BLOCKED | No Xcode here. CI job "iOS native" (mobile-ci.yml) runs only the unit scheme `PAWatershedWatch` (PAWatershedWatchTests). Offline and sync logic is covered at unit level only, for example `testRemoteListenerDoesNotMaskPendingCorrectionSyncState`, `testFieldDraftCloudSyncStopsOnceItsRevisionIsQueuedForSubmission`, `testFieldAndLabDraftPersistsSameIdentityAndNeverSubmitsPendingWork` in ModelTests.swift. The end-to-end `WorkflowUITests` (first run to submission, web lab hand-off, draft survives relaunch) run only from `scripts/dev.sh ios-ui` on a Mac, not in CI. Last completed CI run 50177327349: both iOS native jobs passed (unit tests and unsigned archive). |
| 1.2 | Android: offline field collection, then sync | BLOCKED | No /dev/kvm in this environment, so no Android emulator can boot. `IsolatedCollectionDeviceTest.registrationOfflineDraftSubmissionAndValidation` covers registration, offline draft, submission and validation against the emulators, but it is opt-in (`-e isolatedCollection true`). android-deferred.yml runs `connectedDebugAndroidTest` without that argument, so CI skips it; CI covers Room persistence (`LocalDataInstrumentedTest`) and unit tests only. |
| --- | --- | --- | --- |
| 2.1 | Emulator-only safety guard (demo project, loopback hosts, no credentials) | PASS | project=demo-watershed-rehearsal; firestore=127.0.0.1:8080; auth=127.0.0.1:9099; functions=127.0.0.1:5001; storage=127.0.0.1:9199 |
| 2.2 | Seed invented accounts and site in the emulators | PASS | 6 accounts, 1 site |
| 3.1 | Field collector saves a draft through the Collector callable (HTTP, Functions emulator) | PASS | submission d9a27c94... status=DRAFT |
| 3.2 | Volunteer without lab access is refused | PASS | PERMISSION_DENIED The Collector is for lab members. Ask an administrator for lab access. |
| 3.3 | Submit is blocked while lab work is pending | PASS | INVALID_ARGUMENT Resolve the pending laboratory work before submission. |
| 3.4 | Collector clients cannot write review state directly (Firestore rules, REST as the field user) | PASS | HTTP 403, status still DRAFT |
| 3.5 | Spreadsheet reads many visits in one call; one version serves both screens | PASS | rows[0].PH=7.1, missing row reported, versions match |
| 3.6 | Lab spreadsheet edit: review-state field is refused | PASS | INVALID_ARGUMENT Unsupported fields. Reload the page and try again. |
| 3.7 | Supervisor edits a value in the sheet and becomes a science editor | PASS | science_editors includes reviewer A; desktop_revision_id set |
| 3.8 | Lab completes lab results (nitrate, sediment with analysis time and method) | PASS | saved; before-image in draftHistory; sediment 0 kept |
| 3.9 | Stale spreadsheet save is refused (another device changed the visit) | PASS | ABORTED This visit changed on another device. Reload it before saving. |
| 3.10 | Spreadsheet export builds an Excel workbook on the server | PASS | 7740 byte .xlsx |
| 3.11 | Lab submits; status SUBMITTED | PASS | revision 1 80e837e2... |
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
| 6.4 | Rehearsed reading loads through the production adapter from public-only views | PASS | site RHCDA2; latest pH 7.2 (approved revision 2, not 7.1) |
| 6.5 | Rehearsed reading appears in the site chart series, zero kept | PASS | pH series [7.2]; sediment series [0] |
| 6.6 | Rehearsed reading in the CSV download | PASS | RHCDA2,Rehearsal public site,pH,2026-12-15,7.2,pH |
| 7.1 | Phone app (client SDK, Auth emulator ID token) saves field drafts and photos under the rules | PASS | 2 phone drafts (one edited after saving); 2 photos in the Storage emulator; no web_owned marker yet |
| 7.2 | Lab desk edit marks the phone visit web_owned; the phone can no longer write it | PASS | web_owned=true, lab in science_editors; phone draft write: PERMISSION_DENIED; photo: Storage 403; lab value 38 kept |
| 7.3 | Phone submits a visit; validation sends it to review; reviewer B returns it (returned_at set) | PASS | SUBMITTED -> PENDING_REVIEW (trigger) -> NEEDS_CORRECTION; returned_at set |
| 7.4 | Phone A and a second phone each start a correction draft (revision 2); both are accepted | PASS | two open revision 2 drafts on the server (phone A, then phone B); revision 1 unchanged |
| 7.5 | Lab opens the newest correction draft; a lab save marks the older one superseded and keeps it | PASS | lab opened phone B draft (pH 7.4); phone A draft superseded_by phone B, kept; late edit: PERMISSION_DENIED; submit of older: PERMISSION_DENIED |
| 7.6 | Lab submits revision 2; the desktop lock clears but web_owned stays, so a returned visit stays desk-only | PASS | RESUBMITTED -> PENDING_REVIEW; lock cleared, web_owned=true; returned again, phone revision 3: PERMISSION_DENIED; lab still opens it |
| 7.7 | A paused account is refused by the Collector and the phone rules, and still reads its own draft | PASS | Collector: PERMISSION_DENIED; phone edit, new visit, photo refused; own draft still readable |
| 7.8 | Account deletion removes only the personal phone draft and its photo; shared lab work and science stay | PASS | 1 personal draft and its photo deleted; 3 visits kept with "Former volunteer"; journey visit PUBLISHED, measurements unchanged; Auth account and profile gone |

Steps 2 to 7 were also run without `--with-web` (review through the domain module) on the same commit: 39 of 39 PASS, exit 0. Both modes exited 0.

What changed in the rehearsal for the merged base. No existing assertion was relaxed or removed. The new product rules are rehearsed in step 7: the server-owned `web_owned` marker, paused profiles in the rules and the Collector, correction drafts from more than one phone with `superseded_by`, `returned_at` on a return, and account deletion that keeps shared lab work. The publisher's new independent-reviewer check runs in 5.1 to 5.4 unchanged, because the rehearsed approval already comes from Reviewer B, who neither collected nor edited the visit. 2.2 now seeds a sixth account (the paused lab member).

Mutation checks on this commit, each restored afterwards:

- Science editor rule disabled in `web/lib/reviewSubmission.mjs` (earlier run): 4.2 failed and the journey after it was BLOCKED.
- `notPaused()` in `firebase/firestore.rules` made to return true, and `personalPhoneDraft` in `profile/account_deletion.mjs` made to treat every draft as personal: 7.7 failed ("expected a rejection, the call succeeded") and 7.8 failed (2 drafts deleted, the lab's shared draft among them). 31 of 33 journey steps passed.
- `openDrafts` in `profile/collector.mjs` sorted oldest first: 7.5 failed (the lab opened phone A's older draft), 7.6 and 7.8 BLOCKED.

## Notes from the run

- Rules finding (not changed here): `validOptionalTemperature` in `firebase/firestore.rules` computes `c * 9 / 5 + 32`. When `temp_c` arrives as an integer, the division appears to be integer division (12 * 9 / 5 gives 21): through the JavaScript SDK, 12 C with 53.6 F was refused, while 20 C with 68 F and 12.5 C with 54.5 F were accepted. The iOS and Android apps send doubles, so they are not affected; a JavaScript client sending a whole number would be. Step 7 uses 12.5 C. Whether to change the rule (for example `c * 9.0 / 5.0`) is for the rules owner.
- Running `run.sh` without `--with-web` used to exit 1 even when every step passed: the `EXIT` trap ended with a failed `[[ -n "$server_pid" ]]` test, and bash returned that status. The trap now uses `if`.
- The Firestore trigger for validation only registers when no HTTPS proxy is set for firebase-tools: in this sandbox the CLI sent its loopback `POST /emulator/v1/.../eventarcTrigger` through the proxy and got `request blocked`, so `validateSubmittedObservation` was never registered. `run.sh` unsets proxy variables for that reason. GitHub runners have no proxy.
- The publisher has no built-in dry-run or test endpoint mode. The stub injection is the isolated mode. A deployed test publisher would need a separate ArcGIS Online organization or test FeatureServer, its own OAuth client, `ENABLE_ARCGIS_PUBLICATION_FUNCTION=true` only in a demo or test Firebase project, and the provisioning script run against that test service. None of that exists or was created here.
- Dashboard screenshots are not possible locally (no browser). The visual-qa (demo) job in public-dashboard-visual-qa.yml covers the rendered demo page on pull requests that change `public-dashboard/`.
- The quality score is stored unrounded (for example 90.94444444444444). Not a defect for the rehearsal; noted for display code.

## What is not rehearsed

- Native phone code and the offline queue (step 1, above). Step 7 replays the phones' Firestore and Storage writes through the JavaScript SDK, not the Swift or Kotlin apps.
- The Chrome collector UI itself (`scripts/verify_collector.sh`, CI job "Collector and independent review in Chrome").
- Real ArcGIS hosted views and their sharing (needs the human-approved publication gate).

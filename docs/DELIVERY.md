# Collector delivery record

This is the active handoff. Read [engineering instructions](../AGENTS.md) before editing. Keep dated evidence here and operating instructions in [the runbook](RUNBOOK.md). Never include private workbook cells, people, access lists, credentials or raw logs here.

## December 14, 2026 • baseline

- GitHub renamed the repository. Both origins returned the same head, `88cc768`. The primary checkout was on a November integration branch with a narrow fetch refspec. A separate deployment checkout had local environment changes and a missing dependency link. Preserved those, IDE edits, font line endings, stashes and all existing checkouts. Reviewed and merged [#81](https://github.com/UnbrokenMango21/watershed-watch/pull/81) after 16 successful checks. Base for this work is `893458c`.
- Checked all three local Claude project directories for relevant JSONL and memory. The matching project recorded login only. No separate current transcript or handoff text was available. Recovered context from the prior delivery, research notes, saved engineering status, agent ledger, worktrees, commits, issues and pull requests. [#67](https://github.com/UnbrokenMango21/watershed-watch/pull/67) closed unmerged. GPS work landed separately in #80. Compare the older offline, location and acknowledgement fixes.
- Live readback confirmed both App Hosting surfaces, 12 active functions, matching Firestore rules, deletion protection and weekly backups including a ready December 13 snapshot. No restore drill demonstrated. Public monitor passed the exact allowlists and returned 5 sites, 103 observations, 968 measurements and 5 latest rows. Browser check reached the map and sign-in. The prior delivery's empty-state report is historical.
- Mobile apps already synchronize **saved field collections** using the same submission and revision IDs. Local autosave alone stays on the phone. The web observations route only displayed status and messages. Reuse the private web deployment, account gates and collection contract. Prefer a verified path there while a separate collector hostname lacks DNS and Auth configuration.
- The newer combined format adds sediment in mg/L and a metadata sheet. Use it for reconciliation. The older sheet is a format reference. Dates have day precision. Do not infer analysis times, replace blanks with zero, infer nutrient basis, or treat spreadsheet approval as a QC decision. Hold uncertain sites, duplicate keys and questionable readings for people. Record reconciliation details only in private evidence.

## Execution sequence

1. Reconcile research files against live data read-only. Preserve discrepancies privately.
2. Extend server authoring and import with lab access, stale-write checks, immutable revisions, validation and reviewer separation. Exercise native drafts, unauthorized access and concurrent edits on emulators.
3. Build the desktop collector and mobile handoff. Test live updates, delayed chemistry, discharge, sediment, spreadsheet comparison, keyboard use and responsive layouts.
4. Test QC and approved publication with isolated fixtures. Recheck the public map, charts, exports and privacy gates.
5. Publish through review and targeted deployment. Compare deployed services, record exact results, refresh diagrams and package handoffs.

## Decisions

- A collector account does not by itself grant access to other collectors' science. Maintain an explicit server-owned lab permission independent of reviewer membership.
- Saving a draft never advances an observation to review. Preserve immutable versions and require a different person to approve edited work.
- Avoid a whole-project deployment from an old checkout. The committed publisher switch defaults off but the live publisher exists. Preserve it and its secret bindings.

## Backend integration

- Added the collector callable with active profile checks, separate lab grants, transaction versions derived from parent, revision and measurement update times, and a desktop draft marker to fence stale phone writes. Author and editor IDs exclude self-review. Explicit submission is an update to the existing parent so the existing validation trigger runs.
- Added sediment to the generic measurement path without widening public views. Keep each approved revision immutable in ArcGIS. Approved corrections have an opaque visit prefix. Latest conditions, charts and exports count the current approval once. Deployment order matters. Update the public reader and publisher before allowing corrections.
- Read-only private comparison matched every published visit by site and date, including changed historical values. No research writes or administrative grants. New import mode re-parses selected rows into private drafts, holds duplicates and preserves source metadata. Missing lab times stay unresolved.
- Local baseline passed 119 contracts, 27 publication tests and 2 provisioning tests. Existing emulator suites passed 58 Firestore, 6 Storage, 7 validation, 18 review, 1 trigger and 30 profile tests. The first expanded run found two installed Firestore SDK copies in the test harness. Moving the collector tests to the root SDK fixed the GeoPoint mismatch. Rerun passed 21 review and 59 rules tests including conflict, authorization, review and simulated publication.

## Browser integration checkpoint

- Built the shared private sign-in, observation list, keyboard-friendly field and lab editor, velocity-area discharge calculation, correction comparisons, import preview and administrator-controlled lab access. The same mobile record opened in two browser sessions. Both saw the saved lab values including zero sediment.
- In the local demo project Chrome exercised submission through the deployed-code validation trigger, an independent QC correction request, a second scientific revision and approval. The publisher was disabled in this browser session. The separate integration test used a simulated publication sink. No research data was written.
- Private, read-only workbook previews used a local index of existing site and date keys. Both workbook shapes were accepted, all rows were accounted for and no drafts were created. Reporting basis in this simulation was a test input and remains subject to lab confirmation.
- Accessibility checks identified a contrast issue on hovered drafts, two small action targets and a keyboard-inaccessible reviewer table. Updated the colors, touch targets and table regions. The next check includes bulk actions and both color schemes.

## Desktop acceptance • December 14

- Shared day checks cover desktop entry, pending corrections and both workbook flows. The portal stages up to 20 selected rows, previews collisions, preserves blanks and shows the source units. Bulk operations display each outcome and check versions before each update. The lab can fill missing times without changing previously recorded ones. The private draft recovery snapshot omits the collector name and organization.
- Local tests passed 123 contracts, 28 publication checks and 2 provisioning checks. Emulator passes covered 59 Firestore, 6 Storage, 7 validation, 23 review and collector workflow, 1 trigger and 30 profile checks. A simulated publication sink exercised a second approval, a later correction and immutable revision history.
- With Node 24, Java 21+ and Chrome, run `npm ci` at the root, in `web` and in `tests/collector`. Run `bash scripts/verify_collector.sh` with ports 3100, 5001, 8080 and 9099 free. The script rebuilds the private app for the disposable demo project, clears that demo's loopback documents and checks both browsers against the local triggers. Never deploy the emulator build. Set `COLLECTOR_CAPTURE_DIR` outside the repository to keep screenshots.
- Reran the Chrome and axe checks after visual refinement. Covered narrow and wide layouts, light and dark themes, mobile-shaped drafts, two open sessions, validation and QC decisions, source comparisons, lab time updates and membership removal. Both private workbooks also passed preview-only accounting in a separate local check without creating drafts. No approvals were inferred from a spreadsheet.

## Public reader and release preflight • December 14

- Checked immutable family keys against all 103 approved visits with read-only calls. Every existing key matched its published revision. The public adapter uses the latest approved member of each family before filtering dates. Sediment uses its own approved measurement and stays absent from comparisons without values.
- Passed 18 public adapter tests and the production-data build. Local Chrome against approved views passed the map and layer controls, all-site and individual site charts, tables and both CSV paths at 390, 1280 and 1600 pixels. Fixed focus for scrollable regions, enabled the existing system palette and checked chart caption fit at eight desktop sizes. No automated axe findings on the checked states.
- Repeat with a production-data server on port 3200 or set `WW_PUBLIC_VERIFY=https://watershedwatch.app` after deployment. Use `WW_AXE=1 WW_EXTENDED=1 node tests/collector/public-browser.cjs`. Set `WW_PUBLIC_OUTPUT` outside Git for captures.
- Current traffic on both backends came from source archives, with legacy rollout branches unrelated to main. The six private web SDK settings come from App Hosting backend overrides and match its registered web app. Confirmed the deployment-only publisher switch matched the active service, including both secret bindings. Use scoped deployments and read back traffic after rollout.

## Mobile handoff and release • December 14 evening, Eastern time

- Merged [PR 82](https://github.com/UnbrokenMango21/watershed-watch/pull/82) at `deca6fc` after all 16 checks passed. Verified the source tree matched the staged release `d15bcdd`. Rolled out the public application first. Production returned 200 for the home page and dashboard and 307 for the Collector shortcut.
- Recovered Android work from the closed PR 67 in `aacd38e`, retaining the newer nearest-site handling. Kept the existing signing and release paths. Apple reported 1.0.0 build 20 in beta testing and no previous upload of build 21. Prepared Android 1.0.2 (10002).
- The mobile save now commits the visit, active revision and its readings together. Rules use the post-write document for an atomic new field draft. Collectors cannot edit a draft already taken over on desktop or write server-controlled fields. The emulator passed all 62 Firestore cases, including rollback and stale saves.
- Both apps expose a link and share action after the server acknowledges the field save. A desktop edit makes the phone copy read-only. A completed web visit uses the server status instead of the previous empty local-submission message.
- Android passed debug compilation, unit tests, lint and the isolated correction test. Verified a new visit on a dedicated virtual device, opening in Chrome as a different lab member, retaining readings, adding calculated discharge and sediment, submitting for validation, independent review, then publication into a memory-only sink. One ID, one revision, original collector retained. The virtual device showed Published even after relaunch.
- Across two iPhone simulator runs the five baseline UI journeys passed. Scoped the QC test to its own collector to avoid taking a different fixture at the same station. Supplied fresh simulated GPS fixes throughout the large-text run. No test users, lab values or publication writes were sent to production.
- Verified the iPhone simulator through the same browser path, including independent QC and the in-memory publisher. The published status survived a cold launch. The updated Android archive also showed the held web visit. All 15 Android instrumentation tests passed on a dedicated AVD. These are virtual devices.
- Production Chrome and axe passed 40 public-page checks with the approved feed. Deployed the validation and publication triggers, workbook import and new workspace callable from the merged tree. Readback found 13 active functions, two existing publisher secret bindings, matching Firestore rules and an unchanged 103 published visits. Signed-out workspace config returned 401. Account grants were left unchanged.
- Local builds now refuse to register the live ArcGIS publisher when running with Functions or Firestore emulators. Regression checks cover enabled settings in both emulator environments.

### Repeat the device handoff

Use the checkout prerequisites and browser dependencies above. Keep local publication disabled. Use disposable simulator data. The guard in the test driver requires loopback Auth, Firestore, Functions and a local-only web SDK identity.

- On macOS run `bash scripts/dev.sh ios-handoff`. This resets only the named PWW UI simulator app, starts the emulators, stages two test stations and drives the signed-in lab and independent reviewer through Chrome. Set `WW_MOBILE_EVIDENCE` to a private directory for browser captures. Use `bash scripts/dev.sh ios-ui` for the other five paths.
- For Android use a dedicated debug AVD. Follow the port reversal and flag instructions in `FirebaseEmulators.kt`. Run the instrumentation suite with `-e isolatedCollection true` and a fresh simulated location. For manual UI verification, use a fresh emulator session and the environment defined in `scripts/ios_ui_journey.sh`, with GCLOUD_PROJECT set to the native project and an ephemeral WW_MOBILE_TEST_PASSWORD. Run `node tests/collector/native-journey.cjs prepare`, then `node tests/collector/native-journey.cjs android --wait` alongside a local web server on 3109. Sign in as `journey-field@emulator.invalid` on the debug AVD. Choose Alder Brook, complete visual observations, enter 11.4 °C and pH 7.15, set lab pending and save the field collection. The driver checks the owner, original revision, lab result, reviewer and isolated publication. Verify Published also appears after restarting the app.
- Never run a native journey against a real field account. The lab and reviewer identities are emulator-only. The mock publisher never contacts the ArcGIS write endpoint.
- Ran the new iOS handoff command from a clean installation. The first-run location dialog could move a sorted site row during UI automation. Pre-granted location only on the named test simulator, searched by station and asserted the station on Visit Details. The fresh dark-mode run passed through Chrome and back to the iOS archive after restart.

## December 15 • field release and production readback

- [#83](https://github.com/UnbrokenMango21/watershed-watch/pull/83) merged as `3d0fde3` after 14 successful checks. Deployed the reviewed Firestore rules alone and compared the active ruleset with the release file. They matched. Both App Hosting backends were serving their December 15 first builds at 100%.
- Production review found the collector route, read-only published revisions, review history, spreadsheet entry and lab administration using an existing authorized session. An unauthenticated workspace request returned 401. The dedicated collector hostname requires DNS ownership verification. Use [the working collector](https://review.watershedwatch.app/collect) until the redirect resolves and TLS checks pass.
- Started [TestFlight build 21](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49593492506) from the exact merge. Android 1.0.2 (10002) assembled and bundled with release minification. Confirmed target SDK 37, release-only Firebase configuration, non-debuggable manifest and unsigned bundle. Google Play upload signing requires the existing key holder.
- Improved visit links, return focus, narrow filters, summary details, and keyboard access to reviewer navigation. Added a separate non-writing Chrome check for live redirects, signed-out pages, headers, accessibility and accidental local dependencies. The extra 320 px review pass exposed a minimum-width grid and a one-line panel annotation. Allowed both to wrap within the record.
- The first local reviewer rerun used a web server without its Auth emulator variable and returned 401. With both emulator hosts exported to the server and test driver, approval and real workbook previews passed. Do not turn off token verification to resolve this error.
- The refined build passed all 29 captured Chrome states with axe checks. Covered keyboard entry and exit, all menu sizes, expanded provenance, reviewer decisions, shared access revocation, bulk draft changes and workbook comparison. The signed-out eight-page and viewport checks passed against the first live release. The anonymous monitor passed all four pages and all four view contracts.

## December 15 • release checks

- The release access check now shares the review API decision. Added negative tests for a changed role, missing membership version and stale version. All three preflight cases passed locally and enabled reviewer claims matched live profiles. No memberships were assigned.
- The read-only site audit found five selectable stations and nineteen inactive records. Its proposed change list was empty. The default queue excluded every pending review on retired fixtures. All 103 published visits were at active sites. No production observations were submitted for a demonstration.
- Readback found all four tracked composite indexes ready and a ready December 13 Firestore snapshot. Recovery remains open until a controlled restore and data checks succeed. The Storage emulator checks cover the deferred media contract. No default Firebase Storage bucket was found.
- The iOS archive on ephemeral CI hit Apple's development certificate limit after passing the unit suite. No upload or certificate revocation. [#85](https://github.com/UnbrokenMango21/watershed-watch/pull/85) requests managed signing at distribution export and verifies the actual IPA before upload. The local archive and five identity checks passed.
- A station search on the public release reset the map and briefly showed a slow-loading warning. [#86](https://github.com/UnbrokenMango21/watershed-watch/pull/86) filters the existing site layer. All five markers cleared the controls at six desktop sizes. An intermediate phone run logged two client exceptions. Five rapid-search runs, 40 final Chrome and axe states and an extra 320 px run passed. Kept stack capture for any recurrence.

## December 15 • serving release

- [#84](https://github.com/UnbrokenMango21/watershed-watch/pull/84), [#85](https://github.com/UnbrokenMango21/watershed-watch/pull/85) and [#86](https://github.com/UnbrokenMango21/watershed-watch/pull/86) merged. [Main CI](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49603051701), [CodeQL](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49603051640) and [dashboard checks](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49602951023) passed. The conditional deployment jobs skipped. Traffic still pointed to the earlier builds.
- Deployed the two reviewed App Hosting roots separately from clean archives of `5108833`. At 22:05 UTC both were ready with 100% of traffic on `build-2026-12-15-002`. Firestore matched the repository, all four tracked indexes were ready and all 13 functions were active. The enabled production publisher retained both secret bindings. No grant or measurement changes.
- The live monitor passed all four page requests and four exact view checks. Anonymous reads returned five sites, 103 approved observations, 968 measurements and five latest rows. Production Chrome passed 40 public states with automated accessibility checks. Search retained the map at all three viewport settings. Sample exports produced 21 and 94 data rows under the tested selections.
- Eight live signed-out states passed at 320, 390, 1024 and 1440 px including headers, keyboard checks and the public collector redirect. The existing authorized browser session loaded the 103 published visits. Checked locked science, summary, revision history, focus restoration, workbook picker and lab controls. No uploads, tests of real edits or reviewer decisions in production. The two-person exercise remains isolated evidence.
- The dedicated collector host still lacks an authoritative DNS answer. Its staged redirect points to the working private path. Keep DNS verification records outside Git. The public website creative review is a separate local proposal and made no changes to serving code.

## December 15 • handover

- The reviewer preflight now follows the live API for changed roles and membership versions. The approved read-only check passed. Rebuilt the architecture, lifecycle and people figures using the shared logo and tokens. Inspected the rendered output, checked text bounds and added a regression test for drift.
- The updated local contract command passed 125 checks with four emulator-dependent cases skipped in that command. Separate emulator coverage is recorded above. Checked all 224 relative references in the updated Markdown files, including the new screenshot gallery. Private membership, workbook and DNS material remains outside Git.

## December 16 release handover

- [#87](https://github.com/UnbrokenMango21/watershed-watch/pull/87) and [#88](https://github.com/UnbrokenMango21/watershed-watch/pull/88) each passed 12 pull request checks. The first reconciled the runbook, application figures and reviewer preflight. The second restored visible measurement notes and field exceptions at phone widths. It marks a shortened alternate temperature with ≈ and exposes the full conversion on demand. The stored science, CSV, submitted revision, decision and publisher are unchanged.
- The isolated review exercise passed 10 formatting and export checks and 32 Chrome states with automated accessibility checks. It covered keyboard disclosure, a 320 px review, returning a visit and checking the next revision. The December 15 iPhone simulator handoff passed again with the updated reviewer using a separate account and a publisher confined to memory. See the [new captures](figures/README.md#independent-review).
- [1.0.0 (21) signed and uploaded](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49657793224) from `5108833` using existing distribution signing at export. No new encryption implementation or dependencies since build 20. [The established setting carried forward](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49662923298). [Apple status](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49728155473) confirmed a valid internal beta, ready for external beta submission. No certificate revocation, changes to tester membership or App Store launch.
- The Android 1.0.2 (10002) release bundle passed its checksum and package checks on December 16. It remains unsigned. Use the registered upload key and internal track after checking the version code. Neither testing build has physical-device acceptance recorded.
- [The deployment job](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49728217094) skipped. A targeted Firebase CLI release used the clean `web` archive at `907ace9`. The public site received no change. At 05:46 UTC Firebase reported 100% of private traffic on `build-2026-12-16-001`, with the new small-screen note styles present in the served CSS. The public build `build-2026-12-15-002` from `5108833` retained 100%.
- Eight signed-out production checks passed again across four widths. All four web entry points returned HTTP 200 and the public field checks matched five sites, 103 visits, 968 measurements and five latest rows. Firestore rules matched, all four required indexes were ready and all 13 functions were active. This check involved no new researchers, writes, approvals or live publications.
- Keep using the working [collector address](https://review.watershedwatch.app/collect). The separate shortcut still requires DNS ownership verification. The [release status](ROADMAP.md) names remaining decisions. The [public repository preview](figures/social-preview.png) uses the approved dashboard. The creative review remains local.

## December 16 meeting handover

- [#89](https://github.com/UnbrokenMango21/watershed-watch/pull/89) merged as `b185ef3` after its code scanning checks passed. It changed documentation and screenshots only. No deployment followed. The serving versions recorded above did not change.
- A separate read at 06:27 UTC used no credentials. `scripts/ops/public_monitor.mjs` passed all four exact field checks and all four entry points. The anonymous views returned five sites, 103 visits, 968 measurements and five latest rows. Ten public pages, the collector and the review sign-in returned HTTP 200. The dashboard map, chart and latest readings loaded in Chrome without page errors.
- The local website review is complete. It combines the three earlier studies in one working page that uses approved readings, with notes on the live site. Automated accessibility checks found no violations at 1440, 1024, 390 and 320 px. It remains a proposal. The live site is unchanged.
- Small website corrections to include with the next approved public release. Correct the heading order on How It Works, replace the blurred reviewer row with a crop, give the readings area a useful message without JavaScript, and shorten the first image load on slow phones.
- The private handover has one starting page for the meeting and a list of decisions for the lab. No record, role, rule, signing key or tester group changed. Signed-in pages, physical phones and a new production publication were outside this check.

## December 16 home page

- Implemented the approved home page in `public-dashboard/` on `claude/home-page`, based on `9e403c3`. It replaces the latest reading cards. The header, footer, dashboard and other routes keep their design. Nothing was deployed by this change.
- Flow at Site 1 and the Sites 3 and 4 temperatures load from the anonymous public views through the dashboard adapter. Headline values, dates and counts are calculated from those rows. A named constant leaves one date out of the comparison. No record changed.
- How It Works now steps from h1 to h2. A solid block replaces the blurred reviewer row in its screenshot.
- Checks on Node 24: 24 unit tests, typecheck and production build. Chrome with live public data at 320, 390, 768, 1024, 1440 and 1920 px in light and dark found no horizontal overflow, no axe violations and no layout shift when data arrived. Keyboard, mouse and emulated touch on the visit slider, the guessing steps, blocked data with retry, empty views and JavaScript off passed. Safari and physical phones were outside this check.
- [#91](https://github.com/UnbrokenMango21/watershed-watch/pull/91) merged as `3337c5e` after all nine checks passed. The owner's publishing command deployed only the `public-dashboard-dev` backend from that commit between 09:20 and 09:25 UTC. It did not touch the collector, functions, rules or records.
- After release, `scripts/ops/public_monitor.mjs` passed all four exact field checks and four entry points. Ten public pages returned HTTP 200. The home page loaded its readings in Chrome at 1440, 1024, 820 and 393 px with no overflow, axe violations or console errors.
- `collect.watershedwatch.app` answers over HTTPS and redirects to the private collector.
- Roll back by reverting #91 on `main` and advancing `release/website` to the revert, or by returning App Hosting traffic to `build-2026-12-15-002`.
- Firebase traffic was not read back separately. Safari, physical phones and signed-in pages were outside this check.

## December 18 • night run summary

- Full status, merge order, open decisions and what was not verified: [claude/STATE.md](../claude/STATE.md). Production steps with change, check and rollback: `docs/RELEASE_RUNBOOK.md` on branch `claude/release-runbook`.
- Draft PRs from tonight: #98 journey rehearsal (39 of 39 PASS on emulators), #99 backup drill (16 of 16), #100 iOS offline parity, #101 Android sync follow-ups, plus charts and downloads on #96. All green in CI. No device runs.
- The temperature rules used integer division, so a whole-number value such as 12 C with 53.6 F was refused. The rules now multiply by 1.8. A new rules test failed on the old rules and passes now (63 of 63).
- Workspace copy and accessibility: one set of role names, plain errors, shape plus colour for changed and conflict cells, labelled dialogs, table scopes, 4.5:1 text contrast. `npm run check:ui` in the QC web CI job guards dashes, labels, scopes and contrast.

## December 18 • account emails

- Web, branch `chatgpt/workspace-release-hardening`: a new account whose first verification email fails now opens the verify step with "Your account was created, but the verification email did not send." and a primary Send the link again button. Only a failure to create the account is reported as a failed sign-up (`web/lib/signup.mjs`).
- `/auth/action` inspects the code on load with the non-consuming `checkActionCode` and applies it only when the person presses Verify email, Confirm new email or Restore email. A code whose operation does not match the link mode is refused. Password reset still uses `verifyPasswordResetCode` on load and changes the password only on submit.
- Fixed a web gate bug found by the new browser check: after the email was verified the page stayed on Connecting to your account until reloaded, because the default profile listener never delivers the server's confirmation of a cached missing profile. It now listens with metadata changes. Reproduced with the Firestore emulator before the fix.
- iPhone: `createAccount` returns whether the first email was sent. Home shows the same message with Send Verification Email beside it, then a sent confirmation. Android already reported this case and was not changed.
- Evidence: node unit tests (`tests/identity/account_email.test.mjs`), web typecheck and emulator build, `npm run test:contracts`, `npm run test:collector` on the Firestore and Auth emulators, the Chrome job (loading a verify link twice leaves the account unverified and the code unused; the button verifies it; the reused link reads as expired), and the iOS model test on Xcode 26.6 and 27.0 in CI. No device test, no live project, no deployment. The Firebase action URL setting for the live project was not read or changed.

## December 18 • security review fixes

- Branch `chatgpt/workspace-release-hardening`. The independent review tests from `claude/review-security` now live in `tests/review/security_*.test.mjs` and assert the fixed behaviour. CI runs them in the backend job (rules with the Storage emulator, then the server paths with Auth).
- Account deletion deletes only a purely personal phone draft: never saved on the web, not imported, no other editor. Any other draft of the person is kept with attribution redacted and an audit entry, like submitted science. **Owner decision:** keep and redact (current default) or reassign such drafts to a lab owner.
- The desk sets a server-owned `web_owned` marker on every visit it creates or saves. The rules treat `web_owned`, `science_editors` or a desktop lock as desk-owned, so after the desk submits and a reviewer returns the visit, the phone can no longer start or resubmit N+1. Storage applies the same check. Phone-only visits are unchanged; both native apps already hand web-submitted visits to the web.
- A paused profile (`active: false`) can no longer create, change or submit a visit or its files. **Owner decision:** whether an account without a profile or with an unverified email may keep recording from the phone. It still can.
- Correction drafts: see the round-2 entry below. The one-N+1 fence described here was replaced. Revision 1 must still be the parent's current revision.
- Concurrent level changes are fenced on role and access version in the final transaction. The losing call fails instead of reporting success.
- The publisher refuses an approval with no reviewer, or whose reviewer collected or edited the visit, before any ArcGIS write (`PUBLISH_FAILED`, `PUBLICATION_NOT_ELIGIBLE`).
- Lab members now read attachment records and files, matching revisions and measurements, read only. `/import` uses the shared review area gate. The protected administrator address moved out of `profile/access.mjs` into the optional `PROTECTED_ADMIN_EMAILS` functions setting.
- An invitation left APPLYING for 10 minutes can be marked failed on the People page. That changes no access. The administrator then checks the role and dismisses it.

## December 18 • round-2 review fixes

- Branch `chatgpt/workspace-release-hardening`. The round-2 review tests from `claude/review-round2` now live in `tests/phone-writes/` and `tests/account-deletion/`. CI runs them as `npm run test:phone-writes` and `npm run test:account-deletion` in the backend job.
- The one-N+1 fence locked a volunteer out of a returned visit once a correction draft was on the server: both apps mint a new revision id after a reinstall, on a second phone, or after iOS New observation drops the local draft. The rules now let the collector start a new N+1 draft beside their own (the visit is not desk-owned, so every N+1 draft on it is theirs). The phone apps were not changed.
- Two drafts no longer stop the lab. The collector callables (sheet rows, open, save) pick the newest open N+1 draft by creation time, then by id. A lab save marks the other open drafts `superseded_by` the draft it works in. They are kept unchanged, never deleted. Revision N and submitted revisions are not touched.
- A revision is submitted only in the batch that points the parent at it, or while the parent still waits for exactly that revision number (older two-step builds). An older draft can no longer become a second submitted revision N+1.
- Account deletion now also redacts the person's name in draft before-images of submitted visits, in messages they sent on other people's visits (collection-group query on `sender_uid`, also `internalNotes`) and in their site coordinate proposals, and deletes Storage files of a deleted personal draft. The collection-group query needs the `sender_uid` field overrides in `firebase/firestore.indexes.json`; they are not deployed.
- Real people's email addresses were removed from the current tree. The identity scripts read the designated accounts from `PROTECTED_ADMIN_EMAILS` and `PROTECTED_REVIEWER_EMAILS`. Git history still holds the addresses.
- The stuck-invitation test now checks the audit entry and that claims, profile and level are unchanged.

## December 18 • data-integrity review fixes

- Branch `chatgpt/workspace-release-hardening`. The independent data review tests from `claude/review-data` now live in `tests/data-integrity/` and assert the fixed behaviour. CI runs them as `npm run test:data-integrity` in the backend job.
- Workbook import reads a formula's saved 0 (ExcelJS drops it from `cell.value`). A filled-down formula with no saved result is refused instead of read as blank.
- A new sheet row with a field reading and no field method saves. The reading's method is null instead of undefined.
- The sheet keeps the newer version when its own save echo arrives first, and a change from elsewhere clears undo only for that visit.
- One reading of result marks for the sheet, both imports and companion sheets (`workbook/qualifier.mjs`, copied to `web/lib`). Marks are kept as written and never become a number. Companion sheets read ISO text dates and report cells they cannot read. The reviewer import refuses a value that a companion sheet marks below detection, like the Collector import. No stored value or decision was changed.
- Sheet: a bare number under a heading in another unit than the saved result is refused; NA or a dash over a saved result is refused; 13:30 AM is refused; workbook results keep a reading's stage, instrument, exception and notes. Exports put the time in its own column (empty for day-only visits) and round converted temperatures to the places entered plus one.
- **Lab decisions, not made:** what ND means, a numeric rule for below-detection results, and entry of a 01:30 visit on the fall-back night (still refused).

## December 25 • integrated release candidate

- Local branch `integration/rc-2026-12-25` from `main` `6a1917a`, merging #94 `21d7825` (contains #93 `f93d2fd`), #101 `dcb71de` and #96 `4c99809` with no conflicts. Tested code `06465a5`. Not pushed, merged or deployed. [Full report](RELEASE_CANDIDATE_2026-12-25.md).
- Fixed: monitor and post-deploy checks that expected the old sign-in page, a rehearsal step that tested a deleted CSV format, email addresses left in invitations after account deletion, and a deploy workflow that could start on merge. The runbook now lists the index, both rules files and every changed function.
- Found, open: the new rules refuse corrections from iPhone build 20 and earlier and from Android 10000 and 10001. Move testers first (runbook F).
- PASS on Linux: contracts 133 (4 skipped), publication 33, provisioning 2, release guards 5, backup manifest 26, sheet 11, data rules 33, save races 6, dashboard 51, both typechecks and builds, copy check, signed-out pages with axe. A 10,000-row synthetic sheet stayed near 30 to 50 ms per action. Loading it takes 250 calls, 38 s at 300 ms each.
- BLOCKED here: every emulator suite, the 39-case journey, the 16-case drill, the signed-in Chrome journey, dashboard visual QA, Android and iOS. Earlier CI passes on the separate pull requests are not evidence for the combined tree.
- Read-only observations: older public and private sites still live, public monitor passed at 06:22 UTC, null MX present, all 9 deploy-web runs skipped, no public store listing.
- Afternoon: opened as draft #103. GitHub ran the blocked checks on `b6da8c8`: journey 39 of 39, drill 16 of 16, backend 389 passed, signed-in Chrome, Android and iPhone on Xcode 27.0. Then corrected volunteer wording on the site and both apps, aligned the Support page, took compatible security patches and labelled dated documents as history.

## December 25 release

Merge `8e65a24` (#103), released in this order from a clean checkout on the owner's Mac: Firestore index, seven named functions, Firestore rules, private workspace, public site. The release checkout passed 133 contract and 33 publication tests first. The first rules command stopped before changing anything, because it included storage rules and the project has no bucket. It was repeated for Firestore only.

Afterwards the public monitor passed all eight checks with 5 sites, 103 visits and 968 readings. The function logs showed no errors. The publisher function was still present. Not checked: signed-in use with a real account, delivery of a real email, phones.

The same evening #104 merged as `41896af` after 17 of 17 checks and went to the private workspace and the public site. The Android job failed once while two builds wrote the same schema folder, and passed on a rerun without a code change. Afterwards the public monitor passed with unchanged counts, the live sign-in pages passed in Chrome, and the live public check, including Excel and CSV from the download form, was run at 1600, 1280 and 390 pixels.

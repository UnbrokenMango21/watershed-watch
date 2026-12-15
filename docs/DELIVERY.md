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

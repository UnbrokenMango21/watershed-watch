# Supervisor field-app feedback (email of 2026-10-20): status

> **Dated record, kept for history.** It describes the project on its own date, not today. Current status: [ROADMAP](ROADMAP.md).

Branch `feat/field-feedback-2026-11-28`, based on `9a0ecb8`. Commits: `9240834` (iOS brand name), `694163d` (shared contracts, schema 0.3.0), `963d08f` (Android), `1a1ce66` (iOS), plus the commit that adds this document. Checked 2026-11-28 in the cloud container; nothing was pushed or deployed and no live Firebase project was touched.

Status words: **DONE** (already in code before this pass), **PARTIAL**, **MISSING**. "Changed" says what this pass did.

| # | Request | Before this pass | Now |
|---|---|---|---|
| 1 | Edit data after submitting; lab results arrive later | DONE | DONE, documented (one open question) |
| 2 | Visual inspection dropdowns at the start of data entry | PARTIAL | Implemented as schema 0.3.0 |
| 3 | "Instruments/methods" page with optional organization field | MISSING | Implemented |
| 4 | Reuse an existing station when the location matches | PARTIAL | Improved; Android proximity sort still open |
| 5 | County and watershed for the site | DONE (both apps) | DONE |
| 6 | Notes prompt about disturbances and restoration | MISSING | Implemented |
| 7 | Photos of the stream | MISSING (server boundary exists) | MISSING by decision; design written |
| 8 | Stop collecting ORP, keep history | MISSING | Implemented |

## 1. Editing after submission and later lab results: DONE

How it works today:

- **Lab results before review.** A visit is saved as a mutable private DRAFT with `collection_stage` `LAB_PENDING` (Android Measurements "Laboratory results pending" switch, iOS `LaboratoryDraftCard`). The same submission, event and revision IDs are kept, the draft syncs when online, and the collector reopens it after analysis. Each chloride, sulfate, nitrate or phosphate value records its own analysis stage, method and time (`firebase/firestore.rules` `validAnalysisProvenance`; `validation/engine.mjs` `validateAnalysisProvenance`). Final submission requires `LAB_COMPLETED` or `READY_FOR_REVIEW` (`validSubmittedScience`), so pending lab work can never be submitted.
- **Edits after submission.** A submitted revision is immutable: the rules allow collector updates only while `revision_status == "DRAFT"`. A change creates revision N+1 and keeps N: when the reviewer returns the record (`NEEDS_CORRECTION`, `web/lib/reviewSubmission.mjs`), `validCollectorRevisionCreate` accepts only `revision_no == current_revision_no + 1`, and the apps build the correction from revision N (iOS `ObservationDraft.correctionDraft(from:)` in `Model.swift`, Android `AppViewModel.startCorrection`). The invariant was not changed.
- **Open question for the supervisor.** A collector cannot reopen a submitted record by themselves; they ask in the record's discussion (`sendSubmissionMessage`) and the reviewer requests a correction. If collectors should be able to start a correction on their own (for example when a late lab result arrives after submission), that is a new workflow transition and needs the supervisor's decision first.

## 2. Visual inspection: implemented (schema 0.3.0)

Before: schema 0.2.0 required Weather Conditions, Water Color and Flow Condition with Unknown, in different vocabularies, and had no precipitation, riparian buffer or air temperature.

Changed (`694163d`, `963d08f`, `1a1ce66`):

- New contract version **0.3.0** (`config/collection_protocol.json` `protocolVersion`, `visualObservationsBySchema`, `optionalFieldObservations`; `config/validation_rules.json` 1.4.0; `config/firebase_schema.json`).
- Required before final submission, Unknown always allowed: Weather Conditions (Sunny/Clear, Partly Cloudy, Cloudy, Light Rain, Heavy Rain, Snow), Water Clarity (Clear, Slightly turbid, Turbid/muddy, Highly opaque), Flow Condition (Dry, Low, Normal, High), Precipitation (None, Light, Heavy).
- Optional: Riparian Buffer (Excellent (>75% cover), Good (51-75%), Fair (25-50%), Poor (<25%)) and air temperature (entered value and °C/°F unit plus canonical °C, all null when not measured). The -45 to 50 °C bound is an engineering validity limit around Pennsylvania's record air temperatures, not a scientific threshold; it needs the supervisor's confirmation.
- Water Clarity replaces Water Color in 0.3.0 (written as `water_color: null`). Values are never translated between vocabularies; a correction of an older record keeps only choices whose exact label exists in the 0.3.0 lists.
- Placement: the dropdowns are the first card of the Measurements step (step 4, the start of data entry) on both apps, as before. If the supervisor means the very first screen after choosing the site, moving the card to Visit Details is a small follow-up.
- Compatibility: 0.1.0 and 0.2.0 records keep their own contracts. Rules accept 0.3.0 submissions; corrections move 0.1.0/0.2.0 forward to 0.3.0 and never back; a still-mutable 0.2.0 DRAFT may move forward to 0.3.0 (app upgraded with a draft open). Both apps replay revisions queued by earlier builds under the contract they were recorded with.
- Validation engine: per-schema vocabularies, `RIPARIAN_BUFFER_INVALID`, `AIR_TEMP_*`, `COLLECTOR_ORGANIZATION_INVALID`; 0.2.0 records are validated exactly as before.
- Privacy: none of the new fields is in the public allowlist or the ArcGIS mapping (`publication/transform.mjs` does not read them); `tests/publication/transform.test.mjs` asserts none reaches any feature. The QC Console record view shows them to reviewers (`web/components/RecordView.tsx`).

## 3. Instruments/Methods page and organization: implemented

Before: the step was "Test and Method" (Android) and "Method" (iOS) with no organization field. Interpretation: this is the page the supervisor called the collector-details page, because it records how the visit was measured; Visit Details (time, GPS, collector name) is unchanged.

Changed: the step, its footer link and the Review/record sections are titled **Instruments/Methods** on both apps. It adds an optional **Organization or university** field with the prompt "If you are part of an organization or university, please list that here." Stored per revision as `collector_organization` (trimmed, 1-200 characters, null when blank; rules `validObservationContext`). It is private and never published.

## 4. Reusing an existing station: improved, one gap

Before (DONE for observations): collectors cannot create or rename sites. Every observation references a server-owned `siteCatalog` entry by `site_id` (`siteCatalog` writes are denied in `firestore.rules`; `submissions` create requires an active catalog site). iOS sorts the picker by distance and marks the nearest site (`SitePickerViews.swift`). New sites only come from reviewer-approved proposals with server-assigned IDs (`profile/coordinate_proposals.mjs`).

Gaps found: a new-site proposal could be made at an existing station's location, and the Android picker does not sort by distance.

Changed (`694163d`): `proposeSiteCoordinates` refuses a NEW_SITE proposal inside an existing active site's tolerance (`site_tolerance_m`, default 30 m as in `validation_rules.json`) and names the station so the collector chooses it or proposes a correction instead (`matchingExistingSite`; unit test plus the emulator workflow test).

Still open: Android site picker proximity sort and "Nearest" label (parity with iOS). Exit test: on Android, with location allowed, the nearest catalog site is listed first.

## 5. County and watershed: DONE

iOS `SiteCatalogDecoder` (`ProductionData.swift`) reads `county` and `watershed_name`, with the older `county_display`/`watershed_display` as fallback (since `fcfac3e`); Android `decodeCatalogSite` (`SiteCatalog.kt`, `8c57caa`) does the same. Both show them in the site picker and use them in search. They remain server-owned catalog attributes; the apps never infer them. Whether every live catalog entry has both values is a data question, not verified here.

## 6. Notes prompt: implemented

Both apps' Notes step now asks for "recent disturbances (construction, logging, spills, floods) or restoration practices (plantings, bank stabilization, fencing) near the stream", in the introduction and the placeholder. Notes stay private (`field_notes_original` is not published).

## 7. Stream photos: MISSING by decision, design written

The private Storage path, owner-write/reviewer-read rules and size/type limits already exist and pass their emulator tests (6/6 this session), as do the Firestore attachment metadata rules. The capture UI, upload path and reviewer image view do not, and the upload has to complete inside the step that freezes the revision. Rather than half-wire a camera button, this pass leaves the apps unchanged and records the plan, gates and exit tests in [FIELD_PHOTOS_DESIGN_2026-11-28.md](FIELD_PHOTOS_DESIGN_2026-11-28.md).

## 8. ORP retired: implemented

Before: ORP was a fully supported optional measurement.

Changed: `config/production_measurement_catalog.json` marks ORP `RETIRED` (code, units and validation profile kept); `collection_protocol.json` moves it from `optionalParameters` to `retiredParameters`. Rules accept `ORP_MV` on a 0.3.0 revision only when its observation began under 0.1.0 or 0.2.0 (a correction or upgraded draft carrying an earlier reading); the engine adds an INFO flag explaining it. Both apps hide ORP for new observations, keep an existing value visible so it can be cleared, and allow it in corrections. Approved historical ORP values still publish (`publication/transform.mjs` keeps RETIRED codes; new test).

## Checks (2026-11-28, this container)

| Check | Result | Level |
|---|---|---|
| `npm run test:contracts` | 85 tests: 82 pass, 0 fail, 3 skipped (emulator-only) | VERIFIED_THIS_SESSION |
| `npm run test:publication` | 21/21 | VERIFIED_THIS_SESSION |
| `python3 -m unittest discover -s tests/publication -p '*_test.py'` | 2/2 | VERIFIED_THIS_SESSION |
| Firestore rules / Storage rules / validation persistence / review (emulators) | 57/57, 6/6, 7/7, 18/18 | VERIFIED_THIS_SESSION |
| Profile (auth+firestore emulators) / trigger (functions emulator) | 23/23, 1/1 | VERIFIED_THIS_SESSION |
| QC Console `tsc --noEmit` | clean | VERIFIED_THIS_SESSION |
| Android `:app:testDebugUnitTest` | 47/47 | VERIFIED_THIS_SESSION |
| Android `:app:lintDebug`, `:app:assembleDebug`, `:app:compileDebugAndroidTestKotlin` | pass, 0 lint errors | VERIFIED_THIS_SESSION |
| Android instrumented tests (Room 5->6 migration, round trips) | compiled only | UNKNOWN, needs emulator/device |
| iOS | `swiftc -parse` clean on every file; no type check or tests | UNKNOWN, needs Xcode |

Environment notes: the emulator suites ran on alternate ports because another session held the default ones, and with the agent proxy variables unset (otherwise the Storage emulator cannot reach the Firestore emulator and 5 of 6 Storage tests fail). Android used a command-line SDK install (platform 37.0) with Gradle limited to one or two workers because Maven Central rate-limits the proxy.

## Next steps

1. On the Mac: build and run `PAWatershedWatchTests` and the UI suite; run the Android instrumented tests on an emulator or the BLU phone (Room 5->6 migration).
2. Supervisor confirmation: air temperature bound, step placement of the visual inspection, collector-initiated corrections, and Water Clarity replacing Water Color.
3. Deploying the 0.3.0 rules and functions is a separate approved step. Deploy the rules before releasing app builds that write 0.3.0, because earlier rules reject 0.3.0 writes.

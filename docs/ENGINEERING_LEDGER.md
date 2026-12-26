# Engineering ledger

The record of what was asked for, what exists and how it was checked. Status words: **live** (serving in production), **merged** (on `main`, not in people's hands yet), **partly**, **blocked** (needs a named person). What each part is and who controls it: [system inventory](SYSTEM_INVENTORY.md).

## Research workspace, December 26, 2026

Requested in the workspace brief. Branch `feat/research-workspace`, [#108](https://github.com/UnbrokenMango21/watershed-watch/pull/108), from `main` `a8a7bd8`. **Tested, not merged and not live.** Everything was tested with invented records on emulators, except the counts-only dry run of the December workbook.

### What existed before

| Asked for | Found in the code | Where |
| --- | --- | --- |
| Editable spreadsheet | Real and live since December 25: typing, arrow keys, ranges, Excel paste, fill down, undo, frozen columns, sort, filter, conflict handling, recovery after a refresh, only visible rows drawn | `web/app/collect/Sheet.tsx`, `useSheet.ts`, `web/lib/sheet.mjs` |
| Row by row import | Live in the Collector. The supervisor page still refused a whole file for one bad row | `profile/collector_import.mjs`, `profile/workbook_import.mjs` |
| Review and publication | Live | `web/app/review`, `publication/` |
| Lab results with their own record | Missing. A lab result was only a cell in the visit | |
| Home and one set of pages by role | Partly. Two imports, two exports, nine menu links, no start page | |
| Reading only what is needed | Missing. The Data page read every visit | |
| Previous value of every edit | Stored since December, but shown nowhere | `draftHistory` |

No other library was added. The existing sheet already handles the data, and a commercial grid would add a licence and a second editing system.

### What was built

| Requirement | Result | Files | Tests |
| --- | --- | --- | --- |
| Lab samples | Own record and label, receipt, condition, analyst, batch, due date, measurements to run, days in the lab, replicates 1 to 9, detection limit, ND kept as written, no result with a reason, duplicates and blanks | `profile/lab.mjs`, `web/app/lab/` | `tests/collector/lab.test.mjs` |
| Field reading never overwritten | A lab result goes to the visit only when a person sends it, into a draft. If the visit already has that reading, it is refused and both are kept | `profile/lab.mjs` `send` | same |
| Late work and matching | Bottles can wait without a visit, site or date. Matching to another site or day needs a reason | same | same |
| Who, when, why, before | History on every sample. The visit's History tab now lists every saved change | `changeLog` in `profile/collector.mjs`, `History.tsx` | same, and the Chrome journey |
| One import | Unknown headings are asked about. Doubtful rows are listed, downloadable and can be kept for a decision. Nothing is written by a check. An import that stops can be continued | `ImportSheet.tsx`, `collector_import.mjs`, `Held.tsx` | `lab.test.mjs`, journey |
| Exports | Excel or CSV by site, date, measurement and status, one line for each visit or reading, four presets and saved choices, with an explanation sheet. Below-detection marks are now included. Before, they were silently missing | `web/app/export`, `web/lib/exportView.mjs` | `tests/qc/export_view.test.mjs`, 10,000 visits |
| Large data | Newest 200 visits, all unfinished work, and older visits on request | `useVisits.ts` | `tests/collector/scale.cjs`: 3,000 visits, 228 read, 26 rows drawn, first rows in 3.5 s, slowest scroll step 40 ms, on a 2-core machine |
| Home and menu | Open work with counts, then links by role. Import and Messages left the menu. Old addresses still work | `web/app/page.tsx`, `WorkspaceBar.tsx` | journey |
| Permissions | Volunteers and paused accounts cannot read or write samples or held rows. Nobody can write them from a browser. Only a supervisor cancels a sample. An analyst whose result is in a visit cannot approve it | `firebase/firestore.rules` | `tests/review/security_rules.test.mjs` |

### December workbook

`node scripts/ops/import_dry_run.mjs`, run on the owner's Mac against the new importer, all in memory. The file was not changed, copied or uploaded.

373 rows, 24 columns, none unrecognized. 304 visits ready with 2,451 measurements and 289 water temperatures. 13 rows held, all for negative sediment. 56 empty rows. The import was stopped after 100 visits and continued: 304 drafts, no repeats, no negative value in any draft.

### Where a record could go wrong, and what stops it

| Point | Risk | Guard |
| --- | --- | --- |
| Phone to server | Sent twice, or an old phone overwrites lab work | Fixed ids, and the server refuses phone writes after the lab edits |
| Two people save | One loses work | Version check, and the sheet shows the conflict |
| Import | Repeated or doubtful rows | One visit for each site and day, held rows never staged |
| Bottle to visit | Result lands on the wrong bottle or visit | Unique labels, paste by label, unknown labels named and left out |
| Lab to visit | Field reading replaced, or a doubtful value slips in | Refused, and held results cannot be sent |
| Late correction | The visit keeps an old value | The sample says the visit has the earlier value |
| Approval | Someone approves their own work | Everyone who entered or measured counts as an editor |
| Publication | Something private goes out | Unchanged publisher and field list. No sample data is public |

### Still open

- **Lab decisions**, kept in `config/lab_policy.json`, each with the careful rule used until then: negative results, what ND means, numbers below a stated limit, which replicate counts, and field or lab when both exist.
- A visit still holds one value for each measurement, and ND only as a sentence in its notes. Publishing both, or publishing ND, needs a data format change and those decisions.
- Imported visits need an analysis time, a method and a position accuracy before review, because the workbook has none. Fill down works on many rows. Up to 100 can be submitted at a time from the sheet.
- Phones do not show sample status. Alerts show while the workspace is open. Email and push still need the owner's accounts.
- One spreadsheet loads up to 200 finished visits at a time. A search covers what is loaded, or a whole site when one is chosen.

### To put it live

In this order, from the merged commit: `functions:validation:collectorWorkspace`, then `firestore:rules`, then the workspace with `bash scripts/ops/release_app.sh <commit> web`. No index, no change to existing records, publisher and public site untouched. To undo, release the workspace from `41896af`, then the function and rules. Samples entered meanwhile stay stored.

## December 16 feedback, item by item

Checked against code, tests and production on December 25, 2026. [#103](https://github.com/UnbrokenMango21/watershed-watch/pull/103) merged as `8e65a24`. [#104](https://github.com/UnbrokenMango21/watershed-watch/pull/104) merged as `41896af`. The web parts of both are live.

| # | Request | Status | What exists | Evidence | Still open |
| --- | --- | --- | --- | --- | --- |
| 1 | Set the field location later, elsewhere or on the web | Phones **merged**. Web **live** | Type, paste or place on a map. A position not read by GPS needs the collector's own estimate and says so in the notes, in the same words everywhere | `Position.kt`, `web/lib/position.mjs`, `PositionMap.tsx`; unit tests and the Collector journey in Chrome | New phone builds in testers' hands |
| 2 | Field app as good offline | **merged** | Whole visit offline, saved on the phone, sent later, reminder after 4 hours unsent | `FieldSync`, `Reminders.kt`; simulator, emulator and unit tests | One real outing on real phones with airplane mode |
| 3 | Dashboard downloads as proper CSV or Excel, by site and date | **live** | Sites, dates and measurements, as an Excel workbook or CSV files | `DownloadDialog.tsx`, `dataset.ts`, `xlsx.ts`; opened by a second reader in tests, tried on the 103 live visits | None |
| 4 | Notifications across the board | **partly** | Phone reminders on the phone. Live counts in the workspace. Desktop alerts while it is open (#104) | `Reminders.kt`, `WorkspaceBar.tsx` | Push needs an Apple key. Email needs a mail provider. Both are owner choices |
| 5 | Sign-in is broken | Server and web **live**, phones **merged** | An account works without waiting for email. Shared lab access still needs a confirmed address, or an administrator's confirmation. Mail now comes from Firebase's own address | `b0f4063`, `access.mjs`, `people.mjs`; emulator tests | A real sign-up with a real inbox |
| 6 | Collector ready so the lab can add its own data | **live** | Spreadsheet, form and import in one private workspace | `web/app/collect`; Chrome journey with accessibility scan | The lab member's account and access, granted by name |
| 7 | GPS polished: any location, offline, bypass | **merged** | Location never blocks a visit. Same choices as item 1 | As item 1 | Outdoor check on real phones |
| 8 | Homepage | Wix site **redesigned, not published** | Six pages in one design, native and editable in Wix, with three CMS lists. The current site keeps serving until the domain moves | Saved to Wix as revision 9 on December 26. Every page checked at desktop and phone widths, Home, Research and Field app also at tablet width. No automated accessibility findings, no broken links or images | Publish, plan and domain, all owner steps. Nobody has edited it by hand in the visual editor yet |
| 9 | Import and export right, checked with the lab's workbook | **live** | The Collector import stages good rows and holds the rest with a reason | Read-only run on the real December workbook: 373 rows, all 24 columns recognized, 304 visits and 2,451 readings ready, 13 held for negative sediment, 56 with no results left out. The earlier workbook: 103 visits, no errors. Nothing was uploaded | The lab decides what a negative sediment result means |

Also asked for:

| Request | Status | Notes |
| --- | --- | --- |
| Review console | **live** | A second person decides. Editors of a visit cannot review it |
| Sampling calendar | **live** | Flags sites with no visit in a chosen number of weeks. Off until chosen, because the lab sets the interval |
| ArcGIS publishing | **live** | Publisher redeployed December 26. It now refuses, by itself, an approval by someone who collected or edited the visit |

## Production on December 25, 2026

Released from `8e65a24`, then the workspace and public site again from `41896af`, with the owner's approval. Before each step the earlier state was saved on the owner's Mac.

| Part | Result |
| --- | --- |
| Firestore index and field settings | Deployed |
| Functions | Seven named functions deployed: `collectorWorkspace`, `initializeMyAccount`, `managePeopleAccess` (new), `importWorkbook`, `decideReviewerMembership`, `deleteMyAccount`, `validateSubmittedObservation`. The publisher was confirmed present afterwards |
| Firestore rules | Deployed. Corrections from iPhone builds before 21 and Android builds before 10002 are now refused |
| Storage rules | Not deployed. The project has no storage bucket, and nothing uses one |
| Private workspace | Deployed. Pages answer, no errors in the function logs. Signed-in use with real accounts not checked |
| Public site and dashboard | Deployed. The public monitor passed afterwards: 5 sites, 103 visits and 968 readings, the same counts as before, and only allowed fields |

The second release had all 17 checks passing. It changed no function, rule or index.

No research records, roles, DNS or billing changed.

## Production on December 26, 2026

An outside review by Gemini said both websites still served August builds. They did not. Details, and everything else checked, are in the [production audit](PRODUCTION_AUDIT_2026-12-26.md).

| Part | Result |
| --- | --- |
| Six functions behind `main` | Deployed: `sendSubmissionMessage`, `proposeSiteCoordinates`, `decideSiteCoordinates`, `lookupSiteGeography`, `requestMyReviewerAccess`, then `publishApprovedObservation`. All 14 functions active, publisher secrets and retry unchanged |
| Automatic rollouts | Turned off on both websites. They followed old branches, so a push there could have replaced the live site with August code |
| Records | Same counts before and after, public and private |

**To undo.** Redeploy the affected part from `f965901`, the December 16 release. Functions and rules go back together. Never touch records to undo a release.

## Open decisions

1. What a negative sediment result means: reject, keep with a note, or treat as below detection.
2. How often each site should be sampled.
3. Which nitrate and phosphate basis the workbook uses.
4. Who gets shared lab access, and who is the second reviewer.
5. Whether to send notices by email or push, and who owns those accounts.

## December 25, 2026

Claude, branch `integration/rc-2026-12-25`, worktree from `main` `6a1917a`. Merged #94, #101 and #96 locally and added four fix commits and the runbook correction. Tested code `06465a5`. Open as draft #103 with the owner's approval. One writer. [Report](RELEASE_CANDIDATE_2026-12-25.md).

## December 16, 2026

The application release includes #82–#88 on `main` through `907ace9`. Documentation continues on `main` after it. Check [release status](ROADMAP.md), [verification](DELIVERY.md), Git and serving builds before subsequent work. The local Collector Portal checkout is linked to the engineering repository. Preserve local changes in earlier checkouts.

| Work | Reviewed result |
| --- | --- |
| Collector and approval boundary | #82, `deca6fc`. Desktop, import, validation and publication tests. |
| Native handoff and atomic saves | #83, `3d0fde3`. Simulator and emulator handoffs to an independent browser reviewer. |
| Collector refinement | #84, `5108833`. Responsive and keyboard verification. |
| iOS release safeguards | #85, `c1a5846`. Archive and distribution identity checks. |
| Dashboard release fixes | #86, `f785952`. Search, marker visibility and chart layout. |
| Handover and access checks | #87, `fd7cb5d`. Shared engineering guidance, diagrams, screenshots, reviewer role checks and the deployment runbook. |
| Private quality review | #88, `907ace9`. Preserve exception reasons, measurement notes and the full converted value on small screens. |
| Release record | #89, `b185ef3`. Dated deployment, TestFlight and narrow-screen review evidence. |
| Public home page | #91, `3337c5e`. Live flow and temperature readings, with loading, error and empty states. |

TestFlight 1.0.0 (21) is in internal testing. Check [current distribution limits](ROADMAP.md) before inviting a demonstration audience.

The owner approved the home page from the public website creative review on December 16. #91 merged as `3337c5e` and is live. The other concepts remain proposals. The ownership table below records earlier collaboration.

## November and December handoff history

### December 14 assignment

2026-12-14 • Codex owns collector integration, mobile handoff, verification, documentation and release on codex/collector-portal (Collector Portal, base 893458c). [Delivery record](../docs/DELIVERY.md). Earlier session ownership below is historical.

Shared ownership record for concurrent work by Claude and Codex. Read this before starting, update it when you start or finish a workstream. Opened 2026-11-28.

### November assignments

| Area | Owner | Notes |
| --- | --- | --- |
| Public website and dashboard (`public-dashboard/`) | Claude | Includes the Gallery page and dashboard loading. |
| QC Console (`web/`) and its authentication | Claude | |
| Shared contracts: schema, `firebase/firestore.rules`, `firebase/storage.rules`, `functions/`, `publication/` | Claude | Codex may implement the Android side of an agreed contract but does not change the contract itself. |
| Shared media architecture (photo attachments, gallery moderation) | Claude | See `docs/FIELD_PHOTOS_DESIGN_2026-11-28.md`. |
| iOS app and iOS release | Claude | |
| Repository presentation (README, docs index) | Claude | |
| Android app (`Phone App/Android App/`), GPS, Android testing and Android release preparation | Codex | |

### Working arrangements at that time

- One writer per checkout. Use a separate linked worktree of this repository for each workstream (`git worktree add`), never a second clone.
- Never overwrite, stash or reset another agent's uncommitted work. If a checkout is dirty and not yours, leave it.
- No cloud deploys that touch the other agent's area, and no changes to Firebase rules, functions or live data without the owner's agreement and Parth's approval.
- Open a pull request per workstream; the owner merges.
- Record each finished item below with commit, test and result.

### Live state (2026-11-28)

| Item | State | Evidence |
| --- | --- | --- |
| `main` | 6c1ec50 | PR #64 merged |
| Websites | watershedwatch.app, review.watershedwatch.app on App Hosting | LIVE_VERIFIED 2026-11-28 |
| iOS | TestFlight 1.0.0 (19) | Processed, compliance done |
| Android | Play internal testing 1.0.0 (10000) | Published 2026-11-28 |
| Firestore rules / functions | Rules from 27e12fe, functions Node 24 | Deployed 2026-11-28 |

## Workstreams

| Started | Owner | Branch / worktree | Scope | Status |
| --- | --- | --- | --- | --- |
| 2026-11-28 19:15 | Claude | `final/research-site-2026-11-28` | Research-led website, Research and Gallery pages, title case, README reconciliation | In progress |
| 2026-11-28 | Codex | (Codex to fill in) | Android GPS, site picker, Compose usability, next Android release candidate | In progress |

## Open handoffs to Codex

- Android reads `siteCatalog` with `active == true`. Synthetic `TEST-` sites are being set inactive in the live dev project, so the picker may show an empty list until real sites are imported. The empty state should say so plainly and offer the existing site-proposal path.
- Photo attachments: keep the native attachment entities dormant until the server moderation pipeline is agreed. Do not enable uploads from Android on your own.

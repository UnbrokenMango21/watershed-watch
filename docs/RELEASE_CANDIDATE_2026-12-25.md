# Integrated release candidate, December 25, 2026

Open as draft pull request [#103](https://github.com/UnbrokenMango21/watershed-watch/pull/103). Nothing is merged, deployed or changed in production.

**Update, December 25, afternoon.** GitHub ran the checks that were blocked below, on `b6da8c8`. Read the pull request for the newest commit.

| Check | Result on `b6da8c8` |
| --- | --- |
| Journey rehearsal | PASS, 39 of 39 |
| Backup and restore drill | PASS, 16 of 16 |
| Backend job: rules, storage, validation, review, profile, phone writes, account deletion, data integrity | PASS, 389 tests, 0 failed |
| Collector and independent review in Chrome, signed in | PASS |
| Android build, tests and emulator | PASS |
| iPhone, Xcode 27.0 | PASS |
| Dashboard visual QA, demo and empty | PASS |
| Still not run | Safari, Firefox, physical phones, real ArcGIS publishing |

Fixed after that run: the home page, Support page and both phone apps sent volunteers to the web Collector, which the new access rules close to them. Support text did not line up with its heading. Security patches within the allowed versions cleared every known advisory in `web` and `public-dashboard`. The backend keeps two high advisories in `exceljs` through `unzipper`: the flaw is in extracting archives to disk, and this code never does that. The only fix offered is a breaking downgrade.

Sections 4 and 10 below record the morning run, before GitHub access.

## 1. Commits

| What | SHA |
| --- | --- |
| Current `main` (verified December 25) | `6a1917aff7b3145063e24bd4ba05c50238015888` |
| #93 `claude/research-workspace` | `f93d2fd`, an ancestor of #94 |
| #94 `chatgpt/workspace-release-hardening` (holds #98, #99, #100, #102) | `21d7825` |
| #101 `claude/android-sync-followups` | `dcb71de` |
| #96 `claude/public-science` | `4c99809` |
| Tested code, branch `integration/rc-2026-12-25` | `06465a5f12ee0bf9672bdb6652ef2418753af7bf` |

Commits after the tested code change documentation only. Method: a worktree from `main`, then `git merge --no-ff` of #94, #101 and #96 in that order. No conflicts, no squashes, no duplicated commits. Compared with the pull request heads, `web/`, `public-dashboard/` and the iPhone app are byte-identical to #94, #96 and #94. The Android app is #101 plus two role labels from #94.

## 2. Architecture and what was preserved

Unchanged: SwiftUI and Kotlin apps with an offline queue, Firestore and callable functions, the private Next.js workspace, independent review, the ArcGIS publisher, anonymous public views and the public Next.js site. Schema stays 0.3.0. No dependency, framework, data or history change. All branches remain as they were. Your Mac's working tree, stashes and local branches could not be seen from this session.

## 3. Defects found

| Defect | Result | Files |
| --- | --- | --- |
| The 6-hourly public monitor and the post-deploy check look for sign-in text that #94 removed. Both would report failure right after a good release | Fixed, tested | `scripts/ops/public_monitor.mjs`, `tests/collector/deployed.cjs`, `tests/publication/public_monitor.test.mjs` |
| The rehearsal checked a copy of a CSV format that #96 deleted, so it could not notice a broken download | Fixed. A new test takes the publisher's own output through the public allowlist, the production reader and the real download, with no emulator | `scripts/rehearsal/dashboard.mjs`, `tests/publication/public_readback.test.mjs` |
| Deleting an account left its email address in the invitation record | Fixed, unit tested. An unverified address never removes someone else's invitation. The emulator case is extended but has not run | `profile/account_deletion.mjs`, `tests/profile/account_deletion.test.mjs` |
| If the two cloud identity variables were ever set, a merge would deploy the new web app against old functions | Fixed. The deploy workflow starts only by hand | `.github/workflows/deploy-web.yml` |
| The release runbook left out the Firestore index, both rules files and three other changed functions. Without the index, account deletion stops after drafts are already gone | Fixed | `docs/RELEASE_RUNBOOK.md`, `docs/RUNBOOK.md` |
| **Older phone builds cannot start or save a correction under the new rules.** iPhone build 20 and earlier, Android 10000 and 10001 | **Open.** Read from source. Added as release gate F. The rules were not loosened, because the rules emulator could not run here | `docs/RELEASE_RUNBOOK.md` |

## 4. Test results on `06465a5`

Linux, Node 24.24.0, Java 21, Chrome 159.

| Suite | Result | Evidence or reason |
| --- | --- | --- |
| `npm run test:contracts` | PASS | 133 passed, 4 skipped because they need emulators |
| `npm run test:publication` | PASS | 33 |
| `python3 -m unittest discover -s tests/publication -p '*_test.py'` | PASS | 2 |
| `python3 -m unittest discover -s tests/release` | PASS | 5 |
| `node --test tests/backup/*.test.mjs` | PASS | 26, manifest checks only |
| `node --test tests/collector/sheet.test.mjs` | PASS | 11 |
| Data integrity: sheet, workbook, save races | PASS | 33 and 6 |
| `web`: typecheck, `check:ui`, build | PASS | 63 files, no findings |
| `public-dashboard`: tests, typecheck, build | PASS | 51 |
| Signed-out workspace pages in Chrome | PASS | 4 pages at 1440, 390 and 320 px. No axe violations, no sideways scroll |
| Spreadsheet at 10,000 synthetic rows in Chrome | PASS | See below |
| Dashboard visual QA | BLOCKED | Esri hosts refused. The page shows its "map couldn't load" state and the rest works. #96 passed this in CI on identical code |
| Firestore, Storage, validation, trigger, review, profile, phone-write, account-deletion and collector emulator suites | BLOCKED | The Firestore emulator download host is refused by this session's network |
| Journey rehearsal, 39 cases | BLOCKED | Started, stopped at the same download. Its three demo-data dashboard steps passed when run alone |
| Backup and restore drill, 16 cases | BLOCKED | Started, stopped at the same download |
| Collector and review journey in Chrome (`verify_collector.sh`) | BLOCKED | Same |
| Android unit tests, lint, build, emulator | BLOCKED | Android SDK and Google Maven refused |
| iOS build and tests | BLOCKED | Needs a Mac |
| `scripts/dev.sh doctor` | FAIL | Everything passes until `xcodebuild`, which Linux does not have |
| Safari and Firefox | NOT RUN | Neither browser could be installed here |
| Real ArcGIS publishing | BLOCKED | No isolated layer or OAuth client exists |
| Physical iPhone and Android | NOT RUN | Section 6 |

The full happy path therefore has **not** been exercised on this tree. The part that ran is approved visit, publisher output, public allowlist, dashboard reader, download.

**Spreadsheet timings.** The real `Sheet` component with a stand-in server. Not measured: Firestore's own first load, saving, or a slower laptop.

| Rows | All rows loaded, instant server | All rows loaded, 300 ms per call | Arrow key, typing, undo | Paste 1,000 cells | Copy everything | Check data |
| --- | --- | --- | --- | --- | --- | --- |
| 1,000 | 0.4 s | 4.2 s | about 30 to 40 ms | 23 ms | 31 ms | 67 ms |
| 10,000 | 2.2 s | 37.9 s | about 30 to 50 ms | 22 ms | 64 ms | 118 ms |

The sheet draws 29 rows at a time. First load is the limit: 40 visits per call, two calls at once, so 250 calls for 10,000. Today's 103 published visits need about 3.

## 5. Open decisions

- **Science (lab):** what ND means and a numeric rule for below-detection results. Until then such results cannot be published. Also the nitrate and phosphate factors, imported visits that lack an analysis time, and the 01:30 fall-back hour.
- **Institution:** data licence for downloads, who may restore backups, whether to keep a deletion log.
- **Accounts:** may people without a finished profile or verified email keep recording from phones (they can now)? Keep and redact, or reassign, a deleted person's shared drafts? Real addresses remain in Git history.
- **Missing control:** the workspace shows and enforces "Paused", but no administrator can set it from the app. Setting someone to Volunteer removes lab access and still lets them record from a phone. Decide whether a pause button is needed before release.
- **Production:** daily backups or point-in-time recovery. A test ArcGIS layer and client.
- **Design:** nobody has looked at the signed-in sheet's change and conflict marks yet.

## 6. Phone acceptance, for you

Needs new test builds (iPhone 22, Android 10003 or higher). **Use a test site and an account the lab agreed for this. These builds talk to the live database. Stop before Submit unless the lab has agreed to a test visit.** Do every step on both phones and write PASS or FAIL.

1. **Upgrade.** With the old build, save one visit on the phone. Install the new build over it. The visit is still there with every value.
2. **Offline.** Airplane mode on. Start New Observation, pick a site, enter readings, leave one blank and enter one real 0. Force-quit and reopen. Everything is kept, the blank is blank and the 0 is 0.
3. **Position.** Use Current GPS once. On a second visit enter the position by hand. It must say "Entered by hand".
4. **Reconnect.** Save the field collection, then turn airplane mode off. The status moves from "Waiting for connection" to "Ready on the web". On the web there is exactly one copy.
5. **Lab takes over.** Save that visit once in the Data sheet. The phone shows "Continued on the web" and cannot change it.
6. **Paused account: skip on the live system.** The apps and rules handle a paused account, but the People page has no button to pause one, so it would need a hand edit in the database. The emulator suites cover it.
7. **Second account.** Sign out and in as someone else. The first person's visits do not appear.
8. **Correction, only with an agreed test visit.** Submit, have a reviewer request a correction, open it, close the app, open it again. It is the same draft, not a second one.

## 7. Lab and QC walkthrough, for you to review

Best done on the emulator build first, with two different people.

1. **Lab member** opens **Data** and finds the visit marked as awaiting lab results.
2. Types results into the sheet. Changed cells get a small corner mark. A blank stays blank and is never saved as 0. Below-detection marks stay as written.
3. Confirms whether nitrate and phosphate were reported as N and P or as NO3 and PO4, and enters the analysis time.
4. Runs **Check data**. It points at unusual values and changes nothing.
5. Presses **Save**. The visit is still a draft.
6. A second person changes the same cell and saves first. The first person sees a conflict and must choose a value.
7. Opens the visit and submits it.
8. **Supervisor** who neither collected nor edited it opens **Review**, reads the findings and presses **Request correction** with a reason.
9. The lab corrects it. Revision 2 appears and revision 1 is unchanged.
10. The supervisor approves revision 2. Someone who edited the visit must be refused.
11. Approval is not publication. Check the public result separately.

Tell me where a step did not match how the lab really works.

## 8. Merge and deployment order

Each line needs its own yes. Details, checks, rollback and the exact question are in [RELEASE_RUNBOOK](RELEASE_RUNBOOK.md).

| # | Step | Production impact | Roll back |
| --- | --- | --- | --- |
| 1 | Done: #103 is open as a draft | None | Close it |
| 2 | B. Delete the null MX record | Verification mail may start arriving | Add it back |
| 3 | A and C. Confirm people, grant lab access | They can see and edit lab visits | Remove access |
| 4 | Confirm App Hosting does not deploy from `main` | None, read only | Not needed |
| 5 | E. Merge. Either #94 to #93 to `main`, then #101, #96 and the fixes, or the one pull request from step 1, which holds the same commits | None while step 4 holds | Revert commit |
| 6 | F. New phone builds out, old ones expired | Testers must update | New build |
| 7 | D. Index, seven functions, rules, web app | Lab workspace changes. Volunteers lose the web Collector | Previous build, functions and rules |
| 8 | D step 5. Publisher | Adds its own independent-reviewer check | Previous version |
| 9 | G. Public site and dashboard | New charts and downloads | Previous build |

## 9. Observed on December 25, and store status

| Item | Seen today | Not verifiable from here |
| --- | --- | --- |
| Public site and dashboard | Older version live (How It Works, About and Field and Lab pages). 5 sites, 103 visits, 968 measurements | Exact build. Records say `3337c5e` |
| Private web app | Older "Field observations" sign-in live | Exact build. Records say `907ace9` |
| Functions, rules, index | None of it | Needs Firebase access |
| Public ArcGIS views | GitHub's monitor passed at 06:22 UTC, all four views. Private layer refuses anonymous access | Publisher settings |
| Email | Null MX **confirmed**. Firebase SPF and both DKIM keys present. DMARC rejects anything not signed as the exact domain | Firebase sender address, real delivery |
| Deploy workflow | 9 runs, all skipped. No run since December 16 | The variables, App Hosting automatic rollouts |
| Backups | Nothing | December 14 record: weekly, no point-in-time recovery, no restore tested |
| App Store | No public listing found for the bundle ID | Records say TestFlight build 21. Beta review result still needed from App Store Connect |
| Google Play | No public listing | Ledger says internal testing 10000 on November 28. Whether 10002 was uploaded needs Play Console |

## 10. Next action

Run full CI on this exact tree: push the branch and open one draft pull request to `main`. That runs the emulator suites, the 39-case journey, the backup drill, Android and both iOS builds, none of which could run here. It touches nothing in production.

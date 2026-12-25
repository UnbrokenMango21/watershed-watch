# Repository audit, 2026-11-28

> **Dated record, kept for history.** It describes the project on its own date, not today. Current status: [ROADMAP](ROADMAP.md).

Scope: commit `6d353f0` (branch `website/flagship-2026-11-28`), read in a Linux container. Read-only except for the documentation changes on branch `docs/final-presentation-2026-11-28`. Nothing was deleted or deployed, and no GitHub or cloud setting was touched. No secret values are reproduced here.

Method: read the agent instructions, README, project map, `docs/`, `project-control/` and the code layout; ran a relative-link check over all 98 tracked Markdown files; searched tracked files for secret-shaped strings, build outputs and large binaries; parsed the WebP chunks of the field photographs; and listed remote branches with `git branch -r`, `git log -1 --format=%ci` and containment checks against `origin/main` and `HEAD`.

## Stale or contradictory documents

Schema 0.2.0 (October 2026) is the current collection contract: `config/collection_protocol.json` has `protocolVersion` 0.2.0 and an empty `requiredCoreParameters`. Several documents still state the older temperature-only rule.

| File | Finding |
| --- | --- |
| `README.md` (before this branch) | Said water temperature is the only required measurement, and named Android release work as deferred. Rewritten. |
| `docs/README.md` (before this branch) | Said historical audits and logs live only in Git history, while many dated records remain in `docs/`. Rewritten as an index. |
| `docs/ARCHITECTURE.md` | Says Water Temperature is the only mandatory measurement and that the publisher is "the next engineering phase"; both superseded. Dated note added at the top. |
| `docs/DATA_DICTIONARY.md` | Version 0.1.1 draft built around Workflow Manager review and the temperature-only rule. Historical note added. |
| `docs/PROJECT_METRICS.md` | Claim ledger (cutoff 2026-09-28) lists "Water temperature is the only confirmed required measurement" as supported. |
| `docs/IOS_PRODUCT_CONTRACT.md` | Required measurement is Water Temperature only and email verification is not required; both changed by the October directive. Frozen at a branch name, not a commit. |
| `docs/ROADMAP.md` | Dated 2026-09-25: still targets TestFlight Build 13 (Build 17 is current), lists Android as deferred, and lists further mandatory measurements as deferred. |
| `docs/ROADMAP.md` | Says the Android workflow runs only on demand, but `.github/workflows/android-deferred.yml` also runs on pull requests that touch `Phone App/Android App/**`. |
| `project-control/RELEASE_GATES.md` | Device checklist is written for Build 13; the current TestFlight build is 1.0.0 (17). Open gates otherwise still apply. |
| `project-control/SYSTEM_STATUS.md` | Names `integration/pa-watershed-watch-2026-09` as the authoritative integration branch; it is merged into `main` and `integration/final-2026-11` is newer. |
| `project-control/DESIGN_SYSTEM.md` | Older palette table (Calcite accent for the dashboard, navy for the QC Console) that conflicts with the shared tokens in `docs/DESIGN_SYSTEM.md`. |
| `PROJECT_MAP.md` | Says the current branch is `setup/project-navigation` (no such branch exists in this clone) and describes a `mobile` folder that is ignored and absent from Git. |
| `public-dashboard/README.md` | Route list omits `/get-the-app`, `/privacy` and `/accessibility`, and credits a Penns Creek CC BY photo "on the home and about pages" that no page uses any more. |
| `Phone App/Android App/README.md` | Says Water Temperature remains the only mandatory measurement. |
| `docs/PHYSICAL_IPHONE_HAPPY_PATH_2026-09-28.md` | Correct for build 17 (0.1.0 contract, temperature required) but not for current source; a new build will need an updated runbook. |
| `docs/WEBSITE_HANDOFF_2026-10-17.md` | Says nothing is merged; the prototype branch is now merged into the website branch. Dated record, left as is. |
| `public-dashboard/lib/site/distribution.ts` | Android copy says the app is "being tested on devices". No device test record for Android was found in the repository; confirm before the page goes live. |
| `scripts/dev.sh` | Usage line omits the `ios-ui` command that the script implements. |

## Broken internal links

The relative-link check found no broken Markdown links in the tracked tree, before or after this branch. It found these references in code spans to files that no longer exist:

| File | Reference | Status |
| --- | --- | --- |
| `docs/QC_CONSOLE_RUNBOOK.md` | `docs/QC_CONSOLE_LIVE_TEST.md` | Deleted in `e7cbd05` (2026-08-15) |
| `docs/DATA_DICTIONARY.md` | `docs/SITE_CATALOG_ADMINISTRATION_PHASE.md`, `docs/PHASE_11_SUPERVISOR_DECISIONS.md` | Deleted in `e7cbd05`; now explained in the Historical note |
| `docs/DATA_DICTIONARY.md` | `review/reviewSubmission.mjs` | Moved; the file is `web/lib/reviewSubmission.mjs` |
| `docs/SUPERVISOR_QUESTIONS.md` | `docs/PHASE_11_SUPERVISOR_DECISIONS.md` | Already flagged in that file as missing |
| `.codex/agents/README.md` | `mobile/DESIGN.md` | Retired Expo folder, not in Git |
| `submission/QC_DASHBOARD_POLISH.md` | `web/public/brand-mark.png`, `public-dashboard/public/brand-mark.png` | Never committed |

## Files to review in Git

No build outputs (`node_modules`, `.next`, `build`, `dist`, `DerivedData`), archives, private keys, signing files or service-account files are tracked. The largest tracked file is about 1.2 MB, and all large binaries sit in intended asset folders (`public-dashboard/public/media/`, `docs/images/`, `Phone App/iPhone App/PAWatershedWatch-Previews/`, `submission/brand/`).

| File | Note | Recommendation |
| --- | --- | --- |
| `.env.central-pa-watershed-dev` | Tracked on purpose through a `.gitignore` exception. Three keys: the publisher gate and two ArcGIS URLs. No credential. One URL names the private authoritative service, which refused anonymous access when last checked. | Keep. Do not add any other key to this file. |
| `Phone App/Android App/app/google-services.json`, `Phone App/iPhone App/PAWatershedWatch/PAWatershedWatch/GoogleService-Info.plist` | Firebase client configuration with API keys, tracked on purpose (see `.gitignore`). These keys identify the project; they are not secrets. | Owner check: confirm the keys carry app and API restrictions in Google Cloud. |
| `.github/workflows/ios-testflight-build13.yml` | Hardcodes the Apple team ID and App Store Connect issuer ID in `env`. Identifiers, not secrets. | Consider repository variables when the workflow is next touched. |
| `.github/workflows/ios-build12-bump.yml`, `ios-correction-sync-guard-patch.yml`, `ios-testflight-build13.yml` | One-time comment-triggered workflows from August and September, guarded by issue number, owner login and an exact command. Two have `contents: write`. | Retire after review, as release gate 6 already plans. |
| `.github/workflows/public-dashboard-visual-qa.yml`, `public-dashboard-ci.yml` | Push triggers name `final/public-dashboard-v1` and `integration/pa-watershed-watch-2026-09`, both merged and inactive. | Drop those push branches when the workflows are next edited. |
| `artifacts/system-status-2026-09-19/antigravity-audit.md` | Tracked although `/artifacts/` is ignored (added 2026-09-20). Contains only an emulator-domain test address and function names. | Keep as evidence or move to `docs/`; no privacy issue found. |
| `public-dashboard/public/media/penns-creek.webp` | No page references it. | Remove in a website change together with the README credit, after the owner's review. |
| `Phone App/iPhone App/PAWatershedWatch-Previews/*.png` | `docs/images/portfolio/README.md` says these show private-looking names, counts and old requirements. Not opened in this audit. | Owner review of what they show before the repository is presented publicly. |
| `Phone App/iPhone App/PAWatershedWatch/PAWatershedWatchUITests/WorkflowUITests.swift` | Contains literal test passwords. The test refuses to run unless the app is on the local emulators. | Keep; never reuse these values for a live account. |

Field photographs: none of the 47 WebP files contains an EXIF, XMP or ICC chunk, and none of the 47 AVIF files contains an EXIF block in its first 4 KB.

## Remote branches

34 remote branches. `origin/main` was last committed on 2026-10-20. The website branch `website/flagship-2026-11-28` is 23 commits ahead of `main` and was pushed to GitHub on 2026-11-28 for review. Recommendations only; nothing was deleted.

**Merged into `main` and inactive.** Candidates for deletion after the owner confirms. Keep any that a workflow or document names, or tag it first.

| Branch | Last commit |
| --- | --- |
| `release/ios-existing-app-v0.1.0-b10`, `release/ios-existing-app-v0.1.0-b12` | 2026-08-16 |
| `fix/ios-correction-pending-sync-guard` | 2026-08-16 |
| `final/public-dashboard-v1` (named in the visual QA workflow) | 2026-08-18 |
| `release/ios-existing-app-v0.1.0-b13` | 2026-09-14 |
| `agent/antigravity-public-verification`, `design/brand-system-overhaul`, `docs/final-publication-pass`, `docs/publication-ready-repository`, `docs/release-checklist-order`, `fix/qc-webpack-build` | 2026-09-28 |
| `integration/pa-watershed-watch-2026-09` (named in dashboard CI and several documents) | 2026-09-28 |
| `feat/android-account-completion-2026-10-16`, `feat/supervisor-feedback-2026-10-15` | 2026-10-16 |
| `feat/android-shared-brand-tokens-2026-10-20`, `fix/testflight-explicit-release-inputs-2026-10-20` | 2026-10-20 |

**Contained in the website branch, not yet in `main`.** Not stale: `design/watershed-watch-web-prototype` (2026-10-17) and `integration/final-2026-11` (2026-11-27). They will be covered once the website branch is merged.

**Commits found nowhere else.** Review before any cleanup; tag a branch before deleting it.

| Branch | Last commit | Commits not in `HEAD` |
| --- | --- | --- |
| `ops/asc-existing-app-audit` | 2026-08-15 | 30 |
| `ops/firebase-control` | 2026-08-15 | 9 |
| `concept/public-dashboard-codex-v2` | 2026-08-17 | 8 |
| `fix/codeql-nested-android-build` | 2026-08-17 | 2 |
| `codex/release-readiness` | 2026-09-28 | 11 |
| `agent/claude-firebase-readiness` | 2026-09-28 | 2 |
| `test/dashboard-firefox-readiness-2026-10-20` | 2026-10-20 | 3 |

**Equivalent changes already in `HEAD`.** `agent/claude-final-polish` (2026-09-27; its 8 commits match commits in `HEAD` by patch, and `docs/IOS_PRODUCT_CONTRACT.md` names it), `release/ios-existing-app-v0.1.0-b11` (2026-08-16) and `codex/ambitious-happy-path-2026-11-08` (2026-11-08) differ from `HEAD` only by merge commits.

**Archives.** Keep: `archive/stash-brand-marks`, `archive/stash-xcode-formatting` (2026-09-27), `archive/codex-happy-path-wip-2026-11-08` and `archive/repository-presentation-wip` (2026-11-20) hold saved work by design.

## Fixed on this branch

- `README.md` rewritten with evidence classes, schema 0.2.0, website routes and checks.
- `docs/README.md` rewritten as a current and historical index.
- `docs/website/WEBSITE.md` added.
- Dated notes added to `docs/ARCHITECTURE.md` and `docs/DATA_DICTIONARY.md`.

The other rows above are left for the owner to decide.

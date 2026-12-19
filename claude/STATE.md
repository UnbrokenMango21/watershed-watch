# Project state

Central record for the December 17 to 18 night run. Updated December 18, 2026. Live GitHub and CI are the truth; recheck before acting. Evidence for each item is in [docs/DELIVERY.md](../docs/DELIVERY.md) and the linked files.

## Pull requests

All are drafts. On Dec 19, with Parth's yes, #98, #99, #100 and #102 were merged into #94. Nothing else was merged, and nothing was deployed or changed in production. Parth merged #95 into main and #97 into #96 himself.

| PR | Branch | Base | What it holds | CI |
| --- | --- | --- | --- | --- |
| #93 | claude/research-workspace | main | Research workspace: roles, invitations, lab spreadsheet | green |
| #94 | chatgpt/workspace-release-hardening | #93 | Hardening, onboarding fixes, three rounds of review fixes, copy and accessibility polish | includes #98, #99, #100, #102 since Dec 19; recheck CI at the newest head |
| #96 | claude/public-science | main | Charts, siteMedians, qualified readings, dataset downloads, laptop overflow fix, home page copy | green |
| #98 | claude/journey-rehearsal | #94 | Emulator rehearsal, phone writes to dashboard data, 39 of 39 PASS | merged into #94 on Dec 19 (Parth's yes) |
| #99 | claude/backup-drill | #94 | Backup, verify and restore drill on emulators, 16 of 16 PASS | merged into #94 on Dec 19 (Parth's yes) |
| #100 | claude/ios-offline | #94 | iOS offline parity with Android, store upgrade test, recovery screen, correction draft reuse | merged into #94 on Dec 19 (Parth's yes) |
| #101 | claude/android-sync-followups | main | Android: correction draft reuse, desk-owned markers, paused account, safer empty-visit check | green (CI only, no device) |
| #102 | claude/release-runbook | #94 | docs/RELEASE_RUNBOOK.md: each production step with change, impact, check, rollback and the question to ask | merged into #94 on Dec 19 (Parth's yes) |

The final reviewer merged #98, #99 and #100 into the latest #94 head locally with no conflicts; the rehearsal passed 39 of 39 and the drill 16 of 16 on that merged tree.

Branches without a PR: `claude/review-security`, `claude/review-data`, `claude/review-round2`, `claude/review-science-ios` (independent reviewers' tests; their passing tests were moved into #94 and #96).

## Merge and release order

1. Read docs/RELEASE_RUNBOOK.md (now on #94).
2. Confirm the repo variables GCP_WORKLOAD_IDENTITY_PROVIDER and GCP_DEPLOY_SERVICE_ACCOUNT are absent, and that no App Hosting backend rolls out from main by itself. If either is set, merging #93 to main deploys through `.github/workflows/deploy-web.yml`, and it would not deploy the new workspace functions.
3. Give existing lab members lab access on the current page before the functions deploy.
4. Merge #98, #99 and #100 into #94 (or leave #98 and #99 as tooling), then #94 into #93, then #93 into main. Then #101 and #96 into main.
5. Deploy the named validation functions, the Firestore rules and the new `sender_uid` index together, then App Hosting `qc-console-dev`. Rules and the code that writes `returned_at` and `web_owned` must go out together.
6. Sign in as Volunteer, Lab member, Supervisor and Admin and check each.

Every merge, deploy, DNS change and role grant waits for Parth's yes on that one action.

## Verified, and how

- CI on each PR head (GitHub Actions): backend contracts and rules (Firestore and Storage emulators), Collector and independent review in Chrome with axe, QC web typecheck and build with the copy and contrast check, iOS on Xcode 26.6 and 27.0, Android native with emulator instrumentation, publication contract, public dashboard typecheck, build and visual QA at 375, 1024, 1280 and 1440 px with a scrollWidth check.
- Locally on Node 24 with emulators: rules 63, contracts 132, publication 30, collector 32, data integrity 47, review 26, profile 31, phone writes 11, account deletion 2, rehearsal 39, backup drill 16.
- Three independent review passes (security, data integrity, round two, plus charts and iOS). Every blocker they found is fixed and has a test.

## Not verified

- No physical phone. iOS and Android ran only in CI (unit tests and an Android emulator step). An emulator run is not a live test.
- No screenshots were looked at by a person. The sheet's new changed and conflict markers need a human look.
- No production check: no live data, DNS, mail delivery, ArcGIS or App Hosting was touched or read. The DNS lookup was blocked by the network here.
- The isolated test publisher used a recording stub. A real ArcGIS test layer does not exist yet.

## Open decisions for Parth or the lab

Science:
- What ND means, and the numeric rule for below-detection results (medians and charts exclude them and count them for now).
- Nitrate and phosphate conversion factors (14/62 and 31/95 differ slightly from atomic masses).
- Reviewer-imported visits land in Needs correction because the workbook has no analysis time. Confirm that route.
- Bare number under a heading in another unit than the saved one is refused. Confirm.
- Entering a 01:30 visit on the fall-back night is still refused.
- Data licence for downloads; whether to publish a time-known flag; whether exporting `public_observation_id` is fine.

Accounts and data:
- Deleted account: keep and redact shared drafts (current) or reassign them.
- Whether accounts with no profile or an unverified email may keep recording from the phone (they can now; paused accounts cannot).
- Real staff email addresses remain in Git history. Rewriting history is a separate decision.
- Set `PROTECTED_ADMIN_EMAILS` and `PROTECTED_REVIEWER_EMAILS` before deploy if you want that protection.
- Backups: daily managed backup or point-in-time recovery, a private bucket for Auth exports, who may restore, photo backups, a deletion log so a restore can reapply deletions, ArcGIS backup.
- A real isolated ArcGIS test layer and OAuth client for publisher rehearsal.

Production steps waiting for a yes (details in the runbook): confirm and grant the two lab staff accounts, delete the null MX record, grant lab access to current members, deploy functions and App Hosting.

## Later

Android and iOS physical-device runs (install over an existing build, airplane mode, reminders, paused and desk-owned refusals), notifications when the lab returns a visit, AI-assisted tools (needs Parth's decision before any private data reaches an AI service), a spacing-scale cleanup in the web app, and the unused tests/qc/identity-workflow.mjs, which still looks for removed labels.

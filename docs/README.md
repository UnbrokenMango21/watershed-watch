# Documentation

This index separates documents that describe the system as it is today from dated records that were accurate when written. Reviewed on 2026-12-13 against commit `88cc768`. A dated record is not deleted when it ages; it stays as evidence of what was true on its date.

When prose and code disagree, the machine-readable contracts in [`../config/`](../config) and the tests in [`../tests/`](../tests) win. Security rules in [`../firebase/`](../firebase) and server code in [`../functions/`](../functions), [`../validation/`](../validation) and [`../publication/`](../publication) are the real authorization and validation boundary.

Specific stale lines in current documents are listed in the [repository audit](REPO_AUDIT_2026-11-28.md).

## Start here

| Document | What it covers | Status |
| --- | --- | --- |
| [`../README.md`](../README.md) | What Watershed Watch is, status with evidence classes, how to run checks | Current, 2026-11-28 |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Trust boundaries, revision model, workflow states | Current. Written in August 2026; its measurement rule and publisher status are superseded, see the note at its top |
| [`ARCHITECTURE_OVERVIEW.md`](ARCHITECTURE_OVERVIEW.md) | One-page pipeline from phone to public dashboard | Current |
| [`website/WEBSITE.md`](website/WEBSITE.md) | Public website routes, components, photos, distribution status, build | Current, 2026-11-28 |
| [`website/PHOTO_ASSETS.md`](website/PHOTO_ASSETS.md) | Field photograph derivatives and captions used on the website | Current, 2026-11-28 |
| [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) | Shared brand tokens, status grammar and how each surface consumes them | Current, 2026-10-20 |
| [`RUNBOOK.md`](RUNBOOK.md) | Monthly checklist, deploys, backups, web addresses, releases, people, sites, imports, incidents | Current, 2026-12-13 |
| [`ROADMAP.md`](ROADMAP.md) | What is live and what is left to finish, each with an exit test | Current, 2026-12-13 |
| [`ENGINEERING_COCKPIT.md`](ENGINEERING_COCKPIT.md) | Local workspace, `scripts/dev.sh` commands, Firebase MCP, worktree rules | Current, 2026-11-20 |

## Science and data contracts

| Document | What it covers | Status |
| --- | --- | --- |
| [`SCIENTIFIC_SCHEMA_RECONCILIATION_2026-10-15.md`](SCIENTIFIC_SCHEMA_RECONCILIATION_2026-10-15.md) | Schema 0.2.0: optional measurements, required site observations, lab analysis stage | Current contract, dated 2026-10-15 |
| [`SUPERVISOR_QUESTIONS.md`](SUPERVISOR_QUESTIONS.md) | Open scientific decisions and what the software does today | Current register, 2026-10-16 |
| [`QUALITY_SCORE.md`](QUALITY_SCORE.md) | Quality score semantics (version 1.0.0) | Current reference; `config/quality_score.json` is authoritative |
| [`DEFERRED_MEDIA_FEATURE.md`](DEFERRED_MEDIA_FEATURE.md) | Decision to keep photo, audio and media capture out of the release | Current decision |
| [`SITE_COORDINATE_PROPOSALS.md`](SITE_COORDINATE_PROPOSALS.md) | Private workflow for proposing site coordinate corrections and new sites | Current, 2026-10-15 |
| [`REAL_SITE_IMPORT_PLAN.md`](REAL_SITE_IMPORT_PLAN.md) | How the program's workbook will be reconciled into the site catalog | Current plan, still waiting on the workbook |
| [`DATA_DICTIONARY.md`](DATA_DICTIONARY.md) | Field definitions and provenance (version 0.1.1 draft) | Historical. Predates the native workflow and schema 0.2.0; see its note |

## Review, publication and operations

| Document | What it covers | Status |
| --- | --- | --- |
| [`PHASE12_ARCGIS_PUBLICATION.md`](PHASE12_ARCGIS_PUBLICATION.md) | Approved-only publication contract, public views, privacy verifier | Current contract; status lines are a 2026-09-25 snapshot |
| [`QC_CONSOLE_RUNBOOK.md`](QC_CONSOLE_RUNBOOK.md) | Running and operating the QC Console | Current, 2026-10-16 |
| [`QC_REVIEWER_GUIDE.md`](QC_REVIEWER_GUIDE.md) | How reviewers use the console (also shown at `/help`) | Current, 2026-09-28 |
| [`PHYSICAL_IPHONE_HAPPY_PATH_2026-09-28.md`](PHYSICAL_IPHONE_HAPPY_PATH_2026-09-28.md) | Operator runbook for one real observation end to end | Pending human gate. Written for build 17 and the 0.1.0 contract |
| [`ARCGIS_LEGACY_INVENTORY.md`](ARCGIS_LEGACY_INVENTORY.md) | Read-only profiling of the older ArcGIS dataset | Reference runbook, 2026-08-16 |

## Roadmap and release

| Document | What it covers | Status |
| --- | --- | --- |
| [`../project-control/RELEASE_GATES.md`](../project-control/RELEASE_GATES.md) | Finish and publish checklist with linked evidence | Snapshot, 2026-09-25. Open items still apply |
| [`IOS_1.0_RELEASE_CHECKLIST.md`](IOS_1.0_RELEASE_CHECKLIST.md) | Human release, privacy and TestFlight gates for iOS 1.0 | Snapshot, 2026-09-28 |
| [`IOS_1.0_RELEASE_NOTES.md`](IOS_1.0_RELEASE_NOTES.md) | Draft notes for 1.0.0 (17) | Snapshot, 2026-09-28 |
| [`IOS_PRODUCT_CONTRACT.md`](IOS_PRODUCT_CONTRACT.md) | Collector behavior and terms that Android must match | Snapshot of the 1.0 (0.1.0) contract, 2026-09-27. Required-measurement and verification rules are superseded by schema 0.2.0 |
| [`PROJECT_METRICS.md`](PROJECT_METRICS.md) | Dated, source-linked claim ledger | Snapshot, evidence cutoff 2026-09-28 |
| [`PORTFOLIO_SUMMARY.md`](PORTFOLIO_SUMMARY.md) | Reusable project descriptions | Snapshot, 2026-09-28 |

## Dated records

These were accurate on their date and are kept as evidence. Do not read them as current status.

| Document | Date | Content |
| --- | --- | --- |
| [`PROJECT_EVOLUTION.md`](PROJECT_EVOLUTION.md) | 2026-09-13 | How the project moved from spreadsheets to the native workflow |
| [`PROJECT_TIMELINE.md`](PROJECT_TIMELINE.md) | 2026-09-24 | Summer and Fall implementation timeline |
| [`PUBLICATION_SUMMARY.md`](PUBLICATION_SUMMARY.md) | 2026-09-24 | Short publication subsystem summary |
| [`PHASE11_RELEASE_LOCK.md`](PHASE11_RELEASE_LOCK.md) | 2026-09-25 | Phase 11 release evidence (Build 13 era) |
| [`VERIFICATION_REPORT.md`](VERIFICATION_REPORT.md) | 2026-09-25 | Release verification results |
| [`PUBLIC_VERIFICATION_CHECKPOINT_2026-09-28.md`](PUBLIC_VERIFICATION_CHECKPOINT_2026-09-28.md) | 2026-09-28 | Read-only dashboard and ArcGIS verification |
| [`IDENTITY_ACCOUNT_AUDIT_2026-10-15.md`](IDENTITY_ACCOUNT_AUDIT_2026-10-15.md) | 2026-10-15 | Read-only identity and account safety check |
| [`DEPENDENCY_SECURITY_2026-10-15.md`](DEPENDENCY_SECURITY_2026-10-15.md) | 2026-10-15 | Dependency advisory audit |
| [`GIS_PROVENANCE_2026-10-15.md`](GIS_PROVENANCE_2026-10-15.md) | 2026-10-15 | Reference geography sources and checks |
| [`SUPERVISOR_IMPLEMENTATION_2026-10-15.md`](SUPERVISOR_IMPLEMENTATION_2026-10-15.md) | 2026-10-15 | Implementation ledger for the October supervisor directive |
| [`AUTH_PROVIDER_READINESS_2026-10-16.md`](AUTH_PROVIDER_READINESS_2026-10-16.md) | 2026-10-16 | Sign-in provider configuration readiness |
| [`GIT_BRANCH_AUDIT_2026-10-16.md`](GIT_BRANCH_AUDIT_2026-10-16.md) | 2026-10-16 | Branch reconciliation audit |
| [`RELEASE_PLAN_2026-10-16.md`](RELEASE_PLAN_2026-10-16.md) | 2026-10-16 | Supervisor feedback release plan (approval required, not run) |
| [`WEBSITE_DESIGN_DIRECTION_2026-10-17.md`](WEBSITE_DESIGN_DIRECTION_2026-10-17.md) | 2026-10-17 | Website and motion design direction for the prototype branch |
| [`WEBSITE_HANDOFF_2026-10-17.md`](WEBSITE_HANDOFF_2026-10-17.md) | 2026-10-17 | Website, loading and motion handoff for the prototype branch |
| [`REPO_AUDIT_2026-11-28.md`](REPO_AUDIT_2026-11-28.md) | 2026-11-28 | Stale docs, link check, tracked files and stale branches |

## Images and semester records

- [`images/portfolio/README.md`](images/portfolio/README.md): provenance of portfolio screenshots (2026-09-28).
- [`images/website-2026-10-17/README.md`](images/website-2026-10-17/README.md): website screenshots from the prototype branch (2026-10-17). They predate the flagship pages.
- [`semester/WORK_RECORD.md`](semester/WORK_RECORD.md) and the weekly files in [`semester/`](semester): semester work record. Planned hours are not verified hours.

## Other folders

- [`../project-control/`](../project-control): release gates, test matrix, evidence index and agent task ledger. Most files are dated September 2026 snapshots. `project-control/DESIGN_SYSTEM.md` is an older table superseded by [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md).
- [`../submission/`](../submission/README.md): curated semester hand-in material from September 2026 and the archived brand package.
- [`../brand/README.md`](../brand/README.md): Watershed Watch logo and motion kit.
- [`../public-dashboard/README.md`](../public-dashboard/README.md): package notes for the public website and dashboard.

## Historical designs

The Expo/React Native collector, Webflow and ArcGIS Workflow Manager as a required QC system are not part of the current system. Their records live in Git history and tags (for example `history-phase11-mobile-v1-2026-08-12`). Documents that still describe them carry a Historical note at the top.

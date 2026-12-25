# Engineering ledger

## December 25, 2026

Claude, branch `integration/rc-2026-12-25`, worktree from `main` `6a1917a`. Merged #94, #101 and #96 locally and added four fix commits and the runbook correction. Tested code `06465a5`. Local only, nobody else writes to it. Next: push it as one draft pull request for full CI, after the owner's yes. [Report](RELEASE_CANDIDATE_2026-12-25.md).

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

# Roadmap and release status

December 26, 2026 · [Evidence](DELIVERY.md) · [Runbook](RUNBOOK.md) · [People and responsibilities](ARCHITECTURE_OVERVIEW.md)

## Order of work, December 26, 2026

From the [audit](ENGINEERING_LEDGER.md#audit-against-december-16-december-26-2026). Each row can be done without the ones below it.

| # | Work | Who starts it | Done when |
| --- | --- | --- | --- |
| 1 | Put [#109](https://github.com/UnbrokenMango21/watershed-watch/pull/109) live | Owner says yes | The workspace states the merged commit and the public counts are unchanged |
| 2 | A second owner for Firebase, GitHub, Apple, Google Play, the domain and Wix | Owner names a person | [Handover plan](https://github.com/UnbrokenMango21/watershed-watch/pull/107) followed once by that person |
| 3 | Daily backups and one restore drill | Owner approves the cost and target | A restored copy passes `scripts/backup` checks |
| 4 | Lab access for the lab, by name | Owner names each person | Each signs in and opens Data |
| 5 | The five lab rules in `config/lab_policy.json` | Lab | Each has a rule, a date and a name. Then the hold is replaced by the rule |
| 6 | Import the December workbook | Owner, after 4 | 304 drafts, 13 held rows decided, second person reviews |
| 7 | Phone builds with sample status, returned visits and the update notice (#107, #109) | Owner uploads | Testers have them. One outing in airplane mode on each kind of phone |
| 8 | Email when a visit is returned or a sample is assigned | Owner chooses a mail provider | A real message reaches a real inbox |
| 9 | Push on phones | Owner makes the Apple key | A return shows on a locked phone within a minute |
| 10 | Search every visit from the sheet, not only those loaded | Engineering, when the archive passes about 1,000 visits | The scale test finds an old visit in one step |
| 11 | Two results for one measurement, and published ND | Engineering, after 5 | Data format change with its own review |
| 12 | A person tries the workspace with a screen reader | Lab | Findings fixed or recorded |

Six visits have not moved since August: two resubmitted, one submitted and three approved. The lab decides whether to finish or close them.

## What the team can use

| State | Surface | Evidence and boundary |
| --- | --- | --- |
| Live | [Public site](https://watershedwatch.app/) and [dashboard](https://watershedwatch.app/dashboard) | New home page with live flow and temperature readings. Approved views, map, charts, table and exports. [Public counts and dates](PROJECT_METRICS.md). |
| Live | [Collector](https://review.watershedwatch.app/collect) and [review](https://review.watershedwatch.app/) | One private deployment. Personal drafts, lab collaboration, flow, sediment, comparison, correction and independent review. The public [collector shortcut](https://watershedwatch.app/collect) and [collect.watershedwatch.app](https://collect.watershedwatch.app/) redirect here. |
| Live | Firebase and ArcGIS | Authentication, active rules, validation, review and publisher checked. A verified publisher deployment does not prove a new live publication. No records were created for verification. |
| Verified | Native to desktop | Simulator and emulator → Chrome lab → independent reviewer → isolated publisher → phone relaunch. No physical field test of these candidates recorded. |
| Internal beta | iPhone | TestFlight 1.0.0 (21) includes field handoff. [Apple readback](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49728155473) confirms internal testing. The owner reports external testing configured and invitations sent on December 16. Apple's beta review result has not been read back. Expires March 15, 2027. |
| Release candidate | Android | 1.0.2 (10002) release bundle built from `3d0fde3`. Requires the existing upload key and Play internal track verification. No store rollout claimed. |

The application release combines [#82](https://github.com/UnbrokenMango21/watershed-watch/pull/82) through [#88](https://github.com/UnbrokenMango21/watershed-watch/pull/88). [December 16 readback](DELIVERY.md#december-16-release-handover) confirmed full traffic on the private `907ace9` release and the public `5108833` release. The four changed functions came from the #82 release and Firestore rules from #83. The automatic deployment jobs skipped. Verify serving traffic after any later merge. The public site then moved to `3337c5e` ([#91](https://github.com/UnbrokenMango21/watershed-watch/pull/91)) on December 16. See [the home page release](DELIVERY.md#december-16-home-page).

## Decisions and exit checks

| State | Item | Evidence needed to close |
| --- | --- | --- |
| Human gate | Lab access | Confirm each account and grant only the intended lab membership. Keep an independent reviewer available. Confirm the shared visit under separate authorized accounts. |
| Closed | Dedicated collector address | `collect.watershedwatch.app` resolves, serves HTTPS and redirects to the private collector. Checked December 16. |
| Human gate | Workbook | Check the flagged published reading against the field notebook first. Resolve station identity, nutrient basis, below-detection handling, questionable values, missing times and corrections. Stage only confirmed drafts. Require independent review. |
| Human gate | Older phone builds | The new Firestore rules are live. Corrections from iPhone builds before 21 and Android builds before 10002 are refused, so testers need to update. |
| Human gate | Physical devices | Install the intended test builds through the authorized channels. Check location, offline recovery and handoff with an approved protocol. |
| Human gate | [Recovery drill](https://github.com/UnbrokenMango21/watershed-watch/issues/37) | Authorize and verify a restricted restore to a separate target. Keep the live database untouched. |
| Deferred | Media capture and public store release | Each needs a privacy review and its own acceptance evidence. Field photography on the website is curated separately. |
| Deferred | Broader operations | Automatic deployment identity, historical test retention, secondary ownership and data licensing require owner decisions. Retired test visits stay excluded from the normal queue. |

Past proposals and [scientific questions](SUPERVISOR_QUESTIONS.md) remain available for context. Keep the published feed separate from later lab work. The owner approved the new home page on December 16. It is [live](DELIVERY.md#december-16-home-page).

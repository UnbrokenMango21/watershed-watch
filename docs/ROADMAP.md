# Release status

December 25, 2026 · [Evidence](DELIVERY.md) · [Runbook](RUNBOOK.md) · [People and responsibilities](ARCHITECTURE_OVERVIEW.md)

## Next release

[#103](https://github.com/UnbrokenMango21/watershed-watch/pull/103) was merged and released on December 25. [#104](https://github.com/UnbrokenMango21/watershed-watch/pull/104) followed the same day with chosen downloads, web locations, overdue sites and alerts. Next: phone builds 22 and 10003, and the Wix website. [Ledger](ENGINEERING_LEDGER.md).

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
| Human gate | Ownership | One person owns the Firebase project and the repository. Add a second owner, then follow the [handover plan](HANDOVER_PLAN.md). |
| Human gate | Alerts, App Check, second sign-in step | Prepared in the [handover plan](HANDOVER_PLAN.md). Each waits for the owner. |
| Human gate | [Recovery drill](https://github.com/UnbrokenMango21/watershed-watch/issues/37) | Authorize and verify a restricted restore to a separate target. Keep the live database untouched. |
| Deferred | Media capture and public store release | Each needs a privacy review and its own acceptance evidence. Field photography on the website is curated separately. |
| Deferred | Broader operations | Automatic deployment identity, historical test retention, secondary ownership and data licensing require owner decisions. Retired test visits stay excluded from the normal queue. |

Past proposals and [scientific questions](SUPERVISOR_QUESTIONS.md) remain available for context. Keep the published feed separate from later lab work. The owner approved the new home page on December 16. It is [live](DELIVERY.md#december-16-home-page).

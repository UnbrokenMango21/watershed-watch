# Watershed Watch roadmap

Updated 2026-12-13 at `88cc768`. The [release gates](../project-control/RELEASE_GATES.md) record what has been proven; the [runbook](RUNBOOK.md) says how to operate what exists. The September version of this page is in Git history.

## Where it stands

| Part | State |
| --- | --- |
| Public data | 103 approved visits at five sites are public. A check every six hours confirms the public views expose only allowlisted fields. |
| Website and dashboard | Live at watershedwatch.app: one large chart with a picker, table, CSV download and Listen; link previews; support page. |
| Review console | Live at review.watershedwatch.app: grouped by site, real names, spreadsheet upload, site history beside each reading, revision compare, sampling calendar, county and watershed from map data. |
| iPhone | Build 20 in TestFlight: GPS keeps the best fix and selects the site you're at. |
| Android | GPS and distance sort merged (#80); needs its next Play internal build. |
| Operations | Deploys run from the Mac script; automatic deploys are written but switched off until the Google identity is approved. Weekly backups since September. |

## To finish

Each item has the test that says it is done.

| Work | Done when |
| --- | --- |
| Android build with #80 on Play internal testing | A tester installs it and the site list starts with the nearest site |
| Supervisor decisions (below-detection results, data license, QR bottle labels, field checklist, second account owner, collector-started corrections) | Each one is recorded in [SUPERVISOR_QUESTIONS.md](SUPERVISOR_QUESTIONS.md) with what the software does about it |
| Field photos, if the supervisor wants them for this release | A photo taken at the stream reaches the review console, and nothing about it is public |
| Archive the 8 test submissions still in the review queue (owner approval) | They appear in no history or queue, and the audit trail says why |
| Old built-in web addresses redirect to the real domains (owner approval) | `*.hosted.app` answers with a 301 to watershedwatch.app or review.watershedwatch.app |
| Beta round with the lab | Every tester has submitted at least one visit, and their feedback is in one list |
| App Store Connect page complete: screenshots, App Privacy answers, review contact, demo account | The version page saves with no missing fields |
| Automatic deploys and daily backups (owner approval) | A merge to `main` deploys by itself, and one practice restore has worked |
| Handover | The lab has a second owner on the Apple, Google and Firebase accounts, and the runbook has been walked through once |

## After completion

The longer list (guided visits, QR chain of custody, detection limits, citable dataset releases, community features) is in the project's future roadmap. Changes after completion come from beta feedback, as small reviewed pull requests.

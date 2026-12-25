# System inventory

What Watershed Watch is made of, checked December 25, 2026. Status of each request: [engineering ledger](ENGINEERING_LEDGER.md).

## Where a reading goes

Phone or web form or workbook → Firestore draft → submitted revision → automatic checks → a second person decides → approved revision copied to ArcGIS → public dashboard and downloads.

Firestore holds the record. ArcGIS holds only approved copies. The public site can read only the public ArcGIS views.

## Parts

| Part | Where | Role |
| --- | --- | --- |
| Private workspace | `web/`, App Hosting `qc-console-dev`, review.watershedwatch.app | Collector, review, calendar, import, export, people |
| Public site and dashboard | `public-dashboard/`, App Hosting `public-dashboard-dev`, watershedwatch.app | Map, charts, downloads, current home page |
| Wix website | Wix Studio, "Watershed Watch" | New public pages, edited in Wix. Not published. Holds no research data |
| iPhone app | `Phone App/iPhone App/` | Next build 22 |
| Android app | `Phone App/Android App/` | Next build 10003 |
| Server functions | `functions/index.mjs`, code in `profile/`, `validation/`, `publication/` | The only place roles and reviews are enforced, with the rules |
| Database rules | `firebase/firestore.rules` | Refuse anything the functions do not allow |
| Research database | Firestore `(default)` | Weekly backups, deletion protection |
| Approved maps | ArcGIS Online | Written only by the publisher |

## Functions

`collectorWorkspace` lab records and import. `initializeMyAccount` first sign-in. `managePeopleAccess` levels, invitations, confirming a person. `requestMyReviewerAccess` and `decideReviewerMembership` reviewer requests. `importWorkbook` supervisor import. `proposeSiteCoordinates`, `decideSiteCoordinates` and `lookupSiteGeography` site positions. `sendSubmissionMessage` discussion. `updateMyDisplayName` and `deleteMyAccount` own account. `validateSubmittedObservation` checks on submit. `publishApprovedObservation` approved copies to ArcGIS, registered only when its switch and address are set.

## Collections

`users`, `reviewerDisplayProfiles`, `reviewerAccessRequests`, `siteCatalog`, `siteCoordinateProposals`, and `submissions` with `revisions` (`measurements`, `attachments`, `validationFlags`), `audit`, `messages` and `internalNotes`. Anything else is refused.

## Who can do what

| Entry point | Volunteer | Lab member | Supervisor | Administrator |
| --- | --- | --- | --- | --- |
| Phone app, own visits | Yes | Yes | Yes | Yes |
| Collector on the web | No | Yes | Yes | Yes |
| Review and calendar | No | No | Yes, never own edits | Yes, never own edits |
| People and roles | No | No | No | Yes |

The server checks each call. Older phone builds meet the same rules.

## Duplicated, outdated or unused

| Item | State |
| --- | --- |
| Home page in `public-dashboard/` | Serves today. The Wix site replaces it when the domain moves. The dashboard stays |
| `profile/roles.mjs` and `web/lib/roles.mjs` | Deliberate copies. A test compares them |
| Supervisor import and Collector import | Same reader. The supervisor page refuses a file with any problem row. The Collector holds only those rows. Use the Collector for lab workbooks |
| `firebase/storage.rules` and photo attachments | No bucket exists. Photos are not collected |
| `design/stream-homepage` branch | Reference for the Wix design. Not for merging |
| Seven older Wix sites | Not part of this project's website. Untouched |
| Backend IDs ending in `-dev` | They are production. Renaming them would break addresses |

## Automatic checks

`PA Watershed Watch CI`, `Android native`, `Public Dashboard CI` and `Visual QA`, `ArcGIS Publication CI`, `Journey rehearsal`, `Backup and Restore Drill`, `CodeQL`, and `Public safety and uptime`, which watches the live public data. Merging never deploys.

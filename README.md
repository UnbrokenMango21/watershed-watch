# Watershed Watch

![Watershed Watch](brand/logo/watershed-watch-horizontal.svg)

**Stream water quality in Central Pennsylvania, collected in the field and reviewed before it is published.**

[Website](https://watershedwatch.app) · [Water Quality Dashboard](https://watershedwatch.app/dashboard) · [Research](https://watershedwatch.app/research) · [QC Console (team only)](https://review.watershedwatch.app)

Watershed Watch helps the [Water Quality Management (WaQuM) Lab](https://sites.psu.edu/waqumlab/) in Penn State's Department of Agricultural and Biological Engineering track the health of local streams. Researchers wade in through the seasons, measure things like temperature, oxygen and nutrients, and share what they find with anyone who is curious.

Every reading is checked by a person before it appears in public, and nothing a researcher entered is ever overwritten. You can always see what was measured, what changed and who approved it.

## How a reading becomes public

```mermaid
flowchart LR
  subgraph field["In the field"]
    direction TB
    IOS["iPhone app"]
    AND["Android app"]
    WB["Lab spreadsheet"]
  end
  subgraph team["Behind the scenes"]
    direction LR
    STORE["Saved and locked"] --> CHECK["Automatic checks"] --> REVIEW["A researcher reviews"]
  end
  subgraph public["In public"]
    direction LR
    MAP["Published map data"] --> SITE["Website and dashboard"]
  end
  field --> STORE
  REVIEW -- "needs a fix" --> STORE
  REVIEW -- "approved" --> MAP

  classDef box fill:#f3f1ea,stroke:#2f5d4a,color:#1d2b24
  class IOS,AND,WB,STORE,CHECK,REVIEW,MAP,SITE box
  style field fill:#e7efe9,stroke:#9bb8a8
  style team fill:#f6f3ec,stroke:#c9bfa8
  style public fill:#e6eef3,stroke:#9fb6c6
```

1. **Collect.** At a stream, a researcher records the visit in the phone app: the site, the conditions and whatever they measured. It saves on the phone first, so a weak signal never loses a visit. Older lab results come in from the lab's spreadsheet the same way.
2. **Lock.** Once a visit is submitted it can't be edited. A fix is saved as a new version, and the original is kept.
3. **Check.** The system looks for missing details, unit mix-ups and unusual values, and flags them for the reviewer. It never changes the numbers.
4. **Review.** A researcher approves the visit, sends it back for a fix, or rejects it.
5. **Publish.** Only approved visits go public, and only their public details. Names, notes and private site locations stay inside the project.
6. **Explore.** Anyone can open the [dashboard](https://watershedwatch.app/dashboard), find a site on the map, follow its readings over time and download them. No account is needed.

## Where things stand (December 2026)

- **October 2026:** the field form was updated to the lab supervisor's latest requirements.
- **November 2026:** the iPhone app went into TestFlight testing and the Android app onto Google Play internal testing. Neither is publicly listed yet.
- **30 November 2026:** the first real data went public: 103 lab visits from February to September 2025 at five monitoring sites, each one reviewed before publishing. Sites appear publicly as "Sampling Site 1" to "Sampling Site 5".
- **Early December 2026:**
  - The dashboard got one large chart with a picker, a table view, CSV downloads and a "Listen" mode.
  - Reviewers can now upload the lab spreadsheet directly, see each site's past readings beside a new value, compare corrected versions side by side, and plan visits on a sampling calendar.
  - New sites get their county and watershed from USGS and Census map data.
  - The iPhone app (build 20) keeps the best GPS fix and selects the site you're standing at. The same change is merged for Android and goes out with its next build.
- **Next:** feedback from the beta round with the lab, field photos, and public app store listings.

## Public website

The public site is the Next.js app in `public-dashboard/`. Structure, components, photographs and build steps are in [docs/website/WEBSITE.md](docs/website/WEBSITE.md).

| Route | Purpose |
| --- | --- |
| `/` | Research-led introduction, the dashboard, why stream health matters, a gallery preview and links for the field team |
| `/research` | The WaQuM Lab's research themes, current projects and selected publications, with attribution |
| `/gallery` | Field photographs with captions and a full-screen viewer |
| `/dashboard` | The interactive ArcGIS map, site list, site detail and time series, reading only the public views |
| `/how-it-works` | Collect, review, publish and explore as a visual sequence, with methodology details and what stays private |
| `/about` | Who it is for, what it is not, where the map data comes from, status and acknowledgments |
| `/get-the-app` | Distribution status for iPhone and Android, from `public-dashboard/lib/site/distribution.ts` |
| `/privacy` | What the website, dashboard and field app collect, account deletion, and what gets published |
| `/accessibility` | How the site is built for accessibility, the map's limits and testing so far |

## Screens

| Public dashboard | Review console (private site name blurred) |
| --- | --- |
| ![Public dashboard with the map, latest readings and a temperature chart for Sampling Site 1](public-dashboard/public/media/dashboard-real.webp) | ![A published lab record in the review console](public-dashboard/public/media/interface/qc-real-record.webp) |

## Repository map

| Path | Contents |
| --- | --- |
| [`Phone App/iPhone App/PAWatershedWatch`](Phone%20App/iPhone%20App/PAWatershedWatch) | SwiftUI field app with unit and UI tests (Xcode) |
| [`Phone App/Android App`](Phone%20App/Android%20App) | Kotlin and Jetpack Compose field app (Gradle, Android Studio) |
| [`firebase`](firebase) | Firestore and Storage security rules, Firestore indexes |
| [`functions`](functions) | Cloud Functions entry point (`index.mjs`) |
| [`validation`](validation), [`profile`](profile) | Server validation engine; profile, access, discussion and site coordinate logic |
| [`web`](web) | Private QC Console for reviewers and administrators |
| [`publication`](publication) | Server-side, approved-only ArcGIS publisher |
| [`public-dashboard`](public-dashboard) | Public website and dashboard |
| [`config`](config) | Versioned contracts: collection protocol, measurement catalog, validation rules, workflow states, publication schema, brand tokens |
| [`tests`](tests) | Contract, rules, validation, review, publication, profile and brand tests |
| [`brand`](brand) | Watershed Watch logo kit and motion sources |
| [`scripts`](scripts) | `dev.sh` command wrapper, the supervisor workbook import, and provisioning, verification and seeding tools |
| [`.github/workflows`](.github/workflows) | CI (web, backend, iOS, Android), CodeQL, dashboard visual QA, the public safety check, TestFlight releases and the (switched-off) automatic deploy |
| [`docs`](docs/README.md) | Architecture, runbooks, design system, roadmap and dated records |
| [`project-control`](project-control) | Release gates, test matrix and evidence index |
| [`submission`](submission) | Curated semester hand-in material and the archived brand package |

## Run the checks

Requirements: Node 24. Java 21 or newer for the Firebase emulators. macOS with Xcode for iOS. The Android SDK for Android.

```bash
npm ci                           # root tools and the Firebase emulator suite
bash scripts/dev.sh doctor       # repository and toolchain identity (calls xcodebuild, so macOS)
bash scripts/dev.sh contracts    # contract, publication and provisioning privacy tests
bash scripts/dev.sh emulators    # rules, validation, review, trigger and profile suites
bash scripts/dev.sh web-checks   # dashboard tests, typechecks and builds for both websites
bash scripts/dev.sh android      # Android unit tests, lint and debug build
bash scripts/dev.sh ios          # iOS simulator tests
bash scripts/dev.sh ios-ui       # iOS UI workflow against local emulators
```

`web-checks` expects `npm ci` to have been run in `web/` and `public-dashboard/` first. All automated identities and data live in the local Firebase emulators. To preview the public site, run `npm run dev -- -p 3007` in `public-dashboard/` and open `http://localhost:3007/`.

## Privacy

- Public views exclude collector and reviewer identities, notes, private site labels and workflow IDs.
- Secrets, local environment files, build outputs and raw ArcGIS inventory stay out of Git. The tracked `.env.central-pa-watershed-dev` holds only non-secret deployment settings, and the native apps' Firebase client configuration files are tracked on purpose.
- Field photographs on the website have their metadata stripped, and their captions never name a site, landowner or exact place.

## Documentation

- [Documentation index](docs/README.md), with current and historical documents marked
- [Architecture](docs/ARCHITECTURE.md) and [publication contract](docs/PHASE12_ARCGIS_PUBLICATION.md)
- [Public website](docs/website/WEBSITE.md) and [field photographs](docs/website/PHOTO_ASSETS.md)
- [Design system](docs/DESIGN_SYSTEM.md)
- [Runbook](docs/RUNBOOK.md): the monthly checklist, deploys, releases, people, sites and what to do when something breaks
- [QC Console runbook](docs/QC_CONSOLE_RUNBOOK.md) and [reviewer guide](docs/QC_REVIEWER_GUIDE.md)
- [Engineering cockpit](docs/ENGINEERING_COCKPIT.md) and [agent instructions](AGENTS.md)
- [Release gates](project-control/RELEASE_GATES.md) and [roadmap](docs/ROADMAP.md)
- [Supervisor question register](docs/SUPERVISOR_QUESTIONS.md)
- [Repository audit, 2026-11-28](docs/REPO_AUDIT_2026-11-28.md)
- [Engineering ledger](docs/ENGINEERING_LEDGER.md) for current ownership between agents

## Technical notes

These are for people working on the code.

- **Architecture.** Native SwiftUI (iPhone) and Kotlin/Jetpack Compose (Android) apps write to Firebase Authentication and a private Firestore database. A Cloud Function validates each submission against versioned rules in `config/`. Reviewers work in the private Next.js console in `web/`. The server publisher in `publication/` sends approved records to a private ArcGIS service, and the public site in `public-dashboard/` reads only restricted, anonymous ArcGIS views.
- **Records are permanent.** A submitted revision is immutable. A correction creates revision N+1 and keeps N. Firestore rules stop collectors from writing validation, review, audit or publication fields, and a reviewer can't decide on their own submission.
- **Publishing.** Only the current approved revision can publish, and approval is tracked separately from publication success. The public site checks every view against an exact field allowlist and fails closed on anything unexpected. It never falls back to demo data.
- **Scientific contract.** New submissions use schema 0.3.0 (supervisor email, 2026-10-20): Water Clarity replaces Water Color, Precipitation is added, and air temperature, riparian buffer and organization are optional. No numeric measurement is mandatory. Visual observations are required before final submission and allow Unknown. Revisions on 0.1.0 and 0.2.0 keep their original rules until retired. See [`firebase/firestore.rules`](firebase/firestore.rules), [`config/collection_protocol.json`](config/collection_protocol.json) and the [schema reconciliation](docs/SCIENTIFIC_SCHEMA_RECONCILIATION_2026-10-15.md).
- **Spreadsheet import.** Reviewers use **Import spreadsheet** in the review console (the `importWorkbook` function in [`profile/workbook_import.mjs`](profile/workbook_import.mjs)); [`scripts/import_workbook.mjs`](scripts/import_workbook.mjs) is the command-line route. Both use the engine in [`workbook/`](workbook), which maps every column to the measurement catalog and every site to the catalog exactly, and writes nothing unless every row passes. Each row becomes an ordinary submission that records its file, sheet and row.
- **Release evidence.** Dated test and deployment evidence lives in the [metrics ledger](docs/PROJECT_METRICS.md) and [release gates](project-control/RELEASE_GATES.md), not in this page.

## Stack

SwiftUI and SwiftData. Kotlin and Jetpack Compose. Firebase Authentication, Firestore, Cloud Functions (Node 24) and App Hosting. Next.js and React. ArcGIS Maps SDK for JavaScript, Calcite and ArcGIS Online hosted feature services. GitHub Actions and CodeQL.

## Credits and License

Designed and built by Parth Chougule, undergraduate researcher in the WaQuM Lab, with guidance from Dr. Femeena Pandara Valappil. Field photographs come from the lab's field work. This repository is not an official Penn State or WaQuM Lab publication.

Code is released under the [MIT License](LICENSE).

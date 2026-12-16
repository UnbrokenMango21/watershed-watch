# Project map

[GitHub main](https://github.com/UnbrokenMango21/watershed-watch) holds the shared history. Start with [release status](docs/ROADMAP.md) and the [engineering guide](docs/ENGINEERING_COCKPIT.md). Check the selected worktree, branch and diff before editing. A merge, a live rollout and a distributed mobile build each have their own evidence.

| Work | Source | Start with |
| --- | --- | --- |
| iPhone field collection | [Phone App/iPhone App](Phone%20App/iPhone%20App) | SwiftUI project in Xcode |
| Android field collection | [Phone App/Android App](Phone%20App/Android%20App) | Compose project and Gradle wrapper in Android Studio |
| Desktop lab workflow | [web/app/collect](web/app/collect) | List, editor, compare and import |
| Shared access and changes | [profile](profile) and [workbook](workbook) | Collector service, membership, scientific edits and visit matching |
| Review and administration | [web](web) | Review API, decision logic, site proposals and lab grants |
| Scientific checks | [validation](validation) and [config](config) | Validation engine, measurement catalog and quality rules |
| Private backend | [firebase](firebase) and [functions](functions) | Rules, indexes and function registration |
| Approved publication | [publication](publication) | Eligibility, transformation, leases and ArcGIS readback |
| Public site and map | [public-dashboard](public-dashboard) | Next.js routes and restricted ArcGIS reader |
| Visual identity | [brand](brand), [design system](docs/DESIGN_SYSTEM.md) | Shared mark, motion and generated tokens |
| Evidence and maintenance | [docs](docs/README.md), [tests](tests), [scripts](scripts) | Handoff, release record, runbook, checks and diagram sources |
| Earlier milestones | [project-control](project-control), [submission](submission) | Dated release gates and semester hand-in material |

Run `bash scripts/dev.sh doctor` for a toolchain check. The IntelliJ run configurations use the same wrapper. Use Xcode and Android Studio for native debugging. Keep GIS workbench files, real workbook comparisons, signed artifacts and raw audit material outside Git.

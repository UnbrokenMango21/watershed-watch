# System architecture

A visit has one identity from field collection through laboratory completion. Firestore keeps the working record and its history. ArcGIS holds approved geospatial revisions. A visitor can use the dashboard without a Firebase account.

![System boundaries. Private clients share Firestore through rules and trusted services. An approved revision passes through the publisher to restricted public ArcGIS views.](figures/architecture.svg)

## Who can change a visit

| Surface | Authority | Limit |
| --- | --- | --- |
| [SwiftUI](../Phone%20App/iPhone%20App) and [Compose](../Phone%20App/Android%20App) | A collector selects an active site, records field conditions, saves and syncs a visit or submits it. | Local autosave stays on the phone. The [rules](../firebase/firestore.rules) fence stale mobile writes after a desktop save. |
| [Collector](../web/app/collect) | A verified collector opens their own saved work. A separate lab grant or an authorized administrator enables shared editing. | The shared grant covers eligible lab visits across the project. A link identifies a visit and conveys no permission. |
| [Collector service](../profile/collector.mjs) | Checks identity and profile, ownership or lab access, site, current revision and edit version inside the write path. | A changed parent, revision or reading requires reloading. Preserve unsaved work when reconciling a conflict. |
| [Review console](../web/app/review) | An independent reviewer or administrator evaluates a submitted revision. Server authorization checks active membership, role and version. | The original collector and recorded scientific editors cannot review their own work. A lab grant alone gives no review power. |
| [Publisher](../publication/orchestrator.mjs) | A trusted function checks eligibility and writes a public-safe representation to the authoritative service. | Requires the current approved immutable revision. No client can mark a record published. |
| [Dashboard](../public-dashboard) | Reads restricted public views for stations, observations, measurements and latest conditions. | No private workflow access. Unexpected schema fields fail the view contract. |

The collector and review console share the private Next.js deployment and authentication. The public site and dashboard share a separate Next.js deployment. The public `/collect` shortcut redirects to the private host. Public sign-in is unnecessary for viewing results.

## Field and lab

The mobile save groups the parent, active draft and readings. The desktop list listens for authorized Firestore updates. The editor calls `collectorWorkspace` to load and save versions. The same site on the same day can signal a collision. A site and date match alone is insufficient to approve a merge or overwrite a visit.

[Spreadsheet intake](../profile/collector_import.mjs) validates the source again when selected rows are staged. Compare an existing visit or save reviewed new rows in batches of up to 20 private drafts. Include source provenance and confirm the reporting basis of nutrient measurements. Keep blank cells, qualifiers and unresolved times distinguishable from zero. The separate reviewer import workflow is a different operation.

[Schema 0.3.0](../firebase/firestore.rules) requires visual conditions at submission, including water clarity and precipitation, with Unknown available. Numeric readings are optional. Preserve entered values and units alongside canonical values. Record analysis timing, stage and method for applicable chemistry. Discharge may be measured or calculated from the sum of cross-sectional area times mean velocity. Sediment is a distinct measurement. Never infer a scientific value from an empty field. Retain older contracts for prior revisions.

## From submission to publication

![A private draft goes through submission, validation and independent review. Errors or a request for correction require resubmission. Publication success supplies public views and the dashboard.](figures/data-flow.svg)

1. A draft stays editable. Explicit submission freezes that revision. `SUBMITTED` and `RESUBMITTED` trigger the [validator](../validation/orchestrator.mjs), which claims the current work as `VALIDATING`.
2. [Blocking errors](../validation/persistence.mjs) lead to `NEEDS_CORRECTION`. Other results enter `PENDING_REVIEW` with flags and context. A score never approves science.
3. A reviewer can return, reject or approve the current revision. Rejection stops that revision. A requested correction or a correction to published science starts revision N + 1. The former revision remains intact. A prior approved public result remains available until a replacement clears publication.
4. `APPROVED` permits publication. The worker uses a revision claim, lease and site lock, checks existing records, writes the approved representation and verifies the result. `PUBLISH_FAILED` requires diagnosis. `PUBLISHED` records successful finalization. Monitor both the private status and public readback.
5. The public reader resolves the current approved member of each visit family before date filters, charts and exports. Earlier approved rows remain part of the record. Private identities, notes, workflow identifiers and unapproved measurements stay outside the public views.

## Maintaining this model

The [function entry points](../functions/index.mjs), [measurement catalog](../config/production_measurement_catalog.json), rules and tests take precedence over dated design notes. The production publisher is enabled through deployment settings. Repository defaults and emulators keep it off. Preserve that difference on release.

Update the diagram text in [the generator](../scripts/diagrams.mjs), run `node scripts/diagrams.mjs --write` and inspect all three figures in a browser. `node scripts/diagrams.mjs` checks for drift against the source and brand tokens. The contract suite includes that check. See the [people map](ARCHITECTURE_OVERVIEW.md), [release evidence](DELIVERY.md) and [operating guide](RUNBOOK.md).

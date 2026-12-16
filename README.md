# PA Watershed Watch

**Stream water quality in central Pennsylvania, from the field notebook to a public map.**

[Explore the dashboard](https://watershedwatch.app/dashboard) · [Read about the research](https://watershedwatch.app/research) · [Open Collector](https://review.watershedwatch.app/collect) · [Review observations](https://review.watershedwatch.app/)

[![Watershed Watch. A map of the monitoring network with a site’s approved readings and temperature history.](docs/figures/social-preview.png)](https://watershedwatch.app/)

Sometimes a stream visit takes a few minutes to record and days to finish. A field researcher can save observations on a phone. Back at the lab, a colleague can calculate discharge or add a result that arrived later. They work on the same visit. An independent reviewer can see what changed before any new reading reaches the map.

Watershed Watch supports the [Water Quality Management Lab](https://sites.psu.edu/waqumlab/) in Penn State’s Department of Agricultural and Biological Engineering. On [December 15, 2026](docs/PROJECT_METRICS.md), the public feed held **103 approved visits at five sites**. Sampling dates matter. These are periodic observations.

## Follow one visit

| In the field | Back at the lab | Before publication |
| --- | --- | --- |
| Save the collection on iPhone or Android. Wait for sync before opening it on the web. | Resume a draft, compare a spreadsheet and check the units. Missing results can wait. | Submit a fixed revision. A different person can approve, return or reject it. Corrections preserve the original. |

[![The desktop collector calculates streamflow from measured sections. Local test records.](docs/figures/screens/flow.png)](docs/figures/README.md)

*Desktop discharge calculation using local test records.* [See both field apps, the review console and the live dashboard](docs/figures/README.md).

## What the public can see

The native apps and private web tools use Firebase. An approved revision passes through a server-side publisher into ArcGIS. The public dashboard reads restricted views. Identities, private site labels, workflow identifiers and field notes stay private.

[![System architecture from mobile and desktop through independent review, approved publication and the public map.](docs/figures/architecture.svg)](docs/ARCHITECTURE.md)

[Roles and responsibilities](docs/ARCHITECTURE_OVERVIEW.md) · [Data flow](docs/figures/data-flow.svg) · [Architecture](docs/ARCHITECTURE.md)

## Release and maintenance

The [website](https://watershedwatch.app/), dashboard, collector and review console are live. The iPhone handoff is in internal TestFlight testing. The Android update awaits signing. See [current release status](docs/ROADMAP.md) for the exact builds and outstanding administrative steps. Both phone-to-lab workflows have been exercised on virtual devices using isolated records.

- **Researchers** can use the [field and lab guide](docs/RUNBOOK.md#a-real-visit) and [reviewer guide](docs/QC_REVIEWER_GUIDE.md).
- **Maintainers** can follow the [operating guide](docs/RUNBOOK.md), [test evidence](docs/DELIVERY.md) and [release checks](docs/RUNBOOK.md#release-checks).
- **Contributors** should start with the [project map](PROJECT_MAP.md), [shared instructions](AGENTS.md) and [documentation index](docs/README.md).

With Node 24 and the [project prerequisites](docs/ENGINEERING_COCKPIT.md), run the offline contract checks from the repository root.

```sh
npm ci
bash scripts/dev.sh contracts
```

Use Firebase emulators for test writes. Keep private records, local environment files and raw audit evidence outside Git.

## Credits

Designed and built by Parth Chougule, undergraduate researcher in the WaQuM Lab, with guidance from Dr. Femeena Pandara Valappil. Field photography comes from the lab. The repository is an independent project record. The [MIT license](LICENSE) covers the code. Confirm rights separately for photography and data.

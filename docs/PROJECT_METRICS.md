# What the evidence supports

December 15, 2026 · [web release `5108833`](https://github.com/UnbrokenMango21/watershed-watch/commit/51088335a77f47a39dd3c7790662d3fbcc98594a) · [release record](DELIVERY.md)

| Observation | Dated source | Interpretation |
| --- | --- | --- |
| 5 sites, 103 observations, 968 measurement rows and 5 latest rows | [Public monitor](../scripts/ops/public_monitor.mjs) after the December 15 `5108833` rollout. [Recorded result](DELIVERY.md#december-15--serving-release). | Anonymous allowlisted views at that time. Counts describe published records, not the complete private research collection. |
| 40 public browser states, 8 signed-out private states | December 15 live run at `5108833` using [public Chrome checks](../tests/collector/public-browser.cjs) and [signed-out checks](../tests/collector/deployed.cjs). | Tested selections, screen widths, keyboard paths and automated accessibility rules. No certification of universal accessibility. |
| 29 isolated browser states | [Collector release #84](https://github.com/UnbrokenMango21/watershed-watch/pull/84), December 15. [Acceptance record](DELIVERY.md#december-15--field-release-and-production-readback). | Local workflow and accessibility evidence with two sessions, import comparison, corrections and role checks. |
| 57 iOS unit tests, 5 baseline iPhone UI journeys plus handoff, 15 Android instrumentation tests | December 14 Mac tests incorporated in [`3d0fde3`](https://github.com/UnbrokenMango21/watershed-watch/pull/83). [Mobile record](DELIVERY.md#mobile-handoff-and-release--december-14-evening-eastern-time). | Virtual devices. Original visit identity persisted after independent review and simulated publication. No physical-device or live publication claim. |
| 2 web deployments | December 15 [readback](DELIVERY.md#december-15--serving-release) from `5108833`. | Each backend served 100% of traffic on its second December 15 build. Check current traffic before quoting later. |
| 15 weeks × 20 hours = 300 hours | [Fall 2026 planning record](../project-control/SEMESTER_WORK_LOG.md) at `5108833`. | Planning target only. Only actual contemporaneous records can establish hours worked. |

[Main CI](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49603051701) and [CodeQL](https://github.com/UnbrokenMango21/watershed-watch/actions/runs/49603051640) provide independent build and analysis records. CI duration and commit counts cannot measure research impact, adoption, labor or scientific findings. Earlier evidence remains in the [September ledger](https://github.com/UnbrokenMango21/watershed-watch/blob/7a86c72/docs/PROJECT_METRICS.md). See [release status](ROADMAP.md) for active distribution and recovery gates.

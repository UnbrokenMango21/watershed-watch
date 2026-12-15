# Watershed Watch in use

The field, lab and review examples below use test identities and measurements in isolated environments. The public map and network chart use the real approved feed. These examples show different visits.

## Field collection

<table><thead><tr><th>Android · ready for the lab</th><th>iPhone · status after review</th></tr></thead>
<tbody><tr>
<td align="center"><img alt="An Android emulator shows a synchronized field collection and a link to open the visit." src="screens/ready-android.png" width="270"></td>
<td align="center"><img alt="An iPhone simulator shows the read-only archive after the isolated publisher finished." src="screens/published-iphone.png" width="270"></td>
</tr></tbody></table>

Captured December 14 on the Android emulator and iPhone simulator during the [native handoff](../DELIVERY.md#repeat-the-device-handoff) integrated in [#83](https://github.com/UnbrokenMango21/watershed-watch/pull/83). The publisher used memory only. The iPhone screenshot shows an isolated outcome.

## Completing a visit

![Streamflow calculation using the sum of area times velocity across two sections.](screens/flow.png)

![The collector compares existing and incoming readings and leaves changes unselected.](screens/compare.png)

The desktop captures use [test fixtures](../../tests/collector/browser.cjs) from the [#84](https://github.com/UnbrokenMango21/watershed-watch/pull/84) acceptance run on December 15. The real study workbooks stay in the private lab workspace.

## Independent review

![An emulator review queue beside a fixed revision, validation findings and decision options.](screens/decisions.png)

An independent reviewer checks the submitted science. A high score cannot make the decision. Names here are generated from the repository’s [test fixtures](../../tests/mobile-contract-fixtures/mobile_golden.json).

## Published observations

[![Sampling sites on the public map, the selected station and its water temperature record.](screens/map.png)](https://watershedwatch.app/dashboard)

![The dark network chart compares published temperature readings across sites.](screens/network.png)

Captured from the [production dashboard](https://watershedwatch.app/dashboard) on December 15, after the `5108833` rollout. Geographic attribution stays on the map. [Project preview](social-preview.png) uses this capture, Public Sans and the on-dark project mark.

## Reproduce the figures

- [System architecture](architecture.svg), [people map](people.svg) and [data flow](data-flow.svg) come from [the diagram source](../../scripts/diagrams.mjs) and canonical brand assets. Use `node scripts/diagrams.mjs --write` and visually inspect the SVGs. Run without the flag to check for drift.
- For new screen captures, follow the [verification record](../DELIVERY.md) and [deployment checks](../RUNBOOK.md). Use a disposable identity for every private screen. Check the full image for real people, station labels, credentials, coordinates, identifiers and private material before committing it.

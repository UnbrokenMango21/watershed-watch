# Describing Watershed Watch

Use the [dated evidence](PROJECT_METRICS.md) and [current release status](ROADMAP.md) when quoting numbers or distribution status.

## Short

Watershed Watch lets a field researcher and a lab colleague finish the same stream observation before an independent reviewer decides whether it can be published.

## Medium

PA Watershed Watch supports stream monitoring in central Pennsylvania. Researchers collect field observations on iPhone and Android, add delayed laboratory measurements on a computer and compare changes with the original readings. The public dashboard shows approved results by site and date.

## Long

A stream visit can outlast a trip into the field. Some results arrive after the sample reaches the lab. Watershed Watch lets the field team save an incomplete visit and an authorized colleague add the remaining results without creating another observation. The desktop collector supports flow calculations, spreadsheet comparisons and explicit submissions.

Automated checks give an independent reviewer context. A correction preserves the submitted version and starts a new one. After approval, a separate service publishes the permitted fields to ArcGIS. Visitors can explore the resulting map, charts, tables and downloads while field notes and identities stay private.

## Résumé

- Built SwiftUI and Jetpack Compose field apps and a Next.js lab workspace around one versioned Firestore visit.
- Implemented role checks, stale-write protection and independent review for delayed results and spreadsheet corrections.
- Connected approved revisions to restricted ArcGIS views and verified map search, charts and CSV downloads in production.

## LinkedIn project description

At Penn State’s Water Quality Management Lab, I worked on a question that comes up after a sampling trip. How can a colleague add a lab result without losing the original field record? I built Watershed Watch so the team can reopen the same visit, see changes and send a revision to someone else for review. The [public map](https://watershedwatch.app/dashboard) shows what made it through that process.

## Technical interview

A phone that comes back online after a lab edit could overwrite a newer record. The mobile save groups the parent, revision and measurements. Once the desktop takes over, rules prevent stale phone updates. The desktop service compares edit versions inside a transaction. A submitted revision stays immutable. The reviewer must be independent, and the publisher rechecks the approved revision before publishing. Both native paths were exercised with isolated services and an in-memory publication target.

## For a research partner

Keep entering what you can measure in the field. Save the collection when lab results are pending. Your colleague can complete it on a computer, and a reviewer can ask for clarification without erasing the first account. Every public sample has a collection date. A missing reading stays missing.

The Fall 2026 plan set a 300-hour target over 15 weeks. It does not establish time worked. Avoid inferring adoption, environmental effects or endorsement from the implementation.

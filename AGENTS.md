# PA Watershed Watch engineering instructions

This is the shared policy for Codex, Claude Code and human contributors. Begin with [release status](docs/ROADMAP.md), [the engineering ledger](docs/ENGINEERING_LEDGER.md) and [dated evidence](docs/DELIVERY.md). Use the [project map](PROJECT_MAP.md), [architecture](docs/ARCHITECTURE.md) and [runbook](docs/RUNBOOK.md). Keep CLAUDE.md as a short pointer here.

Check `git status -sb`, `git remote -v`, `git worktree list` and the intended upstream before changing files. Record the branch, area and owner. Use one writer per checkout. Preserve other people's edits, branches, stashes and dated evidence. Compare deployed versions to the exact reviewed SHA. Use local emulators for test writes.

A field visit can start in a native app or the private web collector. Authorized lab users finish the same visit. Validation and independent human review precede approved publication through private ArcGIS and restricted public views.

## Invariants

- Keep the public website, private collector and reviewer routes distinct. A lab grant allows broad scientific access. Never infer it from a link or a review role. Check active profile, server-side authority and stale writes.
- Preserve original collector and scientific editor history. Require a reviewer independent of both. A saved field collection is a draft until explicit submission. After a desktop save prevent mobile overwrites.
- Compare spreadsheet rows before staging. Respect source units, reporting basis, qualifiers, timestamps, blanks and site identity. Never use production for demonstrations that create or approve records.
- Submitted scientific revisions are immutable. Correction creates N+1 and preserves N.
- Collector clients cannot author validation, review, audit or publication state.
- Only the current human-approved revision can publish. Approval is distinct from publication success.
- Preserve entered units/values and canonical values. Use `config/production_measurement_catalog.json` for current native units. Older spreadsheet catalogs describe legacy ingestion.
- Schema 0.3.0 is current for new submissions: Water Clarity replaces Water Color, Precipitation is added, weather and flow vocabularies changed, and air temperature, riparian buffer and organization are optional. No numeric measurement is mandatory. Visual observations are required before final submission and allow Unknown. Chloride, sulfate, nitrate and phosphate record their own analysis stage, method and time. Revisions on 0.1.0 and 0.2.0 keep their original contracts until retired. `firebase/firestore.rules` is the enforced source. Other requirement changes need stakeholder evidence.
- Never publish collector/reviewer identities, workflow IDs, notes, private site labels, credentials or authenticated inventory.
- Verify actual view schemas against the exact public allowlist before sharing. Unexpected fields fail closed.
- Production dashboard reads anonymous public-safe ArcGIS views only. Demo mode must be explicit and visibly labeled; no fallback to synthetic data.
- Keep ArcGIS QC staging separate and unchanged unless a verified need authorizes modification. Preserve the GIS workbench and geodatabases.

## Working method

Inspect branch/status and relevant code before edits. Prefer small, reversible changes to proven applications. No architecture restart or speculative design system. Never rewrite shared history or perform unrelated dependency upgrades. Keep deployment targets narrow. Never infer permission to change access, revoke keys, publish measurements or overwrite history from engineering access.

Select the checks that exercise the changed code. Run `bash scripts/dev.sh doctor` first.

- Backend: `npm run test:contracts`, `npm run test:publication`.
- Provisioning privacy: `python3 -m unittest discover -s tests/publication -p '*_test.py'`.
- Firestore/Storage/validation/review emulator suites under `tests/`.
- Collector and QC — run `bash scripts/verify_collector.sh` for local workflow changes. Run the typecheck and production build in `web/`, then browser verification.
- Dashboard: `npm test --prefix public-dashboard`, typecheck/build and browser verification.
- iOS: existing Xcode scheme and tests. Android — existing Gradle tests/lint/build and relevant device verification.

Keep secrets, local environment files, build outputs, dependencies and raw authenticated ArcGIS inventory outside Git. Report actual PASS/FAIL/BLOCKED evidence. A build alone is not end-to-end proof.

Historical Expo/React Native and ArcGIS Workflow Manager designs are preserved in Git history and are not active release requirements. Current architecture and release evidence belong in `docs/`.

## Closing the loop

Update [the dated record](docs/DELIVERY.md) with decisions, source identity, actual test scope, serving versions and unresolved gates. Keep [release status](docs/ROADMAP.md) compact. Update [diagram sources](scripts/diagrams.mjs) when the architecture changes and verify `node scripts/diagrams.mjs`. Keep private study material, account lists, raw AI conversations, unsanitized screenshots and infrastructure secrets outside Git. Do not conflate a local check, CI pass, merge, deployment, store upload or physical device verification.

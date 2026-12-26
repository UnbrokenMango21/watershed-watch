# Operating Watershed Watch

Use the [release status](ROADMAP.md) to identify the deployed revisions and the [verification record](DELIVERY.md) for evidence. Keep account details, credential material, DNS ownership values, private project identifiers and raw logs in the restricted operator workspace.

## Everyday checks

- Run `node scripts/ops/public_monitor.mjs` and inspect [Public safety and uptime](https://github.com/UnbrokenMango21/watershed-watch/actions/workflows/public-monitor.yml). Check the public site, map, counts, allowed fields and query-only capabilities. Investigate unexpected fields or edits immediately with the data owner.
- Sign in to [Collector](https://review.watershedwatch.app/collect) and [Review](https://review.watershedwatch.app/) using the appropriate role. Inspect existing visits without editing them for a test. Look at overdue work, failed publication, account requests and inactive sites separately.
- Check build availability, expiry and tester feedback in the two stores. Review dependencies, quotas, billing, backup readiness and authorized membership with the owner.

## A real visit

1. Use the correct active station. A local draft stays on the phone. For delayed laboratory results, save the field collection and wait for **Ready on the web**. Open the visit or use the shared link from the signed-in computer. A link cannot grant access.
2. Verify site, date, field readings and units before adding chemistry, sediment or flow. Enter analysis stage, method and time from the supporting record. For discharge, supply each measured cross-sectional area and mean velocity. Check the units and total before using the result.
3. Save a private draft to continue later. After a web save, use the web for edits. If another device changed the visit, preserve the unsaved material privately, reload and compare. Never use a second observation to work around a conflict.
4. Review the summary before submitting. A different reviewer checks validation flags and provenance and approves, returns or rejects the revision. Returned work gets a new revision. A correction to a published visit must pass the same review and publication checks.
5. Verify `PUBLISHED` and read the matching public view. A successful approval alone does not establish a public result.

### Accounts and stations

Have each person sign in, verify their account and complete a profile. Collectors can resume their own visits. Only an administrator should confirm lab identity and use [Shared lab access](https://review.watershedwatch.app/admin/access) → **Grant lab access**. This is lab-wide read, edit and submission authority. Check membership again when someone leaves. Removing a lab grant preserves ownership and separate review permissions.

Review requests have a separate decision and reason. Require an active matching role and version. Refresh the session after an authorized change. Run `node scripts/verify_reviewer_access.mjs` with approved read access before rules changes. A passing preflight proves role consistency for enabled reviewers, not independence on a particular submission.

For a new station, check field location, distance to existing stations, county, watershed and public label. Use the review console's site proposal workflow and obtain scientific confirmation before activation. A workbook column or a nearby point cannot establish a new station.

### Reconcile a workbook

Keep the source untouched. Inventory sheets, unit rows, metadata, dates, time precision, notes, qualifiers, reporting basis and station aliases. Use the Collector import preview, match stations explicitly and compare site and collection date against existing visits. Resolve ambiguous or repeated visits with the field team. Hold negatives, unconfirmed sites and unresolved chemistry for review. Preserve numeric zero and below-detection annotations separately.

For a matching visit, compare readings side by side and select only confirmed changes. For new visits, stage up to 20 selected private drafts per operation. Inspect each result after a partial failure before retrying. The reviewer workbook import has its own workflow. Never use administrative approval scripts for reconciliation. Keep the comparison and source workbooks off GitHub.

## Release checks

Start with a clean reviewed SHA, green relevant checks, the intended Firebase alias and the previous serving build identifiers. Record which paths changed. The aliases can point to real research infrastructure even when a name suggests development. Use emulators for writes during testing.

```sh
bash scripts/dev.sh doctor
npm ci
npm ci --prefix web
npm ci --prefix public-dashboard
npm ci --prefix tests/collector
bash scripts/dev.sh contracts
bash scripts/dev.sh web-checks
```

Use the [disposable collector and device tests](DELIVERY.md#desktop-acceptance--december-14) for workflow changes. Run `bash scripts/verify_collector.sh` only with its local ports available. The disposable build contains emulator settings. Never deploy that build or copy local environment files into the release.

### App Hosting

A successful merge may leave production unchanged. [Deploy workflow](../.github/workflows/deploy-web.yml) starts only by hand, and skips unless both repository identity variables exist. It targets both backends and selected functions. Keep it disabled unless the owner has reviewed the identity, permissions and full target list. It does not release every backend change.

For a single approved web rollout, run `bash scripts/ops/release_app.sh <full SHA> <web|public-dashboard>`. It releases that commit from `main` and waits until the site itself states it at `/release.json`. Run `node scripts/ops/live_state.mjs` before and after. Automatic rollouts are off on both backends. Keep them off.

The same steps by hand: use a signed-in Firebase CLI and a reviewed archive. Set `RELEASE_SHA` to a full merge SHA, `FIREBASE_PROJECT` to the independently verified project, `APP_DIR` to `web` or `public-dashboard` and `BACKEND` to the corresponding ID from [firebase.json](../firebase.json). Confirm SDK settings are supplied by the backend and the public reader uses approved views. Do not pass untrusted input.

```sh
set -eu
test "$(git rev-parse "$RELEASE_SHA^{commit}")" = "$RELEASE_SHA"
git merge-base --is-ancestor "$RELEASE_SHA" origin/main
case "$APP_DIR" in web|public-dashboard) ;; *) exit 1 ;; esac
node -e 'const [dir,id]=process.argv.slice(1); if(!require("./firebase.json").apphosting.some(a=>a.rootDir===dir && a.backendId===id)) process.exit(1)' "$APP_DIR" "$BACKEND"
FB="$PWD/node_modules/.bin/firebase"
mkdir -p .firebase
STAGE="$(mktemp -d "$PWD/.firebase/release.XXXXXX")"
git archive --output="$STAGE/source.tar" "$RELEASE_SHA" .firebaserc .gitignore firebase.json "$APP_DIR"
mkdir "$STAGE/app"
tar -xf "$STAGE/source.tar" -C "$STAGE/app"
(cd "$STAGE/app" && "$FB" deploy --only "apphosting:$BACKEND" --project "$FIREBASE_PROJECT")
```

Check the rollout, build status and **current** traffic split. Verify each authorized target separately. Confirm `/collect` on the public host redirects to the private route. Review the current public and private versions before rollback. Roll back only the affected backend to a compatible known-good build. Recheck traffic and contracts without reverting any scientific records.

```sh
node scripts/ops/public_monitor.mjs
WW_SIGNIN_OUTPUT="$PRIVATE_EVIDENCE/sign-in" node tests/collector/deployed.cjs
WW_PUBLIC_VERIFY=https://watershedwatch.app WW_PUBLIC_OUTPUT="$PRIVATE_EVIDENCE/public" \
  WW_AXE=1 WW_EXTENDED=1 node tests/collector/public-browser.cjs
```

Set `PRIVATE_EVIDENCE` to an absolute restricted directory outside Git. Use Chrome and the dependencies in `tests/collector`. Never put signed-in production captures into public documentation.

### Functions and security rules

Compare live rules, indexes, functions, secret bindings and the publisher configuration with the intended change. Run the relevant emulator suites and reviewer preflight. Use only the named deployment targets in [firebase.json](../firebase.json), for example `firestore:rules` or `functions:validation:collectorWorkspace`. Avoid whole-project deployment and forced deletion. After any change in `profile/`, `validation/` or `publication/`, deploy every function that imports it. Six functions stayed behind for weeks because only the obvious ones were released. Preserve the active publisher switch, service endpoint and existing secret references using the approved private release environment. A disabled local publisher must never replace a working deployment. Update readers before enabling a new publication format. Recheck the active rules bytes, index readiness, trigger status, signed-out rejection and previous public counts.

If publication fails, inspect the failed attempt, current revision, decision, lease, partial writes and service access. With explicit operational authorization, `node scripts/retry_arcgis_publication.mjs <submission_id> <approved_revision_id>` requests a retry for the same failed approval. Confirm the subsequent status and public readback. Keep identifiers and diagnostics private.

### Addresses

Use [the public website](https://watershedwatch.app), [the dashboard](https://watershedwatch.app/dashboard) and [the authenticated collector](https://review.watershedwatch.app/collect). The dedicated collector hostname is intended as a redirect. In App Hosting, check the mapped private backend and current DNS instructions. In the authoritative Cloudflare zone, add only the requested host records with DNS-only routing. Keep the apex, www and review records unchanged. Verify resolution, active ownership, valid certificate, exact redirect target and sign-in before advertising the hostname. A redirect alone does not require another sign-in origin.

## Mobile testing distribution

- **iOS** — Read [App Store Connect status](../.github/workflows/ios-testflight-status.yml) for the intended version and build first. Confirm a new build number is unused. Run [iOS TestFlight Release](../.github/workflows/ios-testflight.yml) on main with the same full reviewed SHA for `release_ref` and `expected_sha` and the committed marketing version and build. Confirm tests, archive, actual IPA identity, distribution signature, profile, Sign in with Apple and upload. Query status again for processing, compliance, expiry and internal and external availability. Do not revoke certificates or change roles to solve signing. If upload is uncertain, check Apple's records before retrying.
- **External TestFlight** — After internal testing, check the specific build’s external status. If it is ready for submission, open the authorized existing external group in App Store Connect, choose Builds, add the intended build, confirm test information and submit for Beta App Review. Check Apple's review outcome and group availability before reporting distribution. Keep membership, store release and account roles separate.
- **Android** — In `Phone App/Android App` run `./gradlew :app:testDebugUnitTest :app:lintDebug :app:bundleRelease`. Verify package, version, target SDK, minification and production configuration. Save the mapping and hashes. The existing upload-key holder signs a separate bundle and verifies the signature and certificate against Play Console. Confirm the version code is unused before uploading to internal testing. Check processing and install from the existing track. An unsigned bundle cannot be distributed.
- **On devices** — Confirm the intended builds and identities, physical location permissions, interrupted sync, reopening after process restart and a link to the same visit on the web. Use an isolated environment or an authorized real field visit. Keep synthetic data out of production.

## Recovery

Verify deletion protection, weekly backup schedule, retention and the latest ready snapshot. A ready backup is only the first step. [Issue 37](https://github.com/UnbrokenMango21/watershed-watch/issues/37) tracks recovery. Obtain authorization for an isolated restore to a different protected database. Restrict access, disable external side effects, verify document counts and sample revision relationships privately, then record the result. Never restore over the live database. Disposition of the restored copy is a separate owner decision.

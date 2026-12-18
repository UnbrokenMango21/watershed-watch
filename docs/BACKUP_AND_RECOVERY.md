# Backup and recovery

**Status, December 18, 2026.** The drill below runs on the Firebase emulators with invented data only. Nothing in this document has been run against production. The production procedure is a proposal. It needs Parth's approval, a private storage bucket and an operator with the right IAM role before any step is taken. The existing [runbook recovery rule](RUNBOOK.md#recovery) still applies: never restore over the live database.

## What has to survive

Firestore is the system of record for field work, review and publication state. Firebase Auth holds the accounts and their role claims. ArcGIS holds the approved, public-safe copy.

| Store | Contents | Covered by a Firestore backup |
|---|---|---|
| `submissions/{id}` | One visit: status, current revision, review decision, reviewer, publication state | Yes |
| `.../revisions/{id}` | Every revision. Submitted revisions are immutable; corrections add N+1 | Yes |
| `.../revisions/{id}/measurements`, `validationFlags`, `attachments` | Values with entered units, validator output, attachment metadata | Yes |
| `.../audit`, `messages`, `internalNotes`, `draftHistory`, `publication` | Review and publish audit events, discussion, reviewer notes, draft before-images, publication jobs per revision | Yes |
| `users`, `reviewerDisplayProfiles`, `reviewerAccessRequests/*/audit`, `accessInvites`, `identityAudit` | People, lab grants, reviewer requests, invitations, access audit | Yes |
| `siteCatalog`, `siteCoordinateProposals/*/audit`, `importBatches/*/selections`, `collectorCreateRequests`, `publicationSiteLocks` | Sites, coordinate proposals, workbook import provenance, idempotency receipts, short publication leases | Yes |
| Firebase Auth users | Accounts, verified email, disabled flag, `role` and `lab_access` claims, password hashes | **No.** Needs `firebase auth:export` |
| Cloud Storage | Photos and recordings a phone attaches to its own draft, under `users/{uid}/submissions/{id}/revisions/{id}/` (`firebase/storage.rules`). Account deletion removes them for a deleted personal draft | **No.** A Firestore backup holds only the attachment records. A bucket copy is a decision below |
| ArcGIS approved service and public views | Sites, approved observations, measurements, latest conditions, derived from approved revisions | **No.** See below |
| App Hosting, Functions, rules, indexes | Code and config from Git; secrets in Secret Manager | Not data. Redeploy from a reviewed SHA |

## Tools

All scripts live in `scripts/backup/`. They refuse any project that is not `demo-*` and any Firestore host that is not a local emulator. None of them starts another program.

- `backup.mjs --project demo-... --out DIR` writes `DIR/manifest.json` and `DIR/emulator-export`. The export holds Firestore and Auth in the layout `firebase emulators:export` produces, so `firebase emulators:start --import DIR/emulator-export` reads it back.
- `backup.mjs --production-plan --project ID --bucket gs://...` prints the production commands. It runs nothing.
- `verify.mjs --project demo-... --baseline DIR/manifest.json` compares the running copy with the manifest and exits non-zero on any finding.
- `drill.sh [DIR]` runs the full drill in two emulator sessions on free ports.
- `tests/backup/backup_verify.test.mjs` covers the checks without an emulator. Run it with `node --test tests/backup/*.test.mjs`.

The manifest holds counts, SHA-256 digests and document paths. It holds no field values, names or emails, but paths contain document IDs and Auth UIDs, so keep production manifests with the backups, never in Git.

### What verify checks

1. Document count per collection pattern, for example `submissions/*/revisions/*/measurements`.
2. Every document present with the same content, and nothing added.
3. A hash of every submitted revision together with its measurements. A change to revision 1 is reported as `REVISION_1_HASH_CHANGED`.
4. Submitted revisions numbered 1..N with no gaps or duplicates, and `current_revision_id` pointing at a real revision with the right number, which is `SUBMITTED` once the visit is past `DRAFT`. Drafts are not part of the chain. A collector may leave more than one N+1 correction draft (a reinstall, a second phone), and an older one stays on record beside the revision submitted instead. A draft is reported only when it sits beyond N+1 (`DRAFT_REVISION_OUT_OF_CHAIN`) or below N with no submitted revision of its own number (`EARLIER_REVISION_NOT_SUBMITTED`, a submitted revision that lost its status).
5. Superseded drafts. When the lab saves on the desk it marks the other open drafts `superseded_by` the draft it works in. Such a draft is kept, so it is not an orphan, but it must still be a `DRAFT` (`SUPERSEDED_REVISION_NOT_DRAFT`) and point at a revision of the same visit and number (`SUPERSEDED_BY_MISSING`, `SUPERSEDED_BY_MISMATCH`). An open draft beside the lab's desk draft that is not marked is `DESK_DRAFT_SIBLING_NOT_SUPERSEDED`.
6. A review decision points at a submitted revision, has its `review-{revision}-{decision}` audit event, and the reviewer is neither the collector (of the visit or of the reviewed revision) nor a science editor.
7. A visit in `PUBLISHING`, `PUBLISH_FAILED` or `PUBLISHED` has an approval of its current revision and a `publication/{revision}` job, and passes the publisher's own independence rule (`assertIndependentReviewer` in `publication/transform.mjs`, reported as `PUBLICATION_REVIEWER_NOT_INDEPENDENT`): a recorded reviewer who did not collect the visit or edit its science. A published visit has its `publish-{revision}` audit event and was not published before it was approved.
8. No orphan measurements or other documents under a missing revision or visit.
9. Every Auth user present with the same account record and claims.

`compareImmutable` in `lib.mjs` is the point-in-time check. It accepts normal growth after a backup (new visits, new revisions, reviews, publication progress) and reports only changes to revisions that were already submitted, lost Auth accounts and new integrity problems. It also accepts the attribution redaction of an account deletion (`data_collected_by`, `collector_organization`, `privacy_redacted_at` on a revision marked redacted) when the rest of the revision and its measurements hash the same. The deleted person's Auth account is still reported as `AUTH_USER_MISSING`, because nothing in the copy shows that it was deleted on purpose. `compareManifests` stays exact and names every changed document. Manifests written before this change have no science hash and are compared strictly.

## Drill result

Run with `bash scripts/backup/drill.sh` on `demo-watershed-backup`, firebase-tools 15.37.0, Node 24.24.0, Java 21, local Linux. Code at `claude/backup-drill` 26fb1d2, which includes base `be9199a` (chatgpt/workspace-release-hardening). Unit checks: `node --test tests/backup/*.test.mjs`, 26 of 26 pass.

| Step | Local, Dec 18 2026 |
|---|---|
| Seed 8 invented visits (draft, pending, corrected and approved, published, rejected, desk draft, a returned visit with two phone correction drafts where the lab took the newer one and the older one is `superseded_by` it, and a resubmitted visit with the other phone's draft left beside revision 2), people, invitations, 4 Auth users; back up 91 documents and 9 submitted revision hashes with no integrity findings | PASS |
| Export written with Firestore and Auth | PASS (direct mode, see note) |
| Normal work after the backup (new visit, approval) is not reported as damage | PASS |
| Bad edit after the backup (published revision 1 pH changed, publication audit deleted) is detected | PASS |
| Point-in-time check names only the damaged revision and the lost audit link | PASS |
| Account deletion after the backup (`deleteOwnAccount`): 1 personal draft deleted, 7 visits redacted. The point-in-time check accepts the redaction and names exactly the damaged revision 1, the lost publication audit and the deleted Auth account | PASS |
| Wipe of Firestore and Auth; verify reports the loss | PASS |
| New emulators started from the export: 91 of 91 documents, 4 of 4 Auth users, 9 revision hashes match | PASS |
| Restored copy holds the value from before the bad edit | PASS |
| Reviewer role claim restored | PASS |
| Orphan measurement, deleted revision 1, approval without audit, publication without job each detected | PASS |
| Superseded draft whose `superseded_by` points at a missing revision is detected, with no orphan reported for the kept draft | PASS |
| Published visit whose reviewer is listed as a science editor is detected by the review check and the publisher's rule | PASS |

16 of 16 steps passed, `DRILL PASS`. Before this change the checker reported the two-phone visit as `REVISION_CHAIN_BROKEN` and twice `EARLIER_REVISION_NOT_SUBMITTED` (checked by running the previous `checkIntegrity` on the same shape).

Note on export mode. Behind this workspace's egress proxy, `firebase emulators:export` fails because firebase-tools sends its own localhost calls through `HTTPS_PROXY` and ignores `NO_PROXY`. The drill then calls the Firestore and Auth emulators' export endpoints directly and writes the same layout. The import side is always the standard `--import`. The [Backup and Restore Drill workflow](../.github/workflows/backup-drill.yml) runs both modes in CI, where there is no proxy, so the hub path that `emulators:export` uses is checked there.

### Account deletion and restore

A backup taken before someone deleted their account still holds that person's profile, Auth record, personal drafts and unredacted attribution. Restoring it would bring them back. Nothing records deletions outside the data that is deleted: the redaction audit entries on kept visits survive, but the list of deleted accounts does not. Before any restored copy is used, deletions made since the backup must be applied again. Keeping a minimal deletion log (UID and time only) so that this can be done is a decision for Parth.

## Production procedure (not done, needs approval)

### Current state

The December 14 live readback in [DELIVERY](DELIVERY.md) found deletion protection on, a weekly managed backup schedule and a ready December 13 snapshot. Point-in-time recovery was off at the last check. No restore has ever been tested. Auth users are not backed up. With a weekly schedule up to seven days of field work could be lost.

### Decisions for Parth

1. Add a daily managed backup schedule with 7-day retention beside the weekly one, or turn on point-in-time recovery (7 days of minute-level versions). Both add cost.
2. Create a private bucket for portable exports and Auth exports: US multi-region to match `nam7`, uniform access, public access prevention, object versioning, a retention policy, and access only for the owner and one backup service account. Auth exports contain password hashes.
3. Who may restore: the owner approves every restore. The operator needs a restore role such as Cloud Datastore Restore Admin on the project. Reviewers and lab members never do.
4. Whether to run a first real restore drill into a new database and who checks the result.
5. Whether to copy the Storage bucket that holds phone draft attachments to the private bucket on the same schedule as the portable export.
6. Whether to keep a deletion log so that a restore can apply account deletions made after the backup (see above).

### Schedule once approved

- Managed backups: weekly (exists) plus daily if approved.
- Monthly portable export to the bucket and an Auth export, by the owner or the backup service account. `backup.mjs --production-plan` prints the commands.
- Quarterly restore drill into a new database, following the steps below. Record each result in DELIVERY.

### Restore into a new database first

Never restore into `(default)`. Always restore into a new database or a separate project and compare.

1. Pick the backup: `gcloud firestore backups list --project=PROJECT`.
2. Restore to a new database: `gcloud firestore databases restore --source-backup=projects/PROJECT/locations/LOCATION/backups/BACKUP --destination-database=restore-YYYYMMDD --project=PROJECT`.
3. Isolate it before anyone reads it. Deploy deny-all rules to the new database. Confirm no function trigger listens on it (current triggers listen on `(default)` only) and that no app or publisher is configured to use it.
4. Verify. The verify script refuses non-emulator targets on purpose. Two options, both need approval:
   - Export the restored database to the private bucket, copy it to a private machine, add a `firebase-export-metadata.json` and start the emulator with `--import`, then run `verify.mjs` and `compareImmutable` against a manifest taken the same way. Keep the copy outside Git and delete it after.
   - Or approve a reviewed, read-only change that lets the verifier read a named non-default database with a read-only account.
5. Compare with live using `compareImmutable`: every revision that was submitted at the snapshot time must hash the same in live. Any difference is a bad edit or corruption and is reported, never fixed automatically.
6. Only the owner decides whether data is copied back. Corrections go in as revision N+1 through the normal workflow, never by overwriting a revision.
7. Delete or keep the restored database as the owner decides.

For Auth, `firebase auth:import` needs the project's password hash parameters, recorded when the export is made. Import into a new project first and compare UIDs and claims.

### ArcGIS

Firebase backups do not cover ArcGIS. The approved service is rebuilt from Firestore: every published observation carries `publication_key` and a record hash, and the publisher only inserts what is missing and checks hashes on retry. So after a Firestore restore, ArcGIS should match without changes. For damage on the ArcGIS side:

- Export the private approved service to a file geodatabase item in ArcGIS Online on the same schedule as the portable Firestore export, kept private.
- Record the item IDs of the service and the four public views. Views can be recreated with `scripts/provision_arcgis_publication.py`, then checked with the public monitor allowlist.
- Never restore into the public views. Keep the QC staging service and the GIS workbench untouched, as AGENTS.md requires.
- Any republication runs the production publisher and needs the owner's approval.

### App Hosting and Functions

These hold no research data. Recovery is a redeploy of a reviewed Git SHA through the existing release steps in the runbook. Keep Secret Manager versions; do not delete old versions during recovery. Rules and indexes are restored from `firebase/` in Git.

# Stream photos during a visit: design and gates (supervisor request 7, 2026-10-20)

> **Dated record, kept for history.** It describes the project on its own date, not today. Current status: [ROADMAP](ROADMAP.md).

Status: **MISSING in the field apps, by decision in this pass.** The server-side storage boundary already exists and is tested; the collection, upload and review pieces do not. This document is the precise plan so the work can be done as one coherent, testable change instead of a half-wired camera button. Nothing in this pass adds capture UI, a Storage dependency or upload code to either app, and the CI media hygiene check in `.github/workflows/mobile-ci.yml` is unchanged.

## What already exists (evidence)

| Piece | Where | Evidence |
|---|---|---|
| Private Storage path per revision | `firebase/storage.rules`: `users/{uid}/submissions/{submissionId}/revisions/{revisionId}/{attachmentId}.{ext}` | SOURCE_PRESENT |
| Owner may create only while the revision is a DRAFT; no overwrite; delete only while DRAFT | `storage.rules` `ownsDraft`, `allow update: if false` | VERIFIED_THIS_SESSION: storage emulator suite 6/6 (2026-11-28, Firebase CLI 15.34.0; the run needs the agent proxy variables unset so the Storage emulator can reach the Firestore emulator) |
| Reviewer/admin read needs the role claim and an active matching profile | `storage.rules` `privilegedReader` | Same suite |
| Size and type limits; metadata must name owner, submission, revision and attachment ID | `storage.rules` `validContent`, `validMetadata` (1 byte to 50 MiB; jpeg, png, heic, m4a/mp4 audio, pdf) | Same suite |
| Attachment metadata document per file | `firebase/firestore.rules` `match /attachments/{attachmentId}`, `validAttachment` (exact owner-scoped path, MIME, size, kind `SITE_PHOTO`/...) | Firestore rules suite (attachment test) 57/57 this session |
| Shared payload shape | `tests/mobile-contract-fixtures/mobile_golden.json` `attachments` | Both native golden tests compare it |
| Dormant local entities | Android `ObservationAttachment`/`LocalAttachmentEntity` (Room), iOS `AttachmentRecord`/`LocalAttachmentEntity` (SwiftData) | SOURCE_PRESENT, compatibility only |
| QC Console lists attachment metadata | `web/components/RecordView.tsx` "Attachments" section | Metadata table only, no image view |
| Publication never reads attachments | `publication/transform.mjs` has no attachment input | SOURCE_PRESENT |

What is missing: capture or picker UI on both apps, local file handling, the upload and metadata write in each sync path (Android removed `firebase-storage` and its upload loop in Phase 11), a reviewer image view in the QC Console, and the operating decisions below.

## Why it is not wired in this pass

1. A submitted revision is immutable and the Storage rules only accept uploads while it is a DRAFT. The upload therefore has to finish inside the same sync step that freezes the revision, offline retries included, on both platforms. Getting that wrong either loses photos or blocks valid science.
2. The iOS side cannot be built or run in this container, and the Android side cannot be device-tested here. A camera flow needs permission prompts, real files and a device.
3. The deferred-media decision (`docs/DEFERRED_MEDIA_FEATURE.md`) requires a design pass first, and the CI hygiene check deliberately fails if capture code appears without it.

## Smallest safe design

**Scope.** Photos of the stream only (`kind: SITE_PHOTO`), optional, at most 6 per visit, on new observations and corrections. No audio, no PDF, no video.

**Capture (both apps).** One "Add stream photo" control on the Notes step (renamed "Notes and photos"). iOS: `PhotosPicker` plus a camera sheet; Android: `PickVisualMedia` plus `TakePicture`. Camera and photo-library permission strings: "Photos of the stream are attached to this observation for reviewers." Each photo gets an optional caption (for example "after the flood, looking upstream").

**Local handling.** Re-encode to JPEG, longest side 2048 px, quality 0.8 (about 0.5 to 1.5 MB). Strip EXIF/GPS metadata: the revision already carries the field position, and private site positions must not travel inside image files. Copy into the app's private storage under the draft's revision ID. The draft records `ObservationAttachment` rows (`LOCAL_ONLY`).

**Upload and freeze order (sync step).**
1. Write or refresh the DRAFT revision and its measurements (existing code).
2. For each photo not yet `UPLOADED`: upload to `users/{uid}/submissions/{sid}/revisions/{rid}/{attachmentId}.jpg` with the four metadata keys, then write `attachments/{attachmentId}` with the exact `storage_path`, `content_type: image/jpeg`, `size_bytes`, `kind: SITE_PHOTO`, `caption`, `created_at`. Both are idempotent: the same attachment ID is reused on retry, and an existing object is treated as uploaded after a size check.
3. Only when every photo is uploaded, set the revision to SUBMITTED and advance the parent (existing code).
4. If photos keep failing, the record stays queued with the reason shown. The collector may explicitly choose "Submit without photos", which removes the unuploaded attachment rows from the draft first. Photos are never silently dropped and never block a submission without the collector's choice.

**Rules tightening (with tests).** For new uploads, narrow `validContent` to `image/jpeg` and `image/heic` at most 15 MiB, keep the existing types readable for history, and keep owner create while DRAFT, reviewer read and no overwrite. Add emulator tests: PNG/PDF/audio refused for new photo uploads, 15 MiB boundary, reviewer read after submission, collector cannot add a photo after submission.

**Review.** QC Console "Attachments" shows thumbnails loaded with the reviewer's own Firebase session (`getBlob`, never a public download URL), opening full size in place. Photos never enter ArcGIS or the public dashboard; add a publication test that a bundle built for a revision with attachments carries no attachment field.

**CI.** Update the media hygiene check in the same commit to allow exactly the image picker/camera APIs and Storage upload, and keep audio recording blocked.

## Human gates before shipping

- Supervisor: maximum photos per visit, whether photos of people or private property must be avoided (capture guidance text), and retention period. HUMAN_GATE.
- Storage bucket location, cost and lifecycle rule (for example delete orphan objects of drafts abandoned for 30 days). Cloud configuration needs scoped approval. HUMAN_GATE.
- Deploying the tightened `storage.rules`. HUMAN_GATE.

## Exit tests

1. Storage and Firestore rules emulator suites pass with the new photo cases.
2. Android unit tests for resize/EXIF stripping and the upload-before-freeze ordering (fake repository); instrumented test on a device or emulator against the emulators: photo taken offline, synced later, visible to a reviewer.
3. iOS unit tests for the same ordering; UI test on the simulator against the emulators.
4. QC Console browser check: reviewer sees the thumbnail; a collector account cannot read another collector's photo.
5. Publication test: no attachment data in any ArcGIS feature.

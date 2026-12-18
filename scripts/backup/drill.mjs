#!/usr/bin/env node
// Backup and restore drill, run by scripts/backup/drill.sh inside two emulator sessions.
//
//   phase1 (fresh emulators): seed invented data, back up (manifest + emulators:export),
//          make a bad edit after the backup and prove verify catches it, delete an account
//          and prove its redaction is not reported as damage, wipe everything and prove
//          verify sees the loss.
//   phase2 (emulators started with --import of the phase1 export): verify the restored
//          copy matches the backup exactly, then damage the throwaway copy in six ways
//          and prove each one is caught.
//
// Results are appended to <dir>/drill-results.json. Exit code 0 only when every step
// behaved as expected.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FieldValue, GeoPoint, Timestamp } from 'firebase-admin/firestore';
import { adminFor, backupEmulator, captureManifest } from './backup.mjs';
import { compareImmutable, compareManifests, formatFindings } from './lib.mjs';
import { seedDemo } from './seed_demo.mjs';

const projectId = process.env.DRILL_PROJECT ?? 'demo-watershed-backup';
const phase = process.argv[2];
const dir = process.argv[3];
if (!['phase1', 'phase2'].includes(phase) || !dir) {
  console.error('Usage: drill.mjs phase1|phase2 <dir>');
  process.exit(2);
}

const resultsPath = join(dir, 'drill-results.json');
const results = existsSync(resultsPath) ? JSON.parse(readFileSync(resultsPath, 'utf8')) : { project: projectId, steps: [] };
function record(name, ok, detail) {
  results.steps.push({ phase, name, result: ok ? 'PASS' : 'FAIL', detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${phase}: ${name}${detail ? `\n${detail}` : ''}`);
  writeFileSync(resultsPath, JSON.stringify(results, null, 2));
  return ok;
}
const codesAt = (findings, code, path) => findings.some((f) => f.code === code && (path == null || f.path === path));

const PUB = 'submissions/demo-visit-published';
const PUB_R1 = `${PUB}/revisions/demo-visit-published-r1`;
const PUB_M1 = `${PUB_R1}/measurements/demo-visit-published-r1-m1`;

async function wipe() {
  const fs = process.env.FIRESTORE_EMULATOR_HOST;
  const au = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const a = await fetch(`http://${fs}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' });
  const b = await fetch(`http://${au}/emulator/v1/projects/${projectId}/accounts`, { method: 'DELETE' });
  if (!a.ok || !b.ok) throw new Error(`wipe failed: firestore ${a.status}, auth ${b.status}`);
}

let ok = true;
const { db, auth } = adminFor(projectId);

if (phase === 'phase1') {
  await seedDemo({ db, auth, Timestamp, GeoPoint });
  const baseline = await backupEmulator(projectId, dir);
  ok &= record('seed and back up', baseline.totals.documents > 0 && baseline.totals.auth_users === 4 && baseline.integrity.length === 0,
    `${baseline.totals.documents} documents, ${baseline.totals.auth_users} Auth users, ${baseline.totals.submitted_revisions} submitted revisions, ${baseline.integrity.length} integrity findings at backup time\n${formatFindings(baseline.integrity)}`);
  ok &= record(`export written (${baseline.export_mode} mode)`, existsSync(join(dir, 'emulator-export', 'firebase-export-metadata.json'))
    && existsSync(join(dir, 'emulator-export', 'auth_export')), 'emulator-export with Firestore and Auth');

  // Normal work after the backup: a new visit is drafted and a pending visit is approved.
  // The point-in-time comparison must accept this as growth, not damage.
  await db.doc('submissions/demo-visit-after-backup').set({ submission_id: 'demo-visit-after-backup', status: 'DRAFT', site_id: 'demo-site-1', event_id: 'evt-after' });
  const { applyReviewDecision } = await import('../../web/lib/reviewSubmission.mjs');
  await applyReviewDecision({ db, Timestamp, submissionId: 'demo-visit-pending', expectedRevisionId: 'demo-visit-pending-r1', decision: 'APPROVE', reviewerUid: 'demo-reviewer-c', reviewerRole: 'QC_REVIEWER' });
  const growth = compareImmutable(baseline, await captureManifest(projectId));
  ok &= record('normal work after the backup is not reported as damage', growth.length === 0, formatFindings(growth));

  // Point in time: someone changes a published revision 1 value and removes its publication audit after the backup.
  await db.doc(PUB_M1).update({ value: 9.9 });
  await db.doc(`${PUB}/audit/publish-demo-visit-published-r1`).delete();
  const afterEdit = compareManifests(baseline, await captureManifest(projectId));
  const caught = codesAt(afterEdit, 'REVISION_1_HASH_CHANGED', PUB_R1) && codesAt(afterEdit, 'DOCUMENT_CHANGED', PUB_M1)
    && codesAt(afterEdit, 'DOCUMENT_MISSING', `${PUB}/audit/publish-demo-visit-published-r1`) && codesAt(afterEdit, 'PUBLICATION_AUDIT_MISSING', PUB);
  ok &= record('bad edit after backup is detected', caught, formatFindings(afterEdit));
  const pointInTime = compareImmutable(baseline, await captureManifest(projectId));
  ok &= record('point-in-time check names only the damaged revision and the lost audit link',
    pointInTime.length === 2 && codesAt(pointInTime, 'REVISION_1_HASH_CHANGED', PUB_R1) && codesAt(pointInTime, 'PUBLICATION_AUDIT_MISSING', PUB), formatFindings(pointInTime));

  // Account deletion after the backup (profile/account_deletion.mjs, as the deleteMyAccount callable
  // runs it): the personal draft goes, attribution on every other revision is redacted. The
  // point-in-time check must accept the redaction, still name the earlier damage, and report the
  // deleted Auth account, which a backup cannot tell apart from a lost one.
  const { deleteOwnAccount } = await import('../../profile/account_deletion.mjs');
  const deletion = await deleteOwnAccount({
    db, auth, uid: 'demo-collector-a', role: 'COLLECTOR', data: { confirm: 'DELETE' }, serverTimestamp: () => FieldValue.serverTimestamp(),
  });
  const redactedBy = (await db.doc('submissions/demo-visit-corrected/revisions/demo-visit-corrected-r1').get()).get('data_collected_by');
  const afterDeletion = compareImmutable(baseline, await captureManifest(projectId));
  ok &= record('account deletion after the backup: redaction accepted, damage and the deleted account still named',
    deletion.draftsDeleted === 1 && deletion.submissionsRedacted >= 7 && redactedBy === 'Former volunteer' && afterDeletion.length === 3
      && codesAt(afterDeletion, 'REVISION_1_HASH_CHANGED', PUB_R1) && codesAt(afterDeletion, 'PUBLICATION_AUDIT_MISSING', PUB)
      && codesAt(afterDeletion, 'AUTH_USER_MISSING', 'demo-collector-a'),
    `${deletion.draftsDeleted} personal draft deleted, ${deletion.submissionsRedacted} visits redacted\n${formatFindings(afterDeletion)}`);

  await wipe();
  const afterWipe = await captureManifest(projectId);
  const lost = compareManifests(baseline, afterWipe);
  ok &= record('wipe removes everything and verify reports the loss',
    afterWipe.totals.documents === 0 && afterWipe.totals.auth_users === 0 && codesAt(lost, 'REVISION_1_MISSING') && codesAt(lost, 'AUTH_USER_MISSING'),
    `${afterWipe.totals.documents} documents and ${afterWipe.totals.auth_users} Auth users left, ${lost.length} findings`);
}

if (phase === 'phase2') {
  const baseline = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const restored = await captureManifest(projectId);
  const findings = compareManifests(baseline, restored);
  ok &= record('restored copy matches the backup', findings.length === 0,
    `${restored.totals.documents} of ${baseline.totals.documents} documents, ${restored.totals.auth_users} of ${baseline.totals.auth_users} Auth users, ${restored.totals.submitted_revisions} submitted revision hashes\n${formatFindings(findings)}`);
  const m1 = (await db.doc(PUB_M1).get()).get('value');
  ok &= record('restored copy holds the value from before the bad edit', m1 === 7.6, `published revision 1 pH is ${m1}`);
  const user = await auth.getUser('demo-reviewer-c');
  ok &= record('Auth user and role claim restored', user.customClaims?.role === 'QC_REVIEWER' && user.email === 'reviewer.c@emulator.invalid', `claims ${JSON.stringify(user.customClaims)}`);

  // Damage the throwaway restored copy and make sure each problem is named.
  const COR = 'submissions/demo-visit-corrected';
  await db.doc('submissions/demo-visit-pending/revisions/ghost-revision/measurements/ghost-m1').set({ measurement_id: 'ghost-m1', value: 1 });
  let f = compareManifests(baseline, await captureManifest(projectId));
  ok &= record('orphan measurement is detected', codesAt(f, 'ORPHAN_MEASUREMENT', 'submissions/demo-visit-pending/revisions/ghost-revision/measurements/ghost-m1'), formatFindings(f));
  await db.doc('submissions/demo-visit-pending/revisions/ghost-revision/measurements/ghost-m1').delete();

  await db.doc(`${COR}/revisions/demo-visit-corrected-r1`).delete();
  f = compareManifests(baseline, await captureManifest(projectId));
  ok &= record('deleted revision 1 breaks the chain and is detected',
    codesAt(f, 'REVISION_CHAIN_BROKEN', COR) && codesAt(f, 'REVISION_1_MISSING', `${COR}/revisions/demo-visit-corrected-r1`) && codesAt(f, 'ORPHAN_MEASUREMENT'), formatFindings(f));

  await db.doc(`${COR}/audit/review-demo-visit-corrected-r2-APPROVE`).delete();
  f = compareManifests(baseline, await captureManifest(projectId));
  ok &= record('approval that lost its audit record is detected', codesAt(f, 'REVIEW_AUDIT_MISSING', COR), formatFindings(f.filter((x) => x.path.startsWith(COR) && x.code.startsWith('REVIEW'))));

  // A superseded correction draft is kept on record and is not an orphan; its link must hold.
  const TWO = 'submissions/demo-visit-two-phones/revisions/demo-visit-two-phones-r2-phone-a';
  await db.doc(TWO).update({ superseded_by: 'ghost-revision' });
  f = compareManifests(baseline, await captureManifest(projectId));
  ok &= record('superseded correction draft that lost its link is detected', codesAt(f, 'SUPERSEDED_BY_MISSING', TWO)
    && !f.some((x) => x.path.includes('two-phones') && x.code.startsWith('ORPHAN')),
    formatFindings(f.filter((x) => x.path.includes('two-phones'))));
  await db.doc(TWO).update({ superseded_by: 'demo-visit-two-phones-r2-phone-b' });

  // The publisher refuses an approval without an independent reviewer; so does verify.
  await db.doc(PUB).update({ science_editors: ['demo-reviewer-c'] });
  f = compareManifests(baseline, await captureManifest(projectId));
  ok &= record('published visit whose reviewer edited it is detected', codesAt(f, 'PUBLICATION_REVIEWER_NOT_INDEPENDENT', PUB) && codesAt(f, 'REVIEWER_NOT_INDEPENDENT', PUB),
    formatFindings(f.filter((x) => x.code.includes('INDEPENDENT'))));
  await db.doc(PUB).update({ science_editors: [] });

  await db.doc(`${PUB}/publication/demo-visit-published-r1`).delete();
  f = compareManifests(baseline, await captureManifest(projectId));
  ok &= record('publication state without its job record is detected', codesAt(f, 'PUBLICATION_JOB_MISSING', PUB), formatFindings(f.filter((x) => x.code.startsWith('PUBLICATION'))));
}

console.log(ok ? `DRILL ${phase} PASS` : `DRILL ${phase} FAIL`);
process.exit(ok ? 0 : 1);

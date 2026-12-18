// Invented records for the backup drill. Emulator only, demo-* project only.
//
// The data covers each place a restore can go wrong: drafts, submitted visits,
// correction chains (revision 1 kept, revision 2 added), approvals made through
// the real review transaction, publication job records, audit trails, messages,
// reviewer notes, draft history, people, invitations and Auth users with claims.
// Every name, email, site and value is made up.

import { applyReviewDecision } from '../../web/lib/reviewSubmission.mjs';

const T = (Timestamp, iso) => Timestamp.fromDate(new Date(iso));

export const DEMO_USERS = [
  { uid: 'demo-collector-a', email: 'collector.a@emulator.invalid', displayName: 'Field Collector A', role: 'COLLECTOR', lab: false },
  { uid: 'demo-editor-b', email: 'editor.b@emulator.invalid', displayName: 'Lab Editor B', role: 'COLLECTOR', lab: true },
  { uid: 'demo-reviewer-c', email: 'reviewer.c@emulator.invalid', displayName: 'Reviewer C', role: 'QC_REVIEWER', lab: true },
  { uid: 'demo-admin-d', email: 'admin.d@emulator.invalid', displayName: 'Admin D', role: 'ADMIN', lab: true },
];

function revision({ Timestamp, GeoPoint, submissionId, revisionId, no, status, site, collectedAt, temp }) {
  const lat = site.latitude + no * 0.0001;
  const lon = site.longitude - no * 0.0001;
  return {
    revision_id: revisionId,
    revision_no: no,
    submission_id: submissionId,
    event_id: `evt-${submissionId}`,
    collector_user_id: 'demo-collector-a',
    site_id: site.site_id,
    revision_status: status,
    created_at: T(Timestamp, collectedAt),
    submitted_at: status === 'SUBMITTED' ? T(Timestamp, collectedAt) : null,
    collected_at: T(Timestamp, collectedAt),
    time_known: true,
    time_imputed: false,
    latitude: lat,
    longitude: lon,
    location: new GeoPoint(lat, lon),
    gps_accuracy_m: 4.5,
    data_collected_by: 'Field Collector A',
    test_type: 'Field Kit',
    method_name: 'Demo method',
    instrument_name: null,
    temp_entered_value: temp,
    temp_entered_unit: 'C',
    temp_c: temp,
    temp_f: Math.round((temp * 9 / 5 + 32) * 100) / 100,
    water_clarity: 'Clear',
    weather_condition: 'Sunny',
    schema_version: '0.3.0',
    mobile_app_version: 'demo-1',
  };
}

function measurements(revisionId, values) {
  return Object.entries(values).map(([code, value], i) => ({
    measurement_id: `${revisionId}-m${i + 1}`,
    parameter_code: code,
    display_name: code,
    value,
    unit_code: code === 'PH' ? 'PH_UNITS' : 'MG_L',
    entered_value: value,
    entered_unit_code: code === 'PH' ? 'PH_UNITS' : 'MG_L',
    method_name: 'Demo method',
    instrument_name: null,
    entered_at: null,
  }));
}

export async function seedDemo({ db, auth, Timestamp, GeoPoint }) {
  for (const u of DEMO_USERS) {
    await auth.createUser({ uid: u.uid, email: u.email, emailVerified: true, displayName: u.displayName, password: 'demo-password-not-real' });
    await auth.setCustomUserClaims(u.uid, { role: u.role, lab_access: u.lab });
    await db.collection('users').doc(u.uid).set({
      uid: u.uid, role: u.role, active: true, lab_access: u.lab, display_name: u.displayName,
      created_at: T(Timestamp, '2026-09-01T12:00:00Z'), updated_at: T(Timestamp, '2026-09-01T12:00:00Z'),
    });
  }
  await db.collection('reviewerDisplayProfiles').doc('demo-reviewer-c').set({ display_name: 'Reviewer C' });

  const sites = [
    { site_id: 'demo-site-1', site_code: 'TEST-001', site_name_public: 'Invented Run upper', latitude: 40.8, longitude: -77.86, active: true },
    { site_id: 'demo-site-2', site_code: 'TEST-002', site_name_public: 'Invented Run lower', latitude: 40.79, longitude: -77.87, active: true },
  ];
  for (const s of sites) await db.collection('siteCatalog').doc(s.site_id).set(s);

  await db.collection('accessInvites').doc('invite-pending-demo').set({
    invitation_id: 'invite-pending-demo', email: 'new.member@emulator.invalid', level: 'LAB', status: 'PENDING',
    created_by: 'demo-admin-d', created_at: T(Timestamp, '2026-12-01T15:00:00Z'),
  });
  await db.collection('accessInvites').doc('invite-accepted-demo').set({
    invitation_id: 'invite-accepted-demo', email: 'editor.b@emulator.invalid', level: 'LAB', status: 'ACCEPTED',
    created_by: 'demo-admin-d', accepted_by: 'demo-editor-b', created_at: T(Timestamp, '2026-10-01T15:00:00Z'),
  });
  await db.collection('identityAudit').doc('id-audit-1').set({
    event: 'LEVEL_CHANGED', level: 'LAB', actor_uid: 'demo-admin-d', target_uid: 'demo-editor-b', reason: 'Invited by an administrator.',
    occurred_at: T(Timestamp, '2026-10-01T15:05:00Z'),
  });
  const request = db.collection('reviewerAccessRequests').doc('demo-reviewer-c');
  await request.set({ uid: 'demo-reviewer-c', status: 'APPROVED', requested_at: T(Timestamp, '2026-09-02T12:00:00Z') });
  await request.collection('audit').doc('request').set({ event: 'REQUESTED', occurred_at: T(Timestamp, '2026-09-02T12:00:00Z') });
  await request.collection('audit').doc('decision').set({ event: 'APPROVED', actor_uid: 'demo-admin-d', occurred_at: T(Timestamp, '2026-09-03T12:00:00Z') });
  const proposal = db.collection('siteCoordinateProposals').doc('demo-proposal-1');
  await proposal.set({ site_id: 'demo-site-2', submitted_by_uid: 'demo-collector-a', status: 'PENDING', latitude: 40.7901, longitude: -77.8702 });
  await proposal.collection('audit').doc('proposed').set({ event: 'PROPOSED', occurred_at: T(Timestamp, '2026-11-05T12:00:00Z') });

  // Visit plans: [id, site, final status, revisions [status, temp, values]]
  const plans = [
    ['demo-visit-draft', sites[0], 'DRAFT', [['DRAFT', 9.5, { PH: 7.1 }]]],
    ['demo-visit-pending', sites[0], 'PENDING_REVIEW', [['SUBMITTED', 10.2, { PH: 7.3, NITRATE: 1.4 }]]],
    ['demo-visit-corrected', sites[1], 'APPROVE', [['SUBMITTED', 11, { PH: 6.4 }], ['SUBMITTED', 11, { PH: 6.9, CHLORIDE: 22.5 }]]],
    ['demo-visit-published', sites[1], 'PUBLISH', [['SUBMITTED', 12.4, { PH: 7.6, PHOSPHATE: 0.08, SULFATE: 14 }]]],
    ['demo-visit-rejected', sites[0], 'REJECT', [['SUBMITTED', 8.1, { PH: 3.2 }]]],
    ['demo-visit-desk-draft', sites[1], 'DESK_DRAFT', [['SUBMITTED', 7.7, { PH: 7.0 }], ['DRAFT', 7.7, { PH: 7.05 }]]],
  ];

  let day = 1;
  for (const [id, site, outcome, revs] of plans) {
    const collectedAt = `2026-11-${String(10 + day++).padStart(2, '0')}T14:30:00Z`;
    const ref = db.collection('submissions').doc(id);
    const revIds = revs.map((_, i) => `${id}-r${i + 1}`);
    const last = revs.length - 1;
    const submittedRevs = revs.filter(([s]) => s === 'SUBMITTED').length;
    const currentIndex = revs[last][0] === 'DRAFT' && last > 0 ? last - 1 : last;
    await ref.set({
      submission_id: id,
      event_id: `evt-${id}`,
      collector_user_id: 'demo-collector-a',
      site_id: site.site_id,
      status: outcome === 'DRAFT' ? 'DRAFT' : 'PENDING_REVIEW',
      current_revision_id: revIds[currentIndex],
      current_revision_no: currentIndex + 1,
      latest_collected_at: T(Timestamp, collectedAt),
      created_at: T(Timestamp, collectedAt),
      updated_at: T(Timestamp, collectedAt),
      submitted_at: submittedRevs ? T(Timestamp, collectedAt) : null,
      schema_version: '0.3.0',
      mobile_app_version: 'demo-1',
      science_editors: outcome === 'APPROVE' ? ['demo-editor-b'] : [],
      ...(outcome === 'DESK_DRAFT' ? { desktop_revision_id: revIds[last], status: 'NEEDS_CORRECTION' } : {}),
    });
    for (const [i, [status, temp, values]] of revs.entries()) {
      const r = ref.collection('revisions').doc(revIds[i]);
      await r.set(revision({ Timestamp, GeoPoint, submissionId: id, revisionId: revIds[i], no: i + 1, status, site, collectedAt, temp }));
      for (const m of measurements(revIds[i], values)) {
        await r.collection('measurements').doc(m.measurement_id).set({ ...m, entered_at: T(Timestamp, collectedAt) });
      }
      if (status === 'SUBMITTED') {
        await r.collection('validationFlags').doc('flag-1').set({ code: 'DEMO_RANGE_CHECK', severity: 'INFO', passed: true });
        await ref.collection('audit').doc(`submitted-${revIds[i]}`).set({
          audit_id: `submitted-${revIds[i]}`, event_type: i === 0 ? 'SUBMITTED' : 'RESUBMITTED', actor_type: 'COLLECTOR',
          actor_id: 'demo-collector-a', occurred_at: T(Timestamp, collectedAt), revision_id: revIds[i],
        });
      }
    }
    if (revs.length > 1) {
      // A correction request on revision 1 came before revision 2 was submitted.
      await ref.collection('audit').doc(`review-${revIds[0]}-NEEDS_CORRECTION`).set({
        audit_id: `review-${revIds[0]}-NEEDS_CORRECTION`, event_type: 'REVIEW_NEEDS_CORRECTION', actor_type: 'QC_REVIEWER',
        actor_id: 'demo-reviewer-c', occurred_at: T(Timestamp, collectedAt), revision_id: revIds[0], reason: 'Recheck pH calibration.',
      });
      await ref.collection('draftHistory').doc('v1').set({ revision: { revision_no: 2 }, saved_at: T(Timestamp, collectedAt), actor: 'demo-editor-b' });
    }
    await ref.collection('messages').doc('note-1').set({ message_id: 'note-1', submission_id: id, text: 'Invented field note.', created_at: T(Timestamp, collectedAt) });
    if (outcome === 'PENDING_REVIEW' || outcome === 'APPROVE') {
      await ref.collection('internalNotes').doc('n1').set({ text: 'Invented reviewer note.', created_at: T(Timestamp, collectedAt) });
    }

    const decide = { APPROVE: 'APPROVE', PUBLISH: 'APPROVE', REJECT: 'REJECT' }[outcome];
    if (decide) {
      await applyReviewDecision({
        db, Timestamp, submissionId: id, expectedRevisionId: revIds[currentIndex], decision: decide,
        reviewerUid: 'demo-reviewer-c', reviewerRole: 'QC_REVIEWER', reviewerDisplayName: 'Reviewer C',
        reason: decide === 'REJECT' ? 'Invented rejection reason.' : null,
        now: new Date(Date.parse(collectedAt) + 86_400_000),
      });
    }
    if (outcome === 'PUBLISH') {
      // Same shape the publisher writes when it finishes (publication/orchestrator.mjs markPublished).
      const rev = revIds[currentIndex];
      const at = T(Timestamp, new Date(Date.parse(collectedAt) + 2 * 86_400_000).toISOString());
      await ref.update({ status: 'PUBLISHED', published_at: at, updated_at: at });
      await ref.collection('publication').doc(rev).set({
        revision_id: rev, status: 'PUBLISHED', attempt_count: 1, last_attempt_at: at, active_lease_token: null,
        lease_expires_at: null, published_at: at, last_error_code: null, last_error_message: null,
        arcgis_observation_object_id: 101, arcgis_observation_global_id: '{00000000-0000-4000-8000-000000000101}', latest_site_object_id: 2,
      });
      await ref.collection('audit').doc(`publish-${rev}`).set({
        audit_id: `publish-${rev}`, event_type: 'ARCGIS_PUBLISHED', actor_type: 'PUBLISHING_SERVICE', actor_id: null,
        occurred_at: at, previous_state: 'PUBLISHING', new_state: 'PUBLISHED', revision_id: rev, reason: null,
      });
    }
  }

  // Returned visits corrected from two phones (firestore.rules allows a collector more than one N+1
  // draft; profile/collector.mjs opens the newest and marks the others superseded_by on a lab save).
  //   demo-visit-two-phones: the lab took the newer draft on the desk; the older one is superseded.
  //   demo-visit-left-draft: phone B resubmitted; phone A's older draft stays on record beside it.
  for (const [id, site, collectedAt, desk] of [
    ['demo-visit-two-phones', sites[0], '2026-11-20T14:30:00Z', true],
    ['demo-visit-left-draft', sites[1], '2026-11-21T14:30:00Z', false],
  ]) {
    const ref = db.collection('submissions').doc(id);
    const r1 = `${id}-r1`, phoneA = `${id}-r2-phone-a`, phoneB = `${id}-r2-phone-b`;
    await ref.set({
      submission_id: id, event_id: `evt-${id}`, collector_user_id: 'demo-collector-a', site_id: site.site_id, status: 'PENDING_REVIEW',
      current_revision_id: r1, current_revision_no: 1, latest_collected_at: T(Timestamp, collectedAt), created_at: T(Timestamp, collectedAt),
      updated_at: T(Timestamp, collectedAt), submitted_at: T(Timestamp, collectedAt), schema_version: '0.3.0', mobile_app_version: 'demo-1',
    });
    const add = async (revisionId, no, status, values, extra = {}) => {
      const r = ref.collection('revisions').doc(revisionId);
      await r.set({ ...revision({ Timestamp, GeoPoint, submissionId: id, revisionId, no, status, site, collectedAt, temp: 10.5 }), ...extra });
      for (const m of measurements(revisionId, values)) await r.collection('measurements').doc(m.measurement_id).set({ ...m, entered_at: T(Timestamp, collectedAt) });
    };
    await add(r1, 1, 'SUBMITTED', { PH: 7.1 });
    await applyReviewDecision({
      db, Timestamp, submissionId: id, expectedRevisionId: r1, decision: 'NEEDS_CORRECTION', reason: 'Recheck the pH probe.',
      reviewerUid: 'demo-reviewer-c', reviewerRole: 'QC_REVIEWER', reviewerDisplayName: 'Reviewer C', now: new Date(Date.parse(collectedAt) + 86_400_000),
    });
    await add(phoneA, 2, 'DRAFT', { PH: 7.3 }, desk ? { superseded_by: phoneB } : {});
    await add(phoneB, 2, desk ? 'DRAFT' : 'SUBMITTED', { PH: 7.4 });
    if (desk) {
      await ref.update({ desktop_revision_id: phoneB, web_owned: true, science_editors: ['demo-editor-b'] });
    } else {
      await ref.update({ status: 'PENDING_REVIEW', current_revision_id: phoneB, current_revision_no: 2 });
    }
  }
}

import { createHash, randomUUID } from 'node:crypto';
import { GeoPoint } from 'firebase-admin/firestore';
import { AccessError, currentAccount } from './access.mjs';
import { accountLevel, canOpen } from './roles.mjs';
import { editScience, editable, eastern, formConfig, fail, only, text } from './collector_science.mjs';
import { checkDay, visitDay } from '../workbook/visits.mjs';
import { collectorImport } from './collector_import.mjs';
import { sheetWorkbook } from './sheet_workbook.mjs';
import { createLab } from './lab.mjs';

const allowedStates = new Set(['DRAFT', 'NEEDS_CORRECTION', 'PUBLISHED']);
const denied = () => fail('This observation is unavailable to this account.', 'permission-denied');
const conflict = () => fail('This visit changed on another device. Reload it before saving.', 'aborted');
function id(value) {
  if (
    !value ||
    typeof value !== 'string' ||
    value.length > 160 ||
    /[/\u0000-\u001f]/.test(value) ||
    /^\.{1,2}$/.test(value)
  )
    fail('Invalid identifier.');
  return value;
}
async function permissions(tx, db, account) {
  const p = (await tx.get(db.collection('users').doc(account.uid))).data();
  const level = accountLevel({ claims: account.customClaims, profile: p, emailVerified: account.emailVerified });
  if (!level)
    fail('Complete your verified collector profile or contact your administrator.', 'permission-denied');
  if (!canOpen(level, 'collector'))
    fail('The Collector is for lab members. Ask an administrator for lab access.', 'permission-denied');
  return { admin: level === 'ADMIN', level };
}
async function siteFor(tx, db, siteId) {
  const site = (await tx.get(db.collection('siteCatalog').doc(id(siteId)))).data();
  if (
    !site?.active ||
    /^(TEST|SYN)(?:[-_]|$)/i.test(site.site_code ?? '') ||
    /^site-(test|synthetic)/i.test(siteId)
  )
    fail('Choose a confirmed, active monitoring site.');
  return { ...site, site_id: siteId };
}

// The open drafts of a visit, the current one first. A collector may leave more than one N+1
// correction draft on the server (a reinstall, a second phone, iOS "New observation"); the newest
// one is current and the others stay on record. Ties fall back to the revision id, so every reader
// picks the same draft.
export function openDrafts(parent, docs) {
  return docs
    .filter(
      (d) =>
        d.get('revision_status') === 'DRAFT' &&
        !d.get('superseded_by') &&
        (d.id === parent.current_revision_id || d.get('revision_no') === parent.current_revision_no + 1),
    )
    .sort((a, b) => b.createTime.toMillis() - a.createTime.toMillis() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

async function readVisit(tx, ref) {
  const snap = await tx.get(ref);
  const parent = snap.data();
  if (!parent) denied();
  const revisions = await tx.get(ref.collection('revisions'));
  const drafts = openDrafts(parent, revisions.docs);
  const selected = parent.desktop_revision_id ?? drafts[0]?.id ?? parent.current_revision_id;
  const current = revisions.docs.find((r) => r.id === selected);
  if (!current) fail('The field device is still syncing. Refresh when it finishes.', 'unavailable');
  const rows = await tx.get(current.ref.collection('measurements'));
  const hash = createHash('sha256');
  for (const doc of [snap, ...revisions.docs, ...rows.docs]) {
    hash.update(JSON.stringify([doc.ref.path, doc.updateTime.seconds, doc.updateTime.nanoseconds]));
  }
  const rev = current.data();
  if (
    rev.submission_id !== ref.id ||
    rev.site_id !== parent.site_id ||
    rev.event_id !== parent.event_id ||
    rev.collector_user_id !== parent.collector_user_id ||
    rev.revision_id !== current.id
  )
    fail('Record links require administrator review.');
  return {
    parent,
    rev,
    readings: rows.docs.map((m) => ({ ...m.data(), measurement_id: m.id })),
    current,
    rows,
    revisions,
    drafts,
    version: hash.digest('hex'),
  };
}

function location(rev) {
  return rev.latitude == null || rev.longitude == null ? null : new GeoPoint(rev.latitude, rev.longitude);
}
function audit(tx, ref, uid, rev, from, to, now, event, fields) {
  const log = ref.collection('audit').doc();
  tx.create(log, {
    audit_id: log.id,
    actor_type: 'COLLECTOR',
    actor_id: uid,
    revision_id: rev.revision_id,
    previous_state: from,
    new_state: to,
    event_type: event,
    occurred_at: now,
    reason: rev.revision_note ?? null,
    metadata: { fields },
  });
}
function createDraft(tx, db, uid, rev, readings, now, source) {
  const ref = db.collection('submissions').doc(rev.submission_id);
  const r = ref.collection('revisions').doc(rev.revision_id);
  tx.create(ref, {
    submission_id: ref.id,
    event_id: rev.event_id,
    collector_user_id: uid,
    site_id: rev.site_id,
    status: 'DRAFT',
    current_revision_id: r.id,
    current_revision_no: 1,
    desktop_revision_id: r.id,
    latest_collected_at: rev.collected_at,
    created_at: now,
    updated_at: now,
    submitted_at: null,
    mobile_app_version: rev.mobile_app_version,
    schema_version: rev.schema_version,
    science_editors: [uid],
    web_owned: true,
    collector_stage: rev.collection_stage,
    ...(source ? { import_source: source } : {}),
  });
  tx.create(r, { ...rev, location: location(rev), revision_status: 'DRAFT', submitted_at: null });
  for (const m of readings)
    tx.create(r.collection('measurements').doc(m.measurement_id), { ...m, entered_at: now });
  audit(tx, ref, uid, rev, null, 'DRAFT', now, source ? 'WORKBOOK_DRAFT' : 'DESKTOP_DRAFT', []);
  return ref.id;
}

function sheetRow({ parent, rev, readings, version }) {
  return {
    id: parent.submission_id,
    siteId: parent.site_id,
    status: parent.status,
    number: rev.revision_no,
    schema: rev.schema_version,
    draft: rev.revision_status === 'DRAFT',
    locked: Boolean(parent.desktop_revision_id),
    canEdit: allowedStates.has(parent.status) && ['0.2.0', '0.3.0'].includes(rev.schema_version),
    version,
    data: editable(rev, readings),
    feedback: parent.review_comment ?? '',
  };
}

async function openVisit(tx, record) {
  const { parent, rev, readings, version, revisions } = record;
  const history = await Promise.all(
    revisions.docs
      .filter((r) => r.get('revision_status') === 'SUBMITTED')
      .map(async (snap) => {
        const r = snap.data();
        const ms =
          snap.id === rev.revision_id
            ? readings
            : (await tx.get(snap.ref.collection('measurements'))).docs.map((m) => m.data());
        return { number: r.revision_no, submitted: eastern(r.submitted_at), data: editable(r, ms) };
      }),
  );
  const flags = await tx.get(record.current.ref.collection('validationFlags'));
  return {
    id: parent.submission_id,
    siteId: parent.site_id,
    status: parent.status,
    number: rev.revision_no,
    schema: rev.schema_version,
    draft: rev.revision_status === 'DRAFT',
    locked: Boolean(parent.desktop_revision_id),
    canEdit: allowedStates.has(parent.status) && ['0.2.0', '0.3.0'].includes(rev.schema_version),
    version,
    data: editable(rev, readings),
    history: history.sort((a, b) => b.number - a.number),
    feedback: parent.review_comment ?? '',
    flags: flags.docs.map((d) => d.get('message')).filter(Boolean),
    source: parent.import_source
      ? {
          sheet: parent.import_source.sheet,
          row: parent.import_source.row,
          file: parent.import_source.file_name,
        }
      : null,
  };
}

/**
 * Every saved change to a visit's drafts, newest first: who, when, and the value before and after. It is
 * worked out from the before-image that each save already leaves, so it covers visits saved before this
 * list existed.
 */
async function changeLog(tx, db, record) {
  const { parent, revisions } = record;
  const ref = db.collection('submissions').doc(parent.submission_id);
  const images = (await tx.get(ref.collection('draftHistory').orderBy('saved_at', 'desc').limit(150))).docs.sort((a, b) => a.createTime.toMillis() - b.createTime.toMillis()).map((d) => d.data());
  const latest = new Map();
  for (const current of revisions.docs) latest.set(current.id, editable(current.data(), (await tx.get(current.ref.collection('measurements'))).docs.map((m) => m.data())));
  // The save that starts a correction has no before-image of its own: the revision it corrects is one.
  const events = (await tx.get(ref.collection('audit'))).docs.map((d) => d.data());
  const starts = revisions.docs.filter((r) => r.get('revision_no') > 1).flatMap((r) => {
    const previous = revisions.docs.find((p) => p.get('revision_no') === r.get('revision_no') - 1 && p.get('revision_status') === 'SUBMITTED');
    const made = events.filter((e) => e.revision_id === r.id && e.event_type === 'DESKTOP_SAVED').sort((a, b) => a.occurred_at.toMillis() - b.occurred_at.toMillis())[0];
    return previous && made ? [{ r, previous, made }] : [];
  });
  const people = new Map();
  for (const uid of new Set([...images.map((h) => h.actor), ...starts.map((s) => s.made.actor_id)])) people.set(uid, (await tx.get(db.collection('users').doc(uid))).get('display_name') || 'Former member');
  const differences = (before, after) => {
    const changes = [];
    if (before && after) {
      // Attribution is not in the before-image, so that deleting an account can remove it everywhere.
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) if (!['readings', 'data_collected_by', 'collector_organization'].includes(key) && (before[key] ?? '') !== (after[key] ?? '')) changes.push({ field: key, before: before[key] ?? null, after: after[key] ?? null });
      for (const code of new Set([...Object.keys(before.readings), ...Object.keys(after.readings)]))
        if (JSON.stringify(before.readings[code] ?? null) !== JSON.stringify(after.readings[code] ?? null)) changes.push({ field: 'reading:' + code, before: before.readings[code] ?? null, after: after.readings[code] ?? null });
    }
    return changes;
  };
  const stateAfter = (revisionId, from) => {
    const next = images.slice(from).find((n) => n.revision.revision_id === revisionId);
    return next ? editable(next.revision, next.readings) : latest.get(revisionId);
  };
  const entries = [
    ...starts.map(({ r, previous, made }) => ({ at: made.occurred_at.toDate().toISOString(), by: people.get(made.actor_id), revision: r.get('revision_no'), changes: differences(latest.get(previous.id), stateAfter(r.id, 0)) })),
    ...images.map((h, i) => ({ at: h.saved_at.toDate().toISOString(), by: people.get(h.actor), revision: h.revision.revision_no, changes: differences(editable(h.revision, h.readings), stateAfter(h.revision.revision_id, i + 1)) })),
  ];
  return { entries: entries.filter((e) => e.changes.length).sort((a, b) => b.at.localeCompare(a.at)) };
}

async function saveVisit({ tx, db, account, data, now, links = {}, marks = {}, editors = [] }) {
  const uid = account.uid;
  const ref = db.collection('submissions').doc(id(data.id));
  const old = await readVisit(tx, ref);
  const { parent, rev, readings, current, rows } = old;
  if (old.version !== data.version) conflict();
  if (!allowedStates.has(parent.status))
    fail('This visit is already in review or closed.', 'failed-precondition');
  const site = await siteFor(tx, db, parent.site_id);
  const submitting = data.action === 'submit';
  const correction = rev.revision_status === 'SUBMITTED';
  if (submitting && (correction || parent.desktop_revision_id !== current.id))
    fail('Save this draft on the web before submitting.');
  if (!correction && rev.revision_status !== 'DRAFT') conflict();
  if (correction && !['NEEDS_CORRECTION', 'PUBLISHED'].includes(parent.status)) conflict();
  const base = { ...rev };
  if (correction) {
    delete base.validation;
    Object.assign(base, {
      revision_id: randomUUID(),
      revision_no: parent.current_revision_no + 1,
      revision_status: 'DRAFT',
      created_at: now,
      submitted_at: null,
      revision_note: null,
      collection_stage: 'DRAFT',
    });
  }
  const changes = submitting ? {} : data.changes;
  const { revision, measurements } = editScience({ base, readings, changes, site, now, submitting, links, marks });
  if (revision.revision_no !== (parent.status === 'DRAFT' ? 1 : parent.current_revision_no + 1)) conflict();
  if (visitDay(revision.collected_at) !== visitDay(parent.latest_collected_at) || submitting) {
    const reserve = await checkDay(tx, db, site.site_id, revision.collected_at, ref.id);
    if (!reserve)
      fail(
        'Another visit exists at this site on that day. Ask the lab to reconcile the visits.',
        'already-exists',
      );
    reserve(now);
  }
  const r = ref.collection('revisions').doc(revision.revision_id);
  const doc = { ...revision, location: location(revision), mobile_app_version: 'collector-web-1' };
  if (correction) tx.create(r, doc);
  else tx.set(r, doc);
  if (!correction && !submitting) {
    // Keep a private before-image for recovery of an explicitly cleared draft value.
    const snapshot = { ...rev };
    // Leave attribution on the revision, where account deletion can redact it.
    delete snapshot.data_collected_by;
    delete snapshot.collector_organization;
    tx.create(ref.collection('draftHistory').doc(old.version), {
      revision: snapshot,
      readings,
      saved_at: now,
      actor: uid,
    });
    for (const previous of rows.docs) {
      if (!measurements.some((m) => m.measurement_id === previous.id)) tx.delete(previous.ref);
    }
  }
  if (!submitting)
    for (const m of measurements) tx.set(r.collection('measurements').doc(id(m.measurement_id)), m);
  // The lab now owns the visit, so the phone can no longer write it. Older open N+1 drafts the
  // collector left on the server stay on record, marked as replaced by the draft the lab works in.
  for (const other of old.drafts)
    if (other.id !== r.id) tx.update(other.ref, { superseded_by: r.id, superseded_at: now });
  const status = submitting ? (revision.revision_no === 1 ? 'SUBMITTED' : 'RESUBMITTED') : parent.status;
  const patch = {
    desktop_collected_at: submitting ? null : revision.collected_at,
    status,
    updated_at: now,
    collector_stage: revision.collection_stage,
    desktop_revision_id: submitting ? null : r.id,
    // Server-owned and never cleared: the phone rules refuse any later write to this visit, also
    // after submit clears the temporary desktop lock and a reviewer returns it for correction.
    web_owned: true,
    science_editors: [...new Set([...(parent.science_editors ?? []), uid, ...editors])],
    ...(submitting || parent.status === 'DRAFT' ? { latest_collected_at: revision.collected_at } : {}),
  };
  if (submitting)
    Object.assign(patch, {
      current_revision_id: r.id,
      current_revision_no: revision.revision_no,
      submitted_at: now,
      mobile_app_version: doc.mobile_app_version,
      reviewed_at: null,
      reviewed_revision_id: null,
      reviewer_user_id: null,
      review_decision: null,
      review_comment: null,
      published_at: null,
      overall_quality_score: null,
      anomaly_score: null,
      warning_flag_count: null,
      error_flag_count: null,
      info_flag_count: null,
      ...(parent.status === 'PUBLISHED'
        ? { prior_publication: parent.prior_publication ?? parent.current_revision_id }
        : {}),
    });
  tx.update(ref, patch);
  audit(
    tx,
    ref,
    uid,
    revision,
    parent.status,
    status,
    now,
    submitting ? 'DESKTOP_SUBMITTED' : 'DESKTOP_SAVED',
    [...Object.keys(changes), ...Object.keys(changes.readings ?? {})],
  );
  return { id: ref.id, status };
}

const lab = createLab({ siteFor, readVisit, saveVisit, id });

export async function collectorWorkspace({ db, auth, uid, data, now = new Date() }) {
  const account = await currentAccount(auth, uid);
  if (!data || typeof data.action !== 'string') fail('Choose an action.');
  const accessFor = (tx) => permissions(tx, db, account);
  if (data.action.startsWith('lab.')) return lab({ db, auth, account, data, now, accessFor });
  if (data.action === 'import') {
    await db.runTransaction(accessFor);
    return collectorImport({ db, uid, data, now, accessFor, createDraft, siteFor });
  }
  if (data.action === 'rows') {
    // The spreadsheet's compact read. One unreadable visit never hides the others.
    only(data, ['action', 'ids']);
    if (!Array.isArray(data.ids) || !data.ids.length || data.ids.length > 40) fail('Open up to 40 visits at a time.');
    const refs = [...new Set(data.ids)].map((value) => db.collection('submissions').doc(id(value)));
    await db.runTransaction(accessFor, { readOnly: true });
    return {
      rows: await Promise.all(
        refs.map((ref) =>
          db.runTransaction(async (tx) => sheetRow(await readVisit(tx, ref)), { readOnly: true }).catch((error) => {
            if (!(error instanceof AccessError)) throw error;
            return { id: ref.id, error: error.message };
          }),
        ),
      ),
    };
  }
  if (data.action === 'workbook') {
    only(data, ['action', 'columns', 'rows']);
    await db.runTransaction(accessFor, { readOnly: true });
    return { fileBase64: await sheetWorkbook(data, now) };
  }
  return db.runTransaction(async (tx) => {
    const access = await accessFor(tx);
    switch (data.action) {
      case 'config':
        return { ...formConfig, ...access };
      case 'open':
        only(data, ['action', 'id']);
        return openVisit(tx, await readVisit(tx, db.collection('submissions').doc(id(data.id))));
      case 'changes':
        only(data, ['action', 'id']);
        return changeLog(tx, db, await readVisit(tx, db.collection('submissions').doc(id(data.id))));
      case 'create': {
        only(data, ['action', 'siteId', 'changes', 'requestId']);
        // Old clients may omit the key; a sheet row retains its key across retries.
        // A receipt and its visit commit together, under the same authorization and day guard.
        let receipt, fingerprint;
        if (data.requestId !== undefined) {
          if (typeof data.requestId !== 'string' || !/^new-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.requestId))
            fail('Invalid creation request identifier.');
          const digest = createHash('sha256').update(JSON.stringify([uid, data.requestId])).digest('hex');
          receipt = db.collection('collectorCreateRequests').doc(digest);
          const canonical = JSON.stringify([data.siteId, data.changes], (_key, value) =>
            value && typeof value === 'object' && !Array.isArray(value)
              ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]))
              : value);
          fingerprint = createHash('sha256').update(canonical).digest('hex');
          const prior = (await tx.get(receipt)).data();
          if (prior) {
            if (prior.fingerprint !== fingerprint) fail('This creation request already saved a different visit. Refresh and open the saved visit before making changes.', 'already-exists');
            return { id: prior.submission_id };
          }
        }
        const site = await siteFor(tx, db, data.siteId);
        const base = {
          submission_id: randomUUID(),
          revision_id: randomUUID(),
          revision_no: 1,
          event_id: randomUUID(),
          site_id: site.site_id,
          collector_user_id: uid,
          created_at: now,
          schema_version: '0.3.0',
          mobile_app_version: 'collector-web-1',
          collection_stage: 'DRAFT',
        };
        const { revision, measurements } = editScience({
          base,
          readings: [],
          changes: data.changes,
          site,
          now,
        });
        const reserve = await checkDay(tx, db, site.site_id, revision.collected_at);
        if (!reserve)
          fail(
            'A visit already exists for this site and day. Open it from Observations or contact the lab.',
            'already-exists',
          );
        reserve(now);
        const createdId = createDraft(tx, db, uid, revision, measurements, now);
        if (receipt) tx.create(receipt, { submission_id: createdId, fingerprint, created_at: now });
        return { id: createdId };
      }
      case 'save':
      case 'submit':
        only(
          data,
          data.action === 'save' ? ['action', 'id', 'version', 'changes'] : ['action', 'id', 'version'],
        );
        return saveVisit({ tx, db, data, now, account });
      default:
        fail('Unknown collector action.');
    }
  });
}

'use client';

/**
 * Read-only Firestore access for the reviewer UI, using the client SDK under the
 * reviewer's own credentials. Every call here is a read: firebase/firestore.rules
 * grants QC_REVIEWER/ADMIN read access to submissions and their subcollections
 * and denies them all client-side writes.
 *
 * Subcollections are fetched unordered and sorted in JS. A Firestore `orderBy`
 * silently drops documents that lack the ordered field, and the reviewer must
 * see everything that is actually stored.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  documentId,
  limit,
  startAfter,
  type QueryConstraint,
  query,
  where,
  type DocumentSnapshot,
  type Firestore,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';

import { APPROVED_STATUSES, isApprovedRevision, type ExportRecord } from './csvExport.mjs';
import { visitMatches, type ExportFilter } from './exportView.mjs';
import { clientDb } from './firebase-client';
import { toDate } from './format';
import { SITE_HISTORY_MAX_SUBMISSIONS, siteHistoryQuery } from './siteHistory.mjs';
import type { QueuePage, QueueQueryOptions, ReviewerDisplayProfile } from './queue-types';
import type {
  AttachmentDoc,
  AuditDoc,
  MeasurementDoc,
  RevisionDoc,
  SiteDoc,
  SubmissionDetail,
  SubmissionDoc,
  ValidationFlagDoc,
} from './types';

function docData<T>(snapshot: DocumentSnapshot): T | null {
  return snapshot.exists() ? ({ ...(snapshot.data() as object) } as T) : null;
}

function allData<T>(snapshot: QuerySnapshot | null): T[] {
  return (snapshot?.docs ?? []).map((d) => ({ ...(d.data() as object) }) as T);
}

async function fetchSite(db: Firestore, siteId: string | undefined): Promise<SiteDoc | null> {
  if (!siteId) return null;
  try {
    return docData<SiteDoc>(await getDoc(doc(db, 'siteCatalog', siteId)));
  } catch {
    // A missing or unreadable site must not blank out the whole queue.
    return null;
  }
}

async function fetchRevision(
  db: Firestore,
  submissionId: string,
  revisionId: string | undefined,
): Promise<RevisionDoc | null> {
  if (!revisionId) return null;
  return docData<RevisionDoc>(await getDoc(doc(db, 'submissions', submissionId, 'revisions', revisionId)));
}

async function fetchCollectorProfile(db: Firestore, uid: string): Promise<ReviewerDisplayProfile | null> {
  if (!uid) return null;
  try {
    const profile = docData<ReviewerDisplayProfile>(await getDoc(doc(db, 'reviewerDisplayProfiles', uid)));
    return profile?.identity_verified === true && profile.uid === uid && typeof profile.display_name === 'string' && profile.display_name.trim()
      ? profile : null;
  } catch {
    // A missing/denied projection remains unavailable; never infer identity verification from a name.
    return null;
  }
}

/** Verified display names for the given account IDs; IDs without a verified profile are left out. */
export async function fetchPersonNames(uids: string[]): Promise<Record<string, string>> {
  const db = clientDb();
  const unique = [...new Set(uids.filter(Boolean))];
  const profiles = await Promise.all(unique.map(uid => fetchCollectorProfile(db, uid)));
  const names: Record<string, string> = {};
  profiles.forEach((profile, i) => { if (profile?.display_name) names[unique[i]] = profile.display_name.trim(); });
  return names;
}

/**
 * Bounded queue/history pages. Document-ID ordering preserves legacy records that lack dates;
 * date sorting/filtering applies to loaded rows and the screen states that scope explicitly.
 * Exact site/collector/status filters are applied by Firestore before pagination.
 */
export async function fetchQueue(options: QueueQueryOptions = {}): Promise<QueuePage> {
  const db = clientDb();
  const pageSize = Number.isInteger(options.pageSize) ? Math.max(1, Math.min(100, options.pageSize!)) : 100;
  const constraints: QueryConstraint[] = [];
  const status = options.mode !== 'history' ? 'PENDING_REVIEW' : options.status;
  if (status) constraints.push(where('status', '==', status));
  if (options.siteId?.trim()) constraints.push(where('site_id', '==', options.siteId.trim()));
  if (options.collectorUid?.trim()) constraints.push(where('collector_user_id', '==', options.collectorUid.trim()));
  // The default pending queue pages in wait order (status + updated_at index), so the longest-waiting
  // submissions are always on the first page. Filtered and history views page by document ID, which
  // also keeps legacy records that lack dates.
  if (options.mode !== 'history' && !options.siteId?.trim() && !options.collectorUid?.trim()) {
    constraints.push(orderBy('updated_at', 'asc'));
  }
  constraints.push(orderBy(documentId(), 'asc'));
  if (options.cursor) constraints.push(startAfter(options.cursor));
  constraints.push(limit(pageSize + 1));
  const snapshot = await getDocs(query(collection(db, 'submissions'), ...constraints));
  const selected = snapshot.docs.slice(0, pageSize);
  const sites = new Map<string, Promise<SiteDoc | null>>();
  const profiles = new Map<string, Promise<ReviewerDisplayProfile | null>>();
  const collectorProfile = (uid: string) => fetchCollectorProfile(db, uid);
  const rows = await Promise.all(selected.map(async submissionSnapshot => {
    const raw = { ...(submissionSnapshot.data() as object) } as SubmissionDoc;
    const submission = { ...raw, submission_id: raw.submission_id ?? submissionSnapshot.id };
    if (!sites.has(submission.site_id)) sites.set(submission.site_id, fetchSite(db, submission.site_id));
    if (!profiles.has(submission.collector_user_id)) profiles.set(submission.collector_user_id, collectorProfile(submission.collector_user_id));
    const [site, currentRevision, profile] = await Promise.all([
      sites.get(submission.site_id)!,
      fetchRevision(db, submission.submission_id, submission.current_revision_id),
      profiles.get(submission.collector_user_id)!,
    ]);
    return { submission, site, currentRevision, collectorProfile: profile };
  }));
  return { rows, hasMore: snapshot.docs.length > pageSize, cursor: selected.at(-1) ?? null };
}

/** Everything the detail page needs, in one parallel fan-out. */
export async function fetchSubmissionDetail(submissionId: string): Promise<SubmissionDetail | null> {
  const db = clientDb();

  const submission = docData<SubmissionDoc>(await getDoc(doc(db, 'submissions', submissionId)));
  if (!submission) return null;
  submission.submission_id = submission.submission_id ?? submissionId;

  const currentRevisionId = submission.current_revision_id;
  const revisionPath = ['submissions', submissionId, 'revisions', currentRevisionId ?? '__none__'] as const;

  const [site, currentRevision, revisionsSnapshot, auditSnapshot, measurements, flags, attachments] = await Promise.all(
    [
      fetchSite(db, submission.site_id),
      fetchRevision(db, submissionId, currentRevisionId),
      getDocs(collection(db, 'submissions', submissionId, 'revisions')),
      getDocs(collection(db, 'submissions', submissionId, 'audit')),
      currentRevisionId ? getDocs(collection(db, ...revisionPath, 'measurements')) : null,
      currentRevisionId ? getDocs(collection(db, ...revisionPath, 'validationFlags')) : null,
      currentRevisionId ? getDocs(collection(db, ...revisionPath, 'attachments')) : null,
    ],
  );

  return {
    submission,
    site,
    currentRevision,
    measurements: allData<MeasurementDoc>(measurements).sort((a, b) =>
      (a.display_name ?? a.parameter_code ?? '').localeCompare(b.display_name ?? b.parameter_code ?? ''),
    ),
    flags: allData<ValidationFlagDoc>(flags),
    attachments: allData<AttachmentDoc>(attachments),
    revisions: allData<RevisionDoc>(revisionsSnapshot).sort((a, b) => (a.revision_no ?? 0) - (b.revision_no ?? 0)),
    audit: allData<AuditDoc>(auditSnapshot).sort(
      (a, b) => (toDate(a.occurred_at)?.valueOf() ?? 0) - (toDate(b.occurred_at)?.valueOf() ?? 0),
    ),
  };
}

/* ------------------------------------------------ site history and export */

/** Runs `task` over `items` with at most `width` reads in flight, preserving order. */
async function mapLimit<T, R>(items: T[], width: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  return results;
}

const READ_WIDTH = 8;

/**
 * Pages through `submissions` by document ID under the given filters. Document-ID ordering keeps
 * legacy records that lack dates; `max` bounds the number of submissions loaded.
 */
async function pageSubmissions(
  db: Firestore,
  filters: QueryConstraint[],
  { pageSize = 100, max = Number.POSITIVE_INFINITY, onPage }: { pageSize?: number; max?: number; onPage?: (loaded: number) => void } = {},
): Promise<{ docs: QueryDocumentSnapshot[]; truncated: boolean }> {
  const docs: QueryDocumentSnapshot[] = [];
  let cursor: QueryDocumentSnapshot | null = null;
  for (;;) {
    const constraints: QueryConstraint[] = [...filters, orderBy(documentId(), 'asc')];
    if (cursor) constraints.push(startAfter(cursor));
    constraints.push(limit(pageSize + 1));
    const snapshot = await getDocs(query(collection(db, 'submissions'), ...constraints));
    const page = snapshot.docs.slice(0, pageSize);
    docs.push(...page);
    onPage?.(docs.length);
    if (snapshot.docs.length <= pageSize) return { docs, truncated: false };
    if (docs.length >= max) return { docs, truncated: true };
    cursor = page.at(-1) ?? null;
  }
}

interface RecordCaches {
  sites: Map<string, Promise<SiteDoc | null>>;
  profiles: Map<string, Promise<ReviewerDisplayProfile | null>>;
}

function cached<T>(map: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  if (!map.has(key)) map.set(key, load());
  return map.get(key)!;
}

/**
 * One submission with its revisions and their measurements. `revisions: 'approved'` loads only the
 * current human-approved revision (none when the submission is not approved); `'all'` loads every
 * stored revision. A failed read fails the whole load rather than returning an incomplete record.
 */
async function loadRecord(
  db: Firestore,
  snapshot: QueryDocumentSnapshot,
  revisions: 'approved' | 'all',
  caches: RecordCaches,
): Promise<ExportRecord> {
  const raw = { ...(snapshot.data() as object) } as SubmissionDoc;
  const submission: SubmissionDoc = { ...raw, submission_id: raw.submission_id ?? snapshot.id };
  const [site, collectorProfile] = await Promise.all([
    cached(caches.sites, submission.site_id ?? '', () => fetchSite(db, submission.site_id)),
    cached(caches.profiles, submission.collector_user_id ?? '', () => fetchCollectorProfile(db, submission.collector_user_id)),
  ]);
  let revisionDocs: RevisionDoc[];
  if (revisions === 'approved') {
    const approvedId = submission.current_revision_id;
    const revision = isApprovedRevision(submission, approvedId) ? await fetchRevision(db, submission.submission_id, approvedId) : null;
    revisionDocs = revision ? [{ ...revision, revision_id: revision.revision_id ?? approvedId }] : [];
  } else {
    const snapshotRevisions = await getDocs(collection(db, 'submissions', submission.submission_id, 'revisions'));
    revisionDocs = snapshotRevisions.docs.map(d => {
      const data = { ...(d.data() as object) } as RevisionDoc;
      return { ...data, revision_id: data.revision_id ?? d.id };
    });
  }
  const withMeasurements = await Promise.all(revisionDocs.map(async revision => ({
    revision,
    measurements: allData<MeasurementDoc>(await getDocs(collection(db, 'submissions', submission.submission_id, 'revisions', revision.revision_id, 'measurements'))),
  })));
  return {
    submission,
    site,
    collectorProfile,
    revisions: withMeasurements.sort((a, b) => (a.revision.revision_no ?? 0) - (b.revision.revision_no ?? 0)),
  };
}

export interface SiteHistoryResult {
  siteId: string;
  site: SiteDoc | null;
  records: ExportRecord[];
  /** True when the site has more than SITE_HISTORY_MAX_SUBMISSIONS submissions; only that many loaded. */
  truncated: boolean;
}

/**
 * Every submission recorded for one site, with every stored revision and its measurements. Read-only,
 * under the reviewer's own credentials and firebase/firestore.rules.
 */
export async function fetchSiteHistory(siteId: string): Promise<SiteHistoryResult> {
  const db = clientDb();
  const plan = siteHistoryQuery(siteId);
  const filter = plan.where[0];
  const caches: RecordCaches = { sites: new Map(), profiles: new Map() };
  const [site, { docs, truncated }] = await Promise.all([
    cached(caches.sites, filter.value, () => fetchSite(db, filter.value)),
    pageSubmissions(db, [where(filter.field, filter.op, filter.value)], { pageSize: plan.pageSize, max: SITE_HISTORY_MAX_SUBMISSIONS }),
  ]);
  const records = await mapLimit(docs, READ_WIDTH, snapshot => loadRecord(db, snapshot, 'all', caches));
  return { siteId: filter.value, site, records, truncated };
}

/**
 * Submission documents and the site catalog for the sampling calendar. Submission documents only:
 * no revisions or measurements are read, so the calendar stays light as the record grows.
 */
export async function fetchVisitCalendarData(): Promise<{ submissions: SubmissionDoc[]; sites: SiteDoc[]; truncated: boolean }> {
  const db = clientDb();
  const [siteSnapshot, { docs, truncated }] = await Promise.all([
    getDocs(collection(db, 'siteCatalog')),
    pageSubmissions(db, [], { pageSize: 200, max: 20_000 }),
  ]);
  return {
    sites: siteSnapshot.docs.map(d => ({ ...(d.data() as object), site_id: d.id }) as SiteDoc),
    submissions: docs.map(d => {
      const data = { ...(d.data() as object) } as SubmissionDoc;
      return { ...data, submission_id: data.submission_id ?? d.id };
    }),
    truncated,
  };
}

export interface ExportProgress {
  phase: 'submissions' | 'records';
  loaded: number;
  total: number | null;
}

/**
 * Records for the private export. Lab members, supervisors and administrators may read them. `approved` loads each submission's current
 * human-approved revision; `all` loads every stored revision. Sites narrow the query itself, and dates
 * drop a visit before its readings are read, so a small export stays a small read.
 */
export async function fetchExportRecords({
  filter,
  onProgress,
}: { filter: ExportFilter; onProgress?: (progress: ExportProgress) => void }): Promise<ExportRecord[]> {
  const db = clientDb();
  const { scope, sites } = filter;
  // One query for each site: a site and a status list together would need another index.
  const queries: QueryConstraint[][] = sites.length
    ? sites.map(site => [where('site_id', '==', site)])
    : scope === 'approved' ? [[where('status', 'in', APPROVED_STATUSES)]] : [[]];
  let found = 0;
  const pages = await mapLimit(queries, 4, async constraints => {
    let last = 0;
    return (await pageSubmissions(db, constraints, {
      onPage: loaded => { found += loaded - last; last = loaded; onProgress?.({ phase: 'submissions', loaded: found, total: null }); },
    })).docs;
  });
  const docs = pages.flat().filter(d => {
    const submission = d.data() as SubmissionDoc;
    return visitMatches(submission, filter) && (scope === 'all' || isApprovedRevision(submission, submission.current_revision_id));
  });
  const caches: RecordCaches = { sites: new Map(), profiles: new Map() };
  let done = 0;
  return mapLimit(docs, READ_WIDTH, async snapshot => {
    const record = await loadRecord(db, snapshot, scope === 'approved' ? 'approved' : 'all', caches);
    done += 1;
    onProgress?.({ phase: 'records', loaded: done, total: docs.length });
    return record;
  });
}

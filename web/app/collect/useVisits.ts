'use client';

/**
 * The visits the Data page works with, kept live without reading the whole archive:
 * every unfinished visit, every correction in progress, the newest visits by collection date, the chosen
 * site, and any visit that a link or an import asks for by name.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, documentId, limit, onSnapshot, orderBy, query, where, type DocumentData, type Query, type QuerySnapshot } from 'firebase/firestore';
import { clientDb } from '@/lib/firebase-client';
import type { Visit } from './model';

export const WINDOW = 200, OPEN_LIMIT = 2000;
const UNFINISHED = ['DRAFT', 'NEEDS_CORRECTION', 'SUBMITTED', 'RESUBMITTED', 'VALIDATING', 'PENDING_REVIEW', 'APPROVED', 'PUBLISHING', 'PUBLISH_FAILED', 'REJECTED'];

export function useVisits({ ready, siteId, wanted }: { ready: boolean; siteId: string; wanted: string[] }) {
  const [sources, setSources] = useState<Record<string, { visits: Map<string, Visit>; full: boolean; cached: boolean }>>({});
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState(WINDOW);
  const stops = useRef(new Map<string, () => void>());

  const listen = useCallback((name: string, source: Query<DocumentData>, max: number) => {
    stops.current.get(name)?.();
    const stop = onSnapshot(source, { includeMetadataChanges: true }, (snap: QuerySnapshot) => {
      const visits = new Map(snap.docs.map((d) => [d.id, { ...d.data(), latest_collected_at: d.get('desktop_collected_at') || d.get('latest_collected_at'), submission_id: d.id } as Visit]));
      setSources((old) => ({ ...old, [name]: { visits, full: snap.size >= max, cached: snap.metadata.fromCache } }));
    }, () => { if (stops.current.get(name) === stop) setFailed(true); });
    stops.current.set(name, stop);
    return () => {
      stop();
      if (stops.current.get(name) !== stop) return;
      stops.current.delete(name);
      setSources((old) => { const next = { ...old }; delete next[name]; return next; });
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    setFailed(false);
    const all = collection(clientDb(), 'submissions');
    const open = listen('open', query(all, where('status', 'in', UNFINISHED), limit(OPEN_LIMIT)), OPEN_LIMIT);
    const corrections = listen('corrections', query(all, where('desktop_revision_id', '>', ''), limit(OPEN_LIMIT)), OPEN_LIMIT);
    return () => { open(); corrections(); };
  }, [ready, listen]);
  useEffect(() => {
    if (!ready) return;
    // The longer list replaces the shorter one when it arrives, so rows do not blink out while it loads.
    listen('recent', query(collection(clientDb(), 'submissions'), orderBy('latest_collected_at', 'desc'), limit(size)), size);
  }, [ready, size, listen]);
  useEffect(() => {
    if (!ready || !siteId) return;
    return listen('site', query(collection(clientDb(), 'submissions'), where('site_id', '==', siteId), orderBy('latest_collected_at', 'desc'), limit(OPEN_LIMIT)), OPEN_LIMIT);
  }, [ready, siteId, listen]);
  const ids = [...new Set(wanted)].sort().join('|');
  useEffect(() => {
    if (!ready || !ids) return;
    const list = ids.split('|'), ends: (() => void)[] = [];
    for (let i = 0; i < list.length; i += 30) ends.push(listen('wanted-' + i, query(collection(clientDb(), 'submissions'), where(documentId(), 'in', list.slice(i, i + 30))), 31));
    return () => ends.forEach((end) => end());
  }, [ready, ids, listen]);
  useEffect(() => { const all = stops.current; return () => { all.forEach((stop) => stop()); all.clear(); }; }, []);

  const visits = useMemo(() => {
    if (!sources.open || !sources.recent || !sources.corrections) return undefined;
    const merged = new Map<string, Visit>();
    for (const { visits: part } of Object.values(sources)) for (const [id, visit] of part) {
      // Two lists can briefly disagree about one visit. The later save is the true one.
      const known = merged.get(id);
      if (!known || (visit.updated_at?.toMillis?.() ?? 0) >= (known.updated_at?.toMillis?.() ?? 0)) merged.set(id, visit);
    }
    return [...merged.values()];
  }, [sources]);
  return {
    visits, failed,
    offline: Boolean(sources.recent?.cached),
    /** True when older finished visits exist that this page has not read. */
    older: Boolean(sources.recent?.full) && !(siteId && sources.site && !sources.site.full),
    more: useCallback(() => setSize((n) => n + WINDOW), []),
  };
}

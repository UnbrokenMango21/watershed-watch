'use client';

/** Live samples, sites, people and settings for the lab pages. Reads are bounded: open work, then finished work by page. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, onSnapshot, orderBy, query, startAfter, where, type QueryDocumentSnapshot } from 'firebase/firestore';
import { clientDb, collectorAction } from '@/lib/firebase-client';
import type { Sample } from '@/lib/lab.mjs';
import { toDate } from '@/lib/format';
import { problem, units, type Param, type Settings } from '../collect/model';

export const OPEN_LIMIT = 500, PAGE = 100;
export type Site = { id: string; name: string; code: string; active: boolean };
export type Names = { siteName: (id: string | null) => string; personName: (id: string | null) => string; parameterName: (code: string) => string; unitName: (code: string) => string; eastern: (value: unknown, timeKnown?: boolean | null) => string };

const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
export const eastern = (value: unknown, timeKnown: boolean | null = true) => {
  const date = toDate(value);
  return date ? clock.format(date).slice(0, timeKnown ? 16 : 10) : '';
};
const asSample = (d: QueryDocumentSnapshot) => ({ ...(d.data() as object), sample_id: d.id }) as Sample;

export function useLab() {
  const [open, setOpen] = useState<Sample[]>();
  const [finished, setFinished] = useState<Sample[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>();
  const [sites, setSites] = useState<Site[]>([]);
  const [people, setPeople] = useState<{ uid: string; name: string }[]>([]);
  const [params, setParams] = useState<Param[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const db = clientDb();
    const failed = () => setError('The lab list could not be loaded. Check your connection and refresh.');
    const stops = [
      onSnapshot(query(collection(db, 'labSamples'), where('open', '==', true), limit(OPEN_LIMIT)), (snap) => setOpen(snap.docs.map(asSample)), failed),
      onSnapshot(collection(db, 'siteCatalog'), (snap) => setSites(snap.docs
        .filter((d) => !/^site-(test|synthetic)/i.test(d.id) && !/^(TEST|SYN)(?:[-_]|$)/i.test(d.get('site_code') ?? ''))
        .map((d) => ({ id: d.id, name: d.get('site_name_display') || d.get('site_code') || d.id, code: d.get('site_code') || '', active: d.get('active') === true }))
        .sort((a, b) => a.name.localeCompare(b.name))), failed),
    ];
    let live = true;
    Promise.all([collectorAction<Settings>({ action: 'config' }), collectorAction<{ people: { uid: string; name: string }[] }>({ action: 'lab.people' })])
      .then(([config, team]) => { if (live) { setParams(config.params.filter((p) => !p.retired)); setPeople(team.people); } })
      .catch((e) => live && setError(problem(e)));
    return () => { live = false; stops.forEach((stop) => stop()); };
  }, []);

  const loadFinished = useCallback(async (from: QueryDocumentSnapshot | null = null) => {
    try {
      const snap = await getDocs(query(collection(clientDb(), 'labSamples'), where('closed_at', '>', new Date(0)), orderBy('closed_at', 'desc'), ...(from ? [startAfter(from)] : []), limit(PAGE)));
      setFinished((old) => (from ? [...old, ...snap.docs.map(asSample)] : snap.docs.map(asSample)));
      setCursor(snap.size === PAGE ? snap.docs.at(-1)! : null);
    } catch { setError('Finished samples could not be loaded. Check your connection and try again.'); }
  }, []);

  const names = useMemo<Names>(() => {
    const siteMap = new Map(sites.map((s) => [s.id, s.name])), personMap = new Map(people.map((p) => [p.uid, p.name])), paramMap = new Map(params.map((p) => [p.code, p.name]));
    return {
      siteName: (id) => (id ? siteMap.get(id) ?? 'Unknown site' : ''),
      personName: (id) => (id ? personMap.get(id) ?? 'Former member' : ''),
      parameterName: (code) => paramMap.get(code) ?? code,
      unitName: (code) => units[code] ?? code,
      eastern,
    };
  }, [sites, people, params]);
  const ready = Boolean(open && params.length);
  return { open: open ?? [], finished, more: cursor, loadFinished, sites, people, params, names, ready, error };
}
export type Lab = ReturnType<typeof useLab>;

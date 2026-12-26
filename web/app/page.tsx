'use client';

/** Home: what waits for this person, and the way to everything their account can open. */
import { useEffect, useState } from 'react';
import { collection, getCountFromServer, query, where, type Query } from 'firebase/firestore';
import AuthGate, { useSession } from '@/components/AuthGate';
import { clientDb } from '@/lib/firebase-client';
import { canOpen, type Area } from '@/lib/roles.mjs';
import './home.css';

type Task = { key: string; area?: Area; hide?: Area; href: string; one: string; many: string; source: (uid: string) => Query };
const db = () => clientDb();
const TASKS: Task[] = [
  { key: 'review', area: 'review', href: '/review', one: 'visit to review', many: 'visits to review', source: () => query(collection(db(), 'submissions'), where('status', '==', 'PENDING_REVIEW')) },
  { key: 'corrections', area: 'collector', href: '/collect', one: 'visit returned for changes', many: 'visits returned for changes', source: () => query(collection(db(), 'submissions'), where('status', '==', 'NEEDS_CORRECTION')) },
  { key: 'mine', area: 'collector', href: '/lab#mine', one: 'sample assigned to you', many: 'samples assigned to you', source: (uid) => query(collection(db(), 'labSamples'), where('open', '==', true), where('assigned_to', '==', uid)) },
  { key: 'samples', area: 'collector', href: '/lab', one: 'open sample in the lab', many: 'open samples in the lab', source: () => query(collection(db(), 'labSamples'), where('open', '==', true)) },
  { key: 'drafts', area: 'collector', href: '/collect', one: 'visit still in progress', many: 'visits still in progress', source: () => query(collection(db(), 'submissions'), where('status', '==', 'DRAFT')) },
  { key: 'held', area: 'collector', href: '/lab#held', one: 'import row waiting for a decision', many: 'import rows waiting for a decision', source: () => query(collection(db(), 'importHolds'), where('open', '==', true)) },
  { key: 'requests', area: 'people', href: '/admin/access', one: 'person asking for access', many: 'people asking for access', source: () => query(collection(db(), 'reviewerAccessRequests'), where('status', '==', 'PENDING')) },
  { key: 'own', hide: 'collector', href: '/my-observations', one: 'visit you collected', many: 'visits you collected', source: (uid) => query(collection(db(), 'submissions'), where('collector_user_id', '==', uid)) },
];
type Place = { title: string; area?: Area; hide?: Area; links: { href: string; label: string; note: string; area?: Area }[] };
const PLACES: Place[] = [
  { title: 'Field', links: [
    { href: '/collect#new', label: 'New observation', note: 'Type in a visit from a field sheet', area: 'collector' },
    { href: '/collect', label: 'All visits', note: 'Spreadsheet or list, from draft to published', area: 'collector' },
    { href: '/site-locations', label: 'Sites', note: 'Where the lab samples, and how to propose a place' },
    { href: '/my-observations', label: 'My visits and messages', note: 'Read and answer comments on visits you collected' },
  ] },
  { title: 'Laboratory', area: 'collector', links: [
    { href: '/lab', label: 'Samples', note: 'Receive, assign and follow every bottle' },
    { href: '/lab#results', label: 'Enter results', note: 'One run at a time, typed or pasted from Excel' },
    { href: '/collect#import', label: 'Import a workbook', note: 'Excel or CSV, checked row by row' },
  ] },
  { title: 'Review', area: 'review', links: [
    { href: '/review', label: 'Review visits', note: 'Decide on visits that somebody else entered' },
    { href: '/calendar', label: 'Calendar', note: 'See which sites have gone without a visit' },
  ] },
  { title: 'Results', links: [
    { href: '/export', label: 'Export data', note: 'Excel or CSV by site, date and measurement', area: 'collector' },
    { href: 'https://watershedwatch.app/dashboard', label: 'Public dashboard', note: 'Approved results, as everyone sees them' },
  ] },
  { title: 'People', area: 'people', links: [{ href: '/admin/access', label: 'Accounts and levels', note: 'Give, change or end access' }] },
  { title: 'Lab access', hide: 'collector', links: [{ href: '/collect', label: 'Ask for access', note: 'For people who enter or check laboratory data' }] },
];

function Overview() {
  const { user, level } = useSession();
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  useEffect(() => {
    let live = true;
    setCounts({});
    // Server-side counts, so this page costs almost nothing however many records there are.
    for (const task of TASKS) {
      if ((task.area && !canOpen(level, task.area)) || (task.hide && canOpen(level, task.hide))) continue;
      getCountFromServer(task.source(user.uid)).then((s) => live && setCounts((old) => ({ ...old, [task.key]: s.data().count }))).catch(() => live && setCounts((old) => ({ ...old, [task.key]: null })));
    }
    return () => { live = false; };
  }, [user.uid, level]);
  const tasks = TASKS.filter((t) => (!t.area || canOpen(level, t.area)) && !(t.hide && canOpen(level, t.hide)));
  const waiting = tasks.filter((t) => counts[t.key]);
  const settled = tasks.every((t) => t.key in counts), failed = tasks.some((t) => counts[t.key] === null);
  return (
    <main className="home">
      <h1>{user.displayName ? `Hello, ${user.displayName.split(' ')[0]}` : 'Home'}</h1>
      <section aria-labelledby="home-waiting">
        <h2 id="home-waiting">Open work</h2>
        {!settled ? <p role="status">Counting open work…</p> : (
          <>
            {waiting.length > 0 && <ul className="home-work">{waiting.map((t) => <li key={t.key}><a href={t.href}><strong>{counts[t.key]}</strong><span>{counts[t.key] === 1 ? t.one : t.many}</span></a></li>)}</ul>}
            {!waiting.length && !failed && <p>Nothing is open right now.</p>}
            {failed && <p role="alert">Some counts could not be loaded. Refresh to try again.</p>}
          </>
        )}
      </section>
      <div className="home-places">
        {PLACES.filter((p) => (!p.area || canOpen(level, p.area)) && !(p.hide && canOpen(level, p.hide))).map((place) => (
          <section key={place.title}>
            <h2>{place.title}</h2>
            <ul>{place.links.filter((l) => !l.area || canOpen(level, l.area)).map((l) => <li key={l.href}><a href={l.href}>{l.label}</a><span>{l.note}</span></li>)}</ul>
          </section>
        ))}
      </div>
    </main>
  );
}
export default function Home() {
  return <AuthGate><Overview /></AuthGate>;
}

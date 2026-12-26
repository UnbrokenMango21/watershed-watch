'use client';

/** The one header for every private page. Links follow the account level; the server enforces it. */
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { signOut } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Icon } from '@/components/icons';
import { clientAuth, clientDb } from '@/lib/firebase-client';
import { canOpen, LEVEL_LABELS, type Area } from '@/lib/roles.mjs';
import type { Session } from './AuthGate';

type Link = { href: string; label: string; area?: Area; waiting?: 'corrections' | 'mine' | 'review' | 'requests'; hide?: Area };
const links: Link[] = [
  { href: '/', label: 'Home' },
  { href: '/collect', label: 'Data', area: 'collector', waiting: 'corrections' },
  { href: '/lab', label: 'Lab', area: 'collector', waiting: 'mine' },
  { href: '/review', label: 'Review', area: 'review', waiting: 'review' },
  { href: '/calendar', label: 'Calendar', area: 'review' },
  { href: '/export', label: 'Export', area: 'collector' },
  { href: '/site-locations', label: 'Sites' },
  { href: '/my-observations', label: 'My visits', hide: 'review' },
  { href: '/admin/access', label: 'People', area: 'people', waiting: 'requests' },
  { href: '/help', label: 'Help' },
];
const CAP = 50;
const describe = { corrections: 'returned for changes', mine: 'samples assigned to you', review: 'waiting for review', requests: 'asking for access' };

const ALERTS_KEY = 'ww-alerts';
const canAlert = () => typeof window !== 'undefined' && 'Notification' in window;

/** A desktop alert when more work arrives while this page is in the background. Names no site, person or value. */
function useAlerts(counts: Partial<Record<NonNullable<Link['waiting']>, number>>) {
  const [on, setOn] = useState(false);
  const seen = useRef<typeof counts>({});
  useEffect(() => {
    try { setOn(canAlert() && Notification.permission === 'granted' && localStorage.getItem(ALERTS_KEY) === 'on'); } catch { /* storage is optional */ }
  }, []);
  useEffect(() => {
    for (const key of ['corrections', 'mine', 'review', 'requests'] as const) {
      const now = counts[key], before = seen.current[key];
      if (on && now !== undefined && before !== undefined && now > before && document.hidden) {
        try { new Notification('Watershed Watch', { body: `${now} ${describe[key]}`, tag: key, icon: '/brand/pww-mark-master.svg' }); } catch { /* some phones allow this only from an installed app */ }
      }
    }
    seen.current = counts;
  }, [counts, on]);
  const toggle = async () => {
    const next = !on && canAlert() && (await Notification.requestPermission()) === 'granted';
    setOn(next);
    try { localStorage.setItem(ALERTS_KEY, next ? 'on' : 'off'); } catch { /* storage is optional */ }
  };
  return { on, toggle };
}

/** Live counts of work that is waiting on this person. A failed listener shows no count. */
function useWaiting(session: Session | null) {
  const [counts, setCounts] = useState<Partial<Record<NonNullable<Link['waiting']>, number>>>({});
  const level = session?.level, uid = session?.user.uid;
  useEffect(() => {
    setCounts({});
    if (!level || !uid) return;
    const db = clientDb();
    const sources = [
      ['corrections', 'collector', query(collection(db, 'submissions'), where('status', '==', 'NEEDS_CORRECTION'), limit(CAP))],
      ['mine', 'collector', query(collection(db, 'labSamples'), where('open', '==', true), where('assigned_to', '==', uid), limit(CAP))],
      ['review', 'review', query(collection(db, 'submissions'), where('status', '==', 'PENDING_REVIEW'), limit(CAP))],
      ['requests', 'people', query(collection(db, 'reviewerAccessRequests'), where('status', '==', 'PENDING'), limit(CAP))],
    ] as const;
    const stops = sources
      .filter(([, area]) => canOpen(level, area))
      .map(([name, , source]) =>
        onSnapshot(
          source,
          (snap) => setCounts((old) => ({ ...old, [name]: snap.size })),
          () => setCounts((old) => ({ ...old, [name]: 0 })),
        ),
      );
    return () => stops.forEach((stop) => stop());
  }, [level, uid]);
  return counts;
}

export default function WorkspaceBar({ session }: { session: Session | null }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const counts = useWaiting(session);
  const alerts = useAlerts(counts);
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported(canAlert()), []);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: Event) => {
      if (e.target instanceof Node && !container.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
  const name = session?.user.displayName || session?.user.email || 'Account';
  return (
    <header className="appbar">
      <a className="brand" href="/">
        <picture className="brand-mark">
          <source srcSet="/brand/pww-mark-on-dark.svg" media="(prefers-color-scheme: dark)" />
          <img src="/brand/pww-mark-master.svg" alt="" width={22} height={26} />
        </picture>
        <span className="brand-text">
          <strong>Watershed Watch</strong>
        </span>
      </a>
      {session && (
        <div
          ref={container}
          className="review-menu"
          onKeyDown={(e) => {
            if (open && e.key === 'Escape') {
              setOpen(false);
              toggle.current?.focus();
            }
          }}
        >
          <button
            type="button"
            className="review-toggle"
            ref={toggle}
            aria-expanded={open}
            aria-controls="workspace-menu"
            onClick={() => setOpen(!open)}
          >
            Menu <Icon name="chevronDown" size={15} />
          </button>
          <div id="workspace-menu" className="appbar-actions" data-open={open}>
            <nav aria-label="Workspace">
              {links
                .filter((link) => (!link.area || canOpen(session.level, link.area)) && !(link.hide && canOpen(session.level, link.hide)))
                .map(({ href, label, waiting }) => {
                  const count = waiting ? counts[waiting] : 0;
                  return (
                    <a
                      key={href}
                      href={href}
                      aria-current={path === href || (href !== '/' && path.startsWith(href + '/')) ? 'page' : undefined}
                    >
                      {label}
                      {waiting && count ? (
                        <span className="nav-count">
                          {count}
                          {count === CAP ? '+' : ''}
                          <span className="sr-only"> {describe[waiting]}</span>
                        </span>
                      ) : null}
                    </a>
                  );
                })}
            </nav>
            {supported && canOpen(session.level, 'collector') ? (
              <button type="button" className="signout" aria-pressed={alerts.on} title="Alerts show while this workspace is open in a tab" onClick={() => void alerts.toggle()}>
                {alerts.on ? 'Alerts on' : 'Alerts off'}
              </button>
            ) : null}
            <div className="user-chip">
              <span className="user-chip-text">
                <strong>{name}</strong>
                <span>{session.level ? LEVEL_LABELS[session.level] : 'Account setup'}</span>
              </span>
            </div>
            <button
              type="button"
              className="signout"
              onClick={() => {
                // Editors with unsaved work can cancel this event (see collect/page.tsx).
                if (window.dispatchEvent(new Event('workspace:signout', { cancelable: true }))) void signOut(clientAuth());
              }}
            >
              <Icon name="logOut" size={15} />
              Sign out
            </button>
          </div>
        </div>
      )}
      {process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === 'true' && <span className="review-test">Test records</span>}
    </header>
  );
}

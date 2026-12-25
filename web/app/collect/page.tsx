'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import AuthGate, { useSession } from '@/components/AuthGate';
import { IdentityReveal } from '@/components/IdentityReveal';
import { Icon } from '@/components/icons';
import { clientDb, collectorAction } from '@/lib/firebase-client';
import { formatEasternDate, formatEasternTime, toDate } from '@/lib/format';
import { dayString, label, problem, type Comparison, type Settings, type Site, type Visit } from './model';
import { Batch } from './Batch';
import { Editor } from './Editor';
import { ImportSheet } from './ImportSheet';
import { Sheet } from './Sheet';
import { forgetUnsaved, type Seed } from './useSheet';
import './collector.css';

function Workspace() {
  const { user, level } = useSession();
  const [config, setConfig] = useState<Settings>();
  const [sites, setSites] = useState<Site[]>([]);
  const [visits, setVisits] = useState<Visit[]>();
  const [phoneStages, setPhoneStages] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [screen, setScreen] = useState('list');
  const [compare, setCompare] = useState<Comparison>();
  const [notice, setNotice] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<string[]>([]);
  const [batch, setBatch] = useState<string[]>();
  const dirty = useRef(false);
  const [filter, setFilter] = useState('All visits');
  const [siteFilter, setSite] = useState('');
  const [search, setSearch] = useState('');
  const [mine, setMine] = useState(false);
  const returnTo = useRef<{ id: string; top: number } | undefined>(undefined);
  const [sort, setSort] = useState('recent');
  const [nudges, setNudges] = useState<Record<string, number>>({});
  const [seeds, setSeeds] = useState<Seed[]>();
  // The sheet needs width. Phones and narrow windows start with the list; either can be chosen.
  const [view, setView] = useState<'sheet' | 'list'>('list');
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem('ww-data-view'); } catch { /* Use the default. */ }
    setView(saved === 'list' || saved === 'sheet' ? saved : window.innerWidth >= 900 ? 'sheet' : 'list');
  }, []);
  const chooseView = (next: 'sheet' | 'list') => {
    if (dirty.current) {
      setNotice('Save or discard the changes in the sheet first.');
      return;
    }
    setView(next);
    try { localStorage.setItem('ww-data-view', next); } catch { /* Optional. */ }
  };

  useEffect(() => {
    const read = () => {
      const hash = location.hash.slice(1);
      return /^[\w-]{1,160}$/.test(hash) ? hash : 'list';
    };
    setScreen(read());
    const pop = () => {
      if (dirty.current && !window.confirm('Discard unsaved changes?')) {
        history.pushState({}, '', '#' + screen);
        return;
      }
      dirty.current = false;
      setNotice('');
      setScreen(read());
      setCompare(undefined);
    };
    const before = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener('popstate', pop);
    window.addEventListener('beforeunload', before);
    return () => {
      window.removeEventListener('popstate', pop);
      window.removeEventListener('beforeunload', before);
    };
  }, [screen]);
  const go = useCallback((dest: string, comparison?: Comparison, success?: string) => {
    if (dirty.current && !window.confirm('Discard unsaved changes?')) return;
    dirty.current = false;
    if (success) returnTo.current = undefined;
    setNotice(success || '');
    setCompare(comparison);
    setScreen(dest);
    history.pushState({}, '', location.pathname + (dest === 'list' ? '' : '#' + dest));
    if (dest !== 'list' || !returnTo.current) window.scrollTo(0, 0);
  }, []);
  function openVisit(id: string) {
    returnTo.current = { id, top: window.scrollY };
    go(id);
  }
  useEffect(() => {
    const last = returnTo.current;
    if (screen !== 'list' || !last || !config || !visits) return;
    returnTo.current = undefined;
    const row = document.getElementById('visit-' + last.id);
    if (!row) return;
    window.scrollTo(0, last.top);
    row.focus({ preventScroll: true });
    const box = row.getBoundingClientRect();
    if (box.top < 40 || box.bottom > window.innerHeight) row.scrollIntoView({ block: 'center' });
  }, [screen, config, visits]);
  useEffect(() => {
    let current = true;
    setConfig(undefined);
    setError('');
    collectorAction<Settings>({ action: 'config' })
      .then((value) => current && setConfig(value))
      .catch((e) => current && setError(problem(e)));
    return () => {
      current = false;
    };
  }, [user.uid, level]);
  useEffect(() => {
    const leave = (e: Event) => {
      if (dirty.current && !confirm('Sign out and discard unsaved changes?')) e.preventDefault();
      else {
        dirty.current = false;
        forgetUnsaved(user.uid);
      }
    };
    window.addEventListener('workspace:signout', leave);
    return () => window.removeEventListener('workspace:signout', leave);
  }, [user.uid]);
  useEffect(() => {
    if (!config) return;
    const db = clientDb();
    const s = onSnapshot(
      query(collection(db, 'siteCatalog'), where('active', '==', true)),
      (snap) => {
        setSites(
          snap.docs
            .filter(
              (d) =>
                !/^site-(test|synthetic)/i.test(d.id) &&
                !/^(TEST|SYN)(?:[-_]|$)/i.test(d.get('site_code') ?? ''),
            )
            .map((d) => ({
              id: d.id,
              name: d.get('site_name_display') || d.get('site_code') || d.id,
              code: d.get('site_code') || '',
              lat: d.get('latitude'),
              lon: d.get('longitude'),
              tolerance: d.get('site_tolerance_m'),
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      },
      () => setError('Unable to load monitoring sites.'),
    );
    const source = collection(db, 'submissions');
    const v = onSnapshot(
      source,
      { includeMetadataChanges: true },
      (snap) => {
        setOffline(snap.metadata.fromCache);
        setVisits(
          snap.docs.map(
            (d) =>
              ({
                ...d.data(),
                latest_collected_at: d.get('desktop_collected_at') || d.get('latest_collected_at'),
                submission_id: d.id,
              }) as Visit,
          ),
        );
      },
      () => {
        setVisits(undefined);
        setError('Your access changed or the connection failed. Refresh to check again.');
      },
    );
    return () => {
      s();
      v();
    };
  }, [config, user.uid]);
  // Native drafts store work status on the revision. Listen only while such drafts exist.
  const phoneRefs = JSON.stringify(
    (visits ?? [])
      .filter((v) => v.status === 'DRAFT' && !v.desktop_revision_id && v.current_revision_id)
      .map((v) => [v.submission_id, v.current_revision_id]),
  );
  useEffect(() => {
    setPhoneStages({});
    const refs = JSON.parse(phoneRefs) as [string, string][];
    const stops = refs.map(([parent, rev]) =>
      onSnapshot(
        doc(clientDb(), 'submissions', parent, 'revisions', rev),
        (snapshot) => {
          setPhoneStages((old) => ({ ...old, [parent]: snapshot.get('collection_stage') || 'DRAFT' }));
          setNudges((old) => ({ ...old, [parent]: (old[parent] ?? 0) + 1 }));
        },
        () => setPhoneStages((old) => ({ ...old, [parent]: 'DRAFT' })),
      ),
    );
    return () => stops.forEach((stop) => stop());
  }, [phoneRefs]);
  const lookup = new Map(sites.map((s) => [s.id, s]));
  const eligible = (visits ?? [])
    .map((v) =>
      v.status === 'DRAFT' && !v.desktop_revision_id
        ? { ...v, collector_stage: phoneStages[v.submission_id] }
        : v,
    )
    .filter((v) => lookup.has(v.site_id) && (!mine || v.collector_user_id === user.uid));
  const filters: Record<string, (v: Visit) => boolean> = {
    'All visits': () => true,
    Drafts: (v) => v.status === 'DRAFT' || Boolean(v.desktop_revision_id),
    'Awaiting lab': (v) => v.collector_stage === 'LAB_PENDING',
    'Changes requested': (v) => v.status === 'NEEDS_CORRECTION',
    'In review': (v) => ['SUBMITTED', 'RESUBMITTED', 'VALIDATING', 'PENDING_REVIEW'].includes(v.status),
    Published: (v) => v.status === 'PUBLISHED' && !v.desktop_revision_id,
  };
  const matches = eligible.filter((v) => {
    const s = lookup.get(v.site_id),
      date = toDate(v.latest_collected_at);
    return (
      (!siteFilter || siteFilter === v.site_id) &&
      [
        s?.name,
        s?.code,
        formatEasternDate(v.latest_collected_at),
        date && dayString(date),
        label(v.status, v.collector_stage, v.desktop_revision_id),
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    );
  });
  const shown = matches.filter(filters[filter]).sort((a, b) => {
    const byDate = (b.latest_collected_at?.toMillis() || 0) - (a.latest_collected_at?.toMillis() || 0);
    if (sort === 'updated') return (b.updated_at?.toMillis() || 0) - (a.updated_at?.toMillis() || 0);
    return sort === 'old' ? -byDate : byDate;
  });
  useEffect(() => {
    setChecked([]);
    setBatch(undefined);
  }, [screen, search, siteFilter, mine, filter, config]);
  const selected = checked.filter((id) => shown.some((v) => v.submission_id === id));
  const toggle = (id: string) => {
    if (selected.includes(id)) setChecked(selected.filter((i) => i !== id));
    else if (selected.length < 20) setChecked([...selected, id]);
  };
  const list = screen === 'list';
  return (
    <div className="cw">
      <a
        href="#cw-main"
        className="cw-skip"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('cw-main')?.focus();
        }}
      >
        Skip to observations
      </a>
      {offline && (
        <div role="status" className="cw-alert">
          Offline or reconnecting. Saved data may be out of date.
        </div>
      )}
      {error ? (
        <div className="cw-setup" role="alert">
          {error}{' '}
          <button className="btn" onClick={() => location.reload()}>
            Refresh
          </button>
        </div>
      ) : !config || !visits ? (
        <div className="cw-loading" role="status">
          <IdentityReveal />
          Opening observations…
        </div>
      ) : (
        <main id="cw-main" tabIndex={-1} className={list && view === 'sheet' ? 'cw-main cw-wide' : 'cw-main'}>
          {notice && (
            <p role="status" className="cw-notice">
              {notice}
            </p>
          )}
          {list ? (
            <>
              <div className="cw-heading">
                <div>
                  <h1>Data</h1>
                </div>
                <div className="cw-views" role="group" aria-label="View">
                  <button aria-pressed={view === 'sheet'} onClick={() => chooseView('sheet')}>
                    Sheet
                  </button>
                  <button aria-pressed={view === 'list'} onClick={() => chooseView('list')}>
                    List
                  </button>
                </div>
                <button className="btn btn-primary" onClick={() => go('new')}>
                  New observation
                </button>
              </div>
              <div className="cw-filters">
                <label className="cw-search">
                  <Icon name="search" size={17} />
                  <input
                    type="search"
                    aria-label="Search observations"
                    placeholder="Search sites or dates"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Monitoring site filter"
                  value={siteFilter}
                  onChange={(e) => setSite(e.target.value)}
                >
                  <option value="">All sites</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <label className="cw-mine">
                  <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
                  My visits
                </label>
                {view === 'list' && (
                  <>
                <select aria-label="Sort observations" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="recent">Newest first</option>
                  <option value="old">Oldest first</option>
                  <option value="updated">Recently edited</option>
                </select>
                <button
                  className="btn cw-select"
                  aria-pressed={selecting}
                  onClick={() => {
                    setSelecting(!selecting);
                    setChecked([]);
                  }}
                >
                  {selecting ? 'Cancel selection' : 'Select visits'}
                </button>
                  </>
                )}
              </div>
              <label className="cw-compact-tabs">
                Status
                <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                  {Object.entries(filters).map(([name, test]) => (
                    <option key={name} value={name}>
                      {name} ({matches.filter(test).length})
                    </option>
                  ))}
                </select>
              </label>
              <div className="cw-tabs cw-status-tabs" role="group" aria-label="Filter by status">
                {Object.entries(filters).map(([name, test]) => (
                  <button key={name} aria-pressed={filter === name} onClick={() => setFilter(name)}>
                    {name} <span>{matches.filter(test).length}</span>
                  </button>
                ))}
              </div>
              {view === 'sheet' && (
                <Sheet
                  uid={user.uid}
                  visits={shown}
                  nudges={nudges}
                  sites={sites}
                  config={config}
                  offline={offline}
                  dirty={dirty}
                  seeds={seeds}
                  go={openVisit}
                  setNotice={setNotice}
                />
              )}
              {view === 'list' && selecting && shown.length > 0 && (
                <div className="cw-actions cw-row">
                  <button
                    className="cw-link"
                    onClick={() =>
                      setChecked(selected.length ? [] : shown.slice(0, 20).map((v) => v.submission_id))
                    }
                  >
                    {selected.length
                      ? 'Clear selection'
                      : shown.length <= 20
                        ? 'Select all'
                        : 'Select first 20'}
                  </button>
                  <span role="status">{selected.length} selected · 20 maximum</span>
                  <button
                    className="btn btn-primary"
                    disabled={!selected.length || offline}
                    onClick={() => setBatch(selected)}
                  >
                    Manage selected
                  </button>
                </div>
              )}
              {batch && (
                <Batch
                  ids={batch}
                  sites={lookup}
                  config={config}
                  close={() => {
                    setBatch(undefined);
                    setChecked([]);
                  }}
                />
              )}
              {view === 'sheet' ? null : shown.length ? (
                <div className="cw-table">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Collected</th>
                        <th scope="col">Monitoring site</th>
                        <th scope="col">Status</th>
                        <th scope="col">Revision</th>
                        <th scope="col">Last updated</th>
                        <th scope="col" aria-label="Open" />
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((v) => (
                        <tr
                          key={v.submission_id}
                          className={selected.includes(v.submission_id) ? 'cw-picked' : ''}
                          onClick={() => (selecting ? toggle(v.submission_id) : openVisit(v.submission_id))}
                        >
                          <td>
                            {selecting && (
                              <input
                                type="checkbox"
                                aria-label={
                                  'Select ' +
                                  lookup.get(v.site_id)?.name +
                                  ' ' +
                                  formatEasternDate(v.latest_collected_at)
                                }
                                checked={selected.includes(v.submission_id)}
                                disabled={selected.length >= 20 && !selected.includes(v.submission_id)}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() => toggle(v.submission_id)}
                              />
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openVisit(v.submission_id);
                              }}
                              id={'visit-' + v.submission_id}
                              aria-label={
                                'Open ' +
                                lookup.get(v.site_id)?.name +
                                ' ' +
                                formatEasternDate(v.latest_collected_at)
                              }
                            >
                              {formatEasternDate(v.latest_collected_at)}
                            </button>
                          </td>
                          <td>{lookup.get(v.site_id)?.name}</td>
                          <td className={'state-' + v.status}>
                            {label(v.status, v.collector_stage, v.desktop_revision_id)}
                          </td>
                          <td>
                            {v.current_revision_no + (v.status !== 'DRAFT' && v.desktop_revision_id ? 1 : 0)}
                          </td>
                          <td>
                            {formatEasternDate(v.updated_at)}
                            {v.updated_at && (
                              <span className="cw-updated"> · {formatEasternTime(v.updated_at)}</span>
                            )}
                          </td>
                          <td>
                            <Icon name="chevronRight" size={16} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <section className="cw-empty">
                  <h2>{eligible.length ? 'No matching visits' : 'No observations yet'}</h2>
                  {eligible.length ? (
                    <button
                      className="btn"
                      onClick={() => {
                        setSite('');
                        setSearch('');
                        setFilter('All visits');
                        setMine(false);
                      }}
                    >
                      Clear filters
                    </button>
                  ) : (
                    <p>
                      Start a visit here, or choose “Save field collection for later” in the mobile app while
                      connected.
                    </p>
                  )}
                </section>
              )}
            </>
          ) : screen === 'import' ? (
            <ImportSheet
              sites={sites}
              go={go}
              bring={(next) => {
                setSite('');
                setSearch('');
                setFilter('All visits');
                setMine(false);
                setView('sheet');
                setSeeds(next);
                go('list', undefined, 'Workbook results are laid over ' + next.length + ' saved visits as unsaved cells. Check them, then save the ones you want.');
              }}
            />
          ) : (
            <Editor
              key={screen}
              id={screen}
              sites={sites}
              config={config}
              go={go}
              dirty={dirty}
              own={visits.some((v) => v.submission_id === screen && v.collector_user_id === user.uid)}
              offline={offline}
              comparison={compare}
              visit={visits.find((v) => v.submission_id === screen)}
            />
          )}
        </main>
      )}
    </div>
  );
}
export default function CollectPage() {
  return (
    <AuthGate area="collector" bare>
      <Workspace />
    </AuthGate>
  );
}

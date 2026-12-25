'use client';

/** Server rows, unsaved cells, live merging, undo and saving for the spreadsheet. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collectorAction } from '@/lib/firebase-client';
import { canSaveEdit, changedKeys, copyScience, editCell, locked, mergeIncoming, othersChanges, rebase, resolveSheetConflicts, type SheetColumn, type SheetScience } from '@/lib/sheet.mjs';
import { asScience, patch, problem, type Incoming, type Payload, type Site, type Visit } from './model';

export type Row = {
  id: string; siteId: string; status: string; number: number; schema: string; draft: boolean; locked: boolean;
  canEdit: boolean; version: string; science: SheetScience; feedback: string; isNew?: boolean; error?: string;
};
type Wire = Omit<Row, 'science'> & { data?: Payload };
export type Edit = { science: SheetScience; siteId?: string; errors: Record<string, { text: string; message: string }>; conflicts: string[] };
export type Seed = { id: string; incoming: Incoming; note: string };
type Edits = Map<string, Edit>;

const CHUNK = 40;
const draftKey = (uid: string) => 'ww-sheet-' + uid;
const blank = (): SheetScience => ({ fields: { collection_stage: 'DRAFT' }, readings: {} });
export const newRow = (id: string): Row => ({
  id, siteId: '', status: 'DRAFT', number: 1, schema: '0.3.0', draft: true, locked: true, canEdit: true, version: '', science: blank(), feedback: '', isNew: true,
});
const fingerprint = (v: Visit, nudge = 0) =>
  [v.updated_at?.seconds, v.updated_at?.nanoseconds, v.status, v.desktop_revision_id, v.current_revision_id, nudge].join(':');

export function useSheet({ uid, visits, nudges, offline, columns, sites, seeds }: {
  uid: string; visits: Visit[]; nudges: Record<string, number>; offline: boolean; columns: SheetColumn[]; sites: Site[]; seeds?: Seed[];
}) {
  const [base, setBase] = useState<Map<string, Row>>(new Map());
  const [edits, setEditsState] = useState<Edits>(new Map());
  const [flash, setFlash] = useState<Map<string, Set<string>>>(new Map());
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const baseRef = useRef(base), editsRef = useRef(edits);
  const fetched = useRef(new Map<string, string>());
  // Rows this sheet is saving or just saved, with the copy before and what was sent: their echo is not news.
  const mine = useRef(new Map<string, { before: SheetScience; saved: SheetScience }>());
  const past = useRef<Edits[]>([]), future = useRef<Edits[]>([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const writeBase = (next: Map<string, Row>) => { baseRef.current = next; setBase(next); };
  const writeEdits = useCallback((next: Edits) => {
    editsRef.current = next;
    setEditsState(next);
    // This tab only, so a refresh or crash does not lose typed results. Cleared on save and on sign-out.
    try {
      if (next.size) sessionStorage.setItem(draftKey(uid), JSON.stringify([...next].map(([id, e]) => [id, e, baseRef.current.get(id)?.science])));
      else sessionStorage.removeItem(draftKey(uid));
    } catch { /* Storage is a convenience. */ }
  }, [uid]);

  const restored = useRef<Map<string, { edit: Edit; was?: SheetScience }> | null>(null);
  if (restored.current === null) {
    restored.current = new Map();
    try {
      for (const [id, edit, was] of JSON.parse(sessionStorage.getItem(draftKey(uid)) ?? '[]')) restored.current.set(id, { edit, was });
    } catch { /* Ignore an unreadable copy. */ }
  }
  useEffect(() => {
    const fresh = [...restored.current!].filter(([id]) => id.startsWith('new-'));
    if (!fresh.length) return;
    const rows = new Map(baseRef.current), next = new Map(editsRef.current);
    for (const [id, { edit }] of fresh) { rows.set(id, newRow(id)); next.set(id, edit); restored.current!.delete(id); }
    writeBase(rows); writeEdits(next);
  }, [writeEdits]);

  const accept = useCallback((incoming: Wire[]) => {
    const rows = new Map(baseRef.current), next = new Map(editsRef.current), news = new Map<string, Set<string>>();
    for (const { data, ...wire } of incoming) {
      const old = rows.get(wire.id);
      const row: Row = data
        ? { ...wire, science: asScience(data) as SheetScience }
        : { ...newRow(wire.id), isNew: false, canEdit: false, siteId: old?.siteId ?? '', science: old?.science ?? blank(), error: wire.error };
      rows.set(wire.id, row);
      const saved = restored.current!.get(wire.id);
      if (saved && data) { next.set(wire.id, saved.edit); restored.current!.delete(wire.id); }
      const edit = next.get(wire.id), was = saved?.was ?? old?.science;
      if (edit && was && data) {
        const merged = rebase(was, row.science, edit.science);
        if (changedKeys(row.science, merged.science).length || Object.keys(edit.errors).length)
          next.set(wire.id, { ...edit, science: merged.science, conflicts: [...new Set([...edit.conflicts, ...merged.conflicts])] });
        else next.delete(wire.id);
      }
      if (old && data && !old.error) {
        const own = mine.current.get(wire.id);
        mine.current.delete(wire.id);
        const changed = own ? othersChanges(own.before, own.saved, row.science) : changedKeys(old.science, row.science);
        if (changed.length) news.set(wire.id, new Set(changed));
      }
    }
    // Undo and redo stop touching a visit that changed elsewhere. Other visits keep their history.
    if (news.size) {
      const keep = (snapshot: Edits) => {
        const copy = new Map(snapshot);
        for (const id of news.keys()) {
          const edit = next.get(id);
          if (edit) copy.set(id, edit);
          else copy.delete(id);
        }
        return copy;
      };
      past.current = past.current.map(keep);
      future.current = future.current.map(keep);
    }
    writeBase(rows);
    writeEdits(next);
    if (news.size) {
      setFlash(news);
      window.setTimeout(() => alive.current && setFlash(new Map()), 5000);
    }
  }, [writeEdits]);

  // Read only visits whose saved copy changed: first load, a phone sync, or another person's save.
  const wanted = useMemo(() => visits.map((v) => [v.submission_id, fingerprint(v, nudges[v.submission_id])] as const), [visits, nudges]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (offline) return;
    const stale = wanted.filter(([id, print]) => fetched.current.get(id) !== print);
    if (!stale.length) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      stale.forEach(([id, print]) => fetched.current.set(id, print));
      const chunks: (typeof stale)[] = [];
      for (let i = 0; i < stale.length; i += CHUNK) chunks.push(stale.slice(i, i + CHUNK));
      const work = async () => {
        for (let chunk = chunks.shift(); chunk; chunk = chunks.shift()) {
          try {
            const { rows } = await collectorAction<{ rows: Wire[] }>({ action: 'rows', ids: chunk.map(([id]) => id) });
            if (!alive.current) return;
            accept(rows);
            setLoadError('');
          } catch (error) {
            chunk.forEach(([id, print]) => { if (fetched.current.get(id) === print) fetched.current.delete(id); });
            if (alive.current) setLoadError(problem(error));
            return;
          }
        }
      };
      await Promise.all([work(), work()]);
    }, 150);
    return () => { if (!cancelled) { cancelled = true; window.clearTimeout(timer); } };
  }, [wanted, offline, accept, attempt]);

  const commit = useCallback((next: Edits) => {
    past.current = [...past.current.slice(-99), editsRef.current];
    future.current = [];
    writeEdits(next);
  }, [writeEdits]);
  const step = useCallback((from: typeof past, to: typeof past) => {
    const target = from.current.pop();
    if (!target) return;
    to.current.push(editsRef.current);
    // Skip rows that have been saved or removed since that step.
    writeEdits(new Map([...target].filter(([id]) => baseRef.current.has(id))));
  }, [writeEdits]);

  const apply = useCallback((cells: { id: string; column: SheetColumn; text: string }[]) => {
    const next = new Map(editsRef.current);
    let refused = 0;
    for (const { id, column, text } of cells) {
      const row = baseRef.current.get(id);
      if (!row || locked(row, column)) { refused += 1; continue; }
      const old = next.get(id) ?? { science: copyScience(row.science), errors: {}, conflicts: [], siteId: row.isNew ? '' : undefined };
      const result = editCell(old.science, column, text, { columns, sites });
      const errors = { ...old.errors };
      if (result.error !== undefined) {
        errors[column.key] = { text, message: result.error };
        next.set(id, { ...old, errors });
        continue;
      }
      delete errors[column.key];
      const edit: Edit = {
        science: result.science, errors, siteId: result.siteId ?? old.siteId,
        conflicts: old.conflicts,
      };
      if (!row.isNew && canSaveEdit(edit) && !changedKeys(row.science, edit.science).length) next.delete(id);
      else next.set(id, edit);
    }
    commit(next);
    return refused;
  }, [columns, sites, commit]);

  /** A separate user action resolves a conflict against the latest saved row. */
  const resolve = useCallback((id: string, keepMine: boolean) => {
    const row = baseRef.current.get(id), edit = editsRef.current.get(id);
    if (!row?.canEdit || !edit?.conflicts.length) return;
    const next = new Map(editsRef.current);
    const science = resolveSheetConflicts(row.science, edit.science, edit.conflicts, keepMine);
    const resolved = { ...edit, science, conflicts: [] };
    if (canSaveEdit(resolved) && !changedKeys(row.science, science).length) next.delete(id);
    else next.set(id, resolved);
    past.current = []; future.current = [];
    writeEdits(next);
  }, [writeEdits]);

  /** Applies ready-made science, for calculations that also record a method and notes. */
  const replace = useCallback((changes: [string, SheetScience][]) => {
    const next = new Map(editsRef.current);
    for (const [id, science] of changes) {
      const row = baseRef.current.get(id);
      if (!row?.canEdit) continue;
      const old = next.get(id) ?? { errors: {}, conflicts: [], siteId: row.isNew ? '' : undefined };
      if (row.isNew || old.conflicts.length || Object.keys(old.errors).length || changedKeys(row.science, science).length) next.set(id, { ...old, science });
      else next.delete(id);
    }
    commit(next);
  }, [commit]);

  const used = useRef<Seed[] | undefined>(undefined);
  useEffect(() => {
    if (!seeds?.length || used.current === seeds || !seeds.every((s) => base.has(s.id))) return;
    used.current = seeds;
    replace(seeds.flatMap((s): [string, SheetScience][] => {
      const row = baseRef.current.get(s.id)!;
      if (!row.canEdit) return [];
      return [[s.id, mergeIncoming(row, editsRef.current.get(s.id)?.science ?? row.science, s.incoming, columns, s.note)]];
    }));
  }, [seeds, base, columns, replace]);

  const addRows = useCallback((count: number) => {
    const rows = new Map(baseRef.current), next = new Map(editsRef.current), ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const id = 'new-' + crypto.randomUUID();
      ids.push(id);
      rows.set(id, newRow(id));
      next.set(id, { science: blank(), errors: {}, conflicts: [], siteId: '' });
    }
    writeBase(rows);
    commit(next);
    return ids;
  }, [commit]);
  const discard = useCallback((ids: string[]) => {
    const rows = new Map(baseRef.current), next = new Map(editsRef.current);
    for (const id of ids) { next.delete(id); if (rows.get(id)?.isNew) rows.delete(id); }
    writeBase(rows);
    commit(next);
    setMessages((old) => Object.fromEntries(Object.entries(old).filter(([id]) => !ids.includes(id))));
  }, [commit]);

  /** Each visit saves on its own, so one refusal never holds back the rest. */
  const save = useCallback(async () => {
    const queue = [...editsRef.current].filter(([, e]) => canSaveEdit(e));
    const failed: Record<string, string> = {};
    let saved = 0;
    setSaving(true);
    const work = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const [id, edit] = item, row = baseRef.current.get(id);
        if (!row) continue;
        if (editsRef.current.get(id) !== edit || !canSaveEdit(edit)) { failed[id] = 'This visit changed while saving. Review it and save again.'; continue; }
        try {
          if (row.isNew) {
            if (!edit.siteId) throw Error('Choose a monitoring site.');
            if (!edit.science.fields.collected) throw Error('Enter the collection date.');
            await collectorAction({ action: 'create', requestId: id, siteId: edit.siteId, changes: patch(edit.science, blank(), true) });
          } else {
            if (!row.version) throw Error('Still reading the last save. Try again in a moment.');
            // Marked before the call: the saved copy can arrive before the call returns.
            mine.current.set(id, { before: row.science, saved: edit.science });
            await collectorAction({ action: 'save', id, version: row.version, changes: patch(edit.science, row.science, false) });
          }
          saved += 1;
          const rows = new Map(baseRef.current), next = new Map(editsRef.current), latest = next.get(id);
          if (row.isNew) rows.delete(id);
          // If the saved copy already arrived, keep it and its version.
          else if (rows.get(id) === row) rows.set(id, { ...row, science: edit.science, version: '', draft: true, locked: true });
          if (latest === edit || row.isNew) next.delete(id);
          writeBase(rows);
          writeEdits(next);
        } catch (error) {
          failed[id] = problem(error);
          if (!row.isNew && mine.current.get(id)?.saved === edit.science) mine.current.delete(id);
          if ((error as { code?: string })?.code === 'functions/aborted') fetched.current.delete(id); // Read the newer copy and merge.
        }
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    past.current = [];
    future.current = [];
    if (!alive.current) return { saved, failed: 0 };
    setMessages(failed);
    setSaving(false);
    setAttempt((x) => x + 1);
    return { saved, failed: Object.keys(failed).length };
  }, [writeEdits]);

  return {
    base, edits, flash, messages, loadError, saving, apply, replace, addRows, discard, save, resolve,
    undo: useCallback(() => step(past, future), [step]), redo: useCallback(() => step(future, past), [step]),
    retry: useCallback(() => setAttempt((x) => x + 1), []),
    canUndo: past.current.length > 0, canRedo: future.current.length > 0,
    loading: visits.some((v) => !base.has(v.submission_id)),
  };
}
export const forgetUnsaved = (uid: string) => { try { sessionStorage.removeItem(draftKey(uid)); } catch { /* Nothing stored. */ } };

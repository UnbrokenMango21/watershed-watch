// Independent review: drives the real useSheet hook (web/app/collect/useSheet.ts) through a tiny
// hook runtime and a fake server. Run: node --import ./tests/review/data/harness/register.mjs --test tests/review/data/use_sheet_race.test.mjs
// Invented fixture data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mount } from './harness/fake-react.mjs';
import { formConfig } from '../../../profile/collector_science.mjs';
import { sheetColumns } from '../../../web/lib/sheet.mjs';

const { useSheet } = await import('../../../web/app/collect/useSheet.ts');
const columns = sheetColumns(formConfig);
const col = (key) => columns.find((c) => c.key === key);
const sites = [{ id: 'site-fx', name: 'Fixture Run', code: 'FX', lat: 40.8, lon: -77.8, tolerance: 30 }];

const payload = (readings, extra = {}) => ({
  collected: '2026-08-20T10:15', temp_entered_value: 20, temp_entered_unit: 'C', collection_stage: 'DRAFT', ...extra,
  readings: Object.fromEntries(Object.entries(readings).map(([k, [value, unit]]) => [k, { value, unit, method: '', instrument: '', stage: '', analyzed: '', exception: '', notes: '' }])),
});
const wire = (id, version, data) => ({ id, siteId: 'site-fx', status: 'DRAFT', number: 1, schema: '0.3.0', draft: true, locked: true, canEdit: true, version, feedback: '', data });
const visit = (id, seconds) => ({ submission_id: id, updated_at: { seconds, nanoseconds: 0 }, status: 'DRAFT', desktop_revision_id: 'r1', current_revision_id: 'r1' });

/** A fake collectorWorkspace: `server` holds the saved row per id; saves can be held open. */
function fakeServer(initial) {
  const server = { rows: new Map(initial.map((w) => [w.id, w])), saves: [], hold: null };
  globalThis.__collectorAction = async (data) => {
    if (data.action === 'rows') return { rows: data.ids.map((id) => structuredClone(server.rows.get(id))) };
    if (data.action === 'save') {
      server.saves.push(structuredClone(data));
      if (server.rows.get(data.id).version !== data.version) throw Object.assign(Error('This visit changed on another device. Reload it before saving.'), { code: 'functions/aborted' });
      if (server.hold) await server.hold;
      return { id: data.id, status: 'DRAFT' };
    }
    throw Error('unexpected ' + data.action);
  };
  return server;
}
const start = async (visits) => {
  const h = mount((p) => useSheet(p), { uid: 'desk-a', visits, nudges: {}, offline: false, columns, sites });
  await h.settle(400);
  return h;
};

test('[finding 1] the save echo arriving before the save call returns must not leave the row without a version', async () => {
  const server = fakeServer([wire('v1', 'ver1', payload({ PH: [7.1, 'ph-standard'] }))]);
  const h = await start([visit('v1', 1)]);
  assert.equal(h.current.base.get('v1').version, 'ver1');
  h.current.apply([{ id: 'v1', column: col('PH'), text: '7.5' }]);
  await h.settle();
  let release;
  server.hold = new Promise((r) => { release = r; });
  const saving = h.current.save();
  await h.settle();
  // The server committed; the Firestore listener reports the new copy before the callable returns.
  server.rows.set('v1', wire('v1', 'ver2', payload({ PH: [7.5, 'ph-standard'] })));
  h.rerender({ visits: [visit('v1', 2)] });
  await h.settle(400);
  const problems = [];
  assert.equal(h.current.base.get('v1').version, 'ver2', 'echo applied');
  if (h.current.flash.size) problems.push('own save flashed as a change from another device');
  release();
  await saving;
  await h.settle(400);
  const version = h.current.base.get('v1').version;
  if (version !== 'ver2') problems.push(`row version after save is ${JSON.stringify(version)}, server has "ver2"`);
  h.current.apply([{ id: 'v1', column: col('PH'), text: '7.6' }]);
  await h.settle();
  const result = await h.current.save();
  if (result.failed) problems.push('next save refused: ' + Object.values(h.current.messages).join(' '));
  // A later genuine change from another device must still be shown.
  server.rows.set('v1', wire('v1', 'ver3', payload({ PH: [7.0, 'ph-standard'] })));
  h.rerender({ visits: [visit('v1', 3)] });
  await h.settle(400);
  if (h.current.base.get('v1').version === 'ver3' && !h.current.flash.size) problems.push('the next real change from another device was not flagged');
  assert.deepEqual(problems, []);
});

test('desk and phone change different cells: the merge keeps both and the save sends only the desk cell', async () => {
  const server = fakeServer([wire('v2', 'ver1', payload({ PH: [7.1, 'ph-standard'], DO_MG_L: [9, 'mg-o2-l'] }))]);
  const h = await start([visit('v2', 1)]);
  h.current.apply([{ id: 'v2', column: col('DO_MG_L'), text: '8.4' }]);
  server.rows.set('v2', wire('v2', 'ver2', payload({ PH: [6.9, 'ph-standard'], DO_MG_L: [9, 'mg-o2-l'] })));
  h.rerender({ visits: [visit('v2', 2)] });
  await h.settle(400);
  const edit = h.current.edits.get('v2');
  assert.deepEqual(edit.conflicts, []);
  assert.equal(edit.science.readings.PH.value, 6.9);
  assert.equal(edit.science.readings.DO_MG_L.value, 8.4);
  await h.current.save();
  const sent = server.saves.at(-1);
  assert.equal(sent.version, 'ver2');
  assert.deepEqual(Object.keys(sent.changes.readings), ['DO_MG_L']);
});

for (const keepMine of [false, true]) {
  test(`same cell conflict resolved with ${keepMine ? 'my value' : 'the saved value'}, then undo cannot revive the other value`, async () => {
    const server = fakeServer([wire('v3', 'ver1', payload({ PH: [7.1, 'ph-standard'] }))]);
    const h = await start([visit('v3', 1)]);
    h.current.apply([{ id: 'v3', column: col('PH'), text: '7.5' }]);
    server.rows.set('v3', wire('v3', 'ver2', payload({ PH: [6.9, 'ph-standard'] })));
    h.rerender({ visits: [visit('v3', 2)] });
    await h.settle(400);
    assert.deepEqual(h.current.edits.get('v3').conflicts, ['reading:PH']);
    assert.equal((await h.current.save()).saved, 0, 'a conflicted visit is not saved');
    h.current.resolve('v3', keepMine);
    await h.settle();
    h.current.undo();
    await h.settle();
    if (!keepMine) {
      assert.equal(h.current.edits.has('v3'), false, 'nothing left to save after taking the saved value');
      return;
    }
    assert.equal(h.current.edits.get('v3').science.readings.PH.value, 7.5);
    await h.current.save();
    const sent = server.saves.at(-1);
    assert.equal(sent.version, 'ver2', 'keep mine saves against the latest version, not the stale one');
    assert.equal(sent.changes.readings.PH.value, 7.5);
  });
}

test('a phone save to one visit keeps undo for the other visits and never revives the old copy of that visit', async () => {
  const server = fakeServer([wire('a', 'v', payload({ PH: [7, 'ph-standard'] })), wire('b', 'v', payload({ PH: [7, 'ph-standard'] }))]);
  const h = await start([visit('a', 1), visit('b', 1)]);
  h.current.apply([{ id: 'b', column: col('DO_MG_L'), text: '9.1' }]);
  h.current.apply([{ id: 'a', column: col('PH'), text: '7.4' }]);
  await h.settle();
  assert.equal(h.current.canUndo, true);
  server.rows.set('b', wire('b', 'v2', payload({ PH: [6.8, 'ph-standard'] })));
  h.rerender({ visits: [visit('a', 1), visit('b', 2)] });
  await h.settle(400);
  assert.equal(h.current.canUndo, true, 'undo for visit a survives another device saving visit b');
  const bEdit = h.current.edits.get('b');
  assert.equal(bEdit.science.readings.PH.value, 6.8);
  h.current.undo();
  await h.settle();
  assert.equal(h.current.edits.has('a'), false, 'undo removed the unsaved 7.4 on visit a');
  assert.equal(h.current.edits.get('b'), bEdit, 'undo left visit b as merged with the phone save');
  h.current.undo();
  await h.settle();
  assert.equal(h.current.edits.get('b'), bEdit, 'an older step cannot bring back visit b before the phone save');
});

test('control: when the save call returns before its echo, the row takes the new version and nothing flashes', async () => {
  const server = fakeServer([wire('v9', 'ver1', payload({ PH: [7.1, 'ph-standard'] }))]);
  const h = await start([visit('v9', 1)]);
  h.current.apply([{ id: 'v9', column: col('PH'), text: '7.5' }]);
  assert.equal((await h.current.save()).failed, 0);
  server.rows.set('v9', wire('v9', 'ver2', payload({ PH: [7.5, 'ph-standard'] })));
  h.rerender({ visits: [visit('v9', 2)] });
  await h.settle(400);
  assert.equal(h.current.base.get('v9').version, 'ver2');
  assert.equal(h.current.flash.size, 0);
});

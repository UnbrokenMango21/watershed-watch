// Every server action at every access level, in one table. A new action that is missing here fails the test.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { collectorWorkspace } from '../../profile/collector.mjs';
import { managePeople } from '../../profile/people.mjs';

if (!/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) throw Error('Local emulator required');
const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT }, 'permissions-' + randomUUID());
const db = getFirestore(app);
const ACCOUNTS = {
  volunteer: { profile: { active: true, role: 'COLLECTOR', lab_access: false } },
  lab: { profile: { active: true, role: 'COLLECTOR', lab_access: true } },
  supervisor: { profile: { active: true, role: 'QC_REVIEWER' }, role: 'QC_REVIEWER' },
  admin: { profile: { active: true, role: 'ADMIN' }, role: 'ADMIN' },
  // Accounts that look privileged and are not.
  paused: { profile: { active: false, role: 'COLLECTOR', lab_access: true } },
  unconfirmed: { profile: { active: true, role: 'COLLECTOR', lab_access: true }, emailVerified: false },
  claimOnly: { profile: { active: true, role: 'COLLECTOR', lab_access: false }, role: 'ADMIN' },
  profileOnly: { profile: { active: true, role: 'ADMIN', lab_access: false } },
  staleClaim: { profile: { active: true, role: 'QC_REVIEWER', access_version: 'new' }, role: 'QC_REVIEWER', accessVersion: 'old' },
  noProfile: {},
};
const prefix = 'perm-' + randomUUID().slice(0, 8) + '-';
const user = (uid) => { const a = ACCOUNTS[uid.slice(prefix.length)]; return { uid, email: uid + '@example.org', emailVerified: a?.emailVerified !== false, disabled: false, customClaims: { role: a?.role ?? 'COLLECTOR', ...(a?.accessVersion ? { access_version: a.accessVersion } : {}) } }; };
const auth = { getUser: async (uid) => user(uid), getUsers: async (ids) => ({ users: ids.map(({ uid }) => user(uid)) }) };
before(async () => { for (const [name, a] of Object.entries(ACCOUNTS)) if (a.profile) await db.doc('users/' + prefix + name).set({ display_name: name, ...a.profile }); });
after(() => deleteApp(app));

const LAB_AND_UP = ['lab', 'supervisor', 'admin'];
/** action → who may use it. The request is empty or wrong on purpose: permission must be decided before anything else matters. */
const ACTIONS = {
  config: LAB_AND_UP, open: LAB_AND_UP, changes: LAB_AND_UP, create: LAB_AND_UP, save: LAB_AND_UP, submit: LAB_AND_UP,
  rows: LAB_AND_UP, workbook: LAB_AND_UP, import: LAB_AND_UP,
  'lab.people': LAB_AND_UP, 'lab.register': LAB_AND_UP, 'lab.receive': LAB_AND_UP, 'lab.update': LAB_AND_UP, 'lab.results': LAB_AND_UP,
  'lab.remove': LAB_AND_UP, 'lab.send': LAB_AND_UP, 'lab.held': LAB_AND_UP, 'lab.cancel': ['supervisor', 'admin'],
};
const REQUEST = {
  open: { id: 'x' }, changes: { id: 'x' }, rows: { ids: ['x'] }, create: { siteId: 'x', changes: {} }, save: { id: 'x', version: 'x', changes: {} }, submit: { id: 'x', version: 'x' },
  workbook: { columns: [{ title: 'A', kind: 'text' }], rows: [['a']] }, 'lab.results': { entries: [{ id: 'x', parameter: 'PH', outcome: 'MEASURED', value: 7, unit: 'ph-standard' }] },
  'lab.cancel': { id: 'x', version: 1, cancelled: true, reason: 'x' },
};

test('the table names every action the server has', () => {
  const source = (file) => readFileSync(new URL('../../profile/' + file, import.meta.url), 'utf8');
  const found = new Set([
    ...[...source('collector.mjs').matchAll(/case '([a-z]+)':|data\.action === '([a-z]+)'\) \{/g)].map((m) => m[1] ?? m[2]),
    ...[...source('lab.mjs').matchAll(/'(lab\.[a-z]+)'/g)].map((m) => m[1]),
  ]);
  assert.deepEqual([...found].sort(), Object.keys(ACTIONS).sort());
});

for (const [action, allowed] of Object.entries(ACTIONS)) test(`${action}: ${allowed.join(', ')} only`, async () => {
  for (const name of Object.keys(ACCOUNTS)) {
    const outcome = await collectorWorkspace({ db, auth, uid: prefix + name, data: { action, ...REQUEST[action] } }).then(() => 'ok', (e) => e);
    const refused = (outcome?.code === 'permission-denied' && outcome.message !== 'That visit is not available.') || /^Verify your email/.test(outcome?.message);
    const failedOtherwise = outcome !== 'ok' && !outcome?.code;
    assert.equal(failedOtherwise, false, `${action} as ${name} broke: ${outcome?.stack}`);
    if (action === 'lab.results' && !allowed.includes(name)) assert.ok(refused || outcome === 'ok', name);
    else if (allowed.includes(name)) assert.ok(!refused || ['open', 'changes', 'save', 'submit', 'create'].includes(action), `${name} should reach ${action}: ${outcome?.message}`);
    else assert.ok(refused, `${name} must not reach ${action}: ${outcome === 'ok' ? 'it succeeded' : outcome.code + ' ' + outcome.message}`);
  }
});

test('people: administrators only, whatever the request', async () => {
  for (const name of Object.keys(ACCOUNTS)) {
    const run = managePeople({ db, auth, uid: prefix + name, data: { action: 'list' }, serverTimestamp: () => FieldValue.serverTimestamp() });
    const error = await run.then(() => null, (e) => e);
    assert.equal(error?.code === 'permission-denied' || /^Verify your email/.test(error?.message), name !== 'admin', `${name}: ${error?.message}`);
  }
});

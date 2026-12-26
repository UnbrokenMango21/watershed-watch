#!/usr/bin/env node
// What production is really serving. Read-only, uses the existing `firebase login`, prints no secret,
// key or personal data.
//
//   node scripts/ops/live_state.mjs
//
// How to read App Hosting, because its records mislead at first sight:
// - Visitors get traffic.current.splits. Nothing else decides it.
// - traffic.updateTime is when the traffic settings were last edited, not when a release went out.
//   It stays at the backend's first day for months.
// - Cloud Run keeps old revisions listed with a tag and no percentage. They receive no visitors.
// - Archive releases carry no Git commit. /release.json on each site says which commit it was built from.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const PROJECT = 'central-pa-watershed-dev';
const BACKENDS = { 'public-dashboard-dev': 'https://watershedwatch.app', 'qc-console-dev': 'https://review.watershedwatch.app' };
const last = (name) => String(name ?? '').split('/').pop();

/** One backend's facts from the App Hosting responses. */
export function describeBackend({ traffic, rollouts = [], build }) {
  const serving = (traffic?.current?.splits ?? []).map((split) => ({ build: last(split.build), percent: split.percent }));
  const newest = [...rollouts].filter((item) => item.state === 'SUCCEEDED').sort((a, b) => b.createTime.localeCompare(a.createTime))[0];
  const problems = [];
  if (serving.length !== 1 || serving[0].percent !== 100) problems.push('Traffic is split or empty.');
  else if (newest && last(newest.build) !== serving[0].build) problems.push(`Serving ${serving[0].build}, but the newest successful rollout is ${last(newest.build)}.`);
  const policy = traffic?.rolloutPolicy;
  if (policy && !policy.disabled) problems.push(`A push to the branch ${policy.codebaseBranch} would release by itself.`);
  return { serving, builtAt: build?.createTime ?? null, variables: (build?.config?.effectiveEnv ?? []).map((item) => item.variable).sort(), problems };
}

async function main() {
  const require = createRequire(import.meta.url);
  const auth = require('firebase-tools/lib/auth.js');
  const { requireAuth } = require('firebase-tools/lib/requireAuth.js');
  const { Client } = require('firebase-tools/lib/apiv2.js');
  const options = { project: PROJECT, projectId: PROJECT };
  const account = auth.getGlobalDefaultAccount();
  if (!account) throw new Error('Sign in first: npx firebase login');
  auth.setActiveAccount(options, account);
  await requireAuth(options);
  const get = async (host, path, queryParams = {}) => (await new Client({ urlPrefix: `https://${host}`, auth: true }).request({ method: 'GET', path, queryParams })).body;
  const hosting = 'firebaseapphosting.googleapis.com';
  let failed = false;
  for (const [id, site] of Object.entries(BACKENDS)) {
    const base = `/v1beta/projects/${PROJECT}/locations/us-central1/backends/${id}`;
    const [traffic, list] = await Promise.all([get(hosting, `${base}/traffic`), get(hosting, `${base}/rollouts`, { pageSize: 100 })]);
    const name = traffic.current?.splits?.[0]?.build;
    const state = describeBackend({ traffic, rollouts: list.rollouts, build: name ? await get(hosting, `/v1beta/${name}`) : null });
    const release = await fetch(`${site}/release.json`, { redirect: 'error' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    console.log(`\n${id} (${site})`);
    console.log(`  serving    ${state.serving.map((s) => `${s.build} at ${s.percent}%`).join(', ') || 'nothing'}`);
    console.log(`  built      ${state.builtAt}`);
    console.log(`  commit     ${release?.commit ?? 'not stated by the site'}`);
    console.log(`  variables  ${state.variables.join(', ')}`);
    for (const problem of state.problems) { failed = true; console.log(`  PROBLEM    ${problem}`); }
  }
  const functions = (await get('cloudfunctions.googleapis.com', `/v2/projects/${PROJECT}/locations/us-east4/functions`, { pageSize: 100 })).functions ?? [];
  console.log('\nFunctions, oldest release first');
  for (const item of functions.sort((a, b) => a.updateTime.localeCompare(b.updateTime))) {
    console.log(`  ${item.updateTime.slice(0, 16)}  ${item.state}  ${last(item.name)}`);
    if (item.state !== 'ACTIVE') failed = true;
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => { console.error(String(error.message).slice(0, 300)); process.exitCode = 1; });
}

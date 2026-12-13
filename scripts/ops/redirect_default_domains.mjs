#!/usr/bin/env node
// Points the built-in App Hosting addresses (*.hosted.app) at the real domains, so old links land
// on watershedwatch.app instead of serving a second copy of the site. Firebase always keeps a
// backend's default domain; this sets its serving behaviour to a permanent redirect that keeps the
// path. Custom domains and sign-in are untouched.
//
//   node scripts/ops/firebase_user_adc.mjs                       # once, uses your firebase login
//   GOOGLE_APPLICATION_CREDENTIALS=~/.config/ww-adc.json node scripts/ops/redirect_default_domains.mjs            # preview
//   GOOGLE_APPLICATION_CREDENTIALS=~/.config/ww-adc.json node scripts/ops/redirect_default_domains.mjs --apply    # change
//   ... --undo    # serve the backend again on the default domain
//
// Preview sends the same request with validateOnly=true, so Firebase checks it without changing it.

import { fileURLToPath } from 'node:url';
import { GoogleAuth } from 'google-auth-library';

const PROJECT = 'central-pa-watershed-dev';
const LOCATION = 'us-central1';
export const TARGETS = [
  { backend: 'public-dashboard-dev', to: 'https://watershedwatch.app' },
  { backend: 'qc-console-dev', to: 'https://review.watershedwatch.app' },
];

export function defaultDomainName(backend, project = PROJECT, location = LOCATION) {
  return `projects/${project}/locations/${location}/backends/${backend}/domains/${backend}--${project}.${location}.hosted.app`;
}

export function patchRequest({ backend, to }, { apply = false, undo = false } = {}) {
  const params = new URLSearchParams({ updateMask: 'serve' });
  if (!apply) params.set('validateOnly', 'true');
  return {
    url: `https://firebaseapphosting.googleapis.com/v1/${defaultDomainName(backend)}?${params}`,
    method: 'PATCH',
    body: undo ? {} : { serve: { redirect: { uri: to, status: '301' } } },
  };
}

async function main() {
  const apply = process.argv.includes('--apply') || process.argv.includes('--undo');
  const undo = process.argv.includes('--undo');
  const client = await new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] }).getClient();
  for (const target of TARGETS) {
    const request = patchRequest(target, { apply, undo });
    const response = await client.request({ url: request.url, method: request.method, data: request.body }).catch(error => error.response ?? { status: 0, data: { error: { message: String(error) } } });
    const ok = response.status >= 200 && response.status < 300;
    const what = undo ? 'serve the backend again' : `redirect to ${target.to}`;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${target.backend}: ${apply ? '' : '(preview) '}${what}${ok ? '' : ` -> ${response.status} ${response.data?.error?.message ?? ''}`}`);
    if (!ok) process.exitCode = 1;
  }
  if (!apply) console.log('Preview only. Run again with --apply to make the change.');
  else console.log('Changes can take a few minutes to reach every edge location.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();

#!/usr/bin/env node
// Backup for PA Watershed Watch.
//
// Emulator path (runs):
//   node scripts/backup/backup.mjs --project demo-watershed-backup --out <dir>
//   Writes <dir>/manifest.json (counts, digests, revision hashes, Auth digests)
//   and <dir>/emulator-export (firebase emulators:export, Firestore and Auth).
//   Needs running emulators for that demo-* project.
//
// Production path (prints only, never runs anything):
//   node scripts/backup/backup.mjs --production-plan --project <id> --bucket gs://<bucket>
//   Prints the commands an authorized operator would run. See docs/BACKUP_AND_RECOVERY.md.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { assertEmulatorOnly, buildManifest, readAuthUsers, readFirestore } from './lib.mjs';

export function adminFor(projectId) {
  assertEmulatorOnly(projectId);
  const app = getApps().find((a) => a.name === projectId) ?? initializeApp({ projectId }, projectId);
  return { db: getFirestore(app), auth: process.env.FIREBASE_AUTH_EMULATOR_HOST ? getAuth(app) : null };
}

export async function captureManifest(projectId) {
  const { db, auth } = adminFor(projectId);
  const { docs, missingParents } = await readFirestore(db);
  const authUsers = auth ? await readAuthUsers(auth) : new Map();
  return buildManifest({ projectId, docs, missingParents, authUsers });
}

function localHost(value) {
  if (!value || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(value)) throw new Error(`Not a local emulator host: ${value}`);
  return value;
}

/**
 * The export mode. "hub" asks the running emulator hub to export, exactly as
 * `firebase emulators:export <dir>` does (POST /_admin/export). "direct" writes
 * the same directory layout by calling the Firestore and Auth emulators' own
 * export endpoints. Use direct only where the hub cannot reach the emulators:
 * firebase-tools sends its internal localhost calls through HTTPS_PROXY and
 * ignores NO_PROXY, so behind an egress proxy the hub export fails. CI has no
 * proxy and uses the hub. Both layouts are read back by `emulators:exec --import`.
 */
export function exportMode(env = process.env) {
  if (env.BACKUP_EXPORT_MODE) return env.BACKUP_EXPORT_MODE;
  return env.HTTPS_PROXY || env.https_proxy ? 'direct' : 'hub';
}

async function hubExport(projectId, exportDir) {
  let hub = process.env.FIREBASE_EMULATOR_HUB;
  const locator = join(tmpdir(), `hub-${projectId}.json`);
  if (!hub && existsSync(locator)) hub = JSON.parse(readFileSync(locator, 'utf8')).origins?.[0]?.replace(/^https?:\/\//, '');
  const res = await fetch(`http://${localHost(hub)}/_admin/export`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: exportDir, initiatedBy: 'export' }),
  });
  if (!res.ok) throw new Error(`Emulator hub export failed: HTTP ${res.status} ${await res.text()}`);
}

async function directExport(projectId, exportDir) {
  const fsHost = localHost(process.env.FIRESTORE_EMULATOR_HOST);
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  rmSync(exportDir, { recursive: true, force: true });
  mkdirSync(exportDir, { recursive: true });
  const metadata = {
    version: 'direct-export',
    firestore: { version: 'direct-export', path: 'firestore_export', metadata_file: 'firestore_export/firestore_export.overall_export_metadata' },
  };
  const fsRes = await fetch(`http://${fsHost}/emulator/v1/projects/${projectId}:export`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ database: `projects/${projectId}/databases/(default)`, export_directory: exportDir, export_name: 'firestore_export' }),
  });
  if (!fsRes.ok) throw new Error(`Firestore emulator export failed: HTTP ${fsRes.status} ${await fsRes.text()}`);
  if (authHost) {
    metadata.auth = { version: 'direct-export', path: 'auth_export' };
    const dir = join(exportDir, 'auth_export');
    mkdirSync(dir, { recursive: true });
    const get = async (path) => {
      const r = await fetch(`http://${localHost(authHost)}${path}`, { headers: { Authorization: 'Bearer owner' } });
      if (!r.ok) throw new Error(`Auth emulator export failed: HTTP ${r.status}`);
      return r.text();
    };
    writeFileSync(join(dir, 'accounts.json'), await get(`/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:batchGet?maxResults=-1`));
    writeFileSync(join(dir, 'config.json'), await get(`/emulator/v1/projects/${projectId}/config`));
  }
  writeFileSync(join(exportDir, 'firebase-export-metadata.json'), JSON.stringify(metadata, null, 2));
}

export async function emulatorExport(projectId, exportDir, mode = exportMode()) {
  assertEmulatorOnly(projectId);
  if (mode === 'hub') await hubExport(projectId, exportDir);
  else if (mode === 'direct') await directExport(projectId, exportDir);
  else throw new Error(`Unknown export mode ${mode}`);
  return { exportDir, mode };
}

export async function backupEmulator(projectId, outDir) {
  mkdirSync(outDir, { recursive: true });
  const manifest = await captureManifest(projectId);
  const { mode } = await emulatorExport(projectId, join(outDir, 'emulator-export'));
  manifest.export_mode = mode;
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

export function productionPlan({ projectId, bucket, date = new Date().toISOString().slice(0, 10) }) {
  const p = projectId || '<PROJECT_ID>';
  const b = bucket || 'gs://<PRIVATE_BACKUP_BUCKET>';
  return [
    '# NOT RUN. Production backup plan for an authorized operator. Needs owner approval and a private bucket.',
    '# 1. Confirm the managed weekly backup schedule and its latest READY backup.',
    `gcloud firestore backups schedules list --project=${p} --database='(default)'`,
    `gcloud firestore backups list --project=${p} --format='table(name,state,snapshotTime,expireTime)'`,
    '# 2. Optional portable export to a private, versioned, same-region bucket (managed backups cannot leave the project).',
    `gcloud firestore export ${b}/firestore/${date} --project=${p} --database='(default)'`,
    `gcloud firestore operations list --project=${p} --filter='metadata.operationState!=SUCCESSFUL' --limit=5`,
    '# 3. Auth users are not in Firestore backups. Export them with password hashes to an encrypted local file, then copy to the bucket.',
    `firebase auth:export auth-${date}.json --format=json --project=${p}`,
    `gcloud storage cp auth-${date}.json ${b}/auth/auth-${date}.json && shred -u auth-${date}.json`,
    '# 4. Record the hash parameters needed for any later auth:import (Console > Authentication > Users > Password hash parameters).',
    '# 5. Capture a verification manifest from a restored copy only, never from a live write path (docs/BACKUP_AND_RECOVERY.md).',
  ].join('\n');
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    if (process.argv.includes('--production-plan')) {
      console.log(productionPlan({ projectId: arg('--project'), bucket: arg('--bucket') }));
      process.exit(0);
    }
    const projectId = arg('--project');
    const out = arg('--out');
    if (!out) throw new Error('Usage: backup.mjs --project demo-<name> --out <dir>');
    const manifest = await backupEmulator(projectId, resolve(out));
    console.log(`Backup written to ${resolve(out)} (${manifest.export_mode} export): ${manifest.totals.documents} documents, ${manifest.totals.auth_users} Auth users, ${manifest.totals.submitted_revisions} submitted revisions.`);
    process.exit(0);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

#!/usr/bin/env node
// Check that a restored copy matches the backup manifest and is structurally sound.
//
//   node scripts/backup/verify.mjs --project demo-watershed-backup --baseline <dir>/manifest.json [--report out.json]
//
// Reports and fails on: count differences per collection, missing, changed or
// added documents, any change to a submitted revision or its measurements
// (revision 1 called out on its own), Auth users missing or changed, broken
// revision chains, approvals or publication records that lost their links, and
// orphan measurements. Read-only. Emulator and demo-* projects only.

import { readFileSync, writeFileSync } from 'node:fs';
import { captureManifest } from './backup.mjs';
import { compareManifests, formatFindings } from './lib.mjs';

export async function verifyAgainst(projectId, baseline) {
  const current = await captureManifest(projectId);
  const findings = compareManifests(baseline, current);
  return { current, findings, pass: findings.length === 0 };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const projectId = arg('--project');
    const baselinePath = arg('--baseline');
    if (!baselinePath) throw new Error('Usage: verify.mjs --project demo-<name> --baseline <manifest.json> [--report <file>]');
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    const { current, findings, pass } = await verifyAgainst(projectId, baseline);
    console.log(`Backup ${baseline.captured_at}: ${baseline.totals.documents} documents, ${baseline.totals.auth_users} Auth users, ${baseline.totals.submitted_revisions} submitted revisions`);
    console.log(`Restored copy: ${current.totals.documents} documents, ${current.totals.auth_users} Auth users, ${current.totals.submitted_revisions} submitted revisions`);
    console.log(`Findings:\n${formatFindings(findings)}`);
    if (arg('--report')) writeFileSync(arg('--report'), JSON.stringify({ pass, findings, totals: current.totals }, null, 2));
    console.log(pass ? 'VERIFY PASS' : 'VERIFY FAIL');
    process.exit(pass ? 0 : 1);
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}

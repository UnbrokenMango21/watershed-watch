#!/usr/bin/env node
// Public safety and uptime check. Anonymous and read-only: it asks each public ArcGIS view for its
// own metadata and compares the fields with the exact public allowlist in
// config/arcgis_publication_schema.json, the same rule scripts/provision_arcgis_publication.py
// applies before sharing. It also checks that the website, dashboard, collector and review console answer.
// Any unexpected field, extra capability or unreachable page fails the run, so GitHub emails the
// failure. No credentials are used or needed.
//
//   node scripts/ops/public_monitor.mjs            # check everything
//   node scripts/ops/public_monitor.mjs --views    # ArcGIS views only

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const TIMEOUT_MS = 25_000;

// `expect` is one text or a list of accepted texts. The Collector's page title changes from
// "Field observations" to "Data" with the research workspace, and this check must hold both before and
// after that deployment. Drop the old title once the new web app is live.
export const PAGES = [
  { name: 'Website', url: 'https://watershedwatch.app/', expect: 'Watershed Watch' },
  { name: 'Dashboard', url: 'https://watershedwatch.app/dashboard', expect: 'Watershed Watch' },
  { name: 'Collector', url: 'https://watershedwatch.app/collect', expect: ['<title>Data | Watershed Watch', '<title>Field observations | Watershed Watch'] },
  { name: 'Review console', url: 'https://review.watershedwatch.app/review', expect: 'Watershed Watch' },
];

// Published records are kept, so these counts should only grow. Fewer means data went missing. Lower a
// number only after a reviewed correction or withdrawal explains it, and say so in the commit.
export const LOWEST_COUNT = { sites: 5, observations: 103, measurements: 968, latest: 5 };

export function countProblem(kind, count) {
  const lowest = LOWEST_COUNT[kind];
  if (lowest === undefined) return `No expected count is set for the ${kind} view.`;
  return count < lowest ? `Only ${count} records, expected at least ${lowest}.` : null;
}

function capabilitySet(value) {
  return new Set(String(value ?? '').split(',').map(part => part.trim()).filter(Boolean));
}

/**
 * Problems with one public view's layer metadata, as plain sentences. Empty means it matches the
 * allowlist exactly: same field names and types, only Query, no attachments or relationships.
 */
export function checkViewMetadata(meta, dataset, neverPublic) {
  const problems = [];
  if (!meta || typeof meta !== 'object') return ['No metadata returned.'];
  if (meta.error) return [`ArcGIS error ${meta.error.code ?? ''}: ${meta.error.message ?? 'unknown'}`.trim()];
  const caps = capabilitySet(meta.capabilities);
  if (caps.size !== 1 || !caps.has('Query')) problems.push(`Capabilities are "${meta.capabilities}", expected only Query.`);
  if (meta.hasAttachments) problems.push('Attachments are enabled.');
  if (Array.isArray(meta.relationships) && meta.relationships.length) problems.push('Relationships are exposed.');
  const expected = new Map(dataset.fields.filter(field => field.public === true).map(field => [field.name, field.type]));
  expected.set('OBJECTID', 'esriFieldTypeOID');
  const fields = Array.isArray(meta.fields) ? meta.fields : [];
  const actual = new Map(fields.map(field => [field.name, field.type]));
  if (actual.size !== fields.length) problems.push('A field name appears twice.');
  const extra = [...actual.keys()].filter(name => !expected.has(name));
  const missing = [...expected.keys()].filter(name => !actual.has(name));
  const retyped = [...actual.keys()].filter(name => expected.has(name) && expected.get(name) !== actual.get(name));
  const protectedFields = [...actual.keys()].filter(name => neverPublic.includes(name));
  if (protectedFields.length) problems.push(`Protected fields are public: ${protectedFields.join(', ')}.`);
  if (extra.length) problems.push(`Unexpected fields: ${extra.join(', ')}.`);
  if (missing.length) problems.push(`Missing fields: ${missing.join(', ')}.`);
  if (retyped.length) problems.push(`Changed field types: ${retyped.map(name => `${name} (${actual.get(name)})`).join(', ')}.`);
  return problems;
}

export function loadConfig() {
  const schema = JSON.parse(readFileSync(new URL('config/arcgis_publication_schema.json', root), 'utf8'));
  const resources = JSON.parse(readFileSync(new URL('config/arcgis_resources.json', root), 'utf8'));
  const datasets = new Map(schema.layers.map(layer => [layer.name, layer]));
  const views = Object.entries(resources.publicViews).map(([kind, view]) => {
    const dataset = datasets.get(view.sourceDataset);
    if (!dataset) throw new Error(`No schema dataset named ${view.sourceDataset} for the ${kind} view.`);
    return { kind, url: view.url, dataset };
  });
  return { views, neverPublic: schema.privacy.neverPublic };
}

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function checkView({ kind, url, dataset }, neverPublic) {
  const problems = [];
  let count = null;
  try {
    problems.push(...checkViewMetadata(await getJson(`${url}?f=json`), dataset, neverPublic));
    const service = await getJson(`${url.replace(/\/\d+$/, '')}?f=json`);
    const caps = capabilitySet(service.capabilities);
    if (service.error) problems.push(`Service error: ${service.error.message ?? 'unknown'}`);
    else if (caps.size !== 1 || !caps.has('Query')) problems.push(`Service capabilities are "${service.capabilities}", expected only Query.`);
    const counted = await getJson(`${url}/query?where=1%3D1&returnCountOnly=true&f=json`);
    if (counted.error || !Number.isInteger(counted.count)) problems.push('The record count query failed.');
    else {
      count = counted.count;
      const short = countProblem(kind, count);
      if (short) problems.push(short);
    }
  } catch (error) {
    problems.push(`Could not be read: ${error?.message ?? error}`);
  }
  return { name: `Public ${kind} view`, ok: problems.length === 0, detail: problems.length ? problems.join(' ') : `${count} records, fields match the allowlist` };
}

export const pageMatches = (body, expect) => [expect].flat().some(text => body.includes(text));

async function checkPage({ name, url, expect }) {
  const started = Date.now();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'follow' });
    const body = await response.text();
    const ms = Date.now() - started;
    if (!response.ok) return { name, ok: false, detail: `HTTP ${response.status} from ${url}` };
    if (!pageMatches(body, expect)) return { name, ok: false, detail: `${url} answered but the page looks wrong` };
    return { name, ok: true, detail: `HTTP ${response.status} in ${ms} ms` };
  } catch (error) {
    return { name, ok: false, detail: `${url} did not answer: ${error?.message ?? error}` };
  }
}

async function main() {
  const viewsOnly = process.argv.includes('--views');
  const { views, neverPublic } = loadConfig();
  const results = [
    ...(await Promise.all(views.map(view => checkView(view, neverPublic)))),
    ...(viewsOnly ? [] : await Promise.all(PAGES.map(checkPage))),
  ];
  const lines = results.map(result => `${result.ok ? 'PASS' : 'FAIL'}  ${result.name}: ${result.detail}`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const table = ['| Check | Result | Detail |', '| --- | --- | --- |', ...results.map(r => `| ${r.name} | ${r.ok ? 'PASS' : '**FAIL**'} | ${r.detail.replaceAll('|', '\\|')} |`)];
    const { appendFileSync } = await import('node:fs');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Public safety and uptime\n\n${table.join('\n')}\n`);
  }
  if (results.some(result => !result.ok)) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}

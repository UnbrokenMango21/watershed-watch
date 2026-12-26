#!/usr/bin/env node
// Thirty days of production use: requests, slowest answers, database reads and writes, and errors.
// Read-only, uses the existing `firebase login`. Prints counts, never record content, ids or addresses.
//
//   node scripts/ops/usage.mjs
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const PROJECT = 'central-pa-watershed-dev';
const DAYS = 30;

/** First line of a log entry with anything that could name a person or a record removed. */
export function redact(text) {
  return String(text ?? 'other').split('\n')[0]
    .replace(/\S+@\S+/g, '<address>')
    .replace(/[A-Za-z0-9_-]{16,}/g, '<id>')
    .slice(0, 110);
}

export function groupErrors(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const text = entry.textPayload ?? entry.jsonPayload?.message ?? (entry.httpRequest && `HTTP ${entry.httpRequest.status}`);
    const key = `${entry.resource?.labels?.service_name ?? 'unknown'}: ${redact(text)}`;
    const group = groups.get(key) ?? { count: 0, latest: entry.timestamp };
    group.count += 1;
    if (entry.timestamp > group.latest) group.latest = entry.timestamp;
    groups.set(key, group);
  }
  return [...groups].map(([key, group]) => ({ key, ...group })).sort((a, b) => b.count - a.count);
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
  const call = async (host, path, queryParams, method = 'GET', body) => (await new Client({ urlPrefix: `https://${host}`, auth: true }).request({ method, path, queryParams, body })).body;
  const end = new Date();
  const start = new Date(end - DAYS * 864e5);
  const series = async (metric, aligner, reducer, groupBy) => {
    const query = new URLSearchParams({
      filter: `metric.type="${metric}"${metric.startsWith('run.') ? ' AND resource.type="cloud_run_revision"' : ''}`,
      'interval.startTime': start.toISOString(), 'interval.endTime': end.toISOString(),
      'aggregation.alignmentPeriod': `${DAYS * 86400}s`, 'aggregation.perSeriesAligner': aligner, 'aggregation.crossSeriesReducer': reducer,
    });
    for (const field of groupBy) query.append('aggregation.groupByFields', field);
    return (await call('monitoring.googleapis.com', `/v3/projects/${PROJECT}/timeSeries`, query)).timeSeries ?? [];
  };
  const value = (item) => Math.round(Number(item.points?.[0]?.value?.doubleValue ?? item.points?.[0]?.value?.int64Value ?? 0));

  const services = new Map();
  const row = (name) => { if (!services.has(name)) services.set(name, { slow: 0 }); return services.get(name); };
  for (const item of await series('run.googleapis.com/request_count', 'ALIGN_SUM', 'REDUCE_SUM', ['resource.labels.service_name', 'metric.labels.response_code_class'])) {
    row(item.resource.labels.service_name)[item.metric.labels.response_code_class] = value(item);
  }
  for (const item of await series('run.googleapis.com/request_latencies', 'ALIGN_PERCENTILE_95', 'REDUCE_MAX', ['resource.labels.service_name'])) row(item.resource.labels.service_name).slow = value(item);
  console.log(`Last ${DAYS} days. Answers by kind, and the time 95 of 100 stay under`);
  for (const [name, item] of [...services].sort()) {
    const { slow, ...codes } = item;
    console.log(`  ${name.padEnd(30)} ${Object.entries(codes).sort().map(([code, count]) => `${code} ${count}`).join('  ')}  ${slow} ms`);
  }
  for (const kind of ['read', 'write', 'delete']) {
    const total = (await series(`firestore.googleapis.com/document/${kind}_count`, 'ALIGN_SUM', 'REDUCE_SUM', ['resource.labels.project_id'])).reduce((sum, item) => sum + value(item), 0);
    console.log(`Database ${kind}s: ${total}`);
  }
  // The log service may answer with an empty page and a token while it is still looking.
  const entries = [];
  let pageToken;
  let pages = 0;
  do {
    const page = await call('logging.googleapis.com', '/v2/entries:list', {}, 'POST', {
      resourceNames: [`projects/${PROJECT}`], orderBy: 'timestamp desc', pageSize: 500, pageToken,
      filter: `severity>=ERROR AND resource.type="cloud_run_revision" AND timestamp>="${start.toISOString()}"`,
    });
    entries.push(...(page.entries ?? []));
    pageToken = page.nextPageToken;
    pages += 1;
  } while (pageToken && pages < 40 && entries.length < 2000);
  console.log(`Errors${pageToken ? ' (search stopped early, there may be more)' : ''}`);
  for (const group of groupErrors(entries)) console.log(`  ${String(group.count).padStart(4)}  last ${group.latest.slice(0, 16)}  ${group.key}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => { console.error(redact(error.context?.body?.error?.message ?? error.message)); process.exitCode = 1; });
}

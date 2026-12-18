// Prints the rehearsal results as a Markdown table for docs/REHEARSAL.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const out = process.env.REHEARSAL_OUT ?? join(tmpdir(), 'watershed-rehearsal');
const { project, review, results } = JSON.parse(readFileSync(join(out, 'journey-results.json'), 'utf8'));
const cell = (s) => String(s).replaceAll('|', '/').replaceAll('\n', ' ');
const lines = [
  `Project ${project}; review decisions via ${review === 'next-route' ? 'the Next.js review route' : 'the review domain module'}.`,
  '',
  '| Step | Check | Result | Evidence |',
  '| --- | --- | --- | --- |',
  ...results.map((r) => `| ${r.id} | ${cell(r.title)} | ${r.result} | ${cell(r.evidence)} |`),
];
writeFileSync(join(out, 'table.md'), lines.join('\n') + '\n');
console.log('\n' + lines.join('\n'));

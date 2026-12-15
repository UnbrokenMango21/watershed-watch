import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('system figures match the shared mark, palette and diagram source', () => {
  const generator = fileURLToPath(new URL('../../scripts/diagrams.mjs', import.meta.url));
  execFileSync(process.execPath, [generator], { stdio: 'pipe' });
});

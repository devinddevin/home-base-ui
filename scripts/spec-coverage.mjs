#!/usr/bin/env node
// Spec-ID → test traceability (ADR-0004). Reads specs/SPEC.md for `S-n` IDs and
// scans test files for citations. Mode from guardrails.json `specCoverage`:
//   "off" | "warn" (default) | "block" (exit 1 on uncovered IDs)
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const specPath = join(root, 'specs', 'SPEC.md');
if (!existsSync(specPath)) { console.log('[spec] no specs/SPEC.md — skipping'); process.exit(0); }

let mode = 'warn';
try { mode = JSON.parse(readFileSync(join(root, 'guardrails.json'), 'utf8')).specCoverage || 'warn'; } catch {}
if (mode === 'off') { console.log('[spec] specCoverage: off'); process.exit(0); }

const spec = readFileSync(specPath, 'utf8');
const ids = [...new Set(
  spec.split('\n')
    .filter(l => !/\(dropped:/.test(l))
    .flatMap(l => [...l.matchAll(/\*\*(S-\d+)\*\*/g)].map(m => m[1]))
)];
if (ids.length === 0) { console.log('[spec] no S-n IDs declared yet'); process.exit(0); }

// Search anything test-shaped, any stack; ignore vendored/build dirs.
const grep = (pattern) => {
  try {
    return execSync(
      `grep -rlE '${pattern}' . ` +
      `--include='*test*' --include='*spec*' --include='*_test.*' --include='*.feature' ` +
      `--exclude-dir=node_modules --exclude-dir=.git --exclude-dir=target --exclude-dir=dist ` +
      `--exclude-dir=.venv --exclude-dir=specs 2>/dev/null`,
      { cwd: root, encoding: 'utf8' }
    ).trim().split('\n').filter(Boolean);
  } catch { return []; }
};

const uncovered = ids.filter(id => grep(`\\b${id}\\b`).length === 0);
const covered = ids.length - uncovered.length;
console.log(`[spec] ${covered}/${ids.length} spec IDs cited by tests`);
if (uncovered.length) {
  console.log(`[spec] uncovered: ${uncovered.join(', ')}`);
  if (mode === 'block') { console.error('[spec] specCoverage=block — failing'); process.exit(1); }
}

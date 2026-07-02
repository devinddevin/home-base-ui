#!/usr/bin/env node
// Runs a named command set from guardrails.json. Used by CI and runnable locally.
//   node scripts/run-guardrails.mjs [ci|onEdit]   (default: ci; "ci" falls back to
//   every non-empty command if no "ci" array is declared)
// Exit 1 on any failure — this is the unbypassable leg of the guardrails (ADR-0004).
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

let dir = resolve(process.cwd());
for (;;) {
  if (existsSync(join(dir, 'guardrails.json'))) break;
  const parent = dirname(dir);
  if (parent === dir) { console.log('[guardrails] no guardrails.json — nothing to run'); process.exit(0); }
  dir = parent;
}
const cfg = JSON.parse(readFileSync(join(dir, 'guardrails.json'), 'utf8'));
const commands = cfg.commands || {};
const set = process.argv[2] || 'ci';
const keys = Array.isArray(cfg[set]) && cfg[set].length
  ? cfg[set]
  : (set === 'ci' ? Object.keys(commands).filter(k => commands[k]) : []);

let failed = 0;
for (const key of keys) {
  const cmd = commands[key];
  if (!cmd) continue;
  process.stdout.write(`[guardrails] ${key}: ${cmd}\n`);
  try {
    execSync(cmd, { cwd: dir, stdio: 'inherit', timeout: 600000 });
  } catch {
    failed++;
    console.error(`[guardrails] ✗ ${key} failed`);
  }
}
if (failed) { console.error(`[guardrails] ${failed}/${keys.length} checks failed`); process.exit(1); }
console.log(keys.length ? `[guardrails] ✓ ${keys.join(', ')} passed` : '[guardrails] no checks configured');

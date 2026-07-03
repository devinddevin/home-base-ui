#!/usr/bin/env node
// Lesson 005: a raw control byte in a source file (a literal NUL in a
// template string) makes git classify the file as binary — diffs, blame,
// and review go opaque. The runtime value is identical when written as an
// escape (\0, \x1b), so raw control bytes in text sources are always a
// mistake. Fails CI listing every offender.
//
// Scans TRACKED files with text-y extensions only — real binaries (images,
// fonts) legitimately contain control bytes, and `git grep -I` can't help
// here because a NUL makes git call the file binary and skip it (the exact
// failure this check exists to catch).
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const TEXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|md|css|html|htm|svg|ya?ml|sh|txt|toml|py|rs|sql|xml|env|gitignore)$/i;
// allowed: \t (09), \n (0a), \r (0d) — everything else below 0x20 is raw
const BAD = /[\x00-\x08\x0b\x0c\x0e-\x1f]/; // eslint-disable-line no-control-regex

const files = execSync('git ls-files -z', { encoding: 'utf8' })
  .split('\0')
  .filter(f => f && TEXT.test(f));

const offenders = [];
for (const f of files) {
  let text;
  try {
    text = readFileSync(f, 'latin1');
  } catch {
    continue; // deleted-but-staged etc. — not this check's problem
  }
  const m = BAD.exec(text);
  if (m) {
    const line = text.slice(0, m.index).split('\n').length;
    const code = m[0].charCodeAt(0).toString(16).padStart(2, '0');
    offenders.push(`${f}:${line} raw control byte 0x${code} — write it as an escape (\\x${code})`);
  }
}

if (offenders.length) {
  console.error('[control-bytes] raw control bytes in tracked text files:');
  for (const o of offenders) console.error('  ' + o);
  process.exit(1);
}
console.log(`[control-bytes] ✓ ${files.length} text files clean`);

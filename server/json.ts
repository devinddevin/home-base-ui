import { readFile } from 'node:fs/promises'

/** Tolerant JSON-file read: missing, unreadable, corrupt, or non-object
 * documents come back null — never a throw. Guardrails/theme/settings files
 * are user-owned and may be mid-edit; one bad file must not sink a listing.
 * (prefs.ts keeps its own variant — it defaults to `{}`, not null.) */
export async function readJsonFile(p: string): Promise<Record<string, unknown> | null> {
  try {
    const doc: unknown = JSON.parse(await readFile(p, 'utf8'))
    return typeof doc === 'object' && doc !== null && !Array.isArray(doc)
      ? doc as Record<string, unknown>
      : null
  } catch { return null }
}

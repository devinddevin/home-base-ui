/** Shared formatting for session/project labels — used by the tree, tabs,
 * and the palette registry (logic modules must not import from components). */
export const basename = (p: string) => p.split('/').filter(Boolean).at(-1) ?? p

/** S-72: product names, never raw spawn kinds. */
export const productName = (kind: string): string =>
  kind === 'bash' ? 'Terminal'
    : kind === 'claude' ? 'Claude Code'
    : kind === 'task' ? 'Task'
    : kind === 'scaffold' ? 'Scaffold'
    : kind

export const titleFor = (kind: string, cwd: string) => `${productName(kind)} · ${basename(cwd)}`

/** S-72/S-73 label precedence: manual rename > program-set OSC title >
 * product name + directory. */
export const labelFor = (s: { kind: string; cwd: string; name?: string | null; title?: string | null }) =>
  s.name ?? s.title ?? titleFor(s.kind, s.cwd)

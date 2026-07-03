/** Shared formatting for session/project labels — used by the tree, tabs,
 * and the palette registry (logic modules must not import from components). */
export const basename = (p: string) => p.split('/').filter(Boolean).at(-1) ?? p

export const titleFor = (kind: string, cwd: string) => `${kind} · ${basename(cwd)}`

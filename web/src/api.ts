import type { ProjectInfo } from '../../server/types.js'

export type { Phase, ProjectInfo } from '../../server/types.js'

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res.json() as Promise<T>
}

export const getProjects = () => get<ProjectInfo[]>('/api/projects')

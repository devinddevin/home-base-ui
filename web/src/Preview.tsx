import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { useRef, useState } from 'react'
import { getSpecFile, type ProjectRoot } from './api.js'
import { usePoll } from './usePoll.js'

export const PREVIEW_POLL_MS = 1000 // S-12: re-render within 2 s of a disk change

interface Props {
  name: string
  root: ProjectRoot
  file: string
  /** polling runs only for the visible pane tab */
  active: boolean
}

/** S-12: renders one specs/*.md as markdown; polls mtime (while visible) and
 * re-renders when the file changes on disk. `?since` lets an unchanged file
 * answer with a bare {mtime} — no content read or transfer in steady state.
 * Sanitized — spec files are ours, but rendered HTML should never be a
 * foothold. */
export default function Preview({ name, root, file, active }: Props) {
  const [html, setHtml] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const mtime = useRef(0)

  usePoll(async live => {
    try {
      const doc = await getSpecFile(name, root, file, mtime.current || undefined)
      if (!live() || doc.content === undefined || doc.mtime === mtime.current) return
      mtime.current = doc.mtime
      setHtml(DOMPurify.sanitize(await marked.parse(doc.content)))
      setError(null)
    } catch (e) {
      if (live()) setError(String(e))
    }
  }, PREVIEW_POLL_MS, active, [name, root, file])

  if (error) return <div className="md-wrap"><p className="err">{error}</p></div>
  if (html === null) return <div className="md-wrap"><p style={{ color: 'var(--dim)' }}>Loading…</p></div>
  return (
    <div className="md-wrap">
      <div className="md-body" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}

import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { useEffect, useRef, useState } from 'react'
import { getSpecFile, type ProjectRoot } from './api.js'

export const PREVIEW_POLL_MS = 1000 // S-12: re-render within 2 s of a disk change

interface Props {
  name: string
  root: ProjectRoot
  file: string
}

/** S-12: renders one specs/*.md as markdown; polls mtime and re-renders when
 * the file changes on disk. Sanitized — spec files are ours, but rendered
 * HTML should never be a foothold. */
export default function Preview({ name, root, file }: Props) {
  const [html, setHtml] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const mtime = useRef(0)

  useEffect(() => {
    let stop = false
    const load = async (force: boolean) => {
      try {
        const doc = await getSpecFile(name, root, file)
        if (stop || (!force && doc.mtime === mtime.current)) return
        mtime.current = doc.mtime
        setHtml(DOMPurify.sanitize(await marked.parse(doc.content)))
        setError(null)
      } catch (e) {
        if (!stop) setError(String(e))
      }
    }
    void load(true)
    const t = setInterval(() => void load(false), PREVIEW_POLL_MS)
    return () => {
      stop = true
      clearInterval(t)
    }
  }, [name, root, file])

  if (error) return <div className="md-wrap"><p className="err">{error}</p></div>
  if (html === null) return <div className="md-wrap"><p style={{ color: 'var(--dim)' }}>Loading…</p></div>
  return (
    <div className="md-wrap">
      <div className="md-body" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}

/** S-88: the help overlay — every keyboard shortcut plus the status-dot
 * legend, in the shared ModalHost (Escape/backdrop/focus-restore free). */
import { StatusDot } from './SessionTree.js'

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl+K', 'command palette'],
  ['Alt+1…9', 'focus tab N'],
  ['Alt+← / Alt+→', 'previous / next tab'],
  ['Alt+W', 'close tab'],
  ['Alt+0', 'go to Overview'],
  ['Alt+T', 'reopen closed tab'],
  ['Alt+J', 'jump to waiting session'],
  ['Delete', 'close focused tab (in the strip)'],
  ['Ctrl+Shift+F', 'find in terminal'],
  ['Ctrl+Shift+C / V', 'copy selection / paste'],
  ['Ctrl+/', 'this help'],
]

const LEGEND: Array<[React.ReactNode, string]> = [
  [<StatusDot key="r" status="running" />, 'running'],
  [<StatusDot key="w" status="waiting" />, 'waiting for you (pulses)'],
  [<StatusDot key="i" status="idle" />, 'idle'],
  [<StatusDot key="e" status="exited" />, 'exited'],
  [<span key="a" className="act-dot" />, 'new output since last viewed'],
]

export default function Help() {
  return (
    <div className="pal help">
      <div className="ap-h">Keyboard shortcuts</div>
      <div className="help-grid">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={keys} className="help-row">
            <kbd className="bind">{keys}</kbd>
            <span>{what}</span>
          </div>
        ))}
      </div>
      <div className="ap-h">Status dots</div>
      <div className="help-grid">
        {LEGEND.map(([dot, what], i) => (
          <div key={i} className="help-row">
            <span className="help-dot">{dot}</span>
            <span>{what}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

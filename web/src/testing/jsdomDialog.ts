// Test-only helper. jsdom (v29) ships HTMLDialogElement as a bare stub: the
// `open` property reflects its attribute, but showModal()/close() — and the
// UA's Escape→cancel behavior — are missing. Dialog tests install this
// minimal polyfill and exercise Escape by dispatching a cancelable `cancel`
// event (exactly what a real UA fires). No-op in a real browser.
export function installDialogPolyfill(): void {
  const proto = HTMLDialogElement.prototype
  if (typeof proto.showModal === 'function') return
  proto.showModal = function (this: HTMLDialogElement) { this.open = true }
  proto.close = function (this: HTMLDialogElement, returnValue?: string) {
    if (returnValue !== undefined) this.returnValue = returnValue
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
}

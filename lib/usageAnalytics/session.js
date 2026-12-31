import { isAllowedSection } from './catalog.js'

// Reloj de uso: un segundo se atribuye a UNA sola sección, solo si esa
// sección está visible, la página no está oculta, y hubo interacción hace
// menos de un minuto. Las secciones plegadas no entran porque no están en
// el DOM (SectionCollapse no monta a sus hijos cerrados) y el observador
// las trata como no visibles.

export const IDLE_MS = 60 * 1000
export const MIN_VISIBLE_RATIO = 0.2
export const MIN_VISIBLE_PX = 8

export function createUsageSession({
  product,
  idleMs = IDLE_MS,
  now = () => Date.now(),
} = {}) {
  let lastActivityAt = now()
  let pageVisible = true
  let overlaySection = null
  let lastInteracted = null
  let device = 'desktop'
  // id -> { ratio, height, width }
  const visible = new Map()

  function markActivity(at = now()) {
    lastActivityAt = at
  }

  function setPageVisible(next) {
    pageVisible = !!next
    if (pageVisible) markActivity()
  }

  function setDevice(next) {
    device = next === 'phone' ? 'phone' : 'desktop'
  }

  function setOverlaySection(section) {
    overlaySection = section && isAllowedSection(product, section) ? section : null
    if (overlaySection) lastInteracted = overlaySection
  }

  function noteInteraction(section) {
    markActivity()
    if (section && isAllowedSection(product, section)) lastInteracted = section
  }

  function setSectionVisibility(section, info) {
    if (!isAllowedSection(product, section)) return
    const ratio = Number(info?.ratio) || 0
    const height = Number(info?.height) || 0
    const width = Number(info?.width) || 0
    const shown = ratio >= MIN_VISIBLE_RATIO && height >= MIN_VISIBLE_PX && width >= MIN_VISIBLE_PX
    if (shown) visible.set(section, { ratio, height, width })
    else visible.delete(section)
  }

  function clearSection(section) {
    visible.delete(section)
  }

  function isActive(at = now()) {
    return pageVisible && (at - lastActivityAt) < idleMs
  }

  function pickSection() {
    if (overlaySection) return overlaySection
    if (visible.size === 0) return null
    if (lastInteracted && visible.has(lastInteracted)) return lastInteracted

    let best = null
    let bestRatio = -1
    for (const [id, info] of visible) {
      if (info.ratio > bestRatio) {
        best = id
        bestRatio = info.ratio
      }
    }
    return best
  }

  // Devuelve el segundo atribuido, o null si este tick no cuenta.
  function tick(at = now()) {
    if (!isActive(at)) return null
    const section = pickSection()
    if (!section) return null
    return { section, device, seconds: 1 }
  }

  function snapshot() {
    return {
      pageVisible,
      overlaySection,
      lastInteracted,
      device,
      visible: [...visible.keys()],
      active: isActive(),
    }
  }

  return {
    markActivity,
    setPageVisible,
    setDevice,
    setOverlaySection,
    noteInteraction,
    setSectionVisibility,
    clearSection,
    isActive,
    pickSection,
    tick,
    snapshot,
  }
}

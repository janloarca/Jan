'use client'

import { useEffect, useRef } from 'react'
import { createUsageSession } from '@/lib/usageAnalytics/session'
import { createUsageBatch } from '@/lib/usageAnalytics/batch'
import { detectUsageDevice } from '@/lib/usageAnalytics/device'
import { flushUsageBatch } from '@/lib/usageAnalytics/clientStore'
import { setUsageActionSink } from '@/lib/usageAnalytics/bus'
import { isAllowedSection } from '@/lib/usageAnalytics/catalog'

const TICK_MS = 1000
const FLUSH_MS = 45 * 1000

function overlayFromModal(modal) {
  if (modal === 'add') return 'add_modal'
  if (modal === 'import') return 'import'
  if (modal === 'auto') return 'auto_capture'
  if (modal === 'categories') return 'categories'
  if (modal === 'manage') return 'manage'
  return null
}

// Reloj + acciones de UN producto. Las otras pantallas pueden montar el
// mismo hook el día que se instrumenten; hoy solo Flujo lo llama.
export default function useProductUsage({
  product,
  uid,
  enabled = true,
  modal = null,
} = {}) {
  const sessionRef = useRef(null)
  const batchRef = useRef(null)

  useEffect(() => {
    if (!enabled || !uid || !product || typeof window === 'undefined') {
      setUsageActionSink(null)
      return undefined
    }

    const session = createUsageSession({ product })
    const batch = createUsageBatch({ product })
    session.setDevice(detectUsageDevice(window))
    sessionRef.current = session
    batchRef.current = batch

    setUsageActionSink((action) => {
      try { batch.addAction(action) } catch { /* nunca tumba la UI */ }
    })

    const onActivity = (event) => {
      try {
        const host = event?.target?.closest?.('[data-usage-section]')
        const section = host?.getAttribute?.('data-usage-section')
        session.noteInteraction(section && isAllowedSection(product, section) ? section : null)
      } catch {
        session.markActivity()
      }
    }

    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll']
    for (const name of activityEvents) {
      window.addEventListener(name, onActivity, { passive: true, capture: true })
    }

    const onVisibility = () => {
      session.setPageVisible(document.visibilityState !== 'hidden')
      if (document.visibilityState === 'hidden') {
        flushUsageBatch({ uid, batch }).catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    const onPageHide = () => {
      flushUsageBatch({ uid, batch }).catch(() => {})
    }
    window.addEventListener('pagehide', onPageHide)

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = entry.target?.getAttribute?.('data-usage-section')
        if (!id) continue
        const rect = entry.boundingClientRect || {}
        session.setSectionVisibility(id, {
          ratio: entry.intersectionRatio,
          height: rect.height,
          width: rect.width,
        })
      }
    }, { threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] })

    const observeAll = () => {
      const nodes = document.querySelectorAll('[data-usage-section]')
      const seen = new Set()
      for (const node of nodes) {
        const id = node.getAttribute('data-usage-section')
        seen.add(id)
        observer.observe(node)
      }
      for (const id of session.snapshot().visible) {
        if (!seen.has(id)) session.clearSection(id)
      }
    }
    observeAll()
    const mutate = new MutationObserver(() => observeAll())
    mutate.observe(document.body, { childList: true, subtree: true })

    const tick = setInterval(() => {
      try {
        session.setDevice(detectUsageDevice(window))
        const hit = session.tick()
        if (hit) batch.addSeconds(hit.section, hit.device, hit.seconds)
      } catch { /* el reloj no puede romper la pantalla */ }
    }, TICK_MS)

    const flush = setInterval(() => {
      flushUsageBatch({ uid, batch }).catch(() => {})
    }, FLUSH_MS)

    return () => {
      setUsageActionSink(null)
      clearInterval(tick)
      clearInterval(flush)
      observer.disconnect()
      mutate.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      for (const name of activityEvents) {
        window.removeEventListener(name, onActivity, { capture: true })
      }
      flushUsageBatch({ uid, batch }).catch(() => {})
      sessionRef.current = null
      batchRef.current = null
    }
  }, [enabled, uid, product])

  useEffect(() => {
    const session = sessionRef.current
    if (!session) return
    session.setOverlaySection(overlayFromModal(modal))
  }, [modal])
}

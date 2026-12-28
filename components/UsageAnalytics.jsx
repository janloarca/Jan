'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { productFromPath } from '@/lib/usageCatalog'

// Arranca el medidor solo en las pantallas de producto. Las páginas públicas
// (privacidad, login, landing) no cargan Firebase por esto: un fallo de
// analítica no puede tumbar una pantalla que antes ni tocaba la sesión.
export default function UsageAnalytics() {
  const pathname = usePathname()

  useEffect(() => {
    if (!productFromPath(pathname)) return undefined
    let stop = () => {}
    let cancelled = false
    import('@/lib/usageClient').then((mod) => {
      if (cancelled) return
      try {
        mod.setUsagePath(pathname || '')
        stop = mod.startUsageClient() || stop
      } catch { /* la app sigue aunque el medidor no arranque */ }
    }).catch(() => {})
    return () => {
      cancelled = true
      try { stop() } catch { /* ignore */ }
    }
  }, [pathname])

  return null
}

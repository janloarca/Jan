'use client'

import { useEffect } from 'react'
import { setUsageDemo, setUsageOptOut, setUsageOverlay } from '@/lib/usageClient'
import { writeOptOut } from '@/lib/usageTime'

// Marca un overlay (modal, tour, chat) como la función activa mientras
// está montado. Al desmontar, el tiempo vuelve a la sección visible.
export function useUsageOverlay(featureId, active = true) {
  useEffect(() => {
    if (!active || !featureId) return undefined
    setUsageOverlay(featureId)
    return () => setUsageOverlay(null)
  }, [featureId, active])
}

export function useUsageSession({ demo = false, optOut = false } = {}) {
  useEffect(() => {
    setUsageDemo(demo)
  }, [demo])

  useEffect(() => {
    writeOptOut(!!optOut)
    setUsageOptOut(!!optOut)
  }, [optOut])
}

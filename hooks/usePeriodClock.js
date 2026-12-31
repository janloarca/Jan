'use client'

import { useEffect, useState } from 'react'
import { currentPeriod } from '@/lib/friendsPeriod'

// El día del período en curso, según la función compartida (lib/friendsPeriod).
//
// Los memos de rendimiento leen el reloj al calcularse, pero ninguna de sus
// dependencias cambia solo porque cambió el día: una pestaña abierta al cruzar
// el cambio de año (o de mes) seguía mostrando el período anterior. Este valor
// cambia cuando cambia el día, y también al volver a la pestaña, así que
// ponerlo en las dependencias obliga a recalcular.
const CHECK_MS = 30 * 1000
const clockChecks = new Set()

// El servidor rechazó una publicación de otro período: no se espera a la
// próxima revisión de 30 s para recalcular.
export function refreshPeriodClock() {
  for (const check of clockChecks) check()
}

export default function usePeriodClock() {
  const [dayKey, setDayKey] = useState(() => currentPeriod().dayKey)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const check = () => {
      const k = currentPeriod().dayKey
      setDayKey((prev) => (prev === k ? prev : k))
    }
    clockChecks.add(check)
    const id = setInterval(check, CHECK_MS)
    const onVisible = () => { if (document.visibilityState !== 'hidden') check() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    check()
    return () => {
      clockChecks.delete(check)
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
    }
  }, [])
  return dayKey
}

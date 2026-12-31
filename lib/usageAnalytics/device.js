// Teléfono vs escritorio. No se guarda el user-agent ni el ancho: solo la
// clase, que es lo que el reporte semanal necesita comparar.
export function detectUsageDevice(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return 'desktop'
  try {
    const coarse = typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches
    const narrow = Number(win.innerWidth) > 0 && win.innerWidth < 768
    if (coarse || narrow) return 'phone'
  } catch {
    // matchMedia puede faltar en un entorno de prueba.
  }
  return 'desktop'
}

// Bus mínimo para que un componente de Flujo registre una acción sin
// conocer Firestore ni el hook. Si nadie está escuchando (otra pantalla,
// un test, un fallo de arranque), la llamada no hace nada.

let sink = null

export function setUsageActionSink(fn) {
  sink = typeof fn === 'function' ? fn : null
}

export function trackUsageAction(action) {
  if (!sink || typeof action !== 'string') return
  try {
    sink(action)
  } catch {
    // La analítica nunca puede tumbar un guardado ni un clic.
  }
}

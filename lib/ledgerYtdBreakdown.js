// 22 dic 2026 (aprobado por el usuario). Fila del desglose del YTD para una
// cuenta de broker CONCILIADA (settings.ledgerAccounts).
//
// El desglose medía cada cuenta con Dietz modificado (valor de hoy − arranque −
// movimientos), y para una cuenta conciliada eso no es lo que muestra su propia
// gráfica: la gráfica usa el TWR del broker (lib/ledgerSeries.js). Acá la fila
// de esa cuenta pasa a mostrar el MISMO TWR de AÑO que su gráfica conciliada y
// la ganancia en $ de esa misma vista (cambio de valor menos los flujos del
// ledger). Las demás cuentas no cambian.
//
// Como la fila ya no es una parte del reparto Dietz del encabezado, la
// diferencia entre el YTD del encabezado y la suma de las filas de cuentas va a
// la fila «Sin atribuir» (la misma `__unexplained__` que ya existe), de modo
// que filas + «Sin atribuir» = YTD del encabezado. El encabezado no cambia.

import { buildReconciledView } from './ledgerSeries'

export const UNEXPLAINED_KEY = '__unexplained__'

// TWR y ganancia de AÑO de una cuenta conciliada, con el mismo cálculo que la
// gráfica filtrada a esa cuenta. `nav`, `flows`, `daily` y `endValue` en la
// misma moneda. Devuelve { pct, gain, priceTail } o null.
export function reconciledAccountYtd({ nav, flows = [], daily = [], today, endValue = null, now = null, period = 'YTD', custom = null } = {}) {
  const view = buildReconciledView({
    nav, flows, daily, period, custom, today, endValue, now,
  })
  if (!view || !view.twr || !Number.isFinite(view.twr.pct)) return null
  return {
    pct: view.twr.pct,
    gain: Number.isFinite(view.gain) ? view.gain : null,
    priceTail: view.twr.live?.src === 'prices',
  }
}

// `reconciledByKey`: { [claveDeCuenta]: { pct, gain } }.
// Devuelve el breakdown con esas filas reemplazadas y «Sin atribuir» recalculado.
// Sin cuentas conciliadas en el desglose devuelve el MISMO objeto.
export function applyReconciledRowsToBreakdown(breakdown, reconciledByKey, headlineGain) {
  if (!breakdown || !Array.isArray(breakdown.groups)) return breakdown
  if (!reconciledByKey || Object.keys(reconciledByKey).length === 0) return breakdown
  if (headlineGain == null || !Number.isFinite(headlineGain)) return breakdown
  let changed = false
  const accounts = breakdown.groups
    .filter((g) => g && !g.isUnexplained)
    .map((g) => {
      const rec = g.key != null ? reconciledByKey[g.key] : null
      if (!rec || !Number.isFinite(rec.pct)) return g
      changed = true
      return {
        ...g,
        ret: rec.pct,
        gain: Number.isFinite(rec.gain) ? rec.gain : g.gain,
        reconciledTwr: true,
      }
    })
  if (!changed) return breakdown
  const attributed = accounts.reduce((s, g) => s + (Number.isFinite(g.gain) ? g.gain : 0), 0)
  const unexplained = headlineGain - attributed
  const groups = accounts.slice().sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain))
  // Visible cuando el residuo ya se ve en dólares. Por debajo de un dólar es
  // redondeo, y una fila «Sin atribuir −$0.00» no explica nada.
  if (Math.abs(unexplained) >= 1) {
    groups.push({ key: UNEXPLAINED_KEY, name: null, isUnexplained: true, gain: unexplained, ret: null })
  }
  return { ...breakdown, groups, totalGain: headlineGain, unexplained }
}

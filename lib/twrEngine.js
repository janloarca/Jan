// Motor compartido de rendimiento TWR (Time-Weighted Return) para todo Chispu.
//
// Autorización explícita del usuario (27 dic 2026): todos los porcentajes de
// rendimiento del mismo período deben usar TWR, igual que IBKR, y salir de una
// sola lógica compartida para que Patrimonio, Gráficas, Desglose YTD, Hoja,
// Amigos, Mundo, Asignación por Institución y Benchmark nunca se contradigan.
//
// Convenciones:
//   - Cuentas conciliadas (settings.ledgerAccounts, p. ej. IBKR): encadenan
//     los retornos mensuales del broker + tramo vivo por precios vía
//     lib/ledgerSeries.js (buildReconciledView). Ancla YTD = cierre del 31 dic.
//   - Portafolio completo y cuentas no conciliadas: encadenan sub-períodos
//     sobre los puntos de valuación (snapshots o serie de la gráfica),
//     neteando los flujos de cada tramo con Modified Dietz por sub-período
//     (estándar GIPS). Con solo 2 puntos (ancla + hoy) coincide con Dietz.
//   - Ancla YTD del portafolio = 2 de enero (ytdStartTs / ytdStartValue).
//   - Comisiones de entrada (entryFeeAddbacks) se devuelven al numerador para
//     no contar una comisión de compra como pérdida de mercado.

import {
  computeModifiedDietz,
  entryFeeAddbacks,
  isMarketPriced,
  isExcludedFromNetWorth,
} from '../components/dashboard/utils.js'
import { filterValueSpikes } from '../components/dashboard/analytics.js'
import { buildReconciledView } from './ledgerSeries.js'
import { lastStoredClose } from './ledgerTailHoldings.js'
import { isLedgerFlow } from './ledgerFlows.js'
import { correctLedgerAnchor } from './ledgerAnchorYtd.js'
import { calendarToday } from './calendarClock.js'

const DAY_MS = 86400000

// El punto diario está a medianoche UTC. entryFeeAddbacks lee la compra como
// medianoche local, que al oeste de UTC cae después de ese punto, y la
// comisión no se devuelve. El cierre de ese día, para la comisión, es el
// final del mismo día UTC. No se mueve ningún punto de la serie: el filtro
// de picos y el valor vivo siguen midiendo los mismos tramos.
function feeCloseTs(ts) {
  return ts % DAY_MS === 0 ? ts + DAY_MS - 1 : ts
}
const FLOW_TYPES = new Set(['DEPOSIT', 'WITHDRAWAL'])

function txTimestamp(tx) {
  if (!tx) return NaN
  if (typeof tx.ts === 'number' && Number.isFinite(tx.ts)) return tx.ts
  if (!tx.date) return NaN
  const d = String(tx.date)
  // Fechas YYYY-MM-DD se evalúan al final del día UTC para coincidir con
  // computeModifiedDietz y flowsAfterAnchor (un flujo del día de `curr` entra
  // en el tramo `(prev, curr]`).
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return Date.parse(`${d}T12:00:00Z`)
  return new Date(d).getTime()
}

function isFlowTx(tx) {
  if (!tx) return false
  return FLOW_TYPES.has(String(tx.type || '').toUpperCase())
}

// Encadena sub-períodos sobre `points` ([{ ts, value }]) neteando flujos en
// cada tramo. Devuelve { pct, subPeriods } o null si no hay al menos 2 puntos.
export function computeChainedTWR({
  points,
  transactions = [],
  convert = null,
  baseCurrency = 'USD',
  items = null,
  costBaseOverride = null,
  feeAddbackTotal = 0,
} = {}) {
  if (!Array.isArray(points) || points.length < 2) return null

  // Ordenar y deduplicar por timestamp (conservando el último valor del mismo ts)
  const clean = []
  const sorted = points
    .filter((p) => p && Number.isFinite(Number(p.ts)) && Number.isFinite(Number(p.value)) && Number(p.value) > 0)
    .map((p) => ({ ts: Number(p.ts), value: Number(p.value) }))
    .sort((a, b) => a.ts - b.ts)

  for (const p of sorted) {
    if (clean.length > 0 && clean[clean.length - 1].ts === p.ts) {
      clean[clean.length - 1] = p
    } else {
      clean.push(p)
    }
  }
  if (clean.length < 2) return null

  const midnightByDay = new Set(clean.slice(1).filter((p) => p.ts % DAY_MS === 0).map((p) => p.ts))
  const lastTs = clean[clean.length - 1].ts
  const flowTxs = (transactions || []).filter(isFlowTx).map((tx) => {
    let ts = txTimestamp(tx)
    const hasExplicitTs = typeof tx.ts === 'number' && Number.isFinite(tx.ts)
    const dateOnly = !hasExplicitTs && /^\d{4}-\d{2}-\d{2}$/.test(String(tx.date || ''))
    if (dateOnly && Number.isFinite(ts)) {
      const dayStart = ts - DAY_MS / 2
      // La gráfica y los años cerrados fechan sus snapshots diarios a las
      // 00:00 UTC: ese snapshot ya contiene los flujos de su propio día.
      if (midnightByDay.has(dayStart)) {
        ts = dayStart
      } else if (ts > lastTs && dayStart <= lastTs && dayStart > clean[0].ts) {
        // Valor en vivo de hoy antes de las 12:00 UTC (6 a. m. en Guatemala):
        // el flujo de hoy ya está en el valor final, así que se netea.
        ts = lastTs
      }
    }
    return { tx, ts }
  }).filter((x) => Number.isFinite(x.ts))

  // Caso 2 puntos (ancla + valor final): 1 solo sub-período.
  if (clean.length === 2) {
    const [p0, p1] = clean
    const subFlows = flowTxs.filter((x) => x.ts > p0.ts && x.ts <= p1.ts).map((x) => x.tx)
    const { pct, abs, weightedCapital } = computeModifiedDietz({
      startValue: p0.value,
      endValue: p1.value,
      startTs: p0.ts,
      endTs: p1.ts,
      transactions: subFlows,
      convert,
      baseCurrency,
    })
    let feeAddback = Number(feeAddbackTotal) || 0
    if (feeAddback === 0 && items && subFlows.length > 0) {
      feeAddback = [...entryFeeAddbacks(items, subFlows, {
        fromTs: p0.ts, toTs: feeCloseTs(p1.ts), convert, baseCurrency,
      }).values()].reduce((s, v) => s + v, 0)
    }
    const adjAbs = abs + feeAddback
    let effPct = pct
    if (costBaseOverride > 0 && p0.value > 0) {
      effPct = (adjAbs / costBaseOverride) * 100
    } else if (feeAddback > 0 && Number.isFinite(weightedCapital) && Math.abs(weightedCapital) > 0.01) {
      const p = (adjAbs / weightedCapital) * 100
      if (Number.isFinite(p)) effPct = p
    }
    return Number.isFinite(effPct) ? { pct: effPct, subPeriods: 1 } : null
  }

  // Caso multi-punto: encadenar (1 + r_i) por cada sub-período.
  let growth = 1
  let subPeriods = 0
  for (let i = 1; i < clean.length; i++) {
    const prev = clean[i - 1]
    const curr = clean[i]
    if (!(prev.value > 0) || !(curr.value > 0) || curr.ts <= prev.ts) continue

    const subFlows = flowTxs.filter((x) => x.ts > prev.ts && x.ts <= curr.ts).map((x) => x.tx)
    let r
    if (subFlows.length > 0) {
      const { pct, abs, weightedCapital } = computeModifiedDietz({
        startValue: prev.value,
        endValue: curr.value,
        startTs: prev.ts,
        endTs: curr.ts,
        transactions: subFlows,
        convert,
        baseCurrency,
      })
      let effPct = pct
      if (items) {
        const subFee = [...entryFeeAddbacks(items, subFlows, {
          fromTs: prev.ts, toTs: feeCloseTs(curr.ts), convert, baseCurrency,
        }).values()].reduce((s, v) => s + v, 0)
        if (subFee > 0 && Number.isFinite(weightedCapital) && Math.abs(weightedCapital) > 0.01) {
          const p = ((abs + subFee) / weightedCapital) * 100
          if (Number.isFinite(p)) effPct = p
        }
      }
      r = effPct / 100
    } else {
      r = (curr.value - prev.value) / prev.value
    }

    if (!Number.isFinite(r) || (1 + r) <= 0) continue
    // Descarta picos corruptos de 1-3 días (>= 100% en un solo salto)
    if ((curr.ts - prev.ts) <= 3 * DAY_MS && Math.abs(r) >= 1) continue

    growth *= (1 + r)
    subPeriods += 1
  }

  if (subPeriods === 0) return null
  let finalPct = (growth - 1) * 100
  if (costBaseOverride > clean[0].value && clean[0].value > 0 && flowTxs.length === 0) {
    finalPct = ((growth - 1) * clean[0].value / costBaseOverride) * 100
  }
  return Number.isFinite(finalPct) ? { pct: finalPct, subPeriods } : null
}

// Construye la espina de puntos [{ ts, value }] desde el ancla hasta hoy
// pasando por los snapshots intermedios limpios (sin picos ni docs calibrados).
export function buildWindowSpine({
  snapshots = [],
  startTs,
  startValue,
  endTs,
  endValue,
  convertSnapshot = null,
  ledgerAccounts = null,
} = {}) {
  if (!Number.isFinite(startTs) || !(startValue > 0) || !Number.isFinite(endTs) || !(endValue > 0) || endTs <= startTs) {
    return []
  }
  const endDate = new Date(endTs).toISOString().slice(0, 10)
  const lastCloseByKey = {}
  if (ledgerAccounts && typeof ledgerAccounts === 'object') {
    for (const [k, la] of Object.entries(ledgerAccounts)) {
      if (la && Array.isArray(la.nav) && la.nav.length > 0) {
        const close = lastStoredClose(la.nav, endDate)
        if (close) lastCloseByKey[k] = close
      }
    }
  }
  const hasLedgerAccounts = Object.keys(lastCloseByKey).length > 0

  const mid = []
  const halfDay = 12 * 3600000
  for (const s of (snapshots || [])) {
    if (!s || !s.date || s._calibrated || s._account) continue
    const snapDate = String(s.date).slice(0, 10)
    const ts = Date.parse(`${snapDate}T12:00:00Z`)
    if (!Number.isFinite(ts) || ts <= startTs + halfDay || ts >= endTs - halfDay) continue
    let doc = s
    if (hasLedgerAccounts && doc._source === 'backfill' && !doc._transactional && doc._accountsUSD && typeof doc._accountsUSD === 'object') {
      // Un backfill no transaccional posterior al último cierre del broker no
      // tiene NAV real que lo calibre; incluirlo crearía un salto artificial en
      // la costura entre el último NAV y el backfill crudo. Los snapshots reales
      // (_source !== 'backfill') sí se conservan.
      let pastClose = false
      for (const [k, close] of Object.entries(lastCloseByKey)) {
        if (Object.prototype.hasOwnProperty.call(doc._accountsUSD, k) && snapDate > close) {
          pastClose = true
          break
        }
      }
      if (pastClose) continue
      const fixed = correctLedgerAnchor(doc, ledgerAccounts)
      if (fixed.changed) doc = fixed.doc
    }
    const raw = doc.totalActivosUSD ?? doc.netWorthUSD
    const val = convertSnapshot ? convertSnapshot(raw) : Number(raw)
    if (Number.isFinite(val) && val > 0) mid.push({ ts, value: val })
  }
  mid.sort((a, b) => a.ts - b.ts)
  const rawSpine = [{ ts: startTs, value: startValue }, ...mid, { ts: endTs, value: endValue }]
  const filtered = rawSpine.length >= 4 ? filterValueSpikes(rawSpine) : rawSpine
  // Garantiza que el primer y último punto siempre sean exactamente el ancla y hoy.
  if (filtered.length >= 2) {
    filtered[0] = { ts: startTs, value: startValue }
    filtered[filtered.length - 1] = { ts: endTs, value: endValue }
  }
  return filtered
}

// TWR de una ventana del portafolio (YTD, MTD, año cerrado, etc.).
export function computePortfolioWindowTWR({
  snapshots = [],
  startTs,
  startValue,
  endTs,
  endValue,
  transactions = [],
  items = null,
  convert = null,
  baseCurrency = 'USD',
  convertSnapshot = null,
  feeAddbackTotal = 0,
  costBaseOverride = null,
  ledgerAccounts = null,
} = {}) {
  const points = buildWindowSpine({ snapshots, startTs, startValue, endTs, endValue, convertSnapshot, ledgerAccounts })
  if (points.length < 2) return null
  return computeChainedTWR({
    points,
    transactions,
    convert,
    baseCurrency,
    items,
    costBaseOverride,
    feeAddbackTotal: points.length === 2 ? feeAddbackTotal : 0,
  })
}

// TWR sobre una serie ya construida (p. ej. chartData de PortfolioGrowthChart).
export function computeSeriesTWR({
  series = [],
  transactions = [],
  items = null,
  convert = null,
  baseCurrency = 'USD',
  feeAddbackTotal = 0,
} = {}) {
  if (!Array.isArray(series) || series.length < 2) return null
  const points = series
    .map((p) => ({ ts: p.ts, value: p.value ?? p.total }))
    .filter((p) => Number.isFinite(p.ts) && Number.isFinite(p.value) && p.value > 0)
  return computeChainedTWR({
    points,
    transactions,
    convert,
    baseCurrency,
    items,
    feeAddbackTotal,
  })
}

// TWR de una cuenta conciliada (p. ej. IBKR) para cualquier período.
export function computeReconciledAccountTWR({
  ledgerAccount,
  ledgerKey,
  transactions = [],
  daily = [],
  period = 'YTD',
  custom = null,
  today,
  endValue = null,
  now = null,
  convert = null,
  baseCurrency = 'USD',
} = {}) {
  if (!ledgerAccount || !Array.isArray(ledgerAccount.nav) || ledgerAccount.nav.length === 0) return null
  const bc = baseCurrency || 'USD'
  const toBase = (usd) => (convert ? convert(usd, 'USD', bc) : usd)
  const nav = ledgerAccount.nav
    .filter((p) => p && p.d && Number(p.v) > 0)
    .map((p) => ({ d: p.d, v: toBase(Number(p.v)), r: p.r, ...(p.f === 'd' ? { f: 'd' } : {}) }))
  const flows = (transactions || [])
    .filter((tx) => isLedgerFlow(tx) && String(tx._ledgerAccount) === String(ledgerKey) && tx.date)
    .map((tx) => {
      const raw = Math.abs(Number(tx.totalAmount ?? tx.amount ?? 0)) || 0
      const amount = convert ? convert(raw, tx.currency || 'USD', bc) : raw
      return {
        date: String(tx.date).slice(0, 10),
        amount: String(tx.type || '').toUpperCase() === 'WITHDRAWAL' ? -amount : amount,
      }
    })
  const view = buildReconciledView({
    nav,
    flows,
    daily,
    period,
    custom,
    today: today || calendarToday(),
    endValue,
    now: now ?? Date.now(),
  })
  if (!view || !view.twr || !Number.isFinite(view.twr.pct)) return null
  return {
    view,
    pct: view.twr.pct,
    gain: Number.isFinite(view.gain) ? view.gain : null,
    priceTail: view.twr.live?.src === 'prices',
  }
}

// Guardia anti-flash durante carga de una cuenta conciliada (p. ej. IBKR):
// mientras no han llegado los precios diarios (`daily`) del tramo vivo
// posterior al último cierre guardado, `buildReconciledView` caería en el
// fallback de `endValue` contra último cierre (que puede mostrar un % erróneo
// como +11.61% durante 1-2s antes de aterrizar en el TWR real).
export function isLedgerTailPending({
  ledgerAccount,
  loading = false,
  shapeFor = null,
  shownInst = null,
  scopedItems = [],
  today = null,
} = {}) {
  if (!ledgerAccount || !Array.isArray(ledgerAccount.nav) || ledgerAccount.nav.length === 0) return false
  const t = today || calendarToday()
  const closeDate = lastStoredClose(ledgerAccount.nav, t)
  if (!closeDate || closeDate >= t) return false
  const hasPriced = (scopedItems || []).some((it) => it && !it.isDebt && !isExcludedFromNetWorth(it) && isMarketPriced(it))
  if (!hasPriced) return false
  return Boolean(loading || (shownInst != null && shapeFor !== shownInst))
}

// Construye un mapa normalizado { [accountKey]: { pct, gain, source } } para
// que Desglose YTD, Asignación por Institución, Rendimiento por Institución y
// Mundo lean exactamente el mismo YTD TWR por institución.
export function buildAccountYtdTwrMap({ ytdBreakdown = null, reconciledYtdByKey = null } = {}) {
  const out = {}
  const norm = (k) => String(k || '').trim().replace(/\s+/g, ' ').toLowerCase()
  if (ytdBreakdown && Array.isArray(ytdBreakdown.groups)) {
    for (const g of ytdBreakdown.groups) {
      if (!g || g.isUnexplained) continue
      if (g.ret == null || !Number.isFinite(g.ret)) continue
      const entry = {
        pct: g.ret,
        gain: Number.isFinite(g.gain) ? g.gain : null,
        source: g.reconciledTwr ? 'reconciled_twr' : 'twr',
      }
      if (g.key) out[norm(g.key)] = entry
      if (g.name) out[norm(g.name)] = entry
    }
  }
  if (reconciledYtdByKey && typeof reconciledYtdByKey === 'object') {
    for (const [k, rec] of Object.entries(reconciledYtdByKey)) {
      if (!rec || !Number.isFinite(rec.pct)) continue
      out[norm(k)] = {
        pct: rec.pct,
        gain: Number.isFinite(rec.gain) ? rec.gain : null,
        source: 'reconciled_twr',
      }
    }
  }
  return out
}

// Rendimiento YTD FINAL de un año ya cerrado, para la fila "Rendimiento YTD"
// de la Hoja cuando se mira un año anterior (p. ej. 2026 visto en 2027).
//
// Es el MISMO camino que el YTD del encabezado (hooks/useDashboardData.js,
// memo de returnYTD), evaluado con el año cerrado y con el cierre de ese año
// como punto final en vez del valor en vivo de hoy:
//   · ancla: findYearStartAnchor (regla del 2 de enero, FASE RT) sobre la
//     misma serie aumentada (preferFullPortfolioPerDay + augmentSnapshots +
//     correctLedgerSnapshots);
//   · tardíos: lateItemsOf + lateItemsStart con lo GUARDADO
//     (persistedLateStart). Si falta algún tardío guardado no se inventa: null;
//   · corrección de ledger, calibraciones YTD, flujos después del ancla,
//     traspasos internos, base de costo all-in, addback de comisión de entrada;
//   · porcentaje: computePortfolioWindowTWR (lib/twrEngine.js), con el mismo
//     respaldo Dietz que el encabezado.
//
// SOLO LECTURA: no escribe, no recalcula y no guarda nada.
//
// Punto final: el último snapshot del año cerrado (hasta el 31 de diciembre),
// en solo-activos, igual que el encabezado mide contra totalAssets. El ts
// final es el mediodía UTC de ese día, el mismo instante en que
// buildWindowSpine fecha los snapshots diarios, así que los flujos de ese día
// entran en el último tramo igual que entraban con el valor en vivo.

import {
  augmentSnapshots, findYearStartAnchor, lateItemsOf, anchorStartTs, flowsAfterAnchor,
  combineAccountCalibrations, entryFeeAddbacks, computeModifiedDietz, accountKeyOfItem,
} from '../components/dashboard/utils'
import { preferFullPortfolioPerDay } from './snapshotSelect'
import { snapshotAssetsUSD, assetOnlyFlows, dropManualBrokerFlows, ibkrItemIds } from './assetReturns'
import { dropLedgerSupersededFlows, ledgerItemIds } from './ledgerFlows'
import { correctLedgerAnchor, correctLedgerSnapshots, dropInternalLedgerTransfers } from './ledgerAnchorYtd'
import { persistedLateStart, lateItemsStart } from './ytdAnchor'
import { computePortfolioWindowTWR } from './twrEngine'
import { computeYtdInvested } from './ytdInvested'

const REAL_SNAPSHOT_SOURCES = ['ibkr', 'ibkr_quarterly', 'daily', 'manual']

export function closedYearYtd(args = {}) {
  const d = closedYearYtdDetail(args)
  return d ? d.pct : null
}

// Arranque y ganancia del año calendario cuando el ancla ya incluye aportes
// fechados en ese mismo año. Esos aportes se sacan del arranque a su valor EN
// EL ANCLA, no a su costo. null si no hay tales aportes.
function calendarBreakdown({ year, startTs, startVal, endValue, anchorDoc, portfolioItems, transactions, snapshots, conv, baseCurrency, measuredFlows, endTs, netFlows }) {
  const txs = (transactions || []).filter((tx) => tx && tx.date)
  const day = (v) => String(v || '').slice(0, 10)
  const firstDay = year + '-01-01'
  const anchorDay = new Date(startTs).toISOString().slice(0, 10)
  if (!(anchorDay >= firstDay)) return null
  const measured = new Set((measuredFlows || []).filter((tx) => {
    const ts = tx && tx.date ? new Date(tx.date).getTime() : NaN
    return Number.isFinite(ts) && ts <= endTs
  }))

  const assets = portfolioItems.filter((it) => it && !it.isDebt && !(it.isReceivable && !it.countInNetWorth))
  const byId = new Map(portfolioItems.filter((it) => it && it.id).map((it) => [it.id, it]))
  const norm = (v) => String(v || '').trim().split(/\s+/).join(' ').toLowerCase()
  const itemOf = (tx) => {
    if (tx._linkedItemId && byId.has(tx._linkedItemId)) return byId.get(tx._linkedItemId)
    const sym = String(tx.symbol || '').toUpperCase()
    if (!sym) return null
    const matches = assets.filter((it) => String(it.symbol || '').toUpperCase() === sym)
    return matches.length === 1 ? matches[0] : null
  }
  const beganThisYear = (it) => {
    const acq = day(it.acquisitionDate)
    if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(acq)) return acq >= firstDay
    const own = txs.filter((tx) => tx._linkedItemId && tx._linkedItemId === it.id)
    return own.length > 0 && own.every((tx) => day(tx.date) >= firstDay)
  }

  const priorTx = txs.filter((tx) => day(tx.date) < firstDay
    && ['DEPOSIT', 'WITHDRAWAL', 'BUY', 'SELL', 'TRANSFER'].includes(String(tx.type || '').toUpperCase()))
  // Un snapshot anterior real prueba patrimonio previo. Uno reconstruido puede
  // extender hacia atrás posiciones compradas en enero.
  const priorObserved = (snapshots || []).some((s) => s && !s._account && day(s.date) && day(s.date) < firstDay
    && s._source !== 'backfill' && snapshotAssetsUSD(s) > 0)
  const priorBackfill = (snapshots || []).some((s) => s && day(s.date) && day(s.date) < firstDay
    && s._source === 'backfill' && snapshotAssetsUSD(s) > 0)

  const startedNew = assets.length > 0 && priorTx.length === 0 && !priorObserved && assets.every(beganThisYear)
    && !(priorBackfill && assets.some((it) => it._source === 'ibkr'))

  const investedOf = (list) => computeYtdInvested({
    transactions: list, items: portfolioItems, year,
    convert: typeof conv === 'function' ? conv : null, baseCurrency,
  })
  const includedTx = txs.filter((tx) => {
    const ty = String(tx.type || '').toUpperCase()
    const d = day(tx.date)
    if (ty !== 'DEPOSIT' && ty !== 'WITHDRAWAL') return false
    if (!(d >= firstDay && d <= year + '-12-31')) return false
    if (d <= anchorDay) return true
    if (startedNew) return true
    // El ancla ya valora una cuenta nueva abierta unos días después.
    const it = portfolioItems.find((x) => x && x.id && x.id === tx._linkedItemId)
    if (!it) return false
    const accounts = anchorDoc && anchorDoc._accountsUSD
    if (!accounts || typeof accounts !== 'object') return false
    const key = String(accountKeyOfItem(it) || '').trim().toLowerCase()
    const members = portfolioItems.filter((x) => x && !x.isDebt && String(accountKeyOfItem(x) || '').trim().toLowerCase() === key)
    if (!key || members.length === 0) return false
    // Solo la cuenta completa, y solo si todos sus miembros abrieron en los
    // primeros 15 días de enero.
    if (!members.every((x) => { const q = day(x.acquisitionDate); return q >= firstDay && q <= year + '-01-16' })) return false
    const firstAcq = members.map((x) => day(x.acquisitionDate)).sort()[0]
    if (d !== firstAcq) return false
    return Object.entries(accounts).some(([k, v]) => String(k).trim().toLowerCase() === key && Number(v) > 0)
  })
  const included = investedOf(includedTx)
  const annual = investedOf(txs)
  if (!included.hasActivity && !(startedNew && annual.hasActivity)) return null

  let displayStart
  if (startedNew) {
    displayStart = 0
  } else {
    const toBase = (usd) => (typeof conv === 'function' ? conv(usd, 'USD', baseCurrency) : usd)
    const readAccounts = (doc) => {
      const out = new Map()
      const m = doc && doc._accountsUSD
      if (m && typeof m === 'object') {
        for (const [k, v] of Object.entries(m)) {
          if (v != null && Number.isFinite(Number(v))) out.set(norm(k), (out.get(norm(k)) || 0) + Number(v))
        }
      }
      return out
    }
    const accounts = readAccounts(anchorDoc)
    const prev = (snapshots || []).find((s) => s && !s._account && !s._calibrated
      && day(s.date) === (year - 1) + '-12-31' && snapshotAssetsUSD(s) > 0) || null
    const previous = readAccounts(prev)

    const groups = new Map()
    const unknown = []
    for (const tx of includedTx) {
      const it = itemOf(tx)
      const key = it ? norm(accountKeyOfItem(it)) : ''
      if (!key) { unknown.push(tx); continue }
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(tx)
    }
    let correction = 0
    let changed = false
    for (const [key, list] of groups) {
      const members = assets.filter((it) => norm(accountKeyOfItem(it)) === key)
      const atAnchor = accounts.has(key) ? toBase(accounts.get(key)) : null
      const before = previous.has(key) ? previous.get(key) : null
      const priorAccount = priorTx.some((tx) => {
        const it = itemOf(tx)
        return !!it && norm(accountKeyOfItem(it)) === key
      })
      if (atAnchor != null && atAnchor > 0 && members.length > 0 && members.every(beganThisYear)
          && !priorAccount && !(before > 0)) {
        // Cuenta nueva: quitar su valor EN EL ANCLA, en vez del costo.
        const alreadyRemoved = investedOf(list.filter((tx) => !measured.has(tx))).invested
        correction += atAnchor - alreadyRemoved
        changed = true
      }
    }
    if (!changed) return null
    displayStart = startVal - (annual.invested - netFlows) - correction
  }
  if (!Number.isFinite(displayStart)) return null
  if (Math.abs(displayStart) < 0.005) displayStart = 0
  return { startValue: displayStart, invested: annual.invested, gainAbs: endValue - displayStart - annual.invested }
}

// Mismo cálculo, con el arranque, el cierre y los aportes netos DESPUÉS del
// ancla, para que «Por año» de Patrimonio muestre el mismo % que la Hoja y un
// desglose que cuadre: inicio + aportes netos + ganancia = cierre.
export function closedYearYtdDetail({
  year,
  snapshots: snapshotsIn = [],
  accountCalibrations = [],
  items = [],
  transactions = [],
  settings = null,
  convert = null,
  baseCurrency = 'USD',
} = {}) {
  if (!Number.isInteger(year)) return null
  const conv = typeof convert === 'function' ? convert : (v) => v
  const convertSnapshot = (val) => conv(val, 'USD', baseCurrency)
  const toUSD = (v) => conv(v, baseCurrency, 'USD')
  const toBase = (v) => (baseCurrency !== 'USD' ? conv(v, 'USD', baseCurrency) : v)
  const portfolioItems = items || []
  const yearEnd = `${year}-12-31`
  const yearStartTs = Date.UTC(year, 0, 1)

  // `snapshots` es la lista que ya recibe la Hoja (sin calibraciones por
  // cuenta); `accountCalibrations` llega aparte desde el hook, ya sin las
  // contradichas, igual que la lee el memo del encabezado.
  const snapshots = (snapshotsIn || []).filter((s) => s && !s._account && !(s.date && s.date > yearEnd))
  const accountCalibrationsList = accountCalibrations || []

  const augmentedSnapshots = correctLedgerSnapshots(
    augmentSnapshots(preferFullPortfolioPerDay(snapshots), portfolioItems, conv),
    settings?.ledgerAccounts
  )

  const debtIds = new Set(portfolioItems.filter((it) => it?.isDebt && it.id).map((it) => it.id))
  const ibkrIds = ibkrItemIds(portfolioItems)
  const ledgerIds = ledgerItemIds(portfolioItems)
  const assetTransactions = dropLedgerSupersededFlows(dropManualBrokerFlows(assetOnlyFlows(transactions, debtIds), ibkrIds), ledgerIds)
  const dietzTransactions = (transactions || []).filter((tx) => tx && tx._source !== 'ibkr' && tx._source !== 'inferred_flow')
  const assetDietzTransactions = dropLedgerSupersededFlows(dropManualBrokerFlows(assetOnlyFlows(dietzTransactions, debtIds), ibkrIds), ledgerIds)

  const todayStr = yearEnd
  const inWindow = (c) => {
    const date = String(c?.date || '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
    const ts = Date.parse(`${date}T00:00:00Z`)
    if (!Number.isFinite(ts) || Math.abs(ts - yearStartTs) > 15 * 86400000) return false
    const y = Number(date.slice(0, 4))
    const m = Number(date.slice(5, 7))
    return (y === year && m === 1) || (y === year - 1 && m === 12)
  }
  const ytdCals = accountCalibrationsList.filter((c) => c._calibrationKind === 'ytd' && c.date <= todayStr && inWindow(c))

  let anchorDoc = null
  let startVal = null
  let flowAware = false
  let anchorUSD = null
  let startTs = yearStartTs

  if (augmentedSnapshots.length >= 2) {
    let bestSnap = findYearStartAnchor(augmentedSnapshots, year)
    const late = bestSnap ? lateItemsOf(bestSnap, portfolioItems) : []
    let lateAdd = 0
    if (late.length > 0) {
      const persisted = persistedLateStart(settings, bestSnap.date, toBase)
      const add = lateItemsStart({ lateItems: late, startByKey: persisted, keyOf: accountKeyOfItem })
      // Sin reconstrucción en vivo guardada para cada tardío no hay arranque
      // confiable: no se muestra un número distinto al del encabezado.
      if (!add) return null
      lateAdd = add.total
    }
    if (bestSnap && settings?.ledgerAccounts) {
      const fixed = correctLedgerAnchor(bestSnap, settings.ledgerAccounts)
      if (fixed.changed) bestSnap = fixed.doc
    }
    if (bestSnap) {
      anchorDoc = bestSnap
      anchorUSD = snapshotAssetsUSD(bestSnap)
      startVal = convertSnapshot(anchorUSD) + lateAdd
      if (lateAdd) anchorUSD += toUSD(lateAdd)
      flowAware = REAL_SNAPSHOT_SOURCES.includes(bestSnap._source) || !!bestSnap._transactional
      startTs = anchorStartTs(bestSnap, yearStartTs)
    }
  }
  // Sin ancla archivada el encabezado cae a la reconstrucción en vivo del
  // arranque (jan1Value), que la Hoja no tiene: no se inventa.
  if (startVal == null || startVal <= 0) return null

  if (ytdCals.length > 0) {
    const baseUSD = (anchorUSD != null && anchorUSD > 0) ? anchorUSD : (startVal > 0 ? toUSD(startVal) : null)
    const combined = combineAccountCalibrations({
      baseValueUSD: baseUSD, anchorTs: yearStartTs, calibrations: ytdCals, items: portfolioItems, convert: conv,
    })
    if (combined && isFinite(combined.startValueUSD) && combined.startValueUSD > 0) {
      startVal = convertSnapshot(combined.startValueUSD)
      flowAware = true
    }
  }

  // Punto final: último snapshot del año cerrado posterior al ancla.
  const endCandidates = augmentedSnapshots
    .filter((s) => s && s.date && !s._calibrated && !s._account && String(s.date).slice(0, 10) <= yearEnd)
    .filter((s) => snapshotAssetsUSD(s) > 0)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
  const endSnap = endCandidates[endCandidates.length - 1]
  if (!endSnap) return null
  const endDay = String(endSnap.date).slice(0, 10)
  if (endDay.slice(0, 4) !== String(year)) return null
  // COO: el YTD FINAL del año solo es el del 31 de diciembre si el último
  // snapshot del año es de ese día. Si la serie termina antes (p. ej. el 24),
  // el porcentaje sería el de ese día, no el cierre del año: en blanco.
  if (endDay !== yearEnd) return null
  const endTs = Date.parse(`${endDay}T12:00:00Z`)
  const endValue = convertSnapshot(snapshotAssetsUSD(endSnap))
  if (!(endValue > 0) || !(endTs > startTs)) return null

  let ytdFlows = flowAware ? assetTransactions : assetDietzTransactions
  const { flows, dropped } = flowsAfterAnchor(ytdFlows, startTs, conv, baseCurrency)
  ytdFlows = flows
  if (settings?.ledgerAccounts) {
    ytdFlows = dropInternalLedgerTransfers(ytdFlows, transactions, portfolioItems, { convert: conv, baseCurrency }).flows
  }
  let ytdCostBase = null
  if (dropped > startVal) ytdCostBase = dropped

  const { pct, abs, weightedCapital } = computeModifiedDietz({
    startValue: startVal, endValue, startTs, endTs, transactions: ytdFlows, convert: conv, baseCurrency,
  })
  const feeAddback = [...entryFeeAddbacks(portfolioItems, ytdFlows, {
    fromTs: startTs, toTs: endTs, convert: conv, baseCurrency,
  }).values()].reduce((s, v) => s + v, 0)
  const adjAbs = abs + feeAddback
  const twr = computePortfolioWindowTWR({
    snapshots: augmentedSnapshots,
    startTs,
    startValue: startVal,
    endTs,
    endValue,
    transactions: ytdFlows,
    items: portfolioItems,
    convert: conv,
    baseCurrency,
    convertSnapshot,
    feeAddbackTotal: feeAddback,
    costBaseOverride: ytdCostBase,
    ledgerAccounts: settings?.ledgerAccounts || null,
  })
  let effPct
  if (twr != null && isFinite(twr.pct)) effPct = twr.pct
  else if (ytdCostBase > 0 && startVal > 0) effPct = (adjAbs / ytdCostBase) * 100
  else if (feeAddback > 0 && isFinite(weightedCapital) && Math.abs(weightedCapital) > 0.01) {
    const p = (adjAbs / weightedCapital) * 100
    effPct = isFinite(p) ? p : pct
  } else effPct = pct
  if (!isFinite(effPct)) return null

  // Aportes netos posteriores al ancla y hasta el cierre. Un flujo del mismo
  // día del ancla ya está dentro del valor de arranque (flowsAfterAnchor).
  let deposits = 0
  let withdrawals = 0
  for (const tx of ytdFlows || []) {
    const ty = String(tx?.type || '').toUpperCase()
    if (ty !== 'DEPOSIT' && ty !== 'WITHDRAWAL') continue
    if (!tx.date) continue
    const ts = new Date(tx.date).getTime()
    if (!Number.isFinite(ts) || ts > endTs) continue
    const raw = Math.abs(Number(tx.totalAmount ?? tx.amount ?? 0))
    if (!Number.isFinite(raw)) continue
    const amt = conv(raw, tx.currency || 'USD', baseCurrency)
    if (ty === 'DEPOSIT') deposits += amt
    else withdrawals += amt
  }
  const netFlows = deposits - withdrawals
  const calendar = calendarBreakdown({
    year, startTs, startVal, endValue, anchorDoc, portfolioItems, transactions,
    snapshots: augmentedSnapshots, conv: convert, baseCurrency,
    measuredFlows: ytdFlows, endTs, netFlows,
  })
  return {
    ...(calendar ? { calendar } : {}),
    pct: effPct,
    startValue: startVal,
    endValue,
    startTs,
    endTs,
    deposits,
    withdrawals,
    netFlows,
    gainAbs: endValue - startVal - netFlows,
  }
}

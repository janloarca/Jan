// Serie y TWR de AÑO de UNA institución. La gráfica y el desglose del YTD
// llaman esto mismo: mismo ancla (cierre del 31 dic cuando el año arranca
// después), mismos puntos intermedios, mismo motor encadenado.
//
// El ancla sale de la parte de esa cuenta en `_accountsUSD` del snapshot de
// arranque, o del NAV del broker si la vista es solo IBKR. Nunca del total
// del portafolio.

import { findYearStartAnchor, accountKeyOfItem, BROKER_NAV_SOURCES } from '../components/dashboard/utils.js'
import { snapshotAssetsUSD } from './assetReturns.js'
import { preferFullPortfolioPerDay } from './snapshotSelect.js'
import { computeSeriesTWR } from './twrEngine.js'
import { calendarYear } from './calendarClock.js'
import { flowSettledBy } from './internalTransferFlows.js'

function normInst(s) {
  return (s || '').trim().replace(/\s+/g, ' ').toLowerCase()
}

function shownViewIsIbkr(scopedItems) {
  const list = scopedItems || []
  return list.length > 0 && list.every((it) => accountKeyOfItem(it) === 'ibkr')
}

function brokerNavsForShownInst(snapshots, scopedItems, shownInst) {
  if (!shownViewIsIbkr(scopedItems)) return []
  return (snapshots || []).filter((s) => {
    if (!s || !BROKER_NAV_SOURCES.includes(s._source)) return false
    if (!s.institution) return true
    return accountKeyOfItem(s) === 'ibkr' || normInst(s.institution) === shownInst
  })
}

export function institutionYearAnchor({ snapshots, scopedItems, shownInst, year, convert, baseCurrency }) {
  const bc = baseCurrency || 'USD'
  const toBase = (usd) => (convert ? convert(usd, 'USD', bc) : usd)
  if (shownViewIsIbkr(scopedItems)) {
    const snap = findYearStartAnchor(brokerNavsForShownInst(snapshots, scopedItems, shownInst), year)
    if (snap?.date) {
      const val = snap._source === 'manual' && snap._rawValue != null && snap._rawCurrency === bc
        ? snap._rawValue
        : toBase(snapshotAssetsUSD(snap))
      if (val > 0) return { ts: new Date(snap.date).getTime(), value: val }
    }
  }
  const keys = new Set((scopedItems || []).map((it) => accountKeyOfItem(it)).filter(Boolean))
  const full = findYearStartAnchor(preferFullPortfolioPerDay(snapshots), year)
  const accounts = full && full._accountsUSD
  if (!full?.date || !accounts || typeof accounts !== 'object') return null
  let sum = 0
  let hit = false
  for (const k of keys) {
    if (accounts[k] != null && Number(accounts[k]) > 0) {
      sum += Number(accounts[k])
      hit = true
    }
  }
  if (!hit && accounts[shownInst] != null && Number(accounts[shownInst]) > 0) {
    sum = Number(accounts[shownInst])
    hit = true
  }
  if (!hit) return null
  return { ts: new Date(full.date).getTime(), value: toBase(sum) }
}

// Serie FINAL de AÑO de una institución, la misma que mide la gráfica:
// puntos desde el 1 de enero, ancla del cierre anterior, valor vivo de hoy,
// y picos descartados. `points` ya vienen en moneda base.
export function finalizeInstitutionYearSeries({
  points,
  snapshots,
  scopedItems,
  shownInst,
  currentTotal,
  now = Date.now(),
  convert = null,
  baseCurrency = 'USD',
} = {}) {
  const year = calendarYear(new Date(now))
  const yearStart = Date.UTC(year, 0, 1)
  let pts = (points || [])
    .filter((p) => p && Number.isFinite(Number(p.ts)) && Number(p.value) > 0 && Number(p.ts) >= yearStart)
    .map((p) => ({ ts: Number(p.ts), value: Number(p.value), date: new Date(Number(p.ts)) }))
    .sort((a, b) => a.ts - b.ts)

  if (pts.length > 0 && pts[0].ts > yearStart + 86400000) {
    const scopedAnchor = institutionYearAnchor({
      snapshots, scopedItems, shownInst, year, convert, baseCurrency,
    })
    const anchorVal = scopedAnchor ? scopedAnchor.value : null
    const anchorTs = scopedAnchor ? scopedAnchor.ts : null
    const startTs = anchorVal > 0 && anchorTs != null && anchorTs >= yearStart && anchorTs <= pts[0].ts ? anchorTs : yearStart
    pts.unshift({ ts: startTs, date: new Date(startTs), value: anchorVal > 0 ? anchorVal : pts[0].value })
  }

  const scopedAnchor = institutionYearAnchor({
    snapshots, scopedItems, shownInst, year, convert, baseCurrency,
  })
  if (scopedAnchor && scopedAnchor.value > 0 && scopedAnchor.ts < now
    && (pts.length === 0 || pts[0].ts > scopedAnchor.ts + 3600000)) {
    pts.unshift({ ts: scopedAnchor.ts, date: new Date(scopedAnchor.ts), value: scopedAnchor.value })
  }

  if (currentTotal > 0) {
    const last = pts[pts.length - 1]
    const today = Math.floor(now / 86400000)
    while (pts.length > 2 && Math.floor(pts[pts.length - 2].ts / 86400000) === today
      && Math.floor(pts[pts.length - 1].ts / 86400000) === today) {
      pts.splice(pts.length - 2, 1)
    }
    const sameDay = last && pts.length > 1 && Math.floor(last.ts / 86400000) === Math.floor(now / 86400000)
    if (last && !sameDay && Math.abs(last.ts - now) > 60000) {
      pts.push({ ts: now, date: new Date(now), value: currentTotal })
    } else if (last) {
      pts[pts.length - 1] = { ts: now, date: new Date(now), value: currentTotal }
    } else {
      pts.push({ ts: now, date: new Date(now), value: currentTotal })
    }
  }

  return pts
}

export function institutionYearFlows(transactions, { today = null, endTs = null } = {}) {
  return (transactions || []).filter((tx) => {
    const ty = String(tx?.type || '').toUpperCase()
    if (ty !== 'DEPOSIT' && ty !== 'WITHDRAWAL') return false
    return flowSettledBy(tx, { today, endTs })
  })
}

export function institutionYearReturn({ series, flows, items, convert, baseCurrency, feeAddbackTotal = 0 } = {}) {
  const twr = computeSeriesTWR({
    series,
    transactions: flows || [],
    items,
    convert,
    baseCurrency,
    feeAddbackTotal,
  })
  if (!series || series.length < 2) return { pct: twr?.pct ?? null, abs: null, series: series || [] }
  const first = series[0].value
  const last = series[series.length - 1].value
  const net = (flows || []).reduce((sum, tx) => {
    const raw = Number(tx.totalAmount ?? tx.amount ?? 0) || 0
    const amt = convert ? convert(raw, tx.currency || 'USD', baseCurrency || 'USD') : raw
    return sum + (String(tx.type || '').toUpperCase() === 'WITHDRAWAL' ? -amt : amt)
  }, 0)
  return { pct: twr && Number.isFinite(twr.pct) ? twr.pct : null, abs: last - first - net, series }
}

// Suma, en cada punto del historial, el byKey de los ítems de la cuenta.
export function accountPointsFromHistory(historyPoints, items, accountKey, { convert = null, baseCurrency = 'USD' } = {}) {
  const ids = new Set()
  const syms = new Map()
  for (const it of items || []) {
    if (!it || accountKeyOfItem(it) !== accountKey) continue
    if (it.id) ids.add(it.id)
    if (it.symbol) syms.set(String(it.symbol).toUpperCase(), it.id || it.symbol)
  }
  const toBase = (v) => (convert ? convert(v, 'USD', baseCurrency || 'USD') : v)
  const out = []
  for (const p of historyPoints || []) {
    if (!p || !p.byKey || !Number.isFinite(Number(p.ts))) continue
    let sum = 0
    let hit = false
    for (const [k, v] of Object.entries(p.byKey)) {
      const owner = ids.has(k) ? k : syms.get(String(k).toUpperCase())
      if (!owner) continue
      const n = Number(v)
      if (!Number.isFinite(n)) continue
      sum += n
      hit = true
    }
    if (hit && sum > 0) out.push({ ts: Number(p.ts), value: toBase(sum) })
  }
  return out
}

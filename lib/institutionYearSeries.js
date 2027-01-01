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

// points: [{ ts, value }] ya en moneda base, en orden.
// anchor: { ts, value } del 31 dic / arranque, o null.
export function extendYearSeries(points, anchor, { endTs = null, endValue = null } = {}) {
  const pts = (points || [])
    .filter((p) => p && Number.isFinite(Number(p.ts)) && Number(p.value) > 0)
    .map((p) => ({ ts: Number(p.ts), value: Number(p.value) }))
    .sort((a, b) => a.ts - b.ts)
  const yearStart = Date.UTC(calendarYear(), 0, 1)
  if (anchor && anchor.value > 0 && pts.length > 0 && pts[0].ts > yearStart + 86400000) {
    const startTs = anchor.ts >= yearStart && anchor.ts <= pts[0].ts ? anchor.ts : yearStart
    pts.unshift({ ts: startTs, value: anchor.value })
  } else if (anchor && anchor.value > 0 && pts.length === 0) {
    pts.push({ ts: anchor.ts, value: anchor.value })
  }
  if (endTs != null && endValue > 0) {
    const last = pts[pts.length - 1]
    if (!last || last.ts < endTs) pts.push({ ts: endTs, value: endValue })
    else pts[pts.length - 1] = { ts: endTs, value: endValue }
  }
  return pts
}

export function institutionYearTwr({ series, flows, items, convert, baseCurrency, feeAddbackTotal = 0 } = {}) {
  return computeSeriesTWR({
    series,
    transactions: flows || [],
    items,
    convert,
    baseCurrency,
    feeAddbackTotal,
  })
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

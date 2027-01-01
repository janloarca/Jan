// 24 dic 2026 (local, sin publicar). Arranque del YTD del portafolio cuando una
// cuenta de broker está CONCILIADA por archivo (settings.ledgerAccounts) y no
// hay snapshots del broker.
//
// El backfill solo COMPONE un día con el NAV real del broker si existen
// snapshots con fuente de broker (lib/snapshotBackfill.js, buildNavByDate). Una
// cuenta conciliada por archivo guarda su NAV diario en
// settings.ledgerAccounts[clave].nav, no en snapshots. Sin snapshots del
// broker, el backfill reconstruye esa cuenta por precios, con las cantidades
// que conoce, y el doc del ancla (2 de enero) queda con una parte de broker
// que no es el NAV del broker ese día. El encabezado arranca de ese doc.
//
// Corrección: si el doc del ancla es un backfill NO compuesto (_transactional
// falso) y trae el reparto por cuenta, la parte de cada cuenta conciliada se
// cambia por el NAV del broker en la fecha del ancla (o el último cierre
// anterior, hasta 4 días, la misma regla de arrastre del backfill). El total
// del ancla se mueve por la misma diferencia, así el reparto sigue sumando el
// ancla. No se escribe nada: solo se corrige la copia que lee el YTD.
// Si el doc ya está compuesto, es una observación, o no hay NAV cercano, se
// devuelve el mismo doc.

const DAY = 86400000
const day = (v) => (v == null || v === '' ? null : String(v).slice(0, 10))

// Misma tolerancia que el encabezado usa para reconocer un depósito del
// ledger como la suma de los traspasos de ese día (tipo de cambio y redondeo).
export const LEDGER_TRANSFER_TOLERANCE = 0.03

export function ledgerAmountMatchesTransfers(ledgerAmount, transferSum, tolerance = LEDGER_TRANSFER_TOLERANCE) {
  const amt = Math.abs(Number(ledgerAmount))
  const sum = Math.abs(Number(transferSum))
  if (!(amt > 0) || !(sum > 0)) return false
  return Math.abs(sum - amt) <= Math.max(amt, sum) * tolerance
}

export function ledgerNavAsOf(nav, date, maxCarryDays = 4) {
  const target = day(date)
  if (!target || !Array.isArray(nav)) return null
  let best = null
  for (const p of nav) {
    const d = day(p?.d)
    const v = Number(p?.v)
    if (!d || d > target || !(v > 0)) continue
    if (!best || d > best.d) best = { d, v }
  }
  if (!best) return null
  const gap = Date.parse(`${target}T00:00:00Z`) - Date.parse(`${best.d}T00:00:00Z`)
  return gap <= maxCarryDays * DAY ? best : null
}

export function correctLedgerAnchor(doc, ledgerAccounts, { maxCarryDays = 4 } = {}) {
  if (!doc || !ledgerAccounts || typeof ledgerAccounts !== 'object') return { doc, changed: false, detail: [] }
  if (doc._source !== 'backfill' || doc._transactional) return { doc, changed: false, detail: [] }
  const acc = doc._accountsUSD
  if (!acc || typeof acc !== 'object') return { doc, changed: false, detail: [] }
  const total = Number(doc.totalActivosUSD)
  if (!Number.isFinite(total)) return { doc, changed: false, detail: [] }
  const nextAcc = { ...acc }
  const detail = []
  let delta = 0
  for (const [key, la] of Object.entries(ledgerAccounts)) {
    if (!Object.prototype.hasOwnProperty.call(acc, key)) continue
    const stored = Number(acc[key])
    if (!Number.isFinite(stored)) continue
    const nav = ledgerNavAsOf(la?.nav, doc.date, maxCarryDays)
    if (!nav) continue
    if (Math.abs(nav.v - stored) < 0.01) continue
    nextAcc[key] = nav.v
    delta += nav.v - stored
    detail.push({ key, stored, nav: nav.v, navDate: nav.d })
  }
  if (detail.length === 0) return { doc, changed: false, detail: [] }
  const next = { ...doc, _accountsUSD: nextAcc, totalActivosUSD: total + delta }
  if (doc.netWorthUSD != null && Number.isFinite(Number(doc.netWorthUSD))) next.netWorthUSD = Number(doc.netWorthUSD) + delta
  return { doc: next, changed: true, detail }
}

// Depósitos/retiros del ledger del broker que en realidad son dinero movido
// desde (o hacia) OTRA cuenta del propio usuario: el mismo día hay un TRANSFER
// entre una cuenta propia y una posición de la cuenta conciliada, por un monto
// parecido (tolerancia relativa, por el tipo de cambio y la comisión del giro).
// El encabezado no ve el TRANSFER, pero sí el depósito del ledger, y lo resta
// como aporte externo aunque el dinero ya estaba en el portafolio.
export function dropInternalLedgerTransfers(flows, transactions, items, { convert, baseCurrency = 'USD', tolerance = 0.03, maxDayGap = 0 } = {}) {
  if (!Array.isArray(flows) || !Array.isArray(transactions) || !Array.isArray(items)) return { flows: flows || [], dropped: [] }
  const acctOf = new Map()
  const ledgerOf = new Map()
  for (const it of items) {
    if (!it || !it.id) continue
    if (it._ledgerAccount) ledgerOf.set(it.id, String(it._ledgerAccount))
  }
  const usd = (amt, cur) => {
    const v = Math.abs(Number(amt ?? 0))
    if (!Number.isFinite(v)) return NaN
    return convert ? convert(v, cur || 'USD', baseCurrency || 'USD') : v
  }
  // Traspasos internos que TOCAN una posición conciliada desde otra cuenta.
  const moves = []
  for (const tx of transactions) {
    if (!tx || String(tx.type || '').toUpperCase() !== 'TRANSFER') continue
    const a = tx._originItemId
    const b = tx._linkedItemId
    if (!a || !b) continue
    const la = ledgerOf.get(a)
    const lb = ledgerOf.get(b)
    if (!!la === !!lb) continue // ninguno o ambos conciliados
    const d = day(tx.date)
    const amt = usd(tx.totalAmount, tx.currency)
    if (!d || !(amt > 0)) continue
    moves.push({ d, amt, key: la || lb, into: !!lb, used: false })
  }
  if (moves.length === 0) return { flows, dropped: [] }
  const dropped = []
  const out = flows.filter((tx) => {
    if (!tx || tx._source !== 'account_ledger' || !tx._ledgerAccount) return true
    const ty = String(tx.type || '').toUpperCase()
    if (ty !== 'DEPOSIT' && ty !== 'WITHDRAWAL') return true
    const d = day(tx.date)
    const amt = usd(tx.totalAmount, tx.currency)
    if (!d || !(amt > 0)) return true
    const into = ty === 'DEPOSIT'
    const sameDay = moves.filter((m) => !m.used && m.key === String(tx._ledgerAccount) && m.into === into
      && Math.abs(Date.parse(`${m.d}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) <= maxDayGap * DAY)
    if (sameDay.length === 0) return true
    const sum = sameDay.reduce((s, m) => s + m.amt, 0)
    if (!ledgerAmountMatchesTransfers(amt, sum, tolerance)) return true
    sameDay.forEach((m) => { m.used = true })
    dropped.push({ date: d, amount: amt, transfers: sum, key: String(tx._ledgerAccount) })
    return false
  })
  return { flows: out, dropped }
}

// 27 dic 2026. La gráfica de crecimiento en "Todas" + AÑO arranca del MISMO
// valor que el encabezado (recibe ytdStartValue / ytdStartTs), pero armaba sus
// aportes con su propia lista de movimientos, que todavía contaba como aporte
// el depósito del ledger del broker que es un traspaso interno. Resultado: la
// gráfica restaba ese monto y su ganancia en $ quedaba por debajo del YTD del
// encabezado. TODO que empieza este año mide la misma ventana, así que usa la
// misma lista. Esta función le da a esas vistas la MISMA lista que usa el
// encabezado (dropInternalLedgerTransfers). En cualquier otra vista o rango
// devuelve la MISMA lista, sin tocarla.
export function chartFlowsForHeaderYtd(flows, transactions, items, { shownInst, period, ytdStartTs, ytdStartValue, ledgerAccounts, convert, baseCurrency = 'USD' } = {}) {
  if (!Array.isArray(flows)) return flows
  if (shownInst !== 'ALL' || (period !== 'YTD' && period !== 'ALL')) return flows
  if (!ledgerAccounts || typeof ledgerAccounts !== 'object') return flows
  // Sin el ancla del encabezado (vista escopada por portafolio/entidad) la
  // gráfica no está midiendo el YTD del encabezado: no se toca.
  if (!(Number(ytdStartValue) > 0) || ytdStartTs == null || !Number.isFinite(Number(ytdStartTs))) return flows
  return dropInternalLedgerTransfers(flows, transactions, items, { convert, baseCurrency }).flows
}

// Aplica correctLedgerAnchor a toda una serie de snapshots de portafolio
// completo. Devuelve la MISMA referencia de arreglo si ningún snapshot cambió
// (sin trabajo extra para portafolios sin cuentas conciliadas por archivo).
export function correctLedgerSnapshots(snapshots, ledgerAccounts, opts) {
  if (!Array.isArray(snapshots) || snapshots.length === 0) return snapshots || []
  if (!ledgerAccounts || typeof ledgerAccounts !== 'object' || Object.keys(ledgerAccounts).length === 0) {
    return snapshots
  }
  let anyChanged = false
  const out = snapshots.map((doc) => {
    const res = correctLedgerAnchor(doc, ledgerAccounts, opts)
    if (res.changed) { anyChanged = true; return res.doc }
    return doc
  })
  return anyChanged ? out : snapshots
}

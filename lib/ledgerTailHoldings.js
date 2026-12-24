// 24 dic 2026. Tramo VIVO de una cuenta conciliada: cantidades vigentes al
// ÚLTIMO CIERRE GUARDADO del broker, en vez de las de hoy.
//
// La forma diaria de una cuenta conciliada es «cantidad de HOY × cierre
// histórico» (reconciledShapeItems). Sirve para dibujar la curva entre anclas,
// pero si después del último cierre guardado hubo compras o ventas, esa forma
// mide el tramo con una canasta que no era la de ese cierre. Con las
// cantidades del cierre, el tramo sigue la canasta que el broker tenía ese día.
//
// Las cantidades del cierre NO se guardan por posición: se reconstruyen hacia
// atrás desde hoy con los LOTES de la cuenta:
//   cantidad al cierre = lotes comprados hasta el cierre (acquisitionDate <= cierre)
//                        que seguían abiertos después del cierre
//                        (sin closedDate, o closedDate > cierre),
//   sin contar los lotes que la propia conciliación cerró y reemplazó
//   (_ledgerSuperseded): esos duplican la posición.
// Solo se usa si los lotes VIVOS de cada posición suman su cantidad de HOY
// (misma guarda que lotsReconcile en lib/portfolioRewind.js). Si una posición
// no se rebobina hasta cero antes de su primer lote conocido, los lotes no
// cuentan su historia completa y tampoco se usan. En cualquier rechazo se
// devuelve null y el tramo se mide como antes.
//
// Límites: una compra o venta hecha editando la cantidad a mano (sin lote) no
// se ve; una posición vendida entera y BORRADA de la app después del cierre
// solo se recupera si sus lotes cerrados siguen guardados.

const up = (v) => String(v || '').trim().toUpperCase()
const num = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const day = (v) => (v == null || v === '' ? null : String(v).slice(0, 10))
const tol = (q) => Math.max(Math.abs(num(q)) * 0.02, 1e-6)

export function isCashLikeItem(it) {
  if (!it) return false
  if (/^CASH-/i.test(String(it.symbol || ''))) return true
  return /bank|cash|efectivo/i.test(String(it.type || ''))
}

function isClosed(l) {
  return !!l && (l.status === 'closed' || !!l.closedDate)
}

// ¿El lote pertenece a esta posición? Con itemId, solo a ese ítem. Sin itemId,
// por símbolo, y solo si ninguna otra posición de la cuenta tiene ese símbolo.
function lotBelongs(lot, item, peersSameSymbol) {
  if (!lot) return false
  if (lot.itemId) return !!item.id && lot.itemId === item.id
  if (!up(lot.symbol) || up(lot.symbol) !== up(item.symbol)) return false
  if (lot.institution && item.institution && String(lot.institution).trim() !== String(item.institution).trim()) return false
  return peersSameSymbol === 0
}

function heldAtClose(lot, closeDate) {
  const acq = day(lot.acquisitionDate)
  if (acq && acq > closeDate) return false
  const closed = day(lot.closedDate)
  if (isClosed(lot) && (!closed || closed <= closeDate)) return false
  return true
}

// Devuelve { holdings: [{ item, quantity }], source, changed } o null.
// `holdings` incluye TODAS las posiciones de mercado de la cuenta (también las
// vendidas enteras que siguen guardadas con cantidad 0) y, aparte, la caja.
export function holdingsAtClose({ items = [], lots = [], accountKey, closeDate } = {}) {
  if (!accountKey || !closeDate) return null
  const key = String(accountKey)
  const acctItems = (items || []).filter((it) => it && it.id && String(it._ledgerAccount || '') === key && !it.isDebt)
  if (acctItems.length === 0) return null
  const market = acctItems.filter((it) => !isCashLikeItem(it))
  const cash = acctItems.filter((it) => isCashLikeItem(it))
  if (market.length === 0) return null
  const acctIds = new Set(acctItems.map((it) => it.id))
  const acctSyms = new Set(acctItems.map((it) => up(it.symbol)).filter(Boolean))
  const institutions = new Set(acctItems.map((it) => String(it.institution || '').trim()).filter(Boolean))
  const acctLots = (lots || []).filter((l) => {
    if (!l || l._ledgerSuperseded || !(num(l.quantity) > 0)) return false
    if (l.itemId && acctIds.has(l.itemId)) return true
    if (!l.itemId && acctSyms.has(up(l.symbol))) return true
    // Posición vendida entera y borrada: su lote cerrado ya no tiene ítem.
    // Solo entra si es de la misma institución y se cerró DESPUÉS del cierre.
    return isClosed(l) && !!day(l.closedDate) && day(l.closedDate) > closeDate
      && institutions.has(String(l.institution || '').trim())
  })
  if (acctLots.length === 0) return null

  const holdings = []
  const used = new Set()
  let changed = false
  for (const it of market) {
    const peers = market.filter((o) => o.id !== it.id && up(o.symbol) === up(it.symbol)).length
    const mine = acctLots.filter((l) => lotBelongs(l, it, peers))
    mine.forEach((l) => used.add(l))
    const qtyNow = Math.max(0, num(it.quantity))
    if (mine.length === 0) {
      // Sin lotes: solo es aceptable si hoy no queda nada y no hay historia.
      if (qtyNow > tol(1)) return null
      continue
    }
    const openNow = mine.filter((l) => !isClosed(l)).reduce((s, l) => s + num(l.quantity), 0)
    if (Math.abs(openNow - qtyNow) > tol(qtyNow)) return null
    const qtyClose = mine.filter((l) => heldAtClose(l, closeDate)).reduce((s, l) => s + num(l.quantity), 0)
    if (Math.abs(qtyClose - qtyNow) > 1e-9) changed = true
    holdings.push({ item: it, quantity: qtyClose })
  }

  // Posiciones vendidas enteras y borradas: sus lotes cerrados después del
  // cierre no pertenecen a ningún ítem vivo.
  const orphan = acctLots.filter((l) => !used.has(l) && isClosed(l) && day(l.closedDate) > closeDate && heldAtClose(l, closeDate))
  const bySym = new Map()
  for (const l of orphan) {
    const s = up(l.symbol)
    if (!s) continue
    bySym.set(s, (bySym.get(s) || 0) + num(l.quantity))
  }
  for (const [sym, q] of bySym) {
    if (!(q > 0)) continue
    changed = true
    holdings.push({
      item: { id: `closed:${key}:${sym}`, symbol: sym, type: 'stock', quantity: 0, currency: 'USD' },
      quantity: q,
      synthetic: true,
    })
  }

  return { holdings, cash, source: 'lots', changed }
}

// Último cierre guardado del broker (<= `today`).
export function lastStoredClose(nav, today) {
  let last = null
  for (const p of nav || []) {
    const d = day(p?.d)
    if (!d || !(num(p?.v) > 0)) continue
    if (today && d > today) continue
    if (!last || d > last) last = d
  }
  return last
}

// Ítems de la forma del tramo vivo: cada posición de mercado con la cantidad
// que tenía al cierre, y la caja tal como está hoy (su saldo no tiene lotes).
// Una posición con cantidad 0 al cierre no entra.
export function tailShapeItems(payloadItems, holdingsResult) {
  if (!holdingsResult || !Array.isArray(holdingsResult.holdings)) return null
  const byId = new Map((payloadItems || []).map((it) => [it && it.id, it]))
  const out = []
  for (const h of holdingsResult.holdings) {
    if (!(h.quantity > 0)) continue
    const base = byId.get(h.item.id) || {
      id: h.item.id, symbol: h.item.symbol, type: h.item.type || 'stock',
      currentPrice: 0, purchasePrice: 0, currency: 'USD',
    }
    out.push({ ...base, quantity: h.quantity, _holdFlat: true })
  }
  for (const c of holdingsResult.cash || []) {
    const base = byId.get(c.id)
    if (base) out.push({ ...base, _holdFlat: true })
  }
  return out.length > 0 ? out : null
}

// Junta la forma de hoy (antes del cierre) con la forma del cierre (desde el
// cierre). El tramo vivo solo lee desde el cierre; lo anterior sigue igual.
export function spliceTailShape(daily, tailDaily, closeDate) {
  if (!closeDate || !Array.isArray(tailDaily) || tailDaily.length === 0) return daily
  const head = (daily || []).filter((p) => p && p.d < closeDate)
  const tail = tailDaily.filter((p) => p && p.d >= closeDate)
  if (tail.length === 0) return daily
  return [...head, ...tail]
}

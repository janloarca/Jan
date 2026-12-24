// 24 dic 2026. Cantidades al último cierre guardado para el tramo vivo de una
// cuenta conciliada. Datos SINTÉTICOS (repo público).
import { holdingsAtClose, tailShapeItems, spliceTailShape, lastStoredClose } from '../ledgerTailHoldings'

const items = [
  { id: 'a', symbol: 'AAA', institution: 'Broker', quantity: 6, _ledgerAccount: 'k' },
  { id: 'b', symbol: 'BBB', institution: 'Broker', quantity: 1, _ledgerAccount: 'k' },
  { id: 'c', symbol: 'CASH-USD', type: 'cash', institution: 'Broker', quantity: 10, _ledgerAccount: 'k' },
  { id: 'x', symbol: 'ZZZ', institution: 'Otro', quantity: 3 },
]
// AAA: 4 al cierre + 2 compradas después. BBB: 2 al cierre, 1 vendida después.
const lots = [
  { id: 'l1', itemId: 'a', symbol: 'AAA', quantity: 4, acquisitionDate: '2025-05-01', status: 'open' },
  { id: 'l2', itemId: 'a', symbol: 'AAA', quantity: 2, acquisitionDate: '2026-12-01', status: 'open' },
  { id: 'l3', itemId: 'b', symbol: 'BBB', quantity: 1, acquisitionDate: '2025-06-01', status: 'open' },
  { id: 'l4', itemId: 'b', symbol: 'BBB', quantity: 1, acquisitionDate: '2025-06-01', status: 'closed', closedDate: '2026-12-03' },
  // lote manual viejo cerrado y reemplazado por la conciliación: no cuenta
  { id: 'l5', itemId: 'a', symbol: 'AAA', quantity: 4, acquisitionDate: '2025-05-01', status: 'closed', closedDate: '2026-11-18', _ledgerSuperseded: true },
]

describe('holdingsAtClose', () => {
  it('rebobina compras y ventas posteriores al cierre con los lotes', () => {
    const r = holdingsAtClose({ items, lots, accountKey: 'k', closeDate: '2026-11-18' })
    expect(r).not.toBeNull()
    const q = Object.fromEntries(r.holdings.map((h) => [h.item.symbol, h.quantity]))
    expect(q.AAA).toBe(4)
    expect(q.BBB).toBe(2)
    expect(r.changed).toBe(true)
    expect(r.cash.map((c) => c.id)).toEqual(['c'])
  })
  it('recupera una posición vendida entera y borrada si su lote cerrado sigue guardado', () => {
    const r = holdingsAtClose({
      items, accountKey: 'k', closeDate: '2026-11-18',
      lots: [...lots, { id: 'l6', itemId: 'gone', symbol: 'MMM', institution: 'Broker', quantity: 3, acquisitionDate: '2025-01-01', status: 'closed', closedDate: '2026-11-25' }],
    })
    const m = r.holdings.find((h) => h.item.symbol === 'MMM')
    expect(m.quantity).toBe(3)
  })
  it('si los lotes vivos no suman la cantidad de hoy, no se usan (null)', () => {
    const bad = items.map((it) => (it.id === 'a' ? { ...it, quantity: 9 } : it))
    expect(holdingsAtClose({ items: bad, lots, accountKey: 'k', closeDate: '2026-11-18' })).toBeNull()
  })
  it('sin cambios después del cierre, changed = false', () => {
    const r = holdingsAtClose({ items, lots, accountKey: 'k', closeDate: '2026-12-10' })
    expect(r.changed).toBe(false)
  })
})

describe('tailShapeItems / spliceTailShape / lastStoredClose', () => {
  it('arma la forma con las cantidades del cierre y deja la caja', () => {
    const r = holdingsAtClose({ items, lots, accountKey: 'k', closeDate: '2026-11-18' })
    const payload = items.filter((i) => i._ledgerAccount).map((i) => ({ id: i.id, symbol: i.symbol, quantity: i.quantity, _holdFlat: true }))
    const out = tailShapeItems(payload, r)
    expect(out.find((i) => i.id === 'a').quantity).toBe(4)
    expect(out.find((i) => i.id === 'c').quantity).toBe(10)
  })
  it('empalma desde el cierre', () => {
    const daily = [{ d: '2026-11-17', v: 1 }, { d: '2026-11-18', v: 2 }, { d: '2026-11-19', v: 3 }]
    const tail = [{ d: '2026-11-18', v: 20 }, { d: '2026-11-19', v: 30 }]
    expect(spliceTailShape(daily, tail, '2026-11-18')).toEqual([{ d: '2026-11-17', v: 1 }, { d: '2026-11-18', v: 20 }, { d: '2026-11-19', v: 30 }])
  })
  it('último cierre guardado', () => {
    expect(lastStoredClose([{ d: '2026-11-17', v: 1 }, { d: '2026-11-18', v: 2 }], '2026-12-24')).toBe('2026-11-18')
  })
})

// Respaldo: los lotes vivos no cuadran con hoy porque hubo ediciones manuales
// de la cantidad. Los lotes abiertos de la conciliación son la canasta del cierre.
describe('holdingsAtClose con lotes de la conciliación', () => {
  const edited = [
    { id: 'a', symbol: 'AAA', institution: 'Broker', quantity: 9, _ledgerAccount: 'k' },
    { id: 'b', symbol: 'BBB', institution: 'Broker', quantity: 0, _ledgerAccount: 'k' },
    { id: 'c', symbol: 'CASH-USD', type: 'cash', institution: 'Broker', quantity: 0, _ledgerAccount: 'k' },
  ]
  const stale = [
    { id: 's1', itemId: 'a', symbol: 'AAA', quantity: 5, acquisitionDate: '2025-05-01', status: 'open' },
    { id: 's2', itemId: 'b', symbol: 'BBB', quantity: 2, acquisitionDate: '2025-06-01', status: 'open' },
  ]
  const rec = [
    { id: 'r1', itemId: 'a', symbol: 'AAA', quantity: 4, acquisitionDate: '2025-05-01', status: 'open', _source: 'ledger_reconcile', createdAt: '2026-11-20T05:00:00Z' },
    { id: 'r2', itemId: 'b', symbol: 'BBB', quantity: 3, acquisitionDate: '2025-06-01', status: 'open', _source: 'ledger_reconcile', createdAt: '2026-11-20T05:00:00Z' },
  ]
  const q = (r) => Object.fromEntries(r.holdings.map((h) => [h.item.symbol, h.quantity]))
  it('usa la canasta de la conciliación cuando el fin del archivo es el último cierre', () => {
    const r = holdingsAtClose({ items: edited, lots: [...stale, ...rec], accountKey: 'k', closeDate: '2026-11-18', periodEnd: '2026-11-18' })
    expect(r).not.toBeNull()
    expect(r.source).toBe('ledger_reconcile')
    expect(q(r)).toEqual({ AAA: 4, BBB: 3 })
    expect(r.changed).toBe(true)
  })
  it('sin fin de archivo, o con otro fin, sigue devolviendo null', () => {
    expect(holdingsAtClose({ items: edited, lots: [...stale, ...rec], accountKey: 'k', closeDate: '2026-11-18' })).toBeNull()
    expect(holdingsAtClose({ items: edited, lots: [...stale, ...rec], accountKey: 'k', closeDate: '2026-11-18', periodEnd: '2026-10-31' })).toBeNull()
  })
  it('no usa lotes de conciliación abiertos mucho después del cierre', () => {
    const late = rec.map((l) => ({ ...l, createdAt: '2026-12-10T00:00:00Z' }))
    expect(holdingsAtClose({ items: edited, lots: [...stale, ...late], accountKey: 'k', closeDate: '2026-11-18', periodEnd: '2026-11-18' })).toBeNull()
  })
  it('no usa un lote de conciliación comprado después del cierre', () => {
    const after = rec.map((l, i) => (i === 0 ? { ...l, acquisitionDate: '2026-11-25' } : l))
    expect(holdingsAtClose({ items: edited, lots: [...stale, ...after], accountKey: 'k', closeDate: '2026-11-18', periodEnd: '2026-11-18' })).toBeNull()
  })
  it('si los lotes vivos sí cuadran con hoy, manda el rebobinado', () => {
    const r = holdingsAtClose({ items, lots, accountKey: 'k', closeDate: '2026-11-18', periodEnd: '2026-11-18' })
    expect(r.source).toBe('lots')
    expect(q(r).AAA).toBe(4)
  })
})

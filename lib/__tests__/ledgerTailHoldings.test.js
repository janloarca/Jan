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

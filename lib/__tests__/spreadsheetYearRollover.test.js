/**
 * @jest-environment jsdom
 */
// Rollover 2026 -> 2027 en la Hoja, a la MEDIANOCHE LOCAL del usuario
// (lib/calendarClock.js; antes era medianoche UTC = 18:00 en Guatemala).
// Reloj simulado; caché itemSnapshots en memoria (nunca Firestore real).
import React from 'react'
import { render, act, fireEvent, cleanup } from '@testing-library/react'
import PortfolioSpreadsheet from '../../components/dashboard/PortfolioSpreadsheet'
import { spreadsheetInputSig } from '../spreadsheetSig'
import { SNAPSHOT_VERSION } from '../snapshotVersion'

jest.mock('../authFetch', () => ({ authFetch: jest.fn(async () => ({ ok: false, json: async () => ({}) })), safeJson: async (r) => r.json() }))

const ITEMS = [
  { id: 'bank1', name: 'Banco A', symbol: '', type: 'Bank Account', institution: 'Banco A', currency: 'USD', quantity: 1, currentPrice: 5000, purchasePrice: 5000, acquisitionDate: '2025-06-01' },
  { id: 'cash1', name: 'Efectivo', symbol: '', type: 'Cash', institution: 'Casa', currency: 'USD', quantity: 1, currentPrice: 1200, purchasePrice: 1200, acquisitionDate: '2025-06-01' },
  { id: 'debt1', name: 'Tarjeta', symbol: '', type: 'Credit Card', isDebt: true, institution: 'Banco A', currency: 'USD', quantity: 1, currentPrice: 800, purchasePrice: 800, acquisitionDate: '2025-06-01' },
]
const MONTHS_2026 = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
const closeFor = (mk) => { const m = Number(mk.slice(5)); return { bank1: 1000 + m * 100, cash1: 500 + m * 10, debt1: 800 } }

function sigFor(items) {
  const itemContentSig = items.map(it => `${it.id}:${it.symbol || ''}:${it.quantity || 0}:${it._originalPurchasePrice ?? it.purchasePrice ?? 0}:${it.acquisitionDate || ''}`).sort().join('|')
  return spreadsheetInputSig([0, '', '', itemContentSig])
}

function makeStore({ withSig = true, months = MONTHS_2026, drop = {} } = {}) {
  const docs = {}
  const sig = sigFor(ITEMS)
  months.forEach(mk => {
    const c = { ...closeFor(mk) }
    ;(drop[mk] || []).forEach(id => { delete c[id] })
    docs[mk] = { monthKey: mk, _version: SNAPSHOT_VERSION, _currency: 'USD', ...(withSig ? { _sig: sig } : {}), items: Object.fromEntries(Object.entries(c).map(([id, v]) => [id, { value: v, symbol: id, category: '', institution: '' }])) }
  })
  const writes = []
  const load = jest.fn(async (keys) => {
    const result = {}, currencies = {}, sigs = {}
    keys.forEach(k => { const d = docs[k]; if (d && (d._version || 0) >= SNAPSHOT_VERSION) { result[k] = JSON.parse(JSON.stringify(d.items)); currencies[k] = d._currency; if (d._sig) sigs[k] = d._sig } })
    return { ...result, __currencies: currencies, __sigs: sigs }
  })
  const save = jest.fn(async (monthKey, itemsData, currency, { replace = false, sig: s = null } = {}) => {
    writes.push({ monthKey, replace, items: JSON.parse(JSON.stringify(itemsData)) })
    const ex = docs[monthKey] || null
    const stale = ex != null && (ex._version || 0) < SNAPSHOT_VERSION
    const full = replace || stale
    const existingItems = ex && !full ? (ex.items || {}) : {}
    docs[monthKey] = { monthKey, items: { ...existingItems, ...JSON.parse(JSON.stringify(itemsData)) }, _version: SNAPSHOT_VERSION, ...(currency ? { _currency: currency } : {}), ...(s ? { _sig: s } : {}) }
  })
  return { docs, writes, load, save, snapshot: () => JSON.parse(JSON.stringify(docs)) }
}

const convert = (v) => v
const settle = async (ms = 80) => { await act(async () => { await new Promise(r => setTimeout(r, ms)) }) }

async function mount(store) {
  let recalc = null
  const props = (items) => ({
    items, snapshots: [], lang: 'en', convert, baseCurrency: 'USD',
    onSaveItemSnapshots: store.save, onLoadItemSnapshots: store.load,
    observations: [], onSaveObservations: jest.fn(), lots: [], transactions: [],
    onRegisterRecalculate: (fn) => { recalc = fn },
  })
  const utils = render(<PortfolioSpreadsheet {...props(ITEMS)} />)
  await settle(50)
  return { ...utils, recalc: () => recalc, rerenderSame: () => utils.rerender(<PortfolioSpreadsheet {...props(ITEMS.map(i => ({ ...i })))} />) }
}

const headers = (c) => [...c.querySelectorAll('thead th')].slice(2).map(th => th.textContent.trim())
const yearButtons = (c) => [...c.querySelectorAll('button')].map(b => b.textContent.trim()).filter(t => /^20\d\d$/.test(t))
const clickText = async (c, text) => {
  const b = [...c.querySelectorAll('button')].find(x => x.textContent.trim() === text)
  if (b) { await act(async () => { fireEvent.click(b) }); await settle() }
  return !!b
}
const clickRecompute = async (c) => {
  const b = [...c.querySelectorAll('button')].find(x => /^Recompute$/.test(x.textContent.trim()))
  expect(b).toBeTruthy()
  await act(async () => { fireEvent.click(b) })
  await settle(); await settle()
}
const bankRow = (c) => {
  const tr = [...c.querySelectorAll('tbody tr')].find(r => (r.querySelector('td')?.textContent || '').startsWith('Banco A'))
  return tr ? [...tr.querySelectorAll('td')].map(td => td.textContent.trim()) : null
}
const vals = (d) => d ? Object.fromEntries(Object.entries(d.items).map(([i, v]) => [i, v.value])) : null
const changed2026 = (before, after) => MONTHS_2026.filter(mk => JSON.stringify(before[mk]?.items) !== JSON.stringify(after[mk]?.items))

// [etiqueta, instante, año LOCAL esperado, diciembre 2026 es el mes actual]
const CASES = [
  ['31 dic 17:59 GT (23:59 UTC)', '2026-12-31T23:59:00Z', 2026, true],
  ['31 dic 18:00 GT (1 ene 00:00 UTC)', '2027-01-01T00:00:00Z', 2026, true],
  ['31 dic 18:01 GT (1 ene 00:01 UTC)', '2027-01-01T00:01:00Z', 2026, true],
  ['31 dic 23:59 GT (1 ene 05:59 UTC)', '2027-01-01T05:59:00Z', 2026, true],
  ['1 ene 00:01 GT (06:01 UTC)', '2027-01-01T06:01:00Z', 2027, false],
  ['2 ene 12:00 GT', '2027-01-02T18:00:00Z', 2027, false],
  ['3 ene 12:00 GT', '2027-01-03T18:00:00Z', 2027, false],
]

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'queueMicrotask', 'nextTick', 'setImmediate', 'clearTimeout'] })
})
afterEach(() => { cleanup(); jest.useRealTimers() })

test('la suite corre en America/Guatemala (si no, los casos de zona no prueban nada)', () => {
  expect(new Date('2027-01-01T00:00:00Z').getTimezoneOffset()).toBe(360)
})

describe('1. años y mes actual a la medianoche local', () => {
  test.each(CASES)('%s', async (_label, iso, year, decCurrent) => {
    jest.setSystemTime(new Date(iso))
    const store = makeStore()
    const before = store.snapshot()
    const { container } = await mount(store)
    await settle()
    const years = yearButtons(container)
    expect(years).toContain(String(year))
    if (year === 2026) expect(years).not.toContain('2027')
    const h = headers(container)
    if (year === 2027) {
      // Enero 2027 empieza limpio: solo la columna actual, con valores de hoy.
      expect(h).toEqual(['Jan 27current'])
      expect(bankRow(container).join(' ')).toContain('5,000.00')
      expect(await clickText(container, '2026')).toBe(true)
    }
    const h2026 = headers(container)
    expect(h2026).toHaveLength(12)
    expect(h2026[11]).toBe(decCurrent ? 'Dec 26current' : 'Dec 26')
    // Los cierres guardados de 2026 se muestran tal cual.
    const row = bankRow(container)
    expect(row).toEqual(expect.arrayContaining(['1,100.00USD', '2,100.00USD', decCurrent ? '5,000.00' : '2,200.00USD']))
    // Año a año
    const yoy = [...container.querySelectorAll('button')].find(b => /Year over year/i.test(b.textContent))
    await act(async () => { fireEvent.click(yoy) }); await settle()
    const hy = headers(container)
    expect(hy.some(h => h.startsWith('2026'))).toBe(true)
    if (year === 2027) expect(hy).toContain('2027current')
    expect(changed2026(before, store.snapshot())).toEqual(decCurrent ? ['2026-12'] : [])
  })
})

describe('2. pestaña abierta cruza el cambio de año sin recargar', () => {
  test('de 31 dic 17:00 GT a 31 dic 18:30 GT y a 1 ene 00:01 GT', async () => {
    jest.setSystemTime(new Date('2026-12-31T23:00:00Z'))
    const store = makeStore()
    const { container } = await mount(store)
    expect(yearButtons(container)).toEqual(['2025', '2026'])
    expect(headers(container)[11]).toBe('Dec 26current')

    // 18:30 GT: UTC ya es 2027, el usuario sigue en diciembre 2026.
    jest.setSystemTime(new Date('2027-01-01T00:30:00Z'))
    await act(async () => { jest.advanceTimersByTime(61 * 1000) })
    await settle()
    expect(yearButtons(container)).toEqual(['2025', '2026'])
    expect(headers(container)[11]).toBe('Dec 26current')

    jest.setSystemTime(new Date('2027-01-01T06:01:00Z'))
    await act(async () => { jest.advanceTimersByTime(61 * 1000) })
    await settle()
    expect(yearButtons(container)).toContain('2027')
    // La vista elegida no salta sola: 2026 sigue en pantalla, ya como año cerrado.
    expect(headers(container)[11]).toBe('Dec 26')

    expect(await clickText(container, '2027')).toBe(true)
    expect(headers(container)).toEqual(['Jan 27current'])
  })

  test('al volver a la pestaña (visibilitychange) también se actualiza', async () => {
    jest.setSystemTime(new Date('2026-12-31T23:00:00Z'))
    const store = makeStore()
    const { container } = await mount(store)
    jest.setSystemTime(new Date('2027-01-01T06:01:00Z'))
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await settle()
    expect(yearButtons(container)).toContain('2027')
  })
})

describe('3. Recalcular no toca cierres de años anteriores', () => {
  test.each(CASES.filter(c => c[2] === 2027))('vista mensual 2026 — %s', async (_l, iso) => {
    jest.setSystemTime(new Date(iso))
    const store = makeStore()
    const { container } = await mount(store)
    await clickText(container, '2026')
    const before = store.snapshot()
    const w0 = store.writes.length
    await clickRecompute(container)
    expect(changed2026(before, store.snapshot())).toEqual([])
    expect(store.writes.slice(w0).filter(w => w.monthKey.startsWith('2026'))).toEqual([])
    expect(bankRow(container)).toEqual(expect.arrayContaining(['2,200.00USD']))
  })

  test.each(CASES.filter(c => c[2] === 2027))('vista año a año — %s', async (_l, iso) => {
    jest.setSystemTime(new Date(iso))
    const store = makeStore()
    const { container, recalc } = await mount(store)
    const yoy = [...container.querySelectorAll('button')].find(b => /Year over year/i.test(b.textContent))
    await act(async () => { fireEvent.click(yoy) }); await settle()
    const before = store.snapshot()
    // El refresh del header llama a la misma función registrada.
    await act(async () => { await recalc()() })
    await settle()
    expect(changed2026(before, store.snapshot())).toEqual([])
    expect(vals(store.snapshot()['2026-12'])).toEqual({ bank1: 2200, cash1: 620, debt1: 800 })
  })

  test.each([
    ['31 dic 17:59 GT', '2026-12-31T23:59:00Z'],
    ['31 dic 23:59 GT', '2027-01-01T05:59:00Z'],
  ])('%s: antes de la medianoche local, Recalcular sigue recalculando los meses pasados de 2026', async (_l, iso) => {
    jest.setSystemTime(new Date(iso))
    const store = makeStore()
    const { container } = await mount(store)
    await clickRecompute(container)
    const written = store.writes.filter(w => w.replace).map(w => w.monthKey)
    expect(written).toEqual(expect.arrayContaining(['2026-01', '2026-11']))
    expect(written).not.toContain('2026-12')
  })

  test('en marzo 2027 Recalcular rehace enero y febrero 2027, no 2026', async () => {
    jest.setSystemTime(new Date('2027-03-10T18:00:00Z'))
    const store = makeStore({ months: [...MONTHS_2026, '2027-01', '2027-02'] })
    const { container } = await mount(store)
    const before = store.snapshot()
    await clickRecompute(container)
    const written = store.writes.filter(w => w.replace).map(w => w.monthKey).sort()
    expect(written).toEqual(['2027-01', '2027-02'])
    expect(changed2026(before, store.snapshot())).toEqual([])
  })
})

describe('4. carga automática: meses de años anteriores sin firma', () => {
  test.each(CASES.filter(c => c[2] === 2027))('sin _sig, completos — %s', async (_l, iso) => {
    jest.setSystemTime(new Date(iso))
    const store = makeStore({ withSig: false })
    const before = store.snapshot()
    const { container } = await mount(store)
    await settle(); await settle()
    await clickText(container, '2026')
    await settle()
    expect(changed2026(before, store.snapshot())).toEqual([])
    expect(store.writes.filter(w => w.monthKey.startsWith('2026'))).toEqual([])
    expect(bankRow(container)).toEqual(expect.arrayContaining(['1,100.00USD', '2,200.00USD']))
  })

  test('sin _sig aunque le falte un ítem: el cierre guardado no se pisa', async () => {
    jest.setSystemTime(new Date('2027-01-02T18:00:00Z'))
    const store = makeStore({ withSig: false, drop: { '2026-05': ['cash1'] } })
    const { container } = await mount(store)
    await settle(); await settle()
    await clickText(container, '2026')
    await settle()
    const may = vals(store.snapshot()['2026-05'])
    expect(may.bank1).toBe(1500)
    const after = store.snapshot()
    MONTHS_2026.filter(mk => mk !== '2026-05').forEach(mk => {
      expect(vals(after[mk])).toEqual(closeFor(mk))
    })
  })
})

describe('5. revisión COO: meses firmados de años anteriores tampoco se pisan', () => {
  const mountWith = async (store) => {
    let recalc = null
    const props = (items, snapshots) => ({
      items, snapshots, lang: 'en', convert, baseCurrency: 'USD',
      onSaveItemSnapshots: store.save, onLoadItemSnapshots: store.load,
      observations: [], onSaveObservations: jest.fn(), lots: [], transactions: [],
      onRegisterRecalculate: (fn) => { recalc = fn },
    })
    const utils = render(<PortfolioSpreadsheet {...props(ITEMS, [])} />)
    await settle(50)
    return { ...utils, update: async (items, snapshots) => { utils.rerender(<PortfolioSpreadsheet {...props(items, snapshots)} />); await settle(); await settle() } }
  }

  test('con _sig, un snapshot diario nuevo en enero 2027 no pisa los 12 cierres de 2026', async () => {
    jest.setSystemTime(new Date('2027-01-03T18:00:00Z'))
    const store = makeStore()
    const { container, update } = await mountWith(store)
    await settle(); await settle()
    await clickText(container, '2026')
    const before = store.snapshot()
    await update(ITEMS, [{ date: '2027-01-02', totalValue: 1 }])
    await clickText(container, '2026')
    await settle(); await settle()
    expect(changed2026(before, store.snapshot())).toEqual([])
    expect(store.writes.filter(w => w.monthKey.startsWith('2026'))).toEqual([])
  })

  test('con _sig, editar un ítem en enero 2027 no pisa los 12 cierres de 2026', async () => {
    jest.setSystemTime(new Date('2027-01-03T18:00:00Z'))
    const store = makeStore()
    const { container, update } = await mountWith(store)
    await settle(); await settle()
    await clickText(container, '2026')
    const before = store.snapshot()
    await update(ITEMS.map(i => i.id === 'cash1' ? { ...i, quantity: 2 } : i), [])
    await clickText(container, '2026')
    await settle(); await settle()
    expect(changed2026(before, store.snapshot())).toEqual([])
    expect(store.writes.filter(w => w.monthKey.startsWith('2026'))).toEqual([])
  })

  test('en marzo 2027 los meses pasados del año en curso sí se siguen recalculando', async () => {
    jest.setSystemTime(new Date('2027-03-10T18:00:00Z'))
    const store = makeStore({ months: [...MONTHS_2026, '2027-01', '2027-02'] })
    const { container, update } = await mountWith(store)
    await settle(); await settle()
    const w0 = store.writes.length
    await update(ITEMS, [{ date: '2027-03-01', totalValue: 1 }])
    await settle(); await settle()
    const written = store.writes.slice(w0).map(w => w.monthKey)
    expect(written).toEqual(expect.arrayContaining(['2027-01', '2027-02']))
    expect(written.filter(mk => mk.startsWith('2026'))).toEqual([])
  })
})

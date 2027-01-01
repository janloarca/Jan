/**
 * @jest-environment jsdom
 */
// Años anteriores en la Hoja (2026 visto en 2027): la fila "Return YTD" y la
// fila "Net worth by currency" muestran el cierre de diciembre guardado.
// Reloj simulado; caché itemSnapshots en memoria (nunca Firestore real).
import React from 'react'
import { render, act, fireEvent, cleanup } from '@testing-library/react'
import PortfolioSpreadsheet from '../../components/dashboard/PortfolioSpreadsheet'
import { spreadsheetInputSig } from '../spreadsheetSig'
import { SNAPSHOT_VERSION } from '../snapshotVersion'
import { closedYearYtd } from '../closedYearYtd'

jest.mock('../authFetch', () => ({ authFetch: jest.fn(async () => ({ ok: false, json: async () => ({}) })), safeJson: async (r) => r.json() }))

const ITEMS = [
  { id: 'bank1', name: 'Banco A', symbol: '', type: 'Bank Account', institution: 'Banco A', currency: 'USD', quantity: 1, currentPrice: 5000, purchasePrice: 5000, acquisitionDate: '2025-06-01' },
  { id: 'gtq1', name: 'Cuenta Q', symbol: '', type: 'Bank Account', institution: 'Banco Q', currency: 'GTQ', _originalCurrency: 'GTQ', quantity: 1, currentPrice: 1300, purchasePrice: 1300, _originalPrice: 10000, acquisitionDate: '2025-06-01' },
  { id: 'debt1', name: 'Tarjeta', symbol: '', type: 'Credit Card', isDebt: true, institution: 'Banco A', currency: 'USD', quantity: 1, currentPrice: 800, purchasePrice: 800, acquisitionDate: '2025-06-01' },
]
const MONTHS_2026 = Array.from({ length: 12 }, (_, i) => '2026-' + String(i + 1).padStart(2, '0'))
const closeFor = (mk) => { const m = Number(mk.slice(5)); return { bank1: 1000 + m * 100, gtq1: 500 + m * 10, debt1: 800 } }
// Cierre de diciembre 2026: USD = 2200 - 800 = 1400; GTQ = 620.
const snap = (date, v) => ({ id: date, date, netWorthUSD: v, totalActivosUSD: v, totalDebtUSD: 0, _source: 'daily' })
const SNAPS = [
  snap('2026-01-01', 4000), snap('2026-01-02', 4000), snap('2026-03-31', 4300),
  snap('2026-06-30', 4100), snap('2026-09-30', 4700), snap('2026-12-31', 5000),
  snap('2027-01-01', 5500),
]

function sigFor(items, snapshots) {
  const snapshotSig = snapshots?.length ?? 0
  const itemContentSig = items.map(it => it.id + ':' + (it.symbol || '') + ':' + (it.quantity || 0) + ':' + (it._originalPurchasePrice ?? it.purchasePrice ?? 0) + ':' + (it.acquisitionDate || '')).sort().join('|')
  return spreadsheetInputSig([snapshotSig, '', '', itemContentSig])
}

function makeStore() {
  const docs = {}
  const sig = sigFor(ITEMS, SNAPS)
  MONTHS_2026.forEach(mk => {
    const c = closeFor(mk)
    docs[mk] = { monthKey: mk, _version: SNAPSHOT_VERSION, _currency: 'USD', _sig: sig, items: Object.fromEntries(Object.entries(c).map(([id, v]) => [id, { value: v, symbol: id, category: '', institution: '' }])) }
  })
  const writes = []
  const load = jest.fn(async (keys) => {
    const result = {}, currencies = {}, sigs = {}
    keys.forEach(k => { const d = docs[k]; if (d) { result[k] = JSON.parse(JSON.stringify(d.items)); currencies[k] = d._currency; if (d._sig) sigs[k] = d._sig } })
    return { ...result, __currencies: currencies, __sigs: sigs }
  })
  const save = jest.fn(async (monthKey, itemsData, currency, { replace = false, sig: s = null } = {}) => {
    writes.push({ monthKey, replace })
    const ex = docs[monthKey] || null
    const existingItems = ex && !replace ? (ex.items || {}) : {}
    docs[monthKey] = { monthKey, items: { ...existingItems, ...JSON.parse(JSON.stringify(itemsData)) }, _version: SNAPSHOT_VERSION, _currency: currency || 'USD', ...(s ? { _sig: s } : {}) }
  })
  return { docs, writes, load, save, snapshot: () => JSON.parse(JSON.stringify(docs)) }
}

const convert = (v) => v
const settle = async (ms = 80) => { await act(async () => { await new Promise(r => setTimeout(r, ms)) }) }

async function mount(store) {
  const utils = render(<PortfolioSpreadsheet
    items={ITEMS} snapshots={SNAPS} lang="en" convert={convert} baseCurrency="USD"
    onSaveItemSnapshots={store.save} onLoadItemSnapshots={store.load}
    observations={[]} onSaveObservations={jest.fn()} lots={[]} transactions={[]}
    returnYTD={1.23}
  />)
  await settle(60)
  await settle(60)
  return utils
}
const headers = (c) => [...c.querySelectorAll('thead th')].slice(2).map(th => th.textContent.trim())
const clickText = async (c, text) => {
  const b = [...c.querySelectorAll('button')].find(x => x.textContent.trim() === text)
  if (b) { await act(async () => { fireEvent.click(b) }); await settle() }
  return !!b
}
function rowCells(c, label) {
  const tr = [...c.querySelectorAll('tfoot tr')].find(r => (r.querySelector('td')?.textContent || '').trim().startsWith(label))
  if (!tr) return null
  return [...tr.querySelectorAll('td')].slice(2).map(td => td.textContent.trim())
}
const pct = (v) => (v >= 0 ? '+' : '') + v.toFixed(2) + '%'

beforeEach(() => { jest.useFakeTimers({ doNotFake: ['setTimeout', 'queueMicrotask', 'nextTick', 'setImmediate', 'clearTimeout'] }) })
afterEach(() => { cleanup(); jest.useRealTimers() })

const DATES = [
  ['1 ene 2027 08:15 GT', '2027-01-01T14:15:00Z'],
  ['2 ene 2027 10:00 GT', '2027-01-02T16:00:00Z'],
]

describe('años anteriores: YTD y patrimonio por moneda al cierre de diciembre', () => {
  test.each(DATES)('vista mensual 2026 — %s', async (_l, iso) => {
    jest.setSystemTime(new Date(iso))
    const store = makeStore()
    const before = store.snapshot()
    const { container } = await mount(store)
    expect(await clickText(container, '2026')).toBe(true)
    const h = headers(container)
    expect(h).toHaveLength(12)
    expect(h[11]).toBe('Dec 26')
    const expected = closedYearYtd({ year: 2026, snapshots: SNAPS, items: ITEMS, transactions: [], convert, baseCurrency: 'USD' })
    expect(expected).not.toBeNull()
    const ytd = rowCells(container, 'Return YTD')
    expect(ytd[11]).toBe(pct(expected))
    expect(ytd.slice(0, 11).every(v => v === '')).toBe(true)
    const usd = rowCells(container, 'USD')
    const gtq = rowCells(container, 'GTQ')
    // COO: con una cuenta en GTQ el reparto por moneda del cierre es ambiguo
    // (la moneda de cada cierre no se guarda): en blanco.
    expect(usd[11]).toBe('')
    expect(gtq[11]).toBe('')
    expect(usd.slice(0, 11).every(v => v === '')).toBe(true)
    const after = store.snapshot()
    MONTHS_2026.forEach(mk => expect(after[mk]?.items).toEqual(before[mk]?.items))
    expect(store.writes.filter(w => w.monthKey.startsWith('2026'))).toEqual([])
  })

  test.each(DATES)('año a año — %s', async (_l, iso) => {
    jest.setSystemTime(new Date(iso))
    const store = makeStore()
    const before = store.snapshot()
    const { container } = await mount(store)
    const yoy = [...container.querySelectorAll('button')].find(b => /Year over year/i.test(b.textContent))
    await act(async () => { fireEvent.click(yoy) }); await settle()
    const h = headers(container)
    const i2026 = h.findIndex(x => x.startsWith('2026'))
    expect(i2026).toBeGreaterThanOrEqual(0)
    const expected = closedYearYtd({ year: 2026, snapshots: SNAPS, items: ITEMS, transactions: [], convert, baseCurrency: 'USD' })
    expect(rowCells(container, 'Return YTD')[i2026]).toBe(pct(expected))
    expect(rowCells(container, 'USD')[i2026]).toBe('')
    expect(rowCells(container, 'GTQ')[i2026]).toBe('')
    const i2027 = h.findIndex(x => x.startsWith('2027'))
    expect(rowCells(container, 'Return YTD')[i2027]).toBe('+1.23%')
    const after = store.snapshot()
    MONTHS_2026.forEach(mk => expect(after[mk]?.items).toEqual(before[mk]?.items))
    expect(store.writes.filter(w => w.monthKey.startsWith('2026'))).toEqual([])
  })

  test('todo en USD: diciembre 2026 muestra el patrimonio por moneda del cierre guardado', async () => {
    jest.setSystemTime(new Date('2027-01-01T14:15:00Z'))
    const usdItems = ITEMS.filter(it => it.id !== 'gtq1')
    const store = makeStore()
    MONTHS_2026.forEach(mk => { delete store.docs[mk].items.gtq1 })
    const sig = sigFor(usdItems, SNAPS)
    MONTHS_2026.forEach(mk => { store.docs[mk]._sig = sig })
    const before = store.snapshot()
    const { container } = render(<PortfolioSpreadsheet
      items={usdItems} snapshots={SNAPS} lang="en" convert={convert} baseCurrency="USD"
      onSaveItemSnapshots={store.save} onLoadItemSnapshots={store.load}
      observations={[]} onSaveObservations={jest.fn()} lots={[]} transactions={[]}
      returnYTD={1.23}
    />)
    await settle(60); await settle(60)
    expect(await clickText(container, '2026')).toBe(true)
    const usd = rowCells(container, 'USD')
    expect(usd[11]).toBe('1,400.00')
    expect(usd.slice(0, 11).every(v => v === '')).toBe(true)
    const after = store.snapshot()
    MONTHS_2026.forEach(mk => expect(after[mk]?.items).toEqual(before[mk]?.items))
    expect(store.writes.filter(w => w.monthKey.startsWith('2026'))).toEqual([])
  })

  test('en 2026 (antes del cierre) la columna actual sigue mostrando el YTD del encabezado', async () => {
    jest.setSystemTime(new Date('2026-12-31T20:00:00Z'))
    const store = makeStore()
    const { container } = await mount(store)
    const h = headers(container)
    expect(h[11]).toBe('Dec 26current')
    expect(rowCells(container, 'Return YTD')[11]).toBe('+1.23%')
  })
})

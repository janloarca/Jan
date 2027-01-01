/**
 * @jest-environment jsdom
 */
// Carga inicial, tarjetas de resumen y la ruta /spreadsheet.
import React from 'react'
import { render, act, fireEvent, cleanup } from '@testing-library/react'
import PortfolioSpreadsheet from '../../components/dashboard/PortfolioSpreadsheet'
import { spreadsheetInputSig } from '../spreadsheetSig'
import { SNAPSHOT_VERSION } from '../snapshotVersion'

jest.mock('../authFetch', () => ({ authFetch: jest.fn(async () => ({ ok: false, json: async () => ({}) })), safeJson: async (r) => r.json() }))

const ITEMS = [
  { id: 'aapl', name: 'Apple', symbol: 'AAPL', type: 'Stock', institution: 'Broker', currency: 'USD', quantity: 10, currentPrice: 150, purchasePrice: 150, acquisitionDate: '2025-06-01' },
  { id: 'bank1', name: 'Banco A', symbol: '', type: 'Bank Account', institution: 'Banco A', currency: 'USD', quantity: 1, currentPrice: 5000, purchasePrice: 5000, acquisitionDate: '2025-06-01' },
  { id: 'debt1', name: 'Tarjeta', symbol: '', type: 'Credit Card', isDebt: true, institution: 'Banco A', currency: 'USD', quantity: 1, currentPrice: 800, purchasePrice: 800, acquisitionDate: '2025-06-01' },
]
const MONTHS_2026 = Array.from({ length: 12 }, (_, i) => '2026-' + String(i + 1).padStart(2, '0'))
const closeFor = (mk) => { const m = Number(mk.slice(5)); return { aapl: 1000 + m * 10, bank1: 1000 + m * 100, debt1: 800 } }
// Dic 2026: activos 1120 + 2200 = 3320; deuda 800; neto 2520.
// Nov 2026: activos 1110 + 2100 = 3210; deuda 800; neto 2410.

function sigFor(items) {
  const itemContentSig = items.map(it => it.id + ':' + (it.symbol || '') + ':' + (it.quantity || 0) + ':' + (it._originalPurchasePrice ?? it.purchasePrice ?? 0) + ':' + (it.acquisitionDate || '')).sort().join('|')
  return spreadsheetInputSig([0, '', '', itemContentSig])
}

function makeStore() {
  const docs = {}
  const sig = sigFor(ITEMS)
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

const settle = async (ms = 80) => { await act(async () => { await new Promise(r => setTimeout(r, ms)) }) }

async function mount(store, extra = {}) {
  const utils = render(<PortfolioSpreadsheet
    items={ITEMS} snapshots={[]} lang="en" convert={(v) => v} baseCurrency="USD"
    onSaveItemSnapshots={store.save} onLoadItemSnapshots={store.load}
    observations={[]} onSaveObservations={jest.fn()} lots={[]} transactions={[]}
    returnYTD={-16.73}
    {...extra}
  />)
  await settle(60)
  await settle(60)
  return utils
}
const clickText = async (c, text) => {
  const b = [...c.querySelectorAll('button')].find(x => x.textContent.trim() === text)
  if (b) { await act(async () => { fireEvent.click(b) }); await settle() }
  return !!b
}
function currentColTexts(c) {
  const ths = [...c.querySelectorAll('thead th')]
  const idx = ths.findIndex(th => th.getAttribute('data-current-col') === '1')
  if (idx < 0) return null
  const rows = [...c.querySelectorAll('tbody tr, tfoot tr')]
  return rows.map(r => {
    const cells = [...r.children]
    return cells[idx] ? cells[idx].textContent.trim() : ''
  })
}
function cardsText(c) {
  const grid = c.querySelector('.grid.grid-cols-3')
  return grid ? grid.parentElement.textContent : null
}

beforeEach(() => { jest.useFakeTimers({ doNotFake: ['setTimeout', 'queueMicrotask', 'nextTick', 'setImmediate', 'clearTimeout'] }) })
afterEach(() => { cleanup(); jest.useRealTimers() })

describe('columna actual mientras el encabezado actualiza', () => {
  test('con valuesPending no muestra valores provisionales y dice calculando', async () => {
    jest.setSystemTime(new Date('2027-01-01T14:15:00Z'))
    const store = makeStore()
    const { container } = await mount(store, { valuesPending: true })
    const header = [...container.querySelectorAll('thead th')].find(th => th.getAttribute('data-current-col') === '1')
    expect(header.textContent).toMatch(/calculating/)
    const cells = currentColTexts(container)
    expect(cells.join(' ')).not.toMatch(/1,500/)
    expect(cells.join(' ')).not.toMatch(/-16\.73/)
    expect(container.querySelectorAll('[data-pending-live="1"]').length).toBeGreaterThan(0)
    const cards = cardsText(container)
    expect(cards).toMatch(/calculating/)
  })

  test('sin valuesPending la columna actual muestra el valor vivo y el YTD', async () => {
    jest.setSystemTime(new Date('2027-01-01T14:15:00Z'))
    const store = makeStore()
    const { container } = await mount(store, { valuesPending: false })
    const cells = currentColTexts(container).join(' ')
    expect(cells).toMatch(/1,500/)
    expect(cells).toMatch(/-16\.73/)
    expect(container.textContent).not.toMatch(/calculating/)
  })
})

describe('tarjetas de resumen en años anteriores y año a año', () => {
  test('2026 mensual muestra el cierre guardado de diciembre, solo lectura', async () => {
    jest.setSystemTime(new Date('2027-01-01T14:15:00Z'))
    const store = makeStore()
    const before = store.snapshot()
    const { container } = await mount(store)
    expect(await clickText(container, '2026')).toBe(true)
    const cards = cardsText(container)
    expect(cards).toBeTruthy()
    expect(cards).toMatch(/December 2026 close/)
    expect(cards).toMatch(/read only/)
    expect(cards).toMatch(/3,320/)
    expect(cards).toMatch(/2,520/)
    expect(cards).not.toMatch(/5,700/)
    const after = store.snapshot()
    MONTHS_2026.forEach(mk => expect(after[mk]?.items).toEqual(before[mk]?.items))
    expect(store.writes.filter(w => w.monthKey.startsWith('2026'))).toEqual([])
  })

  test('año a año mantiene las tarjetas, rotuladas como año actual', async () => {
    jest.setSystemTime(new Date('2027-01-01T14:15:00Z'))
    const store = makeStore()
    const { container } = await mount(store)
    expect(await clickText(container, '2026')).toBe(true)
    const yoy = [...container.querySelectorAll('button')].find(b => /Year over year/i.test(b.textContent))
    await act(async () => { fireEvent.click(yoy) }); await settle()
    const cards = cardsText(container)
    expect(cards).toBeTruthy()
    expect(cards).toMatch(/Current year 2027/)
    expect(cards).toMatch(/today/)
  })

  test('2027 mensual sigue mostrando las tarjetas vivas', async () => {
    jest.setSystemTime(new Date('2027-01-01T14:15:00Z'))
    const store = makeStore()
    const { container } = await mount(store)
    const cards = cardsText(container)
    expect(cards).toBeTruthy()
    expect(cards).toMatch(/Assets/)
    expect(cards).not.toMatch(/read only/)
  })
})

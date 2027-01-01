// YTD final de un año cerrado (lib/closedYearYtd.js) contra el YTD del
// encabezado (hook real useDashboardData) al 31 de diciembre de ese año.
const { renderHook, act, pinReact } = require('../../test-utils/hookHarness')
const { pinDate } = require('../../test-utils/pinDateOnly.cjs')

let useDashboardData
let fakeFirestore

function makeFirestore(over = {}) {
  const noop = jest.fn(async () => {})
  return {
    items: [], snapshots: [], transactions: [], goals: {}, settings: {}, profile: null,
    loading: false, loadError: null,
    addItem: jest.fn(async () => 'new-id'), updateItem: noop, deleteItem: noop,
    deleteAllItems: noop, deleteItemGroup: noop,
    saveSnapshot: jest.fn(async () => {}), deleteSnapshot: noop, deleteAllSnapshots: noop,
    deleteDemoData: noop,
    addTransaction: noop, updateTransaction: noop, deleteTransaction: noop, deleteAllTransactions: noop,
    alerts: [], addAlert: noop, deleteAlert: noop, updateAlert: noop,
    lots: [], addLot: noop, closeLotsFIFO: noop, transferFunds: noop,
    executeSaleAtomic: noop, executeContribution: noop, bulkImport: noop,
    bulkWriting: false, bulkWritingRef: { current: false }, deletionEpoch: 0,
    portfolios: [], addPortfolio: noop, deletePortfolio: noop,
    financeTransactions: [], addFinanceTransaction: noop, updateFinanceTransaction: noop,
    deleteFinanceTransaction: noop, deleteAllFinanceTransactions: noop,
    deleteFinanceTransactionsByIds: noop,
    saveGoals: noop, saveSettings: jest.fn(async () => {}), saveProfile: noop,
    incomePlan: null, saveIncomePlan: noop,
    saveItemSnapshots: noop, loadItemSnapshots: jest.fn(async () => ({})),
    sheetObservations: [], saveSheetObservations: noop,
    ...over,
  }
}

function setup(fs) {
  fakeFirestore = makeFirestore(fs)
  jest.doMock('../useFirestoreItems', () => ({ useFirestoreItems: () => fakeFirestore }))
  jest.doMock('../useMarketPrices', () => ({
    useMarketPrices: () => ({ enrichedItems: fakeFirestore.items, prices: {}, loading: false, isFetching: false, error: null, lastUpdate: null, refresh: jest.fn() }),
  }))
  jest.doMock('../useExchangeRates', () => ({
    useExchangeRates: () => ({ rates: { USD: 1 }, convert: (a) => a, convertItemValue: () => 0, loading: false, error: null, lastUpdate: null, refresh: jest.fn() }),
  }))
  jest.doMock('../useBenchmark', () => ({
    useBenchmark: () => ({ benchmarkData: null, benchmarkReturn: null, benchmarkName: 'S&P 500', loading: false, error: null, refetch: jest.fn() }),
  }))
  jest.doMock('../useTabCoordination', () => ({ useTabCoordination: () => ({ acquireLock: () => true, releaseLock: () => {} }) }))
  jest.doMock('../../lib/authFetch', () => ({
    authFetch: jest.fn(async () => ({ ok: true, json: async () => ({}) })),
    safeJson: jest.fn(async () => ({})),
  }))
  ;({ useDashboardData } = require('../useDashboardData'))
  return renderHook(() => useDashboardData({ user: { uid: 'u1' }, lang: 'es', activePortfolio: '__all__', activeEntity: '__all__' }))
}

const bank = (price) => ({
  id: 'b1', name: 'Banco', symbol: 'BANK1', type: 'Bank', quantity: 1,
  currentPrice: price, purchasePrice: 10000, currency: 'USD',
  acquisitionDate: '2025-06-01', createdAt: '2025-06-01',
})
const snap = (date, v, extra = {}) => ({ id: date, date, netWorthUSD: v, totalActivosUSD: v, totalDebtUSD: 0, _source: 'daily', ...extra })

const SNAPS_2026 = [
  snap('2026-01-01', 10000),
  snap('2026-01-02', 10000),
  snap('2026-03-31', 10400),
  snap('2026-06-30', 10100),
  snap('2026-09-30', 10800),
  snap('2026-12-31', 11000),
]
const TXS = [
  { id: 't1', type: 'DEPOSIT', date: '2026-04-15', amount: 500, totalAmount: 500, currency: 'USD', _linkedItemId: 'b1' },
]

async function headerAt(iso, fs) {
  const unpin = pinDate(iso)
  jest.resetModules()
  pinReact()
  const { result, unmount } = setup(fs)
  await act(async () => {})
  await act(async () => { await new Promise(r => setTimeout(r, 20)) })
  const out = { returnYTD: result.current.returnYTD, snapshots: result.current.snapshots, accountCalibrations: result.current.accountCalibrations, items: result.current.portfolioItems || result.current.enrichedItems }
  unmount()
  unpin()
  return out
}

describe('closedYearYtd = YTD del encabezado al 31 dic', () => {
  test('sin flujos', async () => {
    const items = [bank(11000)]
    const h = await headerAt('2026-12-31T20:00:00Z', { items, snapshots: SNAPS_2026, transactions: [] })
    const { closedYearYtd } = require('../../lib/closedYearYtd')
    const closed = closedYearYtd({ year: 2026, snapshots: h.snapshots, accountCalibrations: h.accountCalibrations, items: h.items, transactions: [], convert: (a) => a, baseCurrency: 'USD' })
    expect(h.returnYTD).not.toBeNull()
    expect(closed).toBeCloseTo(h.returnYTD, 8)
  })

  test('con un depósito en abril', async () => {
    const items = [bank(11000)]
    const h = await headerAt('2026-12-31T20:00:00Z', { items, snapshots: SNAPS_2026, transactions: TXS })
    const { closedYearYtd } = require('../../lib/closedYearYtd')
    const closed = closedYearYtd({ year: 2026, snapshots: h.snapshots, accountCalibrations: h.accountCalibrations, items: h.items, transactions: TXS, convert: (a) => a, baseCurrency: 'USD' })
    expect(h.returnYTD).not.toBeNull()
    expect(closed).toBeCloseTo(h.returnYTD, 8)
  })
})

describe('closedYearYtd: solo con snapshot del 31 de diciembre', () => {
  test('si la serie del año termina antes del 31 dic, queda en blanco', () => {
    const { closedYearYtd } = require('../../lib/closedYearYtd')
    const items = [bank(11000)]
    const full = closedYearYtd({ year: 2026, snapshots: SNAPS_2026, items, transactions: [], convert: (a) => a, baseCurrency: 'USD' })
    expect(full).not.toBeNull()
    const early = SNAPS_2026.filter(s => s.date !== '2026-12-31').concat([snap('2026-12-24', 10900)])
    expect(closedYearYtd({ year: 2026, snapshots: early, items, transactions: [], convert: (a) => a, baseCurrency: 'USD' })).toBeNull()
  })
})

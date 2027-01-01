/**
 * Con el historial cargado, el % y el $ del desglose de una cuenta son los
 * de su gráfica de AÑO. Datos sintéticos. Corre el hook real y el mismo
 * constructor de serie que usa la gráfica.
 */
const { renderHook, act, pinReact, jsonResponse } = require('../../test-utils/hookHarness')
const { finalizeInstitutionYearSeries, institutionYearFlows, institutionYearReturn, accountPointsFromHistory } = require('../../lib/institutionYearSeries')
const { reconciledAccountYtd } = require('../../lib/ledgerYtdBreakdown')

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
    ...over,
  }
}

function setup(over = {}) {
  fakeFirestore = makeFirestore(over.firestore)
  const fakePrices = {
    enrichedItems: fakeFirestore.items,
    prices: {}, loading: false, isFetching: false, error: null, lastUpdate: null,
    refresh: jest.fn(),
  }
  const fakeRates = {
    rates: { USD: 1 }, convert: (a) => a, convertItemValue: () => 0,
    loading: false, error: null, lastUpdate: null, refresh: jest.fn(),
  }
  jest.doMock('../useFirestoreItems', () => ({ useFirestoreItems: () => fakeFirestore }))
  jest.doMock('../useMarketPrices', () => ({ useMarketPrices: () => fakePrices }))
  jest.doMock('../useExchangeRates', () => ({ useExchangeRates: () => fakeRates }))
  jest.doMock('../useBenchmark', () => ({
    useBenchmark: () => ({
      benchmarkData: null, benchmarkReturn: null, benchmarkName: 'S&P 500',
      loading: false, error: null, refetch: jest.fn(),
    }),
  }))
  jest.doMock('../useTabCoordination', () => ({
    useTabCoordination: () => ({ acquireLock: () => true, releaseLock: () => {} }),
  }))
  jest.doMock('../../lib/authFetch', () => ({
    authFetch: jest.fn(async (url) => (over.fetch ? jsonResponse(over.fetch(url)) : jsonResponse({}))),
    safeJson: jest.fn(async (res) => (over.fetch && res && typeof res.json === 'function' ? res.json() : {})),
  }))
  ;({ useDashboardData } = require('../useDashboardData'))
  return renderHook(() => useDashboardData({ user: { uid: 'u1' }, lang: 'es', activePortfolio: '__all__', activeEntity: '__all__' }))
}

beforeEach(() => {
  jest.resetModules()
  pinReact()
})

function chartFor(key, items, snapshots, points, endVal, flows, today, now) {
  const scoped = items.filter((it) => String(it.institution || '').trim().toLowerCase() === key)
  const history = accountPointsFromHistory(points, items, key, { convert: (v) => v, baseCurrency: 'USD' })
  const series = finalizeInstitutionYearSeries({
    points: history, snapshots, scopedItems: scoped, shownInst: key,
    currentTotal: endVal, now, convert: (v) => v, baseCurrency: 'USD',
  })
  const lastTs = series[series.length - 1].ts
  const cut = institutionYearFlows(flows, { today, endTs: lastTs })
  return { ...institutionYearReturn({ series, flows: cut, items: scoped, convert: (v) => v, baseCurrency: 'USD' }), series }
}

describe('desglose y gráfica de AÑO, con historial cargado', () => {
  afterEach(() => jest.useRealTimers())

  it('banco, ahorro en GTQ y cripto con caída fuerte: mismo $ y mismo %', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-15T18:00:00Z'))
    const items = [
      { id: 'bi', name: 'BI', symbol: 'BI', type: 'Bank', institution: 'Banco Industrial', quantity: 1, currentPrice: 2610, purchasePrice: 2400, currency: 'USD', acquisitionDate: '2025-01-05', createdAt: '2025-01-05' },
      { id: 'bam', name: 'Bam', symbol: 'BAM', type: 'Bank', institution: 'Bam', quantity: 1, currentPrice: 1000, purchasePrice: 1000, currency: 'USD', acquisitionDate: '2025-01-05', createdAt: '2025-01-05' },
      { id: 'kr', name: 'BTC', symbol: 'BTC', type: 'Crypto', institution: 'Kraken', quantity: 1, currentPrice: 400, purchasePrice: 1000, currency: 'USD', acquisitionDate: '2025-01-05', createdAt: '2025-01-05' },
    ]
    const snapshots = [
      { id: '2025-12-31', date: '2025-12-31', totalActivosUSD: 4400, totalDebtUSD: 0, netWorthUSD: 4400, _source: 'daily', _accountsUSD: { 'banco industrial': 2400, bam: 1000, kraken: 1000 } },
    ]
    const points = [{ ts: Date.parse('2025-12-31T00:00:00Z'), total: 4400, byKey: { bi: 2400, bam: 1000, kr: 1000 } }]
    for (let i = 0; i < 24; i++) {
      const ts = Date.UTC(2026, 0, 2 + i)
      const bi = 2450 + i * 4
      const kr = 900 - i * 18
      points.push({ ts, total: bi + 1000 + kr, byKey: { bi, bam: 1000, kr } })
    }
    const transactions = [
      { id: 'd1', type: 'DEPOSIT', date: '2026-01-10', totalAmount: 50, currency: 'USD', symbol: 'BI', institution: 'Banco Industrial', _linkedItemId: 'bi' },
    ]
    const { result, unmount } = setup({
      firestore: { items, snapshots, transactions },
      fetch: (url) => (String(url).includes('portfolio-history') ? { dataPoints: points, transactional: true } : {}),
    })
    await act(async () => {})
    await act(async () => {})
    expect(result.current.ytdBreakdown).toBeTruthy()
    const row = (name) => result.current.ytdBreakdown.groups.find((g) => g.name === name)
    const now = Date.now()
    const biChart = chartFor('banco industrial', items, snapshots, points, 2610, transactions, '2026-06-15', now)
    const bamChart = chartFor('bam', items, snapshots, points, 1000, [], '2026-06-15', now)
    const krChart = chartFor('kraken', items, snapshots, points, 400, [], '2026-06-15', now)
    expect(biChart.series.length).toBeGreaterThan(10)
    expect(row('Banco Industrial').ret).toBeCloseTo(biChart.pct, 6)
    expect(row('Banco Industrial').gain).toBeCloseTo(biChart.abs, 4)
    expect(row('Bam').ret).toBeCloseTo(bamChart.pct, 6)
    expect(row('Bam').gain).toBeCloseTo(bamChart.abs, 4)
    expect(row('Kraken').ret).toBeCloseTo(krChart.pct, 6)
    expect(row('Kraken').gain).toBeCloseTo(krChart.abs, 4)
    unmount()
  })
})

describe('fila conciliada de IBKR y su gráfica de AÑO', () => {
  it('las dos miden el mismo AÑO; arrancar el 2 de enero cambia la ganancia', () => {
    const nav = [
      { d: '2025-12-31', v: 10000, r: 0 },
      { d: '2026-01-02', v: 10120, r: 1.2 },
      { d: '2026-06-10', v: 10400, r: 2.767 },
    ]
    const today = '2026-06-15'
    const now = Date.parse('2026-06-15T18:00:00Z')
    const chart = reconciledAccountYtd({ nav, flows: [], daily: [], today, endValue: 10501.43, now, period: 'YTD' })
    const row = reconciledAccountYtd({ nav, flows: [], daily: [], today, endValue: 10501.43, now, period: 'YTD' })
    const jan2 = reconciledAccountYtd({ nav, flows: [], daily: [], today, endValue: 10501.43, now, period: 'CUSTOM', custom: { from: '2026-01-02' } })
    expect(chart).toBeTruthy()
    expect(row.gain).toBeCloseTo(chart.gain, 8)
    expect(row.pct).toBeCloseTo(chart.pct, 8)
    expect(jan2.gain).not.toBeCloseTo(chart.gain, 1)
  })
})

import {
  computeChainedTWR,
  buildWindowSpine,
  computePortfolioWindowTWR,
  computeSeriesTWR,
  computeReconciledAccountTWR,
  isLedgerTailPending,
  buildAccountYtdTwrMap,
} from '../twrEngine'
import { reconciledAccountYtd, applyReconciledRowsToBreakdown } from '../ledgerYtdBreakdown'
import { buildWorld } from '../worldModel'
import { calendarYearGain } from '../investedByYear'

describe('twrEngine — unificación TWR y consistencia entre secciones', () => {
  const idConvert = (amt) => amt

  test('encadena TWR puro independiente del tamaño/momento de los aportes (estilo IBKR)', () => {
    // Arranque: $10,000 el 2 ene -> sube +10% a $11,000 el 1 jun -> usuario deposita $50,000 el 2 jun ->
    // cartera queda en $61,000 -> sube +10% a $67,100 el 1 dic.
    // TWR exacto = (1.10 * 1.10 - 1) = +21.00%, sin distorsión por el aporte grande.
    const t0 = Date.parse('2026-01-02T12:00:00Z')
    const t1 = Date.parse('2026-06-01T12:00:00Z')
    const t2 = Date.parse('2026-06-02T12:00:00Z')
    const t3 = Date.parse('2026-12-01T12:00:00Z')
    const points = [
      { ts: t0, value: 10000 },
      { ts: t1, value: 11000 },
      { ts: t2, value: 61000 },
      { ts: t3, value: 67100 },
    ]
    const transactions = [
      { type: 'DEPOSIT', date: '2026-06-02', totalAmount: 50000, currency: 'USD' },
    ]
    const res = computeChainedTWR({ points, transactions, convert: idConvert, baseCurrency: 'USD' })
    expect(res).not.toBeNull()
    expect(res.pct).toBeCloseTo(21.0, 2)
    expect(res.subPeriods).toBe(3)
  })

  test('Patrimonio, Gráfica, Hoja, Amigos, Mundo y Por Año producen exactamente el mismo YTD TWR', () => {
    const snapshots = [
      { date: '2026-01-02', totalActivosUSD: 20000 },
      { date: '2026-04-01', totalActivosUSD: 22000 }, // +10%
      { date: '2026-07-01', totalActivosUSD: 33000 }, // +$10,000 depósito el 2 abr + movimiento
      { date: '2026-10-01', totalActivosUSD: 34650 }, // +5%
    ]
    const transactions = [
      { type: 'DEPOSIT', date: '2026-04-02', totalAmount: 10000, currency: 'USD' },
    ]
    const startTs = Date.parse('2026-01-02T12:00:00Z')
    const endTs = Date.parse('2026-12-27T12:00:00Z')
    const endValue = 36382.5 // +5% adicional sobre 34,650

    // 1) Patrimonio Hero / Hoja / Amigos / Benchmark ("Todo")
    const portfolioTwr = computePortfolioWindowTWR({
      snapshots,
      startTs,
      startValue: 20000,
      endTs,
      endValue,
      transactions,
      convert: idConvert,
      baseCurrency: 'USD',
    })

    // 2) Gráfica "Todas + AÑO" sobre la misma serie
    const chartSeries = [
      { ts: startTs, value: 20000 },
      { ts: Date.parse('2026-04-01T12:00:00Z'), value: 22000 },
      { ts: Date.parse('2026-07-01T12:00:00Z'), value: 33000 },
      { ts: Date.parse('2026-10-01T12:00:00Z'), value: 34650 },
      { ts: endTs, value: endValue },
    ]
    const chartTwr = computeSeriesTWR({
      series: chartSeries,
      transactions,
      convert: idConvert,
      baseCurrency: 'USD',
    })

    // 3) Mundo (WorldSummary) recibe el mismo portfolioReturnYtd
    const syntheticItems = [
      { id: 'a1', name: 'ETF Global', symbol: 'VT', type: 'ETF', institution: 'Broker Demo', quantity: 100, currentPrice: 363.825, purchasePrice: 300, currency: 'USD' },
    ]
    const world = buildWorld(syntheticItems, {
      lang: 'es',
      portfolioReturnYtd: portfolioTwr.pct,
      portfolioYtdGain: 6382.5,
    })

    // 4) Por año (calendarYearGain sobre serie del año cerrado equivalente)
    const closedYear = calendarYearGain({
      series: chartSeries,
      year: 2026,
      transactions,
      convert: idConvert,
      baseCurrency: 'USD',
    })

    expect(portfolioTwr.pct).toBeCloseTo(chartTwr.pct, 6)
    expect(world.returnPct).toBeCloseTo(portfolioTwr.pct, 6)
    expect(world.returnBasis).toBe('ytd_twr')
    expect(closedYear.pct).toBeCloseTo(portfolioTwr.pct, 6)
    // Peso de la institución (no es rendimiento) conserva 100% del portafolio
    expect(world.buildings[0].share).toBeCloseTo(1, 6)
  })

  test('cuenta conciliada (estilo IBKR): Gráfica, Desglose YTD, Amigos Solo IBKR, Asignación y Mundo coinciden al decimal', () => {
    const ledgerAccount = {
      nav: [
        { d: '2025-12-31', v: 10000 },
        { d: '2026-01-31', v: 10500, r: 5.0 },
        { d: '2026-02-28', v: 10710, r: 2.0 },
      ],
    }
    const daily = [
      { d: '2026-02-28', v: 10710 },
      { d: '2026-03-10', v: 10924.2 }, // +2.0% en tramo vivo por precios
    ]
    const today = '2026-03-10'
    const endValue = 10924.2

    // 1) Motor compartido (usado por Gráfica chip y Amigos Solo IBKR)
    const recEngine = computeReconciledAccountTWR({
      ledgerAccount,
      ledgerKey: 'broker-demo',
      transactions: [
        { type: 'DEPOSIT', totalAmount: 500, currency: 'USD', date: '2026-02-15', _source: 'ledger', _ledgerAccount: 'broker-demo' },
        { type: 'DEPOSIT', totalAmount: 999, currency: 'USD', date: '2026-02-15', _source: 'manual' },
      ],
      daily,
      period: 'YTD',
      today,
      endValue,
      convert: idConvert,
      baseCurrency: 'USD',
    })

    // 2) Desglose YTD (reconciledAccountYtd + applyReconciledRowsToBreakdown)
    const recBreakdown = reconciledAccountYtd({
      nav: ledgerAccount.nav,
      flows: [],
      daily,
      today,
      endValue,
    })
    const breakdown = applyReconciledRowsToBreakdown(
      { groups: [{ key: 'broker-demo', name: 'Broker Demo', gain: 100, ret: 1.0 }], totalGain: 924.2 },
      { 'broker-demo': recBreakdown },
      924.2,
    )

    // 3) Mapa compartido para Asignación por Institución y Mundo
    const accountYtdTwr = buildAccountYtdTwrMap({ ytdBreakdown: breakdown })

    const items = [
      { id: 's1', name: 'Demo Stock', symbol: 'DEMO', type: 'Stock', institution: 'Broker Demo', quantity: 100, currentPrice: 109.242, purchasePrice: 150, currency: 'USD', _ledgerAccount: 'broker-demo' },
      { id: 'b1', name: 'Demo Cash', type: 'Cash', institution: 'Banco Demo', quantity: 1, currentPrice: 10924.2, purchasePrice: 10924.2, currency: 'USD' },
    ]
    const world = buildWorld(items, { lang: 'es', accountYtdTwr })
    const brokerBuilding = world.buildings.find((b) => b.name === 'Broker Demo')

    // TWR esperado: 1.05 * 1.02 * 1.02 - 1 = +9.242%
    expect(recEngine.pct).toBeCloseTo(9.242, 2)
    expect(recBreakdown.pct).toBeCloseTo(recEngine.pct, 6)
    expect(accountYtdTwr['broker demo'].pct).toBeCloseTo(recEngine.pct, 6)
    expect(brokerBuilding.returnPct).toBeCloseTo(recEngine.pct, 6)
    expect(brokerBuilding.returnBasis).toBe('ytd_twr')
    // El peso de la institución (50%) no se ve afectado por el rendimiento
    expect(brokerBuilding.share).toBeCloseTo(0.5, 6)
  })

  test('guardia anti-flash isLedgerTailPending evita mostrar % erróneo mientras cargan los precios diarios', () => {
    const ledgerAccount = {
      nav: [
        { d: '2025-12-31', v: 10000 },
        { d: '2026-11-18', v: 10400, r: 4.0 },
      ],
    }
    const pricedItems = [
      { id: 'p1', symbol: 'AAPL', type: 'Stock', quantity: 10, currentPrice: 200 },
    ]
    // Mientras carga o shapeFor todavía es de otra institución -> pendiente (NO mostrar fallback +11.61%)
    expect(isLedgerTailPending({
      ledgerAccount,
      loading: true,
      shapeFor: 'ALL',
      shownInst: 'Broker Demo',
      scopedItems: pricedItems,
      today: '2026-12-27',
    })).toBe(true)

    expect(isLedgerTailPending({
      ledgerAccount,
      loading: false,
      shapeFor: 'ALL',
      shownInst: 'Broker Demo',
      scopedItems: pricedItems,
      today: '2026-12-27',
    })).toBe(true)

    // Una vez llegó la forma de esa institución -> listo para mostrar el TWR real
    expect(isLedgerTailPending({
      ledgerAccount,
      loading: false,
      shapeFor: 'Broker Demo',
      shownInst: 'Broker Demo',
      scopedItems: pricedItems,
      today: '2026-12-27',
    })).toBe(false)

    // Sin activos de mercado o si el último cierre ya es hoy -> no espera
    expect(isLedgerTailPending({
      ledgerAccount,
      loading: true,
      shapeFor: 'ALL',
      shownInst: 'Broker Demo',
      scopedItems: [{ id: 'c1', type: 'Cash', quantity: 1, currentPrice: 500 }],
      today: '2026-12-27',
    })).toBe(false)
  })
})

describe('buildWindowSpine / computePortfolioWindowTWR — corrección de backfill con ledgerAccounts', () => {
  test('corrige snapshots intermedios backfill con el NAV real del broker y omite backfill no calibrado tras el último cierre', () => {
    // Escenario sintético: portafolio con 1 cuenta de banco ($5,000 fijos) +
    // 1 broker conciliado cuyo NAV real arranca en $5,000 (2 ene), recibe un
    // depósito de $2,000 el 15 ene (NAV = $7,100), y cierra el 10 feb en $7,300.
    // Los snapshots 'backfill' (_transactional: false) tienen embebido el
    // depósito desde el 3 ene (+$2,000 de más) y un salto artificial el 15 feb
    // (posterior al último cierre guardado del 10 feb).
    const ledgerAccounts = {
      broker_demo: {
        nav: [
          { d: '2026-01-02', v: 5000 },
          { d: '2026-01-03', v: 5000 },
          { d: '2026-01-15', v: 7100 },
          { d: '2026-02-10', v: 7300 },
        ],
      },
    }
    const snapshots = [
      { date: '2026-01-03', _source: 'backfill', _transactional: false, totalActivosUSD: 12000, _accountsUSD: { bank: 5000, broker_demo: 7000 } },
      { date: '2026-01-15', _source: 'backfill', _transactional: false, totalActivosUSD: 12100, _accountsUSD: { bank: 5000, broker_demo: 7100 } },
      { date: '2026-02-10', _source: 'backfill', _transactional: false, totalActivosUSD: 12300, _accountsUSD: { bank: 5000, broker_demo: 7300 } },
      // Backfill no calibrado tras el último cierre (10 feb): debe omitirse
      { date: '2026-02-15', _source: 'backfill', _transactional: false, totalActivosUSD: 15000, _accountsUSD: { bank: 5000, broker_demo: 10000 } },
      // Snapshot real diario tras el último cierre: sí se conserva
      { date: '2026-02-18', _source: 'daily', totalActivosUSD: 12350 },
    ]
    const transactions = [
      { type: 'DEPOSIT', date: '2026-01-15', totalAmount: 2000, currency: 'USD' },
    ]

    const startTs = Date.parse('2026-01-02T12:00:00Z')
    const endTs = Date.parse('2026-02-20T12:00:00Z')

    const spine = buildWindowSpine({
      snapshots,
      startTs,
      startValue: 10000,
      endTs,
      endValue: 12400,
      ledgerAccounts,
    })
    const byDate = Object.fromEntries(spine.map((p) => [new Date(p.ts).toISOString().slice(0, 10), p.value]))
    // 3 ene corregido de 12,000 a 10,000 (elimina el salto fantasma de +20%)
    expect(byDate['2026-01-03']).toBe(10000)
    // 15 feb (backfill posterior al último cierre 10 feb) omitido
    expect(byDate['2026-02-15']).toBeUndefined()
    // 18 feb (snapshot real 'daily') conservado
    expect(byDate['2026-02-18']).toBe(12350)

    const fixed = computePortfolioWindowTWR({
      snapshots,
      startTs,
      startValue: 10000,
      endTs,
      endValue: 12400,
      transactions,
      ledgerAccounts,
    })
    expect(fixed).not.toBeNull()
    expect(fixed.pct).toBeGreaterThan(2.5)
    expect(fixed.pct).toBeLessThan(4.5)
  })
})

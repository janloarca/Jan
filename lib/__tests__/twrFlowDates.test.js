import { computeChainedTWR, computePortfolioWindowTWR, computeSeriesTWR } from '../twrEngine'
import { calendarYearGain } from '../investedByYear'
import { buildReportData } from '../reportData'

// Datos sintéticos.
const T = (s) => Date.parse(s)
const flow = (date, totalAmount, type = 'DEPOSIT') => ({ type, date, totalAmount, currency: 'USD' })

describe('TWR compartido: el flujo entra en el tramo de su propio día', () => {
  test('gráfica y año cerrado con snapshots a medianoche UTC coinciden con el TWR del portafolio', () => {
    // 10,000 -> +10% = 11,000; aporte de 5,000 el 1 jun -> 16,000; +5% -> 16,800.
    const series = [
      { date: '2025-12-31', value: 10000 },
      { date: '2026-06-01', value: 16000 },
      { date: '2026-12-31', value: 16800 },
    ].map((p) => ({ ts: T(p.date + 'T00:00:00Z'), value: p.value }))
    const transactions = [flow('2026-06-01', 5000)]
    expect(computeSeriesTWR({ series, transactions }).pct).toBeCloseTo(15.5, 8)
    const year = calendarYearGain({ series, year: 2026, transactions })
    expect(year.pct).toBeCloseTo(15.5, 8)
    expect(year.abs).toBeCloseTo(1800, 8)
  })

  test('un retiro en el día de un snapshot a medianoche se netea en ese snapshot', () => {
    // 10,000 -> +10% = 11,000; retiro de 1,000 -> 10,000; +5% -> 10,500.
    const series = [
      { ts: T('2025-12-31T00:00:00Z'), value: 10000 },
      { ts: T('2026-06-01T00:00:00Z'), value: 10000 },
      { ts: T('2026-12-31T00:00:00Z'), value: 10500 },
    ]
    expect(calendarYearGain({ series, year: 2026, transactions: [flow('2026-06-01', 1000, 'WITHDRAWAL')] }).pct)
      .toBeCloseTo(15.5, 8)
  })

  test('el año cerrado no resta de nuevo el aporte que ya contenía el ancla', () => {
    for (const withMiddle of [false, true]) {
      const series = [
        { date: '2025-12-31', value: 10000 },
        ...(withMiddle ? [{ date: '2026-06-01', value: 10500 }] : []),
        { date: '2026-12-31', value: 11000 },
      ].map((p) => ({ ts: T(p.date + 'T00:00:00Z'), value: p.value }))
      const r = calendarYearGain({ series, year: 2026, transactions: [flow('2025-12-31', 1000)] })
      expect(r.pct).toBeCloseTo(10, 8)
      expect(r.abs).toBeCloseTo(1000, 8)
    }
  })

  test.each(['2026-12-29T00:00:00.000Z', '2026-12-29T06:30:00.000Z', '2026-12-29T11:59:59.000Z', '2026-12-29T12:00:00.000Z', '2026-12-29T18:00:00.000Z'])(
    'el aporte de hoy se netea a cualquier hora (%s)',
    (now) => {
      const snapshots = [
        { date: '2026-12-01', totalActivosUSD: 10000, _source: 'daily' },
        { date: '2026-12-10', totalActivosUSD: 10000, _source: 'daily' },
      ]
      const transactions = [flow('2026-12-29', 1000)]
      for (const ss of [[], snapshots]) {
        const r = computePortfolioWindowTWR({
          snapshots: ss, startTs: T('2026-12-01T00:00:00Z'), startValue: 10000,
          endTs: T(now), endValue: 11000, transactions,
        })
        expect(r.pct).toBeCloseTo(0, 8)
      }
      const report = buildReportData({
        items: [], transactions, snapshots, netWorth: 11000, totalAssets: 11000,
        period: 'month', now: new Date(now),
      })
      expect(report.kpis.periodReturn.pct).toBeCloseTo(0, 8)
      expect(report.kpis.periodReturn.abs).toBeCloseTo(0, 8)
    },
  )

  test('no incluye flujos de días posteriores al cierre', () => {
    const points = [
      { ts: T('2026-12-01T00:00:00Z'), value: 10000 },
      { ts: T('2026-12-28T09:00:00Z'), value: 11000 },
    ]
    expect(computeChainedTWR({ points, transactions: [flow('2026-12-29', 1000)] }).pct).toBeCloseTo(10, 8)
  })
})

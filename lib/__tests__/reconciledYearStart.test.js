// Cambio de año: el 1 de enero (UTC) la gráfica AÑO y MES de una cuenta
// conciliada tiene que arrancar en el cierre del 31 de diciembre, igual que
// el 2 de enero. Datos sintéticos.
const { buildReconciledView } = require('../ledgerSeries')

function nav2026() {
  const nav = []
  for (let m = 0; m < 12; m++) {
    for (let d = 1; d <= new Date(Date.UTC(2026, m + 1, 0)).getUTCDate(); d++) {
      const dt = new Date(Date.UTC(2026, m, d))
      if (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) continue
      nav.push({ d: dt.toISOString().slice(0, 10), v: 10000 + nav.length * 5, f: 'd' })
    }
  }
  return nav
}

describe('cuenta conciliada el primer día de la ventana', () => {
  const nav = nav2026()
  const dec31 = nav[nav.length - 1]

  test.each(['YTD', 'MTD'])('%s el 1 ene 2027 arranca en el cierre del 31 dic', (period) => {
    const v = buildReconciledView({ nav, flows: [], daily: [], period, today: '2027-01-01', endValue: 11600 })
    expect(v.points.length).toBeGreaterThanOrEqual(2)
    expect(v.points[0].d).toBe('2026-12-31')
    expect(v.points[0].v).toBe(dec31.v)
    expect(v.points[v.points.length - 1].d).toBe('2027-01-01')
    expect(v.gain).toBeCloseTo(11600 - dec31.v, 6)
    expect(v.twr.pct).toBeCloseTo(((11600 / dec31.v) - 1) * 100, 6)
  })

  test.each(['YTD', 'MTD'])('%s el 1 ene 2027 sin cambio de valor da 0, no el año anterior', (period) => {
    const v = buildReconciledView({ nav, flows: [], daily: [], period, today: '2027-01-01', endValue: dec31.v })
    expect(v.points[0].d).toBe('2026-12-31')
    expect(v.gain).toBeCloseTo(0, 6)
    expect(v.twr.pct).toBeCloseTo(0, 6)
  })

  test('el 2 ene 2027 sigue arrancando en el 31 dic', () => {
    const v = buildReconciledView({ nav, flows: [], daily: [], period: 'YTD', today: '2027-01-02', endValue: 11600 })
    expect(v.points[0].d).toBe('2026-12-31')
    expect(v.gain).toBeCloseTo(11600 - dec31.v, 6)
  })

  test('MES el día 1 de un mes cualquiera arranca en el cierre del mes anterior', () => {
    const v = buildReconciledView({ nav, flows: [], daily: [], period: 'MTD', today: '2026-12-01', endValue: 11600 })
    expect(v.points.length).toBeGreaterThanOrEqual(2)
    expect(v.points[0].d).toBe('2026-11-30')
  })

  test('una cuenta que empieza el mismo 1 de enero conserva su único punto', () => {
    const v = buildReconciledView({
      nav: [{ d: '2027-01-01', v: 5000, f: 'd' }], flows: [], daily: [], period: 'YTD', today: '2027-01-01', endValue: 5000,
    })
    expect(v.points.length).toBe(1)
    expect(v.points[0].d).toBe('2027-01-01')
  })
})

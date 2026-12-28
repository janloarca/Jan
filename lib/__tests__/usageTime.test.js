import {
  isoWeekId,
  isIdle,
  pickActiveFeature,
  sanitizeFlush,
  IDLE_MS,
} from '../usageTime'
import { aggregateWeek, previousIsoWeekId } from '../usageAggregate'
import { canReadUsageReport } from '../usageAccess'
import { productFromPath, chartFeatureForPeriod, defaultFeatureForPath } from '../usageCatalog'

describe('semana ISO y producto por ruta', () => {
  test('el 27 dic 2026 cae en 2026-W52', () => {
    expect(isoWeekId(new Date('2026-12-27T12:00:00Z'))).toBe('2026-W52')
  })

  test('la semana anterior de 2026-W01 es 2025-W52', () => {
    expect(previousIsoWeekId('2026-W01')).toBe('2025-W52')
  })

  test('cada producto sale de su ruta', () => {
    expect(productFromPath('/dashboard')).toBe('networth')
    expect(productFromPath('/finances')).toBe('flow')
    expect(productFromPath('/spreadsheet')).toBe('spreadsheet')
    expect(productFromPath('/friends')).toBe('friends')
    expect(productFromPath('/world')).toBe('world')
    expect(productFromPath('/costs')).toBe('networth')
    expect(defaultFeatureForPath('/costs')).toBe('networth.costs-page')
    expect(chartFeatureForPeriod('YTD')).toBe('networth.chart.ytd')
    expect(chartFeatureForPeriod('1W')).toBe('networth.chart.1w')
  })
})

describe('tiempo activo: inactividad y una sola función', () => {
  test('a los 60 s sin actividad ya está inactivo', () => {
    expect(isIdle(0, IDLE_MS - 1)).toBe(false)
    expect(isIdle(0, IDLE_MS)).toBe(true)
  })

  test('gana la marca más profunda, y un overlay gana sobre todo', () => {
    const candidates = [
      { id: 'networth.allocation', depth: 4, visible: true, area: 900 },
      { id: 'networth.allocation.sector', depth: 6, visible: true, area: 400 },
      { id: 'networth.hero', depth: 3, visible: true, area: 800 },
    ]
    expect(pickActiveFeature(candidates)).toBe('networth.allocation.sector')
    expect(pickActiveFeature(candidates, 'networth.import')).toBe('networth.import')
  })

  test('una marca invisible o desconocida no cuenta', () => {
    expect(pickActiveFeature([
      { id: 'networth.hero', depth: 9, visible: false, area: 999 },
      { id: 'not-a-feature', depth: 10, visible: true, area: 999 },
    ])).toBe(null)
  })
})

describe('saneado del lote: solo ids conocidos, sin texto libre', () => {
  test('tira montos, nombres y funciones inventadas', () => {
    const clean = sanitizeFlush({
      week: '2026-W52',
      products: { networth: { ms: 1500, opens: 1 }, hack: { ms: 9 } },
      features: {
        'networth.chart': { ms: 1200, opens: 1, interactions: 3 },
        'AAPL': { ms: 9999, opens: 1 },
        'networth.hero': { ms: 100, opens: 1, interactions: 1, amount: 50000, name: 'Cuenta' },
      },
      email: 'persona@example.com',
      netWorth: 123456,
    })
    expect(clean.ok).toBe(true)
    expect(clean.products).toEqual({ networth: { ms: 1500, opens: 1 } })
    expect(clean.features['networth.chart']).toEqual({ ms: 1200, opens: 1, interactions: 3 })
    expect(clean.features.AAPL).toBeUndefined()
    expect(clean.features['networth.hero'].amount).toBeUndefined()
    expect(JSON.stringify(clean)).not.toMatch(/persona@example.com|50000|Cuenta|123456/)
  })

  test('demo se ignora entero', () => {
    expect(sanitizeFlush({ demo: true, features: { 'networth.hero': { ms: 5000 } } }).demo).toBe(true)
  })

  test('un cubo se recorta al tope', () => {
    const clean = sanitizeFlush({
      week: '2026-W52',
      features: { 'networth.hero': { ms: 99 * 60 * 1000, opens: 9999, interactions: 9999 } },
    })
    expect(clean.features['networth.hero'].ms).toBe(10 * 60 * 1000)
    expect(clean.features['networth.hero'].opens).toBe(500)
  })
})

describe('reporte semanal agregado', () => {
  test('suma tiempo y cuenta personas distintas, sin uid', () => {
    const report = aggregateWeek([
      {
        products: { networth: { ms: 1000, opens: 1 } },
        features: { 'networth.chart': { ms: 800, opens: 1, interactions: 2 } },
      },
      {
        products: { networth: { ms: 500, opens: 1 }, flow: { ms: 200, opens: 1 } },
        features: { 'networth.chart': { ms: 100, opens: 1, interactions: 1 }, 'flow.page': { ms: 200, opens: 1, interactions: 0 } },
      },
    ], '2026-W52')
    expect(report.uniqueUsers).toBe(2)
    const chart = report.features.find((f) => f.id === 'networth.chart')
    expect(chart.ms).toBe(900)
    expect(chart.users).toBe(2)
    expect(chart.interactions).toBe(3)
    const networth = report.products.find((p) => p.id === 'networth')
    expect(networth.users).toBe(2)
    expect(JSON.stringify(report)).not.toMatch(/uid|email|@/)
  })

  test('Amigos: tiempo por función y retorno contra la semana anterior, sin uid', () => {
    const report = aggregateWeek([
      { uid: 'a', products: { friends: { ms: 4000, opens: 1 } }, features: { 'friends.groups': { ms: 2500, opens: 1, interactions: 1 }, 'friends.personal-card': { ms: 1500, opens: 1, interactions: 0 } } },
      { uid: 'b', products: { friends: { ms: 1000, opens: 1 } }, features: { 'friends.global-ranking': { ms: 1000, opens: 1, interactions: 2 } } },
    ], '2026-W53', [
      { uid: 'a', products: { friends: { ms: 800, opens: 1 } }, features: { 'friends.page': { ms: 800, opens: 1, interactions: 0 } } },
    ])
    expect(report.friends.users).toBe(2)
    expect(report.friends.returningUsers).toBe(1)
    expect(report.friends.returnRate).toBeCloseTo(0.5)
    expect(report.friends.features[0].id).toBe('friends.groups')
    expect(JSON.stringify(report)).not.toMatch(/"uid"|email|@/)
  })
})

describe('quién lee el reporte', () => {
  test('el dueño entra; un usuario cualquiera no', () => {
    expect(canReadUsageReport({ email: 'jan@chispu.xyz' }, {})).toBe(true)
    expect(canReadUsageReport({ email: 'otra@example.com', uid: 'abc' }, {})).toBe(false)
  })

  test('un asistente entra por la lista de entorno', () => {
    expect(canReadUsageReport(
      { email: 'asistente@chispu.xyz' },
      { USAGE_REPORT_EMAILS: 'asistente@chispu.xyz, otro@chispu.xyz' }
    )).toBe(true)
  })
})

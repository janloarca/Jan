// 22 dic 2026. Tramo vivo de una cuenta conciliada medido con su forma diaria
// cuando el archivo del broker se quedó atrás. Datos SINTÉTICOS.
import { buildReconciledView, priceTailGrowth } from '../ledgerSeries'
import { reconciledAccountYtd, applyReconciledRowsToBreakdown } from '../ledgerYtdBreakdown'
import { attributeYtd } from '../ytdAttribution'

const nav = [
  { d: '2025-12-31', v: 1000, r: 0, f: 'd' },
  { d: '2026-01-02', v: 1010, r: 1, f: 'd' },
  { d: '2026-01-05', v: 1000, r: -0.990099, f: 'd' },
]
// Forma diaria: cantidad de hoy × cierre. Sube 2% del 5 al 7 de enero.
const daily = [
  { d: '2026-01-02', v: 5000 },
  { d: '2026-01-05', v: 4950 },
  { d: '2026-01-06', v: 4999.5 },
  { d: '2026-01-07', v: 5049 },
]
const today = '2026-01-07'
const now = Date.parse('2026-01-07T20:00:00Z')
// Valor vivo inflado por un depósito NO registrado (+200).
const liveInflated = 1200

describe('priceTailGrowth', () => {
  it('mide el retorno de la forma desde el último cierre guardado', () => {
    expect(priceTailGrowth(daily, [], '2026-01-05', today)).toBeCloseTo(5049 / 4950, 10)
  })
  it('sin forma, o sin días después del cierre, devuelve null', () => {
    expect(priceTailGrowth([], [], '2026-01-05', today)).toBeNull()
    expect(priceTailGrowth(daily.filter((p) => p.d <= '2026-01-05'), [], '2026-01-05', today)).toBeNull()
  })
  it('con flujos registrados después del cierre devuelve null (comportamiento de siempre)', () => {
    expect(priceTailGrowth(daily, [{ date: '2026-01-06', amount: 200 }], '2026-01-05', today)).toBeNull()
  })
})

describe('AÑO de la cuenta conciliada con el archivo atrasado', () => {
  const base = { nav, flows: [], period: 'YTD', today, now }
  it('sin la forma, el depósito no registrado se lee como ganancia (comportamiento anterior)', () => {
    const v = buildReconciledView({ ...base, daily: [], endValue: liveInflated })
    expect(v.twr.pct).toBeCloseTo((1.01 * 0.990099 * (1200 / 1000) - 1) * 100, 3)
  })
  it('con la forma, el tramo vivo sigue los precios y el depósito no entra al %', () => {
    const v = buildReconciledView({ ...base, daily, endValue: liveInflated })
    expect(v.twr.live.src).toBe('prices')
    expect(v.twr.pct).toBeCloseTo((1.01 * 0.990099 * (5049 / 4950) - 1) * 100, 3)
    // El $ no inventa depósitos: sigue siendo valor vivo − arranque − flujos.
    expect(v.gain).toBeCloseTo(1200 - v.points[0].v, 6)
  })
  it('si la forma falta, cae al cálculo de siempre (sin NaN ni vacío)', () => {
    const a = buildReconciledView({ ...base, daily: [], endValue: liveInflated })
    const b = buildReconciledView({ ...base, daily: daily.filter((p) => p.d < '2026-01-05'), endValue: liveInflated })
    expect(b.twr.pct).toBe(a.twr.pct)
    expect(Number.isFinite(b.twr.pct)).toBe(true)
  })
  it('con un flujo registrado después del cierre se queda el cálculo de siempre', () => {
    const flows = [{ date: '2026-01-06', amount: 200 }]
    const a = buildReconciledView({ ...base, flows, daily: [], endValue: liveInflated })
    const b = buildReconciledView({ ...base, flows, daily, endValue: liveInflated })
    expect(b.twr.pct).toBe(a.twr.pct)
  })
  it('priceTail: false reproduce el cálculo anterior', () => {
    const a = buildReconciledView({ ...base, daily: [], endValue: liveInflated })
    const b = buildReconciledView({ ...base, daily, endValue: liveInflated, priceTail: false })
    expect(b.twr.pct).toBe(a.twr.pct)
  })
})

describe('rangos que empiezan dentro del tramo vivo', () => {
  it('1S se mide con la forma, no con la serie calibrada al valor vivo inflado', () => {
    const v = buildReconciledView({ nav, flows: [], daily, period: '1W', today, now, endValue: liveInflated })
    // E = 7 ene, inicio = 31 dic (cierre guardado): retornos del broker + tramo por precios.
    expect(v.twr.pct).toBeCloseTo((1.01 * 0.990099 * (5049 / 4950) - 1) * 100, 3)
  })
})

describe('cuando la serie guardada ya llega al fin, nada cambia', () => {
  it('mismo resultado con y sin forma', () => {
    const full = [...nav, { d: '2026-01-06', v: 1010, r: 1, f: 'd' }, { d: '2026-01-07', v: 1020, r: 0.990099, f: 'd' }]
    for (const period of ['DAY', '1W', '1M', 'MTD', 'YTD', 'ALL']) {
      const a = buildReconciledView({ nav: full, flows: [], daily, period, today, now, endValue: 1020, priceTail: false })
      const b = buildReconciledView({ nav: full, flows: [], daily, period, today, now, endValue: 1020 })
      expect(b.twr?.pct ?? null).toBe(a.twr?.pct ?? null)
    }
  })
})

describe('desglose del YTD: fila conciliada y «Sin atribuir»', () => {
  const accounts = [
    { key: 'ibkr', name: 'Broker', start: 1000, endVal: 1200, flow: 0, flowBase: 0 },
    { key: 'otra', name: 'Otra', start: 500, endVal: 520, flow: 0, flowBase: 0 },
  ]
  const headlineGain = 220
  const bd = attributeYtd({ accounts, portfolioStart: 1500, headlineGain })

  it('la fila conciliada muestra el TWR de AÑO de su gráfica y el $ conciliado', () => {
    const rec = reconciledAccountYtd({ nav, flows: [], daily, today, now, endValue: liveInflated })
    const chart = buildReconciledView({ nav, flows: [], daily, period: 'YTD', today, now, endValue: liveInflated })
    expect(rec.pct).toBe(chart.twr.pct)
    const out = applyReconciledRowsToBreakdown(bd, { ibkr: rec }, headlineGain)
    const row = out.groups.find((g) => g.key === 'ibkr')
    expect(row.ret).toBeCloseTo(chart.twr.pct, 10)
    expect(row.gain).toBeCloseTo(chart.gain, 10)
    const other = out.groups.find((g) => g.key === 'otra')
    expect(other).toEqual(bd.groups.find((g) => g.key === 'otra'))
  })

  it('filas + «Sin atribuir» = YTD del encabezado, con una sola fila «Sin atribuir»', () => {
    const rec = reconciledAccountYtd({ nav, flows: [], daily, today, now, endValue: liveInflated })
    const out = applyReconciledRowsToBreakdown(bd, { ibkr: rec }, headlineGain)
    const sum = out.groups.reduce((s, g) => s + g.gain, 0)
    expect(sum).toBeCloseTo(headlineGain, 8)
    const residual = out.groups.filter((g) => g.isUnexplained)
    if (Math.abs(headlineGain - out.groups.filter((g) => !g.isUnexplained).reduce((s, g) => s + g.gain, 0)) >= 1) {
      expect(residual).toHaveLength(1)
    } else {
      expect(residual).toHaveLength(0)
    }
    expect(out.totalGain).toBe(headlineGain)
  })

  it('sin cuentas conciliadas devuelve el mismo desglose', () => {
    expect(applyReconciledRowsToBreakdown(bd, null, headlineGain)).toBe(bd)
    expect(applyReconciledRowsToBreakdown(bd, {}, headlineGain)).toBe(bd)
    expect(applyReconciledRowsToBreakdown(bd, { inexistente: { pct: 1, gain: 1 } }, headlineGain)).toBe(bd)
  })
})

/** @jest-environment node */
// El YTD conciliado de AÑO ancla en el cierre del 31 dic. Si el encabezado
// arranca el 1 de enero, esa ganancia ya está dentro del arranque: mostrarla
// en la fila y cancelarla en «Sin atribuir» deja el total en $0.00 aunque la
// fila diga que IBKR ganó. La fila del desglose mide la ventana del encabezado.
import { buildReconciledView } from '../ledgerSeries'
import { reconciledAccountYtd, applyReconciledRowsToBreakdown } from '../ledgerYtdBreakdown'
import { attributeYtd } from '../ytdAttribution'

const nav = [
  { d: '2026-12-31', v: 2668.97 },
  { d: '2027-01-01', v: 2684.45 },
]
const today = '2027-01-01'
const live = 2684.45
const now = Date.parse('2027-01-01T18:00:00Z')

describe('fila conciliada alineada a la ventana del encabezado', () => {
  it('desde el 31 dic IBKR ganó $15.48; desde el 1 ene, con el encabezado, la ganancia es 0', () => {
    const broker = buildReconciledView({ nav, flows: [], daily: [], period: 'YTD', today, endValue: live, now })
    expect(broker.gain).toBeCloseTo(15.48, 2)
    const header = reconciledAccountYtd({
      nav, flows: [], daily: [], today, endValue: live, now,
      period: 'CUSTOM', custom: { from: '2027-01-01' },
    })
    expect(header).toBeTruthy()
    expect(Math.abs(header.gain)).toBeLessThan(0.05)
  })

  it('con la ganancia de la ventana del encabezado, el total $0 no cancela a IBKR', () => {
    const header = reconciledAccountYtd({
      nav, flows: [], daily: [], today, endValue: live, now,
      period: 'CUSTOM', custom: { from: '2027-01-01' },
    })
    const bd = attributeYtd({
      accounts: [{ key: 'ibkr', name: 'Interactive Brokers', start: live, endVal: live, flow: 0, flowBase: 0 }],
      portfolioStart: live,
      headlineGain: 0,
    })
    const out = applyReconciledRowsToBreakdown(bd, { ibkr: header }, 0)
    const ibkr = out.groups.find((g) => g.key === 'ibkr')
    expect(Math.abs(ibkr.gain)).toBeLessThan(0.05)
    const residual = out.groups.find((g) => g.isUnexplained)
    if (residual) expect(Math.abs(residual.gain)).toBeLessThan(1)
    const sum = out.groups.reduce((s, g) => s + g.gain, 0)
    expect(sum).toBeCloseTo(0, 6)
  })
})

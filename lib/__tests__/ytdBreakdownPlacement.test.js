/**
 * El desglose del YTD se abre al tocar el % de YTD en la card del patrimonio,
 * como hoja/modal, no como una fila extra del grid.
 */
import fs from 'fs'
import path from 'path'

const read = (p) => fs.readFileSync(path.join(__dirname, '../../', p), 'utf8')
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('desglose del YTD: colocación en el tablero', () => {
  const page = strip(read('app/dashboard/page.jsx'))
  const card = strip(read('components/dashboard/NetWorthCard.jsx'))
  const section = strip(read('components/dashboard/YtdBreakdownSection.jsx'))

  it('la card del patrimonio monta la hoja; el grid ya no inserta una fila de desglose', () => {
    expect(card).toMatch(/<YtdBreakdownSection/)
    expect(page).not.toMatch(/<YtdBreakdownSection/)
    const gridStart = page.indexOf('stagger-1 grid grid-cols-1 gap-4 sm:gap-6')
    expect(gridStart).toBeGreaterThan(0)
    const networth = page.indexOf('<NetWorthCard', gridStart)
    const chart = page.indexOf('<PortfolioGrowthChart', gridStart)
    expect(networth).toBeGreaterThan(gridStart)
    expect(chart).toBeGreaterThan(networth)
  })

  it('la hoja es un diálogo accesible, no un panel anidado en el grid', () => {
    expect(section).toMatch(/DetailSheet/)
    expect(section).toMatch(/id=\{YTD_BREAKDOWN_ID\}/)
    expect(section).not.toMatch(/AccountTermsTable[\s\S]*NetWorthCard/)
    expect(card).not.toMatch(/Ver desglose del YTD/)
    expect(card).toMatch(/aria-controls="ytd-breakdown"/)
    const sheet = strip(read('components/ui/DetailSheet.jsx'))
    expect(sheet).toMatch(/createPortal/)
    expect(sheet).toMatch(/items-center/)
    expect(sheet).not.toMatch(/items-end/)
    expect(sheet).toMatch(/document\.body/)
  })

  it('la i del desglose guarda la metodología y el arranque del año', () => {
    expect(section).toMatch(/Cómo se calcula este desglose/)
    expect(section).toMatch(/Arranque del año \(solo activos\)/)
    expect(section).toMatch(/Valor inicial del año/)
    expect(section).toMatch(/Las transferencias entre cuentas propias se netean/)
  })
})

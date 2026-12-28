/**
 * Hero del patrimonio: composición en bloque aparte, HOY/YTD en una línea,
 * arranque del año oculto pero no borrado.
 */
import fs from 'fs'
import path from 'path'
import { COMPOSITION_ORDER } from '../../lib/netWorthComposition'

const card = fs.readFileSync(path.join(__dirname, '../../components/dashboard/NetWorthCard.jsx'), 'utf8')
const composition = fs.readFileSync(path.join(__dirname, '../../lib/netWorthComposition.js'), 'utf8')
const compositionCard = fs.readFileSync(path.join(__dirname, '../../components/dashboard/NetWorthCompositionCard.jsx'), 'utf8')

describe('hero del patrimonio', () => {
  it('la composición se lee Bonos, Acciones, Cripto, Caja & Bancos', () => {
    expect(COMPOSITION_ORDER).toEqual(['bonds', 'stocks', 'crypto', 'banks'])
  })

  it('el colapso a "Otros" sigue decidiéndose por valor, antes de reordenar', () => {
    const sortByValue = composition.indexOf('.sort((a, b) => b.value - a.value)')
    const collapse = composition.indexOf('if (segs.length > 5)')
    const reorder = composition.indexOf('COMPOSITION_ORDER.indexOf')
    expect(sortByValue).toBeGreaterThan(0)
    expect(collapse).toBeGreaterThan(sortByValue)
    expect(reorder).toBeGreaterThan(collapse)
  })

  it('no se quitó ninguna pieza: se reubicó', () => {
    for (const piece of ['moversTitle', 'staleSessionNote', "'Disponible'", 'ytdAnchorIgnored', 'scopedView', 'QUICK_CURRENCIES']) {
      expect(card).toContain(piece)
    }
    expect(card).toMatch(/NetWorthCompositionCard/)
    expect(card).toMatch(/DayMoversSheet/)
    expect(card).toMatch(/YtdBreakdownSection/)
    expect(card).toMatch(/Arranque del año \(solo activos\)/)
    expect(card).toMatch(/hidden/)
    expect(compositionCard).toMatch(/Composición/)
    expect(card).toMatch(/lg:grid-cols-\[minmax\(0,1\.2fr\)_minmax\(260px,0\.8fr\)\]/)
    expect(compositionCard).toMatch(/lg:grid-cols-1/)
    expect(card).not.toMatch(/Ver desglose del YTD/)
    expect(card).not.toMatch(/HOY \(TOTAL\)/)
  })
})

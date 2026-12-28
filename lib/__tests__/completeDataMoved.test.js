/**
 * Patrimonio ya no muestra el aviso ni la card de sugerencias: esas dos
 * superficies viven en Completar información, detrás de Nuevo / Agregar.
 */
import fs from 'fs'
import path from 'path'
import { dashboardActionGroups } from '../dashboardActions'

const read = (p) => fs.readFileSync(path.join(__dirname, '../..', p), 'utf8')

describe('datos por completar viven en Agregar, no en Patrimonio', () => {
  const page = read('app/dashboard/page.jsx')
  const tour = read('components/dashboard/OnboardingTour.jsx')
  const mobile = read('components/dashboard/MobileNav.jsx')

  it('el tablero no monta la card de sugerencias ni el aviso junto a los precios', () => {
    expect(page).not.toMatch(/<ChispuSuggestions/)
    expect(page).not.toMatch(/SUGG-01/)
    expect(page).not.toMatch(/datos por completar/)
    expect(page).toMatch(/Actualizado hoy/)
  })

  it('Completar información recibe la misma lista de hallazgos que el conteo', () => {
    expect(page).toMatch(/<EnrichModal[\s\S]*findings=\{suggestionFindings\}/)
    expect(page).toMatch(/onReviewAll=\{handleOpenReview\}/)
    expect(page).toMatch(/openingDepositDateFix/)
  })

  it('el menú Nuevo no ofrece Revisar datos y Completar información a la vez', () => {
    const groups = dashboardActionGroups({
      lang: 'es',
      onReview: () => {},
      onEnrich: () => {},
      enrichGapCount: 3,
    })
    expect(groups.data.find((a) => a.key === 'review')).toBeUndefined()
    expect(groups.extra.find((a) => a.key === 'enrich').badge).toBe(3)
  })

  it('sin Completar información, Revisar datos sigue existiendo para la tarjeta de acciones', () => {
    const groups = dashboardActionGroups({ lang: 'es', onReview: () => {} })
    expect(groups.data.find((a) => a.key === 'review')).toBeTruthy()
  })

  it('el tour ya no apunta a una card que el tablero no monta', () => {
    expect(tour).not.toMatch(/SUGG-01/)
    expect(tour).toMatch(/header-new/)
  })

  it('en el teléfono Completar información está en Agregar, no duplicada en Más', () => {
    expect(mobile).toMatch(/t\('Completar información', 'Complete your data'\)/)
    const moreBlock = mobile.slice(mobile.indexOf('moreOpen &&'))
    expect(moreBlock).not.toMatch(/label: t\('Completar información'/)
  })

  it('el conteo no aparece en los botones exteriores de Nuevo ni Agregar', () => {
    const header = read('components/dashboard/Header.jsx')
    expect(header).not.toMatch(/enrichGapCount > 99/)
    expect(mobile).not.toMatch(/enrichGapCount > 99/)
    expect(header).toMatch(/it\.badge/)
  })
})

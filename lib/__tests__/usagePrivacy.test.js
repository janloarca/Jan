/**
 * @jest-environment node
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..', '..')
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')

describe('la política de privacidad describe la medición de uso', () => {
  const src = read('app/privacy/page.jsx')

  test('está en inglés y en español', () => {
    expect(src).toContain('Product usage:')
    expect(src).toContain('Uso del producto:')
    expect(src).toContain('December 28, 2026')
    expect(src).toContain('28 de diciembre de 2026')
  })

  test('dice qué NO se recolecta y cómo apagarlo', () => {
    expect(src).toMatch(/never includes amounts/)
    expect(src).toMatch(/nunca incluye montos/)
    expect(src).toMatch(/Settings → General/)
    expect(src).toMatch(/Ajustes → General/)
  })
})

describe('Amigos marca sus funciones sobre el medidor compartido', () => {
  test('la página y las tarjetas usan ids friends.* del catálogo', () => {
    const page = read('app/friends/page.jsx')
    expect(page).toContain('useUsageOverlay')
    expect(page).toContain('friends.invitations')
    expect(page).toContain('friends.period-selector')
    expect(page).toContain('friends.friends-off')
    expect(page).toContain('friends.member-details')
    expect(read('components/friends/YourCard.jsx')).toContain('friends.personal-card')
    expect(read('components/friends/GroupCard.jsx')).toContain('friends.groups')
    expect(read('components/friends/GroupCard.jsx')).toContain('friends.member-details')
    expect(read('components/friends/GlobalBoard.jsx')).toContain('friends.global-ranking')
  })

  test('no hay un segundo sistema de analítica solo para Amigos', () => {
    expect(fs.existsSync(path.join(ROOT, 'lib/friendsUsage.js'))).toBe(false)
    expect(fs.existsSync(path.join(ROOT, 'app/api/friends/usage/route.js'))).toBe(false)
    expect(read('app/layout.jsx')).toContain('UsageAnalytics')
  })
})

describe('el tablero marca las secciones principales', () => {
  const page = read('app/dashboard/page.jsx')

  test('hero, gráfica, sugerencias, ingresos, metas y proyecciones', () => {
    for (const id of [
      'networth.hero', 'networth.chart', 'networth.suggestions',
      'networth.income', 'networth.goals', 'networth.projections',
      'networth.welcome',
    ]) {
      expect(page).toContain(id)
    }
  })

  test('los modales importantes entran al overlay', () => {
    expect(page).toContain("modal === 'import'")
    expect(page).toContain("modal === 'account'")
    expect(page).toContain('networth.asset-detail')
    expect(page).toContain('networth.onboarding')
    expect(page).toContain('networth.chat')
  })
})

describe('la analítica no carga Firebase en páginas públicas', () => {
  test('UsageAnalytics no importa el cliente de Firebase al tope', () => {
    const src = read('components/UsageAnalytics.jsx')
    expect(src).not.toMatch(/authFetch|firebase/)
    expect(src).toContain("import('@/lib/usageClient')")
  })

  test('usageClient pide authFetch solo al enviar, no al cargar el módulo', () => {
    const src = read('lib/usageClient.js')
    expect(src).not.toMatch(/^import .*authFetch/m)
    expect(src).toContain("await import('./authFetch')")
  })
})

describe('el navegador no lee los totales de uso', () => {
  test('firestore.rules niega usageWeeks', () => {
    const rules = read('firestore.rules')
    expect(rules).toContain('match /usageWeeks/{weekId}')
    expect(rules).toMatch(/match \/usageWeeks\/\{weekId\} \{\s*allow read, write: if false;/)
  })
})

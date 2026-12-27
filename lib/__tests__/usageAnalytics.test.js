import { createUsageSession, IDLE_MS } from '@/lib/usageAnalytics/session'
import { createUsageBatch } from '@/lib/usageAnalytics/batch'
import { sanitizeUsageDelta, sanitizeStoredUsageDoc, usageDocContainsForbidden } from '@/lib/usageAnalytics/sanitize'
import { usageDayISO, guatemalaWeekBounds, lastCompletedWeekBounds, addUsageDays } from '@/lib/usageAnalytics/day'
import { isAllowedSection, isAllowedAction, PRODUCT_CATALOG } from '@/lib/usageAnalytics/catalog'
import { trackUsageAction, setUsageActionSink } from '@/lib/usageAnalytics/bus'
import { detectUsageDevice } from '@/lib/usageAnalytics/device'
import fs from 'fs'
import path from 'path'

describe('día y semana en America/Guatemala', () => {
  test('a las 19:00 de Guatemala el día UTC ya es el siguiente, y el día de uso no', () => {
    // 2026-12-28 01:00 UTC = 2026-12-27 19:00 en Guatemala (UTC-6).
    expect(usageDayISO(new Date('2026-12-28T01:00:00.000Z'))).toBe('2026-12-27')
  })

  test('la semana es lunes–domingo', () => {
    const week = guatemalaWeekBounds('2026-12-27') // domingo
    expect(week.start).toBe('2026-12-21')
    expect(week.end).toBe('2026-12-27')
    expect(week.days).toHaveLength(7)
  })

  test('un lunes abre semana nueva', () => {
    expect(guatemalaWeekBounds('2026-12-21').start).toBe('2026-12-21')
  })

  test('el reporte por defecto usa la última semana cerrada', () => {
    // Lunes 28 dic 2026, mediodía Guatemala.
    const bounds = lastCompletedWeekBounds(new Date('2026-12-28T18:00:00.000Z'))
    expect(bounds.start).toBe('2026-12-21')
    expect(bounds.end).toBe('2026-12-27')
  })

  test('addUsageDays cruza el mes', () => {
    expect(addUsageDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('reloj de sección', () => {
  function clock(start = 1_000_000) {
    let t = start
    const session = createUsageSession({ product: 'flow', now: () => t, idleMs: IDLE_MS })
    return {
      session,
      advance(ms) { t += ms },
      now: () => t,
    }
  }

  test('cuenta solo la sección visible', () => {
    const { session } = clock()
    session.setSectionVisibility('monthly_summary', { ratio: 0.8, height: 200, width: 300 })
    expect(session.tick()).toEqual({ section: 'monthly_summary', device: 'desktop', seconds: 1 })
  })

  test('una sección plegada o de alto 0 no cuenta', () => {
    const { session } = clock()
    session.setSectionVisibility('subscriptions', { ratio: 1, height: 0, width: 300 })
    expect(session.tick()).toBeNull()
  })

  test('dos secciones visibles no duplican el segundo', () => {
    const { session } = clock()
    session.setSectionVisibility('monthly_summary', { ratio: 0.9, height: 200, width: 300 })
    session.setSectionVisibility('category_chart', { ratio: 0.9, height: 200, width: 300 })
    session.noteInteraction('category_chart')
    expect(session.tick().section).toBe('category_chart')
  })

  test('sin interacción reciente, gana la de mayor área visible', () => {
    const { session } = clock()
    session.setSectionVisibility('monthly_summary', { ratio: 0.4, height: 200, width: 300 })
    session.setSectionVisibility('category_chart', { ratio: 0.9, height: 200, width: 300 })
    expect(session.pickSection()).toBe('category_chart')
  })

  test('pausa a los 60 s sin interacción', () => {
    const c = clock()
    c.session.setSectionVisibility('insights', { ratio: 1, height: 80, width: 300 })
    expect(c.session.tick()).not.toBeNull()
    c.advance(IDLE_MS)
    expect(c.session.tick()).toBeNull()
    c.session.markActivity()
    expect(c.session.tick().section).toBe('insights')
  })

  test('la pestaña oculta no cuenta', () => {
    const { session } = clock()
    session.setSectionVisibility('transaction_list', { ratio: 1, height: 200, width: 300 })
    session.setPageVisible(false)
    expect(session.tick()).toBeNull()
  })

  test('un modal abierto se lleva el tiempo, aunque el fondo siga visible', () => {
    const { session } = clock()
    session.setSectionVisibility('monthly_summary', { ratio: 1, height: 200, width: 300 })
    session.setOverlaySection('import')
    expect(session.tick().section).toBe('import')
  })
})

describe('lote y privacidad', () => {
  test('el acumulador junta segundos y acciones en un solo delta', () => {
    const batch = createUsageBatch({ product: 'flow', now: () => new Date('2026-12-27T18:00:00.000Z') })
    batch.addSeconds('quick_add', 'phone', 12)
    batch.addSeconds('quick_add', 'phone', 3)
    batch.addAction('log_quick')
    batch.addAction('log_quick')
    const { current } = batch.take()
    expect(current.day).toBe('2026-12-27')
    expect(current.sections.quick_add).toBe(15)
    expect(current.devices.phone).toBe(15)
    expect(current.actions.log_quick).toBe(2)
    expect(batch.isEmpty()).toBe(true)
  })

  test('sanitize tira montos, comercios y llaves fuera de catálogo', () => {
    const clean = sanitizeUsageDelta({
      product: 'flow',
      day: '2026-12-27',
      sections: { monthly_summary: 10, amount: 999, merchant: 4 },
      actions: { import: 1, description: 8 },
      devices: { phone: 10, tablet: 3 },
      amount: 1500,
      merchant: 'Cafe',
      description: 'almuerzo',
    })
    expect(clean.sections).toEqual({ monthly_summary: 10 })
    expect(clean.actions).toEqual({ import: 1 })
    expect(clean.devices).toEqual({ phone: 10 })
    expect(clean.amount).toBeUndefined()
    expect(usageDocContainsForbidden(clean)).toBe(false)
  })

  test('un documento guardado con basura se lee limpio para el reporte', () => {
    const clean = sanitizeStoredUsageDoc({
      uid: 'u1',
      product: 'flow',
      day: '2026-12-27',
      sections: { insights: 20, merchant: 1 },
      actions: { filter: 2 },
      devices: { desktop: 20 },
    })
    expect(clean.sections).toEqual({ insights: 20 })
    expect(clean.uid).toBe('u1')
  })

  test('el bus no lanza si nadie escucha, y un sink roto tampoco', () => {
    setUsageActionSink(null)
    expect(() => trackUsageAction('import')).not.toThrow()
    setUsageActionSink(() => { throw new Error('boom') })
    expect(() => trackUsageAction('import')).not.toThrow()
    setUsageActionSink(null)
  })

  test('solo Flujo tiene secciones hoy; los otros productos existen vacíos', () => {
    expect(isAllowedSection('flow', 'monthly_summary')).toBe(true)
    expect(isAllowedAction('flow', 'log_quick')).toBe(true)
    expect(PRODUCT_CATALOG.netWorth.sections).toEqual([])
    expect(isAllowedSection('netWorth', 'monthly_summary')).toBe(false)
  })

  test('teléfono: viewport estrecho', () => {
    expect(detectUsageDevice({ innerWidth: 390, matchMedia: () => ({ matches: false }) })).toBe('phone')
    expect(detectUsageDevice({ innerWidth: 1280, matchMedia: () => ({ matches: false }) })).toBe('desktop')
  })
})

describe('cableado de Flujo', () => {
  const SRC = fs.readFileSync(path.join(process.cwd(), 'app/finances/page.jsx'), 'utf8')

  test('monta el reloj compartido y las secciones pedidas', () => {
    expect(SRC).toMatch(/useProductUsage\(\{\s*product:\s*'flow'/)
    for (const id of [
      'quick_add', 'monthly_summary', 'category_chart', 'yearly_view', 'insights',
      'subscriptions', 'installments', 'credit_cards', 'transaction_list',
    ]) {
      expect(SRC).toMatch(new RegExp(`data-usage-section|UsageSection id="${id}"`))
      expect(SRC).toContain(`id="${id}"`)
    }
  })

  test('Patrimonio, Hoja, Amigos y Mundo no montan el reloj todavía', () => {
    for (const file of ['app/dashboard/page.jsx', 'app/spreadsheet/page.jsx', 'app/friends/page.jsx', 'app/world/page.jsx']) {
      const full = path.join(process.cwd(), file)
      if (!fs.existsSync(full)) continue
      const src = fs.readFileSync(full, 'utf8')
      expect(src).not.toMatch(/useProductUsage/)
    }
  })
})

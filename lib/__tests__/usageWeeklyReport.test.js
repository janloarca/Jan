import { buildWeeklyUsageReport, formatWeeklyUsageReportText } from '@/lib/usageAnalytics/weeklyReport'

function doc(uid, day, extra = {}) {
  return {
    uid,
    day,
    product: 'flow',
    sections: extra.sections || {},
    actions: extra.actions || {},
    devices: extra.devices || {},
    sectionDevices: extra.sectionDevices || {},
  }
}

describe('reporte semanal de uso', () => {
  const docs = [
    doc('ana', '2026-12-22', {
      sections: { monthly_summary: 120, category_chart: 30 },
      actions: { log_quick: 2, import: 1 },
      devices: { phone: 150 },
      sectionDevices: { monthly_summary: { phone: 120 }, category_chart: { phone: 30 } },
    }),
    doc('luis', '2026-12-23', {
      sections: { monthly_summary: 60, transaction_list: 90 },
      actions: { recategorize: 3, filter: 1 },
      devices: { desktop: 150 },
      sectionDevices: { monthly_summary: { desktop: 60 }, transaction_list: { desktop: 90 } },
    }),
    doc('ana', '2026-12-16', {
      sections: { monthly_summary: 40 },
      actions: { log_quick: 1 },
      devices: { phone: 40 },
      sectionDevices: { monthly_summary: { phone: 40 } },
    }),
    // Semana pedida: 21–27 dic. Este día queda fuera.
    doc('zoe', '2026-12-28', {
      sections: { insights: 999 },
      devices: { desktop: 999 },
    }),
    // Basura financiera: el sanitizer la tira y no entra al reporte.
    {
      uid: 'malo',
      day: '2026-12-22',
      product: 'flow',
      sections: { monthly_summary: 10 },
      actions: {},
      devices: { phone: 10 },
      amount: 500,
      merchant: 'Cafe',
    },
  ]

  const report = buildWeeklyUsageReport({ docs, product: 'flow', week: '2026-12-23' })

  test('cuenta personas únicas y tiempo, sin duplicar a quien volvió otro día', () => {
    expect(report.week).toEqual({ start: '2026-12-21', end: '2026-12-27' })
    expect(report.current.uniqueUsers).toBe(3) // ana, luis, malo (malo sí tiene segundos válidos)
    expect(report.current.totalSeconds).toBe(150 + 150 + 10)
  })

  test('ordena secciones por tiempo y cuenta personas por función', () => {
    expect(report.current.sections[0].id).toBe('monthly_summary')
    const monthly = report.current.sections.find((s) => s.id === 'monthly_summary')
    expect(monthly.seconds).toBe(120 + 60 + 10)
    expect(monthly.uniqueUsers).toBe(3)
    const log = report.current.actions.find((a) => a.id === 'log_quick')
    expect(log.uniqueUsers).toBe(1)
    expect(log.count).toBe(2)
  })

  test('separa teléfono y escritorio', () => {
    expect(report.current.phoneUsers).toBe(2) // ana + malo
    expect(report.current.desktopUsers).toBe(1)
    expect(report.current.phoneSeconds).toBe(160)
    expect(report.current.desktopSeconds).toBe(150)
  })

  test('compara contra la semana anterior', () => {
    expect(report.previousWeek).toEqual({ start: '2026-12-14', end: '2026-12-20' })
    expect(report.previous.uniqueUsers).toBe(1)
    expect(report.change.uniqueUsers).toBe(2)
    const monthly = report.current.sections.find((s) => s.id === 'monthly_summary')
    expect(monthly.previousSeconds).toBe(40)
    expect(monthly.deltaSeconds).toBe(150)
  })

  test('el texto del reporte no incluye montos ni comercios', () => {
    const text = formatWeeklyUsageReportText(report)
    expect(text).toMatch(/monthly summary|Monthly summary|monthly_summary|Resumen|Time by section/i)
    expect(text).not.toMatch(/Cafe/)
    expect(text).not.toMatch(/500/)
    expect(text).toMatch(/Phone:/)
    expect(text).toMatch(/Desktop:/)
  })
})

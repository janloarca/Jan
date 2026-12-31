/**
 * Flujo en el cambio de año 2026 → 2027.
 *
 * La suite corre en America/Guatemala (jest.config.js). Estos casos fijan que
 * diciembre 2026 y enero 2027 no se mezclen, que un 'YYYY-MM-DD' no se lea
 * como instante UTC, y que la noche del 31 (ya 1 de enero en UTC) siga
 * siendo diciembre para quien vive en Guatemala.
 */
import {
  computeMonthlyAnalysis, yearTotalsByMonth, yearGroupTotals,
  monthProgress, buildFinanceInsights, formatFinanceDate, getMonthStatus,
} from '../financeMonth'
import { buildPnlStatement } from '../financePnl'
import { resolveCategoryModel } from '../financeCategoryModel'
import { buildDonut } from '../financeDonut'
import { EXPENSE_GROUPS, OTHER_GROUP } from '../financeCategories'
import { financeReportCsv } from '../financeCsv'
import { detectRecurringCharges, annualPaymentsOfMonth } from '../recurringCharges'
import { activeInstallmentPlans, addMonths } from '../installmentPlans'
import { buildDebtAging } from '../debtAging'
import { windowRange, weekdayOf, buildSpendingRhythm } from '../spendingByWeekday'
import { firstPlannedMonth, normalizePlan, realIncomeByMonth } from '../incomePlan'
import { todayLocalISO, chargeDayISO } from '../localDate'
import { parseImportDate } from '../numberParse'
import { parseBI } from '../parsers/biParser'
import { parseCardStatement } from '../parsers/guateCardStatements'
import { normalizeExpenseInput } from '../expenseIngest'
import { nowMonthKey, nowDateKey } from '../financeSections'
import { evaluateFormula } from '../spreadsheet/formulaEngine'

const tx = (date, type, amount, category, extra = {}) => ({
  date, type, amount, category, currency: 'GTQ', ...extra,
})

const FIXTURE = [
  tx('2026-01-15', 'INCOME', 9000, 'Salario'),
  tx('2026-01-20', 'EXPENSE', 1200, 'Alimentación'),
  tx('2026-12-01', 'INCOME', 10000, 'Salario'),
  tx('2026-12-01', 'EXPENSE', 400, 'Alimentación'),
  tx('2026-12-15', 'EXPENSE', 2500, 'Vivienda'),
  tx('2026-12-31', 'EXPENSE', 350, 'Alimentación'),
  tx('2026-12-20', 'INCOME', 800, 'Salario', { category: 'Transferencia Recibida' }),
  tx('2027-01-01', 'INCOME', 11000, 'Salario'),
  tx('2027-01-01', 'EXPENSE', 200, 'Alimentación'),
  tx('2027-01-10', 'EXPENSE', 1800, 'Vivienda'),
  tx('2027-01-05', 'EXPENSE', 90, 'Compras'),
]

describe('meta: la suite ve el oeste de UTC', () => {
  it('America/Guatemala, o el cruce UTC/local no se puede observar', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/Guatemala')
    expect(new Date('2027-01-01').getFullYear()).toBe(2026)
  })
})

describe('vista mensual en el cambio de año', () => {
  const NYE_NIGHT = new Date('2026-12-31T23:30:00-06:00') // 2027-01-01T05:30:00Z
  const NYD_MORNING = new Date('2027-01-01T00:30:00-06:00')
  const JAN_15 = new Date('2027-01-15T12:00:00-06:00')
  const JAN_31 = new Date('2027-01-31T12:00:00-06:00')

  it('el 31 dic 2026 23:30 GT sigue siendo diciembre local, aunque UTC ya sea 2027', () => {
    expect(NYE_NIGHT.toISOString().startsWith('2027-01-01')).toBe(true)
    expect(NYE_NIGHT.getFullYear()).toBe(2026)
    expect(NYE_NIGHT.getMonth()).toBe(11)
    expect(todayLocalISO(NYE_NIGHT)).toBe('2026-12-31')
    expect(nowMonthKey(NYE_NIGHT)).toBe('2026-12')
    expect(nowDateKey(NYE_NIGHT)).toBe('2026-12-31')
  })

  it('el 1 ene 2027 00:30 GT ya es enero local', () => {
    expect(todayLocalISO(NYD_MORNING)).toBe('2027-01-01')
    expect(nowMonthKey(NYD_MORNING)).toBe('2027-01')
    expect(NYD_MORNING.getMonth()).toBe(0)
    expect(NYD_MORNING.getFullYear()).toBe(2027)
  })

  it('diciembre 2026 conserva sus movimientos; enero 2027 no se cuela', () => {
    const dec = computeMonthlyAnalysis(FIXTURE, { month: 11, year: 2026 }, null, { now: NYE_NIGHT })
    expect(dec.key).toBe('2026-12')
    expect(dec.income).toBe(10000)
    expect(dec.expenses).toBe(400 + 2500 + 350)
    expect(dec.txCount).toBe(5) // incluye la transferencia en el conteo crudo
    expect(dec.status).toBe('complete')
    expect(dec.partialMonth).toBe(false) // último día = ventana completa
    expect(getMonthStatus(FIXTURE, '2026-12')).toBe('complete')
  })

  it('enero 2027 arranca vacío de diciembre y cuenta el día 1', () => {
    const jan = computeMonthlyAnalysis(FIXTURE, { month: 0, year: 2027 }, null, { now: NYD_MORNING })
    expect(jan.key).toBe('2027-01')
    expect(jan.income).toBe(11000)
    // El motor suma el mes entero, no "hasta hoy": el 1 de enero ya están
    // las filas fechadas más adelante en enero, y ninguna de diciembre.
    expect(jan.expenses).toBe(200 + 1800 + 90)
    expect(jan.prev.key).toBe('2026-12')
    expect(jan.prev.income).toBe(10000)
    expect(jan.prev.expenses).toBe(3250)
    expect(jan.yoy.key).toBe('2026-01')
    expect(jan.yoy.expenses).toBe(1200)
  })

  it('enero en curso compara los mismos días de diciembre, no diciembre entero', () => {
    const jan = computeMonthlyAnalysis(FIXTURE, { month: 0, year: 2027 }, null, { now: JAN_15 })
    expect(jan.partialMonth).toBe(true)
    expect(jan.windowDays).toBe(15)
    expect(jan.momComparable).toBe(true)
    // Primeros 15 días de diciembre: salario 10,000 + comida 400 + vivienda 2,500.
    // El gasto del 31 NO entra a la ventana.
    expect(jan.groups.find((g) => g.key === 'alimentacion').prevAmount).toBe(400)
    expect(jan.groups.find((g) => g.key === 'vivienda').prevAmount).toBe(2500)
    const food = jan.groups.find((g) => g.key === 'alimentacion')
    // El TOTAL del mes en curso no se recorta: solo la comparación.
    expect(food.amount).toBe(200)
    expect(food.prevAmount).toBe(400)
  })

  it('el 1 de enero la ventana es de 1 día contra el 1 de diciembre', () => {
    const jan = computeMonthlyAnalysis(FIXTURE, { month: 0, year: 2027 }, null, { now: NYD_MORNING })
    expect(jan.windowDays).toBe(1)
    expect(jan.groups.find((g) => g.key === 'alimentacion').prevAmount).toBe(400)
    expect(jan.incomeGroups.find((g) => g.amount === 11000).prevAmount).toBe(10000)
  })

  it('el 31 de enero ya no es parcial y compara enero contra diciembre completo', () => {
    const p = monthProgress({ month: 0, year: 2027 }, JAN_31)
    expect(p.partialMonth).toBe(false)
    const jan = computeMonthlyAnalysis(FIXTURE, { month: 0, year: 2027 }, null, { now: JAN_31 })
    expect(jan.windowDays).toBe(null)
    expect(jan.expenses).toBe(200 + 1800 + 90)
    expect(jan.groups.find((g) => g.key === 'alimentacion').prevAmount).toBe(750)
  })

  it('el P&L de enero sale del mismo motor y no mezcla 2026', () => {
    const jan = computeMonthlyAnalysis(FIXTURE, { month: 0, year: 2027 }, null, { now: JAN_31 })
    const pnl = buildPnlStatement(jan, resolveCategoryModel(null))
    expect(pnl.income.total).toBe(11000)
    expect(pnl.expensesTotal).toBe(2090)
    expect(pnl.bottom.amount).toBe(11000 - 2090)
  })

  it('formatFinanceDate no corre el 1 de enero al 31 de diciembre', () => {
    expect(formatFinanceDate('2027-01-01')).toBe('01/01/2027')
    expect(formatFinanceDate('2026-12-31')).toBe('31/12/2026')
  })
})

describe('vista anual, dona y CSV', () => {
  it('2026 y 2027 quedan en columnas distintas; nada de 2026 se pierde', () => {
    const y2026 = yearTotalsByMonth(FIXTURE, 2026, null)
    const y2027 = yearTotalsByMonth(FIXTURE, 2027, null)
    expect(y2026[11].key).toBe('2026-12')
    expect(y2026[11].income).toBe(10000)
    expect(y2026[11].expenses).toBe(3250)
    expect(y2026[0].income).toBe(9000)
    expect(y2027[0].key).toBe('2027-01')
    expect(y2027[0].income).toBe(11000)
    expect(y2027[0].expenses).toBe(200 + 1800 + 90)
    expect(y2027[11].income).toBe(0)
    const sum2026 = y2026.reduce((s, m) => s + m.expenses, 0)
    expect(sum2026).toBe(1200 + 3250)
  })

  it('la dona anual de 2026 no toma gastos de 2027', () => {
    const y = yearGroupTotals(FIXTURE, 2026, null)
    expect(y.year).toBe(2026)
    expect(y.income).toBe(9000 + 10000)
    expect(y.expenses).toBe(1200 + 3250)
    const donut = buildDonut(y.byCategory, [...EXPENSE_GROUPS, OTHER_GROUP])
    expect(donut.total).toBe(4450)
  })

  it('el CSV del mes solo lleva las filas de ese mes, con la fecha ISO intacta', () => {
    const decRows = FIXTURE.filter((t) => t.date.startsWith('2026-12'))
    const csv = financeReportCsv(decRows)
    expect(csv).toContain('2026-12-31')
    expect(csv).toContain('2026-12-01')
    expect(csv).not.toContain('2027-01-01')
    const janCsv = financeReportCsv(FIXTURE.filter((t) => t.date.startsWith('2027-01')))
    expect(janCsv).toContain('2027-01-01')
    expect(janCsv).not.toContain('2026-12-31')
  })
})

describe('insights, recurrentes, cuotas, deuda y ritmo cruzan el año', () => {
  it('el insight YoY de enero 2027 nombra 2026-01 cuando el mes ya cerró', () => {
    const closedFeb = new Date('2027-02-10T12:00:00-06:00')
    const jan = computeMonthlyAnalysis(FIXTURE, { month: 0, year: 2027 }, null, { now: closedFeb })
    expect(jan.partialMonth).toBe(false)
    const insights = buildFinanceInsights(jan, 'es')
    const yoy = insights.find((i) => /2026-01/.test(i.textEs))
    expect(yoy).toBeTruthy()
    expect(yoy.textEs).toMatch(/2026-01/)
  })

  it('una suscripción oct-nov-dic 2026 sigue viva el 15 ene 2027', () => {
    const rows = ['2026-10', '2026-11', '2026-12'].map((m) => ({
      id: m, type: 'EXPENSE', date: `${m}-05`, merchant: 'NETFLIX.COM GT',
      description: 'NETFLIX.COM GT', amount: 54.99, currency: 'GTQ', category: 'Suscripciones',
    }))
    const { monthly } = detectRecurringCharges(rows, { nowDate: '2027-01-15' })
    expect(monthly).toHaveLength(1)
    expect(monthly[0].label).toBe('NETFLIX.COM GT')
  })

  it('un pago anual de diciembre 2025 se detecta con el de diciembre 2026', () => {
    const history = [
      { id: 'a', type: 'EXPENSE', date: '2025-12-10', merchant: 'SEGUROS UNIVERSALES', description: 'SEGUROS UNIVERSALES', amount: 4000, currency: 'GTQ', category: 'Seguros' },
      { id: 'b', type: 'EXPENSE', date: '2026-12-12', merchant: 'SEGUROS UNIVERSALES', description: 'SEGUROS UNIVERSALES', amount: 4100, currency: 'GTQ', category: 'Seguros' },
    ]
    const { longCadence } = detectRecurringCharges(history, { nowDate: '2027-01-05' })
    expect(longCadence.some((c) => c.cadence === 'annual')).toBe(true)
    expect(annualPaymentsOfMonth(history, '2026-12', { longCadence }).totalGtq).toBe(4100)
    expect(annualPaymentsOfMonth(history, '2027-01', { longCadence }).totalGtq).toBe(0)
  })

  it('una cuota vista en diciembre 2026 sigue activa en enero 2027 y libera en 2027', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    const rows = [{
      date: '2026-12-08', type: 'EXPENSE', amount: 200, currency: 'GTQ',
      description: 'TIENDA (10/12)', merchant: 'TIENDA (10/12)',
      installment: { num: 10, of: 12 }, category: 'Financiamiento', source: 'card_import',
    }]
    const [p] = activeInstallmentPlans(rows, { nowMonth: '2027-01' })
    expect(p.remaining).toBe(2)
    expect(p.freesUpMonth).toBe('2027-02')
    expect(p.stale).toBe(false)
  })

  it('la antigüedad de un cargo de diciembre se mide contra el día LOCAL, no el UTC', () => {
    const charge = {
      date: '2026-12-01', amount: 500, currency: 'GTQ', type: 'EXPENSE',
      kind: 'purchase', description: 'compra', source: 'card_import', cardKey: 'bi:9856',
    }
    // 31 dic 2026 23:30 GT = 1 ene 2027 05:30 UTC. El día vivido es el 31.
    const nyeNight = Date.parse('2026-12-31T23:30:00-06:00')
    const [g] = buildDebtAging([charge], { now: nyeNight })
    expect(g.outstanding[0].ageDays).toBe(30) // 1 dic → 31 dic
    const janMorning = Date.parse('2027-01-01T00:30:00-06:00')
    const [g2] = buildDebtAging([charge], { now: janMorning })
    expect(g2.outstanding[0].ageDays).toBe(31)
  })

  it('el ritmo de 3 meses el 15 ene 2027 arranca el 1 nov 2026 y el 1 ene es viernes', () => {
    expect(windowRange(3, '2027-01-15')).toEqual({ fromDate: '2026-11-01', toDate: '2027-01-15' })
    expect(weekdayOf('2027-01-01')).toBe(4) // viernes; 0 = lunes
    expect(weekdayOf('2026-12-31')).toBe(3) // jueves
    const rhythm = buildSpendingRhythm(
      FIXTURE.filter((t) => t.type === 'EXPENSE'),
      { fromDate: '2026-12-01', toDate: '2027-01-15' },
    )
    expect(rhythm.days.some((d) => d.count > 0)).toBe(true)
  })
})

describe('año y mes no se mezclan entre UTC y local en los archivos de este cambio', () => {
  const fs = require('fs')
  const path = require('path')
  const files = [
    'components/dashboard/WealthProjectionCard.jsx',
    'components/finance/IncomePlanCalendar.jsx',
    'lib/incomePlan.js',
    'lib/debtAging.js',
    'hooks/useSpreadsheetContext.js',
  ]

  it.each(files)('%s no combina getFullYear local con getUTCMonth', (rel) => {
    const src = fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    const localYear = /getFullYear\(/.test(src)
    const utcMonth = /getUTCMonth\(/.test(src)
    expect(localYear && utcMonth).toBe(false)
  })

  it('WealthProjectionCard pasa el mes local a suggestSavingsRate', () => {
    const src = fs.readFileSync(path.join(__dirname, '../..', 'components/dashboard/WealthProjectionCard.jsx'), 'utf8')
    expect(src).toMatch(/month:\s*today\.getMonth\(\)/)
    expect(src).not.toMatch(/month:\s*today\.getUTCMonth\(\)/)
  })
})

describe('plan de ingresos: el año y el mes son los que vive el usuario', () => {
  it('la noche del 31 dic 2026 todavía es diciembre 2026, no enero 2027', () => {
    const nyeNight = new Date('2026-12-31T23:30:00-06:00')
    expect(nyeNight.getUTCFullYear()).toBe(2027) // la lectura UTC, la mala para un calendario
    expect(firstPlannedMonth(2026, nyeNight)).toBe(11)
    expect(firstPlannedMonth(2027, nyeNight)).toBe(0)
    jest.useFakeTimers().setSystemTime(nyeNight)
    try {
      expect(normalizePlan({ chips: [] }).year).toBe(2026)
    } finally {
      jest.useRealTimers()
    }
  })

  it('el ingreso real de 2026 no absorbe enero 2027', () => {
    const real = realIncomeByMonth(FIXTURE, 2026)
    expect(real[11]).toBe(10000)
    expect(real[0]).toBe(9000)
    expect(realIncomeByMonth(FIXTURE, 2027)[0]).toBe(11000)
  })
})

describe('captura, import y fechas date-only en el borde', () => {
  it('un instante con desfase de Guatemala conserva el día local', () => {
    expect(chargeDayISO('2026-12-31T23:30:00-06:00', -360)).toBe('2026-12-31')
    expect(chargeDayISO('2027-01-01T00:30:00-06:00', -360)).toBe('2027-01-01')
    expect(chargeDayISO('2027-01-01T05:30:00Z', -360)).toBe('2026-12-31')
    expect(chargeDayISO('2027-01-01T06:30:00Z', -360)).toBe('2027-01-01')
  })

  it('un Zulu sin zona se queda en el día UTC (limitación conocida, no se inventa Guatemala)', () => {
    expect(chargeDayISO('2027-01-01T05:30:00Z', null)).toBe('2027-01-01')
  })

  it('parseImportDate no corre el 1 de enero ni el 31 de diciembre', () => {
    expect(parseImportDate('2027-01-01')).toBe('2027-01-01')
    expect(parseImportDate('2026-12-31')).toBe('2026-12-31')
    expect(parseImportDate('31/12/2026')).toBe('2026-12-31')
    expect(parseImportDate('01/01/2027')).toBe('2027-01-01')
    expect(parseImportDate('2026-12-31T23:30:00-06:00')).toBe('2026-12-31')
  })

  it('el atajo con occurredAt de Guatemala archiva el 31 dic, no el 1 ene UTC', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-31T23:30:00-06:00'))
    try {
      const input = normalizeExpenseInput({
        amount: 40, currency: 'GTQ', merchant: 'CAFE',
        occurredAt: '2026-12-31T23:30:00-06:00',
      })
      expect(input.date).toBe('2026-12-31')
    } finally {
      jest.useRealTimers()
    }
  })

  it('parseBI lee 31/12/2026 y 01/01/2027 y un Date de Excel a medianoche UTC', () => {
    const headers = ['Fecha', 'Descripción', 'Débito', 'Crédito', 'Saldo']
    const rows = [
      ['31/12/2026', 'Cena', '100', '', '900'],
      ['01/01/2027', 'Desayuno', '50', '', '850'],
      [new Date(Date.UTC(2026, 11, 31)), 'Excel NYE', '25', '', '825'],
      [new Date(Date.UTC(2027, 0, 1)), 'Excel NYD', '10', '', '815'],
    ]
    const dates = parseBI(rows, headers).transactions.map((t) => t.date)
    expect(dates).toEqual(['2026-12-31', '2027-01-01', '2026-12-31', '2027-01-01'])
  })

  it('BAC: un corte de enero 2027 manda las filas DIC al diciembre anterior', () => {
    const text = `                                                                         Número de tarjeta                 Tipo de tarjeta
FULANO DE TAL                                                            3XXX-XXXX-XXXX-4321                  AMEX AA GOLD
      Fecha de corte                       Fecha de pago
      21-ENE-2027                          14-FEB-2027
 Saldo a la fecha de corte             =      Q. 1,000.00       US$. 0.00
 Infórmate sobre Educación Financiera en www.baccredomatic.gt
\f
  Detalle de movimientos del mes                                                                ****-******-*4321 FULANO
   Tipo de      Fecha de      Fecha de                                                    Quetzales                        Dólares
                                                      Descripción
 transacción    consumo       operación                                            Débitos        Créditos          Débitos        Créditos
  11             DIC/28         DIC/28    TIENDA DICIEMBRE                             80.00
  11             ENE/05         ENE/05    TIENDA ENERO                                 20.00
                                                                   DÉBITO             100.00                         0.00
                                                                  CRÉDITO                             0.00                          0.00-
`
    const r = parseCardStatement(text)
    expect(r.cutDate).toBe('2027-01-21')
    expect(r.transactions.find((t) => t.description.includes('DICIEMBRE')).date).toBe('2026-12-28')
    expect(r.transactions.find((t) => t.description.includes('ENERO')).date).toBe('2027-01-05')
  })
})

describe('cron de recordatorio: la ventana UTC del 30-31 dic y el 1 ene', () => {
  function lastDayOfMonth(d) {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  }
  function windowOf(iso) {
    const now = new Date(iso)
    const day = now.getUTCDate()
    const last = lastDayOfMonth(now)
    const monthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
    return { act: day >= last - 1, monthKey, day, last }
  }

  it('el cron de las 15:00 UTC cae el mismo día civil en Guatemala', () => {
    expect(windowOf('2026-12-29T15:00:00Z').act).toBe(false)
    expect(windowOf('2026-12-30T15:00:00Z')).toMatchObject({ act: true, monthKey: '2026-12' })
    expect(windowOf('2026-12-31T15:00:00Z')).toMatchObject({ act: true, monthKey: '2026-12' })
    expect(windowOf('2027-01-01T15:00:00Z')).toMatchObject({ act: false, monthKey: '2027-01' })
    expect(windowOf('2027-01-30T15:00:00Z')).toMatchObject({ act: true, monthKey: '2027-01' })
    expect(windowOf('2027-01-31T15:00:00Z')).toMatchObject({ act: true, monthKey: '2027-01' })
  })
})

describe('presupuesto por categoría', () => {
  it('Flujo no tiene presupuestos: recurrentes se describen, no limitan', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '../recurringCharges.js'), 'utf8')
    expect(src).toMatch(/no es un presupuesto/)
  })
})

describe('la Hoja no entra acá: el recorte de mes vive en useSpreadsheetContext', () => {
  it('evaluateFormula solo lee el contexto ya armado', () => {
    expect(evaluateFormula('=INCOME_MONTHLY', [], { incomeMonthly: 11000 })).toBe(11000)
    expect(evaluateFormula('=EXPENSES_MONTHLY', [], { expensesMonthly: 200 })).toBe(200)
    expect(evaluateFormula('=SAVINGS_RATE', [], { savingsRate: 50 })).toBe(50)
  })
})

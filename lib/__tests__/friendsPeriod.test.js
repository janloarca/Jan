import { spawnSync } from 'child_process'
import {
  currentPeriod, periodFromDayKey, profilePeriod, profileForCurrentPeriod, profileTimeZone,
  sameYear, sameMonth, isPreviousPeriodClaim, isCurrentYearCalibration, isCurrentForRanking,
  canRecoverStalePeriod,
} from '../friendsPeriod'
import { groupStandings } from '../friendsGroups'
import { buildPublishPayload, publishDayKey } from '../friendsPublish'

// ⛔ MEDIANOCHE LOCAL (31 dic 2026, pedido del usuario). El período cambia a la
// medianoche del calendario de cada usuario, no a la medianoche UTC. La suite
// corre en America/Guatemala (jest.config.js): sin zona explícita, manda esa.
//
// Instantes de referencia (Guatemala = UTC-6, sin horario de verano):
//   31 dic 17:59 GT = 2026-12-31T23:59Z   (antes era el último minuto de 2026)
//   31 dic 18:01 GT = 2027-01-01T00:01Z   (antes ya era 2027: el bug)
//   31 dic 23:59 GT = 2027-01-01T05:59Z
//    1 ene 00:01 GT = 2027-01-01T06:01Z   (ahora sí es 2027)
const at = (iso) => new Date(iso)
const GT_1759 = '2026-12-31T23:59:00.000Z'
const GT_1801 = '2027-01-01T00:01:00.000Z'
const GT_2359 = '2027-01-01T05:59:00.000Z'
const GT_0001 = '2027-01-01T06:01:00.000Z'

describe('cambio de año y de mes: medianoche LOCAL, desde una sola función', () => {
  test.each([
    ['31 dic 17:59 GT', GT_1759, 2026, 12, '2026-12-31'],
    ['31 dic 18:01 GT', GT_1801, 2026, 12, '2026-12-31'],
    ['31 dic 23:59 GT', GT_2359, 2026, 12, '2026-12-31'],
    ['1 ene 00:01 GT', GT_0001, 2027, 1, '2027-01-01'],
    ['2 ene 12:00 GT', '2027-01-02T18:00:00.000Z', 2027, 1, '2027-01-02'],
    ['3 ene 12:00 GT', '2027-01-03T18:00:00.000Z', 2027, 1, '2027-01-03'],
  ])('%s', (_label, iso, year, month, dayKey) => {
    expect(currentPeriod(at(iso))).toMatchObject({ year, month, dayKey })
  })

  test('fin de mes: 31 ene 23:59 GT sigue en enero y 1 feb 00:00 GT es febrero', () => {
    expect(currentPeriod(at('2027-02-01T05:59:59.999Z'))).toMatchObject({ year: 2027, month: 1, monthKey: '2027-01' })
    expect(currentPeriod(at('2027-02-01T06:00:00.000Z'))).toMatchObject({ year: 2027, month: 2, monthKey: '2027-02' })
    // fin de febrero (no bisiesto) y de un mes de 30 días
    expect(currentPeriod(at('2027-03-01T05:59:00.000Z'))).toMatchObject({ month: 2, day: 28 })
    expect(currentPeriod(at('2027-05-01T05:59:00.000Z'))).toMatchObject({ month: 4, day: 30 })
  })

  test('la clave de publicación usa el mismo día del período', () => {
    expect(publishDayKey(Date.parse(GT_2359))).toBe('2026-12-31')
    expect(publishDayKey(Date.parse(GT_0001))).toBe('2027-01-01')
  })

  // Con zona explícita (lo que hace el servidor): cada zona cambia a SU
  // medianoche, sin importar la zona del runner.
  test.each([
    ['UTC', '2026-12-31T23:59:59.000Z', '2027-01-01T00:00:00.000Z'],
    ['America/Guatemala', '2027-01-01T05:59:59.000Z', '2027-01-01T06:00:00.000Z'],
    ['America/Los_Angeles', '2027-01-01T07:59:59.000Z', '2027-01-01T08:00:00.000Z'],
    ['Asia/Tokyo', '2026-12-31T14:59:59.000Z', '2026-12-31T15:00:00.000Z'],
    // horario de verano activo en enero (UTC+11)
    ['Australia/Sydney', '2026-12-31T12:59:59.000Z', '2026-12-31T13:00:00.000Z'],
    ['Pacific/Kiritimati', '2026-12-31T09:59:59.000Z', '2026-12-31T10:00:00.000Z'],
  ])('en %s el año cambia a su medianoche local', (tz, before, after) => {
    expect(currentPeriod(at(before), tz)).toMatchObject({ year: 2026, month: 12, day: 31 })
    expect(currentPeriod(at(after), tz)).toMatchObject({ year: 2027, month: 1, day: 1 })
  })

  test('horario de verano: el cambio de mes respeta el reloj de pared (Europe/London, marzo)', () => {
    // 31 mar 2027 23:30 BST (UTC+1) = 22:30Z; 1 abr 00:30 BST = 23:30Z.
    expect(currentPeriod(at('2027-03-31T22:30:00.000Z'), 'Europe/London')).toMatchObject({ month: 3, day: 31 })
    expect(currentPeriod(at('2027-03-31T23:30:00.000Z'), 'Europe/London')).toMatchObject({ month: 4, day: 1 })
    // Los Ángeles: el 14 mar 2027 entra el horario de verano; fin de mes en PDT (UTC-7).
    expect(currentPeriod(at('2027-04-01T06:59:00.000Z'), 'America/Los_Angeles')).toMatchObject({ month: 3, day: 31 })
    expect(currentPeriod(at('2027-04-01T07:00:00.000Z'), 'America/Los_Angeles')).toMatchObject({ month: 4, day: 1 })
  })

  test('una zona inválida no tumba nada: se usa la del runtime', () => {
    expect(currentPeriod(at(GT_2359), 'Mars/Olympus')).toMatchObject({ year: 2026, month: 12 })
    expect(currentPeriod(at(GT_2359), '')).toMatchObject({ year: 2026, month: 12 })
  })

  // Sin zona explícita manda el reloj del proceso (el navegador del usuario).
  test.each([
    ['UTC', [2026, 12, 2027, 1]],
    ['America/Guatemala', [2026, 12, 2026, 12]],
    ['America/Los_Angeles', [2026, 12, 2026, 12]],
    ['Asia/Tokyo', [2027, 1, 2027, 1]],
  ])('sin zona, en un proceso con TZ=%s manda el reloj local', (tz, expected) => {
    const script = [
      "const p = require('./lib/calendarClock.js')",
      "const a = p.calendarParts(new Date('2026-12-31T23:59:00.000Z'))",
      "const b = p.calendarParts(new Date('2027-01-01T00:01:00.000Z'))",
      "process.stdout.write(JSON.stringify([a.year, a.month, b.year, b.month]))",
    ].join(';')
    const r = spawnSync(process.execPath, ['-e', script], {
      cwd: process.cwd(),
      env: { ...process.env, TZ: tz },
      encoding: 'utf8',
    })
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout)).toEqual(expected)
  })
})

describe('perfiles de un período anterior', () => {
  // Perfil publicado ANTES de la medianoche local: sin `periodTz`, fechado en UTC.
  const dec = { displayName: 'Ana', updatedAt: '2026-12-31T18:00:00.000Z', stats: { all: { ytd: 50, mtd: 9, updatedAt: '2026-12-31T18:00:00.000Z' }, ibkr: { ytd: 40, mtd: 8 } } }

  test('sin período guardado se usa updatedAt, en UTC (como se publicó)', () => {
    expect(profileTimeZone(dec)).toBe('UTC')
    expect(profilePeriod(dec)).toEqual({ year: 2026, month: 12 })
    expect(profilePeriod({ stats: { all: { updatedAt: '2026-08-27T00:00:00Z' } } })).toEqual({ year: 2026, month: 8 })
    // Con zona guardada, el respaldo usa esa zona.
    expect(profilePeriod({ periodTz: 'America/Guatemala', updatedAt: '2027-01-01T03:00:00Z' })).toEqual({ year: 2026, month: 12 })
  })

  test('el período guardado manda sobre updatedAt', () => {
    expect(profilePeriod({ ...dec, periodYear: 2027, periodMonth: 1 })).toEqual({ year: 2027, month: 1 })
  })

  test('sin período ni updatedAt se trata como anterior', () => {
    expect(profilePeriod({ stats: { all: { ytd: 10 } } })).toBeNull()
    const masked = profileForCurrentPeriod({ stats: { all: { ytd: 10, mtd: 2 } } }, at('2026-08-27T12:00:00Z'))
    expect(masked.stats.all.ytd).toBeNull()
    expect(masked.stats.all.mtd).toBeNull()
  })

  test('un perfil de diciembre fechado en UTC vence a la medianoche UTC, en ambos alcances', () => {
    const masked = profileForCurrentPeriod(dec, at('2027-01-01T00:00:00.000Z'))
    expect(masked.stats.all.ytd).toBeNull()
    expect(masked.stats.all.mtd).toBeNull()
    expect(masked.stats.ibkr.ytd).toBeNull()
    expect(masked.stats.ibkr.mtd).toBeNull()
    expect(dec.stats.all.ytd).toBe(50)
  })

  test('un perfil de diciembre publicado desde Guatemala sigue vigente hasta la medianoche de Guatemala', () => {
    const gt = { ...dec, periodYear: 2026, periodMonth: 12, periodTz: 'America/Guatemala' }
    expect(profileForCurrentPeriod(gt, at(GT_2359)).stats.all.ytd).toBe(50)
    expect(profileForCurrentPeriod(gt, at(GT_2359)).stats.all.mtd).toBe(9)
    expect(profileForCurrentPeriod(gt, at(GT_0001)).stats.all.ytd).toBeNull()
    expect(profileForCurrentPeriod(gt, at(GT_0001)).stats.all.mtd).toBeNull()
  })

  test('el 1 de febrero se descarta el mes de enero pero no el año', () => {
    const jan = { periodYear: 2027, periodMonth: 1, periodTz: 'America/Guatemala', stats: { all: { ytd: 4, mtd: 3 } } }
    const feb1 = at('2027-02-01T06:00:00.000Z')
    const masked = profileForCurrentPeriod(jan, feb1)
    expect(masked.stats.all.ytd).toBe(4)
    expect(masked.stats.all.mtd).toBeNull()
    expect(sameYear({ year: 2027, month: 1 }, feb1)).toBe(true)
    expect(sameMonth({ year: 2027, month: 1 }, feb1)).toBe(false)
  })

  test('la tabla del grupo muestra el perfil viejo sin cifras ni puesto', () => {
    const profiles = [
      { uid: 'old', profile: { ...dec, periodYear: 2026, periodMonth: 12, periodTz: 'America/Guatemala' } },
      { uid: 'new', profile: { displayName: 'Beto', periodYear: 2027, periodMonth: 1, periodTz: 'America/Guatemala', stats: { all: { ytd: 1, mtd: 1 } } } },
    ]
    const group = { scope: 'all', memberUids: ['old', 'new'] }
    const before = groupStandings({ group, profiles, nowTs: Date.parse(GT_2359) })
    const oldBefore = before.rows.find((r) => r.uid === 'old')
    expect(oldBefore.ytd).toBe(50)
    expect(oldBefore.rank).toBe(1)

    const after = groupStandings({ group, profiles, nowTs: Date.parse(GT_0001) })
    const oldAfter = after.rows.find((r) => r.uid === 'old')
    const newAfter = after.rows.find((r) => r.uid === 'new')
    expect(oldAfter.ytd).toBeNull()
    expect(oldAfter.mtd).toBeNull()
    expect(oldAfter.rank).toBeNull()
    expect(oldAfter.rankMtd).toBeNull()
    expect(newAfter.rank).toBe(1)
    expect(oldAfter.periodYear).toBe(2026)
    expect(oldAfter.periodTz).toBe('America/Guatemala')
  })

  test('Solo IBKR también descarta el período anterior', () => {
    const profiles = [{ uid: 'old', profile: { ...dec, periodYear: 2026, periodMonth: 12, periodTz: 'America/Guatemala' } }]
    const { rows } = groupStandings({ group: { scope: 'ibkr', memberUids: ['old'] }, profiles, nowTs: Date.parse(GT_0001) })
    expect(rows[0].ytd).toBeNull()
    expect(rows[0].mtd).toBeNull()
  })
})

describe('ranking con usuarios en zonas distintas', () => {
  // 1 ene 01:00 GT = 07:00Z = 31 dic 23:00 en Los Ángeles = 1 ene 16:00 en Tokio.
  const now = at('2027-01-01T07:00:00.000Z')
  const la2026 = { year: 2026, month: 12 }
  const gt2027 = { year: 2027, month: 1 }

  test('la fila de Los Ángeles (todavía 2026) no se rankea junto a las de 2027 para quien ya está en 2027', () => {
    expect(isCurrentForRanking(la2026, { now, ownerTimeZone: 'America/Los_Angeles' })).toBe(true)
    expect(isCurrentForRanking(la2026, { now, ownerTimeZone: 'America/Los_Angeles', viewerTimeZone: 'America/Guatemala' })).toBe(false)
    expect(isCurrentForRanking(la2026, { now, ownerTimeZone: 'America/Los_Angeles', viewerTimeZone: 'America/Los_Angeles' })).toBe(true)
  })

  test('quien todavía está en 2026 no ve filas de 2027 en su ranking del año', () => {
    expect(isCurrentForRanking(gt2027, { now, ownerTimeZone: 'America/Guatemala', viewerTimeZone: 'America/Los_Angeles' })).toBe(false)
    expect(isCurrentForRanking(gt2027, { now, ownerTimeZone: 'America/Guatemala', viewerTimeZone: 'Asia/Tokyo' })).toBe(true)
  })

  test('una fila vieja de su propio dueño nunca cuenta, la mire quien la mire', () => {
    expect(isCurrentForRanking(la2026, { now: at('2027-01-01T09:00:00.000Z'), ownerTimeZone: 'America/Los_Angeles', viewerTimeZone: 'America/Los_Angeles' })).toBe(false)
  })

  test('la tabla del grupo, vista desde Guatemala y desde Los Ángeles', () => {
    const profiles = [
      { uid: 'la', profile: { displayName: 'LA', periodYear: 2026, periodMonth: 12, periodTz: 'America/Los_Angeles', stats: { all: { ytd: 30, mtd: 2 } } } },
      { uid: 'gt', profile: { displayName: 'GT', periodYear: 2027, periodMonth: 1, periodTz: 'America/Guatemala', stats: { all: { ytd: 0, mtd: 0 } } } },
    ]
    const group = { scope: 'all', memberUids: ['la', 'gt'] }
    const fromGt = groupStandings({ group, profiles, nowTs: now.getTime(), viewerTimeZone: 'America/Guatemala' })
    expect(fromGt.rows.find((r) => r.uid === 'la').ytd).toBeNull()
    expect(fromGt.rows.find((r) => r.uid === 'gt').rank).toBe(1)
    const fromLa = groupStandings({ group, profiles, nowTs: now.getTime(), viewerTimeZone: 'America/Los_Angeles' })
    expect(fromLa.rows.find((r) => r.uid === 'la').ytd).toBe(30)
    expect(fromLa.rows.find((r) => r.uid === 'la').rank).toBe(1)
    expect(fromLa.rows.find((r) => r.uid === 'gt').ytd).toBeNull()
    // Sin quien mira (correo y foto semanal): cada fila con su propio año.
    const cron = groupStandings({ group, profiles, nowTs: now.getTime() })
    expect(cron.rows.find((r) => r.uid === 'la').ytd).toBe(30)
    expect(cron.rows.find((r) => r.uid === 'gt').ytd).toBe(0)
  })
})

describe('publicaciones de un período anterior', () => {
  test('con zona declarada, se valida contra el período de ESA zona', () => {
    const gt = (y, m) => ({ periodYear: y, periodMonth: m, timeZone: 'America/Guatemala' })
    // 31 dic 23:59 GT: todavía 2026 en Guatemala, aunque UTC ya sea 2027.
    expect(isPreviousPeriodClaim(gt(2026, 12), at(GT_2359))).toBe(false)
    expect(isPreviousPeriodClaim(gt(2026, 12), at(GT_0001))).toBe(true)
    expect(isPreviousPeriodClaim(gt(2027, 1), at(GT_0001))).toBe(false)
    expect(isPreviousPeriodClaim(gt(2027, 1), at('2027-02-01T06:00:00.000Z'))).toBe(true)
    expect(isPreviousPeriodClaim({ periodYear: 2026, periodMonth: 12, timeZone: 'Asia/Tokyo' }, at('2026-12-31T16:00:00.000Z'))).toBe(true)
  })

  test('sin zona (pestaña anterior a este cambio) se valida en UTC, como se calculó', () => {
    const jan1 = at('2027-01-01T00:00:00.000Z')
    expect(isPreviousPeriodClaim({ periodYear: 2026, periodMonth: 12 }, jan1)).toBe(true)
    expect(isPreviousPeriodClaim({ periodYear: 2027, periodMonth: 1 }, jan1)).toBe(false)
    expect(isPreviousPeriodClaim({}, jan1)).toBe(true)
    expect(isPreviousPeriodClaim({ periodYear: 2026, periodMonth: 12, timeZone: 'basura' }, jan1)).toBe(true)
  })

  test('tras un rechazo el navegador solo reintenta si su propio período avanzó', () => {
    const sent = { periodYear: 2026, periodMonth: 12, timeZone: 'America/Guatemala' }
    expect(canRecoverStalePeriod(sent, at(GT_2359))).toBe(false)
    expect(canRecoverStalePeriod(sent, at(GT_0001))).toBe(true)
  })

  test('el payload publicado lleva el período con el que se calcularon las cifras y su zona', () => {
    const input = {
      enrichedItems: [{ id: 'a', name: 'A', type: 'stock', value: 100 }],
      returnYTD: 5, returnMTD: 2, dailyChange: 1, totalAssets: 1000,
      profile: { name: 'Ana' }, user: { email: 'ana@x.com' },
      period: periodFromDayKey('2026-12-31'),
    }
    const p = buildPublishPayload(input)
    expect(p.periodYear).toBe(2026)
    expect(p.periodMonth).toBe(12)
    expect(p.timeZone).toBe('America/Guatemala')
  })
})

describe('calibraciones YTD del año en curso', () => {
  test('en 2027 entra el 1 de enero de 2027 y el cierre de diciembre de 2026, no el 1 de enero de 2026', () => {
    const jan2027 = at(GT_0001)
    expect(isCurrentYearCalibration({ date: '2027-01-01' }, jan2027)).toBe(true)
    expect(isCurrentYearCalibration({ date: '2026-12-31' }, jan2027)).toBe(true)
    expect(isCurrentYearCalibration({ date: '2026-12-17' }, jan2027)).toBe(true)
    expect(isCurrentYearCalibration({ date: '2026-12-16' }, jan2027)).toBe(false)
    expect(isCurrentYearCalibration({ date: '2026-01-01' }, jan2027)).toBe(false)
  })

  test('el 31 de diciembre de 2026 a las 23:59 GT la calibración de ese año sigue vigente', () => {
    const dec = at(GT_2359)
    expect(isCurrentYearCalibration({ date: '2026-01-01' }, dec)).toBe(true)
    expect(isCurrentYearCalibration({ date: '2025-12-31' }, dec)).toBe(true)
    expect(isCurrentYearCalibration({ date: '2027-01-01' }, dec)).toBe(false)
  })
})

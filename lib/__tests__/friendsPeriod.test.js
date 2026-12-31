import { spawnSync } from 'child_process'
import {
  currentPeriod, periodFromDayKey, profilePeriod, profileForCurrentPeriod,
  sameYear, sameMonth, isPreviousPeriodClaim, isCurrentYearCalibration,
} from '../friendsPeriod'
import { groupStandings } from '../friendsGroups'
import { buildPublishPayload, publishDayKey } from '../friendsPublish'

const at = (iso) => new Date(iso)

describe('cambio de año y de mes: el período sale de una sola función', () => {
  test('31 dic 23:59 UTC sigue en diciembre de 2026; 1 ene 00:00 UTC ya es enero de 2027', () => {
    expect(currentPeriod(at('2026-12-31T23:59:59.999Z'))).toMatchObject({ year: 2026, month: 12, day: 31, dayKey: '2026-12-31' })
    expect(currentPeriod(at('2027-01-01T00:00:00.000Z'))).toMatchObject({ year: 2027, month: 1, day: 1, dayKey: '2027-01-01' })
  })

  test('cambio de mes: 31 ene 23:59 UTC es enero y 1 feb 00:00 UTC es febrero', () => {
    expect(currentPeriod(at('2027-01-31T23:59:59.999Z'))).toMatchObject({ year: 2027, month: 1, monthKey: '2027-01' })
    expect(currentPeriod(at('2027-02-01T00:00:00.000Z'))).toMatchObject({ year: 2027, month: 2, monthKey: '2027-02' })
  })

  test('la clave de publicación usa el mismo día del período', () => {
    expect(publishDayKey(Date.parse('2026-12-31T23:59:59.999Z'))).toBe('2026-12-31')
    expect(publishDayKey(Date.parse('2027-01-01T00:00:00.000Z'))).toBe('2027-01-01')
  })

  test.each(['UTC', 'America/Guatemala', 'America/Los_Angeles', 'Asia/Tokyo', 'Pacific/Kiritimati'])(
    'en %s el borde sigue siendo el de la función compartida',
    (tz) => {
      const script = [
        "const p = require('./lib/friendsPeriod.js')",
        "const a = p.currentPeriod(new Date('2026-12-31T23:59:59.999Z'))",
        "const b = p.currentPeriod(new Date('2027-01-01T00:00:00.000Z'))",
        "const c = p.currentPeriod(new Date('2027-01-31T23:59:59.999Z'))",
        "const d = p.currentPeriod(new Date('2027-02-01T00:00:00.000Z'))",
        "process.stdout.write(JSON.stringify([a.year, a.month, b.year, b.month, c.month, d.month]))",
      ].join(';')
      const r = spawnSync(process.execPath, ['-e', script], {
        cwd: process.cwd(),
        env: { ...process.env, TZ: tz },
        encoding: 'utf8',
      })
      expect(r.status).toBe(0)
      expect(JSON.parse(r.stdout)).toEqual([2026, 12, 2027, 1, 1, 2])
    },
  )
})

describe('perfiles de un período anterior', () => {
  const dec = { displayName: 'Ana', updatedAt: '2026-12-31T18:00:00.000Z', stats: { all: { ytd: 50, mtd: 9, updatedAt: '2026-12-31T18:00:00.000Z' }, ibkr: { ytd: 40, mtd: 8 } } }

  test('sin período guardado se usa updatedAt', () => {
    expect(profilePeriod(dec)).toEqual({ year: 2026, month: 12 })
    expect(profilePeriod({ stats: { all: { updatedAt: '2026-08-27T00:00:00Z' } } })).toEqual({ year: 2026, month: 8 })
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

  test('el 1 de enero se descartan año y mes de diciembre, en ambos alcances', () => {
    const masked = profileForCurrentPeriod(dec, at('2027-01-01T00:00:00.000Z'))
    expect(masked.stats.all.ytd).toBeNull()
    expect(masked.stats.all.mtd).toBeNull()
    expect(masked.stats.ibkr.ytd).toBeNull()
    expect(masked.stats.ibkr.mtd).toBeNull()
    expect(dec.stats.all.ytd).toBe(50)
  })

  test('el 31 de diciembre a las 23:59 UTC el perfil de diciembre sigue vigente', () => {
    const masked = profileForCurrentPeriod(dec, at('2026-12-31T23:59:59.999Z'))
    expect(masked.stats.all.ytd).toBe(50)
    expect(masked.stats.all.mtd).toBe(9)
  })

  test('el 1 de febrero se descarta el mes de enero pero no el año', () => {
    const jan = { periodYear: 2027, periodMonth: 1, stats: { all: { ytd: 4, mtd: 3 } } }
    const masked = profileForCurrentPeriod(jan, at('2027-02-01T00:00:00.000Z'))
    expect(masked.stats.all.ytd).toBe(4)
    expect(masked.stats.all.mtd).toBeNull()
    expect(sameYear({ year: 2027, month: 1 }, at('2027-02-01T00:00:00.000Z'))).toBe(true)
    expect(sameMonth({ year: 2027, month: 1 }, at('2027-02-01T00:00:00.000Z'))).toBe(false)
  })

  test('la tabla del grupo muestra el perfil viejo sin cifras ni puesto', () => {
    const profiles = [
      { uid: 'old', profile: { ...dec, periodYear: 2026, periodMonth: 12 } },
      { uid: 'new', profile: { displayName: 'Beto', periodYear: 2027, periodMonth: 1, stats: { all: { ytd: 1, mtd: 1 } } } },
    ]
    const group = { scope: 'all', memberUids: ['old', 'new'] }
    const before = groupStandings({ group, profiles, nowTs: Date.parse('2026-12-31T23:59:00Z') })
    const oldBefore = before.rows.find((r) => r.uid === 'old')
    expect(oldBefore.ytd).toBe(50)
    expect(oldBefore.rank).toBe(1)

    const after = groupStandings({ group, profiles, nowTs: Date.parse('2027-01-01T00:00:00Z') })
    const oldAfter = after.rows.find((r) => r.uid === 'old')
    const newAfter = after.rows.find((r) => r.uid === 'new')
    expect(oldAfter.ytd).toBeNull()
    expect(oldAfter.mtd).toBeNull()
    expect(oldAfter.rank).toBeNull()
    expect(oldAfter.rankMtd).toBeNull()
    expect(newAfter.rank).toBe(1)
    expect(oldAfter.periodYear).toBe(2026)
  })

  test('Solo IBKR también descarta el período anterior', () => {
    const profiles = [{ uid: 'old', profile: { ...dec, periodYear: 2026, periodMonth: 12 } }]
    const { rows } = groupStandings({ group: { scope: 'ibkr', memberUids: ['old'] }, profiles, nowTs: Date.parse('2027-01-01T00:00:00Z') })
    expect(rows[0].ytd).toBeNull()
    expect(rows[0].mtd).toBeNull()
  })
})

describe('publicaciones de un período anterior', () => {
  test('el servidor rechaza un período anterior o sin declarar y acepta el actual', () => {
    const jan1 = at('2027-01-01T00:00:00.000Z')
    expect(isPreviousPeriodClaim({ periodYear: 2026, periodMonth: 12 }, jan1)).toBe(true)
    expect(isPreviousPeriodClaim({ periodYear: 2027, periodMonth: 1 }, jan1)).toBe(false)
    // Sin período: pestaña anterior a este cambio.
    expect(isPreviousPeriodClaim({}, jan1)).toBe(true)
    const feb1 = at('2027-02-01T00:00:00.000Z')
    expect(isPreviousPeriodClaim({ periodYear: 2027, periodMonth: 1 }, feb1)).toBe(true)
    expect(isPreviousPeriodClaim({ periodYear: 2026, periodMonth: 12 }, at('2026-12-31T23:59:59.999Z'))).toBe(false)
  })

  test('el payload publicado lleva el período con el que se calcularon las cifras', () => {
    const input = {
      enrichedItems: [{ id: 'a', name: 'A', type: 'stock', value: 100 }],
      returnYTD: 5, returnMTD: 2, dailyChange: 1, totalAssets: 1000,
      profile: { name: 'Ana' }, user: { email: 'ana@x.com' },
      period: periodFromDayKey('2026-12-31'),
    }
    const p = buildPublishPayload(input)
    expect(p.periodYear).toBe(2026)
    expect(p.periodMonth).toBe(12)
  })
})

describe('calibraciones YTD del año en curso', () => {
  test('en 2027 entra el 1 de enero de 2027 y el cierre de diciembre de 2026, no el 1 de enero de 2026', () => {
    const jan2027 = at('2027-01-01T00:00:00.000Z')
    expect(isCurrentYearCalibration({ date: '2027-01-01' }, jan2027)).toBe(true)
    expect(isCurrentYearCalibration({ date: '2026-12-31' }, jan2027)).toBe(true)
    expect(isCurrentYearCalibration({ date: '2026-12-17' }, jan2027)).toBe(true)
    expect(isCurrentYearCalibration({ date: '2026-12-16' }, jan2027)).toBe(false)
    expect(isCurrentYearCalibration({ date: '2026-01-01' }, jan2027)).toBe(false)
  })

  test('el 31 de diciembre de 2026 la calibración de ese año sigue vigente', () => {
    const dec = at('2026-12-31T23:59:59.999Z')
    expect(isCurrentYearCalibration({ date: '2026-01-01' }, dec)).toBe(true)
    expect(isCurrentYearCalibration({ date: '2025-12-31' }, dec)).toBe(true)
    expect(isCurrentYearCalibration({ date: '2027-01-01' }, dec)).toBe(false)
  })
})

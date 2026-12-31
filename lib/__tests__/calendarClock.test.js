/**
 * @jest-environment node
 */
// Reloj de calendario compartido (medianoche local, 31 dic 2026). Instantes
// sintéticos; la suite corre en America/Guatemala (jest.config).
import {
  resolveTimeZone, browserTimeZone, calendarParts, calendarToday, calendarMonthKey,
  calendarYear, calendarDate, calendarYearStartTs, calendarMonthStartTs,
  laterUtcMonthKey, timeZoneToPersist,
} from '../calendarClock'

const GT = 'America/Guatemala'
const at = (iso) => new Date(iso)

describe('día del usuario en Guatemala alrededor del año nuevo', () => {
  it.each([
    ['31 dic 17:59', '2026-12-31T23:59:00Z', '2026-12-31'],
    ['31 dic 18:01', '2027-01-01T00:01:00Z', '2026-12-31'],
    ['31 dic 23:59', '2027-01-01T05:59:00Z', '2026-12-31'],
    ['1 ene 00:01', '2027-01-01T06:01:00Z', '2027-01-01'],
    ['2 ene 12:00', '2027-01-02T18:00:00Z', '2027-01-02'],
    ['3 ene 12:00', '2027-01-03T18:00:00Z', '2027-01-03'],
  ])('%s → %s (zona del runtime y explícita coinciden)', (_l, iso, day) => {
    expect(calendarToday(at(iso))).toBe(day)
    expect(calendarToday(at(iso), GT)).toBe(day)
    expect(calendarYear(at(iso))).toBe(Number(day.slice(0, 4)))
    expect(calendarMonthKey(at(iso))).toBe(day.slice(0, 7))
    expect(calendarDate(at(iso)).toISOString().slice(0, 10)).toBe(day)
    expect(calendarYearStartTs(at(iso))).toBe(Date.UTC(Number(day.slice(0, 4)), 0, 1))
    expect(calendarMonthStartTs(at(iso))).toBe(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, 1))
  })
})

describe('otras zonas, en el mismo instante', () => {
  const iso = '2027-01-01T05:30:00Z'
  it.each([
    ['UTC', '2027-01-01'],
    [GT, '2026-12-31'],
    ['America/Los_Angeles', '2026-12-31'],
    ['Asia/Tokyo', '2027-01-01'],
    ['Australia/Sydney', '2027-01-01'],
    ['Pacific/Kiritimati', '2027-01-01'],
  ])('%s → %s', (tz, day) => {
    expect(calendarToday(at(iso), tz)).toBe(day)
  })
  it('Tokio cambia de año a las 15:00 UTC del 31 dic', () => {
    expect(calendarYear(at('2026-12-31T14:59:00Z'), 'Asia/Tokyo')).toBe(2026)
    expect(calendarYear(at('2026-12-31T15:00:00Z'), 'Asia/Tokyo')).toBe(2027)
  })
})

describe('fines de mes y horario de verano', () => {
  it.each([
    ['America/Los_Angeles', '2027-02-01T07:59:00Z', '2027-01'],
    ['America/Los_Angeles', '2027-02-01T08:00:00Z', '2027-02'],
    ['America/Los_Angeles', '2027-04-01T06:59:00Z', '2027-03'], // PDT (UTC-7)
    ['America/Los_Angeles', '2027-04-01T07:00:00Z', '2027-04'],
    ['Europe/London', '2027-03-31T22:59:00Z', '2027-03'],      // BST (UTC+1)
    ['Europe/London', '2027-03-31T23:00:00Z', '2027-04'],
    ['Australia/Sydney', '2027-02-28T12:59:00Z', '2027-02'],   // AEDT (UTC+11)
    ['Australia/Sydney', '2027-02-28T13:00:00Z', '2027-03'],
    [GT, '2027-03-01T05:59:00Z', '2027-02'],
    [GT, '2027-03-01T06:00:00Z', '2027-03'],
  ])('%s %s → %s', (tz, iso, mk) => {
    expect(calendarMonthKey(at(iso), tz)).toBe(mk)
  })
  it('las partes incluyen la hora local', () => {
    expect(calendarParts(at('2027-01-01T00:01:00Z'), GT)).toMatchObject({ year: 2026, month: 12, day: 31, hour: 18, minute: 1 })
  })
})

describe('zonas inválidas y persistencia', () => {
  it('resolveTimeZone valida y normaliza', () => {
    expect(resolveTimeZone(GT)).toBe(GT)
    expect(resolveTimeZone('UTC')).toBe('UTC')
    expect(resolveTimeZone('Nada/Nada')).toBeNull()
    expect(resolveTimeZone('')).toBeNull()
    expect(resolveTimeZone(null)).toBeNull()
    expect(resolveTimeZone(42)).toBeNull()
  })
  it('una zona inválida cae a la zona del runtime', () => {
    expect(calendarToday(at('2027-01-01T05:59:00Z'), 'Nada/Nada')).toBe('2026-12-31')
  })
  it('browserTimeZone es la del runtime', () => {
    expect(browserTimeZone()).toBe(GT)
  })
  it('timeZoneToPersist solo pide escribir cuando cambia', () => {
    expect(timeZoneToPersist(undefined, GT)).toBe(GT)
    expect(timeZoneToPersist('UTC', GT)).toBe(GT)
    expect(timeZoneToPersist(GT, GT)).toBeNull()
    expect(timeZoneToPersist(GT, null)).toBeNull()
  })
})

describe('laterUtcMonthKey (guardia del cierre de mes)', () => {
  it.each([
    ['2026-12', '2026-12-31T23:59:00Z', null],
    ['2026-12', '2027-01-01T00:01:00Z', '2027-01'],
    ['2026-12', '2027-01-01T05:59:00Z', '2027-01'],
    ['2027-01', '2027-01-01T06:01:00Z', null],
    ['2027-01', '2027-02-01T03:00:00Z', '2027-02'],
    ['2027-02', '2027-01-31T23:00:00Z', null],
  ])('%s a las %s → %s', (mk, iso, want) => {
    expect(laterUtcMonthKey(mk, at(iso))).toBe(want)
  })
})

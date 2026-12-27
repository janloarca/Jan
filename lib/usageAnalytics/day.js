// Días y semanas de la analítica, siempre en America/Guatemala.
//
// Un día de uso es el día que vivió el usuario en Guatemala, no el día UTC
// del servidor. A las 19:00 en Guatemala ya es el día siguiente en UTC: si
// el corte fuera UTC, la noche de cada domingo se iría a la semana siguiente
// y el reporte semanal mentiría justo cuando más se usa Flujo.

export const USAGE_TZ = 'America/Guatemala'

const DAY_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: USAGE_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const WEEKDAY_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: USAGE_TZ,
  weekday: 'short',
})

const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

export function usageDayISO(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now)
  if (isNaN(d.getTime())) return null
  return DAY_FMT.format(d)
}

export function isUsageDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

// Mediodía UTC del día calendario: suficiente para preguntar el weekday en
// Guatemala sin que el borde de medianoche mueva el día.
function utcNoonOf(day) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
}

export function addUsageDays(day, delta) {
  if (!isUsageDay(day) || !Number.isInteger(delta)) return null
  const [y, m, d] = day.split('-').map(Number)
  const next = new Date(Date.UTC(y, m - 1, d + delta, 12, 0, 0))
  const yy = next.getUTCFullYear()
  const mm = String(next.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(next.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export function guatemalaWeekday(day) {
  if (!isUsageDay(day)) return null
  return WEEKDAY_INDEX[WEEKDAY_FMT.format(utcNoonOf(day))] ?? null
}

// Semana lunes–domingo. `week` puede ser cualquier día de esa semana.
export function guatemalaWeekBounds(week) {
  const day = isUsageDay(week) ? week : usageDayISO(week instanceof Date ? week : new Date())
  if (!day) return null
  const wd = guatemalaWeekday(day)
  if (wd == null) return null
  const mondayOffset = wd === 0 ? -6 : 1 - wd
  const start = addUsageDays(day, mondayOffset)
  const end = addUsageDays(start, 6)
  return { start, end, days: listUsageDays(start, end) }
}

export function previousWeekBounds(week) {
  const bounds = guatemalaWeekBounds(week)
  if (!bounds) return null
  return guatemalaWeekBounds(addUsageDays(bounds.start, -7))
}

// Por defecto el reporte mira la última semana YA CERRADA (el domingo
// anterior, o hoy si hoy es domingo y se pide después de... no: una semana
// cierra el domingo. Si hoy es lunes, la última cerrada es la que terminó
// ayer. Si hoy es domingo, la semana en curso todavía no cerró, así que
// también se toma la anterior. El caller puede pedir la semana en curso
// pasando un día de ella.
export function lastCompletedWeekBounds(now = new Date()) {
  const today = usageDayISO(now)
  const current = guatemalaWeekBounds(today)
  if (!current) return null
  if (today === current.end) {
    // Domingo: la semana cierra hoy, pero el día todavía corre. El reporte
    // "de la semana" por defecto es la anterior, ya completa.
    return previousWeekBounds(today)
  }
  return previousWeekBounds(today)
}

export function listUsageDays(start, end) {
  if (!isUsageDay(start) || !isUsageDay(end) || start > end) return []
  const out = []
  let cur = start
  while (cur && cur <= end) {
    out.push(cur)
    cur = addUsageDays(cur, 1)
    if (out.length > 400) break
  }
  return out
}

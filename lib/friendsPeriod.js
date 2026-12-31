// El PERÍODO al que pertenece un rendimiento de Amigos: su año y su mes.
//
// ⛔ UNA SOLA DEFINICIÓN. El año y el mes de un YTD/MTD los deciden hoy varias
// superficies con `getUTCFullYear()`/`getUTCMonth()`. Amigos necesita además
// saber a qué período corresponde un perfil YA PUBLICADO, para no mostrar el
// rendimiento de 2026 como si fuera de 2027. Si cada lector decidiera el
// período por su cuenta, el cliente y el servidor podrían discrepar justo en
// el borde.
//
// Convención actual: las fronteras van en UTC, igual que el YTD de Patrimonio
// (#668) y que las fechas 'YYYY-MM-DD' de los snapshots. Cuando el cambio de
// año pase a medianoche LOCAL, se cambia SOLO `periodParts` (y, si el
// servidor tiene que usar la zona de cada usuario, se le pasa esa zona como
// segundo argumento): todos los llamadores de Amigos leen de acá.
//
// El mes se numera 1-12.

export function periodParts(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now)
  if (Number.isNaN(d.getTime())) return null
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }
}

const pad = (n) => String(n).padStart(2, '0')

export function currentPeriod(now = new Date()) {
  const p = periodParts(now)
  if (!p) return null
  return {
    ...p,
    yearKey: String(p.year),
    monthKey: `${p.year}-${pad(p.month)}`,
    dayKey: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
  }
}

// El período guardado en un perfil, o null si no tiene uno válido.
export function periodFromDayKey(dayKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey || ''))
  if (!m) return null
  return { year: Number(m[1]), month: Number(m[2]) }
}

export function storedPeriod(profile) {
  const y = Number(profile?.periodYear)
  const m = Number(profile?.periodMonth)
  if (Number.isInteger(y) && y >= 1970 && Number.isInteger(m) && m >= 1 && m <= 12) return { year: y, month: m }
  return null
}

// Período de un perfil publicado. Sin período guardado (perfiles anteriores a
// este cambio) se usa `updatedAt` como respaldo: es el instante en que el
// servidor escribió esa publicación. Sin ninguno de los dos no se puede
// afirmar que sea del período actual, así que devuelve null (= anterior).
export function profilePeriod(profile) {
  const stored = storedPeriod(profile)
  if (stored) return stored
  const stamp = profile?.updatedAt || profile?.stats?.all?.updatedAt || profile?.stats?.ibkr?.updatedAt
  if (!stamp) return null
  const p = periodParts(stamp)
  return p ? { year: p.year, month: p.month } : null
}

export function sameYear(period, now = new Date()) {
  const cur = currentPeriod(now)
  return !!period && !!cur && period.year === cur.year
}

export function sameMonth(period, now = new Date()) {
  const cur = currentPeriod(now)
  return !!period && !!cur && period.year === cur.year && period.month === cur.month
}

// Devuelve una copia del bloque de estadísticas sin las cifras de un período
// anterior: el año si el perfil es de otro año, el mes si es de otro mes.
// No muta el original (puede venir de una caché compartida).
export function maskStaleStats(stats, period, now = new Date()) {
  if (!stats || typeof stats !== 'object') return stats
  const out = { ...stats }
  if (!sameYear(period, now)) {
    out.ytd = null
    out.ytdOob = null
  }
  if (!sameMonth(period, now)) {
    out.mtd = null
    out.mtdOob = null
  }
  return out
}

// Perfil listo para LEER: sus bloques sin cifras de períodos anteriores.
// Devuelve el mismo objeto si no hay nada que descartar.
export function profileForCurrentPeriod(profile, now = new Date()) {
  if (!profile || typeof profile !== 'object') return profile
  const period = profilePeriod(profile)
  const stats = profile.stats
  if (!stats || typeof stats !== 'object') return profile
  const all = maskStaleStats(stats.all, period, now)
  const ibkr = stats.ibkr ? maskStaleStats(stats.ibkr, period, now) : stats.ibkr
  if (all === stats.all && ibkr === stats.ibkr) return profile
  return { ...profile, stats: { ...stats, all, ...(stats.ibkr ? { ibkr } : {}) } }
}

// ¿Hay que rechazar esta publicación porque es de un período anterior?
// Sin período declarado o con uno inválido también se rechaza: una pestaña
// anterior a este cambio no dice de qué período son sus cifras, y guardarlas
// las fecharía como del período actual. Los perfiles YA guardados sin período
// se siguen leyendo con el respaldo de updatedAt (profilePeriod).
export function isPreviousPeriodClaim(body, now = new Date()) {
  if (!body) return true
  const y = body.periodYear
  const m = body.periodMonth
  if (!Number.isInteger(y) || !Number.isInteger(m) || y < 1970 || m < 1 || m > 12) return true
  const cur = currentPeriod(now)
  if (!cur) return true
  return y < cur.year || (y === cur.year && m < cur.month)
}

// Tras un rechazo, el cliente solo republica si su reloj ya está en un
// período posterior al que envió. Si su reloj sigue igual (desfase con el
// servidor), reenviar daría el mismo rechazo.
export function canRecoverStalePeriod(sent, now = new Date()) {
  const y = sent?.periodYear
  const m = sent?.periodMonth
  if (!Number.isInteger(y) || !Number.isInteger(m) || y < 1970 || m < 1 || m > 12) return false
  return isPreviousPeriodClaim(sent, now)
}

// ¿Una calibración YTD pertenece al año en curso?
//
// El modal de calibración fecha la YTD en '<año>-01-01'. El arranque del año
// también puede ser el cierre de fines de diciembre anterior: es la misma
// ventana de ±15 días que usa `findYearStartAnchor` (1-15 de enero del año, o
// 17-31 de diciembre del anterior). Una calibración del 1 de enero de 2026 NO
// es el arranque de 2027.
const ANCHOR_WINDOW_MS = 15 * 86400000
export function isCurrentYearCalibration(cal, now = new Date()) {
  const date = String(cal?.date || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const cur = currentPeriod(now)
  if (!cur) return false
  const ts = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(ts)) return false
  const jan1 = Date.UTC(cur.year, 0, 1)
  if (Math.abs(ts - jan1) > ANCHOR_WINDOW_MS) return false
  const y = Number(date.slice(0, 4))
  const m = Number(date.slice(5, 7))
  return (y === cur.year && m === 1) || (y === cur.year - 1 && m === 12)
}

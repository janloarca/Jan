import { calendarParts, resolveTimeZone } from './calendarClock'

// El PERÍODO al que pertenece un rendimiento de Amigos: su año y su mes.
//
// ⛔ UNA SOLA DEFINICIÓN. El año y el mes de un YTD/MTD los deciden hoy varias
// superficies con `getUTCFullYear()`/`getUTCMonth()`. Amigos necesita además
// saber a qué período corresponde un perfil YA PUBLICADO, para no mostrar el
// rendimiento de 2026 como si fuera de 2027. Si cada lector decidiera el
// período por su cuenta, el cliente y el servidor podrían discrepar justo en
// el borde.
//
// Convención (31 dic 2026, pedido del usuario): el período cambia a la
// MEDIANOCHE LOCAL de cada usuario (lib/calendarClock.js). En el navegador,
// sin zona, manda el reloj del navegador. En el SERVIDOR hay que pasar la zona
// del usuario como segundo argumento; sin ella el servidor queda en UTC, que es
// como se fecharon los perfiles publicados antes de este cambio.
//
// El mes se numera 1-12.

export function periodParts(now = new Date(), timeZone = undefined) {
  const p = calendarParts(now, timeZone)
  return p ? { year: p.year, month: p.month, day: p.day } : null
}

// La zona con la que se fechó un perfil publicado. Los perfiles anteriores a
// la medianoche local no la guardan: se publicaron con el período en UTC.
export function profileTimeZone(profile) {
  return resolveTimeZone(profile?.periodTz) || 'UTC'
}

const pad = (n) => String(n).padStart(2, '0')

export function currentPeriod(now = new Date(), timeZone = undefined) {
  const p = periodParts(now, timeZone)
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
  const p = periodParts(stamp, profileTimeZone(profile))
  return p ? { year: p.year, month: p.month } : null
}

export function sameYear(period, now = new Date(), timeZone = undefined) {
  const cur = currentPeriod(now, timeZone)
  return !!period && !!cur && period.year === cur.year
}

export function sameMonth(period, now = new Date(), timeZone = undefined) {
  const cur = currentPeriod(now, timeZone)
  return !!period && !!cur && period.year === cur.year && period.month === cur.month
}

// ⛔ ¿Cuenta esta fila en un ranking, con usuarios en zonas distintas?
//
// Dos condiciones, las dos necesarias:
//   1. Su período es el período EN CURSO DE SU DUEÑO (en la zona con la que
//      publicó). Si no, es una cifra vieja de alguien que no ha vuelto a entrar.
//   2. Si hay quien MIRA (`viewerTimeZone`), su período es también el de quien
//      mira. Entre las 00:00 de Guatemala y las 00:00 de Los Ángeles conviven
//      perfiles de 2026 y de 2027: rankear un año completo de 2026 junto a un
//      0% de 2027 compararía cosas distintas. Cada persona ve el ranking de SU
//      año (o mes) en curso.
// Sin quien mira (correos y fotos semanales del cron) manda solo la primera.
export function isCurrentForRanking(period, { metric = 'ytd', now = new Date(), ownerTimeZone = 'UTC', viewerTimeZone = null } = {}) {
  const same = metric === 'mtd' ? sameMonth : sameYear
  if (!same(period, now, ownerTimeZone)) return false
  if (viewerTimeZone && !same(period, now, viewerTimeZone)) return false
  return true
}

// Devuelve una copia del bloque de estadísticas sin las cifras de un período
// anterior: el año si el perfil es de otro año, el mes si es de otro mes.
// No muta el original (puede venir de una caché compartida).
export function maskStaleStats(stats, period, now = new Date(), { ownerTimeZone = undefined, viewerTimeZone = null } = {}) {
  if (!stats || typeof stats !== 'object') return stats
  const out = { ...stats }
  if (!isCurrentForRanking(period, { metric: 'ytd', now, ownerTimeZone, viewerTimeZone })) {
    out.ytd = null
    out.ytdOob = null
  }
  if (!isCurrentForRanking(period, { metric: 'mtd', now, ownerTimeZone, viewerTimeZone })) {
    out.mtd = null
    out.mtdOob = null
  }
  return out
}

// Perfil listo para LEER: sus bloques sin cifras de períodos anteriores.
// Devuelve el mismo objeto si no hay nada que descartar.
export function profileForCurrentPeriod(profile, now = new Date(), { viewerTimeZone = null } = {}) {
  if (!profile || typeof profile !== 'object') return profile
  const period = profilePeriod(profile)
  const stats = profile.stats
  if (!stats || typeof stats !== 'object') return profile
  const opts = { ownerTimeZone: profileTimeZone(profile), viewerTimeZone }
  const all = maskStaleStats(stats.all, period, now, opts)
  const ibkr = stats.ibkr ? maskStaleStats(stats.ibkr, period, now, opts) : stats.ibkr
  if (all === stats.all && ibkr === stats.ibkr) return profile
  return { ...profile, stats: { ...stats, all, ...(stats.ibkr ? { ibkr } : {}) } }
}

// ¿Hay que rechazar esta publicación porque es de un período anterior?
// Sin período declarado o con uno inválido también se rechaza: una pestaña
// anterior a este cambio no dice de qué período son sus cifras, y guardarlas
// las fecharía como del período actual. Los perfiles YA guardados sin período
// se siguen leyendo con el respaldo de updatedAt (profilePeriod).
//
// La zona: la que declara la publicación (`timeZone`, la del navegador que
// calculó las cifras). Una pestaña anterior a la medianoche local no la manda
// y calculó su período en UTC, así que sin zona válida se valida en UTC.
export function claimTimeZone(body) {
  return resolveTimeZone(body?.timeZone) || 'UTC'
}

export function isPreviousPeriodClaim(body, now = new Date()) {
  if (!body) return true
  const y = body.periodYear
  const m = body.periodMonth
  if (!Number.isInteger(y) || !Number.isInteger(m) || y < 1970 || m < 1 || m > 12) return true
  const cur = currentPeriod(now, claimTimeZone(body))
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

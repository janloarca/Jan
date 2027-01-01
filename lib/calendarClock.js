// ⛔ EL DÍA, EL MES Y EL AÑO EN CURSO DEL USUARIO, en UNA sola definición.
//
// Pedido del usuario (31 dic 2026): el año, el mes y el día cambian a la
// MEDIANOCHE LOCAL de cada usuario, no a la medianoche UTC (que en Guatemala son
// las 6 de la tarde). Antes cada superficie leía `new Date().getUTCFullYear()`
// por su cuenta, así que el YTD del encabezado, la gráfica AÑO, la Hoja, Amigos y
// los correos cambiaban de año a las 18:00 GT y la pantalla de dividendos (que
// leía la hora local) a la medianoche: dos años distintos en la misma pantalla.
//
// LA DISTINCIÓN QUE NO CAMBIA (lib/localDate.js, yearBoundaryUtc.test.js):
//
//   · Los DATOS de fecha sola ('YYYY-MM-DD' de un snapshot, de una transacción,
//     del NAV del broker) se siguen leyendo como medianoche UTC. '2026-12-31' es
//     el 31 de diciembre en todas partes, y los `ts` de la serie salen de
//     `Date.parse('YYYY-MM-DD')`. Eso NO se toca.
//   · Lo que cambia es SOLO la pregunta "¿qué día es HOY para este usuario?".
//     Esa respuesta se expresa en el MISMO formato de fecha sola: un 'YYYY-MM-DD'
//     o el `Date.UTC(y, m, d)` de ese día. Así toda la aritmética existente con
//     `Date.UTC(year, 0, 1)` y `getUTC*` sigue valiendo: solo cambia de dónde
//     sale `year`.
//
// ZONA HORARIA:
//   · En el navegador, sin `timeZone`, manda el reloj del propio navegador (la
//     zona en la que vive el usuario).
//   · En el SERVIDOR (correos, link compartido, Amigos) el runtime corre en UTC,
//     así que hay que pasar la zona del usuario: `settings/preferences.timeZone`
//     (la guarda el tablero, ver `timeZoneToPersist`) o `periodTz` del perfil
//     de Amigos. Sin zona válida, el servidor queda en UTC, que es lo de antes.
//   · Una zona inválida se ignora (se usa la del runtime): un texto arbitrario
//     del cliente no puede tumbar una ruta.

const formatters = new Map()

function formatterFor(timeZone) {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23',
    })
    formatters.set(timeZone, f)
  }
  return f
}

// La zona IANA canónica, o null si no es una zona válida.
export function resolveTimeZone(timeZone) {
  if (typeof timeZone !== 'string') return null
  const tz = timeZone.trim()
  if (!tz || tz.length > 64) return null
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

// La zona del navegador (o del runtime), o null si no se puede saber.
export function browserTimeZone() {
  try {
    return resolveTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
  } catch {
    return null
  }
}

function toDate(now) {
  if (now instanceof Date) return now
  if (now == null) return new Date()
  return new Date(now)
}

// { year, month (1-12), day, hour, minute, second } del reloj de pared del
// usuario. null si `now` no es una fecha válida.
export function calendarParts(now = new Date(), timeZone = undefined) {
  const d = toDate(now)
  if (Number.isNaN(d.getTime())) return null
  const tz = timeZone ? resolveTimeZone(timeZone) : null
  if (!tz) {
    return {
      year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(),
      hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds(),
    }
  }
  const out = {}
  for (const p of formatterFor(tz).formatToParts(d)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value)
  }
  return {
    year: out.year, month: out.month, day: out.day,
    hour: out.hour === 24 ? 0 : out.hour, minute: out.minute, second: out.second,
  }
}

const pad = (n) => String(n).padStart(2, '0')

// HOY del usuario como fecha sola, 'YYYY-MM-DD'.
export function calendarToday(now = new Date(), timeZone = undefined) {
  const p = calendarParts(now, timeZone)
  return p ? `${p.year}-${pad(p.month)}-${pad(p.day)}` : null
}

// El mes en curso del usuario, 'YYYY-MM'.
export function calendarMonthKey(now = new Date(), timeZone = undefined) {
  const p = calendarParts(now, timeZone)
  return p ? `${p.year}-${pad(p.month)}` : null
}

// El año en curso del usuario.
export function calendarYear(now = new Date(), timeZone = undefined) {
  const p = calendarParts(now, timeZone)
  return p ? p.year : null
}

// HOY del usuario como `Date` a medianoche UTC de ese día: el mismo formato de
// fecha sola que el resto del repo, así que `getUTCFullYear()`,
// `getUTCMonth()`, `getUTCDate()`, `getUTCDay()` y `Date.UTC(...)` sobre él
// devuelven el calendario del usuario. NO es un instante: no se compara contra
// `Date.now()` para medir tiempo transcurrido.
export function calendarDate(now = new Date(), timeZone = undefined) {
  const p = calendarParts(now, timeZone)
  return p ? new Date(Date.UTC(p.year, p.month - 1, p.day)) : new Date(NaN)
}

// Medianoche UTC del 1 de enero del año en curso del usuario (el inicio de la
// ventana YTD en el formato de los `ts` de la serie).
export function calendarYearStartTs(now = new Date(), timeZone = undefined) {
  const p = calendarParts(now, timeZone)
  return p ? Date.UTC(p.year, 0, 1) : null
}

// Medianoche UTC del día 1 del mes en curso del usuario.
export function calendarMonthStartTs(now = new Date(), timeZone = undefined) {
  const p = calendarParts(now, timeZone)
  return p ? Date.UTC(p.year, p.month - 1, 1) : null
}

// El mes UTC de `now` cuando va POR DELANTE de `monthKey` ('YYYY-MM'), o null.
//
// Para la escritura del mes en curso de la Hoja: al oeste de UTC, entre las
// 18:00 (Guatemala) y la medianoche del último día del mes, el mes UTC ya es el
// siguiente. Si para entonces ya existe el doc de ese mes (lo escribió la
// versión anterior, que cortaba en UTC, u otro dispositivo), el mes local ya
// quedó cerrado y su cierre guardado no se pisa. Fuera de esa ventana devuelve
// null y no cuesta ninguna lectura.
export function laterUtcMonthKey(monthKey, now = new Date()) {
  const d = toDate(now)
  if (Number.isNaN(d.getTime()) || !/^\d{4}-\d{2}$/.test(String(monthKey || ''))) return null
  const utcKey = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
  return utcKey > monthKey ? utcKey : null
}

// La zona que el tablero tiene que guardar en `settings/preferences.timeZone`
// para que el servidor (correos, link compartido, Amigos) corte el período
// igual que la pantalla, o null si no hay nada que escribir. UNA escritura por
// cambio de zona (un viaje, otro dispositivo), nunca en cada carga.
export function timeZoneToPersist(savedTimeZone, current = browserTimeZone()) {
  const tz = resolveTimeZone(current)
  if (!tz) return null
  return resolveTimeZone(savedTimeZone) === tz ? null : tz
}

import { ACTION_LABELS, SECTION_LABELS, catalogFor } from './catalog.js'
import { guatemalaWeekBounds, previousWeekBounds } from './day.js'
import { sanitizeStoredUsageDoc } from './sanitize.js'

function emptySide() {
  return {
    uniqueUsers: 0,
    totalSeconds: 0,
    phoneSeconds: 0,
    desktopSeconds: 0,
    phoneUsers: 0,
    desktopUsers: 0,
    sections: {},
    actions: {},
  }
}

function ensureSection(side, id) {
  if (!side.sections[id]) {
    side.sections[id] = {
      id,
      seconds: 0,
      uniqueUsers: 0,
      phoneSeconds: 0,
      desktopSeconds: 0,
      _users: new Set(),
    }
  }
  return side.sections[id]
}

function ensureAction(side, id) {
  if (!side.actions[id]) {
    side.actions[id] = { id, count: 0, uniqueUsers: 0, _users: new Set() }
  }
  return side.actions[id]
}

function ingestDoc(side, doc, users, phoneUsers, desktopUsers) {
  users.add(doc.uid)
  if ((doc.devices.phone || 0) > 0) phoneUsers.add(doc.uid)
  if ((doc.devices.desktop || 0) > 0) desktopUsers.add(doc.uid)
  side.phoneSeconds += doc.devices.phone || 0
  side.desktopSeconds += doc.devices.desktop || 0
  side.totalSeconds += (doc.devices.phone || 0) + (doc.devices.desktop || 0)

  for (const [id, seconds] of Object.entries(doc.sections)) {
    const row = ensureSection(side, id)
    row.seconds += seconds
    row._users.add(doc.uid)
    const split = doc.sectionDevices[id] || {}
    row.phoneSeconds += split.phone || 0
    row.desktopSeconds += split.desktop || 0
  }
  for (const [id, count] of Object.entries(doc.actions)) {
    const row = ensureAction(side, id)
    row.count += count
    row._users.add(doc.uid)
  }
}

function finalizeSide(side, users, phoneUsers, desktopUsers, catalog) {
  side.uniqueUsers = users.size
  side.phoneUsers = phoneUsers.size
  side.desktopUsers = desktopUsers.size

  const sectionIds = catalog?.sections?.length ? catalog.sections : Object.keys(side.sections)
  const actionIds = catalog?.actions?.length ? catalog.actions : Object.keys(side.actions)

  const sections = sectionIds.map((id) => {
    const row = side.sections[id] || {
      id, seconds: 0, uniqueUsers: 0, phoneSeconds: 0, desktopSeconds: 0, _users: new Set(),
    }
    return {
      id,
      label: SECTION_LABELS[id] || { es: id, en: id },
      seconds: row.seconds,
      uniqueUsers: row._users.size,
      phoneSeconds: row.phoneSeconds,
      desktopSeconds: row.desktopSeconds,
    }
  }).sort((a, b) => b.seconds - a.seconds || a.id.localeCompare(b.id))

  const actions = actionIds.map((id) => {
    const row = side.actions[id] || { id, count: 0, _users: new Set() }
    return {
      id,
      label: ACTION_LABELS[id] || { es: id, en: id },
      count: row.count,
      uniqueUsers: row._users.size,
    }
  }).sort((a, b) => b.uniqueUsers - a.uniqueUsers || b.count - a.count || a.id.localeCompare(b.id))

  return {
    uniqueUsers: side.uniqueUsers,
    totalSeconds: side.totalSeconds,
    phoneSeconds: side.phoneSeconds,
    desktopSeconds: side.desktopSeconds,
    phoneUsers: side.phoneUsers,
    desktopUsers: side.desktopUsers,
    sections,
    actions,
  }
}

function deltaOf(current, previous) {
  return {
    uniqueUsers: current.uniqueUsers - previous.uniqueUsers,
    totalSeconds: current.totalSeconds - previous.totalSeconds,
    phoneSeconds: current.phoneSeconds - previous.phoneSeconds,
    desktopSeconds: current.desktopSeconds - previous.desktopSeconds,
    phoneUsers: current.phoneUsers - previous.phoneUsers,
    desktopUsers: current.desktopUsers - previous.desktopUsers,
  }
}

function withWow(currentRows, previousRows, key) {
  const prev = new Map(previousRows.map((r) => [r.id, r]))
  return currentRows.map((row) => {
    const before = prev.get(row.id) || { seconds: 0, count: 0, uniqueUsers: 0 }
    return {
      ...row,
      previousSeconds: before.seconds || 0,
      previousCount: before.count || 0,
      previousUniqueUsers: before.uniqueUsers || 0,
      deltaSeconds: (row.seconds || 0) - (before.seconds || 0),
      deltaCount: (row.count || 0) - (before.count || 0),
      deltaUniqueUsers: (row.uniqueUsers || 0) - (before.uniqueUsers || 0),
      rankKey: row[key],
    }
  }).map(({ rankKey, ...rest }) => rest)
}

function aggregateWeek(docs, product, bounds) {
  const side = emptySide()
  const users = new Set()
  const phoneUsers = new Set()
  const desktopUsers = new Set()
  const daySet = new Set(bounds.days)
  for (const raw of docs) {
    const doc = sanitizeStoredUsageDoc(raw, raw?.uid)
    if (!doc) continue
    if (doc.product !== product) continue
    if (!daySet.has(doc.day)) continue
    ingestDoc(side, doc, users, phoneUsers, desktopUsers)
  }
  return finalizeSide(side, users, phoneUsers, desktopUsers, catalogFor(product))
}

// `docs` son los documentos diarios YA leídos (uid, day, product, sections,
// actions, devices). El agregador no habla con Firebase: así el reporte se
// prueba sin emulador y el endpoint solo se ocupa de leer y autenticar.
export function buildWeeklyUsageReport({
  docs = [],
  product = 'flow',
  week,
  now = new Date(),
} = {}) {
  const bounds = guatemalaWeekBounds(week || now)
  const prev = previousWeekBounds(bounds.start)
  const current = aggregateWeek(docs, product, bounds)
  const previous = aggregateWeek(docs, product, prev)

  return {
    product,
    timezone: 'America/Guatemala',
    week: { start: bounds.start, end: bounds.end },
    previousWeek: { start: prev.start, end: prev.end },
    current: {
      ...current,
      sections: withWow(current.sections, previous.sections, 'seconds'),
      actions: withWow(current.actions, previous.actions, 'uniqueUsers'),
    },
    previous,
    change: deltaOf(current, previous),
  }
}

export function formatWeeklyUsageReportText(report) {
  if (!report) return ''
  const lines = []
  lines.push(`Chispu usage · ${report.product} · ${report.week.start} → ${report.week.end} (${report.timezone})`)
  lines.push(`Compared with ${report.previousWeek.start} → ${report.previousWeek.end}`)
  lines.push('')
  lines.push(`People: ${report.current.uniqueUsers} (${signed(report.change.uniqueUsers)} vs previous week)`)
  lines.push(`Active time: ${fmtMin(report.current.totalSeconds)} (${signedMin(report.change.totalSeconds)})`)
  lines.push(`Phone: ${fmtMin(report.current.phoneSeconds)} · ${report.current.phoneUsers} people`)
  lines.push(`Desktop: ${fmtMin(report.current.desktopSeconds)} · ${report.current.desktopUsers} people`)
  lines.push('')
  lines.push('Time by section')
  for (const row of report.current.sections) {
    if (row.seconds === 0 && row.previousSeconds === 0) continue
    lines.push(`  ${row.label.en}: ${fmtMin(row.seconds)} · ${row.uniqueUsers} people · phone ${fmtMin(row.phoneSeconds)} / desktop ${fmtMin(row.desktopSeconds)} · ${signedMin(row.deltaSeconds)}`)
  }
  lines.push('')
  lines.push('Actions (unique people)')
  for (const row of report.current.actions) {
    if (row.count === 0 && row.previousCount === 0) continue
    lines.push(`  ${row.label.en}: ${row.uniqueUsers} people · ${row.count} times · ${signed(row.deltaUniqueUsers)} people vs previous week`)
  }
  return lines.join('\n')
}

function signed(n) {
  if (n > 0) return `+${n}`
  return String(n)
}

function fmtMin(seconds) {
  const m = Math.round((seconds || 0) / 60)
  return `${m} min`
}

function signedMin(seconds) {
  const m = Math.round((seconds || 0) / 60)
  return `${m > 0 ? '+' : ''}${m} min`
}

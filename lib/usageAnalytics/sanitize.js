import {
  USAGE_DEVICES,
  isAllowedAction,
  isAllowedSection,
  isKnownProduct,
} from './catalog.js'
import { isUsageDay } from './day.js'

// Tope por flush: un reloj trabado no puede inflar un día con horas de un
// solo envío. 15 minutos cubre de sobra el intervalo de flush (~45 s) más
// una pestaña que se durmió un rato.
export const MAX_SECONDS_PER_FLUSH = 15 * 60
export const MAX_ACTION_COUNT_PER_FLUSH = 200

const FORBIDDEN_KEY = /amount|merchant|description|note|memo|balance|price|currency|account|iban|card|email|name/i

function asNonNegInt(value, max) {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(max, Math.floor(n))
}

function sanitizeCountMap(raw, allowed, max) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [key, value] of Object.entries(raw)) {
    if (FORBIDDEN_KEY.test(key)) continue
    if (!allowed(key)) continue
    const n = asNonNegInt(value, max)
    if (n > 0) out[key] = n
  }
  return out
}

function sanitizeDeviceMap(raw, max) {
  return sanitizeCountMap(raw, (key) => USAGE_DEVICES.includes(key), max)
}

function sanitizeSectionDevices(raw, product, max) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [section, devices] of Object.entries(raw)) {
    if (!isAllowedSection(product, section)) continue
    const clean = sanitizeDeviceMap(devices, max)
    if (Object.keys(clean).length > 0) out[section] = clean
  }
  return out
}

// Recibe lo que el cliente ACUMULÓ y devuelve solo lo que se puede escribir.
// Nunca copia un campo que no esté en esta lista.
export function sanitizeUsageDelta(raw) {
  if (!raw || typeof raw !== 'object') return null
  const product = raw.product
  const day = raw.day
  if (!isKnownProduct(product) || !isUsageDay(day)) return null

  const sections = sanitizeCountMap(raw.sections, (key) => isAllowedSection(product, key), MAX_SECONDS_PER_FLUSH)
  const actions = sanitizeCountMap(raw.actions, (key) => isAllowedAction(product, key), MAX_ACTION_COUNT_PER_FLUSH)
  const devices = sanitizeDeviceMap(raw.devices, MAX_SECONDS_PER_FLUSH)
  const sectionDevices = sanitizeSectionDevices(raw.sectionDevices, product, MAX_SECONDS_PER_FLUSH)

  if (
    Object.keys(sections).length === 0
    && Object.keys(actions).length === 0
    && Object.keys(devices).length === 0
  ) {
    return null
  }

  return { product, day, sections, actions, devices, sectionDevices }
}

// El documento que YA está en Firestore, leído para el reporte. Descarta
// cualquier llave que no pertenezca al catálogo, por si un cliente viejo o
// manipulado escribió de más.
export function sanitizeStoredUsageDoc(raw, fallbackUid = null) {
  if (!raw || typeof raw !== 'object') return null
  const product = raw.product
  const day = raw.day
  if (!isKnownProduct(product) || !isUsageDay(day)) return null
  const uid = typeof raw.uid === 'string' && raw.uid ? raw.uid : fallbackUid
  if (!uid || typeof uid !== 'string') return null

  const sections = sanitizeCountMap(raw.sections, (key) => isAllowedSection(product, key), 24 * 60 * 60)
  const actions = sanitizeCountMap(raw.actions, (key) => isAllowedAction(product, key), 100000)
  const devices = sanitizeDeviceMap(raw.devices, 24 * 60 * 60)
  const sectionDevices = sanitizeSectionDevices(raw.sectionDevices, product, 24 * 60 * 60)

  return { uid, product, day, sections, actions, devices, sectionDevices }
}

export function usageDocContainsForbidden(raw) {
  if (!raw || typeof raw !== 'object') return false
  const stack = [raw]
  while (stack.length) {
    const cur = stack.pop()
    if (!cur || typeof cur !== 'object') continue
    for (const [key, value] of Object.entries(cur)) {
      if (FORBIDDEN_KEY.test(key)) return true
      if (value && typeof value === 'object') stack.push(value)
    }
  }
  return false
}

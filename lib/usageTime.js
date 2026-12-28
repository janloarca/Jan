// Motor puro de la analítica de uso: semana ISO, inactividad, elección de
// la función activa (la más específica, sin doble conteo) y saneado del
// lote que viaja al servidor. Nada de esto lee montos ni identidad.

import {
  FEATURE_SET,
  PRODUCT_SET,
  isKnownFeature,
  isKnownProduct,
} from './usageCatalog'

export const IDLE_MS = 60 * 1000
export const TICK_MS = 1000
export const FLUSH_MS = 120 * 1000
export const MAX_MS_PER_BUCKET = 10 * 60 * 1000
export const MAX_COUNT_PER_BUCKET = 500
export const OPT_OUT_KEY = 'chispudo-usage-opt-out'
export const USAGE_PREF_EVENT = 'chispu-usage-pref'

export function isoWeekId(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

export function isIsoWeekId(value) {
  return typeof value === 'string' && /^\d{4}-W\d{2}$/.test(value)
}

export function isIdle(lastActivityAt, now, idleMs = IDLE_MS) {
  if (!Number.isFinite(lastActivityAt) || !Number.isFinite(now)) return true
  return now - lastActivityAt >= idleMs
}

export function isDocumentVisible(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return false
  return doc.visibilityState !== 'hidden'
}

// Entre las marcas visibles, gana la más profunda (más ancestros). Un overlay
// (modal, tour, chat) gana sobre cualquier sección de la página: el tiempo
// va a UNA sola función en cada instante.
export function pickActiveFeature(candidates, overlayId = null) {
  if (overlayId && isKnownFeature(overlayId)) return overlayId
  let best = null
  for (const c of candidates || []) {
    if (!c || !c.visible || !isKnownFeature(c.id)) continue
    if (!best || c.depth > best.depth || (c.depth === best.depth && c.area > best.area)) {
      best = c
    }
  }
  return best ? best.id : null
}

export function emptyBucket() {
  return { ms: 0, opens: 0, interactions: 0 }
}

export function addToBucket(map, id, patch) {
  if (!id) return map
  const cur = map[id] || emptyBucket()
  map[id] = {
    ms: cur.ms + (patch.ms || 0),
    opens: cur.opens + (patch.opens || 0),
    interactions: cur.interactions + (patch.interactions || 0),
  }
  return map
}

function clampInt(n, max) {
  const v = Math.round(Number(n) || 0)
  if (!Number.isFinite(v) || v <= 0) return 0
  return Math.min(v, max)
}

function sanitizeBucket(raw, { allowInteractions }) {
  if (!raw || typeof raw !== 'object') return null
  const ms = clampInt(raw.ms, MAX_MS_PER_BUCKET)
  const opens = clampInt(raw.opens, MAX_COUNT_PER_BUCKET)
  const interactions = allowInteractions ? clampInt(raw.interactions, MAX_COUNT_PER_BUCKET) : 0
  if (ms === 0 && opens === 0 && interactions === 0) return null
  return allowInteractions ? { ms, opens, interactions } : { ms, opens }
}

// Recorta el lote a ids conocidos y topes. Cualquier otra llave (montos,
// nombres, texto) se tira. `demo: true` hace que el servidor ignore el lote.
export function sanitizeFlush(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'invalid' }
  if (body.demo === true) return { ok: true, demo: true, week: null, products: {}, features: {} }
  const week = isIsoWeekId(body.week) ? body.week : isoWeekId()
  const products = {}
  const features = {}
  const rawProducts = body.products && typeof body.products === 'object' ? body.products : {}
  const rawFeatures = body.features && typeof body.features === 'object' ? body.features : {}
  for (const [id, raw] of Object.entries(rawProducts)) {
    if (!isKnownProduct(id) || !PRODUCT_SET.has(id)) continue
    const bucket = sanitizeBucket(raw, { allowInteractions: false })
    if (bucket) products[id] = bucket
  }
  for (const [id, raw] of Object.entries(rawFeatures)) {
    if (!isKnownFeature(id) || !FEATURE_SET.has(id)) continue
    const bucket = sanitizeBucket(raw, { allowInteractions: true })
    if (bucket) features[id] = bucket
  }
  const empty = Object.keys(products).length === 0 && Object.keys(features).length === 0
  return { ok: true, demo: false, empty, week, products, features }
}

export function readOptOut(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  try {
    return storage?.getItem(OPT_OUT_KEY) === '1'
  } catch {
    return false
  }
}

export function writeOptOut(optOut, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  try {
    if (!storage) return
    if (optOut) storage.setItem(OPT_OUT_KEY, '1')
    else storage.removeItem(OPT_OUT_KEY)
  } catch { /* almacenamiento bloqueado: el interruptor de Ajustes sigue mandando en esta sesión */ }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(USAGE_PREF_EVENT, { detail: { optOut: !!optOut } }))
    }
  } catch { /* sin window */ }
}

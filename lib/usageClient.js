// Cliente de analítica de uso. Acumula tiempo activo y visible en memoria
// y lo manda en lotes. Cualquier fallo se traga: la app nunca depende de esto.

import {
  defaultFeatureForPath,
  isKnownFeature,
  productFromPath,
} from './usageCatalog'
import {
  FLUSH_MS,
  IDLE_MS,
  TICK_MS,
  addToBucket,
  emptyBucket,
  isDocumentVisible,
  isIdle,
  isoWeekId,
  pickActiveFeature,
  readOptOut,
} from './usageTime'

const state = {
  started: false,
  optOut: false,
  demo: false,
  overlay: null,
  pathname: '',
  lastActivityAt: 0,
  lastTickAt: 0,
  activeFeature: null,
  activeProduct: null,
  products: {},
  features: {},
  flushTimer: null,
  tickTimer: null,
  flushing: false,
}

function now() {
  return Date.now()
}

function markActivity() {
  state.lastActivityAt = now()
}

function visibleEnough(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return { visible: false, area: 0 }
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return { visible: false, area: 0 }
  const vh = window.innerHeight || 0
  const vw = window.innerWidth || 0
  const visibleH = Math.min(rect.bottom, vh) - Math.max(rect.top, 0)
  const visibleW = Math.min(rect.right, vw) - Math.max(rect.left, 0)
  if (visibleH <= 0 || visibleW <= 0) return { visible: false, area: 0 }
  const area = visibleH * visibleW
  const self = rect.width * rect.height
  return { visible: area / self >= 0.25 || area >= 80 * 80, area }
}

function depthOf(el) {
  let d = 0
  let n = el
  while (n) {
    d += 1
    n = n.parentElement
  }
  return d
}

function collectCandidates() {
  if (typeof document === 'undefined') return []
  const nodes = document.querySelectorAll('[data-usage]')
  const out = []
  nodes.forEach((el) => {
    const id = el.getAttribute('data-usage')
    if (!isKnownFeature(id)) return
    const vis = visibleEnough(el)
    out.push({ id, depth: depthOf(el), visible: vis.visible, area: vis.area })
  })
  return out
}

function currentFeature() {
  const overlay = state.overlay && isKnownFeature(state.overlay) ? state.overlay : null
  const picked = pickActiveFeature(collectCandidates(), overlay)
  if (picked) return picked
  return defaultFeatureForPath(state.pathname)
}

function currentProduct() {
  return productFromPath(state.pathname)
}

function noteOpen(kind, id) {
  if (!id) return
  if (kind === 'product') addToBucket(state.products, id, { opens: 1 })
  else addToBucket(state.features, id, { opens: 1 })
}

function tick() {
  try {
    if (state.optOut || state.demo) return
    const t = now()
    const elapsed = state.lastTickAt ? Math.min(t - state.lastTickAt, TICK_MS * 2) : 0
    state.lastTickAt = t
    if (!isDocumentVisible() || isIdle(state.lastActivityAt, t, IDLE_MS)) {
      state.activeFeature = null
      return
    }
    const product = currentProduct()
    const feature = currentFeature()
    if (product && product !== state.activeProduct) {
      noteOpen('product', product)
      state.activeProduct = product
    }
    if (feature && feature !== state.activeFeature) {
      noteOpen('feature', feature)
      state.activeFeature = feature
    }
    if (elapsed > 0) {
      if (product) addToBucket(state.products, product, { ms: elapsed })
      if (feature) addToBucket(state.features, feature, { ms: elapsed })
    }
  } catch {
    // Un tick roto no puede tumbar la pantalla.
  }
}

function snapshotAndReset() {
  const products = state.products
  const features = state.features
  state.products = {}
  state.features = {}
  // Conservar la función activa para no contar otra apertura al reanudar
  // el mismo cubo después del flush.
  if (state.activeProduct) products[state.activeProduct] = products[state.activeProduct] || emptyBucket()
  return { products, features }
}

function hasData(payload) {
  return Object.keys(payload.products).length > 0 || Object.keys(payload.features).length > 0
}

export async function flushUsage({ keepalive = false } = {}) {
  try {
    if (state.optOut || state.demo || state.flushing) return
    const payload = snapshotAndReset()
    if (!hasData(payload)) return
    state.flushing = true
    const { authFetch } = await import('./authFetch')
    await authFetch('/api/usage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        week: isoWeekId(),
        demo: false,
        products: payload.products,
        features: payload.features,
      }),
      keepalive,
    })
  } catch {
    // El lote se pierde; el siguiente intervalo sigue midiendo.
  } finally {
    state.flushing = false
  }
}

function onVisibility() {
  if (!isDocumentVisible()) {
    tick()
    flushUsage({ keepalive: true })
  } else {
    markActivity()
    state.lastTickAt = now()
  }
}

function onPointer(e) {
  markActivity()
  try {
    if (state.optOut || state.demo) return
    const target = e.target
    if (!target || typeof target.closest !== 'function') return
    const host = target.closest('[data-usage]')
    const id = state.overlay || host?.getAttribute('data-usage') || state.activeFeature
    if (id && isKnownFeature(id)) addToBucket(state.features, id, { interactions: 1 })
  } catch { /* interacción no medida */ }
}

export function setUsagePath(pathname) {
  state.pathname = pathname || ''
  state.activeProduct = null
  state.activeFeature = null
}

export function setUsageOverlay(featureId) {
  state.overlay = featureId && isKnownFeature(featureId) ? featureId : null
}

export function setUsageDemo(demo) {
  const next = !!demo
  if (next && !state.demo) {
    state.products = {}
    state.features = {}
  }
  state.demo = next
}

export function setUsageOptOut(optOut) {
  const next = !!optOut
  if (next && !state.optOut) {
    flushUsage({ keepalive: true })
  }
  state.optOut = next
}

export function startUsageClient() {
  if (state.started || typeof window === 'undefined') return () => {}
  state.started = true
  state.optOut = readOptOut()
  state.lastActivityAt = now()
  state.lastTickAt = now()

  const activityEvents = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel']
  activityEvents.forEach((ev) => window.addEventListener(ev, ev === 'pointerdown' || ev === 'touchstart' ? onPointer : markActivity, { passive: true }))
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', () => flushUsage({ keepalive: true }))
  window.addEventListener('chispu-usage-pref', (e) => {
    setUsageOptOut(!!e.detail?.optOut)
  })

  state.tickTimer = window.setInterval(tick, TICK_MS)
  state.flushTimer = window.setInterval(() => flushUsage(), FLUSH_MS)

  return () => {
    stopUsageClient()
  }
}

export function stopUsageClient() {
  if (!state.started || typeof window === 'undefined') return
  flushUsage({ keepalive: true })
  window.clearInterval(state.tickTimer)
  window.clearInterval(state.flushTimer)
  state.started = false
}

export function usageClientStateForTests() {
  return state
}

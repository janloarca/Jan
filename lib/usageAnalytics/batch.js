import { isAllowedAction, isAllowedSection, isKnownProduct } from './catalog.js'
import { usageDayISO } from './day.js'
import { sanitizeUsageDelta } from './sanitize.js'

function emptyBucket(product, day) {
  return {
    product,
    day,
    sections: {},
    actions: {},
    devices: {},
    sectionDevices: {},
  }
}

function addCount(map, key, n) {
  map[key] = (map[key] || 0) + n
}

// Acumulador en memoria. Un flush entrega UN delta por día+producto y deja
// el cubo vacío, así un reintento no duplica lo ya enviado: el caller solo
// reinyecta si el write falló.
export function createUsageBatch({ product, now = () => new Date() } = {}) {
  if (!isKnownProduct(product)) {
    throw new Error(`unknown usage product: ${product}`)
  }

  let bucket = emptyBucket(product, usageDayISO(now()))

  function rollDay() {
    const day = usageDayISO(now())
    if (day && day !== bucket.day) {
      const previous = bucket
      bucket = emptyBucket(product, day)
      return previous
    }
    return null
  }

  function addSeconds(section, device, seconds = 1) {
    if (!isAllowedSection(product, section)) return
    const n = Math.max(0, Math.floor(Number(seconds) || 0))
    if (n <= 0) return
    rollDay()
    addCount(bucket.sections, section, n)
    const dev = device === 'phone' ? 'phone' : 'desktop'
    addCount(bucket.devices, dev, n)
    if (!bucket.sectionDevices[section]) bucket.sectionDevices[section] = {}
    addCount(bucket.sectionDevices[section], dev, n)
  }

  function addAction(action, count = 1) {
    if (!isAllowedAction(product, action)) return
    const n = Math.max(0, Math.floor(Number(count) || 0))
    if (n <= 0) return
    rollDay()
    addCount(bucket.actions, action, n)
  }

  function peek() {
    return {
      product: bucket.product,
      day: bucket.day,
      sections: { ...bucket.sections },
      actions: { ...bucket.actions },
      devices: { ...bucket.devices },
      sectionDevices: JSON.parse(JSON.stringify(bucket.sectionDevices)),
    }
  }

  function take() {
    const rolled = rollDay()
    const current = sanitizeUsageDelta(peek())
    bucket = emptyBucket(product, usageDayISO(now()) || bucket.day)
    const previous = rolled ? sanitizeUsageDelta(rolled) : null
    return { previous, current }
  }

  function restore(delta) {
    const clean = sanitizeUsageDelta(delta)
    if (!clean || clean.product !== product) return
    if (clean.day !== bucket.day) {
      // Un día que ya cerró se reinyecta tal cual: el caller lo reescribe
      // aparte. Acá solo se restaura el día en curso.
      return clean
    }
    for (const [k, v] of Object.entries(clean.sections)) addCount(bucket.sections, k, v)
    for (const [k, v] of Object.entries(clean.actions)) addCount(bucket.actions, k, v)
    for (const [k, v] of Object.entries(clean.devices)) addCount(bucket.devices, k, v)
    for (const [section, devices] of Object.entries(clean.sectionDevices)) {
      if (!bucket.sectionDevices[section]) bucket.sectionDevices[section] = {}
      for (const [dev, n] of Object.entries(devices)) addCount(bucket.sectionDevices[section], dev, n)
    }
    return null
  }

  function isEmpty() {
    return !sanitizeUsageDelta(peek())
  }

  return { addSeconds, addAction, peek, take, restore, isEmpty, rollDay }
}

// Agrega los documentos semanales por usuario en el reporte que lee el
// dueño. El uid se usa SOLO para contar personas distintas; el reporte
// de salida no incluye uid, correo ni ningún dato financiero.

import { FEATURE_LABELS, PRODUCT_LABELS, FEATURES, PRODUCTS } from './usageCatalog'

function num(n) {
  const v = Number(n)
  return Number.isFinite(v) && v > 0 ? v : 0
}

function addBucket(target, raw, withInteractions) {
  target.ms += num(raw?.ms)
  target.opens += num(raw?.opens)
  if (withInteractions) target.interactions += num(raw?.interactions)
}

export function aggregateWeek(userDocs, week) {
  const products = {}
  const features = {}
  for (const id of PRODUCTS) {
    products[id] = { ms: 0, opens: 0, users: 0, label: PRODUCT_LABELS[id] }
  }
  for (const id of FEATURES) {
    features[id] = { ms: 0, opens: 0, interactions: 0, users: 0, label: FEATURE_LABELS[id] }
  }

  let uniqueUsers = 0
  for (const doc of userDocs || []) {
    if (!doc || typeof doc !== 'object') continue
    uniqueUsers += 1
    const seenProducts = new Set()
    const seenFeatures = new Set()
    for (const [id, raw] of Object.entries(doc.products || {})) {
      if (!products[id]) continue
      addBucket(products[id], raw, false)
      if (num(raw?.ms) > 0 || num(raw?.opens) > 0) seenProducts.add(id)
    }
    for (const [id, raw] of Object.entries(doc.features || {})) {
      if (!features[id]) continue
      addBucket(features[id], raw, true)
      if (num(raw?.ms) > 0 || num(raw?.opens) > 0 || num(raw?.interactions) > 0) seenFeatures.add(id)
    }
    for (const id of seenProducts) products[id].users += 1
    for (const id of seenFeatures) features[id].users += 1
  }

  const productRows = PRODUCTS.map((id) => ({ id, ...products[id] }))
    .sort((a, b) => b.ms - a.ms)
  const featureRows = FEATURES.map((id) => ({ id, ...features[id] }))
    .filter((row) => row.ms > 0 || row.opens > 0 || row.interactions > 0)
    .sort((a, b) => b.ms - a.ms)

  return {
    week,
    uniqueUsers,
    products: productRows,
    features: featureRows,
  }
}

export function previousIsoWeekId(week) {
  if (!/^\d{4}-W\d{2}$/.test(week || '')) return null
  const year = Number(week.slice(0, 4))
  const w = Number(week.slice(6))
  // Jueves de esa semana ISO, menos 7 días, y se recalcula.
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const day = jan4.getUTCDay() || 7
  const monday = new Date(jan4)
  monday.setUTCDate(jan4.getUTCDate() - day + 1 + (w - 1) * 7)
  monday.setUTCDate(monday.getUTCDate() - 7)
  const d = new Date(Date.UTC(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate()))
  const dow = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dow)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const weekNum = Math.ceil((((d - yearStart) / 86400000) + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`
}

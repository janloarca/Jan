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

function usedFriends(doc) {
  const product = doc?.products?.friends
  if (num(product?.ms) > 0 || num(product?.opens) > 0) return true
  for (const [id, raw] of Object.entries(doc?.features || {})) {
    if (!id.startsWith('friends.')) continue
    if (num(raw?.ms) > 0 || num(raw?.opens) > 0 || num(raw?.interactions) > 0) return true
  }
  return false
}

function friendsMs(doc) {
  const productMs = num(doc?.products?.friends?.ms)
  if (productMs > 0) return productMs
  let sum = 0
  for (const [id, raw] of Object.entries(doc?.features || {})) {
    if (id.startsWith('friends.')) sum += num(raw?.ms)
  }
  return sum
}

// `userDocs` / `previousUserDocs` pueden traer `uid` solo para cruzar
// semanas. El reporte de salida nunca lo incluye.
export function aggregateWeek(userDocs, week, previousUserDocs = []) {
  const products = {}
  const features = {}
  for (const id of PRODUCTS) {
    products[id] = { ms: 0, opens: 0, users: 0, label: PRODUCT_LABELS[id] }
  }
  for (const id of FEATURES) {
    features[id] = { ms: 0, opens: 0, interactions: 0, users: 0, label: FEATURE_LABELS[id] }
  }

  let uniqueUsers = 0
  const friendsThisWeek = new Set()
  let friendsUsers = 0
  let friendsActiveMs = 0
  for (const doc of userDocs || []) {
    if (!doc || typeof doc !== 'object') continue
    uniqueUsers += 1
    if (usedFriends(doc)) {
      friendsUsers += 1
      if (doc.uid) friendsThisWeek.add(doc.uid)
      friendsActiveMs += friendsMs(doc)
    }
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

  const friendsPrev = new Set()
  for (const doc of previousUserDocs || []) {
    if (doc?.uid && usedFriends(doc)) friendsPrev.add(doc.uid)
  }
  let friendsReturning = 0
  for (const uid of friendsThisWeek) if (friendsPrev.has(uid)) friendsReturning += 1
  const friendsFeatures = featureRows.filter((row) => row.id === 'friends.page' || row.id.startsWith('friends.'))

  return {
    week,
    uniqueUsers,
    products: productRows,
    features: featureRows,
    friends: {
      users: friendsUsers,
      returningUsers: friendsReturning,
      newUsers: Math.max(0, friendsUsers - friendsReturning),
      returnRate: friendsUsers > 0 ? friendsReturning / friendsUsers : 0,
      activeMs: friendsActiveMs,
      features: friendsFeatures,
    },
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

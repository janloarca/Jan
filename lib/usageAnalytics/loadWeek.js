import { usageDocId } from './catalog.js'
import { listUsageDays } from './day.js'
import { sanitizeStoredUsageDoc } from './sanitize.js'

// Lee los documentos diarios de una ventana. Primero intenta collectionGroup
// (una consulta); si falta el índice, cae al barrido por usuario, igual que
// el cron de notificaciones.

export async function loadUsageDocsForRange(db, { product, start, end }) {
  const days = listUsageDays(start, end)
  if (!db || days.length === 0) return { docs: [], via: 'empty' }

  try {
    const snap = await db.collectionGroup('usageDays')
      .where('product', '==', product)
      .where('day', '>=', start)
      .where('day', '<=', end)
      .get()
    const docs = snap.docs.map((d) => sanitizeStoredUsageDoc(d.data(), d.ref?.parent?.parent?.id)).filter(Boolean)
    return { docs, via: 'collectionGroup' }
  } catch (err) {
    const reason = err?.message || String(err)
    const docs = await scanUsersForUsage(db, { product, days })
    return { docs, via: 'userScan', error: reason }
  }
}

async function scanUsersForUsage(db, { product, days }) {
  const users = await db.collection('users').listDocuments()
  const docs = []
  for (const userRef of users) {
    const uid = userRef.id
    for (const day of days) {
      try {
        const snap = await userRef.collection('usageDays').doc(usageDocId(day, product)).get()
        if (!snap.exists) continue
        const clean = sanitizeStoredUsageDoc(snap.data(), uid)
        if (clean) docs.push(clean)
      } catch {
        // Un usuario ilegible no puede tumbar el reporte entero.
      }
    }
  }
  return docs
}

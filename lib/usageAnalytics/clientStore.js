import { usageDocId } from './catalog.js'
import { sanitizeUsageDelta } from './sanitize.js'

// Una escritura por flush, merge + increment: 45 s de uso cuestan UN write,
// no uno por segundo ni uno por sección.

function incrementTree(fs, tree) {
  const out = {}
  for (const [key, value] of Object.entries(tree || {})) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = incrementTree(fs, value)
    } else if (typeof value === 'number' && value > 0) {
      out[key] = fs.increment(value)
    }
  }
  return out
}

export async function writeUsageDelta({ uid, delta }) {
  const clean = sanitizeUsageDelta(delta)
  if (!uid || !clean) return { ok: true, skipped: true }

  const { db } = await import('@/lib/firebase')
  if (!db) return { ok: false, reason: 'no-db' }
  const fs = await import('firebase/firestore')

  const payload = {
    uid,
    day: clean.day,
    product: clean.product,
    updatedAt: new Date().toISOString(),
  }
  if (Object.keys(clean.sections).length) payload.sections = incrementTree(fs, clean.sections)
  if (Object.keys(clean.actions).length) payload.actions = incrementTree(fs, clean.actions)
  if (Object.keys(clean.devices).length) payload.devices = incrementTree(fs, clean.devices)
  if (Object.keys(clean.sectionDevices).length) payload.sectionDevices = incrementTree(fs, clean.sectionDevices)

  await fs.setDoc(
    fs.doc(db, `users/${uid}/usageDays`, usageDocId(clean.day, clean.product)),
    payload,
    { merge: true },
  )
  return { ok: true }
}

export async function flushUsageBatch({ uid, batch }) {
  if (!uid || !batch) return { ok: true, skipped: true }
  const { previous, current } = batch.take()
  const pending = [previous, current].filter(Boolean)
  if (pending.length === 0) return { ok: true, skipped: true }

  const failed = []
  for (const delta of pending) {
    try {
      const result = await writeUsageDelta({ uid, delta })
      if (!result?.ok) failed.push(delta)
    } catch {
      failed.push(delta)
    }
  }
  for (const delta of failed) {
    try { batch.restore(delta) } catch { /* restore best-effort */ }
  }
  return failed.length ? { ok: false, failed: failed.length } : { ok: true }
}

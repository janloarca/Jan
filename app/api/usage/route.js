import { NextResponse } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { verifyAuth } from '@/lib/apiAuth'
import { getAdminDb } from '@/lib/firebase-admin'
import { rateLimit } from '@/lib/rateLimit'
import { sanitizeFlush } from '@/lib/usageTime'

export const dynamic = 'force-dynamic'

function mergeBucket(prev, add, withInteractions) {
  const next = {
    ms: (Number(prev?.ms) || 0) + (add.ms || 0),
    opens: (Number(prev?.opens) || 0) + (add.opens || 0),
  }
  if (withInteractions) next.interactions = (Number(prev?.interactions) || 0) + (add.interactions || 0)
  return next
}

export async function POST(request) {
  try {
    const { limited } = await rateLimit(request, { maxRequests: 30 })
    if (limited) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

    const auth = await verifyAuth(request)
    if (auth.error) return auth.error

    let body
    try { body = await request.json() } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    const clean = sanitizeFlush(body)
    if (!clean.ok) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
    if (clean.demo || clean.empty) return NextResponse.json({ ok: true, skipped: true })

    const db = getAdminDb()
    if (!db) return NextResponse.json({ ok: true, skipped: true })

    const prefs = await db.doc(`users/${auth.uid}/settings/preferences`).get()
    if (prefs.exists && prefs.data()?.usageOptOut === true) {
      return NextResponse.json({ ok: true, skipped: true })
    }

    // Los ids de función llevan puntos (`networth.chart.ytd`). Un update con
    // rutas punteadas los partiría en mapas anidados; la transacción suma
    // sobre el mapa plano.
    const ref = db.doc(`usageWeeks/${clean.week}/users/${auth.uid}`)
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      const prev = snap.exists ? (snap.data() || {}) : {}
      const products = { ...(prev.products || {}) }
      const features = { ...(prev.features || {}) }
      for (const [id, bucket] of Object.entries(clean.products)) {
        products[id] = mergeBucket(products[id], bucket, false)
      }
      for (const [id, bucket] of Object.entries(clean.features)) {
        features[id] = mergeBucket(features[id], bucket, true)
      }
      tx.set(ref, {
        products,
        features,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true })
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[usage] ingest failed:', err?.message)
    return NextResponse.json({ ok: false }, { status: 200 })
  }
}

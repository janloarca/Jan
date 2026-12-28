import { NextResponse } from 'next/server'
import { verifyAuth } from '@/lib/apiAuth'
import { getAdminDb } from '@/lib/firebase-admin'
import { rateLimit } from '@/lib/rateLimit'
import { canReadUsageReport } from '@/lib/usageAccess'
import { aggregateWeek, previousIsoWeekId } from '@/lib/usageAggregate'
import { isoWeekId, isIsoWeekId } from '@/lib/usageTime'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const { limited } = await rateLimit(request, { maxRequests: 20 })
    if (limited) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

    const auth = await verifyAuth(request)
    if (auth.error) return auth.error
    if (!canReadUsageReport({ email: auth.email, uid: auth.uid })) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const url = new URL(request.url)
    const weekParam = url.searchParams.get('week')
    const week = isIsoWeekId(weekParam) ? weekParam : isoWeekId()

    const db = getAdminDb()
    if (!db) return NextResponse.json({ error: 'Server not configured' }, { status: 503 })

    const snap = await db.collection(`usageWeeks/${week}/users`).get()
    const docs = snap.docs.map((d) => ({ uid: d.id, ...(d.data() || {}) }))
    const prevWeek = previousIsoWeekId(week)
    let previousDocs = []
    if (prevWeek) {
      const prevSnap = await db.collection(`usageWeeks/${prevWeek}/users`).get()
      previousDocs = prevSnap.docs.map((d) => ({ uid: d.id, ...(d.data() || {}) }))
    }
    const report = aggregateWeek(docs, week, previousDocs)
    return NextResponse.json(report)
  } catch (err) {
    console.error('[usage] report failed:', err?.message)
    return NextResponse.json({ error: 'Report unavailable' }, { status: 500 })
  }
}

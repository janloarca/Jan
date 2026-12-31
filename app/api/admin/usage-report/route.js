import { NextResponse } from 'next/server'
import { getAdminDb } from '@/lib/firebase-admin'
import { isKnownProduct } from '@/lib/usageAnalytics/catalog'
import { guatemalaWeekBounds, lastCompletedWeekBounds, previousWeekBounds } from '@/lib/usageAnalytics/day'
import { loadUsageDocsForRange } from '@/lib/usageAnalytics/loadWeek'
import { buildWeeklyUsageReport, formatWeeklyUsageReportText } from '@/lib/usageAnalytics/weeklyReport'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Reporte semanal de uso interno. NO es un tablero público: solo responde
// con el secreto de administración. El navegador de un usuario no puede
// leer los días de otra persona (reglas de users/{uid}/...), y esta ruta
// usa el Admin SDK, que no pasa por esas reglas.
//
// Auth: Authorization: Bearer $USAGE_REPORT_SECRET
//    o, si esa variable no está, Bearer $CRON_SECRET
//
//   GET /api/admin/usage-report
//   GET /api/admin/usage-report?week=2026-12-21&product=flow&format=text

function reportSecret() {
  return process.env.USAGE_REPORT_SECRET || process.env.CRON_SECRET || ''
}

function authorized(request) {
  const secret = reportSecret()
  if (!secret) return { ok: false, status: 503, error: 'Usage report secret not configured' }
  const auth = request.headers.get('authorization') || ''
  if (auth !== `Bearer ${secret}`) return { ok: false, status: 401, error: 'Unauthorized' }
  return { ok: true }
}

export async function GET(request) {
  const gate = authorized(request)
  if (!gate.ok) {
    return NextResponse.json({ error: gate.error }, { status: gate.status })
  }

  const db = getAdminDb()
  if (!db) return NextResponse.json({ error: 'Admin not configured' }, { status: 503 })

  const url = new URL(request.url)
  const product = url.searchParams.get('product') || 'flow'
  if (!isKnownProduct(product)) {
    return NextResponse.json({ error: 'Unknown product' }, { status: 400 })
  }

  const weekParam = url.searchParams.get('week')
  const bounds = weekParam
    ? guatemalaWeekBounds(weekParam)
    : lastCompletedWeekBounds(new Date())
  if (!bounds) {
    return NextResponse.json({ error: 'Invalid week' }, { status: 400 })
  }

  const previous = previousWeekBounds(bounds.start)

  try {
    const loaded = await loadUsageDocsForRange(db, {
      product,
      start: previous.start,
      end: bounds.end,
    })
    const report = buildWeeklyUsageReport({
      docs: loaded.docs,
      product,
      week: bounds.start,
    })
    const format = url.searchParams.get('format')
    if (format === 'text') {
      return new NextResponse(formatWeeklyUsageReportText(report), {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    }
    return NextResponse.json({
      ok: true,
      via: loaded.via,
      indexWarning: loaded.error || null,
      report,
    })
  } catch (err) {
    console.error('[usage-report]', err?.message)
    return NextResponse.json({ error: 'Report failed' }, { status: 500 })
  }
}

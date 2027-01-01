// FASE HZ2. El armado del correo semanal para UN usuario, compartido por el
// cron dominical y el botón de "enviar prueba" de Ajustes.
//
// Existe por la misma razón de siempre: si el botón de prueba armara su propia
// versión, probaría algo distinto de lo que el domingo se manda de verdad, que
// es la peor clase de prueba. Con esto, lo que ves en la prueba ES el correo.

import { weeklyMovers, incomeInWindow } from './serverPortfolio'
import { buildWeeklyBriefEmail, weekLabelFor } from './weeklyBriefEmail'
import { buildReportData } from './reportData'
import { renderReportPdf } from './generateReport'
import { loadUserPortfolioContext } from './briefContext'

/**
 * Devuelve { subject, html, text, attachments } listo para sendMail, o null si
 * el usuario no tiene datos suficientes (portafolio vacío).
 */
export async function buildWeeklyBriefForUser({ db, uid, prefs = {}, market = null, now = new Date(), cache = null }) {
  // Carga + cotización + enriquecimiento + snapshots AUMENTADOS: el pipeline
  // compartido de lib/briefContext.js (la razón del aumento, el -62.9% de la
  // primera prueba real, está documentada ahí).
  const ctx = await loadUserPortfolioContext({ db, uid, prefs, cache })
  if (!ctx) return null
  const { items: enriched, transactions, augmented, netWorth, totalAssets, baseCurrency, convert,
    annualDividends, estimatedAnnualIncome, profileName, ledgerAccounts } = ctx

  // Retornos: el MISMO motor TWR compartido del reporte y del tablero.
  // `timeZone`: el año del YTD es el del calendario del usuario (medianoche
  // local). Sin zona guardada, el servidor corta en UTC como antes.
  const common = { items: enriched, transactions, snapshots: augmented, netWorth, totalAssets, baseCurrency, convert, now, ledgerAccounts, timeZone: ctx.timeZone || undefined, closedYearSnapshots: ctx.snapshots }
  const weekData = buildReportData({ ...common, period: 'week' })
  const ytdData = buildReportData({ ...common, period: 'ytd' })

  const income = incomeInWindow(transactions, {
    fromTs: now.getTime() - 7 * 86400000, toTs: now.getTime(),
    convert, baseCurrency, items: enriched,
  })

  const portfolio = {
    netWorth,
    weekAbs: weekData.kpis.periodReturn?.abs ?? null,
    weekPct: weekData.kpis.periodReturn?.pct ?? null,
    ytdAbs: ytdData.kpis.periodReturn?.abs ?? null,
    ytdPct: ytdData.kpis.periodReturn?.pct ?? null,
    incomeAbs: income.total,
    incomeCount: income.count,
    movers: weeklyMovers(enriched),
    currency: baseCurrency,
    asOf: now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
  }

  // Adjunto: el reporte de la semana. Si falla, el correo SALE igual sin él:
  // perder el resumen entero por un PDF sería peor que no adjuntarlo.
  let attachments = []
  try {
    const { buffer, filename } = await renderReportPdf({
      timeZone: ctx.timeZone || undefined,
      items: enriched, snapshots: augmented, transactions,
      netWorth, totalAssets, lang: 'en',
      profileName,
      baseCurrency, convert, period: 'week', ledgerAccounts,
      // FASE IE8: sin estas dos, el reporte del SEMANAL imprimía
      // "Dividends, trailing 12 months $0.00" mientras el del mensual, con
      // los MISMOS datos, decía $784.87 (los dos PDFs que mandó el usuario en
      // la misma tanda). Son cifras de 12 meses y de tasas declaradas: no
      // dependen del período que cubre el correo.
      annualDividends, estimatedAnnualIncome,
    })
    attachments = [{ filename, content: buffer, contentType: 'application/pdf' }]
  } catch (e) {
    console.error('[weeklyBrief] pdf failed for', uid, e.message)
  }

  const { subject, html, text } = buildWeeklyBriefEmail({
    weekLabel: weekLabelFor(now), portfolio, market, hasAttachment: attachments.length > 0,
    // FASE OO. El patrimonio en el cuerpo del correo es opt-in: por default no
    // viaja, porque la vista previa del teléfono lo enseña sin desbloquear.
    showNetWorth: prefs?.emailShowNetWorth === true,
  })
  return { subject, html, text, attachments }
}

// FASE QD. El nombre que se lee en la lista del buzón. Un SMTP_FROM pelado
// ("reminders@chispu.xyz") se muestra como esa dirección; con nombre se lee
// "Chispu". Si ya trae nombre ("X <a@b>") se respeta tal cual.
export function withDisplayName(from, name = 'Chispu') {
  const f = String(from || '').trim()
  if (!f) return f
  return f.includes('<') ? f : `${name} <${f}>`
}

// Transporte SMTP con la configuración del entorno. Devuelve null (sin
// reventar) cuando falta configuración: la convención de no-op del repo.
export function makeMailer(nodemailer) {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS } = process.env
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return null
  const port = Number(process.env.SMTP_PORT) || 465
  return {
    transport: nodemailer.createTransport({
      host: SMTP_HOST, port, secure: port === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
      connectionTimeout: 15000, socketTimeout: 20000,
    }),
    from: withDisplayName(process.env.SMTP_FROM) || `Chispu <${SMTP_USER}>`,
    replyTo: process.env.SMTP_REPLY_TO || null,
  }
}

// Cabeceras de correo AUTOMÁTICO (RFC 3834 + la variante de Outlook): los
// auto-respondedores no deben contestar a un buzón que nadie lee.
export const AUTO_HEADERS = {
  'Auto-Submitted': 'auto-generated',
  'X-Auto-Response-Suppress': 'All',
}

'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import dynamic from 'next/dynamic'
import { ChevronDown, ChevronRight } from 'lucide-react'
import AnimatedNumber from '@/components/ui/AnimatedNumber'
import { formatCurrency, formatDate, formatShortDate, getBaseCurrency, getItemValue, isBankLike, isExcludedFromNetWorth } from './utils'
import { InfoTip } from '../ui/Tooltip'
import { computeDayMovers } from '@/lib/dayMovers'
import { startKindOf } from '@/lib/ytdAnchor'
import NetWorthCompositionCard from './NetWorthCompositionCard'
import { COMPOSITION_ORDER, buildNetWorthComposition } from '@/lib/netWorthComposition'
import { useUsageOverlay } from '@/hooks/useUsageOverlay'

const DayMoversSheet = dynamic(() => import('./DayMoversSheet'))
const YtdBreakdownSection = dynamic(() => import('./YtdBreakdownSection'))
const CashBreakdownSheet = dynamic(() => import('./CashBreakdownSheet'))

export { COMPOSITION_ORDER }

const QUICK_CURRENCIES = ['USD', 'EUR', 'GBP', 'MXN', 'GTQ', 'COP', 'BRL', 'CAD']

function getGreeting(lang) {
  const hour = new Date().getHours()
  if (hour < 12) return lang === 'es' ? 'Buenos días' : 'Good morning'
  if (hour < 18) return lang === 'es' ? 'Buenas tardes' : 'Good afternoon'
  return lang === 'es' ? 'Buenas noches' : 'Good evening'
}

export default function NetWorthCard({
  netWorth, returnYTD, ytdChange, returnSinceStart, sinceStartDate, dailyChange, convert, lang,
  netContributions, cashTotal, snapshots, items, ytdCalibrated, ytdBreakdown, ytdBreakdownReason,
  ytdBreakdownDetail = null, ytdDegradedAccounts = null, ytdStartLate = 0, ytdCalIgnored = 0,
  ytdAnchorIgnored = 0, ytdStartValue = null, ytdStartTs = null, ytdStartSrc = null,
  ytdStartMissingLate = 0, pricesUpdate = null, scopedView = false, updating = false,
  onSetIlliquid = null,
}) {
  const hasYTD = returnYTD != null && isFinite(returnYTD)
  const displayReturn = hasYTD ? returnYTD : (returnSinceStart != null && isFinite(returnSinceStart) ? returnSinceStart : null)
  const hasReturn = displayReturn != null
  const isYTDPositive = (displayReturn ?? 0) >= 0
  const isDayPositive = dailyChange ? dailyChange.abs >= 0 : true
  const baseCur = getBaseCurrency()
  const [tempCurrency, setTempCurrency] = useState(null)
  const [showPicker, setShowPicker] = useState(false)
  const [dayOpen, setDayOpen] = useState(false)
  const [ytdOpen, setYtdOpen] = useState(false)
  const [cashOpen, setCashOpen] = useState(false)
  // El desglose YTD ahora vive en esta tarjeta (popup), no en el tablero.
  // El overlay del medidor compartido tiene que seguir al estado local.
  useUsageOverlay('networth.ytd-breakdown', ytdOpen)
  const pickerRef = useRef(null)

  useEffect(() => {
    if (!showPicker) return
    const handler = (e) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target)) setShowPicker(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showPicker])

  const displayCur = tempCurrency || baseCur
  const cv = (val) => tempCurrency && convert ? convert(val, baseCur, tempCurrency) : val
  const displayValue = cv(netWorth)

  const greeting = getGreeting(lang)

  const movers = useMemo(() => computeDayMovers({
    items,
    getValue: getItemValue,
    isEligible: (it) => !it.isDebt && !isExcludedFromNetWorth(it),
  }), [items])

  const { moversTitle, staleSessionNote, closedSessionLabel } = useMemo(() => {
    const t = (es, en) => (lang === 'es' ? es : en)
    const notes = []

    const todayLocal = new Date().toLocaleDateString('en-CA')
    const closedSession = movers.asOf && movers.asOf < todayLocal ? movers.asOf : null
    if (closedSession) {
      const label = formatDate(`${closedSession}T00:00:00Z`)
      notes.push(t(
        `Mercado cerrado: las acciones muestran su sesión del ${label}. La cripto sí son las últimas 24 h.`,
        `Market closed: stocks show their ${label} session. Crypto is the last 24h.`
      ))
    }

    if (pricesUpdate) {
      const d = new Date(pricesUpdate)
      if (!isNaN(d)) {
        const hhmm = d.toLocaleTimeString(lang === 'es' ? 'es' : 'en', { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })
        notes.push(t(`Precios de las ${hhmm}, no en tiempo real.`, `Prices as of ${hhmm}, not real time.`))
      }
    }

    const stalest = [...movers.gainers, ...movers.losers].filter((m) => m.stale).map((m) => m.label)
    if (stalest.length > 0) {
      notes.push(t(
        `Sin cotización fresca de ${stalest.join(', ')}: se usó la última conocida.`,
        `No fresh quote for ${stalest.join(', ')}: last known price used.`
      ))
    }

    return {
      moversTitle: closedSession
        ? t('Movimientos del último cierre', 'Moves at the last close')
        : t('Mayores movimientos hoy', "Today's biggest movers"),
      staleSessionNote: notes.length > 0 ? notes.join(' ') : null,
      closedSessionLabel: closedSession ? formatDate(`${closedSession}T00:00:00Z`) : null,
    }
  }, [movers, lang, pricesUpdate])

  const canOpenDay = !!(dailyChange && isFinite(dailyChange.pct))
  const canOpenYTD = hasReturn
  const hasComposition = useMemo(() => buildNetWorthComposition(items).length > 0, [items])

  return (
    <>
      <div className={hasComposition
        ? 'flex flex-col gap-4 sm:gap-6 lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)] lg:items-stretch lg:gap-6'
        : undefined}
      >
      <div className="card card-hero p-5 sm:p-6 h-full flex flex-col">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs text-slate-500 uppercase tracking-wider font-medium">{greeting}</span>
          <div className="relative" ref={pickerRef}>
            <button onClick={() => setShowPicker(!showPicker)}
              className="text-xs font-medium px-2.5 min-h-[24px] rounded-full transition-colors cursor-pointer"
              style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-secondary)', border: showPicker ? '1px solid var(--accent-brand)' : '1px solid var(--border-hairline)' }}>
              {displayCur}
            </button>
            {showPicker && (
              <div className="absolute right-0 top-full mt-1 bg-theme-card/80 rounded-lg z-10 p-1 min-w-[80px]"
                style={{ backdropFilter: 'var(--glass-blur)', WebkitBackdropFilter: 'var(--glass-blur)', boxShadow: 'var(--shadow-elevated)', border: 'var(--glass-border)' }}>
                {QUICK_CURRENCIES.map((c) => (
                  <button key={c} onClick={() => { setTempCurrency(c === baseCur ? null : c); setShowPicker(false) }}
                    className="block w-full text-left px-3 py-1.5 text-xs rounded transition-colors"
                    style={displayCur === c ? { color: 'var(--text-primary)', backgroundColor: 'var(--bg-subtle)' } : { color: 'var(--text-secondary)' }}>
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 mb-0.5">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {lang === 'es' ? 'Patrimonio neto' : 'Net worth'}
          </span>
          <InfoTip text={lang === 'es'
            ? 'Tus activos registrados menos tus deudas.'
            : 'Your registered assets minus your debts.'} />
          {updating && (
            <span className="text-[11px] ml-1" role="status" style={{ color: 'var(--text-muted)' }}>
              · {lang === 'es' ? 'actualizando…' : 'updating…'}
            </span>
          )}
        </div>
        <AnimatedNumber
          value={displayValue}
          format={(v) => formatCurrency(v, displayCur)}
          className={`block min-w-0 max-w-full overflow-hidden ${(() => {
            const len = formatCurrency(displayValue, displayCur).length
            return len > 17 ? 'text-[1.35rem] sm:text-[2rem]' : len > 13 ? 'text-[1.75rem] sm:text-[2.5rem]' : 'text-[2.25rem] sm:text-[3rem]'
          })()} leading-none tracking-tight font-medium font-mono mb-3`}
          style={{ color: 'var(--text-primary)' }} />

        {/* HOY y YTD en una sola línea: solo rótulo y porcentaje. El monto y
            el detalle viven en la hoja que abre cada uno. */}
        <div className="flex flex-nowrap items-center gap-x-1 min-w-0">
          {canOpenDay && (
            <button
              type="button"
              onClick={() => { setYtdOpen(false); setCashOpen(false); setDayOpen(true) }}
              aria-haspopup="dialog"
              aria-expanded={dayOpen}
              className="inline-flex items-center gap-1 min-h-[44px] px-1.5 -ml-1.5 rounded-md"
            >
              <span className="text-[11px] font-semibold tracking-wide" style={{ color: 'var(--text-muted)' }}>
                {lang === 'es' ? 'HOY' : 'TODAY'}
              </span>
              <span className="font-mono tabular-nums text-sm" style={{ color: isDayPositive ? 'var(--accent-green)' : 'var(--text-negative)' }}>
                {isDayPositive ? '▲' : '▼'}{' '}
                <AnimatedNumber value={dailyChange.pct} format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`} />
              </span>
              <ChevronDown aria-hidden="true" size={14} strokeWidth={2.25} className="max-[359px]:hidden" style={{ color: 'var(--text-muted)' }} />
            </button>
          )}
          {canOpenDay && canOpenYTD && (
            <span aria-hidden="true" className="text-xs px-0.5 shrink-0" style={{ color: 'var(--text-muted)' }}>·</span>
          )}
          {canOpenYTD && (
            <button
              type="button"
              onClick={() => { setDayOpen(false); setCashOpen(false); setYtdOpen(true) }}
              aria-haspopup="dialog"
              aria-expanded={ytdOpen}
              aria-controls="ytd-breakdown"
              className="inline-flex items-center gap-1 min-h-[44px] px-1.5 rounded-md"
            >
              <span className="text-[11px] font-semibold tracking-wide" style={{ color: 'var(--text-muted)' }}>
                {hasYTD ? 'YTD' : ((lang === 'es' ? 'DESDE ' : 'SINCE ') + (sinceStartDate ? formatShortDate(sinceStartDate) : ''))}
              </span>
              <span className="font-mono tabular-nums text-sm" style={{ color: isYTDPositive ? 'var(--accent-green)' : 'var(--text-negative)' }}>
                {isYTDPositive ? '▲' : '▼'}{' '}
                <AnimatedNumber value={displayReturn} format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`} />
              </span>
              <ChevronDown aria-hidden="true" size={14} strokeWidth={2.25} className="max-[359px]:hidden" style={{ color: 'var(--text-muted)' }} />
            </button>
          )}
        </div>

        {/* Arranque del año: se conserva el dato y el texto, oculto en el
            resumen. Se consulta desde la i del desglose YTD. */}
        {hasYTD && ytdStartValue != null && isFinite(ytdStartValue) && ytdStartTs != null && (
          <div hidden>
            {lang === 'es' ? 'Arranque del año (solo activos)' : 'Year start (assets only)'}
            : {formatCurrency(cv(ytdStartValue), displayCur)} · {formatDate(ytdStartTs)}
            {ytdStartSrc && startKindOf(ytdStartSrc) === 'estimated' ? (lang === 'es' ? ' · estimado' : ' · estimated') : ''}
            {ytdStartMissingLate > 0 ? (lang === 'es' ? ` · sin incluir ${ytdStartMissingLate} activo${ytdStartMissingLate === 1 ? '' : 's'} agregado${ytdStartMissingLate === 1 ? '' : 's'} después` : ` · excludes ${ytdStartMissingLate} asset${ytdStartMissingLate === 1 ? '' : 's'} added later`) : ''}
          </div>
        )}

        {scopedView && (
          <p className="text-[10px] mt-2 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {lang === 'es'
              ? 'Solo lo seleccionado: el rendimiento se reconstruye para este subconjunto. El mes, el riesgo y el historial archivado se miden sobre tu patrimonio completo y no se muestran aquí.'
              : 'Selection only: the return is rebuilt for this subset. Month, risk and archived history are measured on your whole net worth and are not shown here.'}
          </p>
        )}
        {ytdAnchorIgnored > 0 && (
          <p className="text-[10px] mt-2 leading-relaxed" style={{ color: 'var(--alert-warn-icon)' }}>
            {lang === 'es'
              ? `No se está usando ${ytdAnchorIgnored === 1 ? 'una calibración' : `${ytdAnchorIgnored} calibraciones`} como arranque del año: el valor que sale de ese % no cuadra con lo que la app midió el día de al lado, sin que haya entrado ni salido dinero. Vuelve a copiar el % desde tu broker para usarlo.`
              : `Not using ${ytdAnchorIgnored === 1 ? 'one calibration' : `${ytdAnchorIgnored} calibrations`} as the year's starting point: the value that % solves to does not match what the app measured the very next day, with no money moving in or out. Copy the % again from your broker to use it.`}
          </p>
        )}

        {((cashTotal != null && cashTotal > 0) || (items || []).some((it) => isBankLike(it) && it.isIlliquid)) && (
          <button
            type="button"
            onClick={() => { setDayOpen(false); setYtdOpen(false); setCashOpen(true) }}
            aria-haspopup="dialog"
            aria-expanded={cashOpen}
            className="mt-4 lg:mt-auto pt-3 border-t border-glass-border/50 flex items-center justify-between w-full min-h-[44px] text-left"
          >
            <span className="text-xs flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--accent-cyan)', opacity: 0.6 }} />
              {lang === 'es' ? 'Disponible' : 'Cash available'}
            </span>
            <span className="flex items-center gap-1">
              <span className="text-xs font-medium font-mono" style={{ color: 'var(--accent-cyan)' }}>{formatCurrency(cv(cashTotal), displayCur)}</span>
              <ChevronRight aria-hidden="true" size={14} strokeWidth={2.25} style={{ color: 'var(--text-muted)' }} />
            </span>
          </button>
        )}
      </div>

      <NetWorthCompositionCard items={items} lang={lang} />
      </div>

      <DayMoversSheet
        open={dayOpen}
        onClose={() => setDayOpen(false)}
        lang={lang}
        dailyChange={dailyChange}
        movers={movers}
        moversTitle={moversTitle}
        staleSessionNote={staleSessionNote}
        closedSessionLabel={closedSessionLabel}
        cv={cv}
        displayCur={displayCur}
      />

      <YtdBreakdownSection
        open={ytdOpen}
        onClose={() => setYtdOpen(false)}
        lang={lang}
        ytdChange={ytdChange}
        returnYTD={displayReturn}
        ytdBreakdown={ytdBreakdown}
        ytdBreakdownReason={ytdBreakdownReason}
        ytdBreakdownDetail={ytdBreakdownDetail}
        ytdDegradedAccounts={ytdDegradedAccounts}
        ytdStartValue={ytdStartValue}
        ytdStartTs={ytdStartTs}
        ytdStartSrc={ytdStartSrc}
        ytdStartLate={ytdStartLate}
        ytdCalIgnored={ytdCalIgnored}
        ytdStartMissingLate={ytdStartMissingLate}
        ytdCalibrated={ytdCalibrated}
        cur={displayCur}
        convert={cv}
      />

      <CashBreakdownSheet
        open={cashOpen}
        onClose={() => setCashOpen(false)}
        lang={lang}
        items={items}
        cashTotal={cashTotal}
        cv={cv}
        displayCur={displayCur}
        onSetIlliquid={onSetIlliquid}
      />
    </>
  )
}

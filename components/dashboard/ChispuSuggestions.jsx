'use client'

import usePersistedState from '@/hooks/usePersistedState'
import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'

// Lista de huecos de datos, con un arreglo de un toque por hallazgo.
// Vive dentro de "Completar información" (menú Nuevo / Agregar): el tablero
// de Patrimonio ya no la monta. Los descartes siguen en localStorage por id
// estable (code:itemId); un hallazgo resuelto deja de generarse solo.

import { readDismissed, writeDismissed, DISMISS_EVENT } from '@/lib/suggestionDismissals'

const SEV_LABEL = {
  high: { es: 'Importante', en: 'Important' },
  medium: { es: 'Recomendable', en: 'Recommended' },
  low: { es: 'Informativa', en: 'Informational' },
}

const SEV_TONE = {
  high: { color: 'var(--alert-error-icon)', backgroundColor: 'var(--alert-error-bg)' },
  medium: { color: 'var(--alert-warn-icon)', backgroundColor: 'var(--alert-warn-bg)' },
  low: { color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' },
}

export default function ChispuSuggestions({
  findings = [], globalScore = 100, lang = 'es', onEditItem, onOpenCashflow, onOpenReview,
  onCompleteAll, onOpenLiquidYield, onConfirmDistinct, onApplySuggestion, onDismissed, items = [],
  embedded = false,
}) {
  const t = (es, en) => lang === 'es' ? es : en
  const [dismissed, setDismissed] = useState(() => readDismissed())
  const [expanded, setExpanded] = usePersistedState('card-suggestions-expanded', false)
  const [folded, setFolded] = usePersistedState('card-suggestions-folded', false)
  const [applied, setApplied] = useState(() => new Set())
  const [applyFailed, setApplyFailed] = useState(() => new Set())

  useEffect(() => {
    const sync = () => setDismissed(readDismissed())
    window.addEventListener(DISMISS_EVENT, sync)
    return () => window.removeEventListener(DISMISS_EVENT, sync)
  }, [])

  const applySuggestion = async (f) => {
    if (!f.suggestion || !f.itemId || !onApplySuggestion) return
    setApplyFailed((p) => { const n = new Set(p); n.delete(f.id); return n })
    try {
      await onApplySuggestion(f.itemId, f.suggestion.patch)
      setApplied((p) => new Set(p).add(f.id))
    } catch {
      setApplyFailed((p) => new Set(p).add(f.id))
    }
  }

  const visible = useMemo(() => findings.filter((f) => !dismissed.has(f.id)), [findings, dismissed])
  const grouped = useMemo(() => {
    const map = new Map()
    for (const f of visible) {
      const key = `${f.code}|${f.textEs}|${f.textEn}`
      const g = map.get(key)
      if (g) g._ids.push(f.id)
      else map.set(key, { ...f, _ids: [f.id] })
    }
    return [...map.values()]
  }, [visible])
  const shown = embedded || expanded ? grouped : grouped.slice(0, 3)
  const dismissedCount = findings.length - visible.length
  const isFolded = embedded ? false : folded

  if (findings.length === 0) {
    if (items.length === 0) return null
    return (
      <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm"
        style={{ backgroundColor: 'var(--alert-success-bg)', border: '1px solid var(--alert-success-border)', color: 'var(--accent-green)' }}>
        <Check size={16} className="shrink-0" />
        {t('Tus datos están completos: no hay huecos por llenar.', 'Your data is complete: there are no gaps to fill.')}
      </div>
    )
  }
  if (visible.length === 0 && dismissedCount === 0) return null

  const dismiss = (id, extraIds = []) => {
    const next = new Set(dismissed)
    next.add(id)
    extraIds.forEach((x) => next.add(x))
    setDismissed(next)
    writeDismissed(next)
    if (onDismissed) onDismissed([id, ...extraIds])
  }

  const restoreDismissed = () => {
    setDismissed(new Set())
    writeDismissed(new Set())
  }

  if (visible.length === 0) {
    return (
      <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-xl text-sm"
        style={{ border: '1px solid var(--card-border)', color: 'var(--text-muted)' }}>
        <span>{t(`Descartaste ${dismissedCount} sugerencia${dismissedCount === 1 ? '' : 's'} de datos.`, `You dismissed ${dismissedCount} data suggestion${dismissedCount === 1 ? '' : 's'}.`)}</span>
        <button type="button" onClick={restoreDismissed} className="underline shrink-0 min-h-[44px]" style={{ color: 'var(--accent-blue-text)' }}>
          {t('Restaurar', 'Restore')}
        </button>
      </div>
    )
  }

  const actionLabel = (f) => {
    if (f.action?.kind === 'cashflow') return t('Capturar historia', 'Add history')
    if (f.action?.kind === 'review') return t('Revisar', 'Review')
    if (f.action?.kind === 'liquid-yield') return t('Ver el desglose', 'See the breakdown')
    return t('Completar', 'Complete')
  }

  const runAction = (f) => {
    const item = f.itemId ? items.find((it) => it.id === f.itemId) : null
    if (f.action?.kind === 'cashflow' && onOpenCashflow) {
      onOpenCashflow(f.action.prefill || (f.itemId ? { flowType: 'DEPOSIT', origin: 'external', linkedId: f.itemId, alreadyReflected: true } : {}))
    } else if (f.action?.kind === 'review' && onOpenReview) {
      onOpenReview(f.action.itemIds?.[0] || null)
    } else if (f.action?.kind === 'liquid-yield' && onOpenLiquidYield) {
      onOpenLiquidYield()
    } else if (item && onEditItem) {
      onEditItem(item, f.action?.field)
    }
  }

  const scoreColor = globalScore >= 85 ? 'var(--accent-green)' : globalScore >= 60 ? 'var(--accent-orange)' : 'var(--alert-error-icon)'
  const itemName = (f) => {
    const item = f.itemId ? items.find((it) => it.id === f.itemId) : null
    return item ? (item.name || item.symbol) : null
  }

  return (
    <div className={embedded ? '' : 'card p-4 sm:p-5'}>
      {!embedded && (
        <div className={`flex items-center justify-between gap-2 ${isFolded ? '' : 'mb-3'}`}>
          <button type="button" onClick={() => setFolded(!folded)} aria-expanded={!isFolded}
            aria-controls="chispu-suggestions-body" className="flex items-center gap-2 min-h-[28px]">
            <h3 className="card-title">
              {t('Chispu te sugiere', 'Chispu suggests')}
            </h3>
            <span aria-hidden="true" className={`text-caption transition-transform duration-200 ${isFolded ? '-rotate-90' : 'rotate-0'}`}
              style={{ color: 'var(--text-muted)' }}>▾</span>
            <span className="sr-only">{isFolded ? t('Mostrar', 'Show') : t('Plegar', 'Collapse')}</span>
          </button>
          <span className="text-xs px-2 py-1 rounded-full font-medium"
            style={{ color: scoreColor, backgroundColor: 'color-mix(in srgb, currentColor 12%, transparent)' }}
            title={t('El porcentaje pesa cada cuenta por su saldo, así que una cuenta chica con huecos casi no lo mueve. El conteo de al lado dice cuántos huecos hay, sin importar el tamaño de la cuenta.', 'The percentage weighs each account by its balance, so a small account with gaps barely moves it. The count next to it says how many gaps there are, regardless of account size.')}>
            {t('Campos completos', 'Fields complete')} {globalScore}% · {visible.length} {t(visible.length === 1 ? 'pendiente' : 'pendientes', visible.length === 1 ? 'gap' : 'gaps')}
          </span>
        </div>
      )}

      {!isFolded && (<div id="chispu-suggestions-body">
      <div className="space-y-2.5">
        {shown.map((f) => {
          const name = itemName(f)
          return (
          <div key={f.id} className="rounded-xl border p-3 sm:p-3.5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--card-border)' }}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap mb-1.5">
                  <span className="inline-block text-[10px] px-1.5 py-0.5 rounded-full font-medium"
                    style={SEV_TONE[f.severity] || SEV_TONE.low}>
                    {SEV_LABEL[f.severity]?.[lang === 'es' ? 'es' : 'en'] || SEV_LABEL.low[lang === 'es' ? 'es' : 'en']}
                  </span>
                  {name && (
                    <span className="text-xs font-medium truncate" style={{ color: 'var(--text-primary)' }}>{name}</span>
                  )}
                  {f._ids?.length > 1 && (
                    <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>×{f._ids.length}</span>
                  )}
                </div>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {lang === 'es' ? f.textEs : f.textEn}
                </p>
                {f.suggestion && !applied.has(f.id) && (
                  <p className="text-xs mt-1.5" style={{ color: 'var(--accent-blue-text)' }}>
                    {lang === 'es' ? f.suggestion.textEs : f.suggestion.textEn}
                  </p>
                )}
                {applied.has(f.id) && (
                  <p className="text-xs mt-1.5 flex items-center gap-1" style={{ color: 'var(--accent-green)' }}>
                    <Check size={13} /> {t('Aplicado', 'Applied')}
                  </p>
                )}
                {applyFailed.has(f.id) && (
                  <p className="text-xs mt-1.5" role="alert" style={{ color: 'var(--alert-warn-icon)' }}>
                    {t('No se pudo guardar. Toca "Usar esto" otra vez.', 'Could not save. Tap "Use this" again.')}
                  </p>
                )}
              </div>
              <button type="button" onClick={() => dismiss(f.id, f._ids || [])} aria-label={t('Descartar sugerencia', 'Dismiss suggestion')}
                className="shrink-0 w-11 h-11 -mr-2 -mt-2 rounded-lg flex items-center justify-center"
                style={{ color: 'var(--text-muted)' }}>
                <X size={16} />
              </button>
            </div>
            {!applied.has(f.id) && (
              <div className="mt-3 flex items-center gap-2 flex-wrap">
                {f.suggestion && onApplySuggestion && (
                  <button type="button" onClick={() => applySuggestion(f)}
                    className="text-sm px-3 py-2 min-h-[44px] rounded-lg font-medium"
                    style={{ color: 'var(--text-on-primary)', backgroundColor: 'var(--accent-blue)' }}>
                    {t('Usar esto', 'Use this')}
                  </button>
                )}
                {f.action && (
                  <button type="button" onClick={() => runAction(f)}
                    className="text-sm px-3 py-2 min-h-[44px] rounded-lg font-medium"
                    style={{ color: 'var(--accent-blue-text)', border: '1px solid var(--card-border)' }}>
                    {actionLabel(f)}
                  </button>
                )}
                {f.code === 'dup-suspect' && f.action?.itemIds?.length > 1 && onConfirmDistinct && (
                  <button type="button" onClick={() => onConfirmDistinct(f)}
                    className="text-sm px-3 py-2 min-h-[44px] rounded-lg font-medium"
                    style={{ color: 'var(--text-muted)', border: '1px solid var(--card-border)' }}>
                    {t('No son iguales', 'Not the same')}
                  </button>
                )}
              </div>
            )}
          </div>
          )
        })}
      </div>

      <div className="mt-3 flex items-center gap-3 flex-wrap">
        {onCompleteAll && (
          <button type="button" onClick={() => onCompleteAll()}
            className="text-sm underline min-h-[44px]" style={{ color: 'var(--accent-blue-text)' }}>
            {t(`Completar cuenta por cuenta (${visible.length})`, `Complete account by account (${visible.length})`)}
          </button>
        )}
        {!embedded && grouped.length > 3 && (
          <button type="button" onClick={() => setExpanded(!expanded)}
            className="text-xs underline min-h-[44px] inline-flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
            {expanded ? t('Ver menos', 'Show less') : `${t('Ver todas', 'Show all')} (${visible.length})`}
            <ChevronDown size={12} className={expanded ? 'rotate-180' : ''} />
          </button>
        )}
        {dismissedCount > 0 && (
          <button type="button" onClick={restoreDismissed}
            className="text-sm underline min-h-[44px]" style={{ color: 'var(--text-muted)' }}>
            {t(`Restaurar descartadas (${dismissedCount})`, `Restore dismissed (${dismissedCount})`)}
          </button>
        )}
      </div>
      </div>)}
    </div>
  )
}

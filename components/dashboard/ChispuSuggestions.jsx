'use client'

import usePersistedState from '@/hooks/usePersistedState'
import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import CountrySelect from '@/components/ui/CountrySelect'
import { ASSET_COUNTRY_OPTIONS, industryOptions, INVESTMENT_STYLE_LABELS } from '@/components/dashboard/utils'
import { currencyOptions } from '@/lib/currencies'
import { readDismissed, writeDismissed, DISMISS_EVENT } from '@/lib/suggestionDismissals'
import {
  inlineFieldOf, patchForInlineField, sortFindingsBySeverity, suggestionActionLabel,
  itemCurrencyOf, itemHasAmounts, currencyChangePatch, ambiguousInlineCost, isEditorMarketAsset,
} from '@/lib/completeDataFields'

// Lista de huecos de datos. Vive dentro de Completar información.
// Los descartes siguen en localStorage por id estable (code:itemId).

const SEV_LABEL = {
  high: { es: 'Importante', en: 'Important' },
  medium: { es: 'Recomendable', en: 'Recommended' },
  low: { es: 'Informativa', en: 'Informational' },
}

const SEV_DOT = {
  high: 'var(--alert-error-icon)',
  medium: 'var(--alert-warn-icon)',
  low: 'var(--text-muted)',
}

const inputCls = 'w-full h-11 px-3 rounded-lg text-base outline-none'
const inputStyle = { backgroundColor: 'var(--bg-tertiary)', border: '1px solid var(--card-border)', color: 'var(--text-primary)' }

export default function ChispuSuggestions({
  findings = [], globalScore = 100, lang = 'es', onEditItem, onOpenCashflow, onOpenReview,
  onCompleteAll, onOpenLiquidYield, onConfirmDistinct, onApplySuggestion, onDismissed, items = [],
  embedded = false, convert = null,
}) {
  const t = (es, en) => lang === 'es' ? es : en
  const [dismissed, setDismissed] = useState(() => readDismissed())
  const [expanded, setExpanded] = usePersistedState('card-suggestions-expanded', false)
  const [folded, setFolded] = usePersistedState('card-suggestions-folded', false)
  const [applied, setApplied] = useState(() => new Set())
  const [applyFailed, setApplyFailed] = useState(() => new Set())
  const [editingId, setEditingId] = useState(null)
  const [draft, setDraft] = useState('')
  const [customStyle, setCustomStyle] = useState('')
  const [saving, setSaving] = useState(false)
  const [fieldError, setFieldError] = useState('')
  const [pendingCurrency, setPendingCurrency] = useState(null)

  useEffect(() => {
    const sync = () => setDismissed(readDismissed())
    window.addEventListener(DISMISS_EVENT, sync)
    return () => window.removeEventListener(DISMISS_EVENT, sync)
  }, [])

  const applyPatch = async (f, patch) => {
    if (!f.itemId || !patch || !onApplySuggestion) return
    setApplyFailed((p) => { const n = new Set(p); n.delete(f.id); return n })
    try {
      await onApplySuggestion(f.itemId, patch)
      setApplied((p) => new Set(p).add(f.id))
      setEditingId(null)
    } catch {
      setApplyFailed((p) => new Set(p).add(f.id))
    }
  }

  const applySuggestion = async (f) => {
    if (!f.suggestion) return
    await applyPatch(f, f.suggestion.patch)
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
    return sortFindingsBySeverity([...map.values()])
  }, [visible])
  const shown = embedded || expanded ? grouped : grouped.slice(0, 3)
  const dismissedCount = findings.length - visible.length
  const isFolded = embedded ? false : folded

  if (findings.length === 0) {
    if (items.length === 0) return null
    return (
      <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm"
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
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm"
        style={{ border: '1px solid var(--card-border)', color: 'var(--text-muted)' }}>
        <span>{t(`Descartaste ${dismissedCount} sugerencia${dismissedCount === 1 ? '' : 's'} de datos.`, `You dismissed ${dismissedCount} data suggestion${dismissedCount === 1 ? '' : 's'}.`)}</span>
        <button type="button" onClick={restoreDismissed} className="underline shrink-0 min-h-[44px]" style={{ color: 'var(--accent-blue-text)' }}>
          {t('Restaurar', 'Restore')}
        </button>
      </div>
    )
  }

  const actionLabel = (f) => {
    const item = f.itemId ? items.find((it) => it.id === f.itemId) : null
    const inline = inlineFieldOf(f)
    const marketCurrency = f.action?.field === 'currency' && isEditorMarketAsset(item)
    if (inline && !marketCurrency && (f._ids?.length || 1) === 1 && onApplySuggestion) return inline[lang === 'es' ? 'es' : 'en']
    if (f.action?.kind === 'cashflow') return t('Capturar historia', 'Add history')
    if (f.action?.kind === 'review') return t('Revisar', 'Review')
    if (f.action?.kind === 'liquid-yield') return t('Ver el desglose', 'See the breakdown')
    if (f.action?.field === 'incomeConfig') return t('Configurar ingreso', 'Set up income')
    if (f.action?.field === 'incomeMonths') return t('Poner calendario', 'Set schedule')
    if (f.action?.field === 'incomeDestination') return t('Elegir cuenta destino', 'Choose destination')
    if (f.action?.field === 'linkedDebtId') return t('Vincular deuda', 'Link debt')
    if (f.action?.field === 'currentValue') return t('Actualizar valor', 'Update value')
    if (f.action?.field === 'movements') return t('Revisar movimientos', 'Review movements')
    if (marketCurrency) return t('Elegir moneda en el editor', 'Choose currency in the editor')
    return t('Abrir editor', 'Open editor')
  }

  const runAction = (f) => {
    const inline = inlineFieldOf(f)
    const itemForInline = f.itemId ? items.find((it) => it.id === f.itemId) : null
    const marketCurrency = f.action?.field === 'currency' && isEditorMarketAsset(itemForInline)
    if (embedded && inline && !marketCurrency && (f._ids?.length || 1) === 1 && onApplySuggestion) {
      setEditingId(f.id)
      setDraft('')
      setCustomStyle('')
      setFieldError('')
      setPendingCurrency(null)
      return
    }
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

  const saveInline = async (f) => {
    const field = f.action?.field
    const item = f.itemId ? items.find((it) => it.id === f.itemId) : null
    setFieldError('')
    if (field === 'currency') {
      if (!draft) {
        setFieldError(t('Elige una moneda.', 'Choose a currency.'))
        return
      }
      if (item && itemHasAmounts(item)) {
        setPendingCurrency({ finding: f, from: itemCurrencyOf(item), to: draft })
        return
      }
      setSaving(true)
      try { await applyPatch(f, { currency: draft }) } finally { setSaving(false) }
      return
    }
    const value = field === 'investmentStyle' && draft === 'custom' ? customStyle.trim() : draft
    const patch = field === 'investmentStyle' && draft === 'custom'
      ? (customStyle.trim() ? { investmentStyle: 'custom', investmentStyleCustom: customStyle.trim() } : null)
      : patchForInlineField(field, value)
    if (!patch) {
      setFieldError(field === 'purchasePrice' && ambiguousInlineCost(value)
        ? t('Ese monto es ambiguo: 1,000 puede ser mil o uno. Escríbelo sin separador de miles, por ejemplo 1000.', 'That amount is ambiguous: 1,000 could mean one thousand or one. Write it without a thousands separator, for example 1000.')
        : field === 'purchasePrice'
        ? t('Escribe un costo válido, por ejemplo 10,50.', 'Enter a valid cost, for example 10.50.')
        : t('Completa el campo antes de guardar.', 'Fill in the field before saving.'))
      return
    }
    setSaving(true)
    try { await applyPatch(f, patch) } finally { setSaving(false) }
  }

  const resolveCurrency = async (mode) => {
    if (!pendingCurrency) return
    const item = items.find((it) => it.id === pendingCurrency.finding.itemId)
    const patch = currencyChangePatch(item, pendingCurrency.to, mode, convert)
    setSaving(true)
    try { await applyPatch(pendingCurrency.finding, patch) } finally {
      setSaving(false)
      setPendingCurrency(null)
    }
  }

  const scoreColor = globalScore >= 85 ? 'var(--accent-green)' : globalScore >= 60 ? 'var(--accent-orange)' : 'var(--alert-error-icon)'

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
            style={{ color: scoreColor, backgroundColor: 'color-mix(in srgb, currentColor 12%, transparent)' }}>
            {t('Campos completos', 'Fields complete')} {globalScore}% · {visible.length} {t(visible.length === 1 ? 'pendiente' : 'pendientes', visible.length === 1 ? 'gap' : 'gaps')}
          </span>
        </div>
      )}

      {!isFolded && (<div id="chispu-suggestions-body">
      <ul className={embedded ? 'divide-y' : 'space-y-2.5'} style={embedded ? { borderColor: 'var(--card-border)' } : undefined}>
        {shown.map((f) => {
          const inline = inlineFieldOf(f)
          const rowItem = f.itemId ? items.find((it) => it.id === f.itemId) : null
          const marketCurrency = f.action?.field === 'currency' && isEditorMarketAsset(rowItem)
          const canInline = embedded && inline && !marketCurrency && (f._ids?.length || 1) === 1 && onApplySuggestion && !applied.has(f.id)
          const isEditing = canInline && editingId === f.id
          return (
          <li key={f.id} className={embedded ? 'py-3' : 'rounded-xl border p-3'}
            style={embedded ? { borderColor: 'var(--card-border)' } : { backgroundColor: 'var(--bg-surface)', borderColor: 'var(--card-border)' }}>
            <div className="flex items-start gap-2.5">
              <span className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: SEV_DOT[f.severity] || SEV_DOT.low }}
                title={SEV_LABEL[f.severity]?.[lang === 'es' ? 'es' : 'en']} />
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-snug" style={{ color: 'var(--text-primary)' }}>
                  {lang === 'es' ? f.textEs : f.textEn}
                  {f._ids?.length > 1 && (
                    <span className="ml-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>×{f._ids.length}</span>
                  )}
                </p>
                {f.suggestion && !applied.has(f.id) && (
                  <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                    {lang === 'es' ? f.suggestion.textEs : f.suggestion.textEn}
                  </p>
                )}
                {applied.has(f.id) && (
                  <p className="text-xs mt-1 flex items-center gap-1" style={{ color: 'var(--accent-green)' }}>
                    <Check size={13} /> {t('Guardado', 'Saved')}
                  </p>
                )}
                {applyFailed.has(f.id) && (
                  <p className="text-xs mt-1" role="alert" style={{ color: 'var(--alert-warn-icon)' }}>
                    {t('No se pudo guardar. Inténtalo otra vez.', 'Could not save. Try again.')}
                  </p>
                )}

                {isEditing && (
                  <div className="mt-2 space-y-2">
                    <label htmlFor={`complete-${f.id}`} className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {inline.kind === 'number'
                        ? `${inline[lang === 'es' ? 'labelEs' : 'labelEn']} (${itemCurrencyOf(items.find((it) => it.id === f.itemId))})`
                        : inline[lang === 'es' ? 'labelEs' : 'labelEn']}
                    </label>
                    {inline.kind === 'country' && (
                      <CountrySelect id={`complete-${f.id}`} value={draft} onChange={setDraft}
                        options={ASSET_COUNTRY_OPTIONS} lang={lang}
                        className={`${inputCls} bg-theme-card border border-glass-border`}
                        emptyLabel={t('Elige un país', 'Choose a country')} />
                    )}
                    {inline.kind === 'date' && (
                      <input id={`complete-${f.id}`} type="date" value={draft} onChange={(e) => setDraft(e.target.value)}
                        className={inputCls} style={inputStyle} />
                    )}
                    {inline.kind === 'industry' && (
                      <select id={`complete-${f.id}`} value={draft} onChange={(e) => setDraft(e.target.value)}
                        className={inputCls} style={inputStyle}>
                        <option value="">{t('Elige una industria', 'Choose an industry')}</option>
                        {industryOptions().map((o) => (
                          <option key={o.key} value={o.key}>{lang === 'es' ? o.es : o.en}</option>
                        ))}
                      </select>
                    )}
                    {inline.kind === 'style' && (
                      <>
                        <select id={`complete-${f.id}`} value={draft} onChange={(e) => setDraft(e.target.value)}
                          className={inputCls} style={inputStyle}>
                          <option value="">{t('Elige un estilo', 'Choose a style')}</option>
                          {Object.entries(INVESTMENT_STYLE_LABELS).map(([key, lab]) => (
                            <option key={key} value={key}>{lang === 'es' ? lab.es : lab.en}</option>
                          ))}
                        </select>
                        {draft === 'custom' && (
                          <input id={`complete-${f.id}-custom`} value={customStyle} onChange={(e) => setCustomStyle(e.target.value)}
                            placeholder={t('Describe el estilo', 'Describe the style')}
                            aria-label={t('Estilo personalizado', 'Custom style')}
                            className={inputCls} style={inputStyle} />
                        )}
                      </>
                    )}
                    {inline.kind === 'currency' && !pendingCurrency && (
                      <select id={`complete-${f.id}`} value={draft} onChange={(e) => setDraft(e.target.value)}
                        className={inputCls} style={inputStyle}>
                        <option value="">{t('Elige una moneda', 'Choose a currency')}</option>
                        {currencyOptions().map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    )}
                    {inline.kind === 'text' && (
                      <input id={`complete-${f.id}`} value={draft} onChange={(e) => setDraft(e.target.value)}
                        placeholder={t('Nombre de la institución', 'Institution name')}
                        className={inputCls} style={inputStyle} />
                    )}
                    {inline.kind === 'number' && (
                      <input id={`complete-${f.id}`} inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value)}
                        placeholder="0,00" className={inputCls} style={inputStyle} />
                    )}
                    {fieldError && (
                      <p className="text-xs" role="alert" style={{ color: 'var(--alert-warn-icon)' }}>{fieldError}</p>
                    )}
                    {pendingCurrency && pendingCurrency.finding.id === f.id && (
                      <div className="rounded-lg p-3 text-xs space-y-2" style={{ backgroundColor: 'color-mix(in srgb, var(--accent-orange) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--accent-orange) 30%, transparent)' }}>
                        <p style={{ color: 'var(--text-secondary)' }}>
                          {t(
                            `Cambiaste la moneda de ${pendingCurrency.from} a ${pendingCurrency.to}. ¿Los montos están en ${pendingCurrency.from} y hay que convertirlos, o solo estaba mal la moneda y el número ya está bien en ${pendingCurrency.to}?`,
                            `You changed the currency from ${pendingCurrency.from} to ${pendingCurrency.to}. Are the amounts in ${pendingCurrency.from} and need converting, or was the currency just wrong and the number is already right in ${pendingCurrency.to}?`
                          )}
                        </p>
                        <div className="flex gap-2 flex-wrap">
                          <button type="button" disabled={saving} onClick={() => resolveCurrency('convert')}
                            className="px-2.5 py-1.5 min-h-[44px] rounded-lg font-medium" style={{ backgroundColor: 'var(--accent-orange)', color: '#fff' }}>
                            {t('Convertir los montos', 'Convert the amounts')}
                          </button>
                          <button type="button" disabled={saving} onClick={() => resolveCurrency('relabel')}
                            className="px-2.5 py-1.5 min-h-[44px] rounded-lg font-medium border" style={{ borderColor: 'var(--card-border)', color: 'var(--text-secondary)' }}>
                            {t('Solo cambiar la etiqueta', 'Just change the label')}
                          </button>
                          <button type="button" disabled={saving} onClick={() => setPendingCurrency(null)}
                            className="px-2.5 py-1.5 min-h-[44px] rounded-lg font-medium" style={{ color: 'var(--text-muted)' }}>
                            {t('Cancelar', 'Cancel')}
                          </button>
                        </div>
                      </div>
                    )}
                    {!pendingCurrency && (
                    <div className="flex items-center gap-2">
                      <button type="button" disabled={saving} onClick={() => saveInline(f)}
                        className="text-sm px-3 py-2 min-h-[44px] rounded-lg font-medium"
                        style={{ color: 'var(--text-on-primary)', backgroundColor: 'var(--accent-blue)' }}>
                        {t('Guardar', 'Save')}
                      </button>
                      <button type="button" onClick={() => { setEditingId(null); setPendingCurrency(null); setFieldError('') }}
                        className="text-sm px-3 py-2 min-h-[44px]" style={{ color: 'var(--text-muted)' }}>
                        {t('Cancelar', 'Cancel')}
                      </button>
                    </div>
                    )}
                  </div>
                )}

                {!applied.has(f.id) && !isEditing && (
                  <div className="mt-2 flex items-center gap-2 flex-wrap">
                    {f.suggestion && onApplySuggestion && (
                      <button type="button" onClick={() => applySuggestion(f)}
                        className="text-sm px-3 py-1.5 min-h-[36px] rounded-lg font-medium"
                        style={{ color: 'var(--text-on-primary)', backgroundColor: 'var(--accent-blue)' }}>
                        {suggestionActionLabel(f, lang)}
                      </button>
                    )}
                    {f.action && (
                      <button type="button" onClick={() => runAction(f)}
                        className="text-sm px-3 py-1.5 min-h-[36px] rounded-lg font-medium"
                        style={{ color: 'var(--accent-blue-text)', border: '1px solid var(--card-border)' }}>
                        {actionLabel(f)}
                      </button>
                    )}
                    {f.code === 'dup-suspect' && f.action?.itemIds?.length > 1 && onConfirmDistinct && (
                      <button type="button" onClick={() => onConfirmDistinct(f)}
                        className="text-sm px-3 py-1.5 min-h-[36px] rounded-lg font-medium"
                        style={{ color: 'var(--text-muted)', border: '1px solid var(--card-border)' }}>
                        {t('No son iguales', 'Not the same')}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <button type="button" onClick={() => dismiss(f.id, f._ids || [])} aria-label={t('Descartar sugerencia', 'Dismiss suggestion')}
                className="shrink-0 w-9 h-9 -mr-1 -mt-1 rounded-lg flex items-center justify-center"
                style={{ color: 'var(--text-muted)' }}>
                <X size={15} />
              </button>
            </div>
          </li>
          )
        })}
      </ul>

      <div className="mt-2 flex items-center gap-3 flex-wrap">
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

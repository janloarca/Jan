'use client'

// "Completar información" — the only door for missing account data.
//
// Patrimonio no longer shows the pending-count notice or the suggestions card.
// This panel opens from Nuevo / Agregar and lists what is missing, with a
// one-tap fix, plus the older paths (guided walk, pick an account, broker
// checklist, review every account).

import { useState, useMemo } from 'react'
import { useEscClose } from '@/hooks/useEscClose'
import { Search, ChevronRight, ListChecks, ListOrdered, Building2, ClipboardCheck } from 'lucide-react'
import { useFocusTrap } from '@/hooks/useFocusTrap'
import { getItemValue, formatCurrency } from './utils'
import ChispuSuggestions from './ChispuSuggestions'

export default function EnrichModal({
  items = [], findings = [], lang = 'es', onClose,
  onPickAccount, onPickInstitution, onGuided, contributionWarning = false,
  onBrokerChecklist, hasBroker = false, pendingCount = null,
  globalScore = 100, onEditItem, onOpenCashflow, onOpenReview, onOpenLiquidYield,
  onConfirmDistinct, onApplySuggestion, onDismissed, onReviewAll,
}) {
  useEscClose(onClose)
  const t = (es, en) => (lang === 'es' ? es : en)
  const trapRef = useFocusTrap()
  const [mode, setMode] = useState('home') // home | pick
  const [query, setQuery] = useState('')

  const gapsByItem = useMemo(() => {
    const m = new Map()
    for (const f of findings) {
      if (!f.itemId) continue
      m.set(f.itemId, (m.get(f.itemId) || 0) + 1)
    }
    return m
  }, [findings])

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const byInst = new Map()
    for (const it of items) {
      if (q && !`${it.name || ''} ${it.symbol || ''} ${it.institution || ''}`.toLowerCase().includes(q)) continue
      const key = it.institution || t('Sin institución', 'No institution')
      if (!byInst.has(key)) byInst.set(key, [])
      byInst.get(key).push(it)
    }
    return [...byInst.entries()]
      .map(([name, its]) => ({
        name, items: its,
        gaps: its.reduce((s, it) => s + (gapsByItem.get(it.id) || 0), 0),
        total: its.reduce((s, it) => s + Math.abs(getItemValue(it)), 0),
      }))
      .sort((a, b) => (b.gaps - a.gaps) || (b.total - a.total))
  }, [items, query, gapsByItem, lang])

  const [openGroup, setOpenGroup] = useState(null)

  const withGaps = useMemo(() => items.filter((it) => gapsByItem.get(it.id)).length, [items, gapsByItem])
  const guidedCount = pendingCount != null ? pendingCount : withGaps + (contributionWarning ? 1 : 0)
  const pendingLabel = guidedCount === 1
    ? t('1 dato por completar', '1 detail to complete')
    : t(`${guidedCount} datos por completar`, `${guidedCount} details to complete`)

  const closeThen = (fn) => (...args) => {
    onClose && onClose()
    fn && fn(...args)
  }

  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]" onClick={onClose}>
      <div ref={trapRef} role="dialog" aria-modal="true" aria-labelledby="enrich-modal-title"
        className="modal-anim rounded-2xl w-full max-w-lg max-h-[min(88dvh,calc(100dvh-2rem))] flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--card-border)', boxShadow: 'var(--shadow-modal)' }}
        onClick={(e) => e.stopPropagation()}>

        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 id="enrich-modal-title" className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
              {mode === 'pick' ? t('¿Cuál cuenta?', 'Which account?') : t('Completar información', 'Complete your data')}
            </h2>
            <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
              {mode === 'pick'
                ? t('Las que tienen huecos van primero.', 'The ones with gaps come first.')
                : guidedCount > 0
                  ? pendingLabel
                  : t('Mientras más completo, más real es tu rendimiento.', 'The more complete it is, the more real your return.')}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('Cerrar', 'Close')}
            className="w-11 h-11 -mr-2 -mt-2 rounded-lg flex items-center justify-center text-xl leading-none shrink-0"
            style={{ color: 'var(--text-muted)' }}>&times;</button>
        </div>

        {mode === 'home' && (
          <div className="px-5 pb-5 overflow-y-auto overscroll-contain min-h-0 space-y-4">
            {guidedCount > 0 && (
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {t('Esto es lo que falta. Cada fila dice qué completar y cómo hacerlo.',
                   'This is what is missing. Each row says what to fill in and how.')}
              </p>
            )}

            <ChispuSuggestions
              embedded
              findings={findings}
              globalScore={globalScore}
              items={items}
              lang={lang}
              onEditItem={onEditItem ? closeThen(onEditItem) : undefined}
              onOpenCashflow={onOpenCashflow ? closeThen(onOpenCashflow) : undefined}
              onOpenReview={onOpenReview ? closeThen(onOpenReview) : undefined}
              onOpenLiquidYield={onOpenLiquidYield ? closeThen(onOpenLiquidYield) : undefined}
              onConfirmDistinct={onConfirmDistinct}
              onApplySuggestion={onApplySuggestion}
              onDismissed={onDismissed}
            />

            {guidedCount > 0 && onGuided && (
              <button type="button" onClick={() => { onClose(); onGuided() }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium"
                style={{ color: 'var(--text-on-primary)', backgroundColor: 'var(--accent-blue)' }}>
                {t('Completar cuenta por cuenta', 'Complete account by account')}
              </button>
            )}

            <div className="space-y-2">
              <p className="text-micro uppercase tracking-wider font-medium" style={{ color: 'var(--text-muted)' }}>
                {t('Otras formas', 'Other ways')}
              </p>

              <button type="button" onClick={() => setMode('pick')}
                className="w-full flex items-start gap-3 p-3.5 rounded-xl text-left transition-colors hover:bg-theme-elevated min-h-[44px]"
                style={{ border: '1px solid var(--card-border)' }}>
                <ListChecks size={18} className="mt-0.5 shrink-0" style={{ color: 'var(--accent-blue-text)' }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-medium" style={{ color: 'var(--text-primary)' }}>
                    {t('Una institución en específico', 'One specific institution')}
                  </span>
                  <span className="block text-micro mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {t('Elige un banco o broker y revisa todo lo que tiene ahí.', 'Pick a bank or broker and go through everything it holds.')}
                  </span>
                </span>
                <ChevronRight size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              </button>

              {onReviewAll && (
                <button type="button" onClick={() => { onClose(); onReviewAll() }}
                  className="w-full flex items-start gap-3 p-3.5 rounded-xl text-left transition-colors hover:bg-theme-elevated min-h-[44px]"
                  style={{ border: '1px solid var(--card-border)' }}>
                  <ClipboardCheck size={18} className="mt-0.5 shrink-0" style={{ color: 'var(--accent-blue-text)' }} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-medium" style={{ color: 'var(--text-primary)' }}>
                      {t('Revisar todas las cuentas', 'Review every account')}
                    </span>
                    <span className="block text-micro mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {t('Recorre cada cuenta, tenga huecos o no.', 'Walk through every account, whether it has gaps or not.')}
                    </span>
                  </span>
                  <ChevronRight size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                </button>
              )}

              {hasBroker && onBrokerChecklist && (
                <button type="button" onClick={() => { onClose(); onBrokerChecklist() }}
                  className="w-full flex items-start gap-3 p-3.5 rounded-xl text-left transition-colors hover:bg-theme-elevated min-h-[44px]"
                  style={{ border: '1px solid var(--card-border)' }}>
                  <ListOrdered size={18} className="mt-0.5 shrink-0" style={{ color: 'var(--accent-blue-text)' }} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-medium" style={{ color: 'var(--text-primary)' }}>
                      {t('Llevar tu broker al 100%', 'Get your broker to 100%')}
                    </span>
                    <span className="block text-micro mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {t('Tu broker solo exporta ~12 meses: los pasos para completar lo de antes.', 'Your broker only exports ~12 months: the steps to fill in what came before.')}
                    </span>
                  </span>
                  <ChevronRight size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                </button>
              )}
            </div>

            {contributionWarning && (
              <p className="text-micro pt-1" style={{ color: 'var(--text-muted)' }}>
                {t('Tu patrimonio creció bastante con pocos depósitos registrados. Si metiste dinero nuevo y no está anotado, tu rendimiento se ve más alto de lo que fue.',
                   'Your net worth grew a lot with few deposits logged. If you added new money that is not recorded, your return looks higher than it was.')}
              </p>
            )}
          </div>
        )}

        {mode === 'pick' && (
          <>
            <div className="px-5 pb-3">
              <div className="flex items-center gap-2 px-3 h-11 rounded-lg"
                style={{ backgroundColor: 'var(--bg-tertiary)', border: '1px solid var(--card-border)' }}>
                <Search size={14} style={{ color: 'var(--text-muted)' }} />
                <input value={query} onChange={(e) => setQuery(e.target.value)} autoFocus
                  placeholder={t('Buscar institución o cuenta', 'Search institution or account')}
                  className="flex-1 bg-transparent outline-none text-body"
                  style={{ color: 'var(--text-primary)' }} />
              </div>
            </div>
            <div className="px-3 pb-4 overflow-y-auto">
              {groups.length === 0 && (
                <p className="px-2 py-6 text-center text-body" style={{ color: 'var(--text-muted)' }}>
                  {t('Ninguna institución coincide.', 'No institution matches.')}
                </p>
              )}
              {groups.map((g) => {
                const isOpen = openGroup === g.name
                return (
                  <div key={g.name} className="mb-1">
                    <button type="button" onClick={() => setOpenGroup(isOpen ? null : g.name)}
                      className="w-full flex items-center justify-between gap-3 px-2.5 py-2.5 rounded-lg text-left transition-colors hover:bg-theme-elevated min-h-[44px]">
                      <span className="min-w-0 flex items-center gap-2">
                        <Building2 size={15} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
                        <span className="min-w-0">
                          <span className="block text-body font-medium truncate" style={{ color: 'var(--text-primary)' }}>{g.name}</span>
                          <span className="block text-micro truncate" style={{ color: 'var(--text-muted)' }}>
                            {g.items.length} {g.items.length === 1 ? t('activo', 'asset') : t('activos', 'assets')}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 flex items-center gap-2">
                        {g.gaps > 0 && (
                          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-full"
                            style={{ backgroundColor: 'var(--alert-warn-bg)', color: 'var(--alert-warn-icon)' }}>
                            {g.gaps}
                          </span>
                        )}
                        <span className="text-body font-mono tabular-nums privacy-amount" style={{ color: 'var(--text-secondary)' }}>
                          {formatCurrency(g.total)}
                        </span>
                        <ChevronRight size={14} className={isOpen ? 'rotate-90 transition-transform' : 'transition-transform'} style={{ color: 'var(--text-muted)' }} />
                      </span>
                    </button>
                    {isOpen && (
                      <div className="pl-6 pb-1.5 space-y-0.5">
                        {onPickInstitution && g.items.length > 1 && (
                          <button type="button" onClick={() => { onClose(); onPickInstitution(g.name, g.items) }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition-colors hover:bg-theme-elevated min-h-[44px]"
                            style={{ color: 'var(--accent-blue-text)' }}>
                            <ListChecks size={14} className="shrink-0" />
                            <span className="text-micro font-medium">
                              {t(`Revisar las ${g.items.length} de una vez`, `Review all ${g.items.length} at once`)}
                            </span>
                          </button>
                        )}
                        {g.items.map((it) => {
                          const gaps = gapsByItem.get(it.id) || 0
                          return (
                            <button key={it.id} type="button"
                              onClick={() => { onClose(); onPickAccount && onPickAccount(it) }}
                              className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left transition-colors hover:bg-theme-elevated min-h-[44px]">
                              <span className="min-w-0 text-body truncate" style={{ color: 'var(--text-secondary)' }}>
                                {it.name || it.symbol}
                              </span>
                              <span className="shrink-0 flex items-center gap-2">
                                {gaps > 0 && (
                                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-full"
                                    style={{ backgroundColor: 'var(--alert-warn-bg)', color: 'var(--alert-warn-icon)' }}>
                                    {gaps}
                                  </span>
                                )}
                                <span className="text-micro font-mono tabular-nums privacy-amount" style={{ color: 'var(--text-muted)' }}>
                                  {formatCurrency(getItemValue(it))}
                                </span>
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            <div className="px-5 py-3" style={{ borderTop: '1px solid var(--card-border)' }}>
              <button type="button" onClick={() => setMode('home')}
                className="text-body min-h-[44px]" style={{ color: 'var(--accent-blue-text)' }}>
                {t('Volver', 'Back')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

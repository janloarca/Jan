'use client'

import { useEffect, useMemo, useState } from 'react'
import DetailSheet, { InfoButton } from '@/components/ui/DetailSheet'
import { countsTowardAvailableCash, formatCurrency, getItemValue, illiquidToggleKeepsValue, isBankLike, itemLabel } from './utils'

function accountRow(it) {
  return {
    id: it.id,
    label: itemLabel(it) || it.symbol || '',
    institution: it.institution || '',
    value: getItemValue(it),
    illiquid: it.isIlliquid === true,
    item: it,
  }
}

// Misma regla y el mismo valor que `cashTotal`: cuentas de efectivo líquidas.
export function cashAvailableAccounts(items) {
  return (items || [])
    .filter((it) => countsTowardAvailableCash(it))
    .map(accountRow)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || a.label.localeCompare(b.label))
}

export function cashIlliquidAccounts(items) {
  return (items || [])
    .filter((it) => isBankLike(it) && it.isIlliquid === true)
    .map(accountRow)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || a.label.localeCompare(b.label))
}

function AccountButton({ row, lang, cv, displayCur, onOpen }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(row)}
      className="flex items-baseline justify-between gap-3 py-2 w-full min-h-[44px] text-left"
      style={{ borderTop: '1px solid var(--glass-border)' }}
    >
      <span className="min-w-0">
        <span className="block text-sm truncate" style={{ color: 'var(--text-secondary)' }}>{row.label}</span>
        {row.institution ? (
          <span className="block text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>{row.institution}</span>
        ) : null}
      </span>
      <span className="text-sm font-mono tabular-nums shrink-0" style={{ color: 'var(--text-primary)' }}>
        {formatCurrency(cv(row.value), displayCur)}
      </span>
    </button>
  )
}

export default function CashBreakdownSheet({
  open,
  onClose,
  lang,
  items,
  cashTotal,
  cv,
  displayCur,
  onSetIlliquid,
}) {
  const [infoOpen, setInfoOpen] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => {
    if (!open) {
      setInfoOpen(false)
      setSelectedId(null)
      setError(null)
      setSaving(false)
    }
  }, [open])
  const t = (es, en) => (lang === 'es' ? es : en)
  const rows = useMemo(() => cashAvailableAccounts(items), [items])
  const illiquidRows = useMemo(() => cashIlliquidAccounts(items), [items])
  const selected = [...rows, ...illiquidRows].find((row) => row.id === selectedId) || null
  const childOpen = infoOpen || !!selected
  const closeAll = () => { setInfoOpen(false); setSelectedId(null); onClose() }

  const saveLiquidity = async (nextIlliquid) => {
    if (!selected || typeof onSetIlliquid !== 'function') return
    if (!illiquidToggleKeepsValue(selected.item, nextIlliquid)) {
      setError(t(
        'No se puede cambiar la liquidez de esta cuenta sin cambiar su valor. Hazlo desde la edición de la cuenta.',
        'This account\'s liquidity cannot change without changing its value. Do it from the account editor.'
      ))
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSetIlliquid(selected.id, nextIlliquid)
      setSelectedId(null)
    } catch (err) {
      setError(t(
        'No se pudo guardar. La cuenta sigue como estaba. Inténtalo de nuevo.',
        'Could not save. The account is unchanged. Try again.'
      ))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <DetailSheet
        open={open}
        onClose={closeAll}
        title={t('Disponible', 'Cash available')}
        titleId="cash-available-title"
        lang={lang}
        suspended={childOpen}
        headerRight={(
          <InfoButton
            onClick={() => setInfoOpen(true)}
            expanded={infoOpen}
            label={t('Qué cuentas entran en Disponible', 'Which accounts count as cash available')}
          />
        )}
      >
        <p className="text-xl font-mono tabular-nums font-medium mb-3" style={{ color: 'var(--accent-cyan)' }}>
          {formatCurrency(cv(cashTotal), displayCur)}
        </p>
        {rows.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {t('No hay cuentas líquidas en Disponible.', 'There are no liquid accounts in cash available.')}
          </p>
        ) : (
          <ul>
            {rows.map((row) => (
              <li key={row.id || row.label}>
                <AccountButton row={row} lang={lang} cv={cv} displayCur={displayCur} onOpen={(r) => { setError(null); setSelectedId(r.id) }} />
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-baseline justify-between gap-3 pt-2.5 mt-1" style={{ borderTop: '1px solid var(--border-primary)' }}>
          <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{t('Total', 'Total')}</span>
          <span className="text-xs font-mono tabular-nums font-medium" style={{ color: 'var(--accent-cyan)' }}>
            {formatCurrency(cv(cashTotal), displayCur)}
          </span>
        </div>
        {illiquidRows.length > 0 && (
          <div className="mt-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>
              {t('Marcadas como ilíquidas', 'Marked illiquid')}
            </h3>
            <p className="text-[11px] mb-1 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {t(
                'Siguen en tu patrimonio. Toca una para volver a marcarla como líquida.',
                'They stay in your net worth. Tap one to mark it liquid again.'
              )}
            </p>
            <ul>
              {illiquidRows.map((row) => (
                <li key={row.id || row.label}>
                  <AccountButton row={row} lang={lang} cv={cv} displayCur={displayCur} onOpen={(r) => { setError(null); setSelectedId(r.id) }} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </DetailSheet>
      <DetailSheet
        open={open && infoOpen}
        onClose={() => setInfoOpen(false)}
        title={t('Cuentas líquidas', 'Liquid accounts')}
        titleId="cash-available-info-title"
        lang={lang}
        layer={90}
      >
        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {t(
            'Estas son tus cuentas líquidas, como las de banco y ahorro, de las que puedes usar el dinero con facilidad.',
            'These are your liquid accounts, such as bank and savings accounts, whose money you can use readily.'
          )}
        </p>
      </DetailSheet>
      <DetailSheet
        open={open && !!selected}
        onClose={() => { if (!saving) { setSelectedId(null); setError(null) } }}
        title={selected ? selected.label : t('Liquidez', 'Liquidity')}
        titleId="cash-liquidity-title"
        lang={lang}
        layer={90}
      >
        {selected && (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {selected.illiquid
                ? t(
                  'Esta cuenta está marcada como ilíquida: no suma en Disponible y sigue en tu patrimonio.',
                  'This account is marked illiquid: it is left out of cash available and stays in your net worth.'
                )
                : t(
                  'Si la marcas como ilíquida, deja de sumar en Disponible y sigue en tu patrimonio.',
                  'If you mark it illiquid, it leaves cash available and stays in your net worth.'
                )}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={saving || !selected.illiquid}
                onClick={() => saveLiquidity(false)}
                className="min-h-[44px] rounded-lg text-sm font-medium"
                style={{
                  border: '1px solid var(--border-primary)',
                  backgroundColor: selected.illiquid ? 'transparent' : 'var(--bg-tertiary)',
                  color: 'var(--text-primary)',
                }}
              >
                {t('Líquida', 'Liquid')}
              </button>
              <button
                type="button"
                disabled={saving || selected.illiquid}
                onClick={() => saveLiquidity(true)}
                className="min-h-[44px] rounded-lg text-sm font-medium"
                style={{
                  border: '1px solid var(--border-primary)',
                  backgroundColor: selected.illiquid ? 'var(--bg-tertiary)' : 'transparent',
                  color: 'var(--text-primary)',
                }}
              >
                {t('Ilíquida', 'Illiquid')}
              </button>
            </div>
            {saving && (
              <p className="text-xs" role="status" style={{ color: 'var(--text-muted)' }}>
                {t('Guardando…', 'Saving…')}
              </p>
            )}
            {error && (
              <p className="text-xs leading-relaxed" role="alert" style={{ color: 'var(--text-negative)' }}>{error}</p>
            )}
          </div>
        )}
      </DetailSheet>
    </>
  )
}

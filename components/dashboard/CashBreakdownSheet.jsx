'use client'

import { useEffect, useMemo, useState } from 'react'
import DetailSheet, { InfoButton } from '@/components/ui/DetailSheet'
import { formatCurrency, getItemValue, isBankLike, itemLabel } from './utils'

// Misma regla y el mismo valor que `cashTotal` en useDashboardData:
// isBankLike + getItemValue. El desglose tiene que sumar el Disponible.
export function cashAvailableAccounts(items) {
  return (items || [])
    .filter((it) => isBankLike(it))
    .map((it) => ({
      id: it.id,
      label: itemLabel(it) || it.symbol || '',
      institution: it.institution || '',
      value: getItemValue(it),
    }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || a.label.localeCompare(b.label))
}

export default function CashBreakdownSheet({
  open,
  onClose,
  lang,
  items,
  cashTotal,
  cv,
  displayCur,
}) {
  const [infoOpen, setInfoOpen] = useState(false)
  useEffect(() => { if (!open) setInfoOpen(false) }, [open])
  const t = (es, en) => (lang === 'es' ? es : en)
  const rows = useMemo(() => cashAvailableAccounts(items), [items])
  const closeAll = () => { setInfoOpen(false); onClose() }

  return (
    <>
      <DetailSheet
        open={open}
        onClose={closeAll}
        title={t('Disponible', 'Cash available')}
        titleId="cash-available-title"
        lang={lang}
        suspended={infoOpen}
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
            {t('No hay cuentas de efectivo en esta vista.', 'There are no cash accounts in this view.')}
          </p>
        ) : (
          <ul>
            {rows.map((row) => (
              <li
                key={row.id || row.label}
                className="flex items-baseline justify-between gap-3 py-2"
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
    </>
  )
}

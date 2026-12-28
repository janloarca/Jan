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
        <div className="text-sm leading-relaxed space-y-3" style={{ color: 'var(--text-secondary)' }}>
          <p>
            {t(
              'Disponible es el efectivo en tus cuentas líquidas: bancos, ahorro, cheques y efectivo. Chispu las reconoce por el tipo de la cuenta (banco, cash, ahorro, checking, cuenta, efectivo).',
              'Cash available is the money in your liquid accounts: bank, savings, checking and cash. Chispu recognizes them by account type (bank, cash, savings, checking).'
            )}
          </p>
          <p>
            {t(
              'No entran acciones, cripto, bonos, inmuebles ni fondos, incluido un fondo líquido cuyo tipo es Fondo. Cada fila usa el mismo valor que suma el Disponible de la tarjeta, así que las cuentas cuadran con ese total.',
              'Stocks, crypto, bonds, real estate and funds are left out, including a liquid fund whose type is Fund. Each row uses the same value that adds up to Cash available on the card, so the accounts match that total.'
            )}
          </p>
        </div>
      </DetailSheet>
    </>
  )
}

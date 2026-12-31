'use client'

import { useState, useEffect } from 'react'
import { useEscClose } from '@/hooks/useEscClose'
import { FINANCE_CATEGORIES, MANUAL_INCOME_BLOCKED, categoryLabel } from '@/lib/financeCategories'
import AmountInput from '@/components/ui/AmountInput'
import { parseAmount } from '@/lib/numberParse'
import { todayLocalISO } from '@/lib/localDate'
import { closeLabel } from '@/lib/closeLabel'

// `month`/`year` (opcionales): el mes que la pantalla de Flujo está MOSTRANDO.
// Flujo organiza todo por mes, así que agregar un gasto mirando julio con la
// fecha pre-llenada en HOY (agosto) lo archivaba en un mes que no estás viendo:
// la fila "no aparecía" y se re-tecleaba, o quedaba duplicada. Sin los props el
// comportamiento es el de siempre (hoy).
export default function AddFinanceTransactionModal({ onClose, onAdd, lang = 'es', month, year }) {
  const t = (es, en) => lang === 'es' ? es : en
  const today = todayLocalISO()
  // Comparación por PREFIJO de texto, nunca new Date() (regla de financeMonth:
  // 'YYYY-MM-DD' parseado como Date corre el mes en UTC-6).
  const viewingKey = (Number.isInteger(month) && Number.isInteger(year))
    ? `${year}-${String(month + 1).padStart(2, '0')}`
    : null
  const initialDate = (viewingKey && !today.startsWith(viewingKey))
    ? `${viewingKey}-01`
    : today
  const [form, setForm] = useState({
    type: 'EXPENSE',
    amount: '',
    category: 'Otros Gastos',
    description: '',
    date: initialDate,
    currency: 'GTQ',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEscClose(onClose)

  // 'Inversiones' never appears here: investment income flows in READ-ONLY
  // from the portfolio's dividend/interest transactions — entering it manually
  // would double-count it.
  const amountRaw = String(form.amount || '').trim()
  const amountInvalid = !!amountRaw && (/^-/.test(amountRaw) || !(parseAmount(amountRaw) > 0))
  const categories = form.type === 'INCOME'
    ? FINANCE_CATEGORIES.INCOME.filter((c) => !MANUAL_INCOME_BLOCKED.includes(c))
    : FINANCE_CATEGORIES.EXPENSE

  useEffect(() => {
    setForm(f => ({
      ...f,
      category: f.type === 'INCOME' ? 'Otros Ingresos' : 'Otros Gastos',
    }))
  }, [form.type])

  const handleSubmit = async () => {
    setError('')
    // El guard de `!form.amount` se queda: parseAmount('') devuelve 0 (y no
    // NaN), asi que sin el un campo en blanco y un cero se verian iguales.
    if (!form.amount || amountInvalid || parseAmount(form.amount) <= 0) {
      setError(t('Ingresa un monto válido.', 'Enter a valid amount.'))
      return
    }
    if (!form.date || isNaN(new Date(form.date).getTime())) {
      setError(t('Selecciona una fecha válida.', 'Select a valid date.'))
      return
    }
    setSaving(true)
    const ok = await onAdd({
      type: form.type,
      amount: parseAmount(form.amount),
      category: categories.includes(form.category) ? form.category : (form.type === 'INCOME' ? 'Otros Ingresos' : 'Otros Gastos'),
      description: form.description,
      date: form.date,
      currency: form.currency,
      source: 'manual',
    })
    setSaving(false)
    if (ok === false) {
      setError(t('No se pudo guardar. Revisa tu conexión e intenta de nuevo.', 'Could not save. Check your connection and try again.'))
      return
    }
    try {
      const { trackUsageAction } = await import('@/lib/usageAnalytics/bus')
      trackUsageAction('log_modal')
    } catch { /* la analítica no puede impedir el cierre */ }
    onClose()
  }

  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="add-finance-tx-title">
      <div className="modal-glass max-w-md w-full" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-glass-border">
          <h2 id="add-finance-tx-title" className="text-lg font-bold text-white">{t('Agregar Transacción', 'Add Transaction')}</h2>
          <button onClick={onClose} className="hover:text-white text-xl" style={{ color: 'var(--text-secondary)' }} aria-label={closeLabel()}>&times;</button>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div role="alert" aria-live="assertive" className="p-3 rounded-lg text-sm" style={{ backgroundColor: 'color-mix(in srgb, var(--text-negative) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--text-negative) 20%, transparent)', color: 'var(--text-negative)' }}>
              {error}
            </div>
          )}
          <div className="flex bg-theme-base rounded-lg border border-glass-border">
            {['EXPENSE', 'INCOME'].map(type => (
              <button key={type} onClick={() => setForm({ ...form, type })}
                className="flex-1 py-2.5 text-sm font-medium transition-colors rounded-lg"
                style={form.type === type
                  ? { backgroundColor: type === 'INCOME' ? 'var(--accent-green)' : 'var(--text-negative)', color: '#ffffff' }
                  : { color: 'var(--text-secondary)' }
                }>
                {type === 'INCOME' ? t('Ingreso', 'Income') : t('Gasto', 'Expense')}
              </button>
            ))}
          </div>

          <div>
            <label className="text-xs mb-1 block" style={{ color: 'var(--text-secondary)' }}>{t('Monto', 'Amount')} *</label>
            <AmountInput value={form.amount}
              onChange={e => setForm({ ...form, amount: e.target.value })}
              placeholder="0.00"
              className="w-full px-3 py-2 bg-theme-base border border-glass-border rounded-lg text-sm text-white placeholder-slate-600 focus:outline-none input-focus" />
          </div>

          <div>
            <label className="text-xs mb-1 block" style={{ color: 'var(--text-secondary)' }}>{t('Categoría', 'Category')}</label>
            <select value={categories.includes(form.category) ? form.category : categories[categories.length - 1]} onChange={e => setForm({ ...form, category: e.target.value })}
              className="w-full px-3 py-2 bg-theme-base border border-glass-border rounded-lg text-sm text-white focus:outline-none input-focus">
              {categories.map(c => <option key={c} value={c}>{categoryLabel(c, lang)}</option>)}
            </select>
          </div>

          <div>
            <label className="text-xs mb-1 block" style={{ color: 'var(--text-secondary)' }}>{t('Descripción', 'Description')}</label>
            <input type="text" value={form.description}
              onChange={e => setForm({ ...form, description: e.target.value })}
              placeholder={t('Descripción opcional', 'Optional description')}
              className="w-full px-3 py-2 bg-theme-base border border-glass-border rounded-lg text-sm text-white placeholder-slate-600 focus:outline-none input-focus" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'var(--text-secondary)' }}>{t('Fecha', 'Date')}</label>
              <input type="date" value={form.date}
                onChange={e => setForm({ ...form, date: e.target.value })}
                className="w-full px-3 py-2 bg-theme-base border border-glass-border rounded-lg text-sm text-white focus:outline-none input-focus" />
              {viewingKey && form.date && !form.date.startsWith(viewingKey) && (
                <p className="text-xs mt-1" style={{ color: 'var(--alert-warn-icon)' }}>
                  {t('Esta fecha cae fuera del mes que estás viendo: la verás al cambiar de mes.',
                     'This date falls outside the month you are viewing: you will see it after switching months.')}
                </p>
              )}
            </div>
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'var(--text-secondary)' }}>{t('Moneda', 'Currency')}</label>
              <select value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })}
                className="w-full px-3 py-2 bg-theme-base border border-glass-border rounded-lg text-sm text-white focus:outline-none input-focus">
                <option value="GTQ">GTQ</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>

          <button onClick={handleSubmit} disabled={saving || !form.amount || amountInvalid}
            className="w-full py-2.5 text-white rounded-lg disabled:opacity-50 transition-colors text-sm font-medium" style={{ backgroundColor: 'var(--accent-blue)' }}>
            {saving ? t('Guardando...', 'Saving...') : t('Agregar', 'Add')}
          </button>
        </div>
      </div>
    </div>
  )
}

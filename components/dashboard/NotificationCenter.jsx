'use client'

import { useState, useMemo, useEffect, useRef } from 'react'
import { Bell, Calendar, BarChart2, TrendingUp, Banknote, X } from 'lucide-react'
import { formatCurrency, getItemPrice, getMaturityInfo } from './utils'
import { isNotificationSupported, getNotificationPermission, requestNotificationPermission, checkAndNotify } from '@/lib/notifications'

export default function NotificationCenter({ items, transactions, lang, settings, convert, baseCurrency }) {
  // Absent = on, same default as every other settings.* toggle in the app.
  const notifMaturity = settings?.notifMaturity !== false
  const notifDividend = settings?.notifDividend !== false
  const notifValuation = settings?.notifValuation !== false
  const [dismissed, setDismissed] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('chispudo-dismissed-notifs') || '[]'))
    } catch { return new Set() }
  })
  const [pushPermission, setPushPermission] = useState('default')
  const notifiedRef = useRef(false)

  const itemCount = (items || []).length
  useEffect(() => {
    if (notifiedRef.current) return
    if (isNotificationSupported() && itemCount > 0) {
      setPushPermission(getNotificationPermission())
      checkAndNotify(items, lang, { notifMaturity, notifDividend })
      notifiedRef.current = true
    }
  }, [itemCount, lang, notifMaturity, notifDividend])

  const t = (es, en) => lang === 'es' ? es : en

  const notifications = useMemo(() => {
    const notifs = []
    const now = new Date()

    ;(items || []).forEach((it) => {
      if (notifMaturity && it.maturityDate) {
        const info = getMaturityInfo(it)
        if (info && !info.expired && info.days <= 90) {
          // FASE ND: la escalada URGENTE (<=30 días) lleva id propio. Con un
          // solo id, descartar el aviso de "vence en 3 meses" silenciaba
          // también el de "vence en 3 DÍAS", que es el que no puede perderse.
          // El id pelado se conserva para la variante warning a propósito:
          // los descartes ya guardados en localStorage siguen valiendo.
          const urgent = info.days <= 30
          notifs.push({
            id: urgent ? `mat-${it.id}-urgent` : `mat-${it.id}`,
            type: urgent ? 'urgent' : 'warning',
            icon: 'calendar',
            textEs: `${it.name || it.symbol} vence en ${info.label}`,
            textEn: `${it.name || it.symbol} matures in ${info.label}`,
            value: (it.quantity || 1) * getItemPrice(it),
            date: it.maturityDate,
          })
        }
      }

      if (notifValuation && it.isIlliquid && it.lastManualValuation > 0 && it.lastValuationDate) {
        const lastVal = new Date(it.lastValuationDate)
        const daysSince = Math.floor((now - lastVal) / 86400000)
        if (daysSince > 180) {
          // FASE ND: el descarte era PERMANENTE (el id no cambiaba nunca), o
          // sea "recuérdamelo después" no existía: una valuación que envejece
          // otro medio año volvía a estar igual de vieja y el aviso jamás
          // regresaba. El bucket de 180 días hace que cada medio año adicional
          // sea un aviso nuevo; dentro del mismo bucket el descarte persiste.
          notifs.push({
            id: `val-${it.id}-${Math.floor(daysSince / 180)}`,
            type: 'info',
            icon: 'chart',
            textEs: `${it.name || it.symbol}: valuación manual tiene ${Math.floor(daysSince / 30)} meses`,
            textEn: `${it.name || it.symbol}: manual valuation is ${Math.floor(daysSince / 30)} months old`,
          })
        }
      }

      if (notifValuation && it.rateType === 'variable' && it.rateMin > 0 && it.rateMax > 0) {
        const spread = it.rateMax - it.rateMin
        if (spread > 3) {
          notifs.push({
            id: `rate-${it.id}`,
            type: 'info',
            icon: 'trend',
            textEs: `${it.name || it.symbol}: spread de tasa amplio (${it.rateMin}%-${it.rateMax}%)`,
            textEn: `${it.name || it.symbol}: wide rate spread (${it.rateMin}%-${it.rateMax}%)`,
          })
        }
      }
    })

    const recentDivs = (transactions || []).filter((tx) => {
      if (tx.type !== 'DIVIDEND') return false
      const txDate = new Date(tx.date)
      return (now - txDate) < 7 * 86400000
    })
    if (notifDividend && recentDivs.length > 0) {
      // Un dividendo cobrado en quetzales sumado crudo y formateado con el
      // símbolo de la moneda base se lee como dólares: Q102 aparenta ser $102,
      // casi 8 veces más. Dos casos, y ninguno mezcla monedas:
      //  - Todos los pagos de la semana en UNA sola moneda: se muestra en ESA
      //    moneda, exacto y sin depender de ninguna tasa de cambio (es además
      //    la misma moneda que muestra la fila en el historial).
      //  - Monedas mezcladas: cada pago se convierte a la moneda base antes de
      //    sumar, y el total se etiqueta en base. Sin converter (tasas aún sin
      //    cargar) se cae al monto crudo, el mismo respaldo del resto de la app.
      const base = baseCurrency || 'USD'
      const currencies = new Set(recentDivs.map((tx) => tx.currency || base))
      const single = currencies.size === 1 ? [...currencies][0] : null
      const totalDiv = recentDivs.reduce((s, tx) => {
        let amt = tx.totalAmount || 0
        const cur = tx.currency || base
        if (!single && convert && cur !== base) {
          const c = convert(amt, cur, base)
          if (isFinite(c)) amt = c
        }
        return s + amt
      }, 0)
      const shown = formatCurrency(totalDiv, single || base)
      // FASE ND: el id era la constante `div-recent`, así que UN descarte
      // mataba la categoría entera para siempre: el cupón del próximo semestre
      // nunca volvía a anunciarse. Llavear por la fecha del pago más reciente
      // hace que un pago NUEVO sea un aviso nuevo, y descartar el actual siga
      // descartado mientras no entre dinero nuevo.
      const latestDiv = recentDivs.reduce((m, tx) => (tx.date > m ? tx.date : m), '')
      notifs.push({
        id: `div-recent-${latestDiv}`,
        type: 'positive',
        icon: 'coins',
        textEs: recentDivs.length === 1
          ? `1 dividendo recibido esta semana: ${shown}`
          : `${recentDivs.length} dividendos recibidos esta semana: ${shown}`,
        textEn: recentDivs.length === 1
          ? `1 dividend received this week: ${shown}`
          : `${recentDivs.length} dividends received this week: ${shown}`,
      })
    }

    return notifs.filter((n) => !dismissed.has(n.id)).sort((a, b) => {
      const order = { urgent: 0, warning: 1, positive: 2, info: 3 }
      return (order[a.type] ?? 4) - (order[b.type] ?? 4)
    })
  }, [items, transactions, dismissed, lang, notifMaturity, notifDividend, notifValuation, convert, baseCurrency])

  const dismiss = (id) => {
    const next = new Set([...dismissed, id])
    setDismissed(next)
    localStorage.setItem('chispudo-dismissed-notifs', JSON.stringify([...next]))
  }

  const handleEnablePush = async () => {
    const result = await requestNotificationPermission()
    setPushPermission(result)
    if (result === 'granted') checkAndNotify(items, lang)
  }

  // Con cero activos no hay NADA que notificar: `notifications` se deriva de
  // `items`. Y la guardia de abajo estaba invertida en la práctica, porque
  // `pushPermission` solo se asigna cuando itemCount > 0 (ver el efecto de
  // arriba): sin activos se quedaba en 'default', la guardia no cortaba, y el
  // banner de "activa las alertas de pagos y vencimientos" salía EXACTAMENTE
  // para quien no tiene nada de qué ser avisado. Este return va primero.
  if ((items || []).length === 0) return null

  if (notifications.length === 0 && pushPermission !== 'default') return null

  const typeStyles = {
    // Los cuatro reimplementaban a mano los tokens `--alert-*` que ya existen,
    // y el de warning se quedó con el hex del tema oscuro (1.67:1 sobre blanco).
    urgent: { bg: 'var(--alert-error-bg)', border: 'var(--alert-error-border)', color: 'var(--alert-error-icon)' },
    warning: { bg: 'var(--alert-warn-bg)', border: 'var(--alert-warn-border)', color: 'var(--alert-warn-icon)' },
    positive: { bg: 'var(--alert-success-bg)', border: 'var(--alert-success-border)', color: 'var(--alert-success-icon)' },
    info: { bg: 'var(--alert-info-bg)', border: 'var(--alert-info-border)', color: 'var(--alert-info-icon)' },
  }

  return (
    <div className="space-y-1.5">
      {isNotificationSupported() && pushPermission === 'default' && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg border text-xs"
          style={{ backgroundColor: 'var(--alert-info-bg)', borderColor: 'var(--alert-info-border)', color: 'var(--alert-info-icon)' }}>
          <Bell size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
          <span className="flex-1">{t('Activa notificaciones para alertas de pagos y vencimientos', 'Enable notifications for payment and maturity alerts')}</span>
          <button onClick={handleEnablePush} className="px-2 py-1 rounded text-xs font-medium transition-colors hover:opacity-90"
            style={{ backgroundColor: 'var(--text-primary)', color: 'var(--text-on-primary)' }}>
            {t('Activar', 'Enable')}
          </button>
        </div>
      )}
      {notifications.slice(0, 5).map((n) => {
        const s = typeStyles[n.type] || typeStyles.info
        return (
          <div key={n.id} className="flex items-center gap-2 px-3 py-2 rounded-lg border text-xs"
            style={{ backgroundColor: s.bg, borderColor: s.border, color: s.color }}>
            {n.icon === 'coins' ? <Banknote size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              : n.icon === 'calendar' ? <Calendar size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              : n.icon === 'chart' ? <BarChart2 size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              : <TrendingUp size={15} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />}
            <span className="flex-1">{lang === 'es' ? n.textEs : n.textEn}</span>
            {n.value && <span className="font-medium shrink-0">{formatCurrency(n.value)}</span>}
            <button onClick={() => dismiss(n.id)} aria-label={t('Descartar', 'Dismiss')} className="opacity-60 hover:opacity-100 ml-1 px-1 text-sm leading-none">×</button>
          </div>
        )
      })}
      {/* FASE ND: el corte en 5 era mudo. Un aviso escondido y uno inexistente
          se ven igual desde afuera; con el conteo, al menos se sabe que hay
          más (descartar los de arriba los va revelando). */}
      {notifications.length > 5 && (
        <p className="px-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {t(`+${notifications.length - 5} avisos más: descarta los de arriba para verlos`,
             `+${notifications.length - 5} more notices: dismiss the ones above to see them`)}
        </p>
      )}
    </div>
  )
}

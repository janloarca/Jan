'use client'

import { useEffect, useState } from 'react'
import DetailSheet, { InfoButton } from '@/components/ui/DetailSheet'
import { formatCurrency } from './utils'

function MoverRow({ m, lang, cv, displayCur }) {
  const up = m.dollarChange >= 0
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 py-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
      <span className="text-sm min-w-0 max-w-full" style={{ color: 'var(--text-secondary)' }}>
        {m.label}
        {m.count > 1 && (
          <span className="text-[10px] ml-1" style={{ color: 'var(--text-muted)' }}>
            {' '}{lang === 'es' ? `· ${m.count} cuentas` : `· ${m.count} accounts`}
          </span>
        )}
      </span>
      <span className="text-sm font-mono tabular-nums shrink-0" style={{ color: 'var(--text-primary)' }}>
        <span style={{ color: up ? 'var(--accent-green)' : 'var(--text-negative)' }}>{up ? '▲' : '▼'}</span>
        {' '}{up ? '+' : ''}{formatCurrency(cv(m.dollarChange), displayCur)} ({up ? '+' : ''}{m.impactPct.toFixed(2)}%)
      </span>
    </div>
  )
}

function MoverGroup({ title, rows, empty, lang, cv, displayCur, tone }) {
  return (
    <section className="mt-4">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider mb-1" style={{ color: tone }}>
        {title}
        <span className="ml-1.5 font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>{rows.length}</span>
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm py-2" style={{ color: 'var(--text-muted)' }}>{empty}</p>
      ) : (
        rows.map((m) => <MoverRow key={m.key} m={m} lang={lang} cv={cv} displayCur={displayCur} />)
      )}
    </section>
  )
}

export default function DayMoversSheet({
  open,
  onClose,
  lang,
  dailyChange,
  movers,
  moversTitle,
  staleSessionNote,
  closedSessionLabel,
  cv,
  displayCur,
}) {
  const [infoOpen, setInfoOpen] = useState(false)
  useEffect(() => { if (!open) setInfoOpen(false) }, [open])
  const t = (es, en) => (lang === 'es' ? es : en)
  const isDayPositive = dailyChange ? dailyChange.abs >= 0 : true
  const gainers = movers?.gainers || []
  const losers = movers?.losers || []
  const none = gainers.length === 0 && losers.length === 0

  const closeAll = () => { setInfoOpen(false); onClose() }

  return (
    <>
    <DetailSheet
      open={open}
      onClose={closeAll}
      title={moversTitle || t('Mayores movimientos', 'Biggest movers')}
      titleId="day-movers-title"
      lang={lang}
      size="lg"
      suspended={infoOpen}
      headerRight={(
        <InfoButton
          onClick={() => setInfoOpen(true)}
          expanded={infoOpen}
          label={t('Cómo se leen estos movimientos', 'How to read these moves')}
        />
      )}
    >
      {dailyChange && isFinite(dailyChange.pct) && (
        <div className="mb-1">
          <p className="text-xs mb-0.5" style={{ color: 'var(--text-muted)' }}>
            {closedSessionLabel
              ? t(`Cierre del ${closedSessionLabel}`, `${closedSessionLabel} close`)
              : t('Cambio de hoy', "Today's change")}
          </p>
          <p className="text-xl font-mono tabular-nums font-medium" style={{ color: isDayPositive ? 'var(--accent-green)' : 'var(--text-negative)' }}>
            {isDayPositive ? '▲' : '▼'}{' '}
            {dailyChange.abs >= 0 ? '+' : ''}{formatCurrency(cv(dailyChange.abs), displayCur)}
            {' '}
            <span className="text-base">
              ({dailyChange.pct >= 0 ? '+' : ''}{dailyChange.pct.toFixed(2)}%)
            </span>
          </p>
        </div>
      )}

      {none ? (
        <p className="text-sm mt-4" style={{ color: 'var(--text-muted)' }}>
          {t('No hay movimientos para mostrar en esta sesión.', 'There are no moves to show for this session.')}
        </p>
      ) : (
        <div className="lg:grid lg:grid-cols-2 lg:gap-8">
          <MoverGroup
            title={t('Ganadores', 'Winners')}
            rows={gainers}
            empty={t('Ningún activo subió.', 'No asset went up.')}
            lang={lang}
            cv={cv}
            displayCur={displayCur}
            tone="var(--accent-green)"
          />
          <MoverGroup
            title={t('Perdedores', 'Losers')}
            rows={losers}
            empty={t('Ningún activo bajó.', 'No asset went down.')}
            lang={lang}
            cv={cv}
            displayCur={displayCur}
            tone="var(--text-negative)"
          />
        </div>
      )}

    </DetailSheet>
    <DetailSheet
      open={open && infoOpen}
      onClose={() => setInfoOpen(false)}
      title={t('Cómo leer estos movimientos', 'How to read these moves')}
      titleId="day-movers-info-title"
      lang={lang}
      layer={90}
    >
      <div className="text-sm leading-relaxed space-y-3" style={{ color: 'var(--text-secondary)' }}>
        <p>
          {t(
            'Cada fila es cuánto movió ese activo tu patrimonio en la última sesión, no el % propio de la posición. El % entre paréntesis es ese impacto sobre el total.',
            'Each row is how much that asset moved your net worth in the last session, not the position\'s own %. The % in parentheses is that impact on the total.'
          )}
        </p>
        <p>
          {t(
            'Cuánto se movieron los precios de tus inversiones, más lo que cobraste. El dinero que depositaste o retiraste no cuenta. Con el mercado cerrado es el movimiento del último cierre.',
            'How much the prices of your investments moved, plus anything you collected. Money you deposited or withdrew is not counted. With the market closed it is the move at the last close.'
          )}
        </p>
        {staleSessionNote && <p>{staleSessionNote}</p>}
      </div>
    </DetailSheet>
    </>
  )
}

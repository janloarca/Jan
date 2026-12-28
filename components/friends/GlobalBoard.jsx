'use client'

import { useState, useCallback } from 'react'
import { Globe } from 'lucide-react'
import BusyLabel from '@/components/ui/BusyLabel'
import InlineNotice from '@/components/ui/InlineNotice'
import { Shimmer } from '@/components/dashboard/Skeleton'
import VerifiedBadge from '@/components/friends/VerifiedBadge'
import { avatarColor, pctColor, fmtPct, initialOf, MEDALS } from '@/components/friends/friendsUi'

// El ranking global anónimo.
//
// Antes esta tarjeta decía "Participa para ver el ranking global." cada vez que
// la lista venía vacía, y eso pasaba en CUATRO situaciones distintas: cargando,
// la llamada falló, todavía no participa nadie, y tú no participas. Encima la
// frase era falsa: el servidor devuelve el top participes o no, así que unirte
// nunca fue lo que destrababa la lista.
//
// Ahora cada situación dice lo suyo, y `optedIn` llega del servidor en vez de
// deducirse del ranking (se deducía de `yourRank != null`, que es null si tu
// YTD todavía no existe, así que a quien ya participaba el botón le seguía
// diciendo "Participar").
export default function GlobalBoard({ global, loading, error, lang, t, metric = 'ytd', api, flash, onChanged, onRetry }) {
  const [busy, setBusy] = useState(false)
  const optedIn = !!global?.optedIn
  const top = global?.top || []
  const total = global?.total ?? 0
  // La métrica que el servidor DE VERDAD rankeó, no la que el botón muestra:
  // mientras el fetch de la nueva está en vuelo, la tabla en pantalla sigue
  // siendo la anterior, y rotularla con la nueva la describiría mal por un
  // instante.
  const shown = global?.metric || metric
  const metricLabel = shown === 'mtd' ? t('del mes', 'monthly') : t('del año', 'yearly')

  const toggle = useCallback(async () => {
    setBusy(true)
    try {
      await api({ action: 'global-optin', on: !optedIn })
      await onChanged()
      flash(optedIn ? t('Saliste del ranking global', 'Left the global ranking') : t('Estás en el ranking global', 'You are in the global ranking'), 'success')
    } catch (e) { flash(e.message, 'warn') }
    setBusy(false)
  }, [api, optedIn, onChanged, flash, t])

  return (
    <div className="card" data-usage="friends.global-ranking">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b" style={{ borderColor: 'var(--card-border)' }}>
        <div className="min-w-0">
          <div className="text-sm font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}><Globe size={15} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />{t('Ranking global', 'Global ranking')}</div>
          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {t(`Anónimo: solo un seudónimo y tu % ${metricLabel}.`, `Anonymous: just a pseudonym and your ${metricLabel} %.`)}
          </div>
        </div>
        {/* No mostrar "Participar" mientras no sabemos tu estado real del servidor
            (cargando o con error): a quien ya participa le haría creer que salió. */}
        {global ? (
          <button onClick={toggle} disabled={busy}
            className="shrink-0 px-3 py-1.5 text-xs font-medium rounded-[10px] disabled:opacity-50 border"
            style={optedIn
              ? { borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
              : { borderColor: 'var(--text-primary)', color: 'var(--text-on-primary)', backgroundColor: 'var(--text-primary)' }}>
            <BusyLabel busy={busy} lang={lang}>{optedIn ? t('Salir', 'Leave') : t('Participar', 'Join')}</BusyLabel>
          </button>
        ) : loading ? (
          <Shimmer className="w-16 h-7 rounded-[10px] shrink-0" />
        ) : null}
      </div>

      {error ? (
        <div className="p-3">
          <InlineNotice tone="warn" actionLabel={t('Reintentar', 'Retry')} onAction={onRetry} busy={loading}>
            {typeof error === 'string' ? error : t('No se pudo cargar el ranking global.', 'Could not load the global ranking.')}
          </InlineNotice>
        </div>
      ) : loading && !global ? (
        <div className="divide-y" style={{ borderColor: 'var(--card-border)' }}>
          {/* Filas esqueleto con la MISMA forma que las reales, para que al
              llegar los datos no salte el layout. Usan el `Shimmer` compartido,
              que es el único átomo de carga de la app. */}
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-2.5">
              <Shimmer className="w-6 h-3 shrink-0" />
              <Shimmer className="w-6 h-6 rounded-full shrink-0" />
              <Shimmer className="flex-1 h-3" />
              <Shimmer className="w-12 h-3 shrink-0" />
            </div>
          ))}
        </div>
      ) : top.length === 0 ? (
        <p className="px-4 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>
          {optedIn
            ? t('Ya estás dentro. Todavía nadie más participa: en cuanto entre alguien lo verás acá.',
                'You are in. Nobody else has joined yet: as soon as someone does you will see them here.')
            : t('Todavía no participa nadie. Puedes ser el primero.',
                'Nobody has joined yet. You can be the first.')}
        </p>
      ) : (
        <div className="divide-y" style={{ borderColor: 'var(--card-border)' }}>
          {top.map((r) => {
            const isPodium = r.rank <= 3
            const color = avatarColor(r.pseudonym)
            return (
              <div key={r.rank} className="flex items-center gap-3 px-4 py-2"
                style={r.isYou
                  ? { backgroundColor: 'color-mix(in srgb, var(--accent-blue) 8%, transparent)' }
                  : isPodium ? { backgroundColor: 'color-mix(in srgb, var(--text-primary) 3%, transparent)' } : undefined}>
                <span className="w-6 text-center text-xs font-mono font-medium shrink-0" style={{ color: isPodium ? 'var(--accent-brand-text)' : 'var(--text-secondary)' }}>
                  {r.rank}
                </span>
                <div className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0"
                  style={{ backgroundColor: `color-mix(in srgb, ${color} 20%, transparent)`, color }}>
                  {initialOf(r.pseudonym)}
                </div>
                <span className="flex-1 min-w-0 text-sm truncate flex items-center gap-1" style={{ color: 'var(--text-primary)' }}>
                  <span className="truncate">{r.pseudonym}</span>
                  {r.verified && <VerifiedBadge lang={lang} />}
                  {r.isYou && <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>({t('tú', 'you')})</span>}
                </span>
                <span className="text-sm font-bold font-mono tabular-nums shrink-0" style={{ color: pctColor(r.value) }}>{fmtPct(r.value)}</span>
              </div>
            )
          })}

          {/* Los tres casos que la lista sola no cuenta. */}
          {!optedIn && (
            <div className="px-4 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              {total === 1
                ? t('Hay 1 persona participando y tú no estás.', 'There is 1 person taking part and you are not in.')
                : t(`Hay ${total} personas participando y tú no estás.`, `There are ${total} people taking part and you are not in.`)}
            </div>
          )}
          {optedIn && global?.yourRank == null && (
            <div className="px-4 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              {t(`Ya estás dentro, pero todavía no tenemos tu % ${metricLabel}, así que no apareces en la tabla.`,
                 `You are in, but we do not have your ${metricLabel} % yet, so you are not on the board.`)}
            </div>
          )}
          {optedIn && global?.yourRank != null && global.yourRank > top.length && (
            <div className="px-4 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              {t('Tu posición', 'Your rank')}: #{global.yourRank} {t('de', 'of')} {total}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

'use client'

import { useMemo } from 'react'
import { buildNetWorthComposition, compositionLabel } from '@/lib/netWorthComposition'

export default function NetWorthCompositionCard({ items, lang }) {
  const allocation = useMemo(() => buildNetWorthComposition(items), [items])
  if (allocation.length === 0) return null

  return (
    <section className="card p-5 sm:p-6 h-full flex flex-col" aria-labelledby="networth-composition-title">
      <h2 id="networth-composition-title" className="text-xs uppercase tracking-wider font-medium mb-2.5" style={{ color: 'var(--text-muted)' }}>
        {lang === 'es' ? 'Composición' : 'Composition'}
      </h2>
      <div className="w-full h-2.5 rounded-full overflow-hidden flex gap-[2px] mb-3" style={{ backgroundColor: 'var(--bg-tertiary)' }}>
        {allocation.map((seg) => (
          <div
            key={seg.name}
            className="h-full rounded-full"
            style={{ width: `${Math.max(seg.pct, 0.5)}%`, backgroundColor: seg.color }}
            title={`${compositionLabel(seg, lang)} · ${seg.pct.toFixed(1)}%`}
          />
        ))}
      </div>
      {/* En el teléfono la leyenda sigue en dos columnas. Desde lg la card
          vive al lado del patrimonio, así que una sola columna evita que
          nombre y porcentaje queden separados por un hueco enorme. */}
      <div className="grid grid-cols-2 lg:grid-cols-1 gap-x-5 gap-y-2 lg:gap-y-2.5 lg:mt-1">
        {allocation.map((seg) => (
          <div key={seg.name} className="flex items-center justify-between gap-2 min-w-0">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
              <span className="text-xs leading-tight break-words min-w-0" style={{ color: 'var(--text-muted)' }}>
                {compositionLabel(seg, lang)}
              </span>
            </span>
            <span className="text-xs font-medium font-mono tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>
              {seg.pct.toFixed(0)}%
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

'use client'

import { useState, useCallback } from 'react'
import { ChevronDown } from 'lucide-react'

// El mes leído como un ESTADO DE RESULTADOS.
//
// Reemplaza a las dos cards de desglose (una por lado) más la tarjeta de
// resumen: eran tres superficies dibujando el mismo dinero sin ningún orden
// entre ellas. Acá se lee de arriba abajo como una derivación, que es lo que
// hace que un P&L se entienda sin que nadie lo explique con oraciones:
//
//     INGRESOS                    Q15,000   100%
//     - Compromisos (fijos)        6,200     41%   ↑2%
//     - Discrecional (variable)    3,800     25%   ↓18%
//     = RESULTADO DEL MES          5,000     33%
//
// Las tres columnas de la derecha tienen ANCHO FIJO a propósito: pegadas al
// monto, cada porcentaje terminaba en un píxel distinto por fila y la columna
// se leía dispareja aunque estuviera alineada (la lección de FASE IB2).

// Con la columna común el ancho es el de siempre; sin ella (un mes cuyo ingreso
// no sostiene un denominador, ver lib/financePnl.js) esa pista se quita en vez
// de quedar vacía: son 3rem que el rótulo de la categoría gana.
const COLS = 'minmax(0,1fr) 6rem 2.75rem 3.2rem'
const COLS_NO_PCT = 'minmax(0,1fr) 6.2rem 3.2rem'

function fmtQ(v, lang) {
  const n = Math.round((v || 0) * 100) / 100
  const s = Math.abs(n).toLocaleString(lang === 'es' ? 'es-GT' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  // Paréntesis contables para un negativo: la convención que el reporte
  // impreso de esta misma app ya usa (FASE FK).
  return n < 0 ? `(Q${s})` : `Q${s}`
}

function Pct({ value }) {
  // Sin ingreso no hay denominador, así que no hay columna: un porcentaje sobre
  // cero no es 0%, es una división que no se puede hacer.
  if (value == null || !isFinite(value)) return <span aria-hidden="true" />
  const shown = Math.abs(value) < 10 ? value.toFixed(1) : value.toFixed(0)
  return (
    <span className="text-right text-[11px] font-mono tabular-nums whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
      {shown}%
    </span>
  )
}

function Delta({ pct, comparable, title, goodWhenDown = true }) {
  if (!comparable || pct == null || !isFinite(pct)) return <span aria-hidden="true" />
  const up = pct >= 0
  const good = goodWhenDown ? !up : up
  const flat = Math.abs(pct) < 5
  const color = flat ? 'var(--text-muted)'
    : good ? 'var(--accent-green)' : 'var(--alert-warn-icon)'
  const bg = flat ? 'transparent'
    : good ? 'var(--alert-success-bg)' : 'var(--alert-warn-bg)'
  return (
    <span className="justify-self-end text-right text-[11px] font-mono tabular-nums whitespace-nowrap px-1.5 py-0.5 rounded-full" style={{ color, backgroundColor: bg }} title={title}>
      {up ? '↑' : '↓'}{Math.abs(pct).toFixed(0)}%
    </span>
  )
}

function Row({ row, lang, momTitle, goodWhenDown, cols, showPct }) {
  const label = lang === 'es' ? row.label : row.labelEn
  return (
    <li className="grid items-center gap-x-2 py-[3px] text-[11px]" style={{ gridTemplateColumns: cols }}>
      <span className="flex items-center gap-1.5 min-w-0" style={{ color: 'var(--text-secondary)' }}>
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: row.color }} aria-hidden="true" />
        <span className="min-w-0 whitespace-normal break-words leading-tight">{label}</span>
      </span>
      <span className="text-right font-mono tabular-nums whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>{fmtQ(row.amount, lang)}</span>
      {showPct && <Pct value={row.pctOfIncome} />}
      <Delta pct={row.momPct} comparable={row.comparable} title={momTitle} goodWhenDown={goodWhenDown} />
    </li>
  )
}

function Section({ title, hint, section, lang, momTitle, goodWhenDown = true, openByDefault = true, emptyText, cols, showPct }) {
  const [open, setOpen] = useState(openByDefault)
  const rows = section?.rows || []

  return (
    <div>
      <button
        type="button"
        onClick={() => rows.length > 0 && setOpen((v) => !v)}
        aria-expanded={rows.length > 0 ? open : undefined}
        disabled={rows.length === 0}
        className={`w-full grid items-center gap-x-2 py-1.5 text-left text-[11px] ${rows.length > 0 ? 'cursor-pointer' : 'cursor-default'}`}
        style={{ gridTemplateColumns: cols }}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <span className="text-[10px] font-semibold uppercase tracking-wider truncate" style={{ color: 'var(--text-secondary)' }}>
            {title}
          </span>
          {hint && (
            <span className="hidden sm:inline text-[10px] shrink-0" style={{ color: 'var(--text-muted)' }}>{hint}</span>
          )}
          {rows.length > 0 && (
            <ChevronDown size={11} aria-hidden="true" className="shrink-0 transition-transform"
              style={{ color: 'var(--text-muted)', transform: open ? 'rotate(180deg)' : 'none' }} />
          )}
        </span>
        <span className="text-right text-xs font-semibold font-mono tabular-nums whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
          {fmtQ(section?.total, lang)}
        </span>
        {showPct && <Pct value={section?.pctOfIncome} />}
        <Delta pct={section?.momPct} comparable={section?.comparable} title={momTitle} goodWhenDown={goodWhenDown} />
      </button>

      {rows.length === 0 && emptyText && (
        <p className="text-[11px] pb-1" style={{ color: 'var(--text-muted)' }}>{emptyText}</p>
      )}

      {open && rows.length > 0 && (
        <ul className="pb-1">
          {rows.map((r) => (
            <Row key={r.key} row={r} lang={lang} momTitle={momTitle} goodWhenDown={goodWhenDown} cols={cols} showPct={showPct} />
          ))}
        </ul>
      )}
    </div>
  )
}

export default function PnlStatement({ pnl, lang = 'es', momTitle = null, silentReason = null }) {
  const t = useCallback((es, en) => (lang === 'es' ? es : en), [lang])
  if (!pnl) return null

  const { bottom, committedPct, hasIncome } = pnl
  // Tres estados, no dos: el cero exacto va en tinta normal. Pintarlo de verde
  // afirmaba una ganancia sobre un mes que cerró en nada (ver lib/financePnl.js).
  const bottomColor = bottom.zero ? 'var(--text-primary)'
    : bottom.surplus ? 'var(--accent-green)' : 'var(--text-negative)'
  // `hasIncome` responde "¿existe la columna común?", no "¿entró dinero?": un
  // mes cuyo único ingreso es un rebate de tarjeta tiene ingreso y NO tiene un
  // denominador que sostenga un porcentaje (ver lib/financePnl.js).
  const showPct = hasIncome
  const cols = showPct ? COLS : COLS_NO_PCT
  // El rótulo de la ventana solo se dice si alguna flecha se dibuja: explicar
  // una comparación que no aparece en ninguna parte es ruido.
  const anyDelta = [pnl.income, pnl.fixed, pnl.variable].some((sec) =>
    sec && ((sec.comparable && sec.momPct != null) || (sec.rows || []).some((r) => r.comparable && r.momPct != null)))

  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3 mb-1">
        <h3 className="card-title">{t('Estado del mes', 'Month statement')}</h3>
        {/* Qué es la columna del medio. Cinco palabras en vez de un párrafo. */}
        {hasIncome && (
          <span className="text-[10px] shrink-0" style={{ color: 'var(--text-muted)' }}>
            {t('% = del ingreso', '% = of income')}
          </span>
        )}
      </div>
      {silentReason && anyDelta && (
        <p className="text-[10px] mb-2" style={{ color: 'var(--text-muted)' }}>{silentReason}</p>
      )}

      <div className="divide-y" style={{ borderColor: 'var(--card-border)' }}>
        <Section
          title={t('Ingresos', 'Income')}
          section={pnl.income}
          lang={lang}
          momTitle={momTitle}
          cols={cols}
          showPct={showPct}
          goodWhenDown={false}
          emptyText={t('Sin ingresos registrados este mes', 'No income logged this month')}
        />
        <Section
          title={t('Compromisos', 'Committed')}
          hint={t('fijos', 'fixed')}
          section={pnl.fixed}
          lang={lang}
          momTitle={momTitle}
          cols={cols}
          showPct={showPct}
          emptyText={t('Ningún gasto fijo este mes', 'No fixed costs this month')}
        />
        <Section
          title={t('Discrecional', 'Discretionary')}
          hint={t('variable', 'variable')}
          section={pnl.variable}
          lang={lang}
          momTitle={momTitle}
          cols={cols}
          showPct={showPct}
          emptyText={t('Ningún gasto variable este mes', 'No variable spending this month')}
        />

        <div className="grid items-center gap-x-2 pt-2" style={{ gridTemplateColumns: cols }}>
          <span className="text-[10px] font-semibold uppercase tracking-wider truncate" style={{ color: 'var(--text-secondary)' }}>
            <span className="sm:hidden">{bottom.surplus ? t('Resultado', 'Result') : t('Déficit', 'Deficit')}</span>
            <span className="hidden sm:inline">{bottom.surplus ? t('Resultado del mes', 'Month result') : t('Déficit del mes', 'Month deficit')}</span>
          </span>
          <span className="text-right text-sm font-bold font-mono tabular-nums" style={{ color: bottomColor }}>
            {fmtQ(bottom.amount, lang)}
          </span>
          {showPct && <Pct value={bottom.pctOfIncome} />}
          <span aria-hidden="true" />
        </div>
      </div>

      {/* La cifra más accionable de un P&L de hogar: cuánto del ingreso ya
          estaba comprometido antes de decidir nada. Es un HECHO, no un
          consejo: arriba del 50% un mes flojo no se corrige recortando lo
          discrecional, y eso se lee del número sin que nadie lo diga. */}
      {committedPct != null && isFinite(committedPct) && (
        <p className="mt-3 pt-2 text-[11px] border-t" style={{ color: 'var(--text-muted)', borderColor: 'var(--card-border)' }}>
          <span className="font-mono tabular-nums font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {committedPct.toFixed(0)}%
          </span>{' '}
          {t('de lo que entró ya estaba comprometido.', 'of what came in was already committed.')}
        </p>
      )}
    </div>
  )
}

'use client'

import { formatCurrency, formatDate, getBaseCurrency } from './utils'
import { attributionRefusalText } from '@/lib/ytdAttribution'
import { buildYtdBreakdownView, signOf } from '@/lib/ytdBreakdownView'
import { startKindOf } from '@/lib/ytdAnchor'
import { useState } from 'react'
import DetailSheet from '@/components/ui/DetailSheet'

// El desglose del YTD se abre al tocar el % de YTD en la card del patrimonio.
// Los datos siguen siendo los del motor (`attributeYtd`): nada se recalcula
// acá. `lib/ytdBreakdownView.js` ordena, lista transferencias y comprueba
// que las filas sumen el YTD del encabezado.

const START_SRC_LABEL = {
  api: { es: 'medido', en: 'measured' },
  sheet: { es: 'hoja', en: 'sheet' },
  flat: { es: 'estimado', en: 'estimated' },
  flatprice: { es: 'sin precios: plano', en: 'no prices: flat' },
  new: { es: 'abrió este año', en: 'opened this year' },
  nav: { es: 'NAV broker', en: 'broker NAV' },
  derived: { es: 'despejado', en: 'derived' },
  mixed: { es: 'mixto', en: 'mixed' },
  none: { es: 'sin fuente', en: 'no source' },
  archived: { es: 'del doc archivado', en: 'from the archived doc' },
}

const ANCHOR_SRC_LABEL = {
  daily: { es: 'observado', en: 'observed' },
  ibkr: { es: 'observado (NAV broker)', en: 'observed (broker NAV)' },
  manual: { es: 'transcrito', en: 'transcribed' },
  ibkr_quarterly: { es: 'transcrito (trimestre)', en: 'transcribed (quarter)' },
  backfill: { es: 'estimado', en: 'estimated' },
  reconstruction: { es: 'estimado (reconstrucción)', en: 'estimated (reconstruction)' },
}

const TONE_COLOR = {
  positive: 'var(--accent-green)',
  negative: 'var(--text-negative)',
  neutral: 'var(--text-muted)',
}

function AccountTermsTable({ accounts, anchor, anchorTs, anchorSrc, measuredTs, unmappedStart = 0, unmappedCount = 0, lang, cur }) {
  const L = lang === 'es' ? 'es' : 'en'
  return (
    <div className="mt-2">
      <div className="space-y-2">
        {[...accounts]
          .sort((x, y) => Math.abs((y.end ?? 0) - (y.start ?? 0) - (y.flow ?? 0)) - Math.abs((x.end ?? 0) - (x.start ?? 0) - (x.flow ?? 0)))
          .map((a) => {
            const gain = (a.end ?? 0) - (a.start ?? 0) - (a.flow ?? 0)
            const s = signOf(gain)
            return (
              <div key={a.name} className="pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] leading-tight min-w-0" style={{ color: 'var(--text-secondary)' }}>
                    {a.name}{a.real ? <span style={{ color: 'var(--accent-blue-text)' }}>*</span> : ''}
                    {START_SRC_LABEL[a.src] && (
                      <span className="ml-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        ({START_SRC_LABEL[a.src][L]}{a.srcDate ? ` · ${formatDate(`${a.srcDate}T00:00:00Z`)}` : ''})
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums shrink-0" style={{ color: TONE_COLOR[s.tone] }}>
                    {s.sign}{formatCurrency(Math.abs(s.value), cur)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                  {[
                    { k: 'start', label: lang === 'es' ? 'Arranque' : 'Start', v: a.start ?? 0 },
                    { k: 'end', label: lang === 'es' ? 'Hoy' : 'Now', v: a.end ?? 0 },
                    { k: 'flow', label: lang === 'es' ? 'Movimientos' : 'Flows', v: a.flow ?? 0 },
                  ].map((term) => (
                    <span key={term.k} className="flex items-baseline gap-1">
                      <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{term.label}</span>
                      <span className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--text-secondary)' }}>{formatCurrency(term.v, cur)}</span>
                    </span>
                  ))}
                </div>
              </div>
            )
          })}
      </div>
      <div className="flex items-baseline justify-between gap-2 mt-2 pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {lang === 'es' ? 'Arranque del portafolio' : 'Portfolio year-start'}
          {anchorTs ? <span className="ml-1 text-[10px]">({formatDate(new Date(anchorTs))})</span> : null}
          {ANCHOR_SRC_LABEL[anchorSrc] ? <span className="ml-1 text-[10px]">· {ANCHOR_SRC_LABEL[anchorSrc][L]}</span> : null}
        </span>
        <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--text-secondary)' }}>{formatCurrency(anchor ?? 0, cur)}</span>
      </div>
      {unmappedStart ? (
        <div className="flex items-baseline justify-between gap-2 mt-1">
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {lang === 'es' ? `Arranque sin cuenta (${unmappedCount})` : `Start with no account (${unmappedCount})`}
          </span>
          <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--text-secondary)' }}>{formatCurrency(unmappedStart, cur)}</span>
        </div>
      ) : null}
      {measuredTs && anchorTs && new Date(measuredTs).toISOString().slice(0, 10) !== new Date(anchorTs).toISOString().slice(0, 10) && (
        <p className="text-[10px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
          {lang === 'es'
            ? `Los arranques por cuenta se midieron el ${formatDate(new Date(measuredTs))}, no en la fecha del ancla.`
            : `Per-account starts were measured on ${formatDate(new Date(measuredTs))}, not on the anchor's date.`}
        </p>
      )}
      {accounts.some((a) => a.real) && (
        <p className="text-[10px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
          <span style={{ color: 'var(--accent-blue-text)' }}>*</span>{' '}
          {lang === 'es' ? 'arranque real del broker: nunca se ajusta.' : 'real broker year-start: never adjusted.'}
        </p>
      )}
    </div>
  )
}

export const YTD_BREAKDOWN_ID = 'ytd-breakdown'

export default function YtdBreakdownSection({
  open, onClose, lang,
  ytdChange, returnYTD = null, ytdBreakdown, ytdBreakdownReason, ytdBreakdownDetail, ytdDegradedAccounts,
  ytdStartValue = null, ytdStartTs = null, ytdStartSrc = null, ytdStartLate = 0, ytdCalIgnored = 0,
  ytdStartMissingLate = 0, ytdCalibrated = false,
  cur: curProp = null, convert = null,
}) {
  const L = lang === 'es' ? 'es' : 'en'
  const cur = curProp || getBaseCurrency()
  const cv = (v) => (typeof convert === 'function' ? convert(v) : v)
  const hasBreakdown = !!ytdBreakdown && Array.isArray(ytdBreakdown.groups) && ytdBreakdown.groups.length > 0
  const view = buildYtdBreakdownView({ breakdown: ytdBreakdown, ytdChange, degradedAccounts: ytdDegradedAccounts })
  const [showRefusalDetail, setShowRefusalDetail] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)

  const refusalHeadline = (() => {
    if (!ytdBreakdownReason) return ''
    const raw = attributionRefusalText(ytdBreakdownReason, L)
    const short = raw.replace(/\s*\([^)]*\)\s*$/, '')
    return short.charAt(0).toUpperCase() + short.slice(1)
  })()

  const statusLabel = view.reconciliation.status === 'estimated'
    ? (lang === 'es' ? 'Estimado' : 'Estimated')
    : view.reconciliation.status === 'incomplete'
      ? (lang === 'es' ? 'Datos incompletos' : 'Incomplete data')
      : null

  const ytdPositive = (ytdChange ?? 0) >= 0
  const titleId = `${YTD_BREAKDOWN_ID}-title`

  return (
    <DetailSheet
      open={!!open}
      onClose={onClose}
      title={lang === 'es' ? 'Rendimiento YTD' : 'YTD performance'}
      titleId={titleId}
      lang={lang}
      headerRight={(
        <button
          type="button"
          onClick={() => setInfoOpen((v) => !v)}
          aria-expanded={infoOpen}
          aria-controls={`${YTD_BREAKDOWN_ID}-info`}
          aria-label={lang === 'es' ? 'Cómo se calcula este desglose' : 'How this breakdown is calculated'}
          className="p-2 rounded-lg min-w-[44px] min-h-[44px] flex items-center justify-center"
          style={{ color: 'var(--text-muted)' }}
        >
          <span
            aria-hidden="true"
            className="inline-flex items-center justify-center rounded-full"
            style={{ width: 18, height: 18, fontSize: 11, border: '1px solid var(--border-primary)' }}
          >
            i
          </span>
        </button>
      )}
    >
      <section id={YTD_BREAKDOWN_ID} data-testid="ytd-disclosure">
        {isFinite(ytdChange) && (
          <div className="mb-3">
            <p className="text-xl font-mono tabular-nums font-medium" style={{ color: ytdPositive ? 'var(--accent-green)' : 'var(--text-negative)' }}>
              {ytdPositive ? '▲' : '▼'}{' '}
              {cv(ytdChange) >= 0 ? '+' : ''}{formatCurrency(cv(ytdChange), cur)}
              {returnYTD != null && isFinite(returnYTD) && (
                <span className="text-base">{' '}({returnYTD >= 0 ? '+' : ''}{returnYTD.toFixed(2)}%)</span>
              )}
            </p>
            {statusLabel && (
              <span className="inline-block mt-1.5 text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded"
                style={{ color: 'var(--alert-warn-icon)', backgroundColor: 'var(--alert-warn-bg)', border: '1px solid var(--alert-warn-border)' }}>
                {statusLabel}
              </span>
            )}
          </div>
        )}

        {infoOpen && (
          <div id={`${YTD_BREAKDOWN_ID}-info`} className="mb-4 rounded-lg p-3 text-[12px] leading-relaxed space-y-2" style={{ backgroundColor: 'var(--bg-tertiary)', color: 'var(--text-secondary)' }}>
            <p>
              {lang === 'es'
                ? 'Por cada cuenta: valor de hoy menos valor al inicio del año, restando el dinero que metiste o sacaste. Los depósitos nunca cuentan como ganancia, y el dinero que pasa de una cuenta tuya a otra tampoco. El % es el retorno de esa cuenta. Las cuentas suman el YTD de la tarjeta de patrimonio.'
                : 'Per account: today\'s value minus its year-start value, less any money you moved in or out. Deposits never count as gains, and neither does money moved between your own accounts. The % is that account\'s return. The accounts add up to the YTD on the net worth card.'}
            </p>
            <p>
              {lang === 'es'
                ? 'El rendimiento YTD compara el patrimonio actual con el valor al inicio del año. Se mide con TWR (Time-Weighted Return, igual que IBKR): encadena cada sub-período para que lo que depositas o retiras nunca distorsione tu porcentaje de ganancia.'
                : 'YTD performance compares your current net worth with its value at the start of the year. It uses TWR (Time-Weighted Return, like IBKR): sub-periods are chained so deposits and withdrawals never distort your return percentage.'}
            </p>
            {hasBreakdown && (
              <p>
                {lang === 'es'
                  ? 'Las transferencias entre cuentas propias se netean y no se contabilizan como rendimiento.'
                  : 'Transfers between your own accounts are netted out and never counted as performance.'}
                {view.internal.length > 0 && (
                  <>
                    {' '}
                    {lang === 'es' ? 'Transferencias internas neteadas: ' : 'Netted internal transfers: '}
                    <span className="font-mono tabular-nums">
                      {view.internal.map((t) => `${t.name} ${t.amount >= 0 ? '+' : '−'}${formatCurrency(Math.abs(cv(t.amount)), cur)}`).join(' · ')}
                    </span>
                    {'.'}
                  </>
                )}
              </p>
            )}
            {hasBreakdown && ytdStartValue != null && isFinite(ytdStartValue) && ytdStartValue > 0 && (
              <p>
                {lang === 'es' ? 'Arranque del año (solo activos)' : 'Year start (assets only)'}
                {': '}
                <span className="font-mono tabular-nums">{formatCurrency(cv(ytdStartValue), cur)}</span>
                {ytdStartTs ? ` · ${formatDate(new Date(ytdStartTs))}` : ''}
                {ytdStartSrc && startKindOf(ytdStartSrc) === 'estimated' ? (lang === 'es' ? ' · estimado' : ' · estimated') : ''}
                {ANCHOR_SRC_LABEL[ytdStartSrc] && startKindOf(ytdStartSrc) !== 'estimated' ? ` · ${ANCHOR_SRC_LABEL[ytdStartSrc][L]}` : ''}
                {ytdStartLate > 0.005 ? (lang === 'es'
                  ? ` · incluye ${formatCurrency(cv(ytdStartLate), cur)} de activos que agregaste después con fecha anterior`
                  : ` · includes ${formatCurrency(cv(ytdStartLate), cur)} of assets you added later with an earlier date`) : ''}
                {ytdStartMissingLate > 0 ? (lang === 'es'
                  ? ` · sin incluir ${ytdStartMissingLate} activo${ytdStartMissingLate === 1 ? '' : 's'} agregado${ytdStartMissingLate === 1 ? '' : 's'} después`
                  : ` · excludes ${ytdStartMissingLate} asset${ytdStartMissingLate === 1 ? '' : 's'} added later`) : ''}
                {'. '}
                {lang === 'es'
                  ? 'El valor de tus activos el día que empieza a medirse el YTD. Solo activos: la vivienda y las deudas quedan fuera del rendimiento. «Estimado» significa que ese día no se midió y se reconstruyó con precios históricos.'
                  : 'The value of your assets on the day YTD starts being measured. Assets only: your home and debts stay out of the return. "Estimated" means that day was not measured and was rebuilt from historical prices.'}
              </p>
            )}
            {hasBreakdown && ytdStartValue != null && isFinite(ytdStartValue) && ytdStartValue > 0 && (
              <p>
                {lang === 'es' ? 'Valor inicial del año: ' : 'Year-start value: '}
                <span className="font-mono tabular-nums">{formatCurrency(cv(ytdStartValue), cur)}</span>
                {ytdStartTs ? ` · ${formatDate(new Date(ytdStartTs))}` : ''}
                {ANCHOR_SRC_LABEL[ytdStartSrc] ? ` · ${ANCHOR_SRC_LABEL[ytdStartSrc][L]}` : ''}
                {'.'}
              </p>
            )}
            {hasBreakdown && Array.isArray(ytdDegradedAccounts) && ytdDegradedAccounts.length > 0 && (
              <p>
                {lang === 'es'
                  ? `Arranque de año ESTIMADO en ${ytdDegradedAccounts.join(', ')}: su fila puede no coincidir con su propia gráfica.`
                  : `Year-start is ESTIMATED for ${ytdDegradedAccounts.join(', ')}: their row may not match their own chart.`}
              </p>
            )}
            {hasBreakdown && view.rows.some((g) => g.isUnexplained) && (
              <p>
                {lang === 'es'
                  ? 'Cada cuenta muestra su propio número. Lo que no calza con el total va aparte, sin repartirlo entre las cuentas: viene del valor de arranque estimado de las cuentas sin historial del broker.'
                  : 'Each account shows its own figure. Whatever does not match the total is listed separately rather than spread across accounts: it comes from the estimated year-start of accounts without broker history.'}
              </p>
            )}
            {ytdCalibrated && (
              <p>
                {lang === 'es'
                  ? 'Anclado al % que escribiste de tu broker. La curva intermedia se estima.'
                  : 'Anchored to the % you typed from your broker. The in-between curve is estimated.'}
              </p>
            )}
          </div>
        )}

        {!hasBreakdown && (
          <div>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {refusalHeadline || (lang === 'es' ? 'Todavía no hay desglose' : 'No breakdown yet')}
              {'. '}
              <span style={{ color: 'var(--text-muted)' }}>
                {lang === 'es'
                  ? 'Tu YTD sigue siendo correcto: lo que falta es el reparto entre cuentas.'
                  : 'Your YTD is still correct: what is missing is the split across accounts.'}
              </span>
            </p>
            {ytdBreakdownReason === 'unexplained-too-large' && ytdBreakdownDetail
              && isFinite(ytdBreakdownDetail.unexplained) && isFinite(ytdBreakdownDetail.cap) && (
              <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2">
                {[
                  { k: 'diff', label: lang === 'es' ? 'Diferencia' : 'Off by', value: Math.abs(ytdBreakdownDetail.unexplained) },
                  { k: 'cap', label: lang === 'es' ? 'Tolerancia' : 'Tolerance', value: Math.abs(ytdBreakdownDetail.cap) },
                ].map((s) => (
                  <span key={s.k} className="flex items-baseline gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{s.label}</span>
                    <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-secondary)' }}>{formatCurrency(cv(s.value), cur)}</span>
                  </span>
                ))}
              </div>
            )}
            {ytdBreakdownReason === 'unexplained-too-large' && (
              <p className="text-[11px] mt-2 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {lang === 'es'
                  ? 'Chispu regenera el historial solo, sin que tengas que hacer nada. Si el desglose sigue sin aparecer, el detalle de abajo dice qué cuenta no cuadra.'
                  : 'Chispu regenerates history on its own, with nothing for you to do. If the breakdown still does not appear, the detail below says which account does not add up.'}
              </p>
            )}
            {Array.isArray(ytdBreakdownDetail?.accounts) && ytdBreakdownDetail.accounts.length > 0 && (
              <div className="mt-2">
                <button type="button" onClick={() => setShowRefusalDetail((v) => !v)}
                  aria-expanded={showRefusalDetail}
                  className="text-[11px] underline decoration-dotted underline-offset-2 cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}>
                  {showRefusalDetail
                    ? (lang === 'es' ? 'Ocultar detalle por cuenta' : 'Hide per-account detail')
                    : (lang === 'es' ? 'Ver detalle por cuenta' : 'See per-account detail')}
                </button>
                {showRefusalDetail && (
                  <AccountTermsTable accounts={ytdBreakdownDetail.accounts} anchor={ytdBreakdownDetail.anchor} anchorTs={ytdBreakdownDetail.anchorTs} anchorSrc={ytdBreakdownDetail.anchorSrc} measuredTs={ytdBreakdownDetail.measuredTs} unmappedStart={ytdBreakdownDetail.unmappedStart} unmappedCount={ytdBreakdownDetail.unmappedCount}
                    lang={lang} cur={cur} />
                )}
              </div>
            )}
          </div>
        )}

        {hasBreakdown && (
          <table className="w-full text-sm" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                <th scope="col" className="text-left font-medium pb-1.5">{lang === 'es' ? 'Cuenta' : 'Account'}</th>
                <th scope="col" className="text-right font-medium pb-1.5 pl-3 whitespace-nowrap">{lang === 'es' ? 'Retorno' : 'Return'}</th>
                <th scope="col" className="text-right font-medium pb-1.5 pl-3 whitespace-nowrap">{lang === 'es' ? 'Ganancia / pérdida' : 'Gain / loss'}</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((g) => {
                const gain = signOf(cv(g.gain))
                const ret = g.ret != null && isFinite(g.ret) ? signOf(g.ret) : null
                return (
                  <tr key={g.key} style={{ borderTop: '1px solid var(--glass-border)' }}>
                    <td className="py-2 pr-2 min-w-0" style={{ color: g.isUnexplained ? 'var(--text-muted)' : 'var(--text-secondary)' }}>
                      <span className="block truncate">
                        {g.isUnexplained
                          ? (lang === 'es' ? 'Sin atribuir' : 'Unattributed')
                          : (g.name || (lang === 'es' ? 'Sin institución' : 'No institution'))}
                      </span>
                    </td>
                    <td className="py-2 pl-3 text-right font-mono tabular-nums whitespace-nowrap"
                      style={{ color: ret ? TONE_COLOR[ret.tone] : 'var(--text-muted)' }}>
                      {ret ? `${ret.arrow ? ret.arrow + ' ' : ''}${ret.sign}${Math.abs(ret.value).toFixed(2)}%` : '—'}
                    </td>
                    <td className="py-2 pl-3 text-right font-mono tabular-nums whitespace-nowrap"
                      style={{ color: TONE_COLOR[gain.tone] }}>
                      {gain.sign}{formatCurrency(Math.abs(gain.value), cur)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
            {isFinite(view.reconciliation.target) && (
              <tfoot>
                <tr style={{ borderTop: '1px solid var(--border-primary)' }}>
                  <td className="pt-2.5 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                    {lang === 'es' ? 'Total YTD' : 'YTD total'}
                  </td>
                  <td className="pt-2.5" />
                  <td className="pt-2.5 text-right font-mono tabular-nums text-xs font-medium"
                    style={{ color: TONE_COLOR[signOf(cv(view.reconciliation.target)).tone] }}>
                    {signOf(cv(view.reconciliation.target)).sign}{formatCurrency(Math.abs(cv(view.reconciliation.target)), cur)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        )}

        {hasBreakdown && view.reconciliation.status === 'incomplete' && isFinite(view.reconciliation.target) && (
          <p className="text-[11px] mt-2 leading-relaxed" style={{ color: 'var(--alert-warn-icon)' }}>
            {lang === 'es'
              ? `Las filas suman ${formatCurrency(cv(view.reconciliation.sum), cur)} y el YTD de la tarjeta es ${formatCurrency(cv(view.reconciliation.target), cur)}: el reparto no cuadra y se muestra tal cual.`
              : `The rows add up to ${formatCurrency(cv(view.reconciliation.sum), cur)} while the card's YTD is ${formatCurrency(cv(view.reconciliation.target), cur)}: the split does not reconcile and is shown as is.`}
          </p>
        )}

        {hasBreakdown && ytdCalIgnored > 0 && (
          <p className="text-[11px] mt-2 leading-relaxed" style={{ color: 'var(--alert-warn-icon)' }}>
            {lang === 'es'
              ? `Se está ignorando ${ytdCalIgnored === 1 ? 'una calibración' : `${ytdCalIgnored} calibraciones`} de cuenta: el % que copiaste no cuadra con el valor que tu broker reporta para esa fecha. Vuelve a copiarlo desde tu broker para usarlo.`
              : `Ignoring ${ytdCalIgnored === 1 ? 'one account calibration' : `${ytdCalIgnored} account calibrations`}: the % you copied does not match the value your broker reports for that date. Copy it again from your broker to use it.`}
          </p>
        )}
      </section>
    </DetailSheet>
  )
}

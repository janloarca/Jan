'use client'

import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef, useDeferredValue } from 'react'
import { dayPointLabel, isDateOnlyTs } from '@/lib/dayPointLabel'
import { formatCurrency, formatCompact, formatAxisTick, formatDate, getItemValue, buildIncomeEvents, isExcludedFromNetWorth, findYearStartAnchor, shouldHoldFlat, hasUnreliableAcqDate, SNAPSHOT_SRC_PRIORITY, BROKER_NAV_SOURCES, computeWindowGrowth, isMarketPriced, effectiveAcqTs, accountKeyOfItem } from './utils'
import { buildTxEvents, buildCashFlows, rewindableTradeSymbols, brokerAccountTransactions } from '@/lib/portfolioRewind'
import { niceScale, pctDecimals } from '@/lib/niceAxis'
import { indexBalanceEvents } from '@/lib/historicalValues'
import { isBankLikeItem } from '@/lib/contributions'
import { preferFullPortfolioPerDay } from '@/lib/snapshotSelect'
import { buildNavByDate, composeDailyTotals, divergentDailyDates, contradictedCalibrationDates, selfContradictedCalibrationDates, CLEARED_CALIBRATION_FIELDS, staleBackfillDates, windowDates, navAsOf, brokerConnectedTsOf } from '@/lib/snapshotBackfill'
import { usdFlowEvents } from '@/lib/corruptSnapshots'
import { buildHistoryRequestBody } from '@/lib/historyPayload'
import { snapshotAssetsUSD, assetOnlyFlows } from '@/lib/assetReturns'
import { staticValueAt } from '@/lib/staticOverlay'
import { currentOrLastSession } from '@/lib/marketHours'
import { computeTWRSeries, computeAnchoredReturnSeries, computeAnchoredMWRSeries, filterValueSpikes } from './analytics'
import { authFetch, safeJson } from '@/lib/authFetch'
import { dropLedgerSupersededFlows, ledgerKeyOf, isLedgerFlow } from '@/lib/ledgerFlows'
import { buildReconciledView, reconciledWindowTwr, reconciledShapeItems, timeTickIndices } from '@/lib/ledgerSeries'
import { holdingsAtClose, tailShapeItems, spliceTailShape, lastStoredClose } from '@/lib/ledgerTailHoldings'
import { chartFlowsForHeaderYtd, correctLedgerSnapshots } from '@/lib/ledgerAnchorYtd'
import { computeSeriesTWR, isLedgerTailPending } from '@/lib/twrEngine'
import { flowsForAccountView, flowSettledBy } from '@/lib/internalTransferFlows'
import { calendarDate, calendarMonthStartTs, calendarToday, calendarYear, calendarYearStartTs } from '@/lib/calendarClock'
import ErrorState from '@/components/ui/ErrorState'
import InlineNotice from '@/components/ui/InlineNotice'
import { useEdgeFade } from '@/hooks/useEdgeFade'
import SegmentedTabs from '@/components/ui/SegmentedTabs'
import BusyLabel, { BusyRing } from '@/components/ui/BusyLabel'
import AmountInput from '@/components/ui/AmountInput'
import { parseAmount } from '@/lib/numberParse'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import DetailSheet, { InfoButton } from '@/components/ui/DetailSheet'

function polyline(pts) {
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
}

// "4–16 sep" o "6 feb–19 mar". El día se lee en UTC: un punto a medianoche
// UTC no puede retroceder al día anterior en Guatemala.
function shortFlowAmount(amount, currency) {
  const n = Number(amount) || 0
  const text = formatCurrency(n, currency)
  return Math.abs(n - Math.round(n)) < 0.005 ? text.replace(/([.,]00)$/, '') : text
}

function drawdownRangeLabel(start, end, lang) {
  const part = (point) => {
    if (!point?.date) return null
    const d = point.date instanceof Date ? point.date : new Date(point.date)
    if (Number.isNaN(d.getTime())) return null
    const month = d.toLocaleDateString(lang === 'es' ? 'es' : 'en-US', { month: 'short', timeZone: 'UTC' })
      .replace(/\./g, '')
      .replace(/\bsept\b/i, 'sep')
    return { day: d.getUTCDate(), month }
  }
  const a = part(start)
  const b = part(end)
  if (!a || !b) return ''
  if (a.month === b.month) return `${a.day}–${b.day} ${a.month}`
  return `${a.day} ${a.month}–${b.day} ${b.month}`
}

// Canonical institution key: trim, collapse whitespace, case-fold — so casing or
// stray spaces in user data never split one custodian into two.
function normInst(s) {
  return (s || '').trim().replace(/\s+/g, ' ').toLowerCase()
}

// El NAV paralelo de IBKR se guarda sin `institution`. Ese doc solo describe
// la vista de IBKR. Otra institución no puede usarlo como su propio arranque.
function shownViewIsIbkr(scopedItems) {
  const list = scopedItems || []
  return list.length > 0 && list.every((it) => accountKeyOfItem(it) === 'ibkr')
}

function brokerNavsForShownInst(snapshots, scopedItems, shownInst) {
  if (!shownViewIsIbkr(scopedItems)) return []
  return (snapshots || []).filter((s) => {
    if (!BROKER_NAV_SOURCES.includes(s._source)) return false
    if (!s.institution) return true
    return accountKeyOfItem(s) === 'ibkr' || normInst(s.institution) === shownInst
  })
}

function institutionYearAnchor({ snapshots, scopedItems, shownInst, year, convert, baseCurrency }) {
  const bc = baseCurrency || 'USD'
  const toBase = (usd) => (convert ? convert(usd, 'USD', bc) : usd)
  if (shownViewIsIbkr(scopedItems)) {
    const snap = findYearStartAnchor(brokerNavsForShownInst(snapshots, scopedItems, shownInst), year)
    if (snap?.date) {
      const val = snap._source === 'manual' && snap._rawValue != null && snap._rawCurrency === bc
        ? snap._rawValue
        : toBase(snapshotAssetsUSD(snap))
      if (val > 0) return { ts: new Date(snap.date).getTime(), value: val }
    }
  }
  const keys = new Set((scopedItems || []).map((it) => accountKeyOfItem(it)).filter(Boolean))
  const full = findYearStartAnchor(preferFullPortfolioPerDay(snapshots), year)
  const accounts = full && full._accountsUSD
  if (!full?.date || !accounts || typeof accounts !== 'object') return null
  let sum = 0
  let hit = false
  for (const k of keys) {
    if (accounts[k] != null && Number(accounts[k]) > 0) {
      sum += Number(accounts[k])
      hit = true
    }
  }
  if (!hit && accounts[shownInst] != null && Number(accounts[shownInst]) > 0) {
    sum = Number(accounts[shownInst])
    hit = true
  }
  if (!hit) return null
  return { ts: new Date(full.date).getTime(), value: toBase(sum) }
}

// Con muchas instituciones el scroll horizontal deja de alcanzar para
// encontrar una en particular sin buscar; arriba de este umbral se suma un
// picker con la lista completa. El scroll+fade de siempre no se toca por
// debajo de él.
const INST_OVERFLOW_THRESHOLD = 8

// TWR/MWR ocultas a pedido del usuario (sep 2026): "no las borres solo
// necesito ocultarlas porque aún no están pulidas al 100%". Con esto en
// false, viewMode nunca puede apuntar a 'performance'/'performance-mwr'
// (el único lugar que lo cambia es el onChange de este selector), así que
// toda la mitad de rendimiento del archivo (computeAnchoredReturnSeries,
// computeAnchoredMWRSeries, el branch SVG de isPerf, la leyenda, el chip
// TWR/MWR) queda intacta y simplemente inalcanzable. Reactivar es volver
// esto a true, nada más.
const PERF_TABS_ENABLED = false

// Los helpers de eje redondo viven en lib/niceAxis.js desde FASE KK: la
// pagina compartida dibuja el MISMO eje y una segunda copia divergiria.

function buildGeometry(values, mode, height, width, pad, extraSeries, timestamps) {
  const ch = height - pad.top - pad.bottom
  const cw = width - pad.left - pad.right

  let allVals = values.filter(v => isFinite(v))
  // extraSeries shares the Y scale (the invested-capital line in value mode) —
  // both lines must live on ONE axis or the comparison lies.
  if (extraSeries && extraSeries.length > 0) {
    allVals = [...allVals, ...extraSeries.filter(v => isFinite(v))]
  }
  if (allVals.length === 0) allVals = [0]
  const min = Math.min(...allVals)
  const max = Math.max(...allVals)
  let paddingVal = mode === 'performance' ? 0 : (max - min) * 0.05
  // A genuinely flat series (a fully static portfolio over a few days) can
  // still differ by a few cents or dollars between points — rounding, a
  // slightly different rate snapshot. With no floor the Y-axis auto-zooms to
  // that sliver of a range and draws sub-1%-of-value noise as a dramatic
  // plunge on an otherwise unmoved total — the headline says flat, the line
  // says it crashed (FASE EI). Floor the padding at a fraction of the value
  // LEVEL itself, not just the local max-min, so that reads as the flat line
  // it actually is; a real move bigger than the floor still shows normally.
  if (mode !== 'performance') {
    const level = Math.max(Math.abs(max), Math.abs(min), 1)
    paddingVal = Math.max(paddingVal, level * 0.0075)
  }
  let adjustedMin = mode === 'performance' ? Math.min(min, 0) - Math.abs(min || 1) * 0.1 : min - paddingVal
  let adjustedMax = mode === 'performance' ? Math.max(max, 0) + Math.abs(max || 1) * 0.1 : max + paddingVal

  // Los extremos se llevan al múltiplo redondo más cercano hacia afuera, así que
  // toda marca cae en un número entero de pasos. En modo rendimiento eso además
  // garantiza que el 0% caiga EXACTO sobre una línea de la cuadrícula (0 es
  // múltiplo de cualquier paso), y el 0% ya está adentro del rango por
  // construcción, así que ensanchar no lo puede dejar fuera.
  const tickCount = 5
  const nice = niceScale(adjustedMin, adjustedMax, tickCount)
  if (nice) {
    adjustedMin = nice.min
    adjustedMax = nice.max
  }
  const range = adjustedMax - adjustedMin || 1

  // X positions proportional to TIME when timestamps are supplied — index-based
  // spacing drew sparse early snapshots and dense recent days at equal widths,
  // visually lying about the time axis (a 5-month gap looked like one month).
  const t0 = timestamps?.[0]
  const tN = timestamps?.[timestamps.length - 1]
  const timeScaled = timestamps && timestamps.length === values.length && isFinite(t0) && isFinite(tN) && tN > t0
  const xAt = (i) => timeScaled
    ? pad.left + ((timestamps[i] - t0) / (tN - t0)) * cw
    : pad.left + (i / Math.max(values.length - 1, 1)) * cw

  const points = values.map((v, i) => ({
    x: xAt(i),
    y: pad.top + ch - ((v - adjustedMin) / range) * ch,
    v,
  }))

  const baselineY = mode === 'performance'
    ? pad.top + ch - ((0 - adjustedMin) / range) * ch
    : pad.top + ch

  const tickStep = nice ? nice.step : range / (tickCount - 1)
  const yTicks = nice
    ? Array.from({ length: nice.count }, (_, i) => {
        const val = parseFloat((nice.min + nice.step * i).toPrecision(12))
        return { val, y: pad.top + ch - ((val - adjustedMin) / range) * ch, step: nice.step, nice: true }
      })
    : Array.from({ length: tickCount }, (_, i) => ({
        val: adjustedMin + (range * i) / (tickCount - 1),
        y: pad.top + ch - (i / (tickCount - 1)) * ch,
        step: tickStep,
        nice: false,
      }))

  return { points, baselineY, yTicks, cw, ch, adjustedMin, range }
}

// repairItems / repairSnapshots (FASE JU): "Reparar ahora" escribe los MISMOS
// docs que el backfill automático, así que tiene que mirar los MISMOS datos.
// `items` viene escopado por portafolio/entidad (correcto para la gráfica,
// incorrecto para archivar el patrimonio) y `snapshots` trae además los docs
// sintéticos de calibración, que no existen en Firestore y hacen que fechas sin
// dato real se lean como cubiertas. Sin estos props el comportamiento es el de
// antes.
export default function PortfolioGrowthChart({ items: itemsProp, lots, snapshots, transactions: transactionsProp, lang, convert, baseCurrency, onSaveSnapshot, ibkrSyncSummary = null, onImportBroker = null, repairItems = null, repairSnapshots = null, onMigrateNav = null, dayChange = null, ytdStartTs = null, ytdStartValue = null, ledgerAccounts = null, returnYTD = null, returnMTD = null }) {
  // ⛔ FASE LU (extensión de la superficie congelada D, decisión del usuario,
  // 28 ago 2026): la gráfica mide tus ACTIVOS. La deuda no es una inversión,
  // así que sale del universo entero de esta card: de la línea, de los chips
  // de institución, del % del período y de TWR/MWR. El patrimonio NETO (con
  // deuda) sigue viviendo en la tarjeta de patrimonio y en la Hoja. Los
  // movimientos llegan por assetOnlyFlows: un pago de deuda desde una cuenta
  // es un WITHDRAWAL de esa cuenta (marcador "Salió dinero", y se netea del
  // retorno) y el desembolso de un préstamo es un DEPOSIT en la que lo
  // recibió; los vinculados a la deuda misma no existen acá. La membresía va
  // por FIRMA de contenido y no por la identidad de los props (que se rehacen
  // con cada tick de precios): sin deudas, `transactions` conserva la MISMA
  // identidad y el guard del caché de historial no se invalida jamás.
  // `repairItems` queda CRUDO a propósito: el reparador archiva netWorthUSD
  // (activos − deuda) y necesita conocer la deuda para restarla.
  const debtIdsSig = (itemsProp || []).filter((it) => it?.isDebt && it.id).map((it) => it.id).sort().join('|')
  const debtIds = useMemo(() => new Set(debtIdsSig ? debtIdsSig.split('|') : []), [debtIdsSig])
  const items = useMemo(
    () => (debtIds.size === 0 ? (itemsProp || []) : (itemsProp || []).filter((it) => !it?.isDebt)),
    [itemsProp, debtIds]
  )
  // FASE SK (extensión aprobada de la superficie D: solo QUÉ flujos entran).
  // Los DEPOSIT/WITHDRAWAL que el ledger de una cuenta conciliada reemplaza no
  // entran a ninguna vista. Sin cuentas conciliadas, la MISMA lista.
  const ledgerIdsSig = (itemsProp || []).filter((it) => it?._ledgerAccount && it.id).map((it) => it.id).sort().join('|')
  const ledgerIds = useMemo(() => new Set(ledgerIdsSig ? ledgerIdsSig.split('|') : []), [ledgerIdsSig])
  const transactions = useMemo(
    () => dropLedgerSupersededFlows(assetOnlyFlows(transactionsProp, debtIds), ledgerIds),
    [transactionsProp, debtIds, ledgerIds]
  )
  const [period, setPeriod] = useState('YTD')
  const [returnInfoOpen, setReturnInfoOpen] = useState(false)
  const [hoverIdx, setHoverIdx] = useState(null)
  const chartBoxRef = useRef(null)
  const tipRef = useRef(null)
  const [tipBox, setTipBox] = useState({ w: 0, h: 0, boxW: 0, boxH: 0 })
  const [dataPoints, setDataPoints] = useState([])
  // Cuenta y período de los `dataPoints` que hay ahora. Si no coinciden con la
  // vista elegida, esos puntos son de la serie anterior y no se dibujan.
  const [historyKey, setHistoryKey] = useState(null)
  // Institución a la que pertenecen `dataPoints`. Al cambiar de cuenta el
  // fetch anterior no sirve de forma: un nivel de otro portafolio, aunque
  // después se calibre, le prestaría su pendiente.
  const [shapeFor, setShapeFor] = useState(null)
  // True when the API rebuilt the past from imported transactions (deposits,
  // buys, sells, dividends) rather than holding today's state flat: that series
  // CONTAINS flow effects, so returns must net flows over the whole range and
  // the estimated-prefix rebase/banner no longer apply.
  const [apiTransactional, setApiTransactional] = useState(false)
  const [loading, setLoading] = useState(false)
  const [fetchError, setFetchError] = useState(null)
  const [staticTotal, setStaticTotal] = useState(0)
  const [staticPoints, setStaticPoints] = useState([])
  // FASE FP. Three tabs: 'value' (untouched), 'performance' (the frozen
  // anchored series, labeled TWR, the DEFAULT return view) and
  // 'performance-mwr' (money-weighted sibling). Everything that used to gate
  // on shownMode === 'performance' and means "any return view" gates on
  // isPerf instead; everything gating on shownMode === 'value' is untouched
  // by construction (a third mode can never equal 'value').
  const [viewMode, setViewMode] = useState('value')
  // FASE HG. DOS estados para una sola elección, a propósito.
  //
  // `viewMode` es lo que el usuario acaba de tocar y manda SOLO en el resaltado
  // de las pestañas: cambia en el mismo frame del toque, así que la respuesta
  // se siente inmediata pase lo que pase después.
  //
  // `shownMode` es lo que la gráfica está mostrando de verdad, y va detrás. El
  // cambio de pestaña dispara un recálculo pesado (una pasada Dietz completa
  // sobre toda la serie) que antes corría de forma síncrona y congelaba la
  // interfaz: la pestaña no se marcaba hasta que terminaba, y por eso se sentía
  // trabada. useDeferredValue lo saca del camino crítico y deja que React
  // pinte el resaltado primero.
  //
  // TODO lo que es CONTENIDO (encabezado, chip, caption, geometría, datos) lee
  // shownMode, nunca viewMode. Si leyera viewMode se vería un instante el
  // rótulo "MWR" sobre datos de TWR: un número equivocado bajo una etiqueta
  // equivocada, que es peor que esperar. Así, lo que se ve siempre es
  // coherente consigo mismo; solo llega un momento después.
  const shownMode = useDeferredValue(viewMode)
  const modeSwitching = shownMode !== viewMode
  const isPerf = shownMode === 'performance' || shownMode === 'performance-mwr'
  // Opt-in, not opt-on: a second dashed line that diverges sharply from the
  // value line (money invested vs. what it's worth today) reads as a stray
  // rendering glitch to someone who hasn't been told what it means. Showing
  // it by default put that on every user on every load; the toggle is one tap
  // away for whoever wants the comparison.
  const [showContributions, setShowContributions] = useState(false)
  const [customRange, setCustomRange] = useState({ from: '', to: '' })
  const [showCustomRange, setShowCustomRange] = useState(false)
  const [showSnapshotImport, setShowSnapshotImport] = useState(false)
  const [snapshotRows, setSnapshotRows] = useState([{ date: '', value: '' }])
  const [snapshotSaving, setSnapshotSaving] = useState(false)
  const containerRef = useRef(null)
  const mountedRef = useRef(true)
  const [chartWidth, setChartWidth] = useState(650)
  const [selectedInst, setSelectedInst] = useState('ALL')
  // Misma división que shownMode: la pastilla se marca en el frame del toque,
  // y el contenido (que puede tener que pedir historial y recalcular la serie
  // entera) llega detrás sin bloquear. Cambiar de cuenta era lo OTRO que el
  // usuario reportó como trabado.
  const shownInst = useDeferredValue(selectedInst)
  const instSwitching = shownInst !== selectedInst
  const switching = modeSwitching || instSwitching

  // La FORMA de la serie. Solo cambia cuando el usuario pide otra cosa
  // (otro período, otra cuenta, otra pestaña), nunca con un tick de precios: es
  // la `key` que hace que la línea se REDIBUJE en esos tres casos y se quede
  // quieta en los refrescos de fondo. Redibujar la gráfica entera cada cinco
  // minutos sería más molesto que no animar nada.
  const shapeKey = `${shownMode}|${shownInst}|${period}`

  const periods = ['DAY', '1W', 'MTD', '1M', '3M', 'YTD', '1Y', 'ALL', 'CUSTOM']
  const t = (es, en) => lang === 'es' ? es : en

  // Group holdings by institution so the chart can show a single institution's
  // combined behaviour (e.g. a bond + the cash account it pays into move together).
  // Grouping key is NORMALIZED (trim + collapse spaces + case-fold): "IDC VALORES"
  // and "IDC Valores" are the same custodian, not two pills with a split book —
  // and the lots filter below must agree with the pill on that.
  const institutions = useMemo(() => {
    if (!items || items.length === 0) return []
    const map = {}
    items.forEach((it) => {
      if (isExcludedFromNetWorth(it)) return
      const rawName = it.institution || t('Sin institución', 'No institution')
      const key = normInst(rawName)
      if (!map[key]) map[key] = { key, name: rawName, value: 0, items: [] }
      map[key].value += getItemValue(it)
      map[key].items.push(it)
    })
    return Object.values(map).sort((a, b) => b.value - a.value)
  }, [items, lang])

  // FASE GP: fade the scroll edge only where the row actually hides content —
  // scrollbarWidth:'none' hides the native bar on these rows, so without this
  // the last pill just clips at the phone's edge with no sign there's more.
  // La fila de períodos ya no la necesita: `SegmentedTabs` trae su propio
  // difuminado adentro, así que declararla acá sería medir dos veces la misma
  // fila. El filtro de institución sigue siendo una fila propia.
  const instFade = useEdgeFade([institutions.length])

  // Picker con la lista completa de instituciones, para cuando son demasiadas
  // para encontrar una en el scroll. Mismo recipe de click-outside que el
  // selector de moneda de NetWorthCard.
  const [showInstPicker, setShowInstPicker] = useState(false)
  const instPickerRef = useRef(null)
  useEffect(() => {
    if (!showInstPicker) return
    const onClickOutside = (e) => {
      if (instPickerRef.current && !instPickerRef.current.contains(e.target)) {
        setShowInstPicker(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [showInstPicker])

  const scopedItems = useMemo(() => {
    if (shownInst === 'ALL') return items || []
    const inst = institutions.find((i) => i.key === shownInst)
    return inst ? inst.items : []
  }, [shownInst, items, institutions])

  // Transactions belonging to the selected institution. TWR/MWR/markers must use
  // this scoped list: with the full list, a deposit into Interactive Brokers would
  // count as a cash flow against an IDC-only value series and distort its return.
  // Los ids de TODOS los activos, keyeados por CONTENIDO y no por la identidad
  // de `items`: esa identidad se rehace en cada tick de precio, y meterla a las
  // dependencias de abajo recalcularía el scope (y con él la línea de capital y
  // los marcadores) cada pocos segundos. Es la enfermedad que documentan las
  // FASES DW/DY.
  const allItemIdsSig = (items || []).map((it) => it.id).filter(Boolean).sort().join('|')
  const allItemIds = useMemo(
    () => new Set(allItemIdsSig ? allItemIdsSig.split('|') : []),
    [allItemIdsSig]
  )
  const scopedTransactions = useMemo(() => {
    if (!transactions || shownInst === 'ALL') return transactions
    const scopedIds = new Set(scopedItems.map((it) => it.id).filter(Boolean))
    const scopedSyms = new Set(scopedItems.map((it) => (it.symbol || '').toUpperCase()).filter(Boolean))
    // FASE IT (extensión de la superficie congelada D, confirmada por el
    // usuario; spec actualizada en el mismo commit). Un movimiento que trae un
    // `_linkedItemId` VÁLIDO ya dijo a qué activo pertenece, y si ese activo no
    // está en este scope, el movimiento tampoco. Sin esto caía hasta la regla
    // del símbolo de abajo y se colaba igual cuando el mismo símbolo existe en
    // dos cuentas: un depósito ajeno aparecía como marcador de "Entró dinero" y
    // se restaba como capital nuevo de una cuenta que no lo recibió, así que su
    // gráfica y su fila del desglose (que sí respeta el vínculo) divergían por
    // un monto FIJO. Un vínculo MUERTO (el activo ya no existe) sigue cayendo a
    // la regla del símbolo, igual que antes: ahí el vínculo no dice nada.
    // IBKR deposit/withdrawal flows carry symbol 'CASH', but the cash HOLDING is
    // 'CASH-USD' etc — a plain symbol match drops every flow in the scoped view. If
    // this scope holds a cash/bank position, include the bare-CASH flows too.
    const scopedHasCash = scopedItems.some((it) => /^CASH/i.test(it.symbol || ''))
    // FASE GF: una fila del ledger de IBKR (depósito/retiro con símbolo 'CASH',
    // sin _linkedItemId) pertenece al scope de IBKR por su FUENTE, no por que
    // sobreviva un holding de efectivo. Un depósito gastado completo en
    // acciones no deja ningún item CASH-* vivo, y exigirlo (la regla vieja de
    // scopedHasCash como única puerta) filtraba TODOS los flujos de la vista
    // escopada: cero flujos neteados, así que Valor, TWR y MWR imprimían el
    // MISMO +84.25% (el cambio crudo de valor, depósitos leídos como
    // ganancia) y ningún marcador de "Entró dinero" aparecía. El mismo test
    // por fuente mantiene esas filas FUERA de cualquier scope sin IBKR, donde
    // el heurístico /^CASH/ podía colarlas si una cuenta manual usara un
    // símbolo que empiece con CASH. Un flujo inferido (FASE DQ) tiene la misma
    // semántica de cuenta de broker y viaja por la misma puerta.
    const scopedHasIbkr = scopedItems.some((it) => it._source === 'ibkr')
    // FASE SK: en la vista de una cuenta conciliada, los ÚNICOS depósitos y
    // retiros son los de su ledger (el dinero que de verdad entró y salió de
    // esa cuenta). Un retiro de otra cuenta con el mismo símbolo, o el
    // depósito "de dinero nuevo" de una compra manual, no son de ella.
    const scopedLedgerKey = ledgerKeyOf(scopedItems)
    return transactions.filter((tx) => {
      const sym = (tx.symbol || '').toUpperCase()
      if (scopedLedgerKey) {
        const ty = (tx.type || '').toUpperCase()
        if (ty === 'DEPOSIT' || ty === 'WITHDRAWAL') return isLedgerFlow(tx) && String(tx._ledgerAccount) === scopedLedgerKey
      } else if (isLedgerFlow(tx)) {
        // El ledger de una cuenta conciliada nunca es flujo de otra cuenta.
        return false
      }
      // Un traspaso nombra origen Y destino. Mirar solo el destino dejaba
      // fuera el retiro de la cuenta que envió el dinero.
      if (tx._originItemId && scopedIds.has(tx._originItemId)) return true
      if (tx._destinationItemId && scopedIds.has(tx._destinationItemId)) return true
      if (tx._linkedItemId && scopedIds.has(tx._linkedItemId)) return true
      if (tx._linkedItemId && allItemIds.has(tx._linkedItemId)) return false
      if ((tx._source === 'ibkr' || tx._source === 'inferred_flow') && sym.startsWith('CASH')) return scopedHasIbkr
      return (tx.symbol && scopedSyms.has(sym)) ||
        (scopedHasCash && sym.startsWith('CASH'))
    })
  }, [transactions, scopedItems, shownInst, allItemIds])

  // Patas de traspaso de ESTA cuenta, como depósito o retiro. En "Todas" no
  // se agregan: las dos patas se cancelan y el encabezado del portafolio no
  // las trata como aporte. El TWR compartido solo netea DEPOSIT/WITHDRAWAL.
  const scopedFlowTx = useMemo(() => {
    if (shownInst === 'ALL') return scopedTransactions
    const ids = new Set((scopedItems || []).map((it) => it && it.id).filter(Boolean))
    const legs = flowsForAccountView(transactions || [], items || [], {
      scopedIds: ids,
      convert,
      baseCurrency,
      today: calendarToday(),
    }).filter((tx) => tx && tx._internalTransferLeg)
    if (legs.length === 0) return scopedTransactions
    return [...(scopedTransactions || []), ...legs]
  }, [shownInst, scopedTransactions, scopedItems, transactions, items, convert, baseCurrency])

  // When the manually-added (non-IBKR) assets were first created. Daily snapshots
  // from before this date are broker-only and need the manual-asset overlay; later
  // ones already include them.
  const manualAddedTs = useMemo(() => {
    const ts = (items || [])
      .filter((it) => it._source !== 'ibkr' && it.createdAt)
      .map((it) => new Date(it.createdAt).getTime())
      .filter((t) => isFinite(t))
    return ts.length > 0 ? Math.min(...ts) : 0
  }, [items])

  useEffect(() => {
    if (!containerRef.current) return
    const observer = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect.width
      if (w && w > 100) setChartWidth(Math.round(w))
    })
    observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [])

  const formatTooltipDate = useCallback((date) => {
    if (period === 'DAY') {
      // FASE SA: un snapshot diario (medianoche UTC) es un día, no una hora.
      return dayPointLabel(date.getTime(), lang, { long: true })
    }
    return formatDate(date.toISOString())
  }, [period, lang])

  // Generation token: without it, switching periods fast lets a SLOW response
  // from the previous period resolve last and overwrite the current one — the
  // chart would show YTD data labeled as 1M. mountedRef alone can't catch this
  // (it's true again by the time the stale response lands).
  const fetchGenRef = useRef(0)

  // The 60s price poll rewrites every item's currentPrice, giving scopedItems /
  // scopedTransactions / convert a fresh identity each tick — with them as raw
  // deps, fetchHistory was recreated every minute and its effect re-fired the
  // FULL portfolio-history POST (and reset the 5-min interval). Historical
  // series don't change when live prices tick, so: read the live values through
  // refs, and depend on a price-free signature that only changes on real edits
  // (id/quantity/symbol/acquisitionDate).
  const scopedItemsRef = useRef(scopedItems)
  scopedItemsRef.current = scopedItems
  const scopedTxRef = useRef(scopedTransactions)
  scopedTxRef.current = scopedTransactions
  const convertRef = useRef(convert)
  convertRef.current = convert
  const itemsSig = useMemo(() =>
    (scopedItems || [])
      .map((i) => `${i.id}:${i.quantity}:${i.symbol || ''}:${i.acquisitionDate || ''}:${i.isDebt ? 1 : 0}`)
      .sort()
      .join('|'),
  [scopedItems])
  // FASE GP: same price-free signature as itemsSig, but over ALL items, not
  // just the currently-scoped ones. itemsSig is scoped to shownInst ON
  // PURPOSE (it has to differ per institution, since that IS the network
  // request differentiator) — using it as the cache guard below would clear
  // the whole history cache on every single institution switch, since a
  // different scope always produces a different scoped signature even when
  // nothing was actually edited. This one stays stable across institution
  // switches and only changes on a real add/edit/delete anywhere.
  const allItemsSig = useMemo(() =>
    (items || [])
      .map((i) => `${i.id}:${i.quantity}:${i.symbol || ''}:${i.acquisitionDate || ''}:${i.isDebt ? 1 : 0}`)
      .sort()
      .join('|'),
  [items])

  // FASE GP: cache the server response per (institución, apiPeriod) so
  // switching back and forth between institutions/períodos the user already
  // visited is instant instead of a fresh network round trip every time.
  // Invalidated WHOLESALE, never partially, the instant anything that could
  // change the request body changes — never a stale number surviving a real
  // edit. `allItemsSig` is a price-free content signature (a price tick alone
  // never invalidates it), scoped to ALL items so it doesn't churn on every
  // institution switch the way `itemsSig` does (see comment above); `transactions`/
  // `lots` are the RAW props (not the scoped/derived copies, which get a
  // fresh identity every price tick because they derive from `items`) — a
  // separate Firestore collection each, so their reference is stable except
  // on a real write, exactly the signal this needs. DAY and CUSTOM are never
  // cached: DAY is intraday (stale within minutes, and already has its own
  // anti-staleness generation logic) and CUSTOM's range is too varied to be
  // worth the bookkeeping.
  const historyCacheRef = useRef(new Map())
  const cacheGuardRef = useRef({ allItemsSig: null, transactions: null, lots: null })

  const fetchHistory = useCallback(async () => {
    // Shadow the reactive values with their refs: the body below reads the
    // freshest data without the callback depending on their identity.
    const scopedItems = scopedItemsRef.current
    const scopedTransactions = scopedTxRef.current
    const convert = convertRef.current
    if (!scopedItems || scopedItems.length === 0) return
    if (period === 'CUSTOM' && !customRange.from) return
    if (period === 'CUSTOM' && customRange.to && customRange.from > customRange.to) {
      setFetchError(t('El rango está invertido: "desde" es posterior a "hasta".', 'Range is inverted: "from" is after "to".'))
      return
    }
    const guard = cacheGuardRef.current
    if (guard.allItemsSig !== allItemsSig || guard.transactions !== transactions || guard.lots !== lots) {
      historyCacheRef.current.clear()
      cacheGuardRef.current = { allItemsSig, transactions, lots }
    }
    const reconciledInst = shownInst !== 'ALL' && !!ledgerKeyOf(scopedItems)
    let apiPeriod = period === 'MTD' ? '1M' : period
    if (period === 'CUSTOM' && customRange.from) {
      const fromDate = new Date(customRange.from)
      const toDate = customRange.to ? new Date(customRange.to) : new Date()
      const diffDays = Math.ceil((toDate - fromDate) / 86400000)
      if (diffDays <= 30) apiPeriod = '1M'
      else if (diffDays <= 90) apiPeriod = '3M'
      else if (diffDays <= 180) apiPeriod = '6M'
      else if (diffDays <= 365) apiPeriod = '1Y'
      else apiPeriod = 'ALL'
    }
    // FASE SL. En una cuenta conciliada este fetch NO es el valor de la
    // línea (eso son los NAV del broker). Es la forma diaria de los últimos
    // meses, así que tiene que ser cierre diario: 1A y TODO piden barras
    // semanales, y 1S solo trae una semana. AÑO ya viene en cierres diarios.
    if (reconciledInst && apiPeriod !== 'YTD') apiPeriod = '6M'
    const cacheable = reconciledInst ? period !== 'CUSTOM' : (period !== 'DAY' && period !== 'CUSTOM')
    const cacheKey = reconciledInst ? `${shownInst}|ledger-flat|${apiPeriod}` : `${shownInst}|${period}`
    const cachedData = cacheable ? historyCacheRef.current.get(cacheKey) : undefined
    const gen = ++fetchGenRef.current
    // A cache hit skips the loading flash entirely — that IS the point.
    if (!cachedData) setLoading(true)
    setFetchError(null)
    // A period switch TO DAY must not let the previous period's dataPoints (e.g.
    // months of YTD data) bleed into the DAY splice while this fetch is in
    // flight — chartData's DAY branch maps whatever is in dataPoints without a
    // period check, so a stale point that happens to fall in the last-3-days
    // window would flash on screen until the real intraday response lands.
    // La cuenta conciliada no dibuja esos puntos: los usa de forma, y
    // borrarlos dejaría el tramo reciente sin pendiente hasta que vuelva el fetch.
    if (period === 'DAY' && !reconciledInst) {
      setDataPoints([])
      setHistoryKey(null)
    }
    try {
      // Assets only — the API has no isDebt notion and would sum a debt as a
      // POSITIVE holding. FASE LU: la deuda ya ni siquiera llega acá (sale del
      // universo de la card en el tope del componente), así que tampoco se
      // resta held-flat de los puntos devueltos: la serie ES de activos.
      const chartItems = scopedItems.filter(it => !it.isDebt && !isExcludedFromNetWorth(it))
      const scopedSymbols = new Set(chartItems.map(it => (it.symbol || '').toUpperCase()).filter(Boolean))
      const instFilter = shownInst === 'ALL' ? null : shownInst
      const allLots = (lots || []).filter(l =>
        l.quantity > 0
        && scopedSymbols.has((l.symbol || '').toUpperCase())
        && (!instFilter || normInst(l.institution) === instFilter)
      )
      // Transaction rewind (lib/portfolioRewind): per-symbol BUY/SELL deltas and
      // the account cash-flow ledger, so the API reconstructs the TRUE past
      // (deposits step in, buys move cash into shares) like the broker's own chart,
      // instead of holding today's positions flat backwards.
      const txEventsBySym = buildTxEvents(scopedTransactions)
      // FASE IX. La caja del broker solo lleva movimientos de ESA cuenta, y solo
      // se deshacen los trades cuyas acciones el server también rebobina. Sin lo
      // primero, cada depósito de apertura de una cuenta MANUAL se deshace dos
      // veces (en su propio ítem y otra vez acá) y el efectivo del broker en el
      // pasado se hunde por la suma de todos ellos; sin lo segundo, la venta de
      // una posición que hoy ya no existe le resta sus ingresos sin devolver las
      // acciones que los produjeron. Las dos formas hacen que el portafolio
      // reconstruido pueda terminar en NEGATIVO, que es lo que dibujaba la vista
      // "Todas" arrancando en -$6.3K. Ver lib/portfolioRewind.js.
      const brokerItemsInScope = chartItems.filter((it) => it?._source === 'ibkr')
      const brokerTx = brokerAccountTransactions(scopedTransactions, brokerItemsInScope)
      // ⛔ FASE MZ. Cuál ítem ES la caja del broker se resuelve ANTES de armar
      // sus flujos, porque buildCashFlows necesita saberlo: un gasto pagado
      // DESDE esta misma caja sí la movió y tiene que deshacerse, mientras que
      // uno pagado desde otra cuenta no. Sin pasarle el id, el guard de FASE MY
      // saltaba los dos, y como abajo la caja recibe accountCashFlows EN VEZ de
      // perItemCashFlows (los ítems 'ibkr' quedan fuera de ese mapa), ese gasto
      // no lo recogía nadie: desaparecía del pasado de la caja.
      // Prefer the CASH-{ccy} holding; fall back to any single IBKR bank-type item so
      // the flows still rebuild the cash line when the symbol isn't exactly CASH-*.
      const cashCandidate = chartItems.find((it) => it._source === 'ibkr' && /^CASH-/i.test(it.symbol || ''))
        || chartItems.find((it) => it._source === 'ibkr' && /bank|cash/i.test(it.type || ''))
      const accountCashFlows = buildCashFlows(brokerTx,
        (amt, cur2) => convert ? convert(amt, cur2, 'USD') : amt,
        {
          rewindableSymbols: rewindableTradeSymbols(chartItems, txEventsBySym),
          cashAccountId: cashCandidate?.id,
        })
      // The whole account ledger attaches to ONE cash item (the broker's cash line).
      // Only rewind cash when there's a REAL external flow (deposit/withdrawal): with
      // hold-flat stocks, rewinding by BUY/SELL double-counts and wrecks the baseline.
      const hasExternalFlow = brokerTx.some((t) => /^(DEPOSIT|WITHDRAWAL)$/i.test(t.type || ''))
      const cashItem = (accountCashFlows.length > 0 && hasExternalFlow) ? cashCandidate : null
      // Manual bank-like items (bonds, cash accounts, alternatives — anything
      // with no market price series) don't ride the IBKR cash line above. A
      // later "aporte" (EditAccountModal's contribution flow) just bumps the
      // balance directly with no dated event the static reconstruction could
      // otherwise see, so the whole balance showed flat since the item's
      // original acquisitionDate instead of stepping up on the contribution's
      // real date. Rewind each such item by its OWN linked DEPOSIT/WITHDRAWAL/
      // DIVIDEND transactions — same mechanism as the IBKR cash line, just
      // scoped per item instead of to one designated account.
      //
      // A DIVIDEND is special: it's linked to the SOURCE asset (a bond paying
      // interest) for bookkeeping, but the source's own value never changes —
      // only the destination it was routed to does. Naively attributing it to
      // the linked item subtracted the payout from the bond's own past value
      // instead of crediting it to the account it actually landed in (real
      // bug: a $6,000 bond with a $240 payout showed $5,760, flat, forever —
      // the payout never reached the destination's reconstruction either).
      // Mirrors the redirect lib/historicalValues.js already does for the
      // spreadsheet: reinvested (or destination-less) dividends stay with the
      // source; everything else moves to incomeDestination.
      // ONE indexer for "which transaction moves which item's balance", shared
      // with the spreadsheet (lib/historicalValues.js) and with the YTD baseline
      // (useDashboardData's fetchJan1). This block used to re-implement it, and
      // the copies drifted: this one only fed BANK-like items, so a bond's own
      // opening deposit never rewound it and the chart held it flat across the
      // whole year — the value line read +0.00% while the net-worth card, using
      // the other copy, read +4% on the very same holdings (FASE EA).
      const { balanceEventsById } = indexBalanceEvents(scopedTransactions, chartItems, convert, 'USD')
      const perItemCashFlows = {}
      chartItems.forEach((it) => {
        if (it._source === 'ibkr') return
        const flows = balanceEventsById[it.id]
        if (flows && flows.length > 0) perItemCashFlows[it.id] = flows
      })
      // FASE GP: a cache hit skips the network round trip entirely — see the
      // block comment above fetchHistory for what makes this safe to reuse.
      let data = cachedData
      if (!data) {
        const payloadItems = chartItems.map((it) => {
          // The API sums values assuming USD — convert original-currency prices first
          const cur = it._originalCurrency || it.currency || 'USD'
          const toUSD = (p) => convert ? convert(p || 0, cur, 'USD') : (p || 0)
          return {
            id: it.id,
            symbol: it.symbol, type: it.type, quantity: it.quantity,
            currentPrice: toUSD(it._originalPrice ?? it.currentPrice),
            purchasePrice: toUSD(it._originalPurchasePrice ?? it.purchasePrice),
            currency: 'USD',
            acquisitionDate: it.acquisitionDate,
            _holdFlat: shouldHoldFlat(it, scopedTransactions, lots),
            // FASE HL: ver hasUnreliableAcqDate (utils.js). Sin esto, una
            // posición de broker desaparecía del pasado reconstruido.
            _dateUnreliable: hasUnreliableAcqDate(it),
            txEvents: txEventsBySym[(it.symbol || '').toUpperCase()] || undefined,
            // _flowIsAccountLevel: only the broker's real reconciled cash line
            // promotes the response to "transactional" server-side — see the
            // comment next to usedTransactional in the API route.
            ...(cashItem && it.id === cashItem.id ? { cashFlows: accountCashFlows, _flowIsAccountLevel: true } : {}),
            // _flowClampZero: an opening deposit can exceed the asset it funded
            // (it carries the entry fee), so rewinding past it lands on a negative
            // that means "did not exist yet", not "was worth less than nothing".
            ...(perItemCashFlows[it.id] ? { cashFlows: perItemCashFlows[it.id], _flowClampZero: true } : {}),
          }
        })
        // FASE SL2. Cuenta conciliada: el fetch es solo la FORMA (cantidad de
        // hoy × cierre). Los lotes de esa cuenta incluyen los manuales que la
        // conciliación cerró en el fin del estado de cuenta más el lote nuevo
        // fechado en la compra original; rebobinar con los dos duplicaba las
        // acciones hasta ese día (el pico fantasma de 1S/MES/AÑO).
        const res = await authFetch('/api/prices/portfolio-history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(reconciledInst
            ? { items: reconciledShapeItems(payloadItems), period: apiPeriod }
            : {
              items: payloadItems,
              lots: allLots.length > 0 ? allLots.map(l => ({
                symbol: l.symbol, quantity: l.quantity,
                acquisitionDate: l.acquisitionDate,
                closedDate: l.closedDate || null,
                costBasis: l.costBasis,
              })) : undefined,
              income: buildIncomeEvents(scopedTransactions, chartItems, convert, 'USD'),
              period: apiPeriod,
            }),
        })
        if (res.ok) {
          data = await safeJson(res)
          if (cacheable) historyCacheRef.current.set(cacheKey, data)
        } else if (mountedRef.current && gen === fetchGenRef.current) {
          // FASE HJ. Un error del server (500, o el 504 del límite de duración
          // de Vercel con la petición pesada de "Todas") se tragaba en
          // silencio: la gráfica seguía sin dataPoints NI staticPoints, con el
          // overlay de activos manuales apagado y los NAV de broker dibujados
          // pelados como si fueran el portafolio entero. Ahora se reporta.
          setFetchError(t('Error cargando historial', 'Failed to load history'))
        }
      }
      if (data) {
        if (!mountedRef.current || gen !== fetchGenRef.current) return
        let pts = data.dataPoints || []
        if (baseCurrency !== 'USD' && convert) {
          pts = pts.map(dp => ({ ...dp, total: convert(dp.total, 'USD', baseCurrency) }))
        }
        // Cuenta conciliada: estos puntos son la FORMA de varios meses, no la
        // ventana que se está viendo. Recortarlos a AÑO/MES/HOY dejaría las
        // anclas de alrededor sin pendiente.
        if (!reconciledInst && period === 'CUSTOM' && customRange.from) {
          const fromTs = new Date(customRange.from).getTime()
          const toTs = customRange.to ? new Date(customRange.to + 'T23:59:59').getTime() : Date.now()
          pts = pts.filter(dp => dp.ts >= fromTs && dp.ts <= toTs)
        }
        if (!reconciledInst && period === 'YTD') {
          const yearStart = calendarYearStartTs()
          pts = pts.filter((dp) => dp.ts >= yearStart)
        }
        if (!reconciledInst && period === 'MTD') {
          const monthStart = calendarMonthStartTs()
          pts = pts.filter((dp) => dp.ts >= monthStart)
        }
        if (!reconciledInst && period === 'DAY' && pts.length > 0) {
          // Ventana de la sesión regular de NYSE (9:30am-4pm ET, resuelto por
          // hora del Este vía Intl), anclada en AHORA y no en la fecha del
          // último punto: con datos ralos (broker EOD-only) la última fila
          // puede ser de ayer, y anclar ahí dejaba la ventana un día atrás.
          const { open, close } = currentOrLastSession(Date.now())
          pts = pts.filter(dp => dp.ts >= open && dp.ts <= close)
        }
        // 24 dic 2026. Tramo vivo con las cantidades del último cierre guardado
        // del broker (lib/ledgerTailHoldings.js), igual que el desglose del YTD.
        // Si los lotes no permiten reconstruirlas, o no cambiaron, se queda la
        // forma de siempre (cantidad de hoy × cierre).
        if (reconciledInst && pts.length > 0) {
          try {
            const acctKey = ledgerKeyOf(scopedItems)
            const closeDate = lastStoredClose(acctKey && ledgerAccounts ? ledgerAccounts[acctKey]?.nav : null, calendarToday())
            const held = closeDate ? holdingsAtClose({ items, lots, accountKey: acctKey, closeDate, periodEnd: (acctKey && ledgerAccounts ? ledgerAccounts[acctKey]?.periodEnd : null) || null }) : null
            const tailItems = held && held.changed ? tailShapeItems(reconciledShapeItems(chartItems.map((it) => {
              const cur = it._originalCurrency || it.currency || 'USD'
              const toUSD = (p) => convert ? convert(p || 0, cur, 'USD') : (p || 0)
              return {
                id: it.id, symbol: it.symbol, type: it.type, quantity: it.quantity,
                currentPrice: toUSD(it._originalPrice ?? it.currentPrice),
                purchasePrice: toUSD(it._originalPurchasePrice ?? it.purchasePrice),
                currency: 'USD', acquisitionDate: it.acquisitionDate,
              }
            })), held) : null
            if (tailItems) {
              const res2 = await authFetch('/api/prices/portfolio-history', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items: tailItems, period: '6M' }),
              })
              if (res2.ok) {
                const data2 = await safeJson(res2)
                if (!mountedRef.current || gen !== fetchGenRef.current) return
                let tail = (data2?.dataPoints || []).map((dp) => ({ d: new Date(dp.ts).toISOString().slice(0, 10), v: Number(dp.total), ts: dp.ts }))
                if (baseCurrency !== 'USD' && convert) tail = tail.map((p) => ({ ...p, v: convert(p.v, 'USD', baseCurrency) }))
                const todayShape = pts.map((dp) => ({ d: new Date(dp.ts).toISOString().slice(0, 10), v: Number(dp.total), ts: dp.ts }))
                const spliced = spliceTailShape(todayShape, tail.filter((p) => p.v > 0), closeDate)
                pts = spliced.map((p) => ({ ts: p.ts, total: p.v }))
              }
            }
          } catch (e) { /* se queda la forma de siempre */ }
        }
        setDataPoints(pts)
        setHistoryKey(`${shownInst}|${period}`)
        if (reconciledInst) setShapeFor(shownInst)
        setApiTransactional(!!data.transactional)
        setStaticTotal(data.staticTotal != null
          ? (baseCurrency !== 'USD' && convert ? convert(data.staticTotal, 'USD', baseCurrency) : data.staticTotal)
          : 0)
        let sp = data.staticPoints || []
        if (baseCurrency !== 'USD' && convert) sp = sp.map(p => ({ ts: p.ts, value: convert(p.value, 'USD', baseCurrency) }))
        setStaticPoints(sp)
      }
    } catch (err) {
      if (!mountedRef.current || gen !== fetchGenRef.current) return
      console.error('Failed to fetch portfolio history:', err)
      setFetchError(t('Error cargando historial', 'Failed to load history'))
    }
    if (mountedRef.current && gen === fetchGenRef.current) setLoading(false)
    // itemsSig (not scopedItems) + transactions (raw prop, only changes on real
    // writes) — price ticks no longer recreate this callback. convert is read
    // via ref; a rates refresh alone doesn't warrant re-downloading history
    // (the 5-min interval picks it up).
  }, [itemsSig, transactions, lots, period, baseCurrency, customRange, shownInst])

  useEffect(() => {
    mountedRef.current = true
    fetchHistory()
    // 5 min, not 1 — each poll re-downloads the FULL history for every symbol
    // (Yahoo+CoinGecko fan-out server-side) and daily NAV barely moves minute to
    // minute. 60s polling burned quota and flirted with the route's rate limit.
    const interval = setInterval(fetchHistory, 300000)
    return () => { mountedRef.current = false; clearInterval(interval) }
  }, [fetchHistory])

  const currentTotal = useMemo(() => {
    if (!scopedItems) return 0
    // Match the snapshot/net-worth baseline: excluded receivables don't count
    // (the daily snapshot writer drops them too) — otherwise the live "today"
    // point steps above the snapshot series.
    return scopedItems
      .filter((it) => !isExcludedFromNetWorth(it))
      .reduce((s, it) => s + getItemValue(it), 0)
  }, [scopedItems])

  // FASE SK + SL. Una cuenta conciliada (settings.ledgerAccounts) no se
  // dibuja con los snapshots diarios: esos docs traen los aportes manuales
  // duplicados. Todos los rangos salen de los NAV del broker, con la forma
  // de los cierres diarios solo en el tramo reciente y calibrada a las anclas
  // (lib/ledgerSeries.js). "Todas" y una cuenta sin conciliar no entran aquí.
  const scopedLedgerKey = shownInst === 'ALL' ? null : ledgerKeyOf(scopedItems)
  const ledgerAccount = scopedLedgerKey && ledgerAccounts && ledgerAccounts[scopedLedgerKey]
    && Array.isArray(ledgerAccounts[scopedLedgerKey].nav) && ledgerAccounts[scopedLedgerKey].nav.length > 0
    ? ledgerAccounts[scopedLedgerKey]
    : null
  const ledgerPack = useMemo(() => {
    if (!ledgerAccount) return null
    const bc = baseCurrency || 'USD'
    const toBase = (usd) => (convert ? convert(usd, 'USD', bc) : usd)
    const nav = ledgerAccount.nav
      .filter((p) => p && p.d && Number(p.v) > 0)
      .map((p) => ({ d: p.d, v: toBase(Number(p.v)), r: p.r, ...(p.f === 'd' ? { f: 'd' } : {}) }))
    const flows = (transactions || [])
      .filter((tx) => isLedgerFlow(tx) && String(tx._ledgerAccount) === scopedLedgerKey && tx.date && flowSettledBy(tx, { today: calendarToday() }))
      .map((tx) => {
        const raw = Math.abs(Number(tx.totalAmount ?? tx.amount ?? 0)) || 0
        const amount = convert ? convert(raw, tx.currency || 'USD', bc) : raw
        return { date: String(tx.date).slice(0, 10), amount: (tx.type || '').toUpperCase() === 'WITHDRAWAL' ? -amount : amount }
      })
    // Traspaso hacia o desde esta cuenta conciliada que el ledger no trajo
    // como depósito/retiro: la pata igual movió el NAV y tiene que netearse.
    const ledgerIds = new Set((scopedItems || []).map((it) => it && it.id).filter(Boolean))
    for (const leg of flowsForAccountView(transactions || [], items || [], {
      scopedIds: ledgerIds, convert, baseCurrency: bc, today: calendarToday(),
    })) {
      if (!leg || !leg._internalTransferLeg || !leg.date) continue
      const raw = Math.abs(Number(leg.totalAmount ?? 0)) || 0
      const amount = convert ? convert(raw, leg.currency || 'USD', bc) : raw
      flows.push({
        date: String(leg.date).slice(0, 10),
        amount: leg.type === 'WITHDRAWAL' ? -amount : amount,
      })
    }
    // Solo la forma de ESTA cuenta. dataPoints de otra institución, o de
    // antes de que el fetch de 6M vuelva, no se usan: sin forma, el tramo
    // se reparte lineal entre anclas y el nivel sigue siendo el NAV.
    const daily = shapeFor === shownInst
      ? (dataPoints || []).map((dp) => ({
        d: new Date(dp.ts).toISOString().slice(0, 10),
        v: Number(dp.total),
      })).filter((p) => p.d && p.v > 0)
      : []
    // FASE SN. Este `today` es el día del usuario (medianoche local, desde el 31 dic 2026; antes era el
    // día UTC). 1S/1M/3M/1A no miden desde aquí; adentro,
    // el inicio es el último cierre de `nav`. El primer punto de la serie ES
    // ese inicio, y el encabezado ("desde …") lee su fecha: los dos coinciden
    // y en ese punto el cambio desde el arranque es +$0.00.
    const today = calendarToday()
    const view = buildReconciledView({
      nav, flows, daily, period, today, custom: customRange,
      endValue: currentTotal > 0 ? currentTotal : null,
      // FASE SN-b. El valor vivo de antes de la apertura es el cierre de la
      // sesión anterior de NY: E sale de aquí si el archivo no lo trae.
      now: Date.now(),
    })
    if (!view) return null
    const chartPoints = view.points.map((p) => {
      // Mediodía UTC, no medianoche: en Guatemala (UTC-6) la medianoche UTC
      // del 12 nov es todavía el 11, y un formateador en hora local imprimía
      // el día hábil anterior. El día calendario sigue siendo p.d.
      const ts = Date.parse(`${p.d}T12:00:00Z`)
      return { ts, date: new Date(ts), value: p.v, src: 'ledger', transactional: true }
    })
    return chartPoints.length > 0 ? { ...view, chartPoints } : null
  }, [ledgerAccount, transactions, scopedLedgerKey, scopedItems, items, convert, baseCurrency, shapeFor, shownInst, dataPoints, period, customRange, currentTotal])
  const ledgerPoints = ledgerPack?.chartPoints || null
  const ledgerMode = !!ledgerPoints

  const snapshotData = useMemo(() => {
    if (ledgerPoints) return ledgerPoints
    if (!snapshots || snapshots.length === 0) return []
    // Whole-portfolio NAV snapshots can't be split per account. When viewing a
    // single manual (non-IBKR) institution they would draw the entire portfolio's
    // curve and then crash to the scoped value at the end — so fall back to the
    // (correctly scoped) API series. IBKR-backed views keep using snapshots.
    if (shownInst !== 'ALL' && scopedItems.length > 0 && scopedItems.every(it => it._source !== 'ibkr')) return []
    // FASE FU. Con los docs paralelos de NAV (`fecha~nav~ibkr`) una fecha puede
    // traer la observación de portafolio COMPLETO y el NAV de UNA cuenta. La
    // vista "Todas" mide el portafolio entero: un día con ambos usa la
    // observación completa (idéntico a antes de que los docs paralelos
    // existieran); un día solo-broker se queda y el overlay lo completa, como
    // siempre. La vista escopada hace lo contrario más abajo (solo
    // BROKER_NAV_SOURCES), donde los docs paralelos son exactamente el NAV
    // real denso que antes se descartaba al importar.
    const sourceSnaps = shownInst === 'ALL'
      ? correctLedgerSnapshots(preferFullPortfolioPerDay(snapshots), ledgerAccounts)
      : snapshots
    const now = Date.now()
    const bc = baseCurrency || 'USD'
    const convertVal = (s) => {
      if (s._source === 'manual' && s._rawValue != null && s._rawCurrency === bc) return s._rawValue
      // FASE LU: el valor SOLO-ACTIVOS del doc. En docs sin noción de deuda
      // (NAV de broker, eras sin deuda) es la lectura de siempre.
      return convert ? convert(snapshotAssetsUSD(s), 'USD', bc) : snapshotAssetsUSD(s)
    }

    if (period === 'DAY') {
      // Ventana de la sesión regular de NYSE resuelta (hoy, o la última ya
      // COMPLETA si cae fin de semana o el mercado aún no abrió). El
      // lookback hacia atrás de `open` (y no de `now`) es para encontrar un
      // snapshot ancla cuando solo hay NAV de cierre de broker y un fin de
      // semana o feriado interrumpe la escritura diaria; el techo en
      // `close`, aplicado al resultado FINAL, es lo que impide que un
      // snapshot o el punto en vivo de "ahora" se salgan de la sesión que
      // se está dibujando — incluido el caso "hoy es sábado": el punto en
      // vivo cae después del `close` de la sesión del viernes y se
      // descarta solo, sin necesitar una condición aparte para el fin de
      // semana.
      const { open, close } = currentOrLastSession(now)
      const lookback = open - 3 * 86400000
      const recentSnaps = [...sourceSnaps]
        .filter(s => s.date && new Date(s.date).getTime() >= lookback
          && (shownInst === 'ALL' ? !s._calibrated : BROKER_NAV_SOURCES.includes(s._source)))
        .sort((a, b) => new Date(a.date) - new Date(b.date))
        .map(s => ({ ts: new Date(s.date).getTime(), date: new Date(s.date), value: convertVal(s), src: s._source || null, transactional: !!s._transactional }))
        .filter(p => p.value > 0)
      if (currentTotal > 0) {
        // The live "now" point is real current NAV, not an estimate — tag it as
        // a real source so flowAware (below) treats a same-day IBKR deposit the
        // same way every other period does: netted out of the return, not read
        // as market gain (the +1.98% vs +10.99% TWR bug this file documents).
        recentSnaps.push({ ts: Date.now(), date: new Date(), value: currentTotal, src: 'daily' })
      }
      // Keep only the LATEST snapshot at/before the session open as the anchor
      // (yesterday's close). The wider lookback exists to find it across
      // weekends; older docs must not become the "start of today".
      // Today's own doc (00:00 UTC of the session day) already holds live data: the
      // baseline must come from a strictly EARLIER day.
      const sessionDayStart = Math.floor(open / 86400000) * 86400000
      let anchorIdx = -1
      recentSnaps.forEach((p, i) => { if (p.ts < sessionDayStart) anchorIdx = i })
      const trimmed = anchorIdx > 0 ? recentSnaps.slice(anchorIdx) : recentSnaps
      return trimmed.filter(p => p.ts <= close)
    }

    const periodDays = { '1W': 7, MTD: null, '1M': 30, '3M': 90, '6M': 180, YTD: null, '1Y': 365, ALL: null, CUSTOM: null }
    let cutoff, ceiling

    if (period === 'CUSTOM' && customRange.from) {
      cutoff = new Date(customRange.from).getTime()
      ceiling = customRange.to ? new Date(customRange.to + 'T23:59:59').getTime() : now
    } else if (period === 'YTD') cutoff = calendarYearStartTs()
    else if (period === 'MTD') cutoff = calendarMonthStartTs()
    else if (period === 'ALL') cutoff = 0
    else cutoff = now - (periodDays[period] || 365) * 86400000

    let pts = [...sourceSnaps]
      .filter((s) => {
        if (!s.date) return false
        // A calibration anchor (chartSnapshots in useDashboardData) is always a
        // WHOLE-PORTFOLIO value, solved from one account's % but combined with
        // every other account's current held-flat share. Scoped to "Todas" that
        // is exactly right; scoped to one institution it is a portfolio total
        // masquerading as that institution's own value — an "Interactive
        // Brokers" view once showed a lone $16K spike from a 1M calibration
        // because VITALI's $6,000 (a different institution entirely) rode
        // along inside the same anchor. Real per-broker NAV (`ibkr`,
        // `ibkr_quarterly`) carries no such ambiguity — it IS that account's
        // value by construction.
        //
        // The SAME ambiguity applies to the daily/manual/backfill docs the
        // whole-portfolio snapshot effect writes once a day — they are not
        // flagged _calibrated but they are exactly as whole-portfolio. Left
        // unfiltered, a day with no real IBKR NAV sync (or any day before one
        // ever ran) let that day's full-portfolio total plot as if it were
        // IBKR's own value: a lone ~$24K spike on top of the correctly scoped
        // ~$10K "now" point, both dated the same day, read as a same-day
        // "-56.8% drawdown" that never happened (FASE FG). So when scoped to
        // one institution, only real per-broker NAV sources are trusted —
        // everything else falls back to the (correctly scoped) API series
        // below, same as any institution with no synced broker at all.
        if (shownInst !== 'ALL' && !BROKER_NAV_SOURCES.includes(s._source)) return false
        const ts = new Date(s.date).getTime()
        if (ts < cutoff) return false
        if (ceiling && ts > ceiling) return false
        return true
      })
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .map((s) => ({
        ts: new Date(s.date).getTime(),
        date: new Date(s.date),
        value: convertVal(s),
        src: s._source || null,
        transactional: !!s._transactional,
      }))
      .filter((p) => p.value > 0)

    // One point per calendar day: a day holding both an IBKR NAV doc and a
    // daily/manual doc plots two different values at the same x — a vertical
    // spike. Real observations always outrank a reconstructed estimate (see
    // SNAPSHOT_SRC_PRIORITY in utils.js).
    {
      const byDay = new Map()
      for (const p of pts) {
        const key = p.date.toISOString().slice(0, 10)
        const prev = byDay.get(key)
        if (!prev) { byDay.set(key, p); continue }
        const a = SNAPSHOT_SRC_PRIORITY[p.src] || 0
        const b = SNAPSHOT_SRC_PRIORITY[prev.src] || 0
        if (a > b || (a === b && p.ts >= prev.ts)) byDay.set(key, p)
      }
      if (byDay.size < pts.length) pts = [...byDay.values()].sort((a, b) => a.ts - b.ts)
    }

    // ALL spans years: daily-dense recent data next to sparse old data reads as
    // sawtooth on the time-proportional axis. Bucket to one point per week
    // (last value wins), matching the weekly cadence of the ALL API series.
    if (period === 'ALL' && pts.length > 60) {
      // "Last value wins" per week dropped the EARLIEST observation whenever
      // the series began mid-week: ALL started Jan 7 while the YTD anchor
      // (and the header's "Arranque del año") sat on Jan 2, so ALL began
      // AFTER the year anchor. The first point and the current year's anchor
      // snapshot are pinned so ALL can never start later than YTD does.
      const pinned = new Set([pts[0].ts])
      {
        const aSrc = shownInst === 'ALL' ? preferFullPortfolioPerDay(snapshots) : (snapshots || []).filter((s) => BROKER_NAV_SOURCES.includes(s._source))
        const aSnap = findYearStartAnchor(aSrc, calendarYear())
        if (aSnap && aSnap.date) pinned.add(new Date(aSnap.date).getTime())
      }
      const byWeek = new Map()
      for (const p of pts) byWeek.set(pinned.has(p.ts) ? `pin-${p.ts}` : Math.floor(p.ts / (7 * 86400000)), p)
      pts = [...byWeek.values()].sort((a, b) => a.ts - b.ts)
    }

    if (period === 'MTD' && pts.length < 2) {
      const sorted = [...sourceSnaps]
        .filter(s => s.date && new Date(s.date).getTime() < cutoff
          && (shownInst === 'ALL' ? !s._calibrated : BROKER_NAV_SOURCES.includes(s._source)))
        .sort((a, b) => new Date(b.date) - new Date(a.date))
      if (sorted.length > 0) {
        const prevSnap = sorted[0]
        const val = convertVal(prevSnap)
        if (val > 0) {
          // Carry the source doc's identity: flowAware (below) reads the FIRST
          // point, and a bare point here read as "not real, not transactional"
          // even when the anchor snapshot was either.
          pts.unshift({ ts: cutoff, date: new Date(cutoff), value: val, src: prevSnap._source || null, transactional: !!prevSnap._transactional })
        }
      }
    }

    // Drop an isolated corrupt/stale NAV doc (e.g. a one-off bad value a later
    // sync never overwrote): a V-shaped dip OR a Λ-shaped spike, both more than
    // 80% off BOTH neighbors. Real crashes and rallies are gradual, not
    // single-point round trips. Shared with analytics.js (computeMWRSeries/TWR
    // callers) so a discarded point can't disagree between the chart and the
    // return math reading the same series.
    pts = filterValueSpikes(pts)

    return pts
  }, [snapshots, period, convert, baseCurrency, customRange, currentTotal, shownInst, scopedItems, ledgerPoints, ledgerAccounts])

  // "Estimado" is not the same question as "incierto" — the lesson FASE DS
  // already settled for the spreadsheet, now applied to the chart.
  //
  // A portfolio made only of STATIC assets (a bond, a bank balance: no market
  // price of their own) moves exclusively through events we have on file, so
  // rewinding it from today's balance is EXACT, not a guess. Marking that region
  // as unreliable had three visible consequences at once: the value line drew
  // dotted over data that was complete, the change collapsed to "+0.00% desde 5
  // ago" (a 2-day window), and the performance view rebased to those same two
  // days so it showed nothing at all (FASE EB).
  //
  // A market-priced or broker-synced position is the opposite: holding today's
  // quantity flat backwards genuinely assumes something we do not know, and
  // there the estimate framing stays exactly as it was.
  // ⛔ LÓGICA CONGELADA (D). reconstructionIsExact, el ancla del primer punto
  // fondeado y el re-base final de returnData son las tres piezas que hacen que
  // esta grafica muestre el MISMO % que las tarjetas. Antes de tocarlas, leer
  // lib/assetLogic/corporateBondWithEntryFee.js y seguir el protocolo de su
  // cabecera: hay que PREGUNTAR antes de cambiarlas.
  const reconstructionIsExact = useMemo(() => {
    const list = scopedItems || []
    if (list.length === 0) return false
    // FASE LY2: "estático" se decide con isMarketPriced, la MISMA pregunta que
    // hace portfolio-history/route.js para elegir entre precio histórico y
    // rebobinado por eventos. La regex anterior miraba solo `type`, así que una
    // acción privada (type 'Stock', sin cotización) se leía como de mercado y su
    // línea exacta se dibujaba punteada como "estimado".
    return list.every((it) => it && it._source !== 'ibkr' && !isMarketPriced(it))
  }, [scopedItems])

  // First timestamp with REAL broker NAV (vs reconstructed estimates). Drives the
  // performance-view rebase, the flow gating, and the short-history banner.
  const firstRealTs = useMemo(() => {
    if (reconstructionIsExact) return null
    // Sin ninguna posición de broker en el scope, un doc 'backfill' transaccional
    // (compuesto con los precios históricos y movimientos del propio usuario, no
    // un hold-flat de un NAV ajeno) es dato medido: si solo se aceptaran los
    // 'daily', tras una reparación (que reescribe todo como 'backfill') la
    // ventana medida arrancaba en el único 'daily' de hoy y "desde inicio"
    // salía +$0.00 en el último punto.
    const hasBroker = (scopedItems || []).some((it) => it?._source === 'ibkr')
    const p = snapshotData.find((s) => ['ibkr', 'ibkr_quarterly', 'daily', 'manual', 'ledger'].includes(s?.src)
      || (!hasBroker && s?.src === 'backfill'))
    return p ? p.ts : null
  }, [snapshotData, reconstructionIsExact, scopedItems])

  // Which broker the hold-flat estimate belongs to, so the short-history notice
  // points at the RIGHT place to fix it (only IBKR has a Flex Query "period" to
  // widen; every other synced broker's only real fix is uploading a file with
  // the full history). Majority vote over the scoped items' _source.
  const primaryBrokerId = useMemo(() => {
    const counts = {}
    for (const it of scopedItems || []) {
      const src = it._source
      if (!src || src === 'manual' || src === 'demo') continue
      counts[src] = (counts[src] || 0) + 1
    }
    const entries = Object.entries(counts)
    if (entries.length === 0) return null
    entries.sort((a, b) => b[1] - a[1])
    return entries[0][0]
  }, [scopedItems])

  // WHICH account the notice is talking about. "Datos reales de tu broker" is
  // ambiguous the moment the portfolio holds more than one thing: this chart is
  // meant to carry many assets across IBKR + banks + exchanges at once, and only
  // the account that supplied the real NAV history is the one whose sync window
  // needs widening. Name the institution, plus the broker's own account id when
  // we have it (IBKR stamps _ibkrAccountId on every position), so the user knows
  // exactly which query to go fix instead of guessing among their accounts.
  const estimateScopeLabel = useMemo(() => {
    const fromBroker = (scopedItems || []).filter((it) => primaryBrokerId && it._source === primaryBrokerId)
    const base = fromBroker.length > 0 ? fromBroker : (scopedItems || [])
    const names = [...new Set(base.map((it) => (it.institution || '').trim()).filter(Boolean))]
    if (names.length === 0) return null
    const accounts = [...new Set(base.map((it) => (it._ibkrAccountId || '').trim()).filter(Boolean))]
    let label = names.length <= 2 ? names.join(' + ') : `${names[0]} +${names.length - 1}`
    if (accounts.length > 0) {
      const shown = accounts.slice(0, 3).join(', ')
      label += ` (${shown}${accounts.length > 3 ? `, +${accounts.length - 3}` : ''})`
    }
    return label
  }, [scopedItems, primaryBrokerId])

  // Dismiss the short-history notice, but only until the situation it describes
  // actually changes: keyed by broker + the real-data anchor date, so re-syncing
  // with a wider window (more real history) un-dismisses it instead of hiding a
  // NEW, more actionable version of the same message forever.
  const estimateNoticeKey = firstRealTs != null ? `chispudo-estimate-notice-dismissed:${primaryBrokerId || 'ibkr'}:${firstRealTs}` : null
  const [estimateNoticeDismissed, setEstimateNoticeDismissed] = useState(false)
  useEffect(() => {
    if (!estimateNoticeKey) return
    try { setEstimateNoticeDismissed(localStorage.getItem(estimateNoticeKey) === '1') } catch { setEstimateNoticeDismissed(false) }
  }, [estimateNoticeKey])
  const dismissEstimateNotice = useCallback(() => {
    if (estimateNoticeKey) { try { localStorage.setItem(estimateNoticeKey, '1') } catch {} }
    setEstimateNoticeDismissed(true)
  }, [estimateNoticeKey])

  // How far back the overlay is allowed to hold its earliest known value: the
  // first acquisition among the very items that produce it (the API rebuilds
  // exactly the non-market-priced ones). Before that date the assets did not
  // exist, so zero is the answer rather than a gap.
  const earliestStaticAcqTs = useMemo(() => {
    const times = (scopedItems || [])
      .filter((it) => it && !isMarketPriced(it))
      .map((it) => effectiveAcqTs(it))
      .filter((t) => t != null && isFinite(t))
    return times.length > 0 ? Math.min(...times) : null
  }, [scopedItems])

  const chartDataFull = useMemo(() => {
    // IBKR-sourced snapshots are the broker's account NAV only — they predate any
    // manually-added assets (a bond, a cash fund), so on the "Todas" (all) view
    // those assets would otherwise pop in only at the present. Overlay their
    // reconstructed historical value (staticPoints, from the API) onto each
    // snapshot that does NOT already include them: IBKR-source snapshots (always
    // broker-only), and daily snapshots taken before the manual assets were added.
    // Daily snapshots from after they were added already include them, so skip
    // those to avoid double-counting (which created a phantom mid-year crash).
    // FASE GS: the lookup lives in lib/staticOverlay.js. Its left edge used to
    // return 0 for any timestamp older than the reconstruction's first point,
    // which drew a broker NAV from that era as though it were the whole
    // portfolio (a $17K portfolio plotted at $4K, headlining "+475%" off it).
    // It now holds the earliest known value backwards, bounded by when those
    // assets were actually acquired.
    const staticAt = (ts) => staticValueAt(ts, staticPoints, { earliestAcqTs: earliestStaticAcqTs })
    // The overlay only ever exists to patch a snapshot that is BROKER-ONLY. With
    // no synced broker position in the portfolio there is no such snapshot: every
    // row is a whole-portfolio figure that already contains these very assets, so
    // adding them again just doubles the portfolio. That is how a $6,240 portfolio
    // drew a flat $12,480 line and a -50% "drawdown" into its own real value
    // (FASE DY) — same shape as the orphaned-NAV bug, one layer up.
    const hasBrokerItems = (items || []).some((it) => it && it._source === 'ibkr')
    const overlay = shownInst === 'ALL' && staticPoints.length > 0 && hasBrokerItems
    // FASE HJ. Un NAV de broker mide UNA cuenta. En la vista "Todas" solo es
    // dibujable una vez que el overlay le suma los activos que están FUERA del
    // broker; si el overlay no está disponible (el API de historial falló: sin
    // staticPoints) y el portafolio SÍ tiene activos manuales, dibujar el NAV
    // pelado afirma que el portafolio entero vale lo que esa sola cuenta: la
    // cola a ~$10K sobre un patrimonio de ~$23K y su "Max drawdown: -60.8%"
    // falso. Esos puntos se excluyen y el día queda como hueco honesto. Un
    // portafolio SOLO-broker conserva el comportamiento de siempre: ahí el NAV
    // pelado ES la cifra completa (mismo criterio que lib/staticOverlay.js).
    const hasManualItems = (items || []).some((it) => it && it._source !== 'ibkr' && !isExcludedFromNetWorth(it))
    const drawableSnaps = (!overlay && shownInst === 'ALL' && hasBrokerItems && hasManualItems)
      ? snapshotData.filter((p) => p.src !== 'ibkr')
      : snapshotData
    // NOTE: 'backfill' snapshots are deliberately NOT overlaid — the backfill API
    // call already includes manual assets (gated by acquisitionDate, exactly like
    // staticAt), so adding staticAt again would double-count them.
    //
    // The date test runs on whole DAYS on purpose: a snapshot's ts is its date at
    // UTC midnight while createdAt is a moment during that day, so a same-day
    // snapshot (written minutes AFTER the asset was added, and therefore already
    // holding it) still compared as "before" and got overlaid on top of itself.
    const manualAddedDay = manualAddedTs > 0 ? Math.floor(manualAddedTs / 86400000) : 0
    // FASE HQ. La regla de manualAddedDay existe para un doc 'daily' escrito
    // EN VIVO antes de que los activos manuales existieran en la app: ese
    // total no los contiene y hay que sumárselos. Pero no llevaba ninguna
    // condición de FUENTE, así que también se le aplicaba a un 'backfill', que
    // es exactamente lo contrario: una reconstrucción que YA los incluye
    // (gateada por acquisitionDate, igual que staticAt). El comentario de
    // arriba dice literalmente que un 'backfill' no debe llevar overlay; la
    // condición no lo cumplía.
    //
    // Con los docs compuestos de FASE HN (NAV real + manual, TODOS los días)
    // el error pasó de invisible a dominante: la serie entera se dibujaba
    // ~$12K arriba (el valor de las cuentas manuales, contado dos veces) y
    // caía de golpe al llegar a manualAddedDay, con un "drawdown" de -72%
    // que nunca ocurrió. Los datos guardados estaban BIEN: el defecto era
    // solo de dibujo.
    const needsOverlay = (p) => p.src === 'ibkr'
      || (p.src !== 'backfill' && manualAddedDay > 0 && Math.floor(p.ts / 86400000) < manualAddedDay)
    // FASE HR. Un NAV de broker mide UNA cuenta, así que en la vista "Todas"
    // solo es dibujable con su otra mitad sumada. staticAt() la resuelve por
    // fecha, pero devuelve 0 cuando el ts cae fuera del rango que la
    // reconstrucción alcanzó: el caso real es el punto de HOY en UTC (el sync
    // de IBKR ya escribió el NAV de mañana-en-UTC y todavía no existe ninguna
    // observación de portafolio completo para esa fecha). Dibujado pelado,
    // ese único punto se lee como una caída del portafolio entero a ~$9.4K y
    // produce un "Max drawdown: -57.9%" que nunca pasó. `staticTotal` es el
    // valor de HOY de esos mismos activos, que es exactamente el addend
    // correcto para un punto de hoy.
    const overlayAddend = (ts) => {
      const v = staticAt(ts)
      if (v > 0) return v
      return staticTotal > 0 ? staticTotal : 0
    }
    let snapSource = overlay
      ? drawableSnaps.map((p) => needsOverlay(p) ? { ...p, value: p.value + overlayAddend(p.ts) } : p)
      : drawableSnaps
    // Y si NI ASÍ hay con qué completarlo (cero datos de la mitad manual),
    // el punto se descarta en vez de afirmar que el portafolio vale lo que
    // una sola cuenta: mismo criterio que el filtro de arriba.
    //
    // El NAV de HOY se descarta SIEMPRE (fuera de la vista DAY): el punto en
    // vivo de más abajo usa `currentTotal`, que es el patrimonio completo de
    // este instante, o sea la mejor medición que existe para hoy. Un NAV de
    // broker de la misma fecha solo puede ser una fracción de eso, y compite
    // con él dibujando una caída al valor de una sola cuenta (el "-57.9%"
    // que quedaba). No es una carrera que valga la pena ganar por márgenes:
    // para hoy, el valor en vivo manda.
    if (hasBrokerItems && hasManualItems) {
      const todayStart = period !== 'DAY' && currentTotal > 0
        ? calendarDate().getTime()
        : Infinity
      const filtered = snapSource.filter((p) => p.src !== 'ibkr'
        || (overlayAddend(p.ts) > 0 && p.ts < todayStart))
      if (filtered.length >= 2) snapSource = filtered
    }

    // Short-run outlier guard, applied AFTER the overlay (mixed-source snapshot
    // docs + per-point overlay can alternate levels). Drops runs of 1-3
    // consecutive points that sit >1.8× or <0.55× off the level BOTH before and
    // after the run — the single-point test this replaces let 2-3 point corrupt
    // clusters through because they held each other's level. Genuine deposits
    // are kept: their new level persists, so the run never "returns" to the old
    // level and fails the drop condition.
    if (snapSource.length >= 4) {
      const drop = new Set()
      const MAX_RUN = 3
      let i = 1
      while (i < snapSource.length - 1) {
        const prevVal = snapSource[i - 1].value
        if (!(prevVal > 0) || drop.has(i - 1)) { i++; continue }
        const isOut = (v) => v > prevVal * 1.8 || v < prevVal * 0.55
        if (!isOut(snapSource[i].value)) { i++; continue }
        let j = i
        while (j < snapSource.length && isOut(snapSource[j].value) && (j - i) < MAX_RUN) j++
        const next = snapSource[j]
        if (next && next.value > 0 && !isOut(next.value)) {
          for (let k = i; k < j; k++) drop.add(k)
        }
        i = j
      }
      if (drop.size > 0) snapSource = snapSource.filter((_, idx) => !drop.has(idx))
    }

    const historyMatches = historyKey === `${shownInst}|${period}`
    const apiPts = historyMatches && dataPoints.length >= 2
      ? dataPoints.map((dp) => ({ ts: dp.ts, date: new Date(dp.ts), value: dp.total }))
      : []
    const snapPts = snapSource.length >= 2 ? [...snapSource] : []

    let pts

    if (ledgerMode) {
      // FASE SL: NAV del broker (y el tramo reciente calibrado). Nada de
      // snapshots, nada que empalmar ni escalar contra el API.
      pts = [...snapshotData]
    } else if (period === 'DAY' && snapPts.length >= 2) {
      pts = [...snapPts]
      const recentApi = apiPts.filter(p => p.ts > snapPts[0].ts && p.ts < snapPts[snapPts.length - 1].ts)
      if (recentApi.length > 0) {
        pts = [...snapPts.slice(0, -1), ...recentApi, snapPts[snapPts.length - 1]]
          .sort((a, b) => a.ts - b.ts)
      }
    } else if (period === '1W' && apiPts.length >= 2) {
      pts = apiPts
    } else if (snapPts.length >= 2) {
      pts = [...snapPts]
      const firstSnapTs = snapPts[0].ts
      const firstSnapVal = snapPts[0].value
      const lastSnapTs = snapPts[snapPts.length - 1].ts
      // ALL used to never prepend older API history, full stop — the older
      // segment is an ESTIMATE for a broker-synced position (a real IBKR
      // account's true inception isn't knowable from a hold-flat guess, and
      // the Flex Query's own 365-day cap means "estimate" there can mean
      // "invented"), so the caution made sense there. It made no sense for a
      // portfolio of only static assets (a bond, a bank balance): that
      // reconstruction is EXACT, not a guess (reconstructionIsExact, same
      // signal the dotted-line/rebase logic above already trusts), so ALL
      // was truncating to whatever real Firestore snapshots happened to exist
      // (the last ~30 days) instead of starting from the account's actual
      // first recorded movement (FASE EJ).
      if (period !== 'ALL' || reconstructionIsExact) {
        const olderApi = apiPts.filter(p => p.ts < firstSnapTs - 3600000)
        if (olderApi.length > 0) {
          // The API segment is an ESTIMATE (Σ qty×historical price) and can sit at
          // a different level than the true snapshot NAV — splicing it in raw
          // creates a fake cliff (and a phantom drawdown) at the seam. Scale it so
          // its last point meets the first snapshot value, joining continuously.
          const apiSeam = olderApi[olderApi.length - 1].value
          const scale = apiSeam > 0 && firstSnapVal > 0 ? firstSnapVal / apiSeam : 1
          const scaled = Math.abs(scale - 1) > 0.02 ? olderApi.map(p => ({ ...p, value: p.value * scale })) : olderApi
          pts.unshift(...scaled)
        }
      }
      // Same seam treatment on the trailing side: API points appended after the
      // last snapshot are estimates too, so scale them to meet the snapshot NAV —
      // otherwise a level difference shows up as a fake step at "today".
      const lastSnapVal = snapPts[snapPts.length - 1].value
      let recentApi = apiPts.filter(p => p.ts > lastSnapTs + 3600000)
      if (recentApi.length > 0 && lastSnapVal > 0) {
        const apiSeamStart = recentApi[0].value
        const scaleR = apiSeamStart > 0 ? lastSnapVal / apiSeamStart : 1
        if (Math.abs(scaleR - 1) > 0.02) recentApi = recentApi.map(p => ({ ...p, value: p.value * scaleR }))
      }
      pts.push(...recentApi)
      pts.sort((a, b) => a.ts - b.ts)
    } else if (apiPts.length >= 2) {
      pts = apiPts
    } else if (period === 'YTD') {
      // El recorte de AÑO tira lo anterior al 1 de enero. Con 0 o 1 punto
      // de historia, salir aquí impedía volver a poner el cierre del 31 dic
      // y la tarjeta decía "Agrega activos" el 1 y el 2 de enero.
      const oneApi = historyMatches && dataPoints.length === 1
        ? [{ ts: dataPoints[0].ts, date: new Date(dataPoints[0].ts), value: dataPoints[0].total }]
        : []
      pts = snapSource.length ? [...snapSource] : oneApi
    } else if (period === 'DAY' && reconstructionIsExact && currentTotal > 0) {
      // FASE HT. Un scope 100% ESTÁTICO (bonos, saldos bancarios, alternativos)
      // no tiene precio intradía por definición: no es que "el mercado esté
      // cerrado", es que estos activos no cotizan. Y su valor de hoy es plano,
      // porque solo se mueven por eventos que ya están en el archivo
      // (reconstructionIsExact, la misma señal que FASE EB usa para no marcar
      // esa reconstrucción como estimada).
      //
      // Sin esto, la vista DAY de una institución así caía al estado vacío: el
      // API sintetiza dos puntos (ayer y ahora) y el filtro de DAY, que recorta
      // a la sesión de NYSE, dejaba UNO solo. Con un punto no hay serie, y la
      // pantalla culpaba al mercado por algo que no depende del mercado. La
      // respuesta correcta es la que da el cálculo de referencia del usuario
      // para todos los períodos sin eventos: 0.00%.
      //
      // Los dos puntos van a los bordes de la SESIÓN resuelta, no a un
      // "7am de hoy" fijo: en pleno horario de mercado el segundo punto es
      // `now` (nunca dibuja hacia el futuro, como antes); si la sesión
      // resuelta ya es una completada (fin de semana, antes de abrir), el
      // segundo punto es su `close` real, así se dibuja la sesión ENTERA en
      // vez de estirarla hasta un "ahora" que puede ser mucho más tarde.
      const now = Date.now()
      const { open, close } = currentOrLastSession(now)
      const dayEnd = Math.min(close, now)
      pts = [
        { ts: open, date: new Date(open), value: currentTotal },
        { ts: dayEnd, date: new Date(dayEnd), value: currentTotal },
      ]
    } else {
      return []
    }

    // DAY must measure "hoy" from yesterday's close. When the series came
    // from intraday API points only (first point = the open), add the latest
    // snapshot at/before the open as the baseline, just left of the open.
    if (!ledgerMode && period === 'DAY' && pts.length > 0) {
      const { open } = currentOrLastSession(Date.now())
      if (pts[0].ts >= open - 60000) {
        let anchor = null
        const dayStart = Math.floor(open / 86400000) * 86400000
        for (const sp of snapshotData) { if (sp.ts < dayStart && sp.value > 0) anchor = sp }
        if (!anchor) {
          // snapshotData may not carry it: read the raw docs directly.
          const bc = baseCurrency || 'USD'
          const src = shownInst === 'ALL'
            ? preferFullPortfolioPerDay(snapshots || [])
            : brokerNavsForShownInst(snapshots, scopedItems, shownInst)
          for (const d of [...src].sort((a, b) => new Date(a.date) - new Date(b.date))) {
            const ts = new Date(d.date).getTime()
            if (!d._calibrated && ts < dayStart && ts >= dayStart - 5 * 86400000) {
              const v = convert ? convert(snapshotAssetsUSD(d), 'USD', bc) : snapshotAssetsUSD(d)
              if (v > 0) anchor = { ts, value: v }
            }
          }
        }
        if (anchor) pts = [{ ts: open - 60000, date: new Date(open - 60000), value: anchor.value }, ...pts]
      }
    }

    const keepLeadingZeros = ['YTD', 'MTD'].includes(period)
    if (!keepLeadingZeros) {
      while (pts.length > 2 && pts[0].value === 0) {
        pts.shift()
      }
    }

    if (!ledgerMode && (period === 'YTD' || period === 'ALL') && pts.length > 0) {
      const year = calendarYear()
      const yearStart = Date.UTC(year, 0, 1)
      if (period === 'YTD' && pts[0].ts > yearStart + 86400000) {
        // Anchor the synthetic year-start point on the SAME snapshot the Dietz
        // badge uses (findYearStartAnchor) so card and chart start the year from
        // the same value; converted with this chart's own path so the point stays
        // consistent with the rest of the series. Flat backfill only when no
        // anchor snapshot exists.
        //
        // findYearStartAnchor picks by DATE only — it has no idea a snapshot is
        // whole-portfolio. Feeding it the unscoped list for an institution view
        // handed back a portfolio-wide Jan-1 total as "IBKR's" own starting
        // value: firstVal (below) came out wrong while lastVal (currentTotal)
        // stayed correctly scoped, inflating the year's % return (FASE FG,
        // same root cause as the snapshotData filter above). Scope the anchor
        // search the same way: real per-broker NAV only, or (if none exists
        // near Jan 1) the existing pts[0].value fallback — never a whole-
        // portfolio figure standing in for one institution's slice of it.
        const bc = baseCurrency || 'USD'
        // FASE FU: mismo criterio que snapshotData. El ancla de la vista
        // "Todas" nunca debe caer en un doc paralelo de NAV (una sola cuenta
        // haciéndose pasar por el arranque del portafolio completo).
        // Un NAV sin institution es el doc paralelo de IBKR. Solo la vista
        // de IBKR puede tomarlo. Cualquier otra institución usa su parte
        // de _accountsUSD: si no, un banco que arranca el 15 de junio
        // heredaría el NAV de IBKR.
        const anchorSource = shownInst === 'ALL'
          ? preferFullPortfolioPerDay(snapshots)
          : brokerNavsForShownInst(snapshots, scopedItems, shownInst)
        const anchorSnap = findYearStartAnchor(anchorSource, year)
        const scopedAnchor = shownInst === 'ALL' ? null : institutionYearAnchor({
          snapshots, scopedItems, shownInst, year, convert, baseCurrency: bc,
        })
        const anchorVal = shownInst === 'ALL'
          ? (anchorSnap
            ? (anchorSnap._source === 'manual' && anchorSnap._rawValue != null && anchorSnap._rawCurrency === bc
              ? anchorSnap._rawValue
              : (convert ? convert(snapshotAssetsUSD(anchorSnap), 'USD', bc) : snapshotAssetsUSD(anchorSnap)))
            : null)
          : (scopedAnchor ? scopedAnchor.value : null)
        // ONE anchor date for header, chart and tooltip: when the anchor
        // snapshot sits inside the year (Jan 2), the point carries ITS date,
        // not Jan 1 (which read as 31 dic / 1 ene next to the header's
        // "Arranque del año · 2 ene"). A December anchor keeps Jan 1.
        const anchorTs = shownInst === 'ALL'
          ? (anchorSnap && anchorSnap.date ? new Date(anchorSnap.date).getTime() : null)
          : (scopedAnchor ? scopedAnchor.ts : null)
        const startTs = anchorVal > 0 && anchorTs != null && anchorTs >= yearStart && anchorTs <= pts[0].ts ? anchorTs : yearStart
        pts.unshift({ ts: startTs, date: new Date(startTs), value: anchorVal > 0 ? anchorVal : pts[0].value })
      }
      // Una sola fecha de arranque para tarjeta y gráfica: si la tarjeta ancla
      // el año en otro día (2 ene) y el primer punto cae unos días después
      // (4 ene), el tooltip no puede decir otra cosa que el encabezado. Solo
      // se mueve la ETIQUETA de fecha del primer punto, nunca su valor.
      //
      // FASE RU (dentro del OK de FASE RT): el bloque de arriba solo agrega el
      // punto de arranque cuando NO hay ningún punto el 1 de enero. Con un doc
      // del 1 (el cierre del 31 arrastrado) la serie arrancaba ahí, con su
      // propio valor ($344,827.15), mientras el encabezado medía desde el 2
      // ($345,344.80). Ahora, en la vista "Todas", lo anterior al día del
      // ancla del encabezado sale de la serie y el primer punto ES el ancla:
      // misma fecha y mismo valor que el encabezado y el tooltip.
      // TODO que empieza este año usa el mismo ancla que AÑO. Si el 1 de enero
      // solo arrastra el cierre anterior, medir desde ahí y restar otra vez el
      // movimiento del 2 de enero deja el $ y el % con signos distintos.
      // Un historial que empezó en un año anterior no se recorta.
      const allStartsThisYear = period !== 'ALL' || pts[0].ts >= yearStart
      if (shownInst === 'ALL' && allStartsThisYear && ytdStartTs && ytdStartTs >= yearStart && ytdStartTs <= Date.now()) {
        const startDay = Math.floor(ytdStartTs / 86400000)
        while (pts.length > 1 && Math.floor(pts[0].ts / 86400000) < startDay) pts.shift()
        const v = ytdStartValue > 0 ? ytdStartValue : null
        if (Math.floor(pts[0].ts / 86400000) === startDay) {
          pts[0] = { ...pts[0], ts: ytdStartTs, date: new Date(ytdStartTs), value: v ?? pts[0].value }
        } else if (v != null) {
          pts.unshift({ ts: ytdStartTs, date: new Date(ytdStartTs), value: v })
        } else if (pts[0].ts > ytdStartTs && pts[0].ts - ytdStartTs <= 7 * 86400000) {
          pts[0] = { ...pts[0], ts: ytdStartTs, date: new Date(ytdStartTs) }
        }
      }
    }
    if (!ledgerMode && period === 'MTD' && pts.length > 0) {
      const monthStart = calendarMonthStartTs()
      if (pts[0].ts > monthStart + 86400000) {
        pts.unshift({ ts: monthStart, date: new Date(monthStart), value: pts[0].value })
      }
    }

    // 1 de enero: AÑO tira los puntos anteriores al 1, y el ancla del
    // encabezado puede ser el cierre del 31 de diciembre (todavía no hay un
    // 2 de enero). Sin volver a poner ese ancla, la serie queda con un solo
    // punto vivo y la tarjeta dice "Agrega activos".
    // El ancla del portafolio entero solo vale en "Todas". Una institución
    // usa SU cierre del 31 dic (NAV del broker o su parte en _accountsUSD),
    // nunca el total de todas las cuentas.
    if (period === 'YTD') {
      let anchorTs = null
      let anchorVal = null
      if (ledgerMode) {
        const yearStartDay = `${calendarYear()}-01-01`
        const nav = ledgerAccount?.nav || []
        let prev = null
        for (const p of nav) {
          if (p && p.d && p.d < yearStartDay && Number(p.v) > 0) prev = p
        }
        if (prev) {
          anchorTs = Date.parse(`${prev.d}T12:00:00Z`)
          const bc = baseCurrency || 'USD'
          anchorVal = convert ? convert(Number(prev.v), 'USD', bc) : Number(prev.v)
        }
      } else if (shownInst === 'ALL' && ytdStartTs != null && Number(ytdStartValue) > 0) {
        anchorTs = ytdStartTs
        anchorVal = Number(ytdStartValue)
      } else if (shownInst !== 'ALL') {
        const scopedAnchor = institutionYearAnchor({
          snapshots, scopedItems, shownInst,
          year: calendarYear(),
          convert, baseCurrency: baseCurrency || 'USD',
        })
        if (scopedAnchor) {
          anchorTs = scopedAnchor.ts
          anchorVal = scopedAnchor.value
        }
      }
      if (anchorTs != null && anchorVal > 0 && anchorTs < Date.now()
        && (pts.length === 0 || pts[0].ts > anchorTs + 3600000)) {
        pts.unshift({ ts: anchorTs, date: new Date(anchorTs), value: anchorVal })
      }
    }

    if (currentTotal > 0) {
      const now = Date.now()
      const last = pts[pts.length - 1]
      // Same UTC day as the last point (today's daily doc sits at 00:00 UTC):
      // replace it with the live value instead of drawing a second point.
      // Drop EVERY earlier point of today too (daily doc + scaled API point),
      // not just the last one, or two same-day points survive. DAY keeps its
      // intraday series.
      if (period !== 'DAY') {
        const today = Math.floor(now / 86400000)
        while (pts.length > 2 && Math.floor(pts[pts.length - 2].ts / 86400000) === today
          && Math.floor(pts[pts.length - 1].ts / 86400000) === today) {
          pts.splice(pts.length - 2, 1)
        }
      }
      const sameDay = last && pts.length > 1 && Math.floor(last.ts / 86400000) === Math.floor(now / 86400000)
      if (last && !sameDay && Math.abs(last.ts - now) > 60000) {
        pts.push({ ts: now, date: new Date(), value: currentTotal })
      } else if (last) {
        pts[pts.length - 1] = { ts: now, date: new Date(), value: currentTotal }
      }
    }

    // IBKR convention: the Performance view runs "from Jan 1 or the account open
    // date, whichever is later". Our analog of "account open" is the first REAL
    // broker datapoint: when everything earlier is only a reconstruction, a
    // full-period TWR invents a number the broker never reported (user saw +0.32%
    // vs IBKR's +9.98%). Rebase the performance view to the real region; the
    // Value view keeps the (labeled) estimated history for wealth trajectory.
    if (isPerf && !apiTransactional && firstRealTs != null && pts.length > 1
      && pts[0].ts < firstRealTs - 3600000) {
      const real = pts.filter((p) => p.ts >= firstRealTs - 3600000)
      if (real.length >= 2) return real
    }
    return pts
  }, [dataPoints, historyKey, snapshotData, currentTotal, period, staticPoints, earliestStaticAcqTs, shownInst, manualAddedTs, snapshots, items, scopedItems, convert, baseCurrency, shownMode, isPerf, firstRealTs, apiTransactional, reconstructionIsExact, ytdStartTs, ytdStartValue, ledgerMode, ledgerAccount])

  // FASE RY. En la vista Valor la ventana MEDIDA arranca en el primer dato
  // real (valueRebasedFrom, abajo), pero la gráfica dibujaba también el tramo
  // anterior. Resultado reportado (13 nov, rango 1M): el primer punto visible
  // (11 oct) decía "-$636.77 desde inicio" mientras el encabezado decía
  // "desde 15 oct": dos orígenes en la misma tarjeta. Regla: el primer punto
  // VISIBLE es el origen, vale +$0.00, y su fecha es la del encabezado. Por
  // eso el tramo sin medir se deja de dibujar, igual que la vista de
  // Rendimiento ya hacía (arriba). Solo presentación: firstRealTs, la serie
  // congelada y computeWindowGrowth reciben exactamente lo mismo que antes
  // (measuredData ya era este mismo recorte).
  const valueTrimFrom = !isPerf && period !== 'DAY' && !apiTransactional && firstRealTs != null
    && chartDataFull.length > 1 && chartDataFull[0].ts < firstRealTs - 2 * 86400000
    && chartDataFull.filter((p) => p.ts >= firstRealTs - 3600000).length >= 2
    ? firstRealTs : null
  const chartData = useMemo(
    () => (valueTrimFrom != null ? chartDataFull.filter((p) => p.ts >= valueTrimFrom - 3600000) : chartDataFull),
    [chartDataFull, valueTrimFrom]
  )

  // Whether the auto-imported IBKR cash flows (_source:'ibkr') enter the return math
  // depends on the SOURCE of the value series (lesson from the +1.98% vs IBKR's
  // +10.99% TWR bug):
  // - Real broker NAV snapshots (ibkr/daily/manual) already contain the effect of
  //   deposits/withdrawals, so a flow-blind TWR/MWR reads every withdrawal as a market
  //   loss and every deposit as a gain. Flows MUST be included.
  // - Reconstructed baselines (hold-flat Σqty×price, 'backfill' snapshots) pre-date
  //   deposits implicitly (current qty held flat), so subtracting the flows again
  //   double-counts. Flows must be excluded (the original AD2 rationale).
  // FASE GE: a TRANSACTIONAL backfill doc (rewound through the real imported
  // deposit/trade ledger, marked _transactional by the backfill effect) reflects
  // flow timing exactly like a real NAV series does: mid-year buys do not exist
  // in its January value, so the deposits that funded them MUST be netted. The
  // sources-only rule dates from when 'backfill' meant pure hold-flat (deposits
  // implicitly pre-dated); applied to a lot-aware backfill it read every IBKR
  // deposit as market gain.
  const flowAware = useMemo(
    () => snapshotData.length >= 2 && (['ibkr', 'ibkr_quarterly', 'daily', 'manual', 'ledger'].includes(snapshotData[0]?.src) || !!snapshotData[0]?.transactional),
    [snapshotData]
  )
  const returnTransactions = useMemo(
    () => {
      const raw = (flowAware || apiTransactional) ? (scopedFlowTx || []) : (scopedFlowTx || []).filter((tx) => tx._source !== 'ibkr')
      const base = raw.filter((tx) => flowSettledBy(tx, { today: calendarToday() }))
      return chartFlowsForHeaderYtd(base, transactions, items, {
        shownInst, period, ytdStartTs, ytdStartValue, ledgerAccounts, convert, baseCurrency,
      })
    },
    [flowAware, apiTransactional, scopedFlowTx, transactions, items, shownInst, period, ytdStartTs, ytdStartValue, ledgerAccounts, convert, baseCurrency]
  )
  // Single return series: TWR with the broker's own methodology (chained
  // sub-period returns off the NAV series, external flows at the start of each
  // sub-period). The MWR alternative was dropped: two numbers for "my return"
  // that disagreed with the broker's app eroded trust; one number, one truth.
  // ⛔ LÓGICA CONGELADA (D). Ver lib/assetLogic/corporateBondWithEntryFee.js:
  // PREGUNTAR antes de cambiar el ancla o el re-base de esta serie. La
  // fórmula vive en computeAnchoredReturnSeries (analytics.js) — recalculada
  // con las funciones reales en lib/__tests__/corporateBondWithEntryFee.test.js.
  const returnData = useMemo(() => {
    // Cuenta conciliada: la pestaña de rendimiento encadena el MISMO TWR que
    // el encabezado (retornos mensuales del broker donde el tramo cae entero,
    // y la serie calibrada en los pedazos). computeAnchoredReturnSeries no se
    // toca: sin ledger sigue siendo la serie congelada.
    if (ledgerMode && ledgerPack?.twr) {
      const s = chartData.map((p, i) => {
        if (i === 0) return 0
        const d = new Date(p.ts).toISOString().slice(0, 10)
        const r = reconciledWindowTwr({
          nav: ledgerPack.nav,
          flows: ledgerPack.flows,
          series: ledgerPack.spine,
          from: ledgerPack.from,
          pin: ledgerPack.pin,
          to: d,
          endValue: p.value,
          // Mismo tramo vivo por precios que el encabezado.
          daily: ledgerPack.daily || null,
          tailEnd: ledgerPack.endClose || null,
        })
        return r?.pct ?? 0
      })
      if (s.length) s[s.length - 1] = ledgerPack.twr.pct
      return s
    }
    return computeAnchoredReturnSeries(chartData, returnTransactions, convert, baseCurrency, { firstRealTs, apiTransactional })
  }, [ledgerMode, ledgerPack, chartData, returnTransactions, convert, baseCurrency, firstRealTs, apiTransactional])
  // FASE FP. The money-weighted sibling tab: same anchor, same window, same
  // inputs, only the formula differs (one Dietz window, timing of the user's
  // own flows counts, instead of chained timing-stripped segments). ADDITIVE
  // next to the frozen series, never replacing it: the frozen TWR stays the
  // default return tab, and computeAnchoredMWRSeries lives in analytics.js
  // as its own function precisely so the frozen one is never edited. Only
  // computed while its tab is active — no reason to run a second Dietz pass
  // on every price tick for a series nobody is looking at.
  const returnDataMWR = useMemo(
    () => shownMode === 'performance-mwr'
      ? computeAnchoredMWRSeries(chartData, returnTransactions, convert, baseCurrency, { firstRealTs, apiTransactional })
      : [],
    [shownMode, chartData, returnTransactions, convert, baseCurrency, firstRealTs, apiTransactional]
  )
  const activeReturnData = shownMode === 'performance-mwr' ? returnDataMWR : returnData

  // Non-null when the performance view was rebased to the first real broker
  // datapoint (IBKR's "Jan 1 or account open, whichever is later" convention).
  // Drives the "Retorno desde {fecha}" label so the number is never presented
  // as a full-year return it isn't.
  const perfRebasedFrom = isPerf && !apiTransactional && firstRealTs != null
    && (period === 'YTD' || period === 'ALL')
    && firstRealTs > calendarYearStartTs() + 45 * 86400000
    && chartData.length > 0 && chartData[0].ts >= firstRealTs - 3600000
    ? firstRealTs : null

  const contributionLine = useMemo(() => {
    if (shownMode !== 'value' || chartData.length < 2) return null
    const flowTypes = { DEPOSIT: 1, WITHDRAWAL: -1 }
    // scopedTransactions already restricts to the selected institution, so a
    // deposit into another account never shows as invested capital here.
    // 27 dic 2026. Solo "Todas" + AÑO, y solo cuando la gráfica arranca del
    // ancla del encabezado: los aportes son los mismos que netea el encabezado
    // (sin el depósito del ledger que es un traspaso interno). El resto de
    // vistas y rangos recibe la MISMA lista de siempre.
    const contributionFlows = chartFlowsForHeaderYtd((scopedFlowTx || []).filter((tx) => flowSettledBy(tx, { today: calendarToday() })), transactions, items, {
      shownInst, period, ytdStartTs, ytdStartValue, ledgerAccounts, convert, baseCurrency,
    })
    const txEvents = (contributionFlows || [])
      .filter(tx => flowTypes[tx.type] != null)
      // FASE LT: el registro del dinero de un préstamo no es capital invertido
      // (pedir prestado no es invertir). SOLO se excluye de esta LÍNEA de
      // display: como flujo del TWR/MWR sí cuenta, que es lo que hace que
      // registrar una deuda nueva no se dibuje como pérdida.
      .filter(tx => tx._source !== 'manual_loan_proceeds')
      .map(tx => {
        const amt = tx.totalAmount || tx.amount || 0
        const convertedAmt = convert ? convert(amt, tx.currency || 'USD', baseCurrency || 'USD') : amt
        return { ts: new Date(tx.date).getTime(), amt: (flowTypes[tx.type] || 0) * convertedAmt }
      })
    // A one-time entry/brokerage fee is real cash that left your pocket at
    // purchase, same as a deposit — without this, "capital invertido" (and
    // any return % that divides gain by it) silently ignored fees you told
    // the app about, even though costsSummary.js already counts them.
    //
    // ...unless a DEPOSIT already carries it. AddAccountModal writes the
    // opening deposit as principal + entryFee (that IS the cash that left the
    // pocket) and tags it `_source:'manual_new_account'`, so adding the fee
    // here again charged a $98 brokerage twice (FASE DV). Same double-count
    // reason the 'deducted' mode is skipped, just a different place the fee is
    // already accounted for.
    const feeAlreadyInDeposit = new Set(
      (scopedTransactions || [])
        .filter(tx => tx._source === 'manual_new_account' && tx.type === 'DEPOSIT' && tx._linkedItemId)
        .map(tx => tx._linkedItemId)
    )
    const feeEvents = (scopedItems || [])
      // 'deducted' fees are already inside the deposit that funded the asset,
      // so adding them again would double-count the invested capital.
      .filter(it => Number(it.entryFee) > 0 && it.acquisitionDate && it.entryFeeMode !== 'deducted'
        && !feeAlreadyInDeposit.has(it.id))
      .map(it => {
        const cur = it._originalCurrency || it.currency || 'USD'
        const amt = convert ? convert(Number(it.entryFee), cur, baseCurrency || 'USD') : Number(it.entryFee)
        return { ts: new Date(`${it.acquisitionDate}T00:00:00`).getTime(), amt }
      })
    const events = [...txEvents, ...feeEvents]
      .filter(e => Number.isFinite(e.ts) && e.amt)
      .sort((a, b) => a.ts - b.ts)
    // No real flows → no line: a flat "invested capital" at the start value
    // suggests a contribution that never happened.
    if (events.length === 0) return null

    // What was ALREADY invested when the window opened. Seeding with the value
    // at the window's start is the right guess for a position that predates our
    // records (an IBKR account whose deposit ledger only reaches 365 days back:
    // its value on day one IS the capital we can't see the flows for).
    //
    // It is flat wrong when nothing predates the window: there, the value on the
    // left edge exists only because the reconstruction holds today's positions
    // flat backwards, and the deposits that funded them are ALSO added as events
    // below. That counted the same money twice — a $6,000 bond bought Jan 6 with
    // a $98 fee showed ~$12.2K of "capital invertido" (FASE DV).
    //
    // "Predates the window" is per item: a real earlier acquisition date, no date
    // at all, or an unreliable one (shouldHoldFlat — an IBKR position stamped
    // with the sync date, which is exactly the case the seed exists for).
    const windowStartTs = chartData[0].ts
    const anyPredatesWindow = (scopedItems || []).some(it => {
      if (shouldHoldFlat(it, scopedTransactions, lots)) return true
      if (!it.acquisitionDate) return true
      const acqTs = new Date(`${it.acquisitionDate}T00:00:00`).getTime()
      return !Number.isFinite(acqTs) || acqTs < windowStartTs
    })
    // FASE SK: el primer punto de una cuenta conciliada es un NAV real (o su
    // primer depósito): ese valor YA es capital de la cuenta.
    const startVal = (anyPredatesWindow || ledgerMode) ? chartData[0].value : 0
    const line = chartData.map(dp => {
      let cum = startVal
      for (const ev of events) {
        if (ev.ts <= windowStartTs) continue
        if (ev.ts > dp.ts) break
        cum += ev.amt
      }
      return cum
    })
    // FASE QR: capital nuevo ponderado por tiempo (denominador Dietz).
    const endTs = chartData[chartData.length - 1].ts
    const span = endTs - windowStartTs
    line.weightedNewCapital = span > 0
      ? events.reduce((sum, ev) => (
        ev.ts > windowStartTs && ev.ts <= endTs ? sum + ev.amt * ((endTs - ev.ts) / span) : sum
      ), 0)
      : null
    return line
  }, [chartData, scopedTransactions, scopedFlowTx, scopedItems, shownMode, convert, baseCurrency, lots, ledgerMode, shownInst, period, ytdStartTs, ytdStartValue, ledgerAccounts, transactions, items])

  // FASE HP. La MISMA reparación que corre sola en useDashboardData, pero
  // disparada por el usuario y con reporte a la vista. Reusa los helpers puros
  // (nada de una segunda implementación que pueda derivar) y escribe con el
  // onSaveSnapshot que este componente ya recibe.
  const [repairState, setRepairState] = useState(null)
  const runHistoryRepair = useCallback(async () => {
    const lines = []
    const push = (s) => { lines.push(s); setRepairState({ running: true, lines: [...lines] }) }
    setRepairState({ running: true, lines: [] })
    try {
      const srcItems = repairItems || items
      const srcSnapshots = repairSnapshots || snapshots
      const all = (srcItems || []).filter((it) => !isExcludedFromNetWorth(it))
      const hasBroker = all.some((it) => it && it._source === 'ibkr')
      // ⛔ FASE JZ, ANTES de cualquier escritura. Un NAV de broker atrapado en
      // el slot plano de la fecha (id === fecha) hace que ese día cuente como
      // HUECO (staleBackfillDates, rank 0), así que este botón escribía su
      // total compuesto con id = fecha y saveSnapshot lo fusionaba ENCIMA del
      // NAV: la medición real del broker reemplazada por una estimación, y el
      // día perdido para la vista escopada. El backfill automático ya migraba
      // esos docs a su id paralelo; el botón, que escribe los MISMOS docs, no.
      // Si la migración falla se aborta: un hueco es mejor que un dato real
      // destruido.
      if (onMigrateNav) {
        try {
          const moved = await onMigrateNav(srcSnapshots)
          if (moved > 0) push(`${t('NAV del broker movido a su propio doc', 'Broker NAV moved to its own doc')}: ${moved}`)
        } catch (e) {
          push(`${t('No se pudo proteger el NAV del broker: no se escribe nada.', 'Could not protect the broker NAV: nothing written.')} (${e?.message || ''})`)
          setRepairState({ running: false, lines })
          return
        }
      }
      const navByDate = buildNavByDate(srcSnapshots)
      const composing = hasBroker && navByDate.size > 0
      push(`${t('NAV real del broker', 'Real broker NAV')}: ${navByDate.size} ${t('días', 'days')}`)
      if (hasBroker && navByDate.size === 0) {
        push(t('Sin NAV del broker: sincronizá IBKR primero.', 'No broker NAV: sync IBKR first.'))
      }

      const assets = all.filter((it) => !it.isDebt && (!composing || it._source !== 'ibkr'))
      const debtUSD = all.reduce((s, it) => {
        if (!it.isDebt) return s
        const cur = it._originalCurrency || it.currency || 'USD'
        const v = (it.quantity || 0) * (it._originalPrice ?? it.currentPrice ?? it.purchasePrice ?? 0)
        return s + Math.abs(convert ? convert(v, cur, 'USD') : v)
      }, 0)

      // ⛔ FASE JU. El MISMO cuerpo que el backfill automático, armado en
      // lib/historyPayload.js. Este bloque tenía su propia copia y le faltaban
      // DOS campos: `lots` (la cantidad reconstruida de cada posición de
      // mercado) e `income` (el rendimiento REINVERTIDO, que nunca entra a
      // balanceEventsById y por lo tanto solo viaja por ese canal). Sin
      // `income`, cada cuenta que compone se archivaba pegada a su valor de
      // HOY: el ancla del 1 de enero quedaba arriba y la diferencia salía en la
      // fila "Sin atribuir" del panel del YTD. No falla ruidosamente, se ve
      // como una reconstrucción plana que parece funcionar.
      //
      // breakdown (FASE IX9): el desglose por ítem del MISMO punto que se
      // archiva, para poder imprimir la mitad manual del ancla cuenta por
      // cuenta. Sin él, comparar el ancla contra el panel obliga a deducir de
      // la resta.
      const res = await authFetch('/api/prices/portfolio-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildHistoryRequestBody({
          items: assets, transactions, lots, convert,
          period: 'YTD', breakdown: true,
        })),
      })
      if (!res.ok) { push(`${t('El servidor de historial falló', 'History server failed')} (${res.status}).`); setRepairState({ running: false, lines }); return }
      const data = await safeJson(res)
      // ⛔ FASE JU. El backfill automático REHÚSA persistir desde una respuesta
      // degradada (FASE HJ): cada sesión puede fallar un subconjunto distinto
      // de símbolos, así que escribir estos totales deja docs 'backfill' a un
      // nivel distinto por pasada, el churn exacto del diente de sierra. Este
      // botón escribe los MISMOS docs, así que se rige por la MISMA regla, con
      // el mismo tope por PESO (un símbolo muerto o dust que falla siempre no
      // debe congelar la reparación para siempre). Antes solo lo avisaba.
      if (data.degraded) {
        const failed = (data.failedSymbols || []).map((s) => String(s).toUpperCase())
        const failedSet = new Set(failed)
        const val = (it) => Math.abs(getItemValue(it))
        const failedVal = assets.reduce((s, it) => failedSet.has((it.symbol || '').toUpperCase()) ? s + val(it) : s, 0)
        const totalVal = assets.reduce((s, it) => s + val(it), 0)
        push(`${t('Aviso: faltaron precios de', 'Note: missing prices for')} ${failed.join(', ')}`)
        if (totalVal > 0 && failedVal > totalVal * 0.02) {
          push(t('No se escribe nada: eso es demasiado del portafolio como para archivarlo. Reintentá en un rato.',
            'Nothing written: that is too much of the portfolio to archive. Try again in a while.'))
          setRepairState({ running: false, lines })
          return
        }
      }
      // FASE HS: si el respaldo de precios (Upstash/KV) está activo, un hipo
      // del proveedor deja de degradar la reconstrucción. Se muestra para que
      // "¿está configurado?" se pueda VER en vez de deducirlo de los síntomas.
      if (data.cache) {
        push(data.cache === 'upstash'
          ? t('Respaldo de precios: activo', 'Price fallback cache: active')
          : t('Respaldo de precios: NO configurado (Vercel > Storage > Redis)', 'Price fallback cache: NOT configured (Vercel > Storage > Redis)'))
      }
      const pts = data.dataPoints || []
      push(`${t('Reconstrucción de cuentas manuales', 'Manual accounts rebuilt')}: ${pts.length} ${t('puntos', 'points')}`)

      const composed = composeDailyTotals({
        gaps: windowDates(366), manualPoints: pts, navByDate, hasBrokerItems: composing,
      })
      // ⛔ FASE IX9. El ancla del YTD es EL doc de esta misma composición para el
      // 1 de enero, y el panel la descompone por cuenta. Cuando las dos no
      // cuadran, la resta sola no dice de qué lado está la diferencia, y eso ha
      // costado varias rondas de capturas. Acá se imprime la composición TAL
      // COMO se archiva: sus dos mitades, y la manual cuenta por cuenta, con el
      // MISMO criterio de agrupación que usa el panel (accountKeyOfItem). La
      // fila que no coincida con la del panel es la respuesta.
      const anchorDate = `${calendarYear()}-01-01`
      const anchorEntry = composed.find((c) => c.date === anchorDate)
      if (anchorEntry) {
        const navHalf = navAsOf(navByDate, anchorDate)
        const manualHalf = navHalf == null ? anchorEntry.total : anchorEntry.total - navHalf
        push(`${formatDate(`${anchorDate}T00:00:00Z`)}: ${t('manual', 'manual')} ${manualHalf.toFixed(2)}`
          + (navHalf == null ? '' : ` + NAV ${navHalf.toFixed(2)}`)
          + ` = ${anchorEntry.total.toFixed(2)}`)
        // resolveGapFills se queda con el ÚLTIMO punto del día, así que el
        // desglose se lee del mismo para describir lo que de verdad se archivó.
        const dayPts = pts.filter((p) => p && p.byKey
          && new Date(p.ts).toISOString().split('T')[0] === anchorDate)
        const dayPt = dayPts.length > 0 ? dayPts[dayPts.length - 1] : null
        if (dayPt) {
          const byAccount = new Map()
          const nameByKey = new Map()
          assets.forEach((it) => {
            const k = accountKeyOfItem(it) || (it.institution || it.name || '?')
            nameByKey.set(k, it.institution || it.name || k)
            const v = dayPt.byKey[it.id] ?? dayPt.byKey[(it.symbol || '').toUpperCase()]
            if (Number.isFinite(v)) byAccount.set(k, (byAccount.get(k) || 0) + v)
          })
          const parts = [...byAccount.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => `${nameByKey.get(k) || k} ${v.toFixed(2)}`)
          if (parts.length > 0) push(`  ${parts.join(' · ')}`)
        } else {
          push(`  ${t('sin punto propio de esa fecha (se arrastró)', 'no point on that date (carried)')}`)
        }
      } else {
        // Que el ancla NO esté en la composición es tan informativo como sus
        // números: significa que la reparación no la reescribe, y entonces el
        // doc archivado es de otra época y no de esta corrida.
        push(`${formatDate(`${anchorDate}T00:00:00Z`)}: ${t('fuera de la composición (no se reescribe)', 'not in the composition (never rewritten)')}`)
      }
      // FASE JU: `brokerConnectedTs`, la MISMA señal (y el mismo helper) que el
      // backfill automático. Un doc 'daily' escrito ANTES de conectar el broker
      // suma solo las cuentas manuales y es intocable sin esto (FASE HG): la
      // reparación lo dejaba congelado mientras el backfill sí lo rellenaba, o
      // sea las dos escribían historias distintas.
      const gaps = staleBackfillDates(srcSnapshots, {
        windowDays: 366,
        treatDailyAsStale: !hasBroker,
        brokerConnectedTs: brokerConnectedTsOf(srcItems),
      })
      const divergent = divergentDailyDates(srcSnapshots, composed)
      // FASE NL: misma regla que el backfill automático, o si no las dos
      // superficies volverían a escribir historias distintas.
      // FASE NP: y la que no necesita al broker, el archivo contradiciéndose
      // entre días vecinos. El reporte las cuenta APARTE porque significan
      // cosas distintas: una la refuta el broker, a la otra la refuta el día
      // de al lado.
      const selfCal = new Set(selfContradictedCalibrationDates(srcSnapshots, usdFlowEvents(transactions, convert)))
      const contradictedCal = new Set([
        ...contradictedCalibrationDates(srcSnapshots, composed),
        ...selfCal,
      ])
      const targets = new Set([...gaps, ...divergent, ...contradictedCal])
      const fills = composed.filter((f) => targets.has(f.date))
      push(`${t('Huecos', 'Gaps')}: ${gaps.length} · ${t('escrituras corruptas', 'corrupt writes')}: ${divergent.length}${contradictedCal.size > 0 ? ` · ${t('calibraciones contradichas', 'contradicted calibrations')}: ${contradictedCal.size}` : ''}`)
      // El conteo solo ya costó rondas enteras de "¿cuál día, y cuánto
      // cambia?" (la lección de FASE HP otra vez). Se imprimen las primeras
      // fechas divergentes con guardado-vs-real, leyendo el doc 'daily' con
      // el MISMO snapshotAssetsUSD que usa divergentDailyDates para que este
      // reporte no pueda discrepar de por qué esa fecha se marcó.
      if (divergent.length > 0) {
        const storedByDate = new Map()
        for (const s of (srcSnapshots || [])) {
          if (!s || !s.date || s._account || s._calibrated) continue
          if ((s._source || 'daily') !== 'daily') continue
          storedByDate.set(s.date, snapshotAssetsUSD(s))
        }
        const composedByDate = new Map(composed.map((c) => [c.date, c.total]))
        divergent.slice(0, 8).forEach((d) => {
          const before = storedByDate.get(d)
          const after = composedByDate.get(d)
          if (!Number.isFinite(before) || !Number.isFinite(after)) return
          push(`  ${formatDate(`${d}T00:00:00Z`)}: ${t('guardado', 'stored')} ${before.toFixed(2)} → ${t('real', 'real')} ${after.toFixed(2)}`)
        })
        if (divergent.length > 8) {
          push(`  ${t(`... y ${divergent.length - 8} más`, `... and ${divergent.length - 8} more`)}`)
        }
      }
      // Un ancla contradicha para la que NO hay composición (broker conectado
      // sin NAV arrastrable a esa fecha) no se puede reescribir: la app deja de
      // usarla al leer (ver contradictedAnchors en useDashboardData) y esto lo
      // DICE, en vez de dejar un "nada que corregir" que se lee como que el
      // ancla estaba bien.
      const unwritable = [...selfCal].filter((d) => !composed.some((f) => f.date === d))
      if (unwritable.length > 0) {
        push(`${t('Sin NAV del broker para', 'No broker NAV for')} ${unwritable.join(', ')}: ${t('esa calibración no se puede reescribir, pero la app ya dejó de usarla como arranque', 'that calibration cannot be rewritten, but the app already stopped using it as the year-start')}.`)
      }

      if (fills.length === 0) {
        push(t('Nada que corregir: el historial ya está bien.', 'Nothing to fix: history is already correct.'))
        setRepairState({ running: false, lines })
        return
      }
      let written = 0
      for (const f of fills) {
        await onSaveSnapshot({
          date: f.date,
          netWorthUSD: f.total - debtUSD,
          totalActivosUSD: f.total,
          totalDebtUSD: debtUSD,
          _source: 'backfill',
          // FASE JU: mismo criterio que el backfill automático. Un doc
          // compuesto es flow-aware por construcción (su mitad de broker ES la
          // medición del broker); si no, manda lo que el server reportó. Antes
          // se ignoraba `data.transactional`, así que una serie rebobinada a
          // través del ledger real se archivaba marcada como si no lo fuera.
          _transactional: f.composed ? true : !!data.transactional,
          ...(contradictedCal.has(f.date) ? CLEARED_CALIBRATION_FIELDS : {}),
        })
        written++
        if (written % 25 === 0) push(`${t('Escribiendo', 'Writing')}... ${written}/${fills.length}`)
      }
      push(`${t('Listo', 'Done')}: ${written} ${t('días reescritos con datos reales', 'days rewritten from real data')}.`)
      setRepairState({ running: false, lines })
    } catch (err) {
      lines.push(`Error: ${err?.message || err}`)
      setRepairState({ running: false, lines })
    }
  }, [items, snapshots, repairItems, repairSnapshots, transactions, lots, convert, onSaveSnapshot, onMigrateNav, t])

  const drawdown = useMemo(() => {
    if (chartData.length < 3) return null
    // Punto 6 de la auditoria del 30 oct: en DAY el primer punto es el cierre de
    // ayer, asi que la "mayor caida" es el cambio del dia mismo y la banda
    // sombreada cubre toda la grafica. Ya lo dice el encabezado; no se repite.
    if (period === 'DAY') return null
    // A drawdown measured across the RECONSTRUCTED prefix is fiction: holding today's
    // positions flat backwards replays this year's market swings on shares the user may
    // not have owned, which produced a scary "-20.1%" that never happened to them.
    // Only measure once real broker data starts.
    const realStart = (!apiTransactional && firstRealTs != null)
      ? chartData.findIndex((p) => p.ts >= firstRealTs - 3600000)
      : 0
    if (realStart < 0) return null
    const series = realStart > 0 ? chartData.slice(realStart) : chartData
    if (series.length < 3) return null
    let peak = series[0].value, peakIdx = 0
    let maxDd = 0, ddStart = 0, ddEnd = 0
    for (let i = 1; i < series.length; i++) {
      if (series[i].value > peak) { peak = series[i].value; peakIdx = i }
      const dd = peak > 0 ? (peak - series[i].value) / peak : 0
      if (dd > maxDd) { maxDd = dd; ddStart = peakIdx; ddEnd = i }
    }
    if (maxDd < 0.01) return null
    // Indices are consumed against chartData (banner labels + the SVG shading rect).
    return { start: ddStart + realStart, end: ddEnd + realStart, pct: maxDd * 100 }
  }, [chartData, apiTransactional, firstRealTs, period])

  const width = chartWidth
  // 200px on phones — the card stacks header+banner+legend+pills and 260 made it
  // very tall on small screens; buildGeometry takes height as a param.
  // Sube 18px respecto de los 200/260 de antes, exactamente lo que crecieron
  // `pad.top` (rótulo de unidad del eje) y `pad.bottom` (carril propio para los
  // marcadores de dinero que entra y sale). El ÁREA DE TRAZO queda idéntica a la
  // de siempre: la línea se dibuja igual, la card es un poco más alta.
  const chartHeight = width < 480 ? 200 : 260
  // `top` sube de 16 a 26 para que quepa el rótulo de unidad del eje. Repetir el
  // símbolo de moneda en las cinco marcas es tinta que no informa: la unidad se
  // dice UNA vez arriba del eje (la convención de cualquier factsheet) y las
  // marcas quedan siendo solo el número.
  const pad = { top: 22, right: 12, bottom: 26, left: 48 }

  const step = Math.max(1, Math.floor(chartData.length / 6))
  // FASE SL2 (solo cuenta conciliada). Su serie mezcla cierres de MES (lejos)
  // con cierres DIARIOS (últimos ~100 días): elegir etiquetas cada `step`
  // índices las amontonaba en el tramo diario y AÑO/1A saltaban de "dic 25" a
  // "ago 26". Aquí se eligen por TIEMPO: el punto más cercano a 7 marcas
  // parejas. Las demás vistas no cambian.
  const timeTickIdx = useMemo(
    () => (ledgerMode ? timeTickIndices(chartData.map((d) => d.ts), 6) : new Set()),
    [ledgerMode, chartData]
  )
  const xLabels = useMemo(() => {
    if (chartData.length === 0) return []
    const spanDays = (chartData[chartData.length - 1].ts - chartData[0].ts) / 86400000
    const useDay = spanDays < 120 || ['1W', 'MTD', '1M', '3M'].includes(period)
    const raw = chartData
      .map((d, i) => ({
        label: period === 'DAY'
          ? (isDateOnlyTs(d.ts) ? dayPointLabel(d.ts, lang) : `${d.date.getHours().toString().padStart(2, '0')}:${d.date.getMinutes().toString().padStart(2, '0')}`)
          : useDay
            ? d.date.toLocaleDateString(lang === 'es' ? 'es' : 'en-US', { month: 'short', day: 'numeric', ...(d.ts % 86400000 === 0 ? { timeZone: 'UTC' } : {}) })
            : d.date.toLocaleDateString(lang === 'es' ? 'es' : 'en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
        idx: i,
      }))
      .filter((_, i) => (ledgerMode ? timeTickIdx.has(i) : (i % step === 0 || i === chartData.length - 1)))
    return raw.filter((xl, i) => i === 0 || xl.label !== raw[i - 1].label)
  }, [chartData, step, period, lang, ledgerMode, timeTickIdx])

  const growthValues = useMemo(() => chartData.map((d) => d.value), [chartData])

  const geo = useMemo(() => {
    const vals = shownMode === 'value' ? growthValues : activeReturnData
    if (vals.length < 2) return null
    // Extra series shares the axis: invested capital, in value mode only, when
    // the user opts into showing it. Including it here is what keeps both
    // lines on ONE scale.
    const extra = shownMode === 'value' && showContributions ? contributionLine : null
    const timestamps = chartData.map((d) => d.ts)
    return buildGeometry(vals, shownMode === 'value' ? 'value' : 'performance', chartHeight, width, pad, extra, timestamps)
  }, [shownMode, growthValues, activeReturnData, contributionLine, showContributions, chartData, width])

  const contributionGeoPoints = useMemo(() => {
    if (!geo || !contributionLine || shownMode !== 'value' || !showContributions) return null
    // Derive from geo — same X (time-scaled) and same Y scale as the value line.
    // Recomputing a private range here drew the two lines on different axes.
    const ch = chartHeight - pad.top - pad.bottom
    return contributionLine.map((v, i) => ({
      x: geo.points[i]?.x ?? pad.left,
      y: pad.top + ch - ((v - geo.adjustedMin) / geo.range) * ch,
      v,
    }))
  }, [geo, contributionLine, shownMode, showContributions, chartHeight, pad])

  // FASE IX3. Las etiquetas se eligen por ÍNDICE (cada `step` puntos) pero se
  // dibujan en X proporcional al TIEMPO, y las dos cosas no coinciden cuando la
  // serie tiene densidad despareja: en ALL, los años viejos son puntos semanales
  // sintetizados y los meses recientes son diarios, así que índices repartidos
  // parejo caen amontonados en el tramo denso. El resultado es el eje ilegible
  // de la captura del usuario ("ago0ct25ene26feb26mar26abr26jun26ago 26", todo
  // encimado). Se filtra por SEPARACIÓN REAL en píxeles, que es la unidad en la
  // que de verdad chocan; un eje que ya venía separado no cambia.
  const resolvedXLabels = useMemo(() => {
    if (!geo) return []
    const placed = xLabels
      .map((xl) => ({ ...xl, x: geo.points[xl.idx]?.x }))
      .filter((xl) => xl.x != null)
      .sort((a, b) => a.x - b.x)
    const MIN_GAP_PX = 46
    const out = []
    for (const xl of placed) {
      if (out.length === 0 || xl.x - out[out.length - 1].x >= MIN_GAP_PX) out.push(xl)
    }
    return out
  }, [xLabels, geo])


  // The value headline must never be computed against a RECONSTRUCTED start. With only
  // a few days of real broker data, the hold-flat prefix projects today's positions back
  // to January prices, and comparing today against that invented January produced a
  // confident, wrong number (a real case showed "-4.86% este año" for an account that
  // was actually up ~10%). Measure from the first REAL point instead, and say since when.
  // A gap under 2 days is just the window edge (e.g. 1M cutoff mid-day), not
  // an estimated region: don't rebase, so the first drawn point is the base.
  const valueRebasedFrom = valueTrimFrom

  // Pixel split between the estimated (hold-flat) prefix and real broker data, shared
  // by the area fill, the line stroke and the legend so the three never disagree. The
  // dashed line alone was too subtle to read as "not real" (blue-on-blue at low zoom),
  // so the fill gets a visibly different color for the estimated stretch too.
  const splitIdx = valueRebasedFrom != null && geo
    ? (() => {
        const idx = chartData.findIndex((p) => p.ts >= valueRebasedFrom - 3600000)
        return idx > 0 && idx < geo.points.length ? idx : -1
      })()
    : -1
  const measuredData = valueRebasedFrom
    ? chartData.filter((p) => p.ts >= valueRebasedFrom - 3600000)
    : chartData
  const firstVal = measuredData.length > 0 ? measuredData[0].value : 0
  const lastVal = measuredData.length > 0 ? measuredData[measuredData.length - 1].value : 0
  const growthAbs = lastVal - firstVal
  // FASE EH. New capital that arrives DURING the window is not return, full
  // stop — whether the window opened at $0 (a brand-new account) or already
  // holding value (XOCHI, bought 2024, giving the YTD window a $2,203 start
  // before VITALI's own $6,098 deposit landed in January on top of it). A
  // branch that only netted the deposit out when firstVal was exactly zero
  // missed that second case and took the raw diff as pure gain:
  // "+$6,318.70 (+286.75%) este año" on a portfolio that actually made
  // $318.70. computeWindowGrowth (utils.js) needs only ONE formula for both:
  // contributionLine seeds AT chartData[0]'s own value whenever something
  // predates the window (its own header comment), so investedBase - firstVal
  // IS the new piece cleanly either way — no branch needed. No contribution
  // history at all → null hides the percentage rather than lying with a 0%.
  // El capital nuevo se mide desde donde ABRE la ventana medida (measuredData),
  // no desde chartData[0]: cuando la serie se rebasea a un primer dato real
  // posterior, la semilla de contributionLine (valor de chartData[0]) ya no
  // coincide con firstVal y `investedBase - firstVal` fabricaba "aportes" por
  // la diferencia entre los dos arranques (p.ej. $88.9B = la caída del YTD).
  // Solo cuentan los aportes DESPUÉS del arranque medido.
  const investedBase = (() => {
    if (!contributionLine || contributionLine.length === 0) return null
    const lastInv = contributionLine[contributionLine.length - 1]
    const startIdx = Math.max(0, chartData.length - measuredData.length)
    if (startIdx === 0) return lastInv
    const startInv = contributionLine[startIdx]
    if (!Number.isFinite(lastInv) || !Number.isFinite(startInv)) return null
    return firstVal + (lastInv - startInv)
  })()
  // Entry fees are a cost of ENTERING, not a performance loss — the convention
  // the whole app measures by (see the VITALI reference case in CLAUDE.md):
  // gain measures against the principal, the % divides by the all-in cost.
  // Putting the fee on both sides charges it twice and lands on 2.33% where
  // every other card says 3.94% (FASE EC). Scoped to items acquired AFTER the
  // window opened: a fee paid before the window is already inside firstVal,
  // not part of newCapital, and must not be subtracted from it twice.
  const windowStartTs = measuredData.length > 0 ? measuredData[0].ts : null
  const entryFeesInScope = (scopedItems || []).reduce((sum, it) => {
    const fee = Number(it.entryFee) || 0
    if (!(fee > 0) || it.entryFeeMode === 'deducted') return sum
    if (windowStartTs != null && it.acquisitionDate) {
      const acqTs = new Date(`${it.acquisitionDate}T00:00:00`).getTime()
      if (Number.isFinite(acqTs) && acqTs <= windowStartTs) return sum
    }
    const cur = it._originalCurrency || it.currency || 'USD'
    const conv = convert ? convert(fee, cur, baseCurrency || 'USD') : fee
    return sum + (isFinite(conv) ? conv : 0)
  }, 0)
  // The actual math lives in computeWindowGrowth (utils.js), pinned by a test
  // that recalculates the XOCHI+VITALI regression case above with the real
  // function.
  // El $ y el % miden la misma ventana y los mismos flujos. Un depósito
  // fechado el día del arranque ya está dentro del primer punto: restarlo
  // otra vez (el TWR lo fecha a mediodía, después de la medianoche del
  // punto) fabricaba un −50% mientras el $ mostraba el salto crudo.
  const windowFlows = (() => {
    const startTs = measuredData.length > 0 ? measuredData[0].ts : null
    const endTs = measuredData.length > 0 ? measuredData[measuredData.length - 1].ts : null
    if (startTs == null || endTs == null) return []
    const source = chartFlowsForHeaderYtd(scopedFlowTx || [], transactions, items, {
      shownInst, period, ytdStartTs, ytdStartValue, ledgerAccounts, convert, baseCurrency,
    })
    const startDay = new Date(startTs).toISOString().slice(0, 10)
    const baseOf = (tx) => {
      const raw = Number(tx.totalAmount ?? tx.amount ?? 0) || 0
      return convert ? convert(raw, tx.currency || 'USD', baseCurrency || 'USD') : raw
    }
    const candidates = (source || []).filter((tx) => {
      const ty = (tx.type || '').toUpperCase()
      if (ty !== 'DEPOSIT' && ty !== 'WITHDRAWAL') return false
      if (tx._source === 'manual_loan_proceeds') return false
      // Un flujo posterior al último punto (interés fechado a fin de mes,
      // un traspaso programado para el próximo día hábil) todavía no está
      // en el valor final. Restarlo inventa una pérdida en el $ mientras
      // el % no lo ve. Misma regla que #677, ahora también contra HOY.
      return flowSettledBy(tx, { today: calendarToday(), endTs })
    })
    // Un depósito del día del arranque ya está en el primer punto cuando ese
    // punto cubre al menos la mitad del depósito. La mitad tolera que, en
    // otra moneda, el arranque y el depósito a la tasa de hoy no coincidan
    // al centavo. Si el arranque es mucho más chico, el punto es el saldo
    // ANTERIOR al depósito y hay que netearlo.
    const startDayDepositAlreadyIn = (tx) => firstVal + 0.01 >= baseOf(tx) * 0.5
    // Arranque extendido hacia atrás: una institución que abrió después del
    // inicio del período (Bam, 31 ago) recibe un primer punto en el inicio
    // (1 ene) con el valor de su primer dato real. Ese valor plano YA incluye
    // el depósito de apertura y todo lo anterior a ese primer dato, así que
    // restarlo otra vez ponía el $ en negativo junto a un % positivo.
    const dayOf = (ts) => new Date(ts).toISOString().slice(0, 10)
    const firstReal = measuredData.find((p) => p && dayOf(p.ts) > startDay)
    const flatLeadIn = !!firstReal && Math.abs(Number(firstReal.value) - firstVal) < 0.005
    const flatLeadInEndDay = flatLeadIn ? dayOf(firstReal.ts) : null
    return candidates.filter((tx) => {
      const ts = new Date(tx.date).getTime()
      if (ts > startTs) {
        const d = String(tx.date).slice(0, 10)
        if (flatLeadInEndDay && d <= flatLeadInEndDay) return false
        return true
      }
      const day = String(tx.date).slice(0, 10)
      if (day !== startDay) return false
      if ((tx.type || '').toUpperCase() !== 'DEPOSIT') return false
      return !startDayDepositAlreadyIn(tx)
    }).map((tx) => {
      const day = String(tx.date).slice(0, 10)
      const hit = measuredData.find((p) => new Date(p.ts).toISOString().slice(0, 10) === day)
      // El TWR exige flujo estrictamente posterior al arranque. Un depósito
      // del mismo día que el primer punto, si hay que netearlo, se fecha un
      // instante después para que caiga en el tramo donde el saldo salta.
      const aligned = hit ? hit.ts : new Date(tx.date).getTime()
      return { ...tx, ts: Math.max(aligned, startTs + 1) }
    })
  })()
  const netFlowsAfterStart = windowFlows.reduce((sum, tx) => {
    const raw = Number(tx.totalAmount ?? tx.amount ?? 0) || 0
    const amt = convert ? convert(raw, tx.currency || 'USD', baseCurrency || 'USD') : raw
    return sum + ((tx.type || '').toUpperCase() === 'WITHDRAWAL' ? -amt : amt)
  }, 0)
  const headerInvestedBase = windowFlows.length > 0 ? firstVal + netFlowsAfterStart : investedBase
  const windowGrowth = computeWindowGrowth({ firstVal, lastVal, investedBase: headerInvestedBase, entryFeesInScope, weightedNewCapital: contributionLine ? contributionLine.weightedNewCapital : null })
  // computeWindowGrowth no suma un retiro de vuelta (el capital nuevo no baja
  // de cero). El $ del encabezado sí: fin − inicio − (depósitos − retiros),
  // más la comisión de entrada cuyo depósito de apertura sí se neteó, para
  // no cobrarla como pérdida. Misma lista de flujos que el TWR.
  const feesNetted = windowFlows.some((tx) => tx._source === 'manual_new_account') ? entryFeesInScope : 0
  const headerDisplayAbs = windowFlows.length > 0
    ? (lastVal - firstVal - netFlowsAfterStart + feesNetted)
    : windowGrowth.displayAbs
  // Punto 1 de la auditoria del 30 oct: en DAY de la vista "Todas" la tarjeta
  // HOY (computeDayChange) y este encabezado median dos cosas distintas
  // (cambio de cotizacion por posicion contra la diferencia entre dos puntos
  // de la serie). Hay UNA sola definicion de "hoy": la de la tarjeta. Con
  // una institucion seleccionada la tarjeta no aplica (es del portafolio
  // entero), asi que ahi queda el calculo de la serie.
  const useCardDay = period === 'DAY' && shownInst === 'ALL' && dayChange && Number.isFinite(dayChange.abs)
  // FASE SK/SL (aprobado por el usuario: el % de una cuenta conciliada es TWR
  // en TODOS los rangos, como lo muestra su broker). AÑO/MES/TODO encadenan
  // los retornos mensuales; el resto corta en los flujos y usa la serie
  // calibrada donde el mes no cae entero. El monto ($) sigue siendo el de
  // computeWindowGrowth: ganancia sin contar aportes.
  const ledgerTailPending = ledgerMode && !useCardDay && isLedgerTailPending({
    ledgerAccount,
    loading,
    shapeFor,
    shownInst,
    scopedItems,
  })
  const ledgerTwr = ledgerMode && !useCardDay && !ledgerTailPending && ledgerPack?.twr?.pct != null ? ledgerPack.twr : null
  const seriesTwr = !useCardDay && !ledgerMode
    ? (shownInst === 'ALL' && (period === 'YTD' || (period === 'ALL' && ytdStartTs && chartData[0] && Math.floor(chartData[0].ts / 86400000) === Math.floor(Number(ytdStartTs) / 86400000))) && returnYTD != null && isFinite(returnYTD)
      ? returnYTD
      : shownInst === 'ALL' && period === 'MTD' && returnMTD != null && isFinite(returnMTD)
      ? returnMTD
      : computeSeriesTWR({
          series: measuredData,
          transactions: windowFlows,
          items: scopedItems,
          convert,
          baseCurrency,
          feeAddbackTotal: entryFeesInScope,
        })?.pct ?? null)
    : null
  const growthPct = useCardDay
    ? dayChange.pct
    : ledgerTailPending
    ? null
    : ledgerTwr
    ? ledgerTwr.pct
    : (seriesTwr != null && isFinite(seriesTwr) ? seriesTwr : windowGrowth.growthPct)
  const rawDisplayAbs = useCardDay ? dayChange.abs : headerDisplayAbs
  const displayAbs = Number.isFinite(rawDisplayAbs) && Math.abs(rawDisplayAbs) < 0.005 ? 0 : rawDisplayAbs
  const rawGrowthPct = growthPct
  const shownGrowthPct = rawGrowthPct != null && Number.isFinite(rawGrowthPct) && Math.abs(rawGrowthPct) < 0.005 ? 0 : rawGrowthPct
  const yearJustStarted = period === 'YTD' && chartData.length >= 2
    && (chartData[chartData.length - 1].ts - chartData[0].ts) < 2 * 86400000
    && displayAbs === 0
    && (shownGrowthPct == null || shownGrowthPct === 0)
  const { newCapitalPrincipal } = windowGrowth
  const lastReturn = activeReturnData.length > 0 ? activeReturnData[activeReturnData.length - 1] : 0
  // Annualized (CAGR) companion for multi-year spans — "+180% ALL" over 6 years is
  // easy to misread as a yearly figure.
  const spanYears = chartData.length > 1 ? (chartData[chartData.length - 1].ts - chartData[0].ts) / (365.25 * 86400000) : 0
  // FASE IX3. Anualiza LA MISMA cantidad que el encabezado, no el crecimiento
  // bruto del saldo. Con `lastVal / firstVal` el acompañante medía la razón
  // cruda entre el primer y el último punto, que en un portafolio que recibió
  // aportes es sobre todo el dinero que metiste: al lado de un encabezado que
  // dice "+14.82% ALL · sin contar $19,063.81 de aportes" imprimía
  // "≈ +76.0%/año", o sea el mismo período anualizado a cinco veces su propio
  // encabezado. Es la misma contradicción de FASE IX2 (un acompañante que no
  // netea lo que su número sí netea), una línea más abajo. Ahora es el espejo
  // exacto de annualizedReturn, que ya hacía lo correcto para las pestañas de
  // rendimiento. Guard de la base (1 + r) > 0: un -100% no tiene raíz real.
  const cagrPct = spanYears > 1.5 && growthPct != null && (1 + growthPct / 100) > 0
    ? (Math.pow(1 + growthPct / 100, 1 / spanYears) - 1) * 100
    : null
  // Same annualized companion for the performance modes: a cumulative "+180%
  // TWR" over 6 years reads as a yearly figure without it. Guard the base
  // (1 + r) > 0 — a −100% cumulative return has no real annualized root.
  const annualizedReturn = spanYears > 1.5 && isFinite(lastReturn) && (1 + lastReturn / 100) > 0
    ? (Math.pow(1 + lastReturn / 100, 1 / spanYears) - 1) * 100
    : null

  const handleSaveSnapshots = useCallback(async () => {
    if (!onSaveSnapshot) return
    const todayStr = calendarToday()
    // Sanity gates: a fat-fingered extra zero or a future date silently corrupts
    // the chart's scale/history. Zero/negative rows also used to "save" and then
    // vanish (the chart filters value>0) with no explanation.
    //
    // FASE NB: el gate juzga con parseAmount, el MISMO lector con el que se
    // guarda tres lineas abajo. Antes juzgaba con parseFloat: "0,5" (coma
    // decimal, el teclado en espanol) daba 0 y se rechazaba aunque el guardado
    // la leia perfecta, o sea el gate y el escritor discrepaban sobre la misma
    // fila. Y una fila invalida entre varias validas se DESCARTABA en
    // silencio: ahora se rehusa el lote entero nombrando cuantas, porque
    // guardar un subconjunto sin decirlo se lee como "todo guardado".
    const filled = snapshotRows.filter(r => r.date || String(r.value ?? '').trim() !== '')
    const valid = filled.filter(r => {
      const v = parseAmount(r.value)
      return r.date && r.date <= todayStr && isFinite(v) && v > 0
    })
    if (valid.length === 0 || valid.length < filled.length) {
      const bad = filled.length - valid.length
      setFetchError(valid.length === 0
        ? t('Revisa las filas: fecha pasada y valor mayor a 0.', 'Check the rows: past date and value above 0.')
        : t(`No se guardó nada: ${bad} ${bad === 1 ? 'fila necesita' : 'filas necesitan'} fecha pasada y valor mayor a 0.`,
            `Nothing was saved: ${bad} ${bad === 1 ? 'row needs' : 'rows need'} a past date and a value above 0.`))
      return
    }
    setSnapshotSaving(true)
    try {
      for (const row of valid) {
        // parseAmount y no parseFloat: este campo archiva un valor historico
        // del patrimonio, asi que '25.000' leido como 25 se guarda mal para
        // siempre en un doc de snapshot.
        const raw = parseAmount(row.value)
        const inUSD = (baseCurrency !== 'USD' && convert) ? convert(raw, baseCurrency, 'USD') : raw
        await onSaveSnapshot({
          date: row.date,
          totalActivosUSD: inUSD,
          totalDebtUSD: 0,
          netWorthUSD: inUSD,
          baseCurrency: baseCurrency || 'USD',
          _rawValue: raw,
          _rawCurrency: baseCurrency || 'USD',
          _source: 'manual',
        })
      }
      setShowSnapshotImport(false)
      setSnapshotRows([{ date: '', value: '' }])
    } catch (err) {
      console.error('[chart] manual snapshot save failed:', err)
      setFetchError(t('Error guardando: algunos valores pueden haberse guardado.', 'Save failed: some rows may have been saved.'))
    } finally {
      // Without this, a mid-batch failure left the button stuck on "..."
      setSnapshotSaving(false)
    }
  }, [snapshotRows, onSaveSnapshot, baseCurrency, convert])

  const periodSelector = (
    // Una sola fila, también en el teléfono. El modo compacto aprieta el
    // padding y la letra para que las nueve opciones quepan sin cortarse.
    <SegmentedTabs
      variant="range"
      compact={chartWidth < 480}
      tabs={periods.map((p) => ({ key: p, label: lang === 'es' ? ({ DAY: 'HOY', '1W': '1S', MTD: 'MES', YTD: 'AÑO', '1Y': '1A', ALL: 'TODO', CUSTOM: 'Rango' }[p] || p) : (p === 'CUSTOM' ? 'Range' : p) }))}
      value={period}
      onChange={(p) => {
        setPeriod(p)
        setShowCustomRange(p === 'CUSTOM')
      }}
      deps={[lang, periods.length]}
      ariaLabel={t('Período', 'Period')}
    />
  )

  const hp = hoverIdx != null && geo ? geo.points[hoverIdx] : null
  const hd = hoverIdx != null ? chartData[hoverIdx] : null
  useLayoutEffect(() => {
    const box = chartBoxRef.current
    const tip = tipRef.current
    if (!box || !tip || hoverIdx == null) return
    const br = box.getBoundingClientRect()
    const tr = tip.getBoundingClientRect()
    setTipBox((prev) => (
      prev.w === tr.width && prev.h === tr.height && prev.boxW === br.width && prev.boxH === br.height
        ? prev
        : { w: tr.width, h: tr.height, boxW: br.width, boxH: br.height }
    ))
  }, [hoverIdx, hd?.value, chartWidth, chartHeight, shownMode])

  const seriesPending = !ledgerMode && historyKey !== `${shownInst}|${period}`
  if ((loading || seriesPending) && chartData.length < 2) {
    return (
      <div className="card p-4 sm:p-5">
        <div className="flex items-center justify-center min-h-[260px]">
          <div className="flex items-center gap-2 text-slate-500 text-sm">
            <BusyRing size="16px" />
            {t('Cargando datos...', 'Loading data...')}
          </div>
        </div>
      </div>
    )
  }

  if (fetchError && chartData.length < 2) {
    return (
      <div className="card p-4 sm:p-5">
        <ErrorState
          title={t('Error cargando gráfico', 'Error loading chart')}
          message={fetchError}
          onRetry={fetchHistory}
          lang={lang}
        />
      </div>
    )
  }

  if (chartData.length < 2) {
    return (
      <div className="card p-4 sm:p-5">
        <div className="flex flex-col items-center justify-center min-h-[200px] gap-2 text-slate-500 text-sm">
          {period === 'DAY' ? (
            <>
              <p>{t('Sin datos intradía: el mercado puede estar cerrado.', 'No intraday data: market may be closed.')}</p>
              <button onClick={() => setPeriod('1W')} className="text-xs" style={{ color: 'var(--accent-blue-text)' }}>
                {t('Ver última semana', 'View last week')}
              </button>
            </>
          ) : (
            <p>{t('Agrega activos para ver la gráfica.', 'Add assets to see the chart.')}</p>
          )}
        </div>
        <div className="flex justify-center mt-2">{periodSelector}</div>
      </div>
    )
  }

  return (
    <div ref={containerRef} className="card p-4 sm:p-5" data-chart-first-ts={chartData[0]?.ts ?? ''} data-chart-first-value={chartData[0]?.value ?? ''} data-chart-second-ts={chartData[1]?.ts ?? ''} data-chart-points={chartData.length}>
      {/* Tab bar: Value | Performance TWR | Performance MWR (FASE FP).
          Value is untouched. TWR is the frozen anchored series and the
          default return view (the strategy's return, IBKR's headline
          methodology); MWR is the money-weighted sibling where the timing
          of the user's own deposits counts. Both run over whatever
          institution scope is selected below. */}
      <div className="flex items-center gap-4 mb-4 flex-wrap">
        {/* Era el TERCER lenguaje de pestaña de la pantalla (subrayado), al lado
            de las pastillas de Análisis y de Asignación. Mismo primitivo; qué
            hace cada modo no cambia. */}
        <SegmentedTabs
          tabs={[
            { key: 'value', label: t('Valor', 'Value') },
            ...(PERF_TABS_ENABLED ? [
              { key: 'performance', label: t('Rendimiento TWR', 'Performance TWR'),
                title: t('Retorno ponderado por tiempo: mide la estrategia, ignora el timing de tus aportes', 'Time-weighted return: measures the strategy, ignores the timing of your contributions') },
              { key: 'performance-mwr', label: t('Rendimiento MWR', 'Performance MWR'),
                title: t('Retorno ponderado por dinero: tu rendimiento real, el timing de tus aportes cuenta', 'Money-weighted return: your actual return, the timing of your contributions counts') },
            ] : []),
          ]}
          value={viewMode}
          onChange={setViewMode}
          deps={[lang]}
          ariaLabel={t('Qué muestra la gráfica', 'What the chart shows')}
        />
        <div className="ml-auto flex items-center gap-2">
          {shownMode === 'value' && contributionLine && (
            <button onClick={() => setShowContributions(!showContributions)}
              className="px-2 py-1 text-xs font-medium rounded-md transition-all"
              style={showContributions ? { backgroundColor: 'var(--text-primary)', color: 'var(--text-on-primary)' } : { color: 'var(--text-secondary)' }}
              title={t('Compara con cuánto dinero has puesto en total (línea punteada), aparte de cuánto vale hoy', 'Compares against how much money you\'ve put in total (dotted line), separate from what it\'s worth today')}>
              {t('Invertido', 'Invested')}
            </button>
          )}
        </div>
      </div>

      {/* Institution filter: selecting one sums its holdings (e.g. bond + the
          cash account it pays into) into a single combined line. */}
      {institutions.length > 1 && (
        <div className="relative mb-3">
        <div ref={instFade.ref} className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1" style={{ scrollbarWidth: 'none', ...instFade.maskStyle }}>
          <button onClick={() => { setSelectedInst('ALL'); setHoverIdx(null) }}
            className="shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all border"
            style={selectedInst === 'ALL'
              ? { backgroundColor: 'var(--text-primary)', color: 'var(--text-on-primary)', borderColor: 'var(--text-primary)' }
              : { backgroundColor: 'var(--bg-canvas)', color: 'var(--text-secondary)', borderColor: 'var(--border-hairline)' }}>
            {t('Todas', 'All')}
          </button>
          {institutions.map((inst) => (
            <button key={inst.key} onClick={() => { setSelectedInst(inst.key); setHoverIdx(null) }}
              className="shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all border"
              style={selectedInst === inst.key
                ? { backgroundColor: 'var(--text-primary)', color: 'var(--text-on-primary)', borderColor: 'var(--text-primary)' }
                : { backgroundColor: 'var(--bg-canvas)', color: 'var(--text-secondary)', borderColor: 'var(--border-hairline)' }}>
              {inst.name}
              <span className="ml-1.5 opacity-70">{formatCompact(inst.value, baseCurrency)}</span>
            </button>
          ))}
        </div>
        {/* FASE RD: el difuminado solo se leía como un chip cortado (PRUEBA a
            768 px). La flecha dice que hay más y desplaza la fila al tocarla;
            solo aparece mientras de verdad queda contenido escondido. */}
        {instFade.fade.right && (
          <button type="button" onClick={() => instFade.scrollBy(1)}
            aria-label={t('Ver más instituciones', 'Show more institutions')}
            className="absolute right-0 top-0 h-[30px] w-7 flex items-center justify-center rounded-full border shadow-sm"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--card-border)', color: 'var(--text-secondary)' }}>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
        {instFade.fade.left && (
          <button type="button" onClick={() => instFade.scrollBy(-1)}
            aria-label={t('Ver instituciones anteriores', 'Show previous institutions')}
            className="absolute left-0 top-0 h-[30px] w-7 flex items-center justify-center rounded-full border shadow-sm"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--card-border)', color: 'var(--text-secondary)' }}>
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        )}
        </div>
      )}

      {/* Con muchas instituciones el scroll no alcanza para encontrarlas
          todas sin buscar: se ofrece además la lista completa en un popover.
          Vive FUERA del contenedor scrolleable a propósito — overflow-x:auto
          sin overflow-y declarado se computa como overflow-y:auto también
          (la misma regla de CSS que ya mordió al Spreadsheet en FASE FA), así
          que un panel absoluto adentro quedaría recortado por ese scroll. */}
      {institutions.length > INST_OVERFLOW_THRESHOLD && (
        <div className="relative -mt-2 mb-3" ref={instPickerRef}>
          <button onClick={() => setShowInstPicker((v) => !v)}
            className="text-xs font-medium underline transition-colors"
            style={{ color: 'var(--accent-blue-text)' }}>
            {t(`Ver las ${institutions.length} instituciones`, `View all ${institutions.length} institutions`)}
          </button>
          {showInstPicker && (
            <div className="absolute left-0 top-full mt-1 z-20 w-64 max-h-72 overflow-y-auto rounded-lg border shadow-lg"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--card-border)' }}>
              <button onClick={() => { setSelectedInst('ALL'); setHoverIdx(null); setShowInstPicker(false) }}
                className="w-full text-left px-3 py-2 text-xs font-medium transition-colors"
                style={selectedInst === 'ALL'
                  ? { color: 'var(--accent-blue-text)', backgroundColor: 'var(--bg-card-hover)' }
                  : { color: 'var(--text-secondary)' }}>
                {t('Todas', 'All')}
              </button>
              {institutions.map((inst) => (
                <button key={inst.key}
                  onClick={() => { setSelectedInst(inst.key); setHoverIdx(null); setShowInstPicker(false) }}
                  className="w-full text-left px-3 py-2 text-xs font-medium transition-colors flex items-center justify-between gap-2"
                  style={selectedInst === inst.key
                    ? { color: 'var(--accent-blue-text)', backgroundColor: 'var(--bg-card-hover)' }
                    : { color: 'var(--text-secondary)' }}>
                  <span className="truncate">{inst.name}</span>
                  <span className="shrink-0 opacity-70">{formatCompact(inst.value, baseCurrency)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Header stats */}
      {/* El encabezado se atenúa junto con la gráfica: dejar el número VIEJO
          nítido al lado de una gráfica atenuada se lee como si ese número ya
          fuera el nuevo. */}
      <div className="transition-opacity duration-200"
        style={switching ? { opacity: 0.45 } : undefined}>
      {shownMode === 'value' ? (
        <div className="mb-3">
          {/* Desde FASE LU esta serie mide SOLO ACTIVOS (la deuda salio del
              universo entero), mientras el hero de arriba muestra el patrimonio
              NETO: dos cifras grandes a una pantalla de distancia que difieren
              por la deuda, sin que nada dijera por que. El rotulo solo aparece
              cuando HAY deudas; sin ellas los dos universos son identicos y la
              aclaracion seria ruido. Mismo criterio que el rotulo de aportes de
              FASE IX2: cero contacto con el numero. */}
          {/* Solo presentacion: una cifra de 15+ caracteres no cabe a ~370px con
              text-3xl y se salia de la tarjeta; baja el tamano segun el largo,
              igual que el hero de NetWorthCard. Cero contacto con el numero. */}
          <p className={`${(() => {
            const len = formatCurrency(hd ? hd.value : currentTotal).length
            return len > 17 ? 'text-lg sm:text-2xl' : len > 13 ? 'text-2xl sm:text-3xl' : 'text-3xl'
          })()} font-medium font-mono tabular-nums max-w-full break-words`} style={{ color: 'var(--text-primary)' }}>
            {formatCurrency(hd ? hd.value : currentTotal)}
            {debtIds.size > 0 && (
              <span className="text-xs text-slate-500 font-sans font-normal ml-2">{t('solo activos', 'assets only')}</span>
            )}
          </p>
          <div className="text-sm mt-0.5 flex items-center flex-wrap gap-x-1" style={{ color: displayAbs >= 0 ? 'var(--accent-green)' : 'var(--text-negative)' }}>
            <span className="font-mono tabular-nums"
              title={t('Cambio del valor en este periodo, sin contar aportes. El YTD del encabezado pondera los aportes por tiempo, por eso el % puede diferir.', 'Change in value over this period, net of contributions. The header YTD weights contributions by time, so the % can differ.')}>
              {displayAbs >= 0 ? '+' : ''}{formatCurrency(displayAbs)}
              {ledgerTailPending
                ? ` (${t('calculando…', 'calculating…')})`
                : shownGrowthPct != null && ` (${shownGrowthPct >= 0 ? '+' : ''}${shownGrowthPct.toFixed(2)}%)`}
            </span>
            {/* Never claim "this year" when the measured window starts at the first
                real data point instead of January. */}
            <span className="inline-flex items-center text-slate-500">
              {/* FASE RZ: todos los rangos dicen desde qué fecha miden (la del
                  primer punto visible), en vez de "1W"/"1M"/"ALL" pelados. */}
              {period === 'DAY'
                ? t('hoy', 'today')
                : period === 'YTD'
                  ? t('este año', 'this year')
                  : (ledgerMode && ledgerPack?.points?.[0]?.d)
                  ? `${t('desde', 'since')} ${formatDate(ledgerPack.points[0].d)}`
                  : (valueRebasedFrom || chartData[0]?.ts)
                  ? `${t('desde', 'since')} ${formatDate(new Date(valueRebasedFrom || chartData[0].ts).toISOString())}`
                  : t('en el periodo', 'in this period')}
              <span className="inline-flex -my-2.5 -ml-1">
                <InfoButton
                  onClick={() => setReturnInfoOpen(true)}
                  expanded={returnInfoOpen}
                  label={t('Cómo se lee este cambio', 'How to read this change')}
                />
              </span>
            </span>
            {/* FASE IX2. Este rótulo decía "incluye depósitos" y el comentario que
                tenía encima decía "raw NAV delta - deposits count as growth here",
                pero el número que está a su lado es `displayAbs`, y desde FASE EC
                computeWindowGrowth le RESTA el capital nuevo (growthAbs -
                newCapitalPrincipal). O sea el rótulo afirmaba lo contrario de lo
                que imprime: una vista de 1 año cuya línea va de ~$12.5K a ~$27.2K
                encabezaba "-$1,257.95 · incluye depósitos", que solo se puede leer
                como que algo está roto. Lo que de verdad pasó es que la ventana
                trajo ~$15K de aportes y el portafolio, sin contarlos, perdió eso.
                Ahora el rótulo dice qué se descontó, y solo aparece cuando de
                verdad se descontó algo (sin aportes en la ventana no hay nada que
                aclarar). Cero contacto con el número: la fórmula no se tocó. */}
          </div>
          {yearJustStarted && (
            <p className="text-caption mt-1" style={{ color: 'var(--text-muted)' }}>
              {t('El año acaba de empezar', 'The year just started')}
            </p>
          )}
        </div>
      ) : (
        <div className="mb-3">
          <p className="text-3xl font-bold font-mono tabular-nums flex items-center gap-2" style={{ color: lastReturn >= 0 ? 'var(--accent-green)' : 'var(--text-negative)' }}>
            {lastReturn >= 0 ? '+' : ''}{(hoverIdx != null && activeReturnData[hoverIdx] != null ? activeReturnData[hoverIdx] : lastReturn).toFixed(2)}%
            {/* Mode chip inline with the number — the tiny caption below was easy
                to miss, and an unlabeled return % invites misreading. Since FASE
                FP the chip matches the ACTIVE tab: the frozen anchored series
                (chained sub-periods, IBKR's methodology) is TWR; the sibling
                money-weighted tab is MWR. */}
            <span className="text-xs font-sans font-semibold px-1.5 py-0.5 rounded" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-tertiary)' }}
              title={shownMode === 'performance-mwr'
                ? t('Retorno ponderado por dinero (Dietz modificado): el timing de tus aportes cuenta, igual que el MWR de tu broker', 'Money-weighted return (Modified Dietz): the timing of your contributions counts, same as your broker\'s MWR')
                : t('Retorno ponderado por tiempo: cadena el retorno de cada sub-período, la misma metodología que usa tu broker', 'Time-weighted return: chains each sub-period\'s return, the same methodology your broker uses')}>
              {shownMode === 'performance-mwr' ? 'MWR' : 'TWR'}
            </span>
          </p>
          <div className="flex items-center gap-3 mt-0.5">
            <span className="text-sm text-slate-400">
              {perfRebasedFrom
                ? `${t('Retorno desde', 'Return since')} ${formatDate(new Date(perfRebasedFrom).toISOString())}`
                : period === 'YTD' ? t('Retorno total del año', 'Total return this year') : period === 'DAY' ? t('Retorno hoy', 'Return today') : `${t('Retorno', 'Return')} ${period}`}
            </span>
            <span className="text-xs text-slate-600">
              {shownMode === 'performance-mwr'
                ? t('Tu rendimiento real: el timing de tus aportes cuenta', 'Your actual return: the timing of your contributions counts')
                : t('El rendimiento de la estrategia: ignora el timing de tus aportes', 'The strategy\'s return: ignores the timing of your contributions')}
            </span>
          </div>
        </div>
      )}
      </div>


      {/* FASE HJ: el fetch de historial falló pero la gráfica igual se dibuja
          desde snapshots. Antes esto era 100% silencioso (el EmptyState de
          error solo aparece con la gráfica vacía) y el usuario no tenía forma
          de saber que la serie estaba incompleta. */}
      {/* Este es literalmente la firma de `InlineNotice`: aviso ámbar compacto
          dentro de una card, con una salida para reintentar. El comentario de
          cabecera de ese componente ya nombraba a este archivo como uno de los
          dos originales duplicados a mano. */}
      {fetchError && chartData.length >= 2 && (
        <InlineNotice
          tone="warn"
          actionLabel={t('Reintentar', 'Retry')}
          onAction={fetchHistory}
          className="mb-3"
        >
          {t('Historial de mercado incompleto esta sesión: la línea puede tener huecos.', 'Market history incomplete this session: the line may have gaps.')}
        </InlineNotice>
      )}

      {/* La caída máxima es un HECHO del período, no una alarma: toda gráfica de
          patrimonio con historia suficiente tiene una, y venía envuelta en la
          misma caja roja con borde que la app usa para un error que hay que
          atender. Dos razones para sacarla de ahí. La de producto: en esta app
          el rojo está reservado para algo grave (`lib/toastStyle.js`), y esto es
          una estadística descriptiva. La dura: Chartability (POUR-CAF, EuroVis
          2022) pide limitar las áreas rojas prominentes por riesgo de
          fotosensibilidad, no por gusto.

          Pasa a ser una línea de anotación bajo el encabezado. El porcentaje y
          las dos fechas se conservan íntegros: no se quita información, cambia
          dónde y con qué peso se dice. */}
      {shownMode === 'value' && drawdown && (
        <p className="text-caption mb-3 flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
          <span aria-hidden="true">↓</span>
          <span>
            {t('Mayor caída', 'Largest drop')}{' '}
            <span className="font-mono tabular-nums">
              −{drawdown.pct.toFixed(1)}%
            </span>
            <span className="ml-1">
              · {drawdownRangeLabel(chartData[drawdown.start], chartData[drawdown.end], lang)}
            </span>
          </span>
        </p>
      )}

      {/* Short-history notice: real broker NAV starts well after Jan 1. The Value
          view shows a labeled estimate before that date; the Performance view is
          rebased to the real region (IBKR's own convention). Two remedies, not
          one: widen the sync window (IBKR only — other brokers have no history
          API at all) for the API-synced estimate, or upload a file with the full
          history for whatever the sync can't reach (multi-year "ALL" in
          particular, which 365 days never covers). Dismissible per (broker,
          anchor date): re-syncing with MORE real history changes the anchor and
          un-dismisses it, instead of hiding a newer, more actionable message.

          Requires a SYNCED BROKER in scope (`primaryBrokerId != null`). Every
          remedy this notice offers is a broker action — widen a Flex Query
          period, upload the broker's export — so on a scope with no synced
          broker at all (a manually-typed bond and its cash account, say) it had
          nothing true to say and said it anyway: `primaryBrokerId == null` used
          to fall into the IBKR branch, so a manual IDC bond got told to go fix
          its "Flex Queries → Period", plus a forensic line counting IBKR XML
          sections it never had. A manual asset held flat between its own tracked
          events is not a broker sync gap, and pointing at IBKR to fix it is just
          wrong (FASE DV). */}
      {(period === 'YTD' || period === 'ALL') && !apiTransactional && firstRealTs != null && chartData.length > 1
        && !estimateNoticeDismissed && primaryBrokerId != null
        && firstRealTs > calendarYearStartTs() + 45 * 86400000
        && (isPerf || valueTrimFrom != null) && (
        <div className="relative flex items-start gap-2 px-2.5 py-1.5 pr-7 rounded-lg text-xs mb-3"
          style={{ backgroundColor: 'var(--alert-info-bg)', border: '1px solid var(--alert-info-border)', color: 'var(--alert-info-icon)' }}>
          <span>ℹ</span>
          <span>
            {/* The account is named FIRST and in bold: with many assets on this
                chart, "which of my accounts is this about?" is the question the
                notice has to answer before anything else. */}
            <span className="font-semibold">{estimateScopeLabel || t('Tu broker', 'Your broker')}: </span>
            {isPerf
              ? t(`el retorno se mide desde ${formatDate(new Date(firstRealTs).toISOString())}, el primer día con datos reales de esta cuenta (igual que haría IBKR con una cuenta nueva).`,
                  `return is measured from ${formatDate(new Date(firstRealTs).toISOString())}, the first day with real data for this account (just like IBKR would for a new account).`)
              : t(`datos reales desde ${formatDate(new Date(firstRealTs).toISOString())}; antes es un estimado.`,
                  `real data starts ${formatDate(new Date(firstRealTs).toISOString())}; earlier values are an estimate.`)}
            {' '}
            {primaryBrokerId === 'ibkr'
              ? t('En IBKR: Flex Queries → tu query → Period → "Last 365 Calendar Days", y vuelve a sincronizar.',
                  'In IBKR: Flex Queries → your query → Period → "Last 365 Calendar Days", then sync again.')
              : t('Este broker no sincroniza historial por API: la única forma de tener el año completo es subir tu archivo.',
                  'This broker doesn\'t sync history via API: uploading your file is the only way to get the full year.')}
            {' '}
            {t('¿Querés tu historial COMPLETO ya, sin depender de eso?', 'Want your FULL history right now, without depending on that?')}
            {onImportBroker && (
              <button onClick={() => onImportBroker(primaryBrokerId)}
                className="block mt-1.5 px-2 py-1 rounded-md text-[11px] font-medium"
                style={{ backgroundColor: 'var(--alert-info-icon)', color: 'var(--bg-card)' }}>
                {t('Subir historial completo (archivo)', 'Upload full history (file)')}
              </button>
            )}
            {/* The escape hatch for history that exists only as an image. IBKR's
                PortfolioAnalyst is the one view that reaches account inception and
                its dashboard offers no download, so for many users a screenshot is
                genuinely all there is. The import modal carries a prompt that turns
                that picture into the history sheet we can read. */}
            {onImportBroker && (
              <span className="block mt-1 text-[10px] opacity-80">
                {t('¿Tu historial solo existe como captura (ej. PortfolioAnalyst)? Ahí mismo hay un prompt para convertirla en archivo.',
                   'History only exists as a screenshot (e.g. PortfolioAnalyst)? There is a prompt in there to turn it into a file.')}
              </span>
            )}
            {/* Persistent forensic line: raw per-section counts from the last sync's
                XML vs what got imported. Survives the transient toast so ANY
                screenshot of this banner pins down where the data stops flowing.
                IBKR-only (Flex Query XML sections) — showing it under a different
                broker's notice would reference sections that broker doesn't have. */}
            {primaryBrokerId === 'ibkr' && ibkrSyncSummary?.sections && (
              <span className="block mt-1.5 font-mono text-[10px] opacity-80">
                {t('Último sync', 'Last sync')} {ibkrSyncSummary.at ? formatDate(ibkrSyncSummary.at) : ''}: XML{' '}
                {ibkrSyncSummary.sections.trades ?? 0} trades, {ibkrSyncSummary.sections.cashTransactions ?? 0} cash tx,{' '}
                {ibkrSyncSummary.sections.equitySummary ?? 0} NAV, {ibkrSyncSummary.sections.cashReport ?? 0} cash rep ·{' '}
                {t('importado', 'imported')}: {ibkrSyncSummary.trades ?? 0} trades, {(ibkrSyncSummary.flows ?? 0) + (ibkrSyncSummary.dividends ?? 0)} {t('flujos', 'flows')}, {ibkrSyncSummary.equityDays ?? 0} {t('días NAV', 'NAV days')}
              </span>
            )}
          </span>
          <button onClick={dismissEstimateNotice} aria-label={t('Cerrar aviso', 'Close notice')}
            className="absolute top-1 right-1 w-6 h-6 flex items-center justify-center rounded-md opacity-60 hover:opacity-100 transition-opacity"
            style={{ color: 'var(--alert-info-icon)' }}>
            &times;
          </button>
        </div>
      )}

      {/* Chart. Mientras el recálculo está en vuelo se atenúa en vez de
          congelarse: la pestaña ya se marcó, así que esto dice "sí, va a
          cambiar" sin mentir sobre qué se está viendo (lo dibujado sigue
          siendo la vista anterior, completa y coherente, hasta que la nueva
          esté lista). `pointer-events-none` evita que el hover lea la serie
          vieja mientras tanto. */}
      {geo && (
        <div ref={chartBoxRef} className="relative transition-opacity duration-200"
          style={switching ? { opacity: 0.45, pointerEvents: 'none' } : undefined}>
          <svg role="img" aria-label={t('Gráfico de crecimiento del portafolio', 'Portfolio growth chart')} viewBox={`0 0 ${width} ${chartHeight}`} className="w-full" preserveAspectRatio="xMidYMid meet"
            onMouseLeave={() => setHoverIdx(null)}
            onTouchEnd={() => setHoverIdx(null)}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              const mx = ((e.clientX - rect.left) / rect.width) * width
              if (geo.points.length === 0) return
              let lo = 0, hi = geo.points.length - 1
              while (lo < hi - 1) {
                const mid = (lo + hi) >> 1
                if (geo.points[mid].x < mx) lo = mid; else hi = mid
              }
              setHoverIdx(Math.abs(geo.points[lo].x - mx) <= Math.abs(geo.points[hi].x - mx) ? lo : hi)
            }}
            onTouchMove={(e) => {
              const touch = e.touches[0]
              if (!touch) return
              const rect = e.currentTarget.getBoundingClientRect()
              const mx = ((touch.clientX - rect.left) / rect.width) * width
              if (geo.points.length === 0) return
              let lo = 0, hi = geo.points.length - 1
              while (lo < hi - 1) {
                const mid = (lo + hi) >> 1
                if (geo.points[mid].x < mx) lo = mid; else hi = mid
              }
              setHoverIdx(Math.abs(geo.points[lo].x - mx) <= Math.abs(geo.points[hi].x - mx) ? lo : hi)
            }}>

            {/* Y-axis grid lines and labels. In performance mode a tick can land a
                few px from the dedicated "0%" baseline label — skip its text (keep
                the gridline) so the two never collide ("-1.20%" over "0%"). */}
            {/* Rótulo de unidad: la moneda (o el "%") se dice una vez, arriba del
                eje, en vez de repetirse en cada marca. */}
            <text x={0} y={11} textAnchor="start" fill="var(--text-muted)" fontSize="10" fontWeight="600" className="font-mono">
              {isPerf ? '%' : (baseCurrency || 'USD')}
            </text>

            {geo.yTicks.map((tk, i) => {
              const collidesWithBaseline = isPerf && Math.abs(tk.y - geo.baselineY) < 12
              return (
                <g key={i}>
                  <line x1={pad.left} y1={tk.y} x2={width - pad.right} y2={tk.y} stroke="var(--border-hairline)" strokeOpacity="0.55" />
                  {!collidesWithBaseline && (
                    <text x={pad.left - 8} y={tk.y + 4} textAnchor="end" fill="var(--text-muted)" fontSize="10" className="font-mono"
                      style={{ fontVariantNumeric: 'tabular-nums lining-nums', fontFamily: "'IBM Plex Mono', monospace" }}>
                      {isPerf
                        ? `${tk.val > 0 ? '+' : ''}${tk.val.toFixed(pctDecimals(tk.step))}`
                        : formatAxisTick(tk.val, tk.step, baseCurrency, { symbol: false, exactSteps: tk.nice })}
                    </text>
                  )}
                </g>
              )
            })}

            {shownMode === 'value' ? (
              <>
                <defs>
                  <linearGradient id="grad-value" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent-brand)" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="var(--accent-brand)" stopOpacity="0" />
                  </linearGradient>
                  {splitIdx > 0 && (
                    <>
                      <clipPath id="clip-estimate-value">
                        <rect x={pad.left} y={pad.top} width={Math.max(0, geo.points[splitIdx].x - pad.left)} height={chartHeight - pad.top - pad.bottom} />
                      </clipPath>
                      <clipPath id="clip-real-value">
                        <rect x={geo.points[splitIdx].x} y={pad.top} width={Math.max(0, width - pad.right - geo.points[splitIdx].x)} height={chartHeight - pad.top - pad.bottom} />
                      </clipPath>
                    </>
                  )}
                </defs>

                {/* Drawdown shaded zone. En neutro, no en rojo: la banda marca
                    DÓNDE ocurrió la mayor caída, que es orientación, y pintarla
                    del color de error decía que ese tramo está mal. */}
                {drawdown && geo.points[drawdown.start] && geo.points[drawdown.end] && (() => {
                  const bx = geo.points[drawdown.start].x
                  const bw = geo.points[drawdown.end].x - geo.points[drawdown.start].x
                  return (
                    <>
                      <rect
                        x={bx}
                        y={pad.top}
                        width={bw}
                        height={chartHeight - pad.top - pad.bottom}
                        fill="var(--text-muted)" opacity="0.07" rx="2" />
                      {/* La banda sin rotulo se leia como un glitch de render: la
                          unica conexion con la linea "Mayor caida del periodo"
                          de arriba era deducirla de las fechas. Mismo lenguaje
                          que el rotulo "datos reales" del tramo estimado; solo
                          cuando la banda es lo bastante ancha para que quepa. */}
                      {bw >= 64 && (
                        <text x={bx + bw / 2} y={chartHeight - pad.bottom - 6} textAnchor="middle"
                          fill="var(--text-muted)" fontSize="9" opacity="0.9">
                          {t('mayor caída', 'max drawdown')}
                        </text>
                      )}
                    </>
                  )
                })()}

                {/* Main value area + line. When part of the curve is a reconstruction
                    (today's positions projected backwards), that stretch gets a flat
                    muted-grey fill (not the blue "real value" gradient) plus a dashed
                    grey line, so it reads as an estimate rather than as recorded
                    history even at a glance / small zoom — a blue-on-blue dashed line
                    alone was too subtle to notice. */}
                {(() => {
                  const areaPath = `${polyline(geo.points)} L ${geo.points[geo.points.length - 1].x} ${geo.baselineY} L ${geo.points[0].x} ${geo.baselineY} Z`
                  if (splitIdx <= 0 || splitIdx >= geo.points.length) {
                    return (
                      <>
                        <path key={`a-${shapeKey}`} className="chart-area-fade" d={areaPath} fill="url(#grad-value)" />
                        {/* pathLength="1" normaliza el largo del trazo, así que
                            el dibujado no necesita medir el path con JS: el
                            dasharray es 1 y el offset va de 1 a 0 sirva la serie
                            que sirva. La `key` es lo que lo re-dispara. */}
                        <path key={`l-${shapeKey}`} className="chart-line-draw" pathLength="1"
                          d={polyline(geo.points)} fill="none" stroke="var(--text-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </>
                    )
                  }
                  const splitX = geo.points[splitIdx].x
                  // Flip the label to the left of the divider when there isn't room on
                  // the right (a case just like this one: only the last day or two is
                  // real, so the "real data" side of the split is a thin sliver).
                  const labelOnLeft = (width - pad.right - splitX) < 70
                  return (
                    <>
                      <path d={areaPath} fill="var(--text-muted)" opacity="0.1" clipPath="url(#clip-estimate-value)" />
                      <path d={areaPath} fill="url(#grad-value)" clipPath="url(#clip-real-value)" />
                      <line x1={splitX} y1={pad.top} x2={splitX} y2={chartHeight - pad.bottom} stroke="var(--text-muted)" strokeWidth="1" strokeDasharray="3 3" strokeOpacity="0.6" />
                      <text x={splitX + (labelOnLeft ? -4 : 4)} y={pad.top + 10} textAnchor={labelOnLeft ? 'end' : 'start'} fill="var(--text-muted)" fontSize="9">
                        {t('datos reales →', 'real data →')}
                      </text>
                      {/* El tramo estimado conserva su propio dasharray (es
                          lo que lo marca como estimado), así que ahí el
                          dibujado no se puede usar: se desvanece. */}
                      <path key={`e-${shapeKey}`} className="chart-area-fade" d={polyline(geo.points.slice(0, splitIdx + 1))} fill="none" stroke="var(--text-muted)" strokeWidth="1.5"
                        strokeLinecap="round" strokeLinejoin="round" strokeDasharray="5 4" strokeOpacity="0.7" />
                      <path key={`r-${shapeKey}`} className="chart-line-draw" pathLength="1"
                        d={polyline(geo.points.slice(splitIdx))} fill="none" stroke="var(--text-primary)" strokeWidth="2"
                        strokeLinecap="round" strokeLinejoin="round" />
                    </>
                  )
                })()}

                {/* Contributions line (invested capital) */}
                {contributionGeoPoints && contributionGeoPoints.length >= 2 && showContributions && (
                  <path d={polyline(contributionGeoPoints)} fill="none" stroke="var(--text-muted)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="6 3" opacity="0.5" />
                )}

              </>
            ) : (
              <>
                <defs>
                  <linearGradient id="grad-perf-green" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent-green)" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="var(--accent-green)" stopOpacity="0.02" />
                  </linearGradient>
                  <linearGradient id="grad-perf-red" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--text-negative)" stopOpacity="0.02" />
                    <stop offset="100%" stopColor="var(--text-negative)" stopOpacity="0.3" />
                  </linearGradient>
                  {/* 1px overlap between the clips: the strokeWidth-2 line lost ~1px
                      of each color exactly at the crossover, leaving a visible notch. */}
                  <clipPath id="clip-above-baseline">
                    <rect x={pad.left} y={pad.top} width={geo.cw} height={Math.max(0, geo.baselineY - pad.top + 1)} />
                  </clipPath>
                  <clipPath id="clip-below-baseline">
                    <rect x={pad.left} y={geo.baselineY - 1} width={geo.cw} height={Math.max(0, chartHeight - pad.bottom - geo.baselineY + 1)} />
                  </clipPath>
                </defs>

                <line x1={pad.left} y1={geo.baselineY} x2={width - pad.right} y2={geo.baselineY}
                  stroke="var(--text-muted)" strokeWidth="1" strokeDasharray="6 4" />
                {/* Sin "%": la unidad la dice el rótulo del eje, igual que las
                    demás marcas. Con eje redondo el cero cae EXACTO sobre esta
                    línea, así que la marca de 0 se suprime por colisión y esta
                    etiqueta es la única que lo nombra. */}
                <text x={pad.left - 8} y={geo.baselineY + 4} textAnchor="end" fill="var(--text-muted)" fontSize="10" fontWeight="600"
                  style={{ fontVariantNumeric: 'tabular-nums lining-nums', fontFamily: "'IBM Plex Mono', monospace" }}>0</text>

                <path
                  d={`${polyline(geo.points)} L ${geo.points[geo.points.length - 1].x} ${geo.baselineY} L ${geo.points[0].x} ${geo.baselineY} Z`}
                  fill="url(#grad-perf-green)" clipPath="url(#clip-above-baseline)" />

                <path
                  d={`${polyline(geo.points)} L ${geo.points[geo.points.length - 1].x} ${geo.baselineY} L ${geo.points[0].x} ${geo.baselineY} Z`}
                  fill="url(#grad-perf-red)" clipPath="url(#clip-below-baseline)" />

                <path d={polyline(geo.points)} fill="none" stroke="var(--accent-green)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                  clipPath="url(#clip-above-baseline)" />

                <path d={polyline(geo.points)} fill="none" stroke="var(--text-negative)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                  clipPath="url(#clip-below-baseline)" />
              </>
            )}

            {/* X-axis labels */}
            {!yearJustStarted && resolvedXLabels.map((xl, i) => {
              const first = i === 0
              const last = i === resolvedXLabels.length - 1
              const x = first ? Math.max(xl.x, pad.left) : last ? Math.min(xl.x, width - pad.right) : xl.x
              return (
                <text key={i} x={x} y={chartHeight - 8} textAnchor={first ? 'start' : last ? 'end' : 'middle'} fill="var(--text-muted)" fontSize="10" className="font-mono">{xl.label}</text>
              )
            })}

            {/* Hover crosshair */}
            {hp && (
              <g>
                <line x1={hp.x} y1={pad.top} x2={hp.x} y2={chartHeight - pad.bottom} stroke="var(--text-muted)" strokeWidth="1" strokeDasharray="4 3" />
                <circle cx={hp.x} cy={hp.y} r="4.5"
                  fill={shownMode === 'value' ? 'var(--accent-blue)' : (hp.v >= 0 ? 'var(--accent-green)' : 'var(--text-negative)')}
                  stroke="var(--bg-card)" strokeWidth="2" />
              </g>
            )}
          </svg>

          {/* Hover tooltip. El ancho es el del texto: un left en porcentaje
              cerca del borde dejaba al globo 40px y partía cada cifra. */}
          {hd && hp && (() => {
            const boxW = tipBox.boxW || width
            const boxH = tipBox.boxH || chartHeight
            const tipW = tipBox.w || 132
            const tipH = tipBox.h || 58
            const pointX = (hp.x / width) * boxW
            const pointY = (hp.y / chartHeight) * boxH
            const gap = 10
            const edge = 4
            let left = pointX - tipW / 2
            if (pointX > boxW * 0.62) left = pointX - gap - tipW
            else if (pointX < boxW * 0.38) left = pointX + gap
            left = Math.max(edge, Math.min(left, boxW - tipW - edge))
            let top = pointY - gap - tipH
            if (top < edge) top = pointY + gap
            top = Math.max(edge, Math.min(top, boxH - tipH - edge))
            const day = chartData[hoverIdx]
            let inn = 0
            let out = 0
            if (shownMode === 'value' && day && scopedTransactions) {
              const key = new Date(day.ts).toISOString().slice(0, 10)
              for (const tx of scopedTransactions) {
                if (tx.type !== 'DEPOSIT' && tx.type !== 'WITHDRAWAL') continue
                if (String(tx.date || '').slice(0, 10) !== key) continue
                const raw = Math.abs(Number(tx.totalAmount ?? tx.amount ?? 0)) || 0
                const amt = convert ? convert(raw, tx.currency || 'USD', baseCurrency || 'USD') : raw
                if (tx.type === 'DEPOSIT') inn += amt
                else out += amt
              }
            }
            const flowLine = inn > 0 || out > 0
              ? [
                  inn > 0 ? `${t('Entraron', 'In')} ${shortFlowAmount(inn, baseCurrency)}` : '',
                  out > 0 ? `${t('Salieron', 'Out')} ${shortFlowAmount(out, baseCurrency)}` : '',
                ].filter(Boolean).join(' · ')
              : ''
            return (
              <div
                ref={tipRef}
                className="absolute pointer-events-none z-10 rounded-lg px-2.5 py-1.5 text-xs leading-snug"
                style={{
                  background: 'var(--bg-card)',
                  backdropFilter: 'var(--glass-blur)',
                  WebkitBackdropFilter: 'var(--glass-blur)',
                  border: 'var(--glass-border)',
                  boxShadow: 'var(--shadow-elevated)',
                  left,
                  top,
                  width: 'max-content',
                  maxWidth: Math.max(120, boxW - edge * 2),
                }}
              >
                {shownMode === 'value' ? (
                  <>
                    <div className="font-semibold tabular-nums whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>{formatCurrency(hd.value)}</div>
                    <div className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{formatTooltipDate(hd.date)}</div>
                    {flowLine && (
                      <div className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{flowLine}</div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="font-semibold tabular-nums whitespace-nowrap" style={{ color: (activeReturnData[hoverIdx] ?? 0) >= 0 ? 'var(--accent-green)' : 'var(--text-negative)' }}>
                      {(activeReturnData[hoverIdx] ?? 0) >= 0 ? '+' : ''}{(activeReturnData[hoverIdx] ?? 0).toFixed(2)}%
                    </div>
                    <div className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{formatTooltipDate(hd.date)}</div>
                  </>
                )}
              </div>
            )
          })()}
        </div>
      )}

      {/* Legend + Period selector */}
      {shownMode === 'value' && (splitIdx > 0 || (showContributions && contributionLine)) && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 mt-2 text-xs text-slate-500">
          {splitIdx > 0 && (
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 rounded-full inline-block opacity-70" style={{ backgroundColor: 'var(--text-muted)', borderBottom: '1px dashed' }} />
              {t('Estimado (posición actual proyectada hacia atrás)', 'Estimate (current position projected backward)')}
            </span>
          )}
          {showContributions && contributionLine && (
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 rounded-full inline-block opacity-50" style={{ backgroundColor: 'var(--text-muted)', borderBottom: '1px dashed' }} />
              {t('Capital invertido (lo que has puesto, no lo que vale)', 'Invested capital (what you\'ve put in, not what it\'s worth)')}
            </span>
          )}
        </div>
      )}
      {isPerf && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 mt-2 text-xs text-slate-500">
          {/* The line renders green above 0% and red below — document both colors */}
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: 'var(--accent-green)' }} />
            <span className="w-1.5 h-1.5 rounded-full inline-block -ml-1" style={{ backgroundColor: 'var(--text-negative)' }} />
            {shownMode === 'performance-mwr'
              ? t('Tu portafolio (MWR): verde sobre 0%, rojo debajo', 'Your portfolio (MWR): green above 0%, red below')
              : t('Tu portafolio (TWR): verde sobre 0%, rojo debajo', 'Your portfolio (TWR): green above 0%, red below')}
          </span>
        </div>
      )}
      <div className="flex justify-center mt-2">
        {periodSelector}
      </div>

      <DetailSheet
        open={returnInfoOpen}
        onClose={() => setReturnInfoOpen(false)}
        title={t('Cómo se lee este cambio', 'How to read this change')}
        titleId="chart-return-info-title"
        lang={lang}
      >
        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {t(
            'El monto es lo que ganó o perdió el portafolio en este periodo. El porcentaje mide ese rendimiento sin contar el dinero que entró o salió, para que un depósito no parezca una ganancia.',
            'The amount is what the portfolio gained or lost in this period. The percentage measures that return without counting money that came in or went out, so a deposit does not look like a gain.'
          )}
        </p>
      </DetailSheet>

      {/* Custom date range inputs */}
      {showCustomRange && period === 'CUSTOM' && (
        <div className="flex flex-wrap items-center gap-2 mt-3 justify-center">
          <label className="text-xs text-slate-400">{t('Desde', 'From')}:</label>
          <input type="date" value={customRange.from}
            onChange={e => setCustomRange(prev => ({ ...prev, from: e.target.value }))}
            max={customRange.to || calendarToday()}
            className="px-2 py-1 bg-theme-base border border-glass-border rounded text-xs text-white focus:outline-none focus:border-[var(--accent-blue)]" />
          <label className="text-xs text-slate-400">{t('Hasta', 'To')}:</label>
          <input type="date" value={customRange.to}
            onChange={e => setCustomRange(prev => ({ ...prev, to: e.target.value }))}
            max={calendarToday()}
            className="px-2 py-1 bg-theme-base border border-glass-border rounded text-xs text-white focus:outline-none focus:border-[var(--accent-blue)]" />
        </div>
      )}

      {/* Snapshot import section */}
      <div className="flex justify-center mt-3">
        <button onClick={() => setShowSnapshotImport(!showSnapshotImport)}
          className="text-xs min-h-[24px] px-2 text-slate-500 hover:text-slate-300 transition-colors">
          {showSnapshotImport ? '▾' : '▸'} {t('Agregar datos históricos', 'Add historical data')}
        </button>
      </div>

      {showSnapshotImport && (
        <div className="mt-2 p-3 bg-theme-base border border-glass-border rounded-lg">
          {/* FASE HP: reparación VISIBLE. Hasta ahora esto corría solo, en
              segundo plano y detrás de una docena de condiciones (sync en
              curso, precios refrescando, una vez por sesión...), así que
              cuando no pasaba nada era imposible saber si había corrido, si
              había escrito, o qué lo bloqueó. Acá el usuario lo dispara y ve
              el resultado. */}
          <div className="mb-3 pb-3" style={{ borderBottom: '1px solid var(--glass-border)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {t('Reconstruir el historial con datos reales', 'Rebuild history from real data')}
              </span>
              <button
                onClick={runHistoryRepair}
                disabled={!!repairState?.running}
                className="px-2.5 py-1 rounded text-xs font-medium"
                style={{ backgroundColor: 'var(--accent-blue)', color: '#fff', opacity: repairState?.running ? 0.6 : 1 }}
              >
                {repairState?.running ? t('Reparando...', 'Repairing...') : t('Reparar ahora', 'Repair now')}
              </button>
            </div>
            {repairState?.lines?.length > 0 && (
              <div className="mt-2 space-y-0.5 font-mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                {repairState.lines.map((l, i) => <div key={i}>{l}</div>)}
              </div>
            )}
          </div>
          <p className="text-xs text-slate-400 mb-2">
            {t('Agrega valores pasados de tu portafolio para completar la gráfica.',
               'Add past portfolio values to complete the chart.')}
          </p>
          <div className="space-y-1.5 max-h-[200px] overflow-y-auto">
            {snapshotRows.map((row, i) => (
              <div key={i} className="flex gap-2 items-center">
                <input type="date" value={row.date}
                  onChange={e => setSnapshotRows(prev => prev.map((r, idx) => idx === i ? { ...r, date: e.target.value } : r))}
                  className="px-2 py-1 bg-theme-card border border-glass-border rounded text-xs text-white focus:outline-none focus:border-[var(--accent-blue)] w-36" />
                <div className="flex items-center gap-1 flex-1">
                  <span className="text-xs text-slate-500">$</span>
                  <AmountInput value={row.value} placeholder={t('Valor total', 'Total value')}
                    onChange={e => setSnapshotRows(prev => prev.map((r, idx) => idx === i ? { ...r, value: e.target.value } : r))}
                    className="w-full px-2 py-1 bg-theme-card border border-glass-border rounded text-xs text-white focus:outline-none focus:border-[var(--accent-blue)]" />
                </div>
                {snapshotRows.length > 1 && (
                  <button onClick={() => setSnapshotRows(prev => prev.filter((_, idx) => idx !== i))}
                    className="text-slate-500 hover:text-red-400 text-sm px-1">×</button>
                )}
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 mt-2">
            <button onClick={() => setSnapshotRows(prev => [...prev, { date: '', value: '' }])}
              className="text-xs" style={{ color: 'var(--accent-blue-text)' }}>
              + {t('Agregar fila', 'Add row')}
            </button>
            <div className="ml-auto flex gap-2">
              <button onClick={() => { setShowSnapshotImport(false); setSnapshotRows([{ date: '', value: '' }]) }}
                className="px-3 py-1 text-xs text-slate-400 hover:text-white transition-colors">
                {t('Cancelar', 'Cancel')}
              </button>
              <button onClick={handleSaveSnapshots} disabled={snapshotSaving || !snapshotRows.some(r => r.date && r.value)}
                className="px-3 py-1 text-xs rounded disabled:opacity-40 transition-colors"
                style={{ backgroundColor: 'var(--accent-blue)', color: '#fff' }}>
                {<BusyLabel busy={snapshotSaving} lang={lang}>{t('Guardar', 'Save')}</BusyLabel>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

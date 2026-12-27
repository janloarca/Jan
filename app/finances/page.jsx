'use client'

import LoadErrorCard from '@/components/ui/LoadErrorCard'
import { useState, useEffect, useMemo, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useFirestoreItems } from '@/hooks/useFirestoreItems'
import { useExchangeRates } from '@/hooks/useExchangeRates'
import { useIngestRules } from '@/hooks/useIngestRules'

// Finanzas is GTQ-denominated; normalize every transaction to GTQ before summing
// so a USD entry isn't added 1:1 to GTQ totals (and mislabeled "Q").
const FINANCE_CURRENCY = 'GTQ'

import PageShell, { PageTitle } from '@/components/PageShell'
import PullToRefresh from '@/components/ui/PullToRefresh'
import ModalMount from '@/components/ui/ModalMount'
import useModalExit from '@/hooks/useModalExit'
import { computeLoadStages } from '@/lib/loadStages'
import { hasDemoData } from '@/lib/demoData'
import MonthSelector from '@/components/finance/MonthSelector'
import PnlStatement from '@/components/finance/PnlStatement'
import CategoryDonut from '@/components/finance/CategoryDonut'
import QuickAddRow from '@/components/finance/QuickAddRow'
import CategoryManagerModal from '@/components/finance/CategoryManagerModal'
import SectionCollapse from '@/components/dashboard/SectionCollapse'
import MonthStatusBar from '@/components/finance/MonthStatusBar'
import FinanceTransactionList from '@/components/finance/FinanceTransactionList'
import FinanceInsights from '@/components/finance/FinanceInsights'
import InstallmentPlansCard from '@/components/finance/InstallmentPlansCard'
import RecurringChargesCard from '@/components/finance/RecurringChargesCard'
import DebtAgingCard from '@/components/finance/DebtAgingCard'
import YearInViewCard from '@/components/finance/YearInViewCard'
import UnclassifiedTriage from '@/components/finance/UnclassifiedTriage'
import WeekdayRhythmCard from '@/components/finance/WeekdayRhythmCard'
import FinancialProfileCard from '@/components/finance/FinancialProfileCard'
import IncomePlanCalendar from '@/components/finance/IncomePlanCalendar'
import AddFinanceTransactionModal from '@/components/finance/AddFinanceTransactionModal'
import AutoCaptureModal from '@/components/finance/AutoCaptureModal'
import ManageSheet from '@/components/finance/ManageSheet'
import FileImportModal from '@/components/FileImportModal'
import { SkeletonCard, SkeletonTable } from '@/components/dashboard/Skeleton'
import InlineNotice from '@/components/ui/InlineNotice'
import { computeMonthlyAnalysis, buildFinanceInsights, yearGroupTotals } from '@/lib/financeMonth'
import { detectRecurringCharges, annualPaymentsOfMonth } from '@/lib/recurringCharges'
import { isTransferCategory, EXPENSE_GROUPS, OTHER_GROUP } from '@/lib/financeCategories'
import { resolveCategoryModel } from '@/lib/financeCategoryModel'
import { buildPnlStatement } from '@/lib/financePnl'
import { financeReportCsv, downloadCsv } from '@/lib/financeCsv'
import { planRecategorize, isMachineDescribed } from '@/lib/recategorize'
import PageTour from '@/components/dashboard/PageTour'
import { Wallet, Zap, Tags, SlidersHorizontal } from 'lucide-react'
import { authFetch } from '@/lib/authFetch'
import useProductUsage from '@/hooks/useProductUsage'
import UsageSection from '@/components/usage/UsageSection'
import { trackUsageAction } from '@/lib/usageAnalytics/bus'

// Los botones secundarios de la barra de acciones. Antes eran
// `text-slate-300 border-slate-600/50`, o sea un borde de tema oscuro sobre un
// fondo que en tema claro es casi blanco: se veían como texto flotando sin
// caja. Van por tokens, como el resto de la app.
const SECONDARY_BTN = 'px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors hover:bg-theme-elevated'
const SECONDARY_STYLE = { color: 'var(--text-secondary)', borderColor: 'var(--card-border)' }

export default function FinancesPage() {
  const router = useRouter()
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [lang, setLang] = useState('es')
  const [modal, setModal] = useState(null)
  // Los modales sobreviven su animación de salida. Ver hooks/useModalExit.js.
  const [modalShown, modalClosing] = useModalExit(modal)

  const now = new Date()
  const [month, setMonth] = useState(now.getMonth())
  const [year, setYear] = useState(now.getFullYear())

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('chispudo-lang')
      if (saved === 'en' || saved === 'es') setLang(saved)
    }
  }, [])

  const handleSetLang = useCallback(() => {
    const next = lang === 'en' ? 'es' : 'en'
    setLang(next)
    if (typeof window !== 'undefined') localStorage.setItem('chispudo-lang', next)
  }, [lang])

  useEffect(() => {
    let unsubscribe = () => {}
    async function initAuth() {
      const { auth } = await import('@/lib/firebase')
      const { onIdTokenChanged } = await import('firebase/auth')
      if (!auth) { setAuthLoading(false); router.push('/login'); return }
      unsubscribe = onIdTokenChanged(auth, (currentUser) => {
        if (!currentUser) {
          router.push('/login')
        } else {
          setUser(currentUser)
        }
        setAuthLoading(false)
      })
    }
    initAuth()
    return () => unsubscribe()
  }, [router])

  const {
    items,
    loading: dataLoading,
    financeLoadError,
    financeReady,
    addItem,
    updateItem,
    financeTransactions,
    addFinanceTransaction,
    updateFinanceTransaction,
    deleteFinanceTransaction,
    settings,
    saveSettings,
    profile,
    saveProfile,
    goals,
    saveGoals,
    incomePlan,
    saveIncomePlan,
  } = useFirestoreItems()

  const { convert, loading: ratesLoading, refresh: refreshRates } = useExchangeRates()
  // Las reglas por comercio que el usuario enseñó. El hook las comparte con el
  // importador del tablero, que antes clasificaba con cero reglas aprendidas.
  const { rules: ingestRules, learn: learnCategory, learnMany: handleLearnCategories } = useIngestRules(user)

  // Reloj de uso de Flujo. Un fallo acá no puede tumbar la pantalla: el hook
  // traga sus propios errores. Los otros cuatro productos todavía no lo montan.
  useProductUsage({ product: 'flow', uid: user?.uid, enabled: !!user, modal })

  const monthTransactions = useMemo(() => {
    return financeTransactions
      .filter(tx => {
        if (!tx.date) return false
        // Parse YYYY-MM-DD parts directly. `new Date('2026-06-01')` is UTC midnight,
        // which shifts to the prior day/month for users west of UTC (e.g. GT, UTC-6).
        const [y, m] = String(tx.date).split('-').map(Number)
        if (!y || !m) return false
        return (m - 1) === month && y === year
      })
      .map(tx => {
        const cur = tx.currency || FINANCE_CURRENCY
        const conv = convert ? convert(tx.amount || 0, cur, FINANCE_CURRENCY) : NaN
        const amount = isFinite(conv) ? conv : (tx.amount || 0)
        // Keep the original for reference; display/sum use the GTQ-normalized amount
        return cur === FINANCE_CURRENCY ? tx : { ...tx, amount, _originalAmount: tx.amount, _originalCurrency: cur }
      })
  }, [financeTransactions, month, year, convert])

  // ⛔ ACÁ VIVÍA UN SEGUNDO MOTOR SUMANDO EL MISMO MES.
  //
  // La página tenía sus propios memos `income`/`expenses` (filtrando
  // transferencias por su cuenta, con su propia conversión) SOLO para alimentar
  // la tarjeta de resumen, mientras `computeMonthlyAnalysis` calculaba lo mismo
  // tres líneas abajo. Dos motores sobre el mismo dinero es exactamente cómo
  // una pantalla termina contradiciéndose, y este repo ya lo pagó con los dos
  // generadores del reporte (FASE HT).
  //
  // El estado de resultados toma sus cifras del motor ÚNICO, así que esos
  // memos se fueron con la tarjeta que los consumía. `monthTransactions` sigue
  // vivo: lo usan la lista del mes y el CSV, que muestran filas, no totales.

  // El nombre del mes que se está viendo, para el centro de la dona. Se arma
  // por COMPONENTES (día 1 a mediodía) y nunca parseando la llave 'YYYY-MM':
  // `new Date('2026-08')` es medianoche UTC y en UTC-6 cae en julio.
  const monthLabel = useMemo(
    () => new Date(year, month, 1, 12).toLocaleDateString(lang === 'es' ? 'es-GT' : 'en-US', { month: 'long', year: 'numeric' }),
    [month, year, lang]
  )

  // ── Motor mensual: análisis e insights ──
  //
  // ⛔ Solo transacciones de Flujo. El ingreso por dividendos del portafolio ya
  // NO se inyecta acá: son dos segmentos separados (ver la cabecera de
  // computeMonthlyAnalysis). Lo que Patrimonio genera se mide en Patrimonio.
  const analysis = useMemo(
    () => computeMonthlyAnalysis(financeTransactions, { month, year }, convert),
    [financeTransactions, month, year, convert]
  )
  const monthInsights = useMemo(() => buildFinanceInsights(analysis, lang), [analysis, lang])

  // ── La taxonomía del usuario ──
  //
  // Montada ENCIMA de la de fábrica y nunca en su lugar: el string en español
  // de una categoría sigue siendo la llave guardada en Firestore y la que los
  // parsers escriben. Acá solo se resuelve cómo se ROTULA, en qué grupo cae, si
  // cuenta como compromiso o como discrecional, y cuáles ofrece el selector.
  // Ver lib/financeCategoryModel.js.
  const categoryModel = useMemo(
    () => resolveCategoryModel(settings?.financeCategoryConfig),
    [settings?.financeCategoryConfig]
  )

  const handleSaveCategoryConfig = useCallback(async (config) => {
    // La config va COMPLETA (los dos arreglos) en cada guardado: `saveSettings`
    // fusiona, y Firestore fusiona un mapa anidado campo por campo, así que un
    // parche parcial dejaría vivo un override que se acaba de quitar.
    await saveSettings({ financeCategoryConfig: { custom: config.custom, overrides: config.overrides } })
  }, [saveSettings])

  // El mes como estado de resultados. NO suma nada por su cuenta: re-secciona
  // las categorías que `computeMonthlyAnalysis` ya produjo, así que las dos
  // secciones siempre suman el gasto del mes por construcción.
  const pnl = useMemo(() => buildPnlStatement(analysis, categoryModel), [analysis, categoryModel])

  // Los insumos de la dona. Por CATEGORÍA (no por grupo) porque el agrupado lo
  // hace el modelo del usuario: con los totales por grupo de fábrica, mover una
  // categoría de grupo dejaría la dona y el estado contando distinto.
  const monthCategoryTotals = useMemo(() => {
    const out = {}
    for (const g of analysis.groups || []) {
      for (const c of g.categories || []) out[c.category] = (out[c.category] || 0) + c.amount
    }
    return out
  }, [analysis])

  const yearCategoryTotals = useMemo(
    () => yearGroupTotals(financeTransactions, year, convert).byCategory,
    [financeTransactions, year, convert]
  )

  const donutGroups = useMemo(() => [...EXPENSE_GROUPS, OTHER_GROUP], [])

  // ⛔ UNA sola detección de recurrencia para toda la pantalla.
  //
  // Corría TRES veces por render (acá, en YearInViewCard y en
  // RecurringChargesCard), cada una agrupando el historial completo por
  // comercio y sacando medianas. Es la misma función pura con el mismo
  // resultado, así que las tres no podían discrepar: lo que costaba era el
  // trabajo, y una cuarta copia sí podría divergir el día que alguien le pase
  // otro parámetro a una sola.
  //
  // `nowDate` (día LOCAL, 'YYYY-MM-DD') solo gobierna el flag de "este mes no
  // ha cobrado" de la nómina mensual; `longCadence` sale idéntico con o sin él,
  // así que pasarlo acá no cambia lo que los dos consumidores ya veían.
  const nowDate = useMemo(() => new Date().toLocaleDateString('en-CA'), [])
  const recurring = useMemo(
    () => detectRecurringCharges(financeTransactions, { convert, nowDate }),
    [financeTransactions, convert, nowDate]
  )

  // FASE LJ. Los pagos anuales/semestrales del mes seleccionado: la union de
  // la marca manual (_annualCadence) y la cadencia larga detectada sobre el
  // historial COMPLETO (no el mes: la cadencia se ve entre anios). Alimenta la
  // linea derivada del resumen; el total del mes no se toca.
  const annualInMonth = useMemo(
    () => annualPaymentsOfMonth(financeTransactions, analysis.key, { convert, longCadence: recurring.longCadence }),
    [financeTransactions, analysis.key, convert, recurring]
  )

  // El desglose por grupo (y por categoría dentro de cada grupo) sale del MISMO
  // motor que produce los totales, así que una fila desplegada siempre suma su
  // grupo y los grupos siempre suman el total. Antes la página lo armaba a mano
  // por su cuenta y otra card lo re-derivaba una tercera vez.
  const reminderEnabled = !!settings?.financeReminder
  const handleToggleReminder = useCallback(async () => {
    const next = !reminderEnabled
    // Email captured at opt-in time from Firebase Auth — the month-end cron reads it
    // server-side without ever listing auth users.
    trackUsageAction('toggle_reminder')
    await saveSettings({
      financeReminder: next,
      // Sin `financeReminderLang`: todo correo saliente va en inglés (FASE
      // HX2), así que guardar un idioma que nadie lee solo haría creer que la
      // preferencia hace algo.
      ...(next ? { financeReminderEmail: user?.email || '' } : {}),
    })
  }, [reminderEnabled, saveSettings, user, lang])

  // Fixing the category of a transaction also TEACHES the classifier: the rule
  // is stored per merchant, so the next charge from that place lands already
  // classified.
  //
  // What teaches is a description a MACHINE produced — the Shortcut, the
  // forwarded alert, or a statement import — because those are merchant names a
  // bank or Wallet wrote and they repeat verbatim. A hand-typed entry does not,
  // so it never writes a rule from wording the user invented.
  //
  // The statement case used to be missing, and it was the one that mattered
  // most: those rows carry `source: 'card_import'`, a different field AND a
  // different value from the Shortcut's `_source: 'auto_*'`, so correcting any
  // of the ~167 imported rows taught nothing at all.
  // FASE LJ. La marca de pago anual/semestral, escrita desde el editor de
  // categoria. Es una decision del usuario sobre SU fila (mismo estatus que
  // _categorySetByUser); lo derivado (la linea "Qx son pagos anuales") se
  // calcula al leer y nunca se escribe.
  const handleToggleAnnual = useCallback(async (tx, annual) => {
    if (!tx?.id) return
    await updateFinanceTransaction(tx.id, { _annualCadence: annual === true })
    trackUsageAction('toggle_annual')
  }, [updateFinanceTransaction])

  const handleRecategorize = useCallback(async (tx, category, label) => {
    if (!tx?.id || !category || (category === tx.category && !label)) return
    // `_categorySetByUser` is what keeps the bulk re-read (planRecategorize)
    // off this row forever, including if the user deliberately picks the
    // fallback category.
    const patch = { category, _needsReview: false, _categorySetByUser: true }
    if (label) patch.userLabel = label
    await updateFinanceTransaction(tx.id, patch)

    const merchant = tx.merchant || tx.description
    if (!merchant || !isMachineDescribed(tx)) return
    // El hook mantiene la copia local al día, así la próxima corrección y el
    // re-leído masivo ya ven lo que se acaba de enseñar.
    await learnCategory(merchant, category, label).catch(() => {})
    trackUsageAction('recategorize')
  }, [updateFinanceTransaction, learnCategory])

  // El triage por comercio: un clic clasifica TODAS las filas de ese comercio
  // y enseña la regla (pasadas y futuras). Misma pareja escritura+aprendizaje
  // que handleRecategorize, solo que sobre el grupo entero; las filas llevan
  // `_categorySetByUser` porque ES una decisión del usuario aplicada al
  // comercio, igual que en applyCategoryToMatchingRows.
  const handleTriageApply = useCallback(async (group, category, label) => {
    if (!group?.txIds?.length || !category) return
    for (const id of group.txIds) {
      const patch = { category, _needsReview: false, _categorySetByUser: true }
      if (label) patch.userLabel = label
      try {
        await updateFinanceTransaction(id, patch)
      } catch { /* una escritura fallida no debe dejar tiradas a las demás */ }
    }
    await learnCategory(group.merchant, category, label || null).catch(() => {})
    trackUsageAction('recategorize_triage')
  }, [updateFinanceTransaction, learnCategory])

  // A transaction's category is frozen on the document at capture time, so
  // every improvement to the classifier is invisible on everything already
  // recorded. This offers the re-read explicitly, with the count up front, and
  // only over rows a machine put in the "could not tell" bucket — see
  // lib/recategorize.js for exactly what it refuses to touch.
  const [recatBusy, setRecatBusy] = useState(false)
  const [recatDone, setRecatDone] = useState(null)

  const recatPlan = useMemo(
    () => planRecategorize(financeTransactions, { rules: ingestRules }),
    [financeTransactions, ingestRules]
  )

  const handleRecategorizeAll = useCallback(async () => {
    if (recatPlan.length === 0) return
    setRecatBusy(true)
    let done = 0
    for (const change of recatPlan) {
      try {
        await updateFinanceTransaction(change.id, { category: change.to })
        done++
      } catch { /* keep going: one failed write must not strand the rest */ }
    }
    setRecatBusy(false)
    setRecatDone(done)
    trackUsageAction('recategorize_bulk')
  }, [recatPlan, updateFinanceTransaction])

  const t = (es, en) => lang === 'es' ? es : en

  // Shared by the desktop header button and MobileNav — the export used to live
  // only in MobileNav, so desktop had no way to download the CSV.
  const handleExportCsv = () => {
    if (monthTransactions.length === 0) return
    // Amounts here are already GTQ-normalized (monthTransactions), so the
    // Currency column is always GTQ; converted rows keep their original next to
    // it. El RESPALDO previo a un borrado usa el otro constructor del mismo
    // módulo, que sale del monto crudo: ver lib/financeCsv.js.
    downloadCsv(
      financeReportCsv(monthTransactions, { currency: FINANCE_CURRENCY }),
      `chispu-finances-${year}-${String(month + 1).padStart(2, '0')}.csv`,
    )
    trackUsageAction('export_csv')
  }

  if (authLoading || (user && dataLoading)) {
    // Structural skeleton instead of a bare spinner — same treatment the
    // dashboard and spreadsheet already get.
    return (
      <div className="min-h-screen bg-theme-base">
        {/* Mismo ancho y mismo ritmo que PageShell, para que el borde del
            contenido no salte cuando llegan los datos. */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-4 sm:space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
            <SkeletonCard /><SkeletonCard /><SkeletonCard />
          </div>
          <SkeletonTable />
        </div>
      </div>
    )
  }

  if (!user) return null

  // Un solo cálculo para el anillo del header y para el gesto de jalar, con el
  // helper compartido en vez de una expresión propia: acá no hay precios de
  // mercado que cargar, así que la única etapa re-ejecutable son las tasas, y
  // `computeLoadStages` es el que sabe no contar `dataLoading` una vez resuelto
  // (si no, cada refresco arrancaba en un 50% que no significaba nada).
  const loadStages = computeLoadStages({ dataLoading, ratesLoading })

  // Con el mes en curso las flechas ya no se callan: comparan los primeros N
  // días de este mes contra los primeros N del anterior (windowDays, ver
  // financeMonth.js), y la nota de cabecera dice ESA ventana. La línea de "al
  // cerrar el mes" queda solo para el caso en que la ventana no cabe en el mes
  // anterior (los últimos 1-3 días de un mes largo contra febrero).
  // ¿El mes VISIBLE no tiene un solo movimiento? Sale del motor
  // (`getMonthStatus`), que es el mismo que alimenta el badge de
  // `MonthStatusBar`, para que las dos superficies no puedan discrepar sobre si
  // el mes está vacío. No se deriva de `monthTransactions.length`: ese arreglo
  // ya viene convertido y filtrado por moneda, así que sería una segunda
  // definición de la misma pregunta.
  const monthIsEmpty = analysis.status === 'empty'

  const momTitle = analysis.windowDays != null
    ? t(`vs los primeros ${analysis.windowDays} días del mes pasado`, `vs the first ${analysis.windowDays} days of last month`)
    : t('vs mes pasado', 'vs last month')
  const deltaSilentReason = analysis.windowDays != null
    ? t(`Variaciones vs los primeros ${analysis.windowDays} días del mes pasado`,
        `Changes vs the first ${analysis.windowDays} days of last month`)
    : analysis.partialMonth
      ? t('Variaciones al cerrar el mes', 'Changes once the month closes')
      : null

  return (
    // El armazón compartido. Antes esta página montaba a mano su propio Header,
    // su MobileNav, el skip link y un `handleSignOut` copiado palabra por
    // palabra de PageShell, y escribía su título con las mismas clases que
    // PageTitle. De paso corrige el ritmo vertical: usaba `space-y-4 sm:space-y-5`
    // contra el `sm:space-y-6` del resto de la app, o sea quedaba 4px más
    // apretada que cualquier otra ruta y justo en el borde de la proporción que
    // hace que las cards no se fundan entre sí.
    //
    // FASE EM. onRefresh was a no-op and no load-stage signal was passed, so the
    // ring could never show real progress. Finanzas has no market prices to
    // refresh (its numbers are Firestore-live + GTQ conversion), so its two real
    // stages are the data listener and the exchange rate fetch.
    <PageShell
      user={user} lang={lang} setLang={handleSetLang} settings={settings} width="wide"
      demoActive={hasDemoData(items)}
      onAdd={() => { trackUsageAction('open_add'); setModal('add') }}
      onImport={() => { trackUsageAction('open_import'); setModal('import') }}
      onExport={handleExportCsv}
      onAuto={() => setModal('auto')}
      onManage={() => setModal('manage')}
      onSettings={() => router.push('/dashboard')}
      headerProps={{
        onRefresh: refreshRates,
        pricesLoading: ratesLoading,
        loadStagesDone: loadStages.done,
        loadStagesTotal: loadStages.total,
      }}
    >
      {/* Jalar hacia abajo para actualizar (FASE JF). Recibe EXACTAMENTE los
          mismos valores que el Header de arriba, para que los dos indicadores
          de esta pantalla no puedan contar historias distintas. Acá tambien
          reemplaza a la recarga nativa de Safari, igual que en el tablero. */}
      <PullToRefresh
        onRefresh={refreshRates}
        loading={ratesLoading}
        stagesDone={loadStages.done}
        stagesTotal={loadStages.total}
        lang={lang}
      />
      <PageTour pageKey="finances" nextRoute="/spreadsheet" nextFlag="spreadsheet" lang={lang} steps={[
        {
          tab: t('Flujo', 'Flow'),
          title: t('Tu mes en orden', 'Your month in order'),
          body: t('Esta pestaña es para tu vida financiera personal: los ingresos y gastos de cada mes, separados de tus inversiones. Las tarjetas de arriba resumen cuánto entró, cuánto salió y cuánto ahorraste, con la comparación contra el mes anterior.',
                  'This tab is for your personal financial life: each month\'s income and spending, separate from your investments. The cards up top summarize what came in, what went out and what you saved, compared against last month.'),
        },
        {
          tab: t('Flujo', 'Flow'),
          title: t('Registra o importa movimientos', 'Log or import movements'),
          body: t('Puedes anotar cada gasto a mano con el botón de agregar, o importar el estado de cuenta de tu banco (PDF o Excel). Chispu detecta duplicados para que re-importar el mismo mes no duplique nada, y te deja categorizar cada movimiento.',
                  'You can log each expense by hand with the add button, or import your bank statement (PDF or Excel). Chispu detects duplicates so re-importing the same month never double-counts, and lets you categorize every movement.'),
          tip: t('Los movimientos se agrupan en 6 categorías principales para que los reportes sean claros.', 'Movements group into 6 main categories so reports stay clear.'),
        },
        {
          tab: t('Flujo', 'Flow'),
          title: t('Insights de tu gasto', 'Spending insights'),
          body: t('Chispu analiza tu mes: detecta gastos hormiga (esos pequeños que suman), calcula tu tasa de ahorro y te muestra cómo cambió cada categoría contra el mes pasado y contra el mismo mes del año anterior.',
                  'Chispu analyzes your month: it flags small recurring spends that add up, computes your savings rate, and shows how each category moved versus last month and the same month last year.'),
        },
        {
          tab: t('Flujo', 'Flow'),
          // ⛔ FASE JZ: Flujo y Patrimonio son segmentos SEPARADOS por decisión
          // del usuario. Este paso PROMETÍA que los dividendos del portafolio
          // aparecen acá solos, que es exactamente el comportamiento removido:
          // el tour afirmaba lo contrario de lo que la app hace.
          title: t('Separado de tu portafolio', 'Separate from your portfolio'),
          body: t('Flujo mide el dinero que entra y sale de tu vida diaria; lo que tu portafolio genera (dividendos, intereses) se mide en Patrimonio. Un dividendo que llega a tu banco cuenta aquí solo si lo registras o lo trae tu estado de cuenta. También puedes activar un recordatorio mensual por correo para no olvidar registrar tu mes.',
                  'Cash flow tracks the money moving through your daily life; what your portfolio generates (dividends, interest) is measured in Wealth. A dividend that lands in your bank counts here only if you record it or your statement brings it in. You can also enable a monthly email reminder so you never forget to log your month.'),
        },
      ]} />

      <PageTitle
        icon={Wallet}
        title={t('Flujo', 'Flow')}
        subtitle={t('Ingresos y gastos', 'Income & expenses')}
        actions={
          <div className="flex items-center flex-wrap gap-2 sm:gap-3">
            <MonthSelector month={month} year={year} onChange={(m, y) => { trackUsageAction('change_month'); setMonth(m); setYear(y) }} lang={lang} />
            <button onClick={() => { trackUsageAction('open_add'); setModal('add') }}
              className="px-3 py-1.5 text-xs font-medium rounded-lg transition-opacity hover:opacity-90"
              style={{ color: 'var(--text-on-primary)', backgroundColor: 'var(--text-primary)' }}>
              + {t('Agregar', 'Add')}
            </button>
            <button onClick={() => { trackUsageAction('open_import'); setModal('import') }}
              className={SECONDARY_BTN} style={SECONDARY_STYLE}>
              {t('Importar', 'Import')}
            </button>
            <button onClick={() => { trackUsageAction('open_manage'); setModal('manage') }}
              className={`sm:hidden inline-flex items-center gap-1 ${SECONDARY_BTN}`} style={SECONDARY_STYLE}>
              <SlidersHorizontal size={12} aria-hidden="true" /> {t('Administrar', 'Manage')}
            </button>
            <button onClick={() => { trackUsageAction('open_auto'); setModal('auto') }}
              className={`hidden sm:inline-flex items-center gap-1 ${SECONDARY_BTN}`} style={SECONDARY_STYLE}>
              <Zap size={12} style={{ color: 'var(--accent-blue-text)' }} /> {t('Automático', 'Automatic')}
            </button>
            <button onClick={() => { trackUsageAction('open_categories'); setModal('categories') }}
              className={`hidden sm:inline-flex items-center gap-1 ${SECONDARY_BTN}`} style={SECONDARY_STYLE}>
              <Tags size={12} aria-hidden="true" /> {t('Categorías', 'Categories')}
            </button>
            {monthTransactions.length > 0 && (
              <button onClick={handleExportCsv}
                className={`hidden sm:inline-flex ${SECONDARY_BTN}`} style={SECONDARY_STYLE}>
                {t('Exportar', 'Export')}
              </button>
            )}
          </div>
        }
      />

        {/* Alguien recién llegado ve el estado vacío directo, no una pila de
            tarjetas en Q0.00 con la guía enterrada abajo. */}
        {financeTransactions.length > 0 && <>

        {/* ── 1. ANOTAR ──
            Arriba de todo y sin abrir nada: la captura manual era el camino
            más caro de la pantalla (tocar, esperar el modal, cinco campos,
            guardar, y otra vez para el siguiente gasto). Acá la fila vive
            siempre visible y la categoría se sugiere sola de la descripción. */}
        <UsageSection id="quick_add">
        <QuickAddRow
          onAdd={addFinanceTransaction}
          categories={[...categoryModel.pickable('EXPENSE'), ...categoryModel.pickable('INCOME')]}
          rules={ingestRules}
          month={month}
          year={year}
          lang={lang}
          onOpenFull={() => { trackUsageAction('open_add'); setModal('add') }}
        />
        </UsageSection>

        {/* ── 2. LO QUE PIDE UNA ACCIÓN ──
            Solo lo accionable va arriba del estado; el resto de los avisos
            viven en la sección que le corresponde. */}
        {recatPlan.length > 0 && (
          <InlineNotice
            tone="info"
            actionLabel={t('Reclasificar', 'Reclassify')}
            onAction={handleRecategorizeAll}
            busy={recatBusy}
          >
            {t(
              `${recatPlan.length} ${recatPlan.length === 1 ? 'movimiento quedó' : 'movimientos quedaron'} en "Otros" y ahora sí ${recatPlan.length === 1 ? 'se puede clasificar' : 'se pueden clasificar'}. No toca lo que corregiste a mano.`,
              `${recatPlan.length} ${recatPlan.length === 1 ? 'transaction is' : 'transactions are'} sitting in "Other" and can now be classified. Nothing you fixed by hand is touched.`
            )}
          </InlineNotice>
        )}
        {recatPlan.length === 0 && recatDone != null && (
          <InlineNotice tone="success">
            {t(`Listo: ${recatDone} reclasificados.`, `Done: ${recatDone} reclassified.`)}
          </InlineNotice>
        )}
        {/* Lo que de verdad pasa cuando un resultado sale en -245%: no es que se
            gastara tres veces el sueldo, es que el sueldo todavía no está
            registrado. Decirlo es más útil que pintar el número de rojo. */}
        {analysis.incomeLooksUnlogged && (
          <InlineNotice tone="warn">
            {t('Este mes no tiene ningún ingreso recurrente registrado (salario, renta, freelance), así que el estado de abajo mide gastos contra casi nada. Agrega tu ingreso del mes y las cifras cuadran.',
               'This month has no recurring income logged (salary, rent, freelance), so the statement below measures spending against almost nothing. Add your income for the month and the figures line up.')}
          </InlineNotice>
        )}

        {/* ── 3. EL MES ──
            ⛔ Un mes SIN un solo movimiento no dibuja el estado de resultados.
            Verificado ejecutando los motores: `status:'empty'` con
            `bottom:{amount:0, surplus:true}`, o sea el renglón final imprimía
            "Resultado del mes Q0.00" EN VERDE — la app afirmando que cerraste
            en cero cuando lo que pasa es que no hay nada capturado. Y la
            superficie que SÍ decía la verdad (`MonthStatusBar`, "✗ Sin
            registrar") vive en la sección 6, debajo del fold: dos superficies
            contradiciéndose y la correcta enterrada, la misma forma que el
            defecto de la barra de estado en FASE OP.

            El guard es por MES VISIBLE y no por historial: el de afuera es
            `financeTransactions.length > 0` sobre TODAS las transacciones, así
            que navegar a un mes vacío con historia en otros meses dibujaba la
            pila completa en ceros. La dona y los insights se van con el estado
            por la misma razón; el año, los patrones y el plan se quedan porque
            NO hablan del mes. */}
        {monthIsEmpty ? (
          <UsageSection id="monthly_summary">
          <div className="card p-5 sm:p-6 text-center">
            <p className="font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
              {t(`Nada registrado en ${monthLabel}`, `Nothing logged in ${monthLabel}`)}
            </p>
            <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>
              {t('No hay un estado del mes porque no hay movimientos. Anota uno arriba, importa el estado de cuenta, o elige otro mes.',
                 'There is no month statement because there are no movements. Log one above, import your statement, or pick another month.')}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button onClick={() => { trackUsageAction('open_import'); setModal('import') }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg transition-opacity hover:opacity-90"
                style={{ color: 'var(--text-on-primary)', backgroundColor: 'var(--text-primary)' }}>
                {t('Importar estado de cuenta', 'Import statement')}
              </button>
              <button onClick={() => { trackUsageAction('open_add'); setModal('add') }}
                className={SECONDARY_BTN} style={SECONDARY_STYLE}>
                {t('Agregar movimiento', 'Add movement')}
              </button>
            </div>
          </div>
          </UsageSection>
        ) : (<>

        {/* El estado de resultados y la composición, lado a lado. Reemplazan a
            las tres cards que antes dibujaban el mismo dinero sin ningún orden
            entre ellas (el resumen Entró/Salió/Quedó y los dos desgloses): los
            mismos números, ahora en el orden de derivación de un P&L y con la
            columna de % del ingreso, que es la que convierte un monto en un
            juicio sin una sola oración. */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start">
          <UsageSection id="monthly_summary" className="h-full">
          <PnlStatement
            pnl={pnl}
            lang={lang}
            momTitle={momTitle}
            silentReason={deltaSilentReason}
          />
          </UsageSection>
          <UsageSection id="category_chart" className="h-full">
          <CategoryDonut
            monthTotals={monthCategoryTotals}
            yearTotals={yearCategoryTotals}
            groups={donutGroups}
            model={categoryModel}
            monthLabel={monthLabel}
            year={year}
            lang={lang}
          />
          </UsageSection>
        </div>

        {/* Los pagos anuales del mes: una línea DERIVADA, el total no se toca.
            Vive junto al estado porque es lo que explica un mes que se ve caro
            sin serlo.

            ⛔ Leía `annualInMonth.total` y ese campo NO EXISTE:
            `annualPaymentsOfMonth` devuelve `{ totalGtq, rows }` (y
            `YearInViewCard`, el otro consumidor, sí lee `totalGtq`). O sea
            `undefined > 0` era false y esta línea NUNCA se renderizó para
            nadie, ni una vez: el defecto entero de FASE LJ en esta pantalla era
            código muerto silencioso. Es la dirección ESPEJO del guardián de
            campos huérfanos (FASE MV, que caza lo que se escribe y nadie lee):
            acá se LEE un campo que nadie escribe, y eso no falla ruidosamente,
            simplemente no dibuja nada. */}
        {annualInMonth && annualInMonth.totalGtq > 0 && (
          <p className="text-[11px] -mt-2 px-1" style={{ color: 'var(--text-muted)' }}>
            {t(
              `De lo gastado este mes, Q${Math.round(annualInMonth.totalGtq).toLocaleString('es-GT')} son pagos anuales o semestrales.`,
              `Of this month's spending, Q${Math.round(annualInMonth.totalGtq).toLocaleString('en-US')} are annual or semiannual payments.`
            )}
          </p>
        )}
        </>)}

        {/* ── 4. EL AÑO ──
            FUERA del guard del mes vacío a propósito: habla del AÑO, no del
            mes, y ya se oculta solo cuando el año entero no tiene nada. De
            hecho es lo más útil que se puede ver parado en un mes vacío,
            porque dice en qué meses SÍ hay algo.

            Doce columnas REALES con el punto de los pagos anuales; tocar un mes
            salta a él. Solo transacciones, jamás el plan. */}
        <UsageSection id="yearly_view">
        <YearInViewCard
          transactions={financeTransactions}
          convert={convert}
          recurring={recurring}
          year={year}
          month={month + 1}
          onSelectMonth={(m, y) => { trackUsageAction('change_month'); setMonth(m); setYear(y) }}
          lang={lang}
        />
        </UsageSection>

        <UsageSection id="insights">
        <FinanceInsights insights={monthInsights} lang={lang} />
        </UsageSection>

        {/* ── 5. PATRONES ──
            Las cuatro lecturas que cruzan meses. Van plegadas por defecto: son
            respuestas a preguntas que uno hace de vez en cuando, y desplegadas
            convertían la pantalla en una pila donde el mes quedaba enterrado.
            Cada una se sigue ocultando sola cuando no tiene nada que decir. */}
        <SectionCollapse title={t('Patrones', 'Patterns')} id="finance-patterns">
          <UsageSection id="installments">
          <InstallmentPlansCard
            transactions={financeTransactions}
            convert={convert}
            monthKey={analysis.key}
            monthExpenses={analysis.expenses}
            lang={lang}
          />
          </UsageSection>
          <UsageSection id="subscriptions">
          <RecurringChargesCard
            transactions={financeTransactions}
            convert={convert}
            recurring={recurring}
            lang={lang}
          />
          </UsageSection>
          <UsageSection id="credit_cards">
          <DebtAgingCard
            transactions={financeTransactions}
            rules={ingestRules}
            lang={lang}
          />
          </UsageSection>
          <UsageSection id="unclassified_triage">
          <UnclassifiedTriage
            transactions={financeTransactions}
            convert={convert}
            onApply={handleTriageApply}
            lang={lang}
          />
          </UsageSection>
          {/* El ritmo: semana a semana cuánto salió cada día, y qué días de la
              semana pesan más. Va acá porque cruza meses (su ventana es de
              hasta medio año), igual que las otras cuatro de esta sección. */}
          <UsageSection id="weekday_rhythm">
          <WeekdayRhythmCard
            transactions={financeTransactions}
            convert={convert}
            rules={ingestRules}
            recurring={recurring}
            lang={lang}
          />
          </UsageSection>
        </SectionCollapse>

        {/* ── 6. EL LIBRO DEL MES ──
            Abierto por defecto: es el detalle de todo lo de arriba. La barra de
            estado encabeza la sección porque habla de la CAPTURA, que es de lo
            que trata esta lista. */}
        <SectionCollapse title={t('Movimientos', 'Movements')} id="finance-ledger" defaultOpen>
          <MonthStatusBar
            status={analysis.status}
            partialMonth={analysis.partialMonth}
            daysElapsed={analysis.daysElapsed}
            daysInMonth={analysis.daysInMonth}
            daysLeft={analysis.daysLeft}
            windowDays={analysis.windowDays}
            reminderEnabled={reminderEnabled}
            onToggleReminder={handleToggleReminder}
            reminderEmail={settings?.financeReminderEmail || user?.email || ''}
            lang={lang}
          />
          <UsageSection id="transaction_list">
          <FinanceTransactionList
            transactions={monthTransactions}
            onDelete={async (id) => { trackUsageAction('delete_tx'); return deleteFinanceTransaction(id) }}
            onRecategorize={handleRecategorize}
            onToggleAnnual={handleToggleAnnual}
            model={categoryModel}
            lang={lang}
          />
          </UsageSection>
        </SectionCollapse>
        </>}

        {financeReady && financeTransactions.length === 0 && financeLoadError && (
          <LoadErrorCard error={financeLoadError} lang={lang} />
        )}

        {financeReady && financeTransactions.length === 0 && !financeLoadError && (
          <div className="text-center py-12">
            <div className="text-5xl mb-4">📊</div>
            <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{t('Sin transacciones aún', 'No transactions yet')}</p>
            <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>
              {t('Importa tu estado de cuenta bancario o agrega transacciones manualmente.',
                 'Import your bank statement or add transactions manually.')}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button onClick={() => { trackUsageAction('open_import'); setModal('import') }}
                className="px-4 py-2 rounded-lg hover:opacity-90 transition-colors text-sm font-medium" style={{ backgroundColor: 'var(--text-primary)', color: 'var(--text-on-primary)' }}>
                {t('Importar Estado de Cuenta', 'Import Bank Statement')}
              </button>
              <button onClick={() => { trackUsageAction('open_add'); setModal('add') }}
                className="px-4 py-2 rounded-lg border hover:bg-theme-elevated transition-colors text-sm"
                style={SECONDARY_STYLE}>
                {t('Agregar Manual', 'Add Manually')}
              </button>
              <button onClick={() => { trackUsageAction('open_auto'); setModal('auto') }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg border hover:bg-theme-elevated transition-colors text-sm"
                style={SECONDARY_STYLE}>
                <Zap size={14} style={{ color: 'var(--accent-blue-text)' }} /> {t('Configurar Automático', 'Set Up Automatic')}
              </button>
            </div>
          </div>
        )}

        {/* ── 7. PLAN Y PERFIL ──
            Fuera del bloque que exige transacciones: se puede planear el año
            sin haber registrado un solo movimiento, y de hecho es lo primero
            que alguien nuevo puede hacer acá. Plegado porque mira hacia
            ADELANTE, y todo lo de arriba mira lo que ya pasó. */}
        <SectionCollapse title={t('Plan y perfil', 'Plan & profile')} id="finance-plan">
          <UsageSection id="income_plan">
          <IncomePlanCalendar
            plan={incomePlan}
            onSave={saveIncomePlan}
            financeTransactions={financeTransactions}
            convert={convert}
            lang={lang}
          />
          </UsageSection>
          <UsageSection id="financial_profile">
          <FinancialProfileCard profile={profile} onSaveProfile={saveProfile} analysis={analysis} lang={lang}
            goals={goals} onSaveGoals={saveGoals} convert={convert} baseCurrency={settings?.baseCurrency || 'USD'} />
          </UsageSection>
        </SectionCollapse>

      <ModalMount closing={modalClosing}>
      {modalShown === 'add' && (
        <AddFinanceTransactionModal
          onClose={() => setModal(null)}
          onAdd={addFinanceTransaction}
          lang={lang}
          month={month}
          year={year}
        />
      )}
      </ModalMount>

      <ModalMount closing={modalClosing}>
      {modalShown === 'import' && (
        <FileImportModal
          onClose={() => setModal(null)}
          onImportItems={addItem}
          onAddFinanceTransaction={addFinanceTransaction}
          onUpdateFinanceTransaction={updateFinanceTransaction}
          existingFinanceTransactions={financeTransactions}
          convert={convert}
          ingestRules={ingestRules}
          onLearnCategories={handleLearnCategories}
          onUpdateItem={updateItem}
          existingItems={items}
          lang={lang}
          context="finance"
        />
      )}
      </ModalMount>

      <ModalMount closing={modalClosing}>
      {modalShown === 'manage' && (
        <ManageSheet
          lang={lang}
          onClose={() => setModal(null)}
          onCategories={() => setModal('categories')}
          onAuto={() => setModal('auto')}
        />
      )}
      </ModalMount>

      <ModalMount closing={modalClosing}>
      {modalShown === 'auto' && (
        <AutoCaptureModal onClose={() => setModal(null)} lang={lang} />
      )}
      </ModalMount>

      <ModalMount closing={modalClosing}>
      {modalShown === 'categories' && (
        <CategoryManagerModal
          config={categoryModel.config}
          onSave={async (config) => { await handleSaveCategoryConfig(config); trackUsageAction('save_categories') }}
          transactions={financeTransactions}
          lang={lang}
          onClose={() => setModal(null)}
        />
      )}
      </ModalMount>
    </PageShell>
  )
}

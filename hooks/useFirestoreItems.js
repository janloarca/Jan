import { useState, useEffect, useCallback, useRef } from 'react'
import { sanitizeImportItem, assertQuantitiesWithinLimit } from '@/lib/validation'
import { SNAPSHOT_SRC_PRIORITY } from '@/components/dashboard/utils'
import { detectMisstampedMonthlyNavSnapshots } from '@/lib/badDataCleanup'
import { transactionDocId } from '@/lib/transactionDocId'
import { roundQty, closesWholeLot, closedLotDocId, openLotDocId, orderLotsForClose } from '@/lib/lotClose'
import { orphanedAccountSnapshotIds } from '@/lib/accountCleanup'
import { SNAPSHOT_VERSION } from '@/lib/snapshotVersion'
import { laterUtcMonthKey } from '@/lib/calendarClock'
import { planPortfolioDelete } from '@/lib/portfolioDelete'
import { sanitizeObservations } from '@/lib/sheetObservations'
import { withFirestoreRetry } from '@/lib/firestoreErrors'
// Historial de bumps de SNAPSHOT_VERSION (el número vive en lib/snapshotVersion.js
// para que el lector del servidor use la MISMA vara). Cada bump es porque un doc
// ya cacheado quedó con una reconstrucción que el merge NUNCA corrige por su
// cuenta:
//   v29 (24 ago 2026): una transferencia entre monedas le acreditaba al destino
//        el monto del ORIGEN (Q2,500 llegaban como $2,500). Los meses cacheados
//        tienen ese paso horneado en la reconstrucción de las dos cuentas.
//   v30 (26 ago 2026, FASE KZ3): el pago de una deuda ya rebobina el pasado del
//        PRÉSTAMO (`indexBalanceEvents` ganó su rama para `_debtItemId`, con OK
//        del usuario). Todo mes cacheado con un pago archivado tiene la deuda
//        plana en su saldo de hoy, y el merge nunca lo corrige solo.
//   v31 (30 ago 2026, FASE MG): la reconstrucción del pasado pasó a leer el
//        precio con la MISMA prioridad que la columna de hoy (`rawItemPrice`,
//        que sí conoce `lastManualValuation`). Un inmueble revaluado a mano
//        tiene el precio VIEJO horneado en todos sus meses cacheados.
//   v32 (2 sep 2026, FASE MX): un gasto sobre un activo pagado desde una cuenta
//        registrada ya rebobina el pasado de ESA cuenta (`indexBalanceEvents`
//        ganó su rama para `FEE` + `_paidFromItemId`, con OK del usuario). Todo
//        mes cacheado con un gasto así archivado tiene esa cuenta plana en su
//        saldo de hoy, o sea diciendo que el dinero nunca estuvo ahí.
//   v33 (4 sep 2026, FASE NJ): una posición de IBKR con ledger de trades ya se
//        reconstruye POR POSICIÓN en vez de colapsarse en el bucket sintético.
//        Todo mes cacheado tiene el bucket con el valor del grupo COMPLETO
//        horneado, así que dejarlo vivo lo sumaría encima de las posiciones
//        reconstruidas (el doble conteo de FASE FT, por la puerta de al lado).
//   v34 (4 sep 2026, FASE NS): una posición de IBKR ya VENDIDA se reconstruye
//        desde el ledger de trades (IBKR_CLOSED_KEY_PREFIX). Todo mes cacheado
//        se calculó sin esas filas, y el chequeo de "¿este mes ya se calculó?"
//        lo da por cubierto, así que sin el bump nunca se volverían a pedir.
//   v35 (7 sep 2026, FASE OK): vender un ítem estático con destino "Queda en
//        el portafolio" ya empuja un evento -monto para el ítem VENDIDO
//        (`indexBalanceEvents` ganó esa rama en su SELL, con OK del usuario).
//        Todo mes cacheado de un ítem que se vendió así tiene su historia
//        horneada en $0.00 para todos los meses, y el merge nunca lo corrige
//        solo.

let _db = null
let _auth = null
let _firestoreMod = null

async function getFirebase() {
  if (_db && _auth) return { db: _db, auth: _auth, fs: _firestoreMod }
  const { db, auth } = await import('@/lib/firebase')
  const fs = await import('firebase/firestore')
  _db = db
  _auth = auth
  _firestoreMod = fs
  return { db, auth, fs }
}

async function waitForAuth(auth) {
  if (auth.currentUser) return auth.currentUser
  const { onAuthStateChanged } = await import('firebase/auth')
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      unsub()
      resolve(user)
    })
  })
}

// Caché en memoria a nivel de módulo, keyed por uid: al cambiar de sección el
// hook arranca con el último estado conocido y los onSnapshot lo pisan con el
// estado vivo del servidor. La clave es el uid, así un cambio de cuenta nunca
// ve datos del usuario anterior, y currentUser null (sign-out) la invalida.
let _cacheByUid = {}

function readInitCache() {
  const uid = _auth?.currentUser?.uid
  return (uid && _cacheByUid[uid]) || null
}

// FASE OB. Epsilon, redondeo e id de cierre viven en lib/lotClose.js: tres
// escritores los tenían copiados a mano y ya habían divergido.

function toStr(v) {
  if (v == null) return v
  if (typeof v === 'string') return v
  if (v.toDate) return v.toDate().toISOString()
  if (v.seconds) return new Date(v.seconds * 1000).toISOString()
  return String(v)
}

function safeNum(v) { const n = Number(v) || 0; return isFinite(n) ? n : 0 }

function sanitizeItem(raw) {
  return {
    ...raw,
    quantity: safeNum(raw.quantity),
    purchasePrice: safeNum(raw.purchasePrice),
    currentPrice: raw.currentPrice != null ? safeNum(raw.currentPrice) : undefined,
    incomeAmount: raw.incomeAmount != null ? safeNum(raw.incomeAmount) : 0,
    incomeRate: raw.incomeRate != null ? safeNum(raw.incomeRate) : 0,
    rateMin: raw.rateMin != null ? safeNum(raw.rateMin) : 0,
    rateMax: raw.rateMax != null ? safeNum(raw.rateMax) : 0,
    incomeMonths: Array.isArray(raw.incomeMonths) ? raw.incomeMonths.filter((m) => typeof m === 'number' && m >= 0 && m < 12) : undefined,
    maturityDate: toStr(raw.maturityDate),
    acquisitionDate: toStr(raw.acquisitionDate),
    createdAt: toStr(raw.createdAt),
  }
}

function sanitizeDoc(raw) {
  const out = { ...raw }
  for (const key of Object.keys(out)) {
    const v = out[key]
    if (v != null && typeof v === 'object' && !Array.isArray(v)) {
      if (typeof v.toDate === 'function') {
        out[key] = v.toDate().toISOString()
      } else if (v.seconds != null && v.nanoseconds != null) {
        out[key] = new Date(v.seconds * 1000).toISOString()
      }
    }
  }
  return out
}

// Deletes every doc in a collection in chunked batches instead of one
// deleteDoc() per document fired all at once via Promise.all: an account with
// a real year of history easily has 500-1000+ docs across items/lots/
// transactions/snapshots, and an unbounded burst of individual writes against
// Firestore stalls badly (real symptom: "delete all" spinning forever and
// never reaching the steps after it, like clearing the IBKR connection).
const DELETE_CHUNK = 400

// Lotes abiertos de un símbolo, leídos PARA una transacción. El SDK cliente no
// admite consultas dentro de `runTransaction`: `tx.get(query)` lanza "Cannot
// read properties of undefined (reading 'path')" porque espera un
// DocumentReference. Se ubican con una consulta normal y dentro de la
// transacción se releen por referencia, así la decisión de cierre usa el estado
// transaccional (y la transacción reintenta si otro cierre toca el mismo lote).
async function readOpenLotsInTx(tx, fs, db, uid, symbol) {
  const candidates = await fs.getDocs(fs.query(
    fs.collection(db, `users/${uid}/lots`),
    fs.where('symbol', '==', symbol),
    fs.where('status', '==', 'open'),
  ))
  const fresh = await Promise.all(candidates.docs.map((d) => tx.get(d.ref)))
  return fresh
    .filter((s) => s.exists())
    .map((s) => ({ ...s.data(), id: s.id }))
    .filter((l) => l.status === 'open' && l.symbol === symbol && l.quantity > 0)
}
async function deleteAllDocsIn(db, fs, path) {
  const snap = await fs.getDocs(fs.collection(db, path))
  const refs = snap.docs.map((d) => d.ref)
  for (let i = 0; i < refs.length; i += DELETE_CHUNK) {
    const batch = fs.writeBatch(db)
    for (const ref of refs.slice(i, i + DELETE_CHUNK)) batch.delete(ref)
    await batch.commit()
  }
}

export function useFirestoreItems() {
  const initCache = readInitCache()
  const [items, setItems] = useState(initCache?.items || [])
  // Espejo en render, para que `addItem` (deps [uid]) vea los ítems de HOY
  // sin arrastrar `items` a sus dependencias.
  const itemsRef = useRef(items)
  itemsRef.current = items
  const [snapshots, setSnapshots] = useState(initCache?.snapshots || [])
  const [transactions, setTransactions] = useState(initCache?.transactions || [])
  const [alerts, setAlerts] = useState(initCache?.alerts || [])
  const [lots, setLots] = useState(initCache?.lots || [])
  const [portfolios, setPortfolios] = useState(initCache?.portfolios || [])
  const [financeTransactions, setFinanceTransactions] = useState(initCache?.financeTransactions || [])
  const [goals, setGoals] = useState(initCache?.goals || null)
  const [settings, setSettings] = useState(initCache?.settings || null)
  // Usuario cuyas preferencias se leyeron con éxito en ESTE montaje y no existen.
  // Distingue "no hay documento" de una carga pendiente o fallida: la caché
  // inicial puede poner loading en false antes de que conteste el servidor.
  const [preferencesMissingFor, setPreferencesMissingFor] = useState(null)
  const [profile, setProfile] = useState(initCache?.profile || null)
  const [incomePlan, setIncomePlan] = useState(initCache?.incomePlan || null)
  // FASE QA: saldos reales de meses cerrados que el usuario leyó de su estado de
  // cuenta (capa sobre la reconstrucción de la Hoja; lib/sheetObservations.js).
  const [sheetObservations, setSheetObservations] = useState(initCache?.sheetObservations || [])
  const [loading, setLoading] = useState(!initCache)
  // true cuando la colección de Flujo ya contestó al menos una vez (o hay caché):
  // sin esto la pantalla de Flujo parpadea "Sin transacciones aún" antes de los datos.
  const [financeReady, setFinanceReady] = useState(!!initCache)
  // El código de error de la última lectura que falló, o null. Existe para
  // que la pantalla pueda distinguir "no tenés nada" de "no pude leer lo que
  // tenés", que hasta ahora se veían idénticas.
  const [loadError, setLoadError] = useState(null)
  // FASE SG (B6): Flujo lee SOLO financeTransactions, que no es critico para
  // el tablero (no tumba el patrimonio). Pero en Flujo un fallo de esa lectura
  // se veia identico a "aun no registras movimientos": su propia senal.
  const [financeLoadError, setFinanceLoadError] = useState(null)
  const [uid, setUid] = useState(_auth?.currentUser?.uid || null)

  useEffect(() => {
    let unsubItems = () => {}
    let unsubSnapshots = () => {}
    let unsubTransactions = () => {}
    let unsubAlerts = () => {}
    let unsubLots = () => {}
    let unsubPortfolios = () => {}
    let unsubFinanceTx = () => {}
    let cancelled = false

    async function init() {
      const { db, auth, fs } = await getFirebase()
      if (!auth || !db) { setLoading(false); return }

      const user = await waitForAuth(auth)
      if (cancelled) return
      // Sign-out: currentUser null invalida la caché para que ningún montaje
      // posterior arranque con datos de una sesión ya cerrada.
      if (!user) { _cacheByUid = {}; setLoading(false); return }

      const currentUid = user.uid
      setUid(currentUid)

      // Un listener que falla dejaba su colección en `[]` y `loading` pasaba a
      // false igual, así que un usuario con 40 cuentas veía la pantalla de
      // bienvenida ("Todo tu patrimonio en un solo lugar") con los botones de
      // alta, sin ninguna señal de que algo falló. No es un hueco: es una
      // afirmación FALSA de que la cuenta está vacía, que es lo que el
      // invariante de la casa prohíbe explícitamente. Peor todavía, invita a
      // volver a crear cuentas que ya existen.
      //
      // Solo los listeners de las colecciones que definen "tengo datos" marcan
      // esta bandera: si falla la de alertas o la de lots, la pantalla principal
      // sigue siendo cierta y no hay por qué alarmar.
      // FASE RZ: `loading` solo baja cuando contestaron TODAS las colecciones
      // con las que se reconstruye el pasado (items, snapshots, movimientos,
      // LOTES y las preferencias). Antes bajaba con la primera respuesta de
      // movimientos o de settings, y el listener de lotes se suscribía
      // DESPUÉS, así que el backfill y el arranque del año podían correr una
      // vez sin lotes: una compra reciente (2 VOO del 9 nov) se mantenía plana
      // hacia atrás y cada recarga reescribía el historial con un valor u otro
      // según quién llegara primero ($1,256.60 en el arranque, $1,432.40 el
      // 6 oct). Un listener que falla también cuenta como "contestó": si no,
      // un error dejaría la pantalla cargando para siempre.
      const pending = new Set(['items', 'snapshots', 'transactions', 'lots', 'settings'])
      const markReady = (key) => {
        if (cancelled || !pending.has(key)) return
        pending.delete(key)
        if (pending.size === 0) setLoading(false)
      }
      // FASE SD (A3): con el cache LRU (lib/firebase.js) un listener que se
      // re-suscribe emite PRIMERO lo que ya tenia en memoria (fromCache) y
      // despues lo del servidor. Esa primera foto se pinta (es la de hace un
      // momento en esta misma sesion), pero NO baja `loading`: los escritores
      // de fondo (snapshot diario, backfill) solo corren con datos confirmados
      // por el servidor. Si el servidor no contesta en 8 s (sin conexion), se
      // acepta lo que ya se emitio, igual que antes un listener offline
      // terminaba entregando su foto de cache.
      const emitted = new Set()
      const markFromSnap = (key, snap) => {
        emitted.add(key)
        if (!snap?.metadata?.fromCache) markReady(key)
      }
      setTimeout(() => { for (const k of [...pending]) if (emitted.has(k)) markReady(k) }, 8000)
      const onErr = (label, critical = false) => (err) => {
        console.error(`[Firestore] ${label} listener error:`, err.code, err.message)
        if (critical && !cancelled) setLoadError(err.code || 'unknown')
        markReady(label)
      }

      unsubItems = fs.onSnapshot(
        fs.collection(db, `users/${currentUid}/items`),
        (snap) => {
          if (!cancelled) {
            setItems(snap.docs.map((d) => sanitizeItem({ ...d.data(), id: d.id })))
            markFromSnap('items', snap)
          }
        },
        onErr('items', true)
      )
      unsubSnapshots = fs.onSnapshot(
        fs.query(fs.collection(db, `users/${currentUid}/snapshots`), fs.orderBy('date')),
        (snap) => { if (!cancelled) { setSnapshots(snap.docs.map((d) => sanitizeDoc({ ...d.data(), id: d.id }))); markFromSnap('snapshots', snap) } },
        onErr('snapshots')
      )
      unsubTransactions = fs.onSnapshot(
        fs.query(fs.collection(db, `users/${currentUid}/transactions`), fs.orderBy('date')),
        (snap) => {
          if (!cancelled) {
            setTransactions(snap.docs.map((d) => sanitizeDoc({ ...d.data(), id: d.id })))
            markFromSnap('transactions', snap)
          }
        },
        onErr('transactions', true)
      )

      unsubLots = fs.onSnapshot(
        fs.collection(db, `users/${currentUid}/lots`),
        (snap) => { if (!cancelled) { setLots(snap.docs.map((d) => sanitizeDoc({ ...d.data(), id: d.id }))); markFromSnap('lots', snap) } },
        onErr('lots')
      )

      try {
        // Independent docs — fetch in parallel instead of three round-trips in series.
        // FASE SA: en una carga en frío el canal todavía puede no estar listo
        // ("client is offline" / unavailable). Los listeners se reintentan
        // solos dentro del SDK, pero un getDoc no: sin esto el doc de ajustes
        // quedaba vacío toda la sesión (moneda base y preferencias por
        // defecto) por un hipo de conexión de un segundo. Solo transitorios.
        const [goalsDoc, prefsDoc, profileDoc, planDoc, obsDoc] = await withFirestoreRetry(() => Promise.all([
          fs.getDoc(fs.doc(db, `users/${currentUid}/settings`, 'goals')),
          fs.getDoc(fs.doc(db, `users/${currentUid}/settings`, 'preferences')),
          fs.getDoc(fs.doc(db, `users/${currentUid}/settings`, 'profile')),
          fs.getDoc(fs.doc(db, `users/${currentUid}/settings`, 'incomePlan')),
          fs.getDoc(fs.doc(db, `users/${currentUid}/settings`, 'sheetObservations')),
        ]), { attempts: 4, baseDelayMs: 500, label: 'firestore settings' })
        if (!cancelled && goalsDoc.exists()) setGoals(sanitizeDoc(goalsDoc.data()))
        if (!cancelled && prefsDoc.exists()) setSettings(sanitizeDoc(prefsDoc.data()))
        if (!cancelled && !prefsDoc.exists() && !prefsDoc.metadata?.fromCache) setPreferencesMissingFor(currentUid)
        if (!cancelled && profileDoc.exists()) setProfile(sanitizeDoc(profileDoc.data()))
        if (!cancelled && planDoc.exists()) setIncomePlan(sanitizeDoc(planDoc.data()))
        if (!cancelled && obsDoc.exists()) setSheetObservations(sanitizeObservations(obsDoc.data()))
      } catch (e) { console.error('[firestore] settings load failed tras reintentos:', e?.code, e?.message) }

      markReady('settings')

      unsubAlerts = fs.onSnapshot(
        fs.collection(db, `users/${currentUid}/alerts`),
        (snap) => { if (!cancelled) setAlerts(snap.docs.map((d) => sanitizeDoc({ ...d.data(), id: d.id }))) },
        onErr('alerts')
      )
      unsubPortfolios = fs.onSnapshot(
        fs.collection(db, `users/${currentUid}/portfolios`),
        (snap) => { if (!cancelled) setPortfolios(snap.docs.map((d) => sanitizeDoc({ ...d.data(), id: d.id }))) },
        onErr('portfolios')
      )
      unsubFinanceTx = fs.onSnapshot(
        fs.query(fs.collection(db, `users/${currentUid}/financeTransactions`), fs.orderBy('date', 'desc')),
        (snap) => { if (!cancelled) { setFinanceTransactions(snap.docs.map((d) => sanitizeDoc({ ...d.data(), id: d.id }))); setFinanceReady(true) } },
        (e) => { setFinanceReady(true); if (!cancelled) setFinanceLoadError(e?.code || 'unknown'); onErr('financeTransactions')(e) }
      )
    }

    init()
    return () => { cancelled = true; unsubItems(); unsubSnapshots(); unsubTransactions(); unsubAlerts(); unsubLots(); unsubPortfolios(); unsubFinanceTx() }
  }, [])

  // Mantiene la caché de módulo al día con el estado vivo: los onSnapshot ya
  // actualizan el state; aquí solo lo persistimos para el próximo montaje.
  // Gateada por !loading: mientras la primera carga no entrega datos reales,
  // no se escribe nada, así una navegación rápida nunca cachea arrays vacíos.
  useEffect(() => {
    if (uid && !loading) {
      _cacheByUid[uid] = { items, snapshots, transactions, alerts, lots, portfolios, financeTransactions, goals, settings, profile, incomePlan, sheetObservations }
    }
  }, [uid, loading, items, snapshots, transactions, alerts, lots, portfolios, financeTransactions, goals, settings, profile, incomePlan, sheetObservations])

  const addItem = useCallback(async (item) => {
    if (!uid) { console.error('[addItem] No uid — write skipped'); return }
    try {
      const { db, fs } = await getFirebase()
      const id = item.id || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      const { id: _removed, ...raw } = item
      assertQuantitiesWithinLimit([raw]) // FASE RA
      const data = sanitizeImportItem(raw)
      const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))
      // FASE OL. Con un id que YA existe (el merge de "Agregar a posición")
      // esto es un merge sobre el doc: estampar `createdAt: hoy` ahí borraba
      // cuándo nació el ítem, y `effectiveAcqDate` (lib/historicalValues.js)
      // cae a `createdAt` cuando no hay fecha de adquisición. Un doc existente
      // conserva el suyo (o sigue sin él, si nunca lo tuvo).
      const exists = !!item.id && itemsRef.current.some((it) => it.id === item.id)
      await fs.setDoc(fs.doc(db, `users/${uid}/items`, id), { ...clean, ...(exists ? {} : { createdAt: new Date().toISOString() }) }, { merge: true })
      return id
    } catch (e) {
      console.error('[addItem] Write failed:', e)
    }
  }, [uid])

  const updateItem = useCallback(async (itemId, fields) => {
    if (!uid || !itemId) return
    let prev
    setItems(cur => { prev = cur; return cur.map(it => it.id === itemId ? { ...it, ...fields } : it) })
    try {
      const { db, fs } = await getFirebase()
      const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
      await fs.updateDoc(fs.doc(db, `users/${uid}/items`, itemId), clean)
    } catch (err) {
      if (prev) setItems(prev)
      throw err
    }
  }, [uid])

  // FASE OB. Borrar UNA cuenta y borrar un GRUPO eran dos cascadas distintas y
  // ya habían divergido: el editor (deleteItem) solo se llevaba las filas con
  // `_linkedItemId`, así que una transferencia cuyo ORIGEN era la cuenta
  // borrada sobrevivía huérfana (y seguía rebobinando el saldo de la otra), la
  // ancla de calibración por cuenta se quedaba, y el lote de una posición
  // duplicada del mismo símbolo seguía sumando acciones en los meses pasados
  // de la Hoja; Ajustes (deleteItemGroup) sí hacía casi todo eso pero no
  // limpiaba las referencias ni el caché mensual. Una sola cascada para las
  // dos puertas, con la UNIÓN de lo que cada una sabía.
  const cascadeDelete = useCallback(async (itemIds, { skipRefCleanup = false } = {}) => {
    if (!uid || !itemIds?.length) return 0
    const idSet = new Set(itemIds)
    const groupItems = items.filter((i) => idSet.has(i.id))
    if (groupItems.length === 0) return 0
    const { db, fs } = await getFirebase()
    const groupSyms = new Set(groupItems.map((i) => (i.symbol || '').toUpperCase()).filter(Boolean))
    const survivingItems = items.filter((i) => !idSet.has(i.id))
    const survivingSyms = new Set(survivingItems.map((i) => (i.symbol || '').toUpperCase()))
    const symDeletable = (s) => !!s && groupSyms.has(s) && !survivingSyms.has(s)
    // Snapshots that describe the ACCOUNT rather than the portfolio (a broker's
    // NAV history, a per-account calibration anchor) have to go with it. Without
    // this the group delete removed the positions and left their NAV behind, so
    // the chart kept plotting an account the portfolio no longer held — a
    // leftover IBKR NAV of 5,760 topped up with a manual 6,240 bond drew a flat
    // 12,000 line over a portfolio worth 6,240 (FASE DX). Portfolio-wide
    // snapshots ('daily' and friends) are never touched: they also measure what
    // survives.
    // Si no sobrevive NINGÚN ítem, los snapshots de portafolio completo tampoco
    // describen nada: el backfill se salta con cero activos, así que quedaban
    // para siempre y el YTD se medía contra un ancla de un portafolio que ya no
    // existe (-100%). Se borran con la cuenta; si se vuelve a importar, el
    // backfill los reconstruye.
    const orphanSnapIds = survivingItems.length === 0
      ? snapshots.map((s) => s.id).filter(Boolean)
      : orphanedAccountSnapshotIds(snapshots, groupItems, survivingItems)
    // FASE GL. Account-LEVEL transactions (a broker's deposits/withdrawals,
    // fees and taxes carry symbol 'CASH' and no _linkedItemId, and accepted
    // inferred flows share that shape) never matched the per-item filters
    // below, so deleting the account left them orphaned — and an orphan
    // deposit is poison, not residue: every return engine keeps netting money
    // into an account that no longer exists, and the spreadsheet's monthly
    // recompute rebuilds history through flows no surviving item explains
    // (real report: deleting IBKR from Settings left YTD at -29.62% and a
    // -47.8% "drawdown" that was just the deletion itself). Deleting an
    // account means it never appears in history again — a WITHDRAWAL is how
    // you record money that actually left. Same last-item rule as
    // orphanedAccountSnapshotIds: IBKR split across groups (API + file) must
    // not lose its ledger while one group survives.
    const ibkrGone = groupItems.some((i) => i._source === 'ibkr')
      && !survivingItems.some((i) => i._source === 'ibkr')
    // Un lote con DUEÑO (`itemId`, FASE OB) se va con su ítem y solo con él.
    // Uno sin dueño (escrito antes) conserva la regla por símbolo: se va solo
    // si ningún hermano sigue teniendo ese símbolo.
    const lotGoes = (l) => (l.itemId ? idSet.has(l.itemId) : symDeletable((l.symbol || '').toUpperCase()))
    // `_debtItemId` va en la lista porque un pago de deuda NO lleva
    // `_linkedItemId` (lib/transferTx.js: ponerlo ahí haría que la lógica
    // congelada F reconstruyera el pasado del préstamo al revés). Sin esta
    // entrada, borrar la CUENTA QUE PAGA sí se llevaba sus pagos (por
    // `_originItemId`) pero borrar el PRÉSTAMO los dejaba huérfanos, contra
    // la regla de FASE GL: borrar una cuenta = nunca aparece en el historial.
    // `_loanItemId` (el desembolso de un préstamo a una cuenta) y
    // `_paidFromItemId` (un gasto pagado desde una cuenta) son la misma
    // familia: la fila nombra a esta cuenta en un campo propio.
    const txGoes = (t) =>
      idSet.has(t._linkedItemId) || idSet.has(t._destinationItemId) || idSet.has(t._originItemId)
      || idSet.has(t._debtItemId) || idSet.has(t._loanItemId) || idSet.has(t._paidFromItemId)
      || symDeletable((t.symbol || '').toUpperCase())
      || (ibkrGone && (t._source === 'ibkr' || t._source === 'inferred_flow'))
    const refs = [
      ...groupItems.map((i) => fs.doc(db, `users/${uid}/items`, i.id)),
      ...lots.filter(lotGoes).map((l) => fs.doc(db, `users/${uid}/lots`, l.id)),
      ...transactions.filter(txGoes).map((t) => fs.doc(db, `users/${uid}/transactions`, t.id)),
      ...orphanSnapIds.map((id) => fs.doc(db, `users/${uid}/snapshots`, id)),
    ]
    // Las referencias que apuntan a lo borrado se limpian en los ítems que
    // sobreviven: un destino de cupón, un destino de capital, la hipoteca de
    // un inmueble. Una referencia muerta la reporta `broken-link`, pero no hay
    // por qué dejarla.
    const refPatches = skipRefCleanup ? [] : survivingItems.map((it) => {
      const updates = {}
      if (idSet.has(it.incomeDestination)) updates.incomeDestination = ''
      if (idSet.has(it.capitalDestination)) updates.capitalDestination = ''
      if (idSet.has(it.linkedDebtId)) updates.linkedDebtId = ''
      return Object.keys(updates).length ? [it.id, updates] : null
    }).filter(Boolean)
    // Una operación por entrada, borrados y parches en la misma cola, en lotes
    // del tamaño que Firestore acepta.
    const ops = [
      ...refs.map((ref) => (batch) => batch.delete(ref)),
      ...refPatches.map(([id, updates]) => (batch) => batch.update(fs.doc(db, `users/${uid}/items`, id), updates)),
    ]
    const CHUNK = 30
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = fs.writeBatch(db)
      for (const op of ops.slice(i, i + CHUNK)) op(batch)
      await batch.commit()
    }
    // El caché mensual de la Hoja guarda una entrada por ítem: sin este barrido
    // la cuenta borrada seguía sumando en cada mes ya calculado.
    try {
      const isSnap = await fs.getDocs(fs.collection(db, `users/${uid}/itemSnapshots`))
      const isBatch = fs.writeBatch(db)
      let isCount = 0
      isSnap.docs.forEach((d) => {
        const data = d.data()
        if (!data.items) return
        const keep = Object.fromEntries(Object.entries(data.items).filter(([k]) => !idSet.has(k)))
        if (Object.keys(keep).length === Object.keys(data.items).length) return
        isBatch.update(d.ref, { items: keep })
        isCount++
      })
      if (isCount > 0) await isBatch.commit()
    } catch (err) { console.error('[delete-itemSnapshots]', err.message) }
    // FASE QA2. Las observaciones de la Hoja de una cuenta borrada se van con
    // ella (misma regla de FASE GL: borrar una cuenta = nunca aparece en el
    // historial). Sin esto quedaban huérfanas: sin efecto en la Hoja (necesitan
    // un ítem vivo), pero acumulándose en el doc para siempre. Best-effort: si
    // esta limpieza falla, el borrado de la cuenta YA ocurrió y no se revierte.
    try {
      const keepObs = sheetObservations.filter((o) => !idSet.has(o.itemId))
      if (keepObs.length !== sheetObservations.length) {
        await fs.setDoc(fs.doc(db, `users/${uid}/settings`, 'sheetObservations'), {
          observations: keepObs,
          updatedAt: new Date().toISOString(),
        })
        setSheetObservations(keepObs)
      }
    } catch (err) { console.error('[delete-sheetObservations]', err.message) }
    setItems((cur) => cur.filter((it) => !idSet.has(it.id)))
    if (orphanSnapIds.length > 0) {
      const goneSnaps = new Set(orphanSnapIds)
      setSnapshots((cur) => cur.filter((s) => !goneSnaps.has(s.id)))
    }
    setDeletionEpoch((e) => e + 1)
    return groupItems.length
  }, [uid, items, lots, transactions, snapshots, sheetObservations])

  const deleteItem = useCallback(async (itemId, opts) => {
    if (!uid) return
    const prev = items
    setItems((cur) => cur.filter((it) => it.id !== itemId))
    try {
      await cascadeDelete([itemId], opts)
    } catch (err) {
      setItems(prev)
      throw err
    }
  }, [uid, items, cascadeDelete])

  // FASE GM2. Sube con cada borrado de cuentas. Los efectos una-vez-por-sesión
  // de useDashboardData (el backfill de 366 días que re-deriva el historial de
  // portafolio completo) ya corrieron ANTES de un borrado hecho a mitad de
  // sesión, así que sin esta señal el auto-reparado no ocurre hasta la próxima
  // recarga: el usuario se queda mirando el snapshot de ayer (que aún contiene
  // la cuenta borrada) como un pico gigante y una serie punteada, creyendo que
  // el borrado dejó registro para siempre.
  const [deletionEpoch, setDeletionEpoch] = useState(0)

  const deleteAllItems = useCallback(async ({ cascade } = {}) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    const collections = [`users/${uid}/items`]
    if (cascade) {
      collections.push(`users/${uid}/lots`, `users/${uid}/transactions`, `users/${uid}/snapshots`, `users/${uid}/itemSnapshots`)
    }
    for (const path of collections) await deleteAllDocsIn(db, fs, path)
    // Borrarlo todo con cascada también borra las observaciones de la Hoja: no
    // queda ninguna cuenta a la que pertenezcan.
    if (cascade) {
      try {
        await fs.setDoc(fs.doc(db, `users/${uid}/settings`, 'sheetObservations'), { observations: [], updatedAt: new Date().toISOString() })
        setSheetObservations([])
      } catch (err) { console.error('[delete-sheetObservations]', err.message) }
    }
    setDeletionEpoch((e) => e + 1)
  }, [uid])

  // Restaurar respaldo: escribe items/lotes/transacciones con sus ids ORIGINALES
  // (los ids de las transacciones llevan nonce: recomputarlos duplicaría) y solo
  // los que no existen hoy. Ver lib/backupRestore.js.
  const restoreBackup = useCallback(async (data, onProgress) => {
    if (!uid) throw new Error('Not authenticated')
    const { planRestore } = await import('@/lib/backupRestore')
    const { plan, skipped, toWrite } = planRestore(data, { items, lots, transactions })
    const { db, fs } = await getFirebase()
    const ops = []
    for (const key of ['items', 'lots', 'transactions']) {
      for (const d of plan[key]) ops.push({ ref: fs.doc(db, `users/${uid}/${key}`, d.id), data: d.data })
    }
    setBulkWriting(true)
    bulkWritingRef.current = true
    try {
      const CHUNK = 30
      for (let i = 0; i < ops.length; i += CHUNK) {
        const batch = fs.writeBatch(db)
        for (const op of ops.slice(i, i + CHUNK)) batch.set(op.ref, op.data)
        await batch.commit()
        if (onProgress) onProgress(Math.min(i + CHUNK, ops.length), ops.length)
      }
    } finally {
      setTimeout(() => { bulkWritingRef.current = false; setBulkWriting(false) }, 1500)
    }
    setDeletionEpoch((e) => e + 1)
    return { written: toWrite, skipped }
  }, [uid, items, lots, transactions])

  const saveSnapshot = useCallback(async (snapshot) => {
    if (!uid) return null
    // Demo mode (onboarding sample data) must not leave real history behind —
    // snapshots written while demo items exist would pollute the NAV chart
    // after the demo is deleted.
    if (items.some((i) => i._source === 'demo')) return null
    const { db, fs } = await getFirebase()
    const dateStr = snapshot.date || new Date().toISOString().split('T')[0]
    // Per-account calibration anchors share their date with real NAV snapshots
    // (a YTD calibration sits on Jan 1, where a daily snapshot may also live):
    // a compound id keeps them from overwriting each other. Portfolio-wide
    // snapshots keep the plain date id so dedup/precedence logic is untouched.
    // FASE KA: `_docId` es la MISMA decisión explícita del caller que bulkImport
    // ya honraba (escribir un doc PARALELO en vez de pelear por el slot plano
    // de la fecha). Que solo uno de los dos escritores la respetara es la
    // asimetría por la que la transcripción trimestral podía fusionarse encima
    // del snapshot diario del portafolio completo. No se escribe como campo:
    // es una instrucción de ruteo, no un dato del snapshot.
    const { _docId, ...body } = snapshot
    const id = _docId || (snapshot._account
      ? `${dateStr}~${snapshot._calibrationKind || 'cal'}~${String(snapshot._account).replace(/[^a-z0-9]+/gi, '-')}`
      : dateStr)
    const clean = Object.fromEntries(Object.entries({ ...body, createdAt: new Date().toISOString() }).filter(([, v]) => v !== undefined))
    await fs.setDoc(fs.doc(db, `users/${uid}/snapshots`, id), clean, { merge: true })
    // Devuelve el id escrito (null arriba cuando no se escribió nada) para que
    // un caller pueda CONFIRMAR el archivo en vez de suponerlo (FASE RD).
    return id
  }, [uid, items])

  // Single-doc delete: the snapshot doc id IS its date string, so re-stamping
  // a mis-dated snapshot (badDataCleanup class 6) means writing the corrected
  // doc and removing the old day-01 one.
  const deleteSnapshot = useCallback(async (id) => {
    if (!uid || !id) return
    const { db, fs } = await getFirebase()
    await fs.deleteDoc(fs.doc(db, `users/${uid}/snapshots`, id))
  }, [uid])

  // Self-heal class 6 (lib/badDataCleanup): monthly PortfolioAnalyst NAV rows
  // were date-stamped month-START before the parser fix, so their snapshots sit
  // on day 01 holding the month-END value and poison the YTD anchor
  // (findYearStartAnchor) plus the growth chart's year-start point. Snapshot
  // doc ids ARE the date string, so a re-stamp writes the corrected doc first
  // and deletes the day-01 doc second (never the reverse: a failed create must
  // not orphan the data).
  const snapHealRef = useRef(false)
  useEffect(() => {
    if (loading || snapHealRef.current || !uid) return
    const fixes = detectMisstampedMonthlyNavSnapshots(snapshots)
    if (fixes.length === 0) return
    snapHealRef.current = true
    let cancelled = false
    ;(async () => {
      let restamped = 0
      for (const f of fixes) {
        if (cancelled) return
        const original = snapshots.find((x) => x && x.id === f.id)
        if (!original) continue
        try {
          const { id: _oldId, ...rest } = original
          await saveSnapshot({ ...rest, date: f.newDate })
          await deleteSnapshot(f.id)
          restamped++
        } catch { /* leave it; next load retries */ }
      }
      if (restamped > 0) console.info(`[badDataCleanup] re-stamped ${restamped} monthly IBKR snapshot(s) to month-end`)
    })()
    return () => { cancelled = true }
  }, [loading, uid, snapshots, saveSnapshot, deleteSnapshot])

  const deleteAllSnapshots = useCallback(async () => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    await deleteAllDocsIn(db, fs, `users/${uid}/snapshots`)
  }, [uid])

  // Selective cleanup for the onboarding demo: removes every doc flagged
  // _source:'demo' (items + lots + transactions) and nothing else. Snapshots
  // never carry demo data (saveSnapshot/saveItemSnapshots are vetoed while
  // demo items exist), so they need no sweep here.
  const deleteDemoData = useCallback(async () => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    const refs = [
      ...items.filter((i) => i._source === 'demo').map((i) => fs.doc(db, `users/${uid}/items`, i.id)),
      ...lots.filter((l) => l._source === 'demo').map((l) => fs.doc(db, `users/${uid}/lots`, l.id)),
      ...transactions.filter((t) => t._source === 'demo').map((t) => fs.doc(db, `users/${uid}/transactions`, t.id)),
    ]
    const CHUNK = 30
    for (let i = 0; i < refs.length; i += CHUNK) {
      const batch = fs.writeBatch(db)
      for (const ref of refs.slice(i, i + CHUNK)) batch.delete(ref)
      await batch.commit()
    }
  }, [uid, items, lots, transactions])

  // Delete a specific set of items (by id) plus their lots and transactions — the
  // engine behind the per-account "selective delete" in Settings. The caller (the UI)
  // owns the grouping (by source/institution); this stays generic. Lots/transactions
  // are only removed for symbols NO surviving item still holds, so deleting one account
  // never strips history a sibling account shares.
  const deleteItemGroup = useCallback(async (itemIds) => cascadeDelete(itemIds), [cascadeDelete])

  const addTransaction = useCallback(async (transaction) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    const amt = Math.round((transaction.totalAmount || transaction.amount || 0) * 100)
    // Deterministic IDs dedupe auto-generated transactions (daily dividend processing).
    // Manual entries need a nonce so two identical same-day entries don't overwrite each other.
    const isManual = (transaction._source || '').startsWith('manual')
    const nonce = isManual ? `-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` : ''
    const id = `${transaction.date || 'nodate'}-${(transaction.symbol || 'nosym').toUpperCase()}-${transaction.type || 'tx'}-${amt}${nonce}`
    // Strip a caller-supplied id (e.g. a state object round-tripped from the
    // transactions list) — the doc id is authoritative and the read path
    // trusts d.id, but a stray `id` field in the stored data would win if
    // that read order ever regresses. Mirrors addItem's _removed pattern.
    const { id: _removed, ...rawTx } = transaction
    const txData = Object.fromEntries(Object.entries({ ...rawTx, createdAt: new Date().toISOString() }).filter(([, v]) => v !== undefined))
    await fs.setDoc(fs.doc(db, `users/${uid}/transactions`, id), txData)
  }, [uid])

  const deleteTransaction = useCallback(async (txId) => {
    if (!uid || !txId) return
    const { db, fs } = await getFirebase()
    await fs.deleteDoc(fs.doc(db, `users/${uid}/transactions`, txId))
  }, [uid])

  // Patch an existing movement in place (fix a wrong date/amount, or attach a
  // stray one to the account it belongs to via _linkedItemId). The doc id
  // encodes date/symbol/type/amount purely as a dedupe key for AUTO-generated
  // rows — the read path trusts the doc id and never re-derives it from the
  // fields, so editing content without renaming the doc is safe and keeps the
  // row's identity (and anything already pointing at it) intact.
  const updateTransaction = useCallback(async (txId, fields) => {
    if (!uid || !txId || !fields) return
    const { db, fs } = await getFirebase()
    const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
    if (Object.keys(clean).length === 0) return
    await fs.updateDoc(fs.doc(db, `users/${uid}/transactions`, txId), clean)
  }, [uid])

  const deleteAllTransactions = useCallback(async () => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    await deleteAllDocsIn(db, fs, `users/${uid}/transactions`)
  }, [uid])

  const saveGoals = useCallback(async (goalsData) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    const clean = Object.fromEntries(Object.entries({ ...goalsData, updatedAt: new Date().toISOString() }).filter(([, v]) => v !== undefined))
    await fs.setDoc(fs.doc(db, `users/${uid}/settings`, 'goals'), clean, { merge: true })
    setGoals((prev) => ({ ...prev, ...goalsData }))
  }, [uid])

  const saveSettings = useCallback(async (prefsData) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    const clean = Object.fromEntries(Object.entries({ ...prefsData, updatedAt: new Date().toISOString() }).filter(([, v]) => v !== undefined))
    await fs.setDoc(fs.doc(db, `users/${uid}/settings`, 'preferences'), clean, { merge: true })
    setSettings((prev) => ({ ...prev, ...prefsData }))
  }, [uid])

  const saveProfile = useCallback(async (profileData) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    const clean = Object.fromEntries(Object.entries({ ...profileData, updatedAt: new Date().toISOString() }).filter(([, v]) => v !== undefined))
    await fs.setDoc(fs.doc(db, `users/${uid}/settings`, 'profile'), clean, { merge: true })
    setProfile((prev) => ({ ...prev, ...profileData }))
  }, [uid])

  // El plan de ingresos (el tablero de salarios de Flujo). A diferencia de los
  // otros docs de settings se escribe SIN merge, a propósito: siempre se manda
  // el plan completo ya serializado, y así borrar un cuadrito lo borra de
  // verdad. Con merge, un mapa anidado se fusiona campo a campo y lo eliminado
  // sobrevive a la escritura (lección FASE FT).
  const saveIncomePlan = useCallback(async (planDoc) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    const clean = Object.fromEntries(
      Object.entries({ ...planDoc, updatedAt: new Date().toISOString() }).filter(([, v]) => v !== undefined)
    )
    await fs.setDoc(fs.doc(db, `users/${uid}/settings`, 'incomePlan'), clean)
    setIncomePlan(clean)
  }, [uid])

  // Se escribe el arreglo COMPLETO y SIN merge (mismo criterio que el plan de
  // ingresos): borrar una observación tiene que borrarla de verdad. Lanza si
  // Firestore falla, para que la Hoja no diga "guardado" sobre nada.
  const saveSheetObservations = useCallback(async (list) => {
    if (!uid) return
    const clean = sanitizeObservations(list)
    const { db, fs } = await getFirebase()
    await fs.setDoc(fs.doc(db, `users/${uid}/settings`, 'sheetObservations'), {
      observations: clean,
      updatedAt: new Date().toISOString(),
    })
    setSheetObservations(clean)
  }, [uid])

  const addAlert = useCallback(async (alert) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    const id = `${alert.symbol}-${Date.now()}`
    const alertData = Object.fromEntries(Object.entries({ ...alert, createdAt: new Date().toISOString(), triggered: false, triggeredAt: null }).filter(([, v]) => v !== undefined))
    await fs.setDoc(fs.doc(db, `users/${uid}/alerts`, id), alertData)
  }, [uid])

  const deleteAlert = useCallback(async (alertId) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    await fs.deleteDoc(fs.doc(db, `users/${uid}/alerts`, alertId))
  }, [uid])

  const updateAlert = useCallback(async (alertId, data) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    await fs.updateDoc(fs.doc(db, `users/${uid}/alerts`, alertId), data)
  }, [uid])

  const addLot = useCallback(async (lot) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    // FASE OB. El id vive en lib/lotClose.js (openLotDocId): dos posiciones del
    // mismo símbolo, fecha, cantidad y costo (dos cuentas del mismo broker)
    // colapsaban en UN doc sin el dueño incluido. Compartido con `transferFunds`
    // (comprar acciones con efectivo también crea un lote abierto) para que las
    // dos escrituras no puedan divergir en la regla del id.
    const id = openLotDocId(lot)
    const lotData = Object.fromEntries(Object.entries({ ...lot, status: 'open', createdAt: new Date().toISOString() }).filter(([, v]) => v !== undefined))
    await fs.setDoc(fs.doc(db, `users/${uid}/lots`, id), lotData)
  }, [uid])

  const updateLot = useCallback(async (lotId, data) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))
    await fs.updateDoc(fs.doc(db, `users/${uid}/lots`, lotId), clean)
  }, [uid])

  const closeLotsFIFO = useCallback(async (symbol, qtyToClose, closePrice, closeDate, institution) => {
    if (!uid) return []
    const { db, fs } = await getFirebase()

    return fs.runTransaction(db, async (tx) => {
      let openLots = (await readOpenLotsInTx(tx, fs, db, uid, symbol))
        .sort((a, b) => (a.acquisitionDate || '').localeCompare(b.acquisitionDate || ''))
      if (institution) {
        const instLots = openLots.filter(l => l.institution === institution)
        if (instLots.length > 0) openLots = instLots
      }

      let remaining = qtyToClose
      const closedResults = []
      for (const lot of openLots) {
        if (remaining <= 0) break
        const closable = Math.min(remaining, lot.quantity)
        const realizedGain = (closePrice - lot.costBasis) * closable

        if (closesWholeLot(closable, lot.quantity)) {
          tx.update(fs.doc(db, `users/${uid}/lots`, lot.id), {
            status: 'closed', quantity: closable, closedDate: closeDate, closedPrice: closePrice, realizedGain,
          })
        } else {
          tx.update(fs.doc(db, `users/${uid}/lots`, lot.id), {
            quantity: roundQty(lot.quantity - closable),
          })
          const closedId = closedLotDocId(lot, closeDate)
          const { id: _lotId, ...lotData } = lot
          tx.set(fs.doc(db, `users/${uid}/lots`, closedId), {
            ...lotData, quantity: closable, status: 'closed',
            closedDate: closeDate, closedPrice: closePrice, realizedGain,
            createdAt: lot.createdAt,
          })
        }

        closedResults.push({ lotId: lot.id, quantity: closable, costBasis: lot.costBasis, realizedGain })
        remaining -= closable
      }
      return closedResults
    })
  }, [uid])

  // Atomic money-movement helpers — all writes in a single writeBatch so a
  // partial failure cannot leave money debited from one account but never
  // credited to the other (or duplicated).
  // Drops undefined (Firestore rejects it) AND a caller-supplied `id` — every
  // write site here builds its own deterministic doc id and the doc body must
  // never carry one, or a read path that ever spreads data before d.id (see
  // useFirestoreItems' listeners) would silently resurrect the wrong id.
  const strip = (o) => { const { id: _id, ...rest } = o || {}; return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) }
  // Deterministic id: reintentar una escritura atómica que falló pisa el MISMO
  // documento en vez de crear un duplicado.
  //
  // ⛔ PERO FECHA+SÍMBOLO+TIPO+CENTAVOS NO IDENTIFICA UNA TRANSFERENCIA. Dos
  // transferencias reales del mismo día, entre el mismo par de cuentas y por el
  // mismo monto colapsaban en un solo documento y la segunda se perdía en
  // silencio; un pago de deuda y una transferencia de ese mismo monto también
  // chocaban entre sí (los dos son `type: 'TRANSFER'` y heredan el símbolo de
  // la cuenta que paga). `addTransaction`, veinte líneas abajo, ya fija la
  // regla contraria para lo manual ("dos entradas idénticas del mismo día no se
  // pueden pisar"); FASE GT creyó cerrar esto exigiendo `_source` con prefijo
  // "manual", pero sobre el writer equivocado: una transferencia NO pasa por
  // `addTransaction`.
  //
  // `_txNonce` lo estampa el constructor, UNA vez por objeto construido, o sea
  // una vez por submit. Con eso las dos propiedades conviven: el mismo objeto
  // reintentado da el mismo id, y dos submits distintos dan ids distintos. Un
  // rebuild tras un fallo tampoco puede duplicar nada, porque `commit()` de un
  // batch es atómico: si falló, no se escribió. Sin nonce (todo lo demás que
  // pasa por acá) el id es byte-idéntico al de siempre.
  const txDocId = (tx) => {
    const amt = Math.round((tx.totalAmount || 0) * 100)
    const base = `${tx.date || 'nodate'}-${(tx.symbol || 'nosym').toUpperCase()}-${tx.type || 'tx'}-${amt}`
    return tx._txNonce ? `${base}-${tx._txNonce}` : base
  }

  const transferFunds = useCallback(async ({ fromId, fromFields, toId, toFields, transaction, newLot }) => {
    if (!uid) throw new Error('No uid')
    const { db, fs } = await getFirebase()
    // Un update vacío es un NO-OP que Firestore acepta sin quejarse, así que un
    // lado que no trae campos deja el saldo intacto y aun así reporta éxito:
    // eso es literalmente cómo se veía "el destino sube y el origen no baja".
    // Con un lado mudo la transferencia entera se rehúsa, nunca a medias.
    const from = strip(fromFields)
    const to = strip(toFields)
    if (!Object.keys(from).length || !Object.keys(to).length) {
      throw new Error('Transfer would not move one of the two balances')
    }
    const batch = fs.writeBatch(db)
    batch.update(fs.doc(db, `users/${uid}/items`, fromId), from)
    batch.update(fs.doc(db, `users/${uid}/items`, toId), to)
    if (transaction) {
      batch.set(fs.doc(db, `users/${uid}/transactions`, txDocId(transaction)), strip({ ...transaction, createdAt: new Date().toISOString() }))
    }
    // Comprar acciones con efectivo (TransferModal, destino de mercado): el
    // lote nace en el MISMO batch que mueve el saldo. Separarlo en un segundo
    // await dejaría, ante un fallo a mitad, la cantidad del ítem ya subida sin
    // ningún lote que la respalde — misma disciplina atómica que
    // `executeContribution`/`executeSaleAtomic`.
    if (newLot) {
      batch.set(fs.doc(db, `users/${uid}/lots`, openLotDocId(newLot)), strip({ ...newLot, status: 'open', createdAt: new Date().toISOString() }))
    }
    await batch.commit()
  }, [uid])

  // Deshacer una transferencia: los dos saldos vuelven y la fila se va, TODO en
  // el mismo batch.
  //
  // Atómico por la misma razón que `transferFunds` de arriba: escribir un lado
  // y fallar en el otro deja dinero duplicado o desaparecido. Y el borrado va
  // adentro para que no pueda quedar el caso peor de todos, que es revertir los
  // saldos y dejar la fila viva: la próxima vez que alguien la borre, revierte
  // otra vez.
  //
  // Un lado puede faltar legítimamente (la cuenta se borró desde entonces): su
  // saldo ya no existe, así que se revierte el que sobrevive. Lo que NO se
  // acepta es que no quede ninguno, porque ahí borrar la fila dejaría los dos
  // saldos mal, que es exactamente el bug que esto arregla.
  const reverseTransfer = useCallback(async ({ fromId, fromFields, toId, toFields, txId }) => {
    if (!uid) throw new Error('No uid')
    const { db, fs } = await getFirebase()
    const from = fromId ? strip(fromFields) : null
    const to = toId ? strip(toFields) : null
    const writes = []
    if (from && Object.keys(from).length) writes.push([fromId, from])
    if (to && Object.keys(to).length) writes.push([toId, to])
    if (!writes.length) throw new Error('Reversal would not move any balance')

    const batch = fs.writeBatch(db)
    for (const [id, fields] of writes) batch.update(fs.doc(db, `users/${uid}/items`, id), fields)
    if (txId) batch.delete(fs.doc(db, `users/${uid}/transactions`, txId))
    await batch.commit()
  }, [uid])

  // Fully atomic sale: source item update + SELL/WITHDRAWAL txs + destination
  // credit + destination lot + source-lot FIFO close all in ONE Firestore
  // transaction. Either everything commits or nothing does — no money vanishes
  // and lots can never desync from the item. Idempotent on retry (deterministic
  // ids), and runTransaction auto-retries on contention.
  const executeSaleAtomic = useCallback(async ({ itemId, itemFields, transactions = [], destId, destFields, destLot, lotClose }) => {
    if (!uid) throw new Error('No uid')
    const { db, fs } = await getFirebase()
    return fs.runTransaction(db, async (tx) => {
      // --- READS FIRST (Firestore requires all reads before any writes) ---
      let closes = []
      if (lotClose && lotClose.symbol && lotClose.qty > 0) {
        const openLots = orderLotsForClose(
          await readOpenLotsInTx(tx, fs, db, uid, lotClose.symbol),
          { itemId, institution: lotClose.institution, acquisitionDate: lotClose.acquisitionDate },
        )
        let remaining = lotClose.qty
        for (const lot of openLots) {
          if (remaining <= 0) break
          const closable = Math.min(remaining, lot.quantity)
          closes.push({ lot, closable, realizedGain: (lotClose.price - lot.costBasis) * closable })
          remaining -= closable
        }
      }

      // --- WRITES ---
      tx.update(fs.doc(db, `users/${uid}/items`, itemId), strip(itemFields))

      for (const c of closes) {
        if (closesWholeLot(c.closable, c.lot.quantity)) {
          tx.update(fs.doc(db, `users/${uid}/lots`, c.lot.id), {
            status: 'closed', quantity: c.closable, closedDate: lotClose.date, closedPrice: lotClose.price, realizedGain: c.realizedGain,
          })
        } else {
          tx.update(fs.doc(db, `users/${uid}/lots`, c.lot.id), { quantity: roundQty(c.lot.quantity - c.closable) })
          // Determinístico (un reintento de la transacción reescribe el MISMO
          // doc) y único por cierre (dos ventas parciales del mismo lote el
          // mismo día no se pisan): ver lib/lotClose.js.
          const closedId = closedLotDocId(c.lot, lotClose.date)
          const { id: _lotId, ...lotData } = c.lot
          tx.set(fs.doc(db, `users/${uid}/lots`, closedId), {
            ...lotData, quantity: c.closable, status: 'closed',
            closedDate: lotClose.date, closedPrice: lotClose.price, realizedGain: c.realizedGain,
            createdAt: c.lot.createdAt,
          })
        }
      }

      // FASE OD. La fila SELL lleva estampado QUÉ lotes cerró (y qué lote creó
      // en el destino), porque es lo único que permite deshacer la venta al
      // borrarla (lib/saleReversal.js). Solo este escritor lo sabe: los cierres
      // se deciden acá adentro, leyendo los lotes en la misma transacción.
      const lotCloses = closes.map((c) => (closesWholeLot(c.closable, c.lot.quantity)
        ? { lotId: c.lot.id, closable: c.closable, whole: true }
        : { lotId: c.lot.id, closable: c.closable, whole: false, closedId: closedLotDocId(c.lot, lotClose.date) }))
      let destLotId = null
      if (destLot) {
        // FASE OB. El lote del destino tiene dueño: el ítem al que se acreditó.
        if (destId && !destLot.itemId) destLot = { ...destLot, itemId: destId }
        const qty = Math.round((destLot.quantity || 0) * 1e8)
        const cost = Math.round((destLot.costBasis || 0) * 100)
        const inst = (destLot.institution || '').replace(/[/\\]/g, '-').slice(0, 20)
        destLotId = `${(destLot.symbol || 'lot').toUpperCase()}-${destLot.acquisitionDate || 'nodate'}-${qty}-${cost}${inst ? `-${inst}` : ''}`
      }

      transactions.forEach((t) => {
        const marked = (t.type || '').toUpperCase() === 'SELL'
          ? { ...t, _lotCloses: lotCloses, ...(destLotId ? { _destLotId: destLotId } : {}) }
          : t
        tx.set(fs.doc(db, `users/${uid}/transactions`, txDocId(t)), strip({ ...marked, createdAt: new Date().toISOString() }))
      })

      if (destId && destFields) {
        tx.update(fs.doc(db, `users/${uid}/items`, destId), strip(destFields))
      }
      if (destLot) {
        tx.set(fs.doc(db, `users/${uid}/lots`, destLotId), strip({ ...destLot, status: 'open', createdAt: new Date().toISOString() }))
      }
    })
  }, [uid])

  // FASE OD. Deshacer una venta: el ítem, sus lotes, la cuenta destino y las
  // filas (la SELL y su retiro compañero) en UN solo batch, por la misma razón
  // que la venta se escribe en una sola transacción: nada puede quedar a
  // medias. Qué se escribe lo decide `saleReversalPlan` (puro, con tests);
  // acá solo se aplica.
  const reverseSaleAtomic = useCallback(async ({ itemId, itemFields, lotWrites = [], deleteLotIds = [], destId, destFields, txIds = [] }) => {
    if (!uid) throw new Error('No uid')
    if (!itemId || !txIds.length) throw new Error('Sale reversal has nothing to apply')
    const { db, fs } = await getFirebase()
    const batch = fs.writeBatch(db)
    batch.update(fs.doc(db, `users/${uid}/items`, itemId), strip(itemFields || {}))
    for (const w of lotWrites) batch.update(fs.doc(db, `users/${uid}/lots`, w.id), strip(w.fields || {}))
    for (const id of deleteLotIds) batch.delete(fs.doc(db, `users/${uid}/lots`, id))
    if (destId && destFields && Object.keys(strip(destFields)).length) batch.update(fs.doc(db, `users/${uid}/items`, destId), strip(destFields))
    for (const id of txIds) batch.delete(fs.doc(db, `users/${uid}/transactions`, id))
    await batch.commit()
  }, [uid])

  const executeContribution = useCallback(async ({ itemId, itemFields, transaction, newLot, lotClose, prefFields }) => {
    if (!uid) throw new Error('No uid')
    const { db, fs } = await getFirebase()
    return fs.runTransaction(db, async (tx) => {
      // --- READS (only needed for withdraw / FIFO close) ---
      let closes = []
      if (lotClose && lotClose.symbol && lotClose.qty > 0) {
        const openLots = orderLotsForClose(
          await readOpenLotsInTx(tx, fs, db, uid, lotClose.symbol),
          { itemId, institution: lotClose.institution, acquisitionDate: lotClose.acquisitionDate },
        )
        let remaining = lotClose.qty
        for (const lot of openLots) {
          if (remaining <= 0) break
          const closable = Math.min(remaining, lot.quantity)
          closes.push({ lot, closable, realizedGain: (lotClose.price - lot.costBasis) * closable })
          remaining -= closable
        }
      }

      // --- WRITES ---
      const itemRef = fs.doc(db, `users/${uid}/items`, itemId)
      tx.update(itemRef, strip(itemFields))

      for (const c of closes) {
        if (closesWholeLot(c.closable, c.lot.quantity)) {
          tx.update(fs.doc(db, `users/${uid}/lots`, c.lot.id), {
            status: 'closed', quantity: c.closable, closedDate: lotClose.date, closedPrice: lotClose.price, realizedGain: c.realizedGain,
          })
        } else {
          tx.update(fs.doc(db, `users/${uid}/lots`, c.lot.id), { quantity: roundQty(c.lot.quantity - c.closable) })
          const closedId = closedLotDocId(c.lot, lotClose.date)
          const { id: _lotId, ...lotData } = c.lot
          tx.set(fs.doc(db, `users/${uid}/lots`, closedId), {
            ...lotData, quantity: c.closable, status: 'closed',
            closedDate: lotClose.date, closedPrice: lotClose.price, realizedGain: c.realizedGain,
            createdAt: c.lot.createdAt,
          })
        }
      }

      if (newLot) {
        if (!newLot.itemId) newLot = { ...newLot, itemId }
        const qty = Math.round((newLot.quantity || 0) * 1e8)
        const cost = Math.round((newLot.costBasis || 0) * 100)
        const inst = (newLot.institution || '').replace(/[/\\]/g, '-').slice(0, 20)
        const lid = `${(newLot.symbol || 'lot').toUpperCase()}-${newLot.acquisitionDate || 'nodate'}-${qty}-${cost}${inst ? `-${inst}` : ''}`
        tx.set(fs.doc(db, `users/${uid}/lots`, lid), strip({ ...newLot, status: 'open', createdAt: new Date().toISOString() }))
      }

      if (transaction) {
        tx.set(fs.doc(db, `users/${uid}/transactions`, txDocId(transaction)), strip({ ...transaction, createdAt: new Date().toISOString() }))
      }

      if (prefFields) {
        tx.update(itemRef, strip(prefFields))
      }
    })
  }, [uid])

  const addFinanceTransaction = useCallback(async (tx) => {
    if (!uid) return false
    try {
      const { db, fs } = await getFirebase()
      const amt = Math.round((tx.amount || 0) * 100)
      const desc = (tx.description || '').slice(0, 30).replace(/[/\\]/g, '-')
      const nonce = `-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      const id = `ftx-${tx.date || 'nodate'}-${desc}-${amt}${nonce}`
      const txData = Object.fromEntries(Object.entries({ ...tx, createdAt: new Date().toISOString() }).filter(([, v]) => v !== undefined))
      await fs.setDoc(fs.doc(db, `users/${uid}/financeTransactions`, id), txData)
      return true
    } catch (err) {
      console.error('[finance] add failed', err)
      return false
    }
  }, [uid])

  const updateFinanceTransaction = useCallback(async (txId, fields) => {
    if (!uid || !txId) return false
    try {
      const { db, fs } = await getFirebase()
      const clean = Object.fromEntries(Object.entries(fields || {}).filter(([, v]) => v !== undefined))
      if (!Object.keys(clean).length) return false
      await fs.setDoc(fs.doc(db, `users/${uid}/financeTransactions`, txId), clean, { merge: true })
      return true
    } catch (err) {
      console.error('[finance] update failed', err)
      return false
    }
  }, [uid])

  const deleteFinanceTransaction = useCallback(async (txId) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    await fs.deleteDoc(fs.doc(db, `users/${uid}/financeTransactions`, txId))
  }, [uid])

  const deleteAllFinanceTransactions = useCallback(async () => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    await deleteAllDocsIn(db, fs, `users/${uid}/financeTransactions`)
  }, [uid])

  // Borrado selectivo de Flujo: por mes, por método de captura, o ambos.
  //
  // Los ids llegan ya resueltos por lib/financeWipe.js sobre la lista que este
  // hook ya tiene en memoria, así que decidir QUÉ borrar no cuesta una sola
  // lectura de Firestore (importa: esta app ya tocó el techo de cuota diario).
  // Acá solo queda escribir.
  //
  // Mismos lotes de DELETE_CHUNK que deleteAllDocsIn. Cuando el filtro abarca
  // todo, el caller usa deleteAllFinanceTransactions en vez de esto: es una
  // operación de colección en lugar de cientos de deletes.
  const deleteFinanceTransactionsByIds = useCallback(async (ids) => {
    if (!uid || !Array.isArray(ids) || ids.length === 0) return 0
    const { db, fs } = await getFirebase()
    const clean = ids.filter((id) => typeof id === 'string' && id)
    for (let i = 0; i < clean.length; i += DELETE_CHUNK) {
      const batch = fs.writeBatch(db)
      for (const id of clean.slice(i, i + DELETE_CHUNK)) {
        batch.delete(fs.doc(db, `users/${uid}/financeTransactions`, id))
      }
      await batch.commit()
    }
    return clean.length
  }, [uid])

  const addPortfolio = useCallback(async (portfolio) => {
    if (!uid) return
    const { db, fs } = await getFirebase()
    const id = `portfolio-${Date.now()}`
    const portfolioData = Object.fromEntries(Object.entries({ ...portfolio, createdAt: new Date().toISOString() }).filter(([, v]) => v !== undefined))
    await fs.setDoc(fs.doc(db, `users/${uid}/portfolios`, id), portfolioData)
    return id
  }, [uid])

  // FASE OI. Un portafolio es una ETIQUETA sobre ítems y lotes, no un
  // contenedor: borrar solo su doc dejaba a todo lo de adentro con un
  // `portfolioId` muerto, invisible en cualquier portafolio seleccionable y
  // visible solo en "Todos" (deleteEntity, en useEntities.js, ya re-ubica
  // ANTES de borrar por esta misma razón; esta era la copia que se quedó
  // atrás). Se re-ubica al default quitando la etiqueta, en lotes, y ANTES de
  // borrar el doc: al revés, un fallo a mitad de camino deja el portafolio
  // desaparecido con sus ítems huérfanos, que es exactamente el defecto.
  // Qué docs entran lo decide lib/portfolioDelete.js sobre las colecciones
  // que el listener ya tiene en memoria (cero lecturas extra).
  const deletePortfolio = useCallback(async (portfolioId) => {
    if (!uid) return
    const plan = planPortfolioDelete(portfolioId, { items, lots, transactions })
    if (plan.refused) return
    const { db, fs } = await getFirebase()
    const rehome = async (coll, ids) => {
      for (let i = 0; i < ids.length; i += 30) {
        const batch = fs.writeBatch(db)
        for (const id of ids.slice(i, i + 30)) {
          batch.update(fs.doc(db, `users/${uid}/${coll}`, id), { portfolioId: fs.deleteField() })
        }
        await batch.commit()
      }
    }
    await rehome('items', plan.itemIds)
    await rehome('lots', plan.lotIds)
    await rehome('transactions', plan.transactionIds)
    await fs.deleteDoc(fs.doc(db, `users/${uid}/portfolios`, portfolioId))
  }, [uid, items, lots, transactions])

  // v3: static-item historical values are now currency-converted to base.
  // v4: market-asset past-month share counts are reconstructed from real trade
  // history (transactions), not import-stamped lots — invalidates docs that
  // cached zeroed/understated stock values before the import date.
  // v16: crypto historical prices now come from CoinGecko (not Yahoo, which
  // collided crypto tickers with unrelated equities) — invalidates docs that
  // cached garbage crypto values.
  // v18: transcribed quarterly NAV ('ibkr_quarterly') now feeds the per-item IBKR
  // scaling, and destination accounts created from a source item now default their
  // acquisition date to the source's, instead of "today" — invalidates docs that
  // cached values computed before either was true (e.g. VITALI reading ~5,760
  // instead of a flat 6,000 for months before its first backfilled coupon, or a
  // destination account showing no history because it looked created "today").
  // A merge-on-save cache never self-heals a stale entry short of this version
  // bump: `saveItemSnapshots` merges new values OVER old ones, so a wrong number
  // computed once just sits there until the whole month is forced to recompute.
  // v19: inferred deposits/withdrawals (lib/inferredFlows.js) can now fill the
  // quarterly-transcribed gap — invalidates docs cached before an accepted
  // inferred flow existed to explain that stretch.
  // v20 (FASE DS): two spreadsheet-correctness fixes land together — (1) a true
  // static asset (bond, bank balance) held-flat with tracked events is now
  // marked `estimated:false` instead of always `true`, so an exact figure
  // (e.g. a bond worth precisely 6,000) stops showing the "~" uncertain marker
  // it never deserved; (2) the missing-months detector in
  // PortfolioSpreadsheet.jsx no longer skips a month just because MOST of the
  // portfolio already has data there — a single item added later than the
  // rest (VITALI + its destination account) could get permanently stuck
  // uncovered for any month that crossed that blanket bar. Invalidates docs
  // cached under either old behavior.
  // v21 (FASE DV): a backfilled coupon whose destination sat at zero now gets
  // credited after the fact (creditableBackfills), so that account's balance
  // changes and every month reconstructed by rewinding from it changes with it
  // — the cached months were all computed from a balance of 0.
  // v22 (FASE DW): el loop de "Calculando historial..." dejaba meses guardados a
  // medias (o vacíos) mientras se cancelaba a sí mismo, así que lo cacheado bajo
  // v21 no es confiable y tiene que recalcularse entero.
  // v23 (FASE FT): FASE FH cambió los meses históricos de IBKR al bucket
  // sintético (IBKR_UNKNOWN_KEY_PREFIX) pero NO subió la versión: el merge de
  // saveItemSnapshots escribió el bucket AL LADO de las acciones por-item
  // cacheadas bajo la lógica vieja, y la fila de categoría sumaba ambos
  // ("Bolsa de Valores" al doble en cada mes pasado, reporte real del
  // usuario). Los docs v22 con esa mezcla no se pueden reparar por merge:
  // recálculo completo.
  // v24 (FASE GL): borrar una cuenta desde Settings dejaba huérfanas sus
  // transacciones de nivel de cuenta (símbolo CASH, sin _linkedItemId) y el
  // recompute mensual posterior al borrado horneó meses con esos flujos sin
  // dueño adentro (Caja & Bancos histórico inflado a ~$7-10K sobre cuentas de
  // ~$600, reporte real). El caché nunca se autocorrige por merge: recálculo
  // completo con el archivo ya limpio.
  // 25 (FASE GU): indexBalanceEvents ahora mueve los DOS saldos de un TRANSFER
  // entre cuentas del usuario. Todo mes ya cacheado se calculó sin esos eventos
  // (la cuenta que recibe, plana hacia atrás en su saldo alto de hoy; la que
  // envía, en su saldo bajo) y el caché nunca se autocorrige por merge.
  // 26 (FASE IX4): /api/prices/chart pedía `days=max` a CoinGecko para cualquier
  // tabla que abarcara más de un año, y la API pública lo RECHAZA (solo sirve
  // 365 días), así que devolvía vacío y toda la cripto caía a "~ estimado"
  // plano en su valor de HOY. Los meses ya cacheados guardaron ese plano (el
  // caso real: LEGDER en ~$1,008 durante oct/nov/dic 2025, cuando la gráfica de
  // esa misma cuenta dice ~$2,000), y el caché no se autocorrige por merge.
  // 27 (FASE IX6): el rendimiento reinvertido se indexaba por SÍMBOLO, así que
  // dos cuentas homónimas sin ticker propio (DOS "ClubCashIn") se acreditaban
  // el rendimiento de ambas. Todo mes cacheado tiene esa mezcla horneada.
  // 28 (FASE JA): DOS cosas que envenenaron el caché, ambas irreparables por
  // merge. (a) El escritor del mes en curso guardaba el valor YA FIRMADO
  // (`getItemValue`, negativo para deuda) mientras el motor histórico y los dos
  // lectores (`monthlyTotals` acá y lib/monthlySpreadsheet.js del correo) usan
  // la convención de MAGNITUDES: la doble negación volvía la deuda positiva y
  // una tarjeta de $5,000 inflaba el TOTAL de ese mes en $10,000, solo en el
  // mes recién cerrado y sin autocorregirse nunca porque ese mes figura como
  // completo. (b) La key del bucket sintético de IBKR lleva el nombre de la
  // institución adentro, así que renombrar la cuenta dejaba el bucket viejo al
  // lado del nuevo y el TOTAL, que sumaba por PREFIJO, contaba el NAV del
  // broker dos veces en cada mes pasado.
  //
  // El NÚMERO vive en lib/snapshotVersion.js (FASE IE): el spreadsheet adjunto
  // del correo mensual lee estos mismos docs del lado del servidor y tiene que
  // rechazar versiones viejas con la misma vara. Bumpear allá, documentar acá.

  // `replace` reemplaza el doc del mes entero en vez de fusionar. Lo usa SOLO el
  // recálculo explícito del Spreadsheet ("Recalcular"), que cubre todos los meses
  // de una pasada: sin él, una entrada que ya no corresponde (un activo borrado,
  // uno cuya fecha de adquisición se movió hacia ADELANTE) no se puede quitar
  // nunca, porque el merge solo sabe agregar y pisar. El efecto automático, que
  // computa solo los meses faltantes y por lo tanto NO conoce el mes completo,
  // conserva el merge de siempre: reemplazar desde ahí borraría lo que no
  // recomputó.
  const saveItemSnapshots = useCallback(async (monthKey, itemsData, currency, { replace = false, sig = null, live = false } = {}) => {
    if (!uid || !monthKey || !itemsData) return
    // Same demo-mode veto as saveSnapshot: no persistent history from sample data.
    if (items.some((i) => i._source === 'demo')) return
    const { db, fs } = await getFirebase()
    const ref = fs.doc(db, `users/${uid}/itemSnapshots`, monthKey)
    // Medianoche local (31 dic 2026). El valor de HOY del mes en curso (`live`)
    // no se escribe en un mes que ya quedó cerrado: si el mes UTC va por
    // delante y su doc ya existe, alguien ya abrió el mes siguiente (la versión
    // anterior cortaba en UTC, a las 18:00 GT) y el cierre guardado de este mes
    // se conserva tal cual. Solo cuesta una lectura en esa ventana de horas.
    if (live && !replace) {
      const laterKey = laterUtcMonthKey(monthKey)
      if (laterKey) {
        const later = await fs.getDoc(fs.doc(db, `users/${uid}/itemSnapshots`, laterKey))
        if (later.exists()) return
      }
    }
    const existing = await fs.getDoc(ref)
    // FASE FT: un doc de versión vieja es INVÁLIDO (loadItemSnapshots ya se
    // niega a leerlo); fusionar datos nuevos sobre él lo resucita, con la
    // versión nueva estampada encima del contenido viejo. Así fue como el
    // bucket sintético de FH terminó sumándose al lado de las acciones
    // por-item cacheadas bajo la lógica anterior. Versión vieja => reemplazo
    // completo del doc, nunca merge.
    const existingData = existing.exists() ? existing.data() : null
    const staleVersion = existingData != null && (existingData._version || 0) < SNAPSHOT_VERSION
    const fullWrite = replace || staleVersion
    const existingItems = existingData && !fullWrite ? (existingData.items || {}) : {}
    const snapData = Object.fromEntries(Object.entries({
      monthKey,
      items: { ...existingItems, ...itemsData },
      savedAt: new Date().toISOString(),
      _version: SNAPSHOT_VERSION,
      ...(currency ? { _currency: currency } : {}),
      // FASE OA: con que insumos se calculo este mes (lib/spreadsheetSig.js).
      // loadItemSnapshots lo devuelve y la Hoja lo compara con la firma de
      // HOY: un mes cuya firma no coincide (o que no la trae) se recomputa en
      // vez de darse por bueno solo por existir.
      ...(sig ? { _sig: sig } : {}),
    }).filter(([, v]) => v !== undefined))
    await fs.setDoc(ref, snapData, fullWrite ? undefined : { merge: true })
  }, [uid, items])

  const loadItemSnapshots = useCallback(async (monthKeys) => {
    if (!uid || !monthKeys || monthKeys.length === 0) return {}
    const result = {}
    const currencies = {}
    const sigs = {}
    const { db, fs } = await getFirebase()
    await Promise.all(monthKeys.map(async (key) => {
      try {
        const docSnap = await fs.getDoc(fs.doc(db, `users/${uid}/itemSnapshots`, key))
        if (docSnap.exists()) {
          const data = docSnap.data()
          if ((data._version || 0) >= SNAPSHOT_VERSION) {
            result[key] = data.items || {}
            if (data._currency) currencies[key] = data._currency
            if (data._sig) sigs[key] = data._sig
          }
        }
      } catch {}
    }))
    return { ...result, __currencies: currencies, __sigs: sigs }
  }, [uid])

  // FASE GB. Mientras un bulkImport está escribiendo, la colección de items
  // pasa por estados INTERMEDIOS (los lotes van de a 30 operaciones: altas,
  // updates y borrados aterrizan en commits distintos y el listener entrega
  // cada estado a medio camino). Cualquier efecto que SUME el portafolio en
  // esa ventana puede ver items duplicados y grabar un total inflado en un
  // snapshot permanente: así se regeneraba la meseta de ~$35K cada vez que la
  // limpieza la borraba y un sync estaba en vuelo (el gate de pricesFetching
  // de FASE FE solo cubría refrescos de PRECIOS, no imports). Los escritores
  // de useDashboardData (snapshot diario, backfill, dividendos, limpieza)
  // consultan esta bandera igual que pricesFetching.
  const [bulkWriting, setBulkWriting] = useState(false)
  // FASE LH. La MISMA bandera como ref viva. El estado de arriba gatea efectos
  // (reactivo, con el valor de su render); esta ref la consulta código async
  // de vida larga (el funnel de reconciliación de IBKR, cuya descarga del Flex
  // puede tardar ~90s) en el MOMENTO de escribir, donde el valor del closure
  // sería el de cuando la corrida arrancó. Las dos se mueven juntas, siempre.
  const bulkWritingRef = useRef(false)

  const bulkImport = useCallback(async ({ items: newItems, lots: newLots, transactions: newTxs, snapshots: newSnaps, updateItems, deleteIds, updateLots, updateTransactions }, onProgress) => {
    if (!uid) throw new Error('Not authenticated')
    setBulkWriting(true)
    bulkWritingRef.current = true
    try {
    const { db, fs } = await getFirebase()
    const now = new Date().toISOString()
    // Drops undefined AND a caller-supplied `id` — see the hook-scope strip()
    // for why a stray id in the doc body is a landmine, not a no-op.
    const strip = (obj) => { const { id: _id, ...rest } = obj || {}; return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) }

    const ops = []

    // FASE RA. Se valida TODO antes de armar un solo op: una fila sobre el tope
    // rechaza la importacion completa, sin escritura parcial.
    assertQuantitiesWithinLimit([...(newItems || []), ...(updateItems || []).map((u) => u.fields || {})])

    for (const id of (deleteIds || [])) {
      ops.push({ type: 'delete', ref: fs.doc(db, `users/${uid}/items`, id) })
    }

    for (const item of (newItems || [])) {
      const id = item.id || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      const { id: _removed, ...raw } = item
      const data = sanitizeImportItem(raw)
      ops.push({ type: 'set', ref: fs.doc(db, `users/${uid}/items`, id), data: strip({ ...data, createdAt: now }), merge: true })
    }

    for (const { id, fields } of (updateItems || [])) {
      const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
      ops.push({ type: 'update', ref: fs.doc(db, `users/${uid}/items`, id), data: clean })
    }

    // FASE SK. La conciliación contra el archivo del broker cierra los lotes
    // viejos de la cuenta (nunca los borra) y marca los depósitos manuales que
    // su ledger reemplaza. Van ANTES de los lotes/movimientos nuevos: si un
    // lote nuevo cae en el mismo id que uno viejo (misma compra), gana el nuevo.
    for (const { id, fields } of (updateLots || [])) {
      if (!id || !fields) continue
      const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
      ops.push({ type: 'update', ref: fs.doc(db, `users/${uid}/lots`, id), data: clean })
    }

    for (const lot of (newLots || [])) {
      const qty = Math.round((lot.quantity || 0) * 1e8)
      const cost = Math.round((lot.costBasis || 0) * 100)
      const inst = (lot.institution || '').replace(/[/\\]/g, '-').slice(0, 20)
      const id = `${(lot.symbol || 'lot').toUpperCase()}-${lot.acquisitionDate || 'nodate'}-${qty}-${cost}${inst ? `-${inst}` : ''}`
      ops.push({ type: 'set', ref: fs.doc(db, `users/${uid}/lots`, id), data: strip({ ...lot, status: 'open', createdAt: now }) })
    }

    for (const { id, fields } of (updateTransactions || [])) {
      if (!id || !fields) continue
      const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
      ops.push({ type: 'update', ref: fs.doc(db, `users/${uid}/transactions`, id), data: clean })
    }

    for (const tx of (newTxs || [])) {
      // ⛔ FASE MO. La llave vive en `lib/transactionDocId.js`, con la razón de
      // cada campo escrita ahí. Se extrajo porque el sanador de la transición
      // (`detectAccountQualifiedIdDuplicates`) tiene que reconocer la versión
      // VIEJA de un documento, y con dos copias de la regla una se queda atrás.
      const id = transactionDocId(tx)
      ops.push({ type: 'set', ref: fs.doc(db, `users/${uid}/transactions`, id), data: strip({ ...tx, createdAt: now }) })
    }

    // Precedence: a lower-authority import must never overwrite a higher-
    // authority observation already on file for that date — it can only fill
    // a gap or refresh same-or-higher-tier data. Without this, re-importing an
    // older/narrower file (or one that estimates where an earlier one
    // observed) silently downgrades a real NAV to a worse one.
    // Per-account calibration anchors (_account) are NOT portfolio NAV: they
    // must not participate in same-date precedence or their 'manual' priority
    // would block a real daily/ibkr import landing on the anchor date.
    const existingSnapByDate = new Map((snapshots || []).filter((s) => s && !s._account).map((s) => [s.date || s.id, s]))
    for (const snap of (newSnaps || [])) {
      // FASE FU: `_docId` es una decisión explícita del caller (el planificador
      // de NAV de IBKR) de escribir un doc PARALELO (`fecha~nav~ibkr`) en vez
      // de pelear por el doc plano de la fecha: la precedencia por fecha no
      // aplica, el caller ya resolvió la colisión apartándose de ella.
      const { _docId, ...body } = snap
      const id = _docId || snap.date || now.split('T')[0]
      if (!_docId) {
        const existing = existingSnapByDate.get(id)
        if (existing) {
          const incoming = SNAPSHOT_SRC_PRIORITY[snap._source] || 0
          const current = SNAPSHOT_SRC_PRIORITY[existing._source] || 0
          if (incoming < current) continue
        }
      }
      ops.push({ type: 'set', ref: fs.doc(db, `users/${uid}/snapshots`, id), data: strip({ ...body, createdAt: now }) })
    }

    const CHUNK = 30
    let done = 0
    const total = ops.length
    if (onProgress) onProgress(0, total)

    let failures = 0
    let consecutiveTimeouts = 0
    for (let i = 0; i < ops.length; i += CHUNK) {
      const chunk = ops.slice(i, i + CHUNK)
      const batch = fs.writeBatch(db)
      for (const op of chunk) {
        if (op.type === 'delete') batch.delete(op.ref)
        else if (op.type === 'update') batch.update(op.ref, op.data)
        else if (op.merge) batch.set(op.ref, op.data, { merge: true })
        else batch.set(op.ref, op.data)
      }
      try {
        await Promise.race([
          batch.commit(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('commit-timeout')), 60000)),
        ])
        consecutiveTimeouts = 0
      } catch (err) {
        console.error(`[bulkImport] Batch ${Math.floor(i / CHUNK) + 1} failed:`, err?.code || err?.message)
        failures += chunk.length
        if (err?.message === 'commit-timeout') {
          consecutiveTimeouts++
          if (consecutiveTimeouts >= 5) {
            if (onProgress) onProgress(done, total)
            throw new Error('No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.')
          }
          try { await fs.disableNetwork(db); await fs.enableNetwork(db) } catch {}
        }
      }
      done += chunk.length
      if (onProgress) onProgress(done, total)
    }
    if (failures > 0) throw new Error(`${failures} of ${total} operations failed`)
    } finally {
      // Un pequeño colchón tras el último commit: el listener de Firestore
      // entrega el estado final un instante después; soltar la bandera en el
      // mismo tick reabriría la ventana con el penúltimo estado aún en memoria.
      setTimeout(() => { setBulkWriting(false); bulkWritingRef.current = false }, 1500)
    }
  }, [uid, snapshots])

  return {
    items, snapshots, transactions, alerts, lots, portfolios, financeTransactions, goals, settings, preferencesMissingFor, profile, incomePlan, sheetObservations, loading, loadError, financeLoadError, financeReady,
    addItem, updateItem, deleteItem, deleteAllItems, deleteItemGroup,
    saveSnapshot, deleteSnapshot, deleteAllSnapshots, deleteDemoData,
    addTransaction, updateTransaction, deleteTransaction, deleteAllTransactions,
    addFinanceTransaction, updateFinanceTransaction, deleteFinanceTransaction, deleteAllFinanceTransactions,
    deleteFinanceTransactionsByIds,
    addAlert, deleteAlert, updateAlert,
    addLot, updateLot, closeLotsFIFO,
    transferFunds, reverseTransfer, executeSaleAtomic, reverseSaleAtomic, executeContribution,
    bulkImport, restoreBackup, bulkWriting, bulkWritingRef, deletionEpoch,
    addPortfolio, deletePortfolio,
    saveGoals, saveSettings, saveProfile, saveIncomePlan, saveSheetObservations,
    saveItemSnapshots, loadItemSnapshots,
  }
}

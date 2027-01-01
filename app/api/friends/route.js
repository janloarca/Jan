import { genPseudonym as genPseudonymFrom } from '@/lib/friendsPseudonyms'
import { NextResponse } from 'next/server'
import { verifyAuth } from '@/lib/apiAuth'
import { getAdminDb } from '@/lib/firebase-admin'
import { FieldValue } from 'firebase-admin/firestore'
import { rateLimit } from '@/lib/rateLimit'
import crypto from 'crypto'
import { firestoreErrorCode, isTransientFirestoreError, isFirestoreQuotaError, withFirestoreTimeout, isQuotaCooldownActive, tripQuotaCooldown } from '@/lib/firestoreErrors'
import { sanitizeDayAsOf, boundedPct, publicMovers, sanitizeOob } from '@/lib/friendsStats'
import { statsForScope, groupStandings, assignRanks } from '@/lib/friendsGroups'
import { purgeUserFromGroupHistory, deleteGroupHistory } from '@/lib/friendsHistoryStore'
import { brokerVerification } from '@/lib/friendsVerified'
import { currentPeriod, profilePeriod, profileTimeZone, isCurrentForRanking, isPreviousPeriodClaim, claimTimeZone } from '@/lib/friendsPeriod'
import { resolveTimeZone } from '@/lib/calendarClock'

// Social layer: friend groups + a YTD-return leaderboard. Like shareTokens, the
// data lives in TOP-LEVEL collections that firestore.rules leaves default-deny,
// so the browser can never read another user's row — every access goes through
// this Admin-SDK route behind verifyAuth. The cardinal privacy rule: only
// percentages and symbols are ever stored/returned — NEVER money amounts.
//
// friendProfiles/{uid}: { uid, displayName, avatar, globalOptIn, pseudonym,
//   stats: { all: {ytd, day, movers[], updatedAt}, ibkr?: {...} }, updatedAt }
// friendGroups/{groupId}: { id, name, ownerUid, inviteCode, scope:'all'|'ibkr',
//   memberUids: string[], createdAt }

const MAX_GROUPS_PER_USER = 20
const MAX_MEMBERS = 30
const MAX_MOVERS = 5
const GLOBAL_SCAN_CAP = 500
const GLOBAL_TOP = 20
// Cachés en memoria por instancia (la cuota de Firestore ya se agotó en
// producción). El ranking global escanea hasta GLOBAL_SCAN_CAP documentos: se
// guarda 8 min POR MÉTRICA y cada usuario solo recibe su propia posición. Los
// grupos se guardan 90 s por usuario y se invalidan con cualquier escritura
// propia.
const GLOBAL_TTL_MS = 8 * 60 * 1000
const GROUPS_TTL_MS = 90 * 1000
const globalCache = new Map()
const groupsCache = new Map()
// La insignia "sincronizado" ya NO sale de nada que mande el cliente: se deriva
// de los vaults de broker, cuyo `lastSync` lo estampa la ruta del propio broker
// al terminar un sync exitoso. Ver lib/friendsVerified.js.

// Human-friendly invite codes: no 0/O/1/I/L to avoid transcription errors.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
function genCode(len = 7) {
  const bytes = crypto.randomBytes(len)
  let s = ''
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  return s
}

// La lista de nombres vive en lib/friendsPseudonyms.js. Los seudónimos ya
// asignados quedan guardados en el perfil y no se regeneran.
function genPseudonym() {
  return genPseudonymFrom((n) => crypto.randomInt(n))
}

// El acotado vive en lib/friendsStats.js y se IMPORTA, no se re-escribe: es la
// misma regla del lado del productor y del validador, y dos copias es como una
// se queda atrás (lo mismo que ya se hizo con sanitizeDayAsOf). Acá tenía su
// propia copia, así que al cambiar "clampear" por "descartar fuera de banda"
// habría quedado el servidor saturando lo que el cliente ya rechazaba.

// Server-side re-validation of the stats the client publishes — the client is
// untrusted, so every number goes through the shared band and anything
// amount-shaped is stripped.
function sanitizeStatBlock(raw) {
  if (!raw || typeof raw !== 'object') return null
  // ⛔ FASE JA6. `impactPct` NO se guarda. Junto al cambio de la posición dejaba
  // despejar su peso en el portafolio con una división. El orden de la lista lo
  // decide el cliente y se conserva tal cual, así que quitar el campo no cuesta
  // el ranking. Ver lib/friendsStats.js.
  const movers = publicMovers(raw.movers)
  const ytd = boundedPct(raw.ytd)
  const mtd = boundedPct(raw.mtd)
  return {
    ytd, mtd, day: boundedPct(raw.day), movers,
    // Solo la DIRECCIÓN del fuera-de-banda, y solo si el valor no se publicó.
    ytdOob: ytd == null ? sanitizeOob(raw.ytdOob) : null,
    mtdOob: mtd == null ? sanitizeOob(raw.mtdOob) : null,
    // FASE KO: de qué SESIÓN bursátil son `day` y `movers`. Un sábado, las
    // acciones traen el movimiento del viernes, así que sin esto el grupo
    // rankeaba "hoy" sobre datos de otra sesión. Es lo que manda el cliente y
    // el cliente no es de fiar, así que se acepta SOLO la forma exacta
    // 'YYYY-MM-DD' y nada más: una cadena arbitraria se descarta.
    dayAsOf: sanitizeDayAsOf(raw.dayAsOf),
    updatedAt: new Date().toISOString(),
  }
}

// Un grupo escopado NUNCA cae al portafolio completo.
//
// FASE JA5. Esto hacía `(scope === 'ibkr' && stats.ibkr) ? stats.ibkr :
// stats.all`, o sea un miembro SIN broker conectado dentro de un grupo "Solo
// IBKR" publicaba el retorno de TODO su portafolio, en silencio. Dos daños a la
// vez: la comparación deja de ser la que el grupo dice ser (una cuenta de
// broker contra un patrimonio entero), y esa persona está publicando MÁS de lo
// que aceptó al entrar a un grupo cuyo rótulo prometía que solo se comparte la
// cuenta del broker. Sin bloque para el alcance del grupo no se publica nada:
// la fila queda sin cifras y la tarjeta dice por qué.
// `statsForScope` y el armado de la tabla viven en lib/friendsGroups.js: desde
// FASE LR el correo semanal del grupo produce la MISMA tabla, y dos copias es
// como el correo del domingo y la pantalla del lunes terminan ordenando
// distinto sobre los mismos perfiles.

const FS_TIMEOUT_MS = 8000
const fsTimed = (promise, op) => withFirestoreTimeout(promise, FS_TIMEOUT_MS, `api/friends:${op}`)

// Las cachés de esta instancia pueden haberse armado en el período anterior
// (hasta 90 s los grupos, 8 min el global). Al servirlas se vuelven a
// descartar las filas cuyo período ya pasó, sin lecturas extra: cada fila
// lleva el período de su publicación.
//
// Cada fila se juzga con la zona de su dueño (`periodTz`, UTC para perfiles
// anteriores a la medianoche local) y con la de quien mira (`viewerTz`, la que
// manda el navegador en cada llamada): ver isCurrentForRanking.
function rowPeriod(r) {
  return r.periodYear != null && r.periodMonth != null ? { year: r.periodYear, month: r.periodMonth } : null
}

function maskGroupsForNow(groups, viewerTz = null, now = new Date()) {
  return (groups || []).map((g) => {
    const rows = (g.rows || []).map((r) => {
      const period = rowPeriod(r)
      const opts = { now, ownerTimeZone: r.periodTz || 'UTC', viewerTimeZone: viewerTz }
      const dropYtd = !isCurrentForRanking(period, { ...opts, metric: 'ytd' })
      const dropMtd = !isCurrentForRanking(period, { ...opts, metric: 'mtd' })
      if (!dropYtd && !dropMtd) return r
      return {
        ...r,
        ...(dropYtd ? { ytd: null, ytdOob: null, rank: null } : {}),
        ...(dropMtd ? { mtd: null, mtdOob: null, rankMtd: null } : {}),
      }
    })
    if (!rows.some((r, i) => r !== g.rows[i])) return g
    assignRanks(rows, 'ytd', 'rank')
    assignRanks(rows, 'mtd', 'rankMtd')
    return { ...g, rows }
  })
}

function globalRowsForNow(cached, metric, viewerTz = null, now = new Date()) {
  const rows = cached.all.filter((r) => isCurrentForRanking(rowPeriod(r), { metric, now, ownerTimeZone: r.periodTz || 'UTC', viewerTimeZone: viewerTz }))
  return rows.length === cached.all.length ? cached : { ...cached, all: rows }
}

function buildGlobalResponse(cached, uid, metric, mineMeta, stale = false) {
  const all = cached.all
  const yourRank = all.findIndex((r) => r.uid === uid)
  const top = all.slice(0, GLOBAL_TOP).map((r, i) => ({
    rank: i + 1, pseudonym: r.pseudonym, verified: r.verified, value: r.value, isYou: r.uid === uid,
  }))
  return {
    top,
    metric,
    yourRank: yourRank >= 0 ? yourRank + 1 : null,
    total: all.length,
    optedIn: !!mineMeta.optedIn,
    yourUpdatedAt: mineMeta.updatedAt || null,
    yourVerified: !!mineMeta.verified,
    ...(stale ? { stale: true } : {}),
  }
}

async function readGroup(db, groupId) {
  const doc = await fsTimed(db.collection('friendGroups').doc(groupId).get(), 'readGroup')
  return doc.exists ? { ...doc.data(), id: doc.id } : null
}

export async function POST(request) {
  const { limited } = await rateLimit(request, { maxRequests: 40 })
  if (limited) return NextResponse.json({ error: 'Too many requests', code: 'rate_limited' }, { status: 429 })

  const { uid, error } = await verifyAuth(request)
  if (error) return error

  const db = getAdminDb()
  if (!db) return NextResponse.json({ error: 'Server not configured' }, { status: 500 })

  let body
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }
  const { action } = body || {}
  const reqMetric = body?.metric === 'mtd' ? 'mtd' : 'ytd'
  // La zona del navegador que llama (null si no la manda o no es válida).
  const viewerTz = resolveTimeZone(body?.timeZone)
  if (isQuotaCooldownActive()) {
    if (action === 'list') {
      const staleGroups = groupsCache.get(uid)
      if (staleGroups) return NextResponse.json({ groups: maskGroupsForNow(staleGroups.groups, viewerTz), stale: true })
    }
    if (action === 'global') {
      const staleGlobal = globalCache.get(reqMetric)
      const mineMeta = staleGlobal?.byUid?.get(uid)
      if (staleGlobal && mineMeta) {
        return NextResponse.json(buildGlobalResponse(globalRowsForNow(staleGlobal, reqMetric, viewerTz), uid, reqMetric, mineMeta, true))
      }
    }
    return NextResponse.json({ error: 'Firestore quota exceeded', code: 8, retryable: true, quotaExceeded: true }, { status: 503 })
  }

  try {
    const profileRef = db.collection('friendProfiles').doc(uid)

    // ---- sync: publish my public stats + display meta ------------------------
    if (action === 'sync') {
      const all = sanitizeStatBlock(body.stats?.all)
      if (!all) return NextResponse.json({ error: 'Missing stats', code: 'missing_stats' }, { status: 400 })
      // Una pestaña abierta desde el período anterior puede mandar cifras
      // calculadas para ese período. Guardarlas ahora las fecharía como del
      // período nuevo, así que se rechazan y el cliente recalcula.
      if (isPreviousPeriodClaim(body)) {
        return NextResponse.json({ error: 'Stats belong to a previous period', code: 'stale_period' }, { status: 409 })
      }
      // El período se fecha en la zona del navegador que calculó las cifras
      // (medianoche local), y esa zona se guarda en el perfil para que los
      // lectores sepan cuándo vence.
      const syncTz = claimTimeZone(body)
      const syncPeriod = currentPeriod(new Date(), syncTz)
      const ibkr = sanitizeStatBlock(body.stats?.ibkr)

      // La insignia se decide acá, con lo que el servidor SÍ es dueño de saber.
      // Antes salía de `body.syncedPct`, o sea el cliente se la auto-otorgaba
      // mandando un 1; y no le habla al usuario, le habla a sus amigos. Una
      // sola lectura de la subcolección trae todos los vaults de broker de una
      // (`settings` tiene un puñado de docs: preferences, profile, ingest y los
      // vaults), en vez del pipeline completo que costaría recalcular el
      // porcentaje real.
      let verification = { verified: false }
      try {
        const settingsSnap = await fsTimed(db.collection('users').doc(uid).collection('settings').get(), 'sync:settings')
        const docs = settingsSnap.docs.map((d) => ({ id: d.id, data: d.data() }))
        // Con Amigos APAGADO el servidor rechaza la publicación, no solo el
        // cliente: apagar borra el perfil público (una decisión de privacidad),
        // y sin este guard cualquier superficie que publique de fondo (el
        // tablero publica una vez por día) lo RE-CREABA en silencio. Cuesta
        // cero lecturas extra: sale del MISMO snapshot que ya se lee para la
        // insignia. Fail-open a propósito: si la lectura falla no se puede
        // saber, y el gate del cliente sigue siendo la primera línea.
        const prefs = docs.find((d) => d.id === 'preferences')
        if (prefs?.data?.friendsEnabled === false) {
          return NextResponse.json({ error: 'Friends is disabled', code: 'friends_disabled' }, { status: 403 })
        }
        verification = brokerVerification(docs)
      } catch (err) {
        // Best-effort: un fallo de lectura no puede impedir publicar tus
        // números. Sin insignia es el lado correcto del error.
        console.error('[api/friends] verification read error:', err.message)
      }

      // La lectura de ajustes pudo cruzar el cambio de período.
      if (isPreviousPeriodClaim(body)) {
        return NextResponse.json({ error: 'Stats belong to a previous period', code: 'stale_period' }, { status: 409 })
      }
      const update = {
        uid,
        displayName: String(body.displayName || '').slice(0, 40) || 'Anónimo',
        avatar: String(body.avatar || '').slice(0, 8),
        // ⛔ `set(..., {merge:true})` arma su mascara con rutas HOJA, asi que
        // omitir `ibkr` NO lo borra: el bloque viejo sobrevive para siempre.
        // Quien desconecta su broker deja de mandarlo (buildPublishStats solo
        // lo emite si hay items `_source:'ibkr'`) y el servidor lo dejaba
        // intacto, o sea seguia publicando el retorno Y LOS SIMBOLOS de una
        // cuenta que ya no tiene, rankeando con una cifra fosil en los grupos
        // "Solo IBKR". Se borra EXPLICITAMENTE, que es lo unico que lo quita.
        stats: ibkr ? { all, ibkr } : { all, ibkr: FieldValue.delete() },
        // Señal de confianza: tiene un broker conectado y sincronizando. Nada
        // de esto viene del cuerpo, así que ya no se puede auto-otorgar.
        //
        // `syncedPct` se quita: era auto-reportado y NINGUNA superficie lo
        // leía, o sea el patrón "se escribe y nadie lo lee" que este archivo ya
        // documenta. Un doc viejo lo conserva hasta la próxima publicación de
        // esa persona; no sale a ningún lado.
        verified: verification.verified,
        updatedAt: new Date().toISOString(),
        periodYear: syncPeriod.year,
        periodMonth: syncPeriod.month,
        periodTz: syncTz,
      }
      await fsTimed(profileRef.set(update, { merge: true }), 'sync:write')
      groupsCache.delete(uid)
      globalCache.clear()
      // Se devuelve para que la pantalla muestre lo que de verdad quedó
      // guardado, en vez de una copia local que podría no coincidir.
      return NextResponse.json({ ok: true, verified: update.verified })
    }

    // ---- list: my groups + each group's leaderboard --------------------------
    if (action === 'list') {
      const cachedGroups = groupsCache.get(uid)
      if (cachedGroups && Date.now() - cachedGroups.at < GROUPS_TTL_MS) return NextResponse.json({ groups: maskGroupsForNow(cachedGroups.groups, viewerTz) })
      const snap = await fsTimed(db.collection('friendGroups').where('memberUids', 'array-contains', uid).get(), 'list:groups')
      const groups = []
      for (const gd of snap.docs) {
        const g = { id: gd.id, ...gd.data() }
        const memberUids = Array.isArray(g.memberUids) ? g.memberUids.slice(0, MAX_MEMBERS) : []
        // getAll en vez de N .get() sueltos: con 20 grupos de 30 miembros esto
        // pasaba de 600 lecturas por llamada, y desde que la pantalla tiene
        // jalar-para-refrescar se puede pedir muchas veces seguidas. Esta app ya
        // tocó el techo de cuota de Firestore en producción (FASE IE9).
        // ⚠️ getAll() SIN argumentos lanza (validateMinNumberOfArguments), así
        // que un grupo sin miembros tiene que cortocircuitar.
        const profs = memberUids.length === 0
          ? []
          : await fsTimed(db.getAll(...memberUids.map((m) => db.collection('friendProfiles').doc(m))), 'list:profiles')
        // La tabla la arma el módulo compartido (rows ordenadas, `outOfScope`,
        // `pendingCount`, los movers ya saneados). Acá solo se le agrega lo que
        // es propio de ESTA pantalla y que el correo no necesita: el código de
        // invitación y si sos el dueño.
        const { memberCount, pendingCount, rows } = groupStandings({
          group: { ...g, memberUids }, viewerUid: uid, viewerTimeZone: viewerTz,
          profiles: profs.filter((p) => p.exists).map((p) => ({ uid: p.id, profile: p.data() })),
        })
        groups.push({
          id: g.id, name: g.name, scope: g.scope || 'all',
          inviteCode: g.inviteCode, isOwner: g.ownerUid === uid,
          memberCount, pendingCount, rows,
        })
      }
      groups.sort((a, b) => a.name.localeCompare(b.name))
      groupsCache.set(uid, { at: Date.now(), groups })
      return NextResponse.json({ groups })
    }

    // ---- create-group --------------------------------------------------------
    if (action === 'create-group') {
      const name = String(body.name || '').slice(0, 40).trim()
      if (!name) return NextResponse.json({ error: 'Name required', code: 'name_required' }, { status: 400 })
      const scope = body.scope === 'ibkr' ? 'ibkr' : 'all'
      const owned = await db.collection('friendGroups').where('ownerUid', '==', uid).get()
      if (owned.size >= MAX_GROUPS_PER_USER) {
        return NextResponse.json({ error: `Max ${MAX_GROUPS_PER_USER} groups`, code: 'max_groups' }, { status: 400 })
      }
      const groupId = crypto.randomBytes(12).toString('hex')
      const inviteCode = genCode()
      const group = { id: groupId, name, ownerUid: uid, inviteCode, scope, memberUids: [uid], createdAt: new Date().toISOString() }
      await fsTimed(db.collection('friendGroups').doc(groupId).set(group), 'create-group')
      groupsCache.delete(uid)
      return NextResponse.json({ group: { id: groupId, name, scope, inviteCode, isOwner: true, memberCount: 1, rows: [] } })
    }

    // ---- join: enforce the member cap atomically -----------------------------
    if (action === 'join') {
      const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (!code) return NextResponse.json({ error: 'Code required', code: 'code_required' }, { status: 400 })
      const snap = await db.collection('friendGroups').where('inviteCode', '==', code).limit(1).get()
      if (snap.empty) return NextResponse.json({ error: 'Invalid code', code: 'invalid_code' }, { status: 404 })
      const groupRef = snap.docs[0].ref
      const result = await db.runTransaction(async (tx) => {
        const doc = await tx.get(groupRef)
        const g = doc.data()
        const members = Array.isArray(g.memberUids) ? g.memberUids : []
        if (members.includes(uid)) return { already: true, id: doc.id }
        if (members.length >= MAX_MEMBERS) return { full: true }
        tx.update(groupRef, { memberUids: [...members, uid] })
        return { id: doc.id }
      })
      if (result.full) return NextResponse.json({ error: 'Group is full', code: 'group_full' }, { status: 400 })
      groupsCache.delete(uid)
      return NextResponse.json({ ok: true, groupId: result.id })
    }

    // ---- leave: owner leaving transfers ownership, or deletes if last --------
    if (action === 'leave' || action === 'kick') {
      const groupId = String(body.groupId || '')
      const group = await readGroup(db, groupId)
      if (!group) return NextResponse.json({ error: 'Unknown group', code: 'group_gone' }, { status: 404 })
      const target = action === 'kick' ? String(body.uid || '') : uid
      if (action === 'kick' && group.ownerUid !== uid) {
        return NextResponse.json({ error: 'Only the owner can remove members', code: 'owner_only' }, { status: 403 })
      }
      const members = (group.memberUids || []).filter((m) => m !== target)
      const groupRef = db.collection('friendGroups').doc(groupId)
      if (members.length === 0) {
        await fsTimed(groupRef.delete(), 'leave:delete')
      } else {
        const patch = { memberUids: members }
        if (group.ownerUid === target) patch.ownerUid = members[0] // transfer to oldest remaining
        await fsTimed(groupRef.update(patch), 'leave:update')
      }
      groupsCache.delete(uid)
      groupsCache.delete(target)
      return NextResponse.json({ ok: true })
    }

    // ---- rename / delete-group (owner only) ----------------------------------
    if (action === 'rename') {
      const groupId = String(body.groupId || '')
      const name = String(body.name || '').slice(0, 40).trim()
      if (!name) return NextResponse.json({ error: 'Name required', code: 'name_required' }, { status: 400 })
      const group = await readGroup(db, groupId)
      if (!group) return NextResponse.json({ error: 'Unknown group', code: 'group_gone' }, { status: 404 })
      if (group.ownerUid !== uid) return NextResponse.json({ error: 'Only the owner can rename', code: 'owner_only' }, { status: 403 })
      await fsTimed(db.collection('friendGroups').doc(groupId).update({ name }), 'rename')
      groupsCache.delete(uid)
      return NextResponse.json({ ok: true })
    }
    if (action === 'delete-group') {
      const groupId = String(body.groupId || '')
      const group = await readGroup(db, groupId)
      if (!group) return NextResponse.json({ error: 'Unknown group', code: 'group_gone' }, { status: 404 })
      if (group.ownerUid !== uid) return NextResponse.json({ error: 'Only the owner can delete' }, { status: 403 })
      // La subcolección PRIMERO: Firestore no la borra con el doc padre, y
      // borrado el padre queda huérfana, sin ninguna pantalla desde la cual
      // verla ni limpiarla. Al revés, un fallo acá deja el grupo en pie con su
      // historia intacta, que es un estado consistente.
      await fsTimed(deleteGroupHistory({ db, groupId }), 'delete-group:history')
      await fsTimed(db.collection('friendGroups').doc(groupId).delete(), 'delete-group')
      groupsCache.delete(uid)
      return NextResponse.json({ ok: true })
    }

    // ---- global anonymous leaderboard ---------------------------------------
    if (action === 'global-optin') {
      const on = !!body.on
      const patch = { globalOptIn: on }
      if (on) {
        const cur = await profileRef.get()
        if (!cur.exists) return NextResponse.json({ error: 'Sync your profile first' }, { status: 400 })
        if (!cur.data().pseudonym) patch.pseudonym = String(body.pseudonym || '').slice(0, 30) || genPseudonym()
      }
      await fsTimed(profileRef.set(patch, { merge: true }), 'global-optin')
      groupsCache.delete(uid)
      globalCache.clear()
      return NextResponse.json({ ok: true, pseudonym: patch.pseudonym })
    }
    if (action === 'global') {
      const metric = reqMetric
      // Anonymity: return ONLY pseudonym + the ranked % — never uid, movers, or symbols.
      let cached = globalCache.get(metric)
      if (!cached || Date.now() - cached.at >= GLOBAL_TTL_MS) {
        const snap = await fsTimed(
          db.collection('friendProfiles').where('globalOptIn', '==', true).limit(GLOBAL_SCAN_CAP).get(),
          'global:scan'
        )
        const byUid = new Map()
        const rows = []
        for (const d of snap.docs) {
          const p = d.data()
          byUid.set(d.id, {
            optedIn: true,
            updatedAt: p.updatedAt || null,
            verified: !!p.verified,
          })
          const period = profilePeriod(p)
          const ownerTz = profileTimeZone(p)
          // La caché es compartida entre quienes miran: acá solo se descarta lo
          // vencido para su DUEÑO; el filtro de quien mira va al servir.
          const current = isCurrentForRanking(period, { metric, ownerTimeZone: ownerTz })
          const value = current ? (statsForScope(p, 'all')?.[metric] ?? null) : null
          if (value != null) {
            rows.push({ uid: d.id, pseudonym: p.pseudonym || 'Anónimo', verified: !!p.verified, value, periodYear: period.year, periodMonth: period.month, periodTz: ownerTz })
          }
        }
        rows.sort((a, b) => b.value - a.value)
        cached = { at: Date.now(), all: rows, byUid }
        globalCache.set(metric, cached)
      }
      // Si el usuario ya vino en el escaneo (globalOptIn === true), su estado,
      // última publicación e insignia ya están en `byUid` con 0 lecturas extra.
      // Solo consultamos su doc cuando no apareció en el escaneo.
      let mineMeta = cached.byUid?.get(uid) || null
      if (!mineMeta) {
        const mine = await fsTimed(profileRef.get(), 'global:mine')
        mineMeta = {
          optedIn: mine.exists ? !!mine.data().globalOptIn : false,
          updatedAt: mine.exists ? (mine.data().updatedAt || null) : null,
          verified: mine.exists ? !!mine.data().verified : false,
        }
      }
      return NextResponse.json(buildGlobalResponse(globalRowsForNow(cached, metric, viewerTz), uid, metric, mineMeta, false))
    }

    // ---- disable: purge my public presence -----------------------------------
    if (action === 'disable') {
      const snap = await db.collection('friendGroups').where('memberUids', 'array-contains', uid).get()
      await Promise.all(snap.docs.map(async (gd) => {
        const g = gd.data()
        const members = (g.memberUids || []).filter((m) => m !== uid)
        // ⛔ La memoria semanal (FASE LS) guarda uid, nombre y porcentajes de
        // cada persona, semana por semana. Sin esto, apagar Amigos borraba el
        // perfil público y dejaba TODO eso vivo en `history`, o sea la promesa
        // de la pantalla era falsa. Y un grupo borrado no se lleva su
        // subcolección: Firestore no borra subcolecciones con el doc padre, así
        // que quedaban fotos huérfanas que ninguna pantalla puede mostrar ni
        // limpiar.
        if (members.length === 0) {
          await deleteGroupHistory({ db, groupId: gd.id })
          return gd.ref.delete()
        }
        await purgeUserFromGroupHistory({ db, groupId: gd.id, uid })
        const patch = { memberUids: members }
        if (g.ownerUid === uid) patch.ownerUid = members[0]
        return gd.ref.update(patch)
      }))
      // ⛔ SIN `.catch(() => {})`. Este es el unico borrado que cumple la
      // promesa de privacidad de la pantalla ("se borra tu perfil publico al
      // instante"), y tragarse su error devolvia 200 sobre un perfil que sigue
      // vivo: con `globalOptIn:true`, seudonimo, retorno y movers, o sea
      // seguia saliendo en el ranking global. Un fallo tiene que LLEGAR al
      // cliente (que ya lee `res.ok` desde FASE JA5) para que el interruptor
      // no diga "desactivado" sobre datos publicados. El catch de la ruta lo
      // convierte en 500.
      await fsTimed(profileRef.delete(), 'disable:delete')
      groupsCache.delete(uid)
      globalCache.clear()
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  } catch (err) {
    // El codigo de gRPC ES el diagnostico (cuota, indice faltante, permisos): se
    // imprime con el stack y viaja en el cuerpo, para que una captura baste.
    const code = firestoreErrorCode(err)
    const isQuota = isFirestoreQuotaError(err?.message || err) || code === 8
    if (isQuota) tripQuotaCooldown()
    console.error('[api/friends] error:', code, err.message, err.stack)
    const retryable = isQuota || isTransientFirestoreError(err)
    if (retryable) {
      if (action === 'list') {
        const staleGroups = groupsCache.get(uid)
        if (staleGroups) return NextResponse.json({ groups: maskGroupsForNow(staleGroups.groups, viewerTz), stale: true })
      }
      if (action === 'global') {
        const staleGlobal = globalCache.get(reqMetric)
        const mineMeta = staleGlobal?.byUid?.get(uid)
        if (staleGlobal && mineMeta) {
          return NextResponse.json(buildGlobalResponse(globalRowsForNow(staleGlobal, reqMetric, viewerTz), uid, reqMetric, mineMeta, true))
        }
      }
    }
    return NextResponse.json({ error: 'Internal server error', code: code ?? null, retryable, quotaExceeded: isQuota }, { status: retryable ? 503 : 500 })
  }
}

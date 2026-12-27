import { useState, useEffect, useCallback } from 'react'
import { authFetch } from '@/lib/authFetch'

// Las reglas por comercio que el usuario enseñó corrigiendo categorías.
//
// Vive en un hook y no en cada página porque las necesitan DOS superficies (el
// importador de Flujo y el del tablero) y una de las dos no las tenía: el
// importador del tablero clasificaba con CERO reglas aprendidas, así que el
// mismo estado de cuenta daba resultados distintos según desde dónde se
// subiera. Con el fetch duplicado, ese hueco vuelve en la siguiente pantalla
// que monte un importador.
//
// Caché en memoria por uid (5 min) + acción liviana `rules` (1 lectura en vez
// de 1 + hasta 5 de `ingestTokens/*`): evita disparar POST /api/ingest en cada
// cambio de pestaña entre Patrimonio y Flujo.
const RULES_TTL_MS = 5 * 60 * 1000
const rulesCache = new Map()
const rulesInflight = new Map()

function fetchUserRules(uid) {
  const hit = rulesCache.get(uid)
  if (hit && Date.now() - hit.at < RULES_TTL_MS) return Promise.resolve(hit.rules)
  const pending = rulesInflight.get(uid)
  if (pending) return pending
  const p = authFetch('/api/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'rules' }),
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (Array.isArray(d?.rules)) {
        rulesCache.set(uid, { at: Date.now(), rules: d.rules })
        return d.rules
      }
      return hit?.rules || null
    })
    .catch(() => hit?.rules || null)
    .finally(() => { rulesInflight.delete(uid) })
  rulesInflight.set(uid, p)
  return p
}

export function useIngestRules(user) {
  const uid = user?.uid || null
  const [rules, setRules] = useState(() => (uid && rulesCache.get(uid)?.rules) || [])

  useEffect(() => {
    if (!uid) return
    let cancelled = false
    fetchUserRules(uid).then((list) => {
      if (!cancelled && Array.isArray(list)) setRules(list)
    })
    return () => { cancelled = true }
  }, [uid])

  // Enseña una sola corrección. `label` es cómo el usuario llama al comercio en
  // sus palabras; no participa del matching, pero es lo que después permite
  // mostrar "DONALD · mecánico" en vez de un código del banco.
  const learn = useCallback(async (merchant, category, label = null) => {
    if (!merchant || !category) return
    const res = await authFetch('/api/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'learn', merchant, category, label: label || null }),
    })
    const data = res.ok ? await res.json().catch(() => null) : null
    if (Array.isArray(data?.rules)) {
      if (uid) rulesCache.set(uid, { at: Date.now(), rules: data.rules })
      setRules(data.rules)
    }
    return data
  }, [uid])

  // Un lote. La copia local se actualiza con la ÚLTIMA respuesta del servidor,
  // que ya contiene todas las reglas acumuladas.
  const learnMany = useCallback(async (entries) => {
    if (!Array.isArray(entries) || entries.length === 0) return
    for (const e of entries) await learn(e?.merchant, e?.category, e?.label)
  }, [learn])

  return { rules, setRules, learn, learnMany }
}

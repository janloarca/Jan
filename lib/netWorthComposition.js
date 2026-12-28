// Composición del patrimonio por clase de activo. Puro: mismos grupos,
// mismos porcentajes y el mismo orden de lectura que la card del patrimonio
// mostraba adentro. Extraído para que el bloque separado no pueda divergir.

import { getTypeCategory, getItemValue, isExcludedFromNetWorth } from '../components/dashboard/utils'

export const COMPOSITION_ORDER = ['bonds', 'stocks', 'crypto', 'banks']

export const COMPOSITION_MATTE_COLORS = {
  stocks: 'var(--text-primary)',
  bonds: '#5C646B',
  funds: '#B08D57',
  crypto: '#8C5A3C',
  realestate: '#2D6A4F',
  alternatives: '#6D5B6E',
  banks: '#8B857C',
  receivables: '#A59E94',
  debts: '#9E3B33',
  other: '#B8B2A8',
}

const COMPOSITION_MATTE_FALLBACK = ['#5C646B', '#B08D57', '#2D6A4F', '#8C5A3C', '#6D5B6E', '#8B857C']

export const CATEGORY_LABELS = {
  banks: { es: 'Caja & Bancos', en: 'Cash & Banks' },
  funds: { es: 'Fondos', en: 'Funds' },
  stocks: { es: 'Acciones', en: 'Stocks' },
  crypto: { es: 'Cripto', en: 'Crypto' },
  alternatives: { es: 'Alternativos', en: 'Alternatives' },
  bonds: { es: 'Bonos', en: 'Bonds' },
  realestate: { es: 'Bienes Raíces', en: 'Real Estate' },
  receivables: { es: 'Por Cobrar', en: 'Receivables' },
  other: { es: 'Otros', en: 'Other' },
}

export function buildNetWorthComposition(items) {
  if (!items || items.length === 0) return []
  const byGroup = {}
  let total = 0
  items.forEach((it) => {
    if (it.isDebt || isExcludedFromNetWorth(it)) return
    const val = getItemValue(it)
    if (val <= 0) return
    const key = getTypeCategory(it)
    byGroup[key] = (byGroup[key] || 0) + val
    total += val
  })
  let segs = Object.entries(byGroup)
    .map(([name, value], i) => ({
      name, value,
      pct: total > 0 ? (value / total) * 100 : 0,
      color: COMPOSITION_MATTE_COLORS[name] || COMPOSITION_MATTE_FALLBACK[i % COMPOSITION_MATTE_FALLBACK.length],
    }))
    .sort((a, b) => b.value - a.value)
  if (segs.length > 5) {
    const tail = segs.slice(4)
    segs = segs.slice(0, 4)
    segs.push({
      name: '_more', isOther: true, count: tail.length,
      value: tail.reduce((s, x) => s + x.value, 0),
      pct: tail.reduce((s, x) => s + x.pct, 0),
      color: 'var(--text-muted)',
    })
  }
  const rank = (seg) => {
    if (seg.isOther) return 1e9
    const i = COMPOSITION_ORDER.indexOf(seg.name)
    return i >= 0 ? i : COMPOSITION_ORDER.length
  }
  return segs
    .map((seg, i) => ({ seg, i }))
    .sort((a, b) => (rank(a.seg) - rank(b.seg)) || (a.i - b.i))
    .map(({ seg }) => seg)
}

export function compositionLabel(seg, lang) {
  if (seg.isOther) return lang === 'es' ? `Otros (${seg.count})` : `Others (${seg.count})`
  return CATEGORY_LABELS[seg.name]?.[lang] || seg.name
}

// Campos simples que se pueden llenar dentro de Completar información,
// sin abrir el editor entero. Los demás hallazgos siguen usando su acción
// de siempre (historia, revisión, desglose, editor).

import { parseAmount } from './numberParse'

export const INLINE_FIELDS = {
  assetCountry: { kind: 'country', es: 'Elegir país', en: 'Choose country', labelEs: 'País', labelEn: 'Country' },
  acquisitionDate: { kind: 'date', es: 'Poner fecha', en: 'Set date', labelEs: 'Fecha de adquisición', labelEn: 'Acquisition date' },
  maturityDate: { kind: 'date', es: 'Poner vencimiento', en: 'Set maturity', labelEs: 'Vencimiento', labelEn: 'Maturity' },
  industry: { kind: 'industry', es: 'Elegir industria', en: 'Choose industry', labelEs: 'Industria', labelEn: 'Industry' },
  investmentStyle: { kind: 'style', es: 'Elegir estilo', en: 'Choose style', labelEs: 'Estilo de inversión', labelEn: 'Investment style' },
  currency: { kind: 'currency', es: 'Elegir moneda', en: 'Choose currency', labelEs: 'Moneda', labelEn: 'Currency' },
  institution: { kind: 'text', es: 'Poner institución', en: 'Set institution', labelEs: 'Institución', labelEn: 'Institution' },
  purchasePrice: { kind: 'number', es: 'Poner costo', en: 'Set cost', labelEs: 'Costo', labelEn: 'Cost' },
}

export function inlineFieldOf(finding) {
  if (!finding || finding.action?.kind !== 'edit-item') return null
  return INLINE_FIELDS[finding.action.field] || null
}

// El costo se guarda en la moneda del ítem. `_originalCurrency` puede ser la
// moneda de la cotización (`marketCurrency`), que no es la del costo.
export function itemCurrencyOf(item) {
  return item?.currency || 'USD'
}

export function isEditorMarketAsset(item) {
  if (!item) return false
  const t = item.type || ''
  const privateStock = t === 'Stock' && (item.subtype === 'private_common' || item.subtype === 'private_preferred' || item.subtype === 'private')
  return /stock|crypto|fund|etf/i.test(t) && !/realestate/i.test(t) && !privateStock
}

export function itemHasAmounts(item) {
  const purchase = Number(item?._originalPurchasePrice ?? item?.purchasePrice) || 0
  const current = Number(item?._originalPrice ?? item?.currentPrice) || 0
  return purchase > 0 || current > 0
}

// "1,000" y "1.000" el parser compartido los lee como 1, y "1,234" como 1234.
// En este panel un grupo de tres dígitos no se guarda a ciegas.
export function ambiguousInlineCost(value) {
  const s = String(value ?? '').trim().replace(/\s/g, '')
  return /^\d+[.,]\d{3}$/.test(s)
}

export function parseInlineCost(value) {
  const raw = String(value ?? '').trim()
  if (!raw || !/\d/.test(raw) || ambiguousInlineCost(raw)) return null
  const n = parseAmount(raw)
  if (!Number.isFinite(n) || n <= 0) return null
  return n
}

export function patchForInlineField(field, value) {
  if (value == null || value === '') return null
  if (field === 'purchasePrice') {
    const n = parseInlineCost(value)
    if (n == null) return null
    return { purchasePrice: n }
  }
  if (field === 'industry') {
    return { industry: value, classificationSource: { industry: 'user' } }
  }
  return { [field]: value }
}

// Misma pregunta que el editor: con montos ya cargados, cambiar la moneda
// no puede adivinar si hay que convertir o solo corregir la etiqueta.
export function currencyChangePatch(item, to, mode, convert) {
  if (!item || !to) return null
  const from = itemCurrencyOf(item)
  const patch = { currency: to }
  // Un activo de mercado no guarda currentPrice: es la cotización viva.
  // El editor tampoco lo escribe (EditAccountModal). El panel abre ese editor
  // para estos activos, y este parche queda como red de seguridad.
  if (isEditorMarketAsset(item)) return patch
  if (mode !== 'convert' || !convert || from === to) return patch
  const purchase = item._originalPurchasePrice ?? item.purchasePrice
  const current = item._originalPrice ?? item.currentPrice
  if (purchase !== '' && purchase != null && Number(purchase) !== 0) {
    const next = convert(Number(purchase), from, to)
    if (next != null && Number.isFinite(next)) patch.purchasePrice = next
  }
  if (current !== '' && current != null && Number(current) !== 0) {
    const next = convert(Number(current), from, to)
    if (next != null && Number.isFinite(next)) patch.currentPrice = next
  }
  return patch
}

const SEV_RANK = { high: 0, medium: 1, low: 2 }

export function sortFindingsBySeverity(findings) {
  return [...(findings || [])].sort((a, b) => (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9))
}

export function suggestionActionLabel(finding, lang = 'es') {
  const patch = finding?.suggestion?.patch || {}
  const t = (es, en) => (lang === 'es' ? es : en)
  if (patch.acquisitionDate) return t(`Usar ${patch.acquisitionDate}`, `Use ${patch.acquisitionDate}`)
  if (patch.assetCountry) return t(`Usar ${patch.assetCountry}`, `Use ${patch.assetCountry}`)
  if (patch.industry) return t(`Usar ${patch.industry}`, `Use ${patch.industry}`)
  if (patch.currency) return t(`Usar ${patch.currency}`, `Use ${patch.currency}`)
  return t('Aplicar sugerencia', 'Apply suggestion')
}

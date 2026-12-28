// Campos simples que se pueden llenar dentro de Completar información,
// sin abrir el editor entero. Los demás hallazgos siguen usando su acción
// de siempre (historia, revisión, desglose, editor).

export const INLINE_FIELDS = {
  assetCountry: { kind: 'country', es: 'Elegir país', en: 'Choose country' },
  acquisitionDate: { kind: 'date', es: 'Poner fecha', en: 'Set date' },
  maturityDate: { kind: 'date', es: 'Poner vencimiento', en: 'Set maturity' },
  industry: { kind: 'industry', es: 'Elegir industria', en: 'Choose industry' },
  investmentStyle: { kind: 'style', es: 'Elegir estilo', en: 'Choose style' },
  currency: { kind: 'currency', es: 'Elegir moneda', en: 'Choose currency' },
  institution: { kind: 'text', es: 'Poner institución', en: 'Set institution' },
  purchasePrice: { kind: 'number', es: 'Poner costo', en: 'Set cost' },
}

export function inlineFieldOf(finding) {
  if (!finding || finding.action?.kind !== 'edit-item') return null
  return INLINE_FIELDS[finding.action.field] || null
}

export function patchForInlineField(field, value) {
  if (value == null || value === '') return null
  if (field === 'purchasePrice') {
    const n = Number(value)
    if (!Number.isFinite(n) || n <= 0) return null
    return { purchasePrice: n }
  }
  if (field === 'industry') {
    return { industry: value, classificationSource: { industry: 'user' } }
  }
  return { [field]: value }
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

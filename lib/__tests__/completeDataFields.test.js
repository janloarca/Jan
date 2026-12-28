import { inlineFieldOf, patchForInlineField, sortFindingsBySeverity, suggestionActionLabel } from '../completeDataFields'

test('los campos simples se reconocen y los complejos no', () => {
  expect(inlineFieldOf({ action: { kind: 'edit-item', field: 'assetCountry' } }).kind).toBe('country')
  expect(inlineFieldOf({ action: { kind: 'edit-item', field: 'incomeDestination' } })).toBeNull()
  expect(inlineFieldOf({ action: { kind: 'cashflow' } })).toBeNull()
})

test('el parche de industria marca el origen como elegido por el usuario', () => {
  expect(patchForInlineField('industry', 'Technology')).toEqual({
    industry: 'Technology', classificationSource: { industry: 'user' },
  })
  expect(patchForInlineField('purchasePrice', '0')).toBeNull()
})

test('ordena importante antes que recomendable e informativa', () => {
  const sorted = sortFindingsBySeverity([
    { id: 'a', severity: 'low' },
    { id: 'b', severity: 'high' },
    { id: 'c', severity: 'medium' },
  ])
  expect(sorted.map((f) => f.id)).toEqual(['b', 'c', 'a'])
})

test('la sugerencia nombra el valor que va a guardar', () => {
  expect(suggestionActionLabel({ suggestion: { patch: { acquisitionDate: '2022-01-15' } } }, 'es')).toBe('Usar 2022-01-15')
})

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
  expect(patchForInlineField('purchasePrice', '10,50')).toEqual({ purchasePrice: 10.5 })
  expect(patchForInlineField('purchasePrice', 'abc')).toBeNull()
  expect(patchForInlineField('purchasePrice', '1,000')).toBeNull()
  expect(patchForInlineField('purchasePrice', '1.000')).toBeNull()
  expect(patchForInlineField('purchasePrice', '2,000')).toBeNull()
  expect(patchForInlineField('purchasePrice', '1,234')).toBeNull()
  expect(patchForInlineField('purchasePrice', '1000')).toEqual({ purchasePrice: 1000 })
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

test('cambiar moneda con montos puede convertir o solo reetiquetar', () => {
  const { currencyChangePatch } = require('../completeDataFields')
  const item = { currency: 'USD', _originalCurrency: 'USD', _originalPurchasePrice: 100, _originalPrice: 120 }
  const convert = (n, from, to) => (from === 'USD' && to === 'GTQ' ? n * 7.8 : n)
  expect(currencyChangePatch(item, 'GTQ', 'relabel', convert)).toEqual({ currency: 'GTQ' })
  expect(currencyChangePatch(item, 'GTQ', 'convert', convert)).toEqual({ currency: 'GTQ', purchasePrice: 780, currentPrice: 936 })
})

test('en un activo de mercado el cambio de moneda no escribe la cotización viva', () => {
  const { currencyChangePatch } = require('../completeDataFields')
  const item = {
    type: 'Stock', symbol: 'AAPL', currency: 'USD', marketCurrency: 'EUR',
    _originalCurrency: 'EUR', _originalPurchasePrice: 100, _originalPrice: 195,
  }
  const convert = (n) => n * 2
  expect(currencyChangePatch(item, 'GTQ', 'convert', convert)).toEqual({ currency: 'GTQ' })
})

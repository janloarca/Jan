/** @jest-environment jsdom */
const React = require('react')
const { render, screen, fireEvent } = require('@testing-library/react')
const EnrichModal = require('../EnrichModal').default

beforeEach(() => { try { localStorage.clear() } catch {} })

const items = [
  { id: 'aapl', name: 'Apple Demo', symbol: 'AAPL', type: 'Stock', quantity: 2, currentPrice: 100, purchasePrice: 90, currency: 'USD', institution: 'Broker Demo' },
]

const findings = [
  {
    id: 'no-country:aapl', code: 'no-country', severity: 'medium', itemId: 'aapl',
    textEs: 'Falta el país de Apple Demo', textEn: 'Apple Demo is missing a country',
    action: { kind: 'edit-item', field: 'assetCountry' }, suggestion: null,
  },
]

test('abre mostrando lo que falta, sin un selector previo', () => {
  render(<EnrichModal items={items} findings={findings} pendingCount={1} lang="es" onClose={() => {}} />)
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(screen.getByText('Falta el país de Apple Demo')).toBeTruthy()
  expect(screen.getByText('1 dato por completar')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Completar' })).toBeTruthy()
})

test('en inglés dice qué falta y cómo completarlo', () => {
  render(<EnrichModal items={items} findings={findings} pendingCount={1} lang="en" onClose={() => {}} />)
  expect(screen.getByText('Apple Demo is missing a country')).toBeTruthy()
  expect(screen.getByText('1 detail to complete')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Complete' })).toBeTruthy()
})

test('Completar cierra el panel y abre el editor en el campo del hallazgo', () => {
  const onClose = jest.fn()
  const onEditItem = jest.fn()
  render(<EnrichModal items={items} findings={findings} pendingCount={1} lang="es" onClose={onClose} onEditItem={onEditItem} />)
  fireEvent.click(screen.getByRole('button', { name: 'Completar' }))
  expect(onClose).toHaveBeenCalled()
  expect(onEditItem).toHaveBeenCalledWith(items[0], 'assetCountry')
})

test('conserva revisar todas las cuentas y elegir una institución', () => {
  const onReviewAll = jest.fn()
  render(<EnrichModal items={items} findings={findings} pendingCount={1} lang="es" onClose={() => {}} onReviewAll={onReviewAll} />)
  expect(screen.getByRole('button', { name: /Una institución en específico/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Revisar todas las cuentas/ }))
  expect(onReviewAll).toHaveBeenCalled()
})

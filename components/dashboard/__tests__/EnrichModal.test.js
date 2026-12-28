/** @jest-environment jsdom */
const React = require('react')
const { render, screen, fireEvent, waitFor } = require('@testing-library/react')
const EnrichModal = require('../EnrichModal').default

beforeEach(() => { try { localStorage.clear() } catch {} })

const items = [
  { id: 'aapl', name: 'Apple Demo', symbol: 'AAPL', type: 'Stock', quantity: 2, currentPrice: 100, purchasePrice: 90, currency: 'USD', institution: 'Broker Demo' },
  { id: 'bond', name: 'Bono Demo', symbol: 'BONO-DEMO', type: 'Bond', quantity: 1, currentPrice: 1000, purchasePrice: 1000, currency: 'USD', institution: 'Broker Demo' },
]

const findings = [
  {
    id: 'no-acq-date:aapl', code: 'no-acq-date', severity: 'high', itemId: 'aapl',
    textEs: 'Apple Demo no tiene fecha de adquisición', textEn: 'Apple Demo has no acquisition date',
    action: { kind: 'edit-item', field: 'acquisitionDate' }, suggestion: null,
  },
  {
    id: 'no-country:bond', code: 'no-country', severity: 'low', itemId: 'bond',
    textEs: 'Bono Demo no dice en qué país está', textEn: 'Bono Demo has no country',
    action: { kind: 'edit-item', field: 'assetCountry' }, suggestion: null,
  },
]

test('abre mostrando lo que falta, con lo importante primero', () => {
  render(<EnrichModal items={items} findings={findings} pendingCount={2} lang="es" onClose={() => {}} onApplySuggestion={async () => {}} />)
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(screen.queryByText(/Esto es lo que falta/)).toBeNull()
  const texts = screen.getAllByText(/Apple Demo no tiene fecha|Bono Demo no dice/).map((n) => n.textContent)
  expect(texts[0]).toMatch(/Apple Demo/)
  expect(screen.getByRole('button', { name: 'Poner fecha' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Elegir país' })).toBeTruthy()
})

test('en inglés nombra la acción de cada hueco', () => {
  render(<EnrichModal items={items} findings={findings} pendingCount={2} lang="en" onClose={() => {}} onApplySuggestion={async () => {}} />)
  expect(screen.getByRole('button', { name: 'Set date' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Choose country' })).toBeTruthy()
})

test('un campo simple se llena dentro del panel', async () => {
  const onApplySuggestion = jest.fn(async () => {})
  const onClose = jest.fn()
  render(<EnrichModal items={items} findings={findings} pendingCount={2} lang="es" onClose={onClose} onApplySuggestion={onApplySuggestion} />)
  fireEvent.click(screen.getByRole('button', { name: 'Elegir país' }))
  fireEvent.change(screen.getByLabelText('País'), { target: { value: 'GT' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  await waitFor(() => expect(onApplySuggestion).toHaveBeenCalledWith('bond', { assetCountry: 'GT' }))
  expect(onClose).not.toHaveBeenCalled()
})

test('un hallazgo que no es un campo simple sigue abriendo el editor', () => {
  const onClose = jest.fn()
  const onEditItem = jest.fn()
  const income = [{
    id: 'income-no-dest:aapl', code: 'income-no-dest', severity: 'medium', itemId: 'aapl',
    textEs: 'Falta la cuenta destino', textEn: 'Missing destination',
    action: { kind: 'edit-item', field: 'incomeDestination' }, suggestion: null,
  }]
  render(<EnrichModal items={items} findings={income} pendingCount={1} lang="es" onClose={onClose} onEditItem={onEditItem} onApplySuggestion={async () => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Elegir cuenta destino' }))
  expect(onClose).toHaveBeenCalled()
  expect(onEditItem).toHaveBeenCalledWith(items[0], 'incomeDestination')
})

test('un costo ambiguo como 1,000 no se guarda', async () => {
  const onApplySuggestion = jest.fn(async () => {})
  const costItems = [{ id: 'bond', name: 'Bono Demo', symbol: 'BONO', type: 'Bond', quantity: 1, purchasePrice: 0, currentPrice: 0, currency: 'USD', institution: 'X' }]
  const costFinding = [{
    id: 'no-cost:bond', code: 'no-cost-basis', severity: 'medium', itemId: 'bond',
    textEs: 'Bono Demo no tiene costo', textEn: 'Bono Demo has no cost',
    action: { kind: 'edit-item', field: 'purchasePrice' }, suggestion: null,
  }]
  render(<EnrichModal items={costItems} findings={costFinding} pendingCount={1} lang="es" onClose={() => {}} onApplySuggestion={onApplySuggestion} />)
  fireEvent.click(screen.getByRole('button', { name: 'Poner costo' }))
  fireEvent.change(screen.getByLabelText('Costo (USD)'), { target: { value: '1,000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/ambiguo/)
  expect(onApplySuggestion).not.toHaveBeenCalled()
})

test('la moneda de un activo de mercado abre el editor', () => {
  const onClose = jest.fn()
  const onEditItem = jest.fn()
  const market = [{ id: 'aapl', name: 'Apple Demo', symbol: 'AAPL', type: 'Stock', quantity: 2, purchasePrice: 90, currentPrice: 100, currency: 'USD', institution: 'X' }]
  const finding = [{
    id: 'no-currency:aapl', code: 'no-currency', severity: 'medium', itemId: 'aapl',
    textEs: 'Apple Demo no tiene moneda', textEn: 'Apple Demo has no currency',
    action: { kind: 'edit-item', field: 'currency' }, suggestion: null,
  }]
  render(<EnrichModal items={market} findings={finding} pendingCount={1} lang="es" onClose={onClose} onEditItem={onEditItem} onApplySuggestion={async () => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Elegir moneda en el editor' }))
  expect(onClose).toHaveBeenCalled()
  expect(onEditItem).toHaveBeenCalledWith(market[0], 'currency')
})

test('un costo inválido no se guarda y dice el error', async () => {
  const onApplySuggestion = jest.fn(async () => {})
  const costItems = [{ id: 'bond', name: 'Bono Demo', symbol: 'BONO', type: 'Bond', quantity: 1, purchasePrice: 0, currentPrice: 0, currency: 'GTQ', _originalCurrency: 'GTQ', institution: 'X' }]
  const costFinding = [{
    id: 'no-cost:bond', code: 'no-cost-basis', severity: 'medium', itemId: 'bond',
    textEs: 'Bono Demo no tiene costo', textEn: 'Bono Demo has no cost',
    action: { kind: 'edit-item', field: 'purchasePrice' }, suggestion: null,
  }]
  render(<EnrichModal items={costItems} findings={costFinding} pendingCount={1} lang="es" onClose={() => {}} onApplySuggestion={onApplySuggestion} />)
  fireEvent.click(screen.getByRole('button', { name: 'Poner costo' }))
  expect(screen.getByLabelText('Costo (GTQ)')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Costo (GTQ)'), { target: { value: 'abc' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/costo válido/)
  expect(onApplySuggestion).not.toHaveBeenCalled()
})

test('asignar moneda a una cuenta con montos pregunta si convertir', async () => {
  const onApplySuggestion = jest.fn(async () => {})
  const curItems = [{ id: 'cash', name: 'Caja', type: 'Bank', quantity: 1, purchasePrice: 100, currentPrice: 100, _originalPurchasePrice: 100, _originalPrice: 100, institution: 'X' }]
  const curFinding = [{
    id: 'no-currency:cash', code: 'no-currency', severity: 'medium', itemId: 'cash',
    textEs: 'Caja no tiene moneda', textEn: 'Caja has no currency',
    action: { kind: 'edit-item', field: 'currency' }, suggestion: null,
  }]
  render(<EnrichModal items={curItems} findings={curFinding} pendingCount={1} lang="es" onClose={() => {}} onApplySuggestion={onApplySuggestion} convert={(n) => n} />)
  fireEvent.click(screen.getByRole('button', { name: 'Elegir moneda' }))
  fireEvent.change(screen.getByLabelText('Moneda'), { target: { value: 'GTQ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  expect(await screen.findByRole('button', { name: 'Convertir los montos' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Solo cambiar la etiqueta' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy()
  expect(onApplySuggestion).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Solo cambiar la etiqueta' }))
  await waitFor(() => expect(onApplySuggestion).toHaveBeenCalledWith('cash', { currency: 'GTQ' }))
})

test('conserva revisar todas las cuentas y elegir una institución', () => {
  const onReviewAll = jest.fn()
  render(<EnrichModal items={items} findings={findings} pendingCount={2} lang="es" onClose={() => {}} onReviewAll={onReviewAll} />)
  expect(screen.getByRole('button', { name: 'Elegir una institución' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Revisar todas las cuentas' }))
  expect(onReviewAll).toHaveBeenCalled()
})

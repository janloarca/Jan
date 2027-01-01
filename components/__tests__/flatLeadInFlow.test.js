/**
 * AÑO de una institución que abrió después del 1 de enero: el primer punto se
 * extiende plano hasta el 1 de enero con el valor de apertura, que ya incluye
 * el depósito de apertura. Restarlo otra vez ponía el $ negativo junto a un %
 * positivo. Datos sintéticos.
 */
import React from 'react'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import PortfolioGrowthChart from '../dashboard/PortfolioGrowthChart'

jest.mock('../../lib/authFetch', () => ({ authFetch: jest.fn(), safeJson: jest.fn() }))
const { authFetch, safeJson } = require('../../lib/authFetch')

class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
global.ResizeObserver = global.ResizeObserver || ResizeObserverStub

afterEach(() => { cleanup(); jest.useRealTimers() })

function headerChange(text) {
  const m = text.match(/([+\-−])\$([0-9,.]+)\s*\(([+\-−]?)([0-9.]+)%\)/)
  if (!m) return null
  const abs = (m[1] === '-' || m[1] === '−' ? -1 : 1) * Number(m[2].replace(/,/g, ''))
  const pct = (m[3] === '-' || m[3] === '−' ? -1 : 1) * Number(m[4])
  return { abs, pct }
}

const other = { id: 'o', type: 'Bank', symbol: 'OTRA', name: 'Otra', institution: 'Otra', quantity: 1, currentPrice: 50, purchasePrice: 50, currency: 'USD', acquisitionDate: '2026-01-05' }

async function open(period, inst) {
  fireEvent.click(screen.getByRole('tab', { name: period }))
  await waitFor(() => expect(screen.queryByText('Loading data...')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: new RegExp(inst) }))
  await waitFor(() => expect(document.querySelector('[data-chart-points]')).toBeTruthy())
  await new Promise((r) => setTimeout(r, 50))
  return document.querySelector('[data-chart-points]')?.textContent || ''
}

it('AÑO no resta el depósito de apertura que el arranque extendido ya incluye', async () => {
  jest.useFakeTimers({ advanceTimers: true })
  jest.setSystemTime(new Date('2026-12-24T20:00:00.000Z'))
  const pts = (inst) => (inst === 'Banco Tarde'
    ? [{ ts: Date.UTC(2026, 7, 31), total: 500 }, { ts: Date.UTC(2026, 9, 1), total: 510 }, { ts: Date.UTC(2026, 11, 24), total: 520 }]
    : [{ ts: Date.UTC(2026, 0, 2), total: 50 }, { ts: Date.UTC(2026, 11, 24), total: 50 }])
  let body = null
  authFetch.mockImplementation(async (url, opts) => { try { body = JSON.parse(opts.body) } catch { body = null } return { ok: true } })
  safeJson.mockImplementation(async () => {
    const ids = (body?.items || []).map((i) => i.id)
    return { dataPoints: ids.length === 1 && ids[0] === 'b' ? pts('Banco Tarde') : pts('ALL'), transactional: false }
  })
  render(
    <PortfolioGrowthChart
      lang="en" convert={(v) => v} baseCurrency="USD" lots={[]} snapshots={[]}
      items={[
        { id: 'b', type: 'Bank', symbol: 'TARDE', name: 'Tarde', institution: 'Banco Tarde', quantity: 1, currentPrice: 520, purchasePrice: 500, currency: 'USD', acquisitionDate: '2026-08-31' },
        other,
      ]}
      transactions={[
        { id: 'd', type: 'DEPOSIT', date: '2026-08-31', totalAmount: 500, currency: 'USD', symbol: 'TARDE', _linkedItemId: 'b', _source: 'manual_new_account' },
      ]}
    />,
  )
  await waitFor(() => expect(screen.queryByText('Loading data...')).toBeNull())
  const text = await open('YTD', 'Banco Tarde')
  const change = headerChange(text)
  expect(change).toBeTruthy()
  expect(change.abs).toBeCloseTo(20, 1)
  expect(Math.sign(change.abs)).toBe(Math.sign(change.pct))
})

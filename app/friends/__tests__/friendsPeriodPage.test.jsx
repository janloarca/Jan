import React from 'react'
import { render, cleanup, act, waitFor } from '@testing-library/react'

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }
const mockParams = new URLSearchParams()
const mockItems = [{ id: 'i1', name: 'Acme', symbol: 'ACME', type: 'Stock', quantity: 10, currentPrice: 100, value: 1000 }]
const mockSettings = {}
const mockSave = jest.fn(async () => {})
let mockAlwaysReject = false

jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => mockParams,
  usePathname: () => '/friends',
}))
jest.mock('../../../lib/firebase', () => ({ auth: {} }))
jest.mock('firebase/auth', () => ({
  onIdTokenChanged: (_auth, cb) => {
    cb({ uid: 'u1', email: 'ana@x.com' })
    return () => {}
  },
}))
jest.mock('../../../hooks/useDashboardData', () => ({
  useDashboardData: () => {
    const clock = require('../../../hooks/usePeriodClock').default
    const periodDayKey = clock()
    const ytd = periodDayKey.startsWith('2027') ? 0 : 50
    return {
      enrichedItems: mockItems,
      returnYTDRaw: ytd,
      returnMTDRaw: ytd ? 9 : 0,
      ibkrReturnYTD: null,
      ibkrReturnMTD: null,
      ibkrDayChange: null,
      dailyChange: 0,
      totalAssets: 1000,
      profile: { name: 'Ana' },
      settings: mockSettings,
      dataLoading: false,
      saveProfile: mockSave,
      saveSettings: mockSave,
      ytdResolved: true,
      periodDayKey,
    }
  },
}))
jest.mock('../../../lib/authFetch', () => ({
  authFetch: jest.fn(async (_url, opts) => {
    const body = JSON.parse(opts.body)
    if (body.action === 'sync') {
      const { isPreviousPeriodClaim } = require('../../../lib/friendsPeriod')
      // 1 ene 00:00:01 en Guatemala: el año LOCAL cambia (medianoche local).
      jest.setSystemTime(new Date('2027-01-01T06:00:01Z'))
      if (mockAlwaysReject || isPreviousPeriodClaim(body)) {
        return { ok: false, status: 409, data: { code: 'stale_period' } }
      }
      return { ok: true, status: 200, data: { ok: true, verified: false } }
    }
    return { ok: true, status: 200, data: { groups: [], top: [], total: 0 } }
  }),
  safeJson: async (res) => res.data,
}))
jest.mock('../../../components/PageShell', () => ({
  __esModule: true,
  default: ({ children }) => <div>{children}</div>,
  PageTitle: () => null,
}))
jest.mock('../../../components/dashboard/PageTour', () => ({ __esModule: true, default: () => null }))
jest.mock('../../../components/ui/PullToRefresh', () => ({ __esModule: true, default: ({ children }) => <div>{children}</div> }))

import FriendsPage from '../page'
import { authFetch } from '../../../lib/authFetch'

const syncs = () => authFetch.mock.calls.map((c) => JSON.parse(c[1].body)).filter((b) => b.action === 'sync')

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'] })
  // 31 dic 23:59:59 en Guatemala (UTC ya es 2027; el usuario sigue en 2026).
  jest.setSystemTime(new Date('2027-01-01T05:59:59Z'))
  authFetch.mockClear()
  mockSave.mockClear()
  mockAlwaysReject = false
})
afterEach(() => {
  cleanup()
  jest.clearAllTimers()
  jest.useRealTimers()
})

test('Friends manda el período y, tras un 409, publica una sola vez las cifras recalculadas', async () => {
  render(<FriendsPage />)
  await waitFor(() => expect(syncs()).toHaveLength(2))
  await act(async () => {})
  expect(syncs()[0]).toMatchObject({ periodYear: 2026, periodMonth: 12, stats: { all: { ytd: 50 } } })
  expect(syncs()[1]).toMatchObject({ periodYear: 2027, periodMonth: 1, stats: { all: { ytd: 0 } } })
  expect(mockSave).toHaveBeenCalledTimes(1)
  expect(mockSave.mock.calls[0][0]._lastFriendsPublish).toBe('2027-01-01')
})

test('Friends no repite publicaciones si el servidor sigue rechazando', async () => {
  mockAlwaysReject = true
  const { rerender } = render(<FriendsPage />)
  await waitFor(() => expect(syncs()).toHaveLength(2))
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  rerender(<FriendsPage />)
  await act(async () => {})
  expect(syncs()).toHaveLength(2)
  expect(mockSave).not.toHaveBeenCalled()
})

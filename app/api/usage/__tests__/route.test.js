/**
 * @jest-environment node
 */

jest.mock('../../../../lib/apiAuth', () => ({
  verifyAuth: jest.fn(),
}))
jest.mock('../../../../lib/firebase-admin', () => ({
  getAdminDb: jest.fn(),
}))
jest.mock('../../../../lib/rateLimit', () => ({
  rateLimit: jest.fn(async () => ({ limited: false })),
}))

const { POST } = require('../route')
const { GET } = require('../report/route')
const { verifyAuth } = require('../../../../lib/apiAuth')
const { getAdminDb } = require('../../../../lib/firebase-admin')

function jsonRequest(url, body) {
  return {
    url,
    headers: { get: () => 'Bearer test' },
    json: async () => body,
  }
}

describe('POST /api/usage', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    verifyAuth.mockResolvedValue({ uid: 'user-1', email: 'user@example.com' })
  })

  test('sin auth no escribe', async () => {
    verifyAuth.mockResolvedValue({ error: { status: 401 } })
    const res = await POST(jsonRequest('http://localhost/api/usage', {}))
    expect(res.status).toBe(401)
  })

  test('con opt-out no escribe', async () => {
    const set = jest.fn()
    getAdminDb.mockReturnValue({
      doc: (path) => {
        if (path.includes('preferences')) {
          return { get: async () => ({ exists: true, data: () => ({ usageOptOut: true }) }) }
        }
        return { get: async () => ({ exists: false }), set }
      },
      runTransaction: jest.fn(),
    })
    const res = await POST(jsonRequest('http://localhost/api/usage', {
      week: '2026-W52',
      features: { 'networth.hero': { ms: 1000, opens: 1, interactions: 1 } },
    }))
    const body = await res.json()
    expect(body.skipped).toBe(true)
    expect(set).not.toHaveBeenCalled()
  })

  test('un lote válido se suma en el doc semanal del usuario', async () => {
    const txSet = jest.fn()
    getAdminDb.mockReturnValue({
      doc: (path) => {
        if (path.includes('preferences')) {
          return { get: async () => ({ exists: false, data: () => ({}) }) }
        }
        return { path }
      },
      runTransaction: async (fn) => {
        await fn({
          get: async () => ({ exists: false, data: () => ({}) }),
          set: txSet,
        })
      },
    })
    const res = await POST(jsonRequest('http://localhost/api/usage', {
      week: '2026-W52',
      products: { networth: { ms: 2000, opens: 1 } },
      features: { 'networth.chart': { ms: 1500, opens: 1, interactions: 2 } },
    }))
    expect((await res.json()).ok).toBe(true)
    expect(txSet).toHaveBeenCalled()
    const written = txSet.mock.calls[0][1]
    expect(written.products.networth.ms).toBe(2000)
    expect(written.features['networth.chart'].interactions).toBe(2)
    expect(JSON.stringify(written)).not.toMatch(/user@example.com|amount/)
  })
})

describe('GET /api/usage/report', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('un usuario común recibe 403', async () => {
    verifyAuth.mockResolvedValue({ uid: 'user-1', email: 'user@example.com' })
    const res = await GET({ url: 'http://localhost/api/usage/report?week=2026-W52', headers: { get: () => '' } })
    expect(res.status).toBe(403)
  })

  test('el dueño recibe totales sin uid', async () => {
    verifyAuth.mockResolvedValue({ uid: 'owner', email: 'jan@chispu.xyz' })
    getAdminDb.mockReturnValue({
      collection: () => ({
        get: async () => ({
          docs: [
            { id: 'user-1', data: () => ({ products: { networth: { ms: 1000, opens: 1 } }, features: { 'networth.hero': { ms: 1000, opens: 1, interactions: 1 } } }) },
          ],
        }),
      }),
    })
    const res = await GET({ url: 'http://localhost/api/usage/report?week=2026-W52', headers: { get: () => '' } })
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.uniqueUsers).toBe(1)
    expect(body.features.find((f) => f.id === 'networth.hero').ms).toBe(1000)
    expect(JSON.stringify(body)).not.toMatch(/"uid"|owner|jan@/)
  })
})

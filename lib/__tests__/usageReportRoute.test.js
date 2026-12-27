/**
 * @jest-environment node
 */
jest.mock('../../lib/firebase-admin', () => ({
  getAdminDb: jest.fn(),
}))

import { GET } from '../../app/api/admin/usage-report/route'

const { getAdminDb } = require('../../lib/firebase-admin')

function request(url, auth) {
  return {
    url,
    headers: { get: (k) => (k.toLowerCase() === 'authorization' ? auth : null) },
  }
}

describe('GET /api/admin/usage-report', () => {
  const OLD = { ...process.env }

  afterEach(() => {
    process.env.USAGE_REPORT_SECRET = OLD.USAGE_REPORT_SECRET
    process.env.CRON_SECRET = OLD.CRON_SECRET
    jest.clearAllMocks()
  })

  test('sin secreto configurado responde 503, no un reporte vacío', async () => {
    delete process.env.USAGE_REPORT_SECRET
    delete process.env.CRON_SECRET
    const res = await GET(request('https://chispu.xyz/api/admin/usage-report', 'Bearer x'))
    expect(res.status).toBe(503)
  })

  test('sin Authorization correcto responde 401', async () => {
    process.env.USAGE_REPORT_SECRET = 's3cret'
    const res = await GET(request('https://chispu.xyz/api/admin/usage-report', 'Bearer nope'))
    expect(res.status).toBe(401)
    const bare = await GET(request('https://chispu.xyz/api/admin/usage-report', null))
    expect(bare.status).toBe(401)
  })

  test('con secreto arma el reporte de la semana pedida', async () => {
    process.env.USAGE_REPORT_SECRET = 's3cret'
    getAdminDb.mockReturnValue({
      collectionGroup: () => ({
        where: () => ({
          where: () => ({
            where: () => ({
              get: async () => ({
                docs: [{
                  data: () => ({
                    uid: 'ana',
                    day: '2026-12-22',
                    product: 'flow',
                    sections: { monthly_summary: 30 },
                    actions: { import: 1 },
                    devices: { phone: 30 },
                    sectionDevices: { monthly_summary: { phone: 30 } },
                  }),
                  ref: { parent: { parent: { id: 'ana' } } },
                }],
              }),
            }),
          }),
        }),
      }),
    })

    const res = await GET(request(
      'https://chispu.xyz/api/admin/usage-report?week=2026-12-22&product=flow',
      'Bearer s3cret',
    ))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.report.week.start).toBe('2026-12-21')
    expect(body.report.current.uniqueUsers).toBe(1)
    expect(body.report.current.sections.find((s) => s.id === 'monthly_summary').seconds).toBe(30)
    expect(JSON.stringify(body)).not.toMatch(/merchant|amount|description/)
  })
})

jest.mock('../firebase', () => ({ db: {} }))

import { flushUsageBatch } from '../usageAnalytics/clientStore'
import { createUsageBatch } from '../usageAnalytics/batch'

const writes = []
const setDoc = jest.fn(async (ref, payload, opts) => {
  writes.push({ ref, payload, opts })
})
jest.mock('firebase/firestore', () => ({
  increment: (n) => ({ __inc: n }),
  doc: (...args) => ({ path: args.slice(1).join('/') }),
  setDoc: (...args) => setDoc(...args),
}))

describe('flush agrupado', () => {
  beforeEach(() => {
    writes.length = 0
    setDoc.mockImplementation(async (ref, payload, opts) => {
      writes.push({ ref, payload, opts })
    })
  })

  test('un flush escribe UN documento con incrementos, no un write por segundo', async () => {
    const batch = createUsageBatch({ product: 'flow', now: () => new Date('2026-12-27T18:00:00.000Z') })
    batch.addSeconds('insights', 'desktop', 20)
    batch.addAction('filter', 2)
    const result = await flushUsageBatch({ uid: 'u1', batch })
    expect(result.ok).toBe(true)
    expect(writes).toHaveLength(1)
    expect(writes[0].opts).toEqual({ merge: true })
    expect(writes[0].payload.sections.insights).toEqual({ __inc: 20 })
    expect(writes[0].payload.actions.filter).toEqual({ __inc: 2 })
    expect(writes[0].payload.amount).toBeUndefined()
    expect(writes[0].ref.path).toBe('users/u1/usageDays/2026-12-27_flow')
  })

  test('si Firestore falla, el delta vuelve al lote y Flujo no se entera', async () => {
    setDoc.mockImplementation(async () => { throw new Error('offline') })
    const batch = createUsageBatch({ product: 'flow', now: () => new Date('2026-12-27T18:00:00.000Z') })
    batch.addSeconds('yearly_view', 'phone', 5)
    const result = await flushUsageBatch({ uid: 'u1', batch })
    expect(result.ok).toBe(false)
    expect(batch.peek().sections.yearly_view).toBe(5)
  })
})

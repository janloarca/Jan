// Datos sintéticos. Hook real sobre el doble de Firestore.
const { renderHook, act, pinReact } = require('../../test-utils/hookHarness')
const { makeFake } = require('../../test-utils/fakeFirestore')

const UID = 'u1'
const SETTINGS = 'users/u1/settings'
let fake

function boot(initial = {}, configure = () => {}) {
  jest.resetModules()
  pinReact()
  fake = makeFake(initial)
  configure(fake)
  jest.doMock('firebase/firestore', () => ({ __esModule: true, ...fake.fs }))
  jest.doMock('../../lib/firebase', () => ({ __esModule: true, db: { __db: true }, auth: { currentUser: { uid: UID } } }))
  jest.doMock('firebase/auth', () => ({ __esModule: true, onAuthStateChanged: (a, cb) => { cb({ uid: UID }); return () => {} } }))
  const { useFirestoreItems } = require('../useFirestoreItems')
  return renderHook(() => useFirestoreItems())
}
const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve() }) }

describe('preferencias ausentes y zona horaria', () => {
  it('confirma que no existe el documento solo después de leerlo', async () => {
    let release
    const gate = new Promise((r) => { release = r })
    const hook = boot({}, (f) => {
      const get = f.fs.getDoc
      f.fs.getDoc = async (r) => { if (r.__id === 'preferences') await gate; return get(r) }
    })
    await settle()
    expect(hook.result.current.preferencesMissingFor).toBeNull()
    await act(async () => { release() })
    await settle()
    expect(hook.result.current.preferencesMissingFor).toBe(UID)

    await act(async () => { await hook.result.current.saveSettings({ timeZone: 'America/Guatemala' }) })
    expect(fake.store[SETTINGS].preferences).toEqual({ timeZone: 'America/Guatemala', updatedAt: expect.any(String) })
    hook.unmount()
  })

  it('si el documento existe no lo marca como ausente y conserva las preferencias', async () => {
    const hook = boot({ [SETTINGS]: { preferences: { baseCurrency: 'USD', hideRebalanceSuggestions: true } } })
    await settle()
    expect(hook.result.current.preferencesMissingFor).toBeNull()
    // Otro dispositivo lo creó después de una lectura: merge conserva sus campos.
    await act(async () => { await hook.result.current.saveSettings({ timeZone: 'America/Guatemala' }) })
    expect(fake.store[SETTINGS].preferences).toEqual({
      baseCurrency: 'USD', hideRebalanceSuggestions: true, timeZone: 'America/Guatemala', updatedAt: expect.any(String),
    })
    hook.unmount()
  })

  it('si falla la lectura no marca las preferencias como ausentes', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const hook = boot({}, (f) => {
      const get = f.fs.getDoc
      f.fs.getDoc = async (r) => {
        if (r.__id === 'preferences') { const e = new Error('denied'); e.code = 'permission-denied'; throw e }
        return get(r)
      }
    })
    await settle()
    expect(hook.result.current.loading).toBe(false)
    expect(hook.result.current.preferencesMissingFor).toBeNull()
    expect(fake.store[SETTINGS]?.preferences).toBeUndefined()
    hook.unmount()
    spy.mockRestore()
  })
})

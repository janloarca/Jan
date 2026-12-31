// Medianoche local (31 dic 2026). El valor de HOY del mes en curso (`live`) no
// se escribe sobre un mes que la versión anterior (corte UTC, 18:00 GT) ya dio
// por cerrado abriendo el mes siguiente. Hook REAL (useFirestoreItems) sobre el
// doble de Firestore; datos sintéticos.
const { renderHook, act, pinReact } = require('../../test-utils/hookHarness')
const { makeFake } = require('../../test-utils/fakeFirestore')
const { SNAPSHOT_VERSION } = require('../../lib/snapshotVersion')

const UID = 'u1'; const P = (c) => `users/${UID}/${c}`
let store

function boot(initial) {
  jest.resetModules()
  pinReact()
  const fake = makeFake(initial)
  store = fake.store
  jest.doMock('firebase/firestore', () => ({ __esModule: true, ...fake.fs }))
  jest.doMock('../../lib/firebase', () => ({ __esModule: true, db: { __db: true }, auth: { currentUser: { uid: UID } } }))
  jest.doMock('firebase/auth', () => ({ __esModule: true, onAuthStateChanged: (a, cb) => { cb({ uid: UID }); return () => {} } }))
  const { useFirestoreItems } = require('../useFirestoreItems')
  return renderHook(() => useFirestoreItems())
}
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }

const snap = (mk, v) => ({ monthKey: mk, _version: SNAPSHOT_VERSION, _currency: 'USD', items: { bank1: { value: v, symbol: 'bank1' } } })
const initial = (withJan) => ({
  [P('items')]: { bank1: { name: 'Banco', type: 'Bank Account', quantity: 1, currentPrice: 9999, currency: 'USD' } },
  [P('itemSnapshots')]: {
    '2026-11': snap('2026-11', 2100),
    '2026-12': snap('2026-12', 2200),
    ...(withJan ? { '2027-01': snap('2027-01', 2300) } : {}),
  },
})
const val = (mk) => store[P('itemSnapshots')]?.[mk]?.items?.bank1?.value

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'queueMicrotask', 'nextTick'] })
})
afterEach(() => { jest.useRealTimers() })

async function save(iso, withJan, monthKey, opts) {
  jest.setSystemTime(new Date(iso))
  const hook = boot(initial(withJan))
  await settle()
  await act(async () => {
    await hook.result.current.saveItemSnapshots(monthKey, { bank1: { value: 9999, symbol: 'bank1' } }, 'USD', opts)
  })
}

describe('guardia del valor en vivo de la Hoja en el cambio de mes', () => {
  it('31 dic 23:59 GT con enero 2027 ya abierto: diciembre 2026 se conserva', async () => {
    await save('2027-01-01T05:59:00Z', true, '2026-12', { live: true, sig: 's' })
    expect(val('2026-12')).toBe(2200)
    expect(val('2027-01')).toBe(2300)
    expect(val('2026-11')).toBe(2100)
  })
  it('31 dic 23:59 GT sin enero 2027: diciembre es el mes en curso y se actualiza', async () => {
    await save('2027-01-01T05:59:00Z', false, '2026-12', { live: true, sig: 's' })
    expect(val('2026-12')).toBe(9999)
    expect(store[P('itemSnapshots')]['2027-01']).toBeUndefined()
  })
  it('31 dic 17:59 GT (mismo mes en UTC): escribe como siempre', async () => {
    await save('2026-12-31T23:59:00Z', true, '2026-12', { live: true, sig: 's' })
    expect(val('2026-12')).toBe(9999)
  })
  it('la guardia es solo para el valor en vivo: Recalcular (replace) no cambia', async () => {
    await save('2027-01-01T05:59:00Z', true, '2026-12', { replace: true, sig: 's' })
    expect(val('2026-12')).toBe(9999)
  })
  it('1 ene 00:01 GT: el valor en vivo de enero 2027 se fusiona sobre el doc existente', async () => {
    await save('2027-01-01T06:01:00Z', true, '2027-01', { live: true, sig: 's' })
    expect(val('2027-01')).toBe(9999)
    expect(val('2026-12')).toBe(2200)
  })
})

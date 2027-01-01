/** @jest-environment node */
// 1 ene 2027: el dueño no movió dinero en 2027. Hay un traspaso AIXEN → Banco
// Industrial de $200 fechado el primer día hábil (lun 4 ene), todavía no
// ocurrido, y los dos saldos siguen iguales. Si ese traspaso se cuenta como
// flujo, AIXEN lee +$200 y BI lee −$200. Datos sintéticos. El día sale de
// calendarClock.
import { ytdTransferLegs, flowSettledBy, flowsForAccountView } from '../internalTransferFlows'
import { attributeYtd } from '../ytdAttribution'
import { calendarToday } from '../calendarClock'
import { computeModifiedDietz } from '../../components/dashboard/utils'

const CLOCK = new Date('2027-01-01T18:00:00Z')
const items = [
  { id: 'ax', institution: 'AIXEN', symbol: 'AIXEN', type: 'Bank', currency: 'USD' },
  { id: 'bi', institution: 'Banco Industrial', symbol: 'BI', type: 'Bank', currency: 'USD' },
]
const futureTransfer = {
  id: 'sched-200',
  type: 'TRANSFER',
  date: '2027-01-04',
  totalAmount: 200,
  currency: 'USD',
  _originItemId: 'ax',
  _linkedItemId: 'bi',
  _toAmount: 200,
  _toCurrency: 'USD',
  _source: 'manual_transfer',
}

function signed(leg) {
  return (leg.type === 'WITHDRAWAL' ? -1 : 1) * Number(leg.totalAmount)
}

describe('traspaso AIXEN → BI fechado después de hoy', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    jest.setSystemTime(CLOCK)
  })
  afterEach(() => { jest.useRealTimers() })

  it('hoy es 1 ene 2027 y el 4 ene todavía no cuenta', () => {
    expect(calendarToday()).toBe('2027-01-01')
    expect(flowSettledBy(futureTransfer, { today: calendarToday() })).toBe(false)
  })

  it('si se contara, AIXEN leería +$200 y BI −$200 con los saldos quietos', () => {
    const legs = ytdTransferLegs([futureTransfer], items, { today: '2027-01-04' })
    const flowOf = (key) => legs.filter((l) => l._accountKey === key).reduce((s, l) => s + signed(l), 0)
    const bd = attributeYtd({
      accounts: [
        { key: 'aixen', name: 'AIXEN', start: 9800, endVal: 9800, flow: flowOf('aixen'), flowBase: 0 },
        { key: 'banco industrial', name: 'Banco Industrial', start: 1001, endVal: 1001, flow: flowOf('banco industrial'), flowBase: 0 },
      ],
      portfolioStart: 10801,
      headlineGain: 0,
    })
    expect(bd.groups.find((g) => g.key === 'aixen').gain).toBeCloseTo(200, 6)
    expect(bd.groups.find((g) => g.key === 'banco industrial').gain).toBeCloseTo(-200, 6)
  })

  it('el 1 de enero el desglose no netea ese traspaso y las dos cuentas quedan en 0', () => {
    const legs = ytdTransferLegs([futureTransfer], items, { today: calendarToday() })
    expect(legs).toHaveLength(0)
    const bd = attributeYtd({
      accounts: [
        { key: 'aixen', name: 'AIXEN', start: 9800, endVal: 9800, flow: 0, flowBase: 0 },
        { key: 'banco industrial', name: 'Banco Industrial', start: 1001, endVal: 1001, flow: 0, flowBase: 0 },
      ],
      portfolioStart: 10801,
      headlineGain: 0,
    })
    expect(bd.groups.find((g) => g.key === 'aixen').gain).toBeCloseTo(0, 6)
    expect(bd.groups.find((g) => g.key === 'banco industrial').gain).toBeCloseTo(0, 6)
    expect(bd.totalGain).toBeCloseTo(0, 6)
  })

  it('un traspaso programado fechado hoy tampoco cuenta mientras siga pendiente', () => {
    const pendingToday = { ...futureTransfer, date: '2027-01-01', _scheduled: true, status: 'scheduled' }
    expect(ytdTransferLegs([pendingToday], items, { today: '2027-01-01' })).toHaveLength(0)
    const view = flowsForAccountView([pendingToday], items, { scopedIds: new Set(['ax']), today: '2027-01-01' })
    expect(view.filter((tx) => tx._internalTransferLeg)).toHaveLength(0)
  })

  it('el YTD del encabezado no resta un depósito fechado después del último punto', () => {
    const startTs = Date.UTC(2026, 11, 31)
    const endTs = CLOCK.getTime()
    const futureDeposit = { type: 'DEPOSIT', date: '2027-01-04', totalAmount: 200, currency: 'USD' }
    const withFuture = computeModifiedDietz({
      startValue: 1000, endValue: 1000, startTs, endTs,
      transactions: [futureDeposit].filter((tx) => flowSettledBy(tx, { today: calendarToday(), endTs })),
      convert: null, baseCurrency: 'USD',
    })
    const leaked = computeModifiedDietz({
      startValue: 1000, endValue: 1000, startTs, endTs: Date.UTC(2027, 0, 5),
      transactions: [futureDeposit],
      convert: null, baseCurrency: 'USD',
    })
    expect(withFuture.abs).toBeCloseTo(0, 6)
    expect(leaked.abs).toBeCloseTo(-200, 6)
  })
})

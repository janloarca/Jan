/** @jest-environment node */
// Traspasos internos: cada pata es un flujo de su cuenta. Datos sintéticos.
import { transferFlowLegs, flowsForAccountView, ytdTransferLegs } from '../internalTransferFlows'
import { computeSeriesTWR } from '../twrEngine'
import { attributeYtd } from '../ytdAttribution'
import { signOf } from '../ytdBreakdownView'
import { calendarToday } from '../calendarClock'

const bi = { id: 'bi', type: 'Bank', symbol: 'BI', name: 'BI', institution: 'Banco Industrial', quantity: 1, currentPrice: 800, currency: 'GTQ' }
const aixen = { id: 'ax', type: 'Bank', symbol: 'AIXEN', name: 'AIXEN', institution: 'AIXEN', quantity: 1, currentPrice: 1000, currency: 'USD' }
const ibkr = { id: 'ib', type: 'Broker', symbol: 'IBKR', name: 'IBKR', institution: 'Interactive Brokers', quantity: 1, currentPrice: 5000, currency: 'USD', _ledgerAccount: 'ibkr' }

const toUsd = (amt, from) => (String(from).toUpperCase() === 'GTQ' ? amt / 7.8 : amt)

describe('patas de un traspaso interno', () => {
  it('BI → AIXEN: sale del origen y entra al destino, mismo monto en USD', () => {
    const tx = {
      id: 't1', type: 'TRANSFER', date: '2027-01-01',
      totalAmount: 200, currency: 'USD',
      _originItemId: 'bi', _linkedItemId: 'ax', _toAmount: 200, _toCurrency: 'USD',
    }
    const legs = transferFlowLegs(tx, [bi, aixen])
    expect(legs).toHaveLength(2)
    expect(legs.find((l) => l._internalTransferLeg === 'out')).toMatchObject({ type: 'WITHDRAWAL', _accountKey: 'banco industrial', totalAmount: 200 })
    expect(legs.find((l) => l._internalTransferLeg === 'in')).toMatchObject({ type: 'DEPOSIT', _accountKey: 'aixen', totalAmount: 200 })
  })

  it('GTQ→USD: el destino usa _toAmount, no los quetzales', () => {
    const tx = {
      type: 'TRANSFER', date: '2026-09-25',
      totalAmount: 1624.5, currency: 'GTQ',
      _toAmount: 208.27, _toCurrency: 'USD',
      _originItemId: 'bi', _linkedItemId: 'ib',
    }
    const legs = transferFlowLegs(tx, [bi, ibkr])
    const inn = legs.find((l) => l._internalTransferLeg === 'in')
    const out = legs.find((l) => l._internalTransferLeg === 'out')
    expect(out).toMatchObject({ type: 'WITHDRAWAL', totalAmount: 1624.5, currency: 'GTQ' })
    expect(inn).toMatchObject({ type: 'DEPOSIT', totalAmount: 208.27, currency: 'USD', _accountKey: 'ibkr' })
  })

  it('si falta una pata, la pata registrada sigue siendo flujo de su cuenta', () => {
    const onlyOut = transferFlowLegs({
      type: 'TRANSFER', date: '2027-01-01', totalAmount: 200, currency: 'USD',
      _originItemId: 'bi',
    }, [bi, aixen])
    expect(onlyOut).toHaveLength(1)
    expect(onlyOut[0]).toMatchObject({ type: 'WITHDRAWAL', _accountKey: 'banco industrial' })

    const onlyIn = transferFlowLegs({
      type: 'TRANSFER', date: '2027-01-01', totalAmount: 200, currency: 'USD',
      _linkedItemId: 'ax', _toAmount: 200, _toCurrency: 'USD',
    }, [bi, aixen])
    expect(onlyIn).toHaveLength(1)
    expect(onlyIn[0]).toMatchObject({ type: 'DEPOSIT', _accountKey: 'aixen' })
  })

  it('un retiro del banco ya registrado no se vuelve a emitir como pata', () => {
    const txs = [
      { type: 'WITHDRAWAL', date: '2026-09-25', totalAmount: 1624.5, currency: 'GTQ', _linkedItemId: 'bi' },
      {
        type: 'TRANSFER', date: '2026-09-25', totalAmount: 1624.5, currency: 'GTQ',
        _toAmount: 208.27, _toCurrency: 'USD', _originItemId: 'bi', _linkedItemId: 'ib',
      },
    ]
    const legs = ytdTransferLegs(txs, [bi, ibkr], { convert: toUsd, baseCurrency: 'USD' })
    expect(legs.some((l) => l._internalTransferLeg === 'out')).toBe(false)
    expect(legs.some((l) => l._internalTransferLeg === 'in')).toBe(true)
  })
})

describe('TODO de Banco Industrial: cuatro traspasos a IBKR son flujos', () => {
  const transfers = [1, 2, 3, 4].map((n) => ({
    id: `tr${n}`, type: 'TRANSFER', date: '2026-09-25',
    totalAmount: 1624.5, currency: 'GTQ',
    _toAmount: 208.27, _toCurrency: 'USD',
    _originItemId: 'bi', _linkedItemId: 'ib',
  }))

  it('sin las patas, la baja de saldo se lee como pérdida; con ellas, el TWR queda plano', () => {
    const series = [
      { ts: Date.UTC(2026, 8, 1), value: 20000 },
      { ts: Date.UTC(2026, 8, 25), value: 20000 - 4 * 1624.5 / 7.8 },
      { ts: Date.UTC(2026, 11, 31), value: 20000 - 4 * 1624.5 / 7.8 },
    ]
    const bare = computeSeriesTWR({ series, transactions: [], convert: toUsd, baseCurrency: 'USD' })
    expect(bare.pct).toBeLessThan(-1)

    const flows = flowsForAccountView(transfers, [bi, ibkr], {
      scopedIds: new Set(['bi']),
      convert: toUsd,
      baseCurrency: 'USD',
      today: '2027-01-01',
    })
    expect(flows.filter((f) => f.type === 'WITHDRAWAL')).toHaveLength(4)
    const aligned = flows.map((f) => ({ ...f, ts: Date.UTC(2026, 8, 25) }))
    const fixed = computeSeriesTWR({ series, transactions: aligned, convert: toUsd, baseCurrency: 'USD' })
    expect(fixed.pct).toBeCloseTo(0, 1)
  })

  it('el día de hoy sale de calendarClock', () => {
    expect(calendarToday(new Date('2027-01-01T18:00:00.000Z'))).toBe('2027-01-01')
  })
})

describe('desglose YTD: el par ±200 no es ganancia ni pérdida', () => {
  it('netear las dos patas deja las dos cuentas en ~0 y el total cuadra', () => {
    const startBi = 1001
    const startAx = 9800
    const accounts = [
      { key: 'banco industrial', name: 'Banco Industrial', start: startBi, endVal: startBi - 200, flow: -200, flowBase: -200 },
      { key: 'aixen', name: 'AIXEN', start: startAx, endVal: startAx + 200, flow: 200, flowBase: 200 },
    ]
    const bd = attributeYtd({ accounts, portfolioStart: startBi + startAx, headlineGain: 0 })
    expect(bd.groups.find((g) => g.key === 'banco industrial').gain).toBeCloseTo(0, 6)
    expect(bd.groups.find((g) => g.key === 'aixen').gain).toBeCloseTo(0, 6)
    expect(bd.totalGain).toBeCloseTo(0, 6)
  })

  it('−0.00 no se muestra con signo', () => {
    expect(signOf(-0.001).sign).toBe('')
    expect(signOf(-0.001).arrow).toBe('')
    expect(Math.abs(-0.001).toFixed(2)).toBe('0.00')
  })
})

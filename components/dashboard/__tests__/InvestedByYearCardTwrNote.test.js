const React = require('react')
const { render, fireEvent, cleanup } = require('@testing-library/react')
const InvestedByYearCard = require('../InvestedByYearCard').default

const snap = (date, v, accounts) => ({ date, totalActivosUSD: v, netWorthUSD: v, _source: 'daily', ...(accounts ? { _accountsUSD: accounts } : {}) })
const convert = (v) => v

beforeEach(() => { jest.useFakeTimers({ now: new Date('2027-06-01T18:00:00Z') }) })
afterEach(() => { cleanup(); jest.useRealTimers() })

describe.each(['es', 'en'])('Por año: nota TWR en todos los años (%s)', (lang) => {
  test('año en curso, año cerrado alineado y años cerrados anteriores', () => {
    const old = { id: 'old', type: 'Bank', symbol: 'OLD', name: 'Anterior', institution: 'Anterior', quantity: 1, currentPrice: 1100, currency: 'USD', acquisitionDate: '2024-05-01' }
    const legacySnaps = [
      snap('2024-01-02', 950, { anterior: 950 }),
      snap('2024-05-01', 1000, { anterior: 1000 }),
      snap('2024-12-31', 1100, { anterior: 1100 }),
      snap('2025-12-20', 1200, { anterior: 1200 }),
      snap('2026-01-02', 1550 + 1200, { broker: 1050, banco: 500, anterior: 1200 }),
    ]
    // Portafolio nuevo en 2026: el ancla incluye los aportes posteriores.
    const newItems = [
      { id: 'a', type: 'Stock', symbol: 'AAA', name: 'A', institution: 'Broker', quantity: 10, currentPrice: 180, purchasePrice: 100, currency: 'USD', acquisitionDate: '2026-01-05' },
    ]
    const newSnaps = [
      snap('2026-01-02', 1050, { broker: 1050 }),
      snap('2026-03-01', 1500, { broker: 1500 }),
      snap('2026-12-31', 1800, { broker: 1800 }),
    ]
    const cases = [
      { items: newItems, snapshots: newSnaps, transactions: [
        { id: 't1', type: 'DEPOSIT', date: '2026-01-05', totalAmount: 1000, currency: 'USD', symbol: 'AAA', _linkedItemId: 'a' },
        { id: 't2', type: 'DEPOSIT', date: '2027-02-01', totalAmount: 200, currency: 'USD', symbol: 'AAA', _linkedItemId: 'a' },
      ] },
      { items: [old], snapshots: legacySnaps.slice(0, 3).concat([snap('2025-12-31', 1200), snap('2026-01-02', 1200), snap('2026-12-31', 1300)]), transactions: [
        { id: 'p', type: 'DEPOSIT', date: '2024-05-01', totalAmount: 1000, currency: 'USD', symbol: 'OLD', _linkedItemId: 'old' },
        { id: 'q', type: 'DEPOSIT', date: '2025-06-01', totalAmount: 100, currency: 'USD', symbol: 'OLD', _linkedItemId: 'old' },
      ] },
      // Sin cierre exacto del 31 dic 2025: usa el cálculo anterior del año.
      { items: [old], snapshots: legacySnaps.slice(0, 3), transactions: [
        { id: 'p', type: 'DEPOSIT', date: '2024-05-01', totalAmount: 1000, currency: 'USD', symbol: 'OLD', _linkedItemId: 'old' },
        { id: 'q', type: 'DEPOSIT', date: '2025-06-01', totalAmount: 100, currency: 'USD', symbol: 'OLD', _linkedItemId: 'old' },
      ], legacy: true },
    ]
    const seen = new Set()
    for (const cs of cases) {
      const { container } = render(React.createElement(InvestedByYearCard, {
        transactions: cs.transactions, items: cs.items, snapshots: cs.snapshots,
        closedYearSnapshots: cs.legacy ? null : cs.snapshots,
        netWorth: 2100, totalAssets: 2100, returnYTD: -3.25, ytdChange: 100, ytdStartValue: 1800,
        convert, baseCurrency: 'USD', lang,
      }))
      const buttons = Array.from(container.querySelectorAll('button[aria-expanded]'))
      for (const b of buttons) {
        const m = b.textContent.match(/^\s*(20\d\d)/)
        if (!m || b.disabled) continue
        fireEvent.click(b)
        const details = b.parentElement.textContent
        const label = lang === 'es' ? 'Rendimiento ' : 'Return '
        const notes = Array.from(b.parentElement.querySelectorAll('p')).map((n) => n.textContent).filter((n) => n.startsWith(label))
        if (notes.length) {
          expect(notes).toHaveLength(1)
          const pct = notes[0].slice(label.length).split('%')[0]
          const expected = lang === 'es'
            ? 'Rendimiento ' + pct + '%: rendimiento ponderado por el tiempo (TWR), el mismo de la Hoja. Los depósitos y retiros no cuentan como rendimiento.'
            : 'Return ' + pct + '%: time-weighted return (TWR), the same as in the spreadsheet. Deposits and withdrawals do not count as return.'
          expect(notes[0]).toBe(expected)
          seen.add(m[1])
          if (m[1] === '2027') expect(pct).toBe('-3.25')
        }
        expect(details).not.toMatch(/ponderados por el tiempo que estuvieron|weighted by how long they were invested/)
        fireEvent.click(b)
      }
      cleanup()
    }
    expect(Array.from(seen).sort()).toEqual(['2024', '2025', '2026', '2027'])
  })
})

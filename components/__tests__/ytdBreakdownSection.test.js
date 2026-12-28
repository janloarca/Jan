/**
 * El desglose del YTD se abre como hoja/modal. Componente REAL vía
 * @testing-library: la hoja, la tabla y la i de metodología.
 */
import React, { useState } from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import YtdBreakdownSection, { YTD_BREAKDOWN_ID } from '@/components/dashboard/YtdBreakdownSection'

afterEach(cleanup)

const groups = [
  { key: 'idc', name: 'IDC', gain: 379.66, ret: 5.29, internal: -223.97 },
  { key: 'ibkr', name: 'Interactive Brokers', gain: 581.06, ret: 7.39, internal: 0 },
  { key: 'aixen', name: 'AIXEN', gain: 0, ret: 0, internal: 223.97 },
  { key: 'osmo', name: 'OSMO', gain: -26.65, ret: -18.1, internal: 0 },
]
const ytdChange = 934.07

function Harness({ initialOpen = false, ...over }) {
  const [open, setOpen] = useState(initialOpen)
  return (
    <div>
      <button type="button" onClick={() => setOpen((v) => !v)}>YTD</button>
      <YtdBreakdownSection open={open} onClose={() => setOpen(false)} lang="es"
        ytdChange={ytdChange} returnYTD={3.3} ytdBreakdown={{ groups }} ytdBreakdownReason={null}
        ytdStartValue={11756.88} ytdStartTs={Date.UTC(2026, 0, 1)} ytdStartSrc="backfill" {...over} />
    </div>
  )
}

describe('YtdBreakdownSection', () => {
  it('cerrado por default: el diálogo no existe', () => {
    render(<Harness />)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.getElementById(YTD_BREAKDOWN_ID)).toBeNull()
  })

  it('abrir monta el diálogo con el título y la tabla', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'YTD' }))
    const dialog = screen.getByRole('dialog', { name: /Rendimiento YTD/ })
    expect(dialog).toBeTruthy()
    expect(document.getElementById(YTD_BREAKDOWN_ID)).not.toBeNull()
    expect(screen.getByTestId('ytd-disclosure')).toBeTruthy()
  })

  it('las filas van por impacto absoluto, con signo y flecha, y suman el total mostrado', () => {
    render(<Harness initialOpen />)
    const rows = Array.from(document.querySelectorAll('tbody tr')).map((tr) => tr.textContent)
    expect(rows[0]).toMatch(/^Interactive Brokers/)
    expect(rows[1]).toMatch(/^IDC/)
    expect(rows[2]).toMatch(/^OSMO/)
    expect(rows[3]).toMatch(/^AIXEN/)
    expect(rows[0]).toMatch(/▲ \+7\.39%/)
    expect(rows[0]).toMatch(/\+\$581\.06/)
    expect(rows[2]).toMatch(/▼ −18\.10%/)
    expect(rows[2]).toMatch(/−\$26\.65/)
    expect(rows[3]).toMatch(/AIXEN0\.00%\$0\.00/)
    expect(document.querySelector('tfoot').textContent).toMatch(/Total YTD\+\$934\.07/)
    expect(document.body.textContent).not.toMatch(/Estimado|Datos incompletos/)
  })

  it('las notas secundarias viven detrás de la i, no en la vista principal', () => {
    render(<Harness initialOpen />)
    expect(document.body.textContent).not.toMatch(/Las transferencias entre cuentas propias se netean/)
    expect(document.body.textContent).not.toMatch(/Valor inicial del año/)
    expect(screen.getByRole('dialog', { name: /Rendimiento YTD/ }).textContent).not.toMatch(/Desde /)
    fireEvent.click(screen.getByRole('button', { name: /Cómo se calcula este desglose/ }))
    const info = screen.getByRole('dialog', { name: /Cómo se calcula el YTD/ })
    const txt = info.textContent
    expect(txt).toMatch(/Las transferencias entre cuentas propias se netean y no se contabilizan como rendimiento\./)
    expect(txt).toMatch(/Transferencias internas neteadas: IDC −\$223\.97 · AIXEN \+\$223\.97\./)
    expect(txt).toMatch(/Valor inicial del año: \$11,756\.88 · /)
    expect(txt).toMatch(/Arranque del año \(solo activos\)/)
    expect(txt).toMatch(/· estimado/)
    expect(screen.getByRole('dialog', { name: /Rendimiento YTD/ }).textContent).not.toMatch(/Valor inicial del año/)
  })

  it('si las filas NO suman el YTD, lo dice con las dos cifras en vez de esconderlo', () => {
    render(<Harness initialOpen ytdChange={1200} />)
    expect(document.body.textContent).toMatch(/Datos incompletos/)
    expect(document.body.textContent).toMatch(/Las filas suman \$934\.07 y el YTD de la tarjeta es \$1,200\.00/)
  })

  it('con una fila "Sin atribuir" o un arranque estimado la etiqueta es "Estimado"', () => {
    render(<Harness initialOpen ytdBreakdown={{ groups: [...groups, { key: '__unexplained__', name: null, isUnexplained: true, gain: 59.11, ret: null }] }} ytdChange={993.18} />)
    expect(document.body.textContent).toMatch(/Estimado/)
    const rows = Array.from(document.querySelectorAll('tbody tr')).map((tr) => tr.textContent)
    expect(rows[rows.length - 1]).toMatch(/^Sin atribuir/)
  })

  it('cuando el motor rehusó, la hoja explica por qué en vez de quedar vacía', () => {
    render(<Harness initialOpen ytdBreakdown={null} ytdBreakdownReason="unexplained-too-large"
      ytdBreakdownDetail={{ unexplained: 1107.47, cap: 237.12, accounts: [{ name: 'IDC', start: 3539.27, end: 9843.64, flow: 5934.48, src: 'api' }], anchor: 11856.08 }} />)
    expect(screen.getByRole('dialog', { name: /Rendimiento YTD/ })).toBeTruthy()
    expect(document.body.textContent).toMatch(/Tu YTD sigue siendo correcto/)
    expect(document.body.textContent).toMatch(/Diferencia\$1,107\.47/)
    expect(document.querySelector('tbody')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Ver detalle por cuenta/ }))
    expect(document.body.textContent).toMatch(/Arranque del portafolio/)
  })

  it('la × cierra el diálogo', () => {
    render(<Harness initialOpen />)
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

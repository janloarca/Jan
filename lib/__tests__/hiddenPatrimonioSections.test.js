const fs = require('fs')
const path = require('path')

const page = fs.readFileSync(path.join(__dirname, '../../app/dashboard/page.jsx'), 'utf8')

describe('secciones ocultas del patrimonio', () => {
  it('Auditoría de lotes y Actividad reciente quedan detrás de una bandera, sin borrarse', () => {
    expect(page).toContain('const LOTS_AUDIT_SECTION_ENABLED = false')
    expect(page).toContain('const RECENT_ACTIVITY_SECTION_ENABLED = false')
    expect(page).toContain('{LOTS_AUDIT_SECTION_ENABLED && (')
    expect(page).toContain('{RECENT_ACTIVITY_SECTION_ENABLED && (')
    expect(page).toContain("id=\"lots-audit\"")
    expect(page).toContain("id=\"activity\"")
    expect(page).toContain('<LotsAudit ')
    expect(page).toContain('<RecentTransactions ')
  })

  it('los componentes siguen en disco', () => {
    expect(fs.existsSync(path.join(__dirname, '../../components/dashboard/LotsAudit.jsx'))).toBe(true)
    expect(fs.existsSync(path.join(__dirname, '../../components/dashboard/RecentTransactions.jsx'))).toBe(true)
  })
})

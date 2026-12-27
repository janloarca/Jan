/**
 * @jest-environment node
 */
import fs from 'fs'
import path from 'path'

const root = path.join(__dirname, '../..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

describe('restos de la identidad anterior', () => {
  it('la fuente de Open Graph ya no dibuja el rayo ni el degradado azul', () => {
    const html = read('docs/og-image.source.html')
    expect(html).not.toMatch(/M14\.615 1\.595/)
    expect(html).not.toMatch(/#0057FF/)
    expect(html).toMatch(/#EFECE6/)
    expect(html).toMatch(/Bloques|M11\.1,5\.5/)
  })

  it('el manifest declara íconos maskable', () => {
    const manifest = JSON.parse(read('public/manifest.json'))
    const maskable = manifest.icons.filter((i) => i.purpose === 'maskable')
    expect(maskable.length).toBeGreaterThanOrEqual(2)
  })

  it('el login de Chispu no dice Powered by Chispu', () => {
    expect(read('app/login/page.jsx')).not.toMatch(/Powered by Chispu/)
  })

  it('los correos ya no usan el azul/índigo anterior', () => {
    expect(read('lib/emailLayout.js')).not.toMatch(/#2563eb/i)
    expect(read('lib/financeReminderEmail.js')).not.toMatch(/#4F46E5/i)
  })

  it('la landing usa el fondo cálido y 60 monedas, no 60+', () => {
    const src = read('app/page.jsx')
    expect(src).toMatch(/page: '#EFECE6'/)
    expect(src).not.toMatch(/\['60\+', 'Global currencies'\]/)
    expect(src).toMatch(/\['60', 'Global currencies'\]/)
  })
})

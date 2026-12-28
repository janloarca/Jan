/**
 * @jest-environment node
 */
import fs from 'fs'
import path from 'path'

const page = fs.readFileSync(path.join(__dirname, '../../app/dashboard/page.jsx'), 'utf8')

test('el estado de precios de hoy dice Actualizado hoy, alineado con Actualizado hace Xd', () => {
  expect(page).toMatch(/Actualizado hoy/)
  expect(page).toMatch(/Updated today/)
  expect(page).toMatch(/Actualizado hace \$\{dataAge\}d/)
  expect(page).not.toMatch(/Precios al día/)
  expect(page).not.toMatch(/Prices up to date/)
  // El aviso «N datos por completar» salió de Patrimonio: el conteo vive
  // ahora dentro de Nuevo / Agregar, no junto a «Actualizado hoy».
  expect(page).not.toMatch(/datos por completar/)
})

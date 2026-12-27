import { subtypeLabel } from '../subtypeLabels'

describe('subtypeLabel', () => {
  it('traduce las llaves internas que antes se imprimían crudas', () => {
    expect(subtypeLabel('corporate', 'es')).toBe('Corporativo')
    expect(subtypeLabel('corporate', 'en')).toBe('Corporate')
    expect(subtypeLabel('private_debt', 'es')).toBe('Deuda privada')
    expect(subtypeLabel('private_debt', 'en')).toBe('Private debt')
  })

  it('deja pasar una llave desconocida en vez de inventar un rótulo', () => {
    expect(subtypeLabel('custom_thing', 'es')).toBe('custom_thing')
  })
})

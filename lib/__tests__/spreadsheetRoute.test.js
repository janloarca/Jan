/**
 * @jest-environment node
 */
// /spreadsheet es una ruta propia. Sin sesión, el middleware manda a
// /login?redirect=/spreadsheet (no a /dashboard). Con sesión, deja pasar.
import { middleware } from '../../middleware'

function req(path, cookie) {
  const url = 'https://chispu.xyz' + path
  return {
    nextUrl: new URL(url),
    url,
    cookies: { get: (name) => (name === '__session' && cookie ? { value: cookie } : undefined) },
  }
}

const jwt = 'aaa.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.sig'

describe('ruta /spreadsheet', () => {
  test('sin sesión redirige a login conservando /spreadsheet', () => {
    const res = middleware(req('/spreadsheet'))
    expect(res.status).toBe(307)
    const loc = new URL(res.headers.get('location'))
    expect(loc.pathname).toBe('/login')
    expect(loc.searchParams.get('redirect')).toBe('/spreadsheet')
  })

  test('con sesión válida no redirige a /dashboard', () => {
    const res = middleware(req('/spreadsheet', jwt))
    const loc = res.headers.get('location')
    expect(loc).toBeFalsy()
  })
})

import {
  publishDayKey, shouldPublishToday, publishIdentity,
  buildPublishStats, hasSomethingToPublish, buildPublishPayload,
  publishBlockedBy, PUBLISH_GATES, PUBLISH_SCHEMA_VERSION,
} from '../friendsPublish'
import fs from 'fs'
import path from 'path'

const item = (over = {}) => ({
  id: 'i1', symbol: 'AAA', name: 'Alpha', type: 'Stock',
  quantity: 10, currentPrice: 100, change1d: 2, _priceAsOf: '2026-08-25',
  ...over,
})

describe('la cadencia es por día LOCAL (medianoche local, 31 dic 2026)', () => {
  test('la llave es la fecha del calendario del usuario, no la UTC', () => {
    // 23:30 en Guatemala (UTC-6) del 25 de agosto ya es el 26 en UTC, pero para
    // el usuario sigue siendo el 25: el día cambia a SU medianoche, igual que
    // el período de Amigos y el YTD. La suite corre en America/Guatemala.
    expect(publishDayKey(Date.parse('2026-08-26T05:30:00Z'))).toBe('2026-08-25')
    expect(publishDayKey(Date.parse('2026-08-26T00:00:00Z'))).toBe('2026-08-25')
    expect(publishDayKey(Date.parse('2026-08-26T06:00:00Z'))).toBe('2026-08-26')
  })

  test('publicado hoy no se vuelve a publicar; ayer sí', () => {
    const now = Date.parse('2026-08-26T12:00:00Z')
    expect(shouldPublishToday({ lastDay: '2026-08-26', nowTs: now })).toBe(false)
    expect(shouldPublishToday({ lastDay: '2026-08-25', nowTs: now })).toBe(true)
  })

  test('sin marca previa se publica', () => {
    const now = Date.parse('2026-08-26T12:00:00Z')
    expect(shouldPublishToday({ lastDay: null, nowTs: now })).toBe(true)
    expect(shouldPublishToday({ nowTs: now })).toBe(true)
  })
})

describe('la identidad es la misma en las dos superficies', () => {
  test('el perfil gana sobre la cuenta, y la cuenta sobre el correo', () => {
    expect(publishIdentity({ profile: { name: 'Ana' }, user: { displayName: 'X', email: 'z@x.com' } }))
      .toEqual({ displayName: 'Ana', avatar: 'A' })
    expect(publishIdentity({ profile: null, user: { displayName: 'Beto', email: 'z@x.com' } }))
      .toEqual({ displayName: 'Beto', avatar: 'B' })
    expect(publishIdentity({ user: { email: 'carlos@x.com' } }))
      .toEqual({ displayName: 'carlos', avatar: 'C' })
  })

  test('sin nada cae a un nombre, nunca a undefined', () => {
    const id = publishIdentity({})
    expect(id.displayName).toBe('Anónimo')
    expect(id.avatar).toBe('A')
  })
})

describe('el bloque de alcance', () => {
  test('sin activos de broker NO se publica el bloque ibkr', () => {
    const stats = buildPublishStats({ enrichedItems: [item()], returnYTD: 5, dailyChange: 1, totalAssets: 1000 })
    expect(stats.all).toBeTruthy()
    expect(stats.ibkr).toBeUndefined()
  })

  test('con activos de broker el bloque ibkr usa los retornos ESCOPADOS', () => {
    const items = [item(), item({ id: 'i2', symbol: 'BBB', _source: 'ibkr' })]
    const stats = buildPublishStats({
      enrichedItems: items, returnYTD: 5, returnMTD: 1, dailyChange: 1, totalAssets: 2000,
      ibkrReturnYTD: 12, ibkrReturnMTD: 3, ibkrDayChange: 4,
    })
    // Si el bloque ibkr usara los números del portafolio completo, un grupo
    // "Solo IBKR" compararía una cuenta de broker contra patrimonios enteros.
    expect(stats.all.ytd).toBe(5)
    expect(stats.ibkr.ytd).toBe(12)
    expect(stats.ibkr.mtd).toBe(3)
  })

  test('el contrato de privacidad no se mueve: cero montos', () => {
    const stats = buildPublishStats({ enrichedItems: [item()], returnYTD: 5, dailyChange: 1, totalAssets: 1000 })
    // Las llaves publicadas son exactamente las que friendsStats declara.
    expect(Object.keys(stats.all).sort()).toEqual(['day', 'dayAsOf', 'movers', 'mtd', 'mtdOob', 'ytd', 'ytdOob'])
    for (const m of stats.all.movers) {
      expect(Object.keys(m).sort()).toEqual(['changePct', 'name', 'symbol'])
    }
  })
})

describe('qué cuenta como "hay algo que publicar"', () => {
  test('una cartera con activos siempre publica', () => {
    const stats = buildPublishStats({ enrichedItems: [item()], returnYTD: null, dailyChange: null, totalAssets: 1000 })
    expect(hasSomethingToPublish({ stats, enrichedItems: [item()] })).toBe(true)
  })

  test('una cartera VACÍA sin ninguna cifra no publica', () => {
    const stats = buildPublishStats({ enrichedItems: [], returnYTD: null, returnMTD: null, dailyChange: null, totalAssets: 0 })
    expect(hasSomethingToPublish({ stats, enrichedItems: [] })).toBe(false)
    expect(buildPublishPayload({ enrichedItems: [], returnYTD: null, dailyChange: null, totalAssets: 0 })).toBe(null)
  })

  test('sin activos pero con un YTD medible sí publica', () => {
    const stats = buildPublishStats({ enrichedItems: [], returnYTD: 7, dailyChange: null, totalAssets: 0 })
    expect(hasSomethingToPublish({ stats, enrichedItems: [] })).toBe(true)
  })

  // ⛔ FASE NA. Con datos de DEMO no se publica NADA — y filtrar los items no
  // alcanzaría: los retornos llegan calculados sobre el conjunto completo, así
  // que UN item de ejemplo contamina la cifra entera. El contrato del modo demo
  // es "cero side-effects persistentes" (lib/demoData.js) y este era el que
  // faltaba: publicarle a un grupo un ranking con dinero inventado.
  test('con UN item de demo entre items reales no se publica nada', () => {
    const items = [item(), item({ id: 'demo-1', symbol: 'AAPL', _source: 'demo' })]
    const stats = buildPublishStats({ enrichedItems: items, returnYTD: 5, dailyChange: 1, totalAssets: 1000 })
    expect(hasSomethingToPublish({ stats, enrichedItems: items })).toBe(false)
    expect(buildPublishPayload({ enrichedItems: items, returnYTD: 5, dailyChange: 1, totalAssets: 1000 })).toBe(null)
  })

  test('una cartera 100% demo tampoco publica, aunque tenga cifras medibles', () => {
    const items = [item({ id: 'demo-1', _source: 'demo' })]
    const stats = buildPublishStats({ enrichedItems: items, returnYTD: 7, dailyChange: 2, totalAssets: 500 })
    expect(hasSomethingToPublish({ stats, enrichedItems: items })).toBe(false)
  })
})

describe('el payload completo', () => {
  test('trae identidad y stats, listo para action:sync', () => {
    const p = buildPublishPayload({
      enrichedItems: [item()], returnYTD: 5, returnMTD: 2, dailyChange: 1, totalAssets: 1000,
      profile: { name: 'Ana' }, user: { email: 'ana@x.com' },
    })
    expect(p.displayName).toBe('Ana')
    expect(p.avatar).toBe('A')
    expect(p.stats.all.ytd).toBe(5)
    // Nada más: el servidor re-valida todo lo que recibe, y agregarle campos
    // acá es cómo un dato que nadie sanea termina en la pantalla de otro.
    // `timeZone`: la zona del navegador con la que se fechó el período
    // (medianoche local). Es una zona IANA, no una cifra.
    expect(Object.keys(p).sort()).toEqual(['avatar', 'displayName', 'periodMonth', 'periodYear', 'stats', 'timeZone'])
  })
})


// ⛔ Publicar un número EQUIVOCADO es peor que publicar uno viejo: acá lo leen
// otras personas y queda rankeado al lado de los suyos. Estas compuertas son las
// mismas de los cuatro escritores de snapshots, y la lista YA divergió una vez:
// el tablero la escribió a mano y se olvidó de las dos últimas mientras su
// propio comentario afirmaba que eran idénticas, y /friends no miraba ninguna.
describe('cuándo es seguro publicar', () => {
  const open = {
    dataLoading: false, pricesLoading: false, pricesFetching: false,
    ratesLoading: false, bulkWriting: false, ibkrAutoSyncing: false, ytdResolved: true,
  }

  test('con todo asentado no bloquea nada', () => {
    expect(publishBlockedBy(open)).toBe(null)
  })

  // Recorre la lista en vez de nombrar cada compuerta: así, agregar una a
  // PUBLISH_GATES y no respetarla falla acá en vez de pasar en silencio.
  test.each(PUBLISH_GATES)('%s cerrada bloquea la publicación', (gate) => {
    expect(publishBlockedBy({ ...open, [gate]: true })).toBe(gate)
  })

  test('el ancla del año sin resolver bloquea (es la única que bloquea en falso)', () => {
    expect(publishBlockedBy({ ...open, ytdResolved: false })).toBe('ytdResolved')
  })

  // El caso literal del defecto: estas dos faltaban. `bulkWriting` cubre un
  // import masivo, cuyos estados intermedios muestran el portafolio a medias o
  // duplicado (FASE GB); `ibkrAutoSyncing` cubre la descarga+escritura de un
  // sync de broker.
  test('bulkWriting e ibkrAutoSyncing están en la lista', () => {
    expect(PUBLISH_GATES).toContain('bulkWriting')
    expect(PUBLISH_GATES).toContain('ibkrAutoSyncing')
  })

  // Un objeto vacío es "no sé nada": tiene que bloquear, nunca dar permiso.
  test('sin información no se publica', () => {
    expect(publishBlockedBy()).toBeTruthy()
    expect(publishBlockedBy({})).toBeTruthy()
  })

  // GUARDIÁN DE FUENTE. Las dos superficies que publican tienen que usar la
  // función compartida y no una lista propia: el bug original fue exactamente
  // eso, dos listas escritas a mano que decían cosas distintas. Se lee el
  // ARCHIVO porque el efecto del hook y el de la pantalla no se pueden montar
  // acá sin arrastrar Firestore entero.
  describe('las dos superficies usan la definición compartida', () => {
    const root = path.join(__dirname, '..', '..')
    const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')

    test.each([
      ['hooks/useDashboardData.js'],
      ['app/friends/page.jsx'],
    ])('%s llama a publishBlockedBy', (file) => {
      const src = read(file)
      expect(src).toMatch(/publishBlockedBy\(/)
      expect(src).toMatch(/from '@\/lib\/friendsPublish'/)
    })

    // Y le pasan el juego COMPLETO: pasarle un subconjunto deja abierta en
    // silencio la compuerta que se omitió, que es el mismo defecto con otra
    // forma.
    test.each([
      ['hooks/useDashboardData.js'],
      ['app/friends/page.jsx'],
    ])('%s le pasa todas las compuertas', (file) => {
      const src = read(file)
      const call = src.slice(src.indexOf('publishBlockedBy('))
      const body = call.slice(0, call.indexOf('})') + 2)
      for (const gate of [...PUBLISH_GATES, 'ytdResolved']) {
        expect(body).toContain(gate)
      }
    })
  })
})

describe('republicar pasadas 6 h (FASE amigos desfasado)', () => {
  const now = Date.parse('2026-08-26T18:00:00Z')
  test('mismo día y publicado hace <6 h: no republica', () => {
    expect(shouldPublishToday({ lastDay: '2026-08-26', lastAt: '2026-08-26T15:00:00Z', nowTs: now })).toBe(false)
  })
  test('mismo día y publicado hace >=6 h: republica', () => {
    expect(shouldPublishToday({ lastDay: '2026-08-26', lastAt: '2026-08-26T08:00:00Z', nowTs: now })).toBe(true)
  })
  test('sin lastAt solo manda el día', () => {
    expect(shouldPublishToday({ lastDay: '2026-08-26', nowTs: now })).toBe(false)
  })
})

describe('versión de esquema para republicación automática (TWR compartido)', () => {
  const now = Date.parse('2026-08-26T18:00:00Z')
  test('republica una vez si lastVersion no coincide con minVersion', () => {
    expect(shouldPublishToday({
      lastDay: '2026-08-26',
      lastAt: '2026-08-26T17:00:00Z',
      lastVersion: undefined,
      minVersion: PUBLISH_SCHEMA_VERSION,
      nowTs: now,
    })).toBe(true)
    expect(shouldPublishToday({
      lastDay: '2026-08-26',
      lastAt: '2026-08-26T17:00:00Z',
      lastVersion: PUBLISH_SCHEMA_VERSION,
      minVersion: PUBLISH_SCHEMA_VERSION,
      nowTs: now,
    })).toBe(false)
  })
})

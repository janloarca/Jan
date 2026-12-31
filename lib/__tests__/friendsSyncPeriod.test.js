/**
 * @jest-environment node
 */
const fs = require('fs')
const path = require('path')

let mockDb
let mockUid = 'a'
jest.mock('../apiAuth', () => ({ verifyAuth: async () => ({ uid: mockUid }) }))
jest.mock('../firebase-admin', () => ({ getAdminDb: () => mockDb }))
jest.mock('../rateLimit', () => ({ rateLimit: async () => ({ limited: false }) }))
jest.mock('next/server', () => ({
  NextResponse: { json: (body, init = {}) => ({ status: init.status || 200, json: async () => body }) },
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => ({ __delete: true }) },
}))

let POST

function getPath(o,p){return p.split('.').reduce((v,k)=>v==null?undefined:v[k],o)}
function clean(o){
 if(!o || typeof o!=='object' || Array.isArray(o)) return o
 const r={}
 for(const [k,v] of Object.entries(o)){
   if(v && v.__delete) continue
   r[k]=clean(v)
 }
 return r
}
function merge(a,b){
 const r={...(a||{})}
 for(const [k,v] of Object.entries(b)){
   if(v && v.__delete) delete r[k]
   else if(v && typeof v==='object' && !Array.isArray(v)) r[k]=merge(r[k],v)
   else r[k]=v
 }
 return r
}
function makeDb(){
 const store=new Map()
 const db={store,reads:0,writes:0,ops:[],fail:null}
 const snapDoc=p=>({id:p.split('/').pop(),exists:store.has(p),data:()=>store.has(p)?structuredClone(store.get(p)):undefined,ref:null})
 function doc(p){
   const ref={
    id:p.split('/').pop(),path:p,
    collection:c=>col(p+'/'+c),
    async get(){
      if(db.fail) throw db.fail
      db.reads++; db.ops.push('read '+p)
      return {...snapDoc(p),ref}
    },
    async set(v,opt){
      db.writes++; db.ops.push('write '+p)
      store.set(p,opt?.merge?merge(store.get(p),v):clean(v))
    },
    async update(v){ return ref.set(v,{merge:true}) },
    async delete(){db.writes++;store.delete(p)}
   }
   return ref
 }
 function col(p,opts={filters:[],max:Infinity}){
   const q={
    doc:id=>doc(p+'/'+id),
    where:(f,op,v)=>col(p,{...opts,filters:[...opts.filters,[f,op,v]]}),
    limit:n=>col(p,{...opts,max:n}),
    orderBy:(f,dir='asc')=>col(p,{...opts,order:[f,dir]}),
    async get(){
      if(db.fail) throw db.fail
      let docs=[...store.keys()].filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).map(k=>({...snapDoc(k),ref:doc(k)}))
      for(const [f,op,v] of opts.filters){
        docs=docs.filter(d=>{
          const x=getPath(d.data(),f)
          if(op==='==')return x===v
          if(op==='array-contains')return Array.isArray(x)&&x.includes(v)
          throw new Error('unsupported '+op)
        })
      }
      if(opts.order){
        const [f,dir]=opts.order
        docs.sort((a,b)=>String(getPath(a.data(),f)).localeCompare(String(getPath(b.data(),f)))*(dir==='desc'?-1:1))
      }
      docs=docs.slice(0,opts.max)
      db.reads+=docs.length
      db.ops.push('query '+p+' '+docs.length)
      return {docs,size:docs.length,empty:docs.length===0}
    }
   }
   return q
 }
 db.collection=p=>col(p)
 db.getAll=async(...refs)=>Promise.all(refs.map(r=>r.get()))
 db.resetCounts=()=>{db.reads=0;db.writes=0;db.ops=[]}
 return db
}
const setTime=t=>jest.setSystemTime(new Date(t))
async function call(body,uid='a'){
 mockUid=uid
 const res=await POST({json:async()=>body,headers:new Headers()})
 return {status:res.status,...await res.json()}
}
function seed(n=2){
 mockDb=makeDb()
 const ids=['a','b',...Array.from({length:Math.max(0,n-2)},(_,i)=>'u'+i)]
 ids.forEach((id,i)=>{
   const updatedAt='2026-12-31T23:58:00Z'
   mockDb.store.set('friendProfiles/'+id,{
     uid:id,displayName:'Person '+id,pseudonym:'Pseudo '+id,globalOptIn:true,updatedAt,
     stats:{
       all:{ytd:id==='a'?50:id==='b'?20:1,mtd:id==='a'?9:4,day:0,movers:[],updatedAt},
       ibkr:{ytd:id==='a'?45:id==='b'?15:1,mtd:id==='a'?8:3,day:0,movers:[],updatedAt},
     }
   })
 })
 mockDb.store.set('friendGroups/g1',{name:'Whole',scope:'all',memberUids:ids.slice(0,30)})
 mockDb.store.set('friendGroups/g2',{name:'Broker',scope:'ibkr',memberUids:ids.slice(0,30)})
}
const stats = { all: { ytd: 0, mtd: 0, day: 0, movers: [] } }
const sync = (extra = {}) => ({ action: 'sync', displayName: 'Person a', stats, ...extra })

beforeEach(() => {
  jest.resetModules()
  POST = require('../../app/api/friends/route').POST
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] })
  setTime('2027-01-01T00:00:00Z')
  require('../firestoreErrors').resetQuotaCooldown()
  seed()
})
afterEach(() => {
  jest.clearAllTimers()
  jest.useRealTimers()
  jest.restoreAllMocks()
})

function expectRejectedWithoutAccess(res, before) {
  expect(res.status).toBe(409)
  expect(res.code).toBe('stale_period')
  expect(mockDb.writes).toBe(0)
  expect(mockDb.reads).toBe(0)
  expect(mockDb.store.get('friendProfiles/a')).toEqual(before)
}

test.each([
  ['sin período (pestaña vieja)', {}],
  ['solo año', { periodYear: 2027 }],
  ['solo mes', { periodMonth: 1 }],
  ['nulos', { periodYear: null, periodMonth: null }],
  ['vacíos', { periodYear: '', periodMonth: '' }],
  ['mes inválido', { periodYear: 2027, periodMonth: 13 }],
  ['tipo inválido', { periodYear: 'x', periodMonth: 1 }],
  ['año anterior', { periodYear: 2026, periodMonth: 12 }],
])('rechaza la publicación %s sin leer ni escribir', async (_name, extra) => {
  const before = structuredClone(mockDb.store.get('friendProfiles/a'))
  const res = await call(sync({ ...extra, stats: { all: { ytd: 50, mtd: 9, day: 0, movers: [] } } }))
  expectRejectedWithoutAccess(res, before)
})

test('acepta y guarda el período actual; rechaza el mes anterior', async () => {
  const ok = await call(sync({ periodYear: 2027, periodMonth: 1 }))
  expect(ok.status).toBe(200)
  expect(mockDb.store.get('friendProfiles/a')).toMatchObject({ periodYear: 2027, periodMonth: 1 })

  setTime('2027-02-01T00:00:00Z')
  const before = structuredClone(mockDb.store.get('friendProfiles/a'))
  mockDb.resetCounts()
  expectRejectedWithoutAccess(await call(sync({ periodYear: 2027, periodMonth: 1 })), before)
  expectRejectedWithoutAccess(await call(sync()), before)

  const feb = await call(sync({ periodYear: 2027, periodMonth: 2 }))
  expect(feb.status).toBe(200)
  expect(mockDb.writes).toBe(1)
  expect(mockDb.store.get('friendProfiles/a')).toMatchObject({ periodYear: 2027, periodMonth: 2 })
})

test('rechaza si el año cambia durante la lectura previa a guardar', async () => {
  setTime('2026-12-31T23:59:59.900Z')
  const original = mockDb.collection
  mockDb.collection = (name) => {
    const c = original(name)
    if (name !== 'users') return c
    return {
      ...c,
      doc: (id) => ({
        ...c.doc(id),
        collection: () => ({
          get: async () => {
            setTime('2027-01-01T00:00:00Z')
            return { docs: [] }
          },
        }),
      }),
    }
  }
  const before = structuredClone(mockDb.store.get('friendProfiles/a'))
  const res = await call(sync({ periodYear: 2026, periodMonth: 12 }))
  expect(res.status).toBe(409)
  expect(res.code).toBe('stale_period')
  expect(mockDb.writes).toBe(0)
  expect(mockDb.store.get('friendProfiles/a')).toEqual(before)
})

test('leer perfiles ya guardados sin período sigue usando updatedAt', async () => {
  const list = await call({ action: 'list' })
  expect(list.status).toBe(200)
  setTime('2026-12-31T23:59:00Z')
  require('../firestoreErrors').resetQuotaCooldown()
  jest.resetModules()
  POST = require('../../app/api/friends/route').POST
  const dec = await call({ action: 'list' })
  const row = dec.groups.flatMap((g) => g.rows).find((r) => r.uid === 'a' && r.ytd === 50)
  expect(row).toBeTruthy()
  for (const g of list.groups) {
    const old = g.rows.find((r) => r.uid === 'a')
    expect(old.ytd).toBeNull()
  }
})

test('solo hay dos publicaciones de cliente y ambas mandan el período calculado', () => {
  const root = process.cwd()
  const hits = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.next', '.git', '__tests__'].includes(e.name)) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(js|jsx|ts|tsx)$/.test(e.name)) {
        const s = fs.readFileSync(p, 'utf8')
        if (/['"]\/api\/friends['"]/.test(s) || /from ['"][^'"]*friendsPublish['"]/.test(s)) {
          hits.push(path.relative(root, p))
        }
      }
    }
  }
  for (const d of ['app', 'components', 'hooks', 'lib']) walk(path.join(root, d))
  expect(hits.sort()).toEqual(['app/friends/page.jsx', 'components/SettingsModal.jsx', 'hooks/useDashboardData.js'])

  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
  expect(read('hooks/useDashboardData.js')).toMatch(/JSON\.stringify\(\{ action: 'sync', \.\.\.payload \}\)/)
  expect(read('hooks/useDashboardData.js')).toMatch(/period: periodFromDayKey\(periodDayKey\) \|\| currentPeriod\(\)/)
  expect(read('app/friends/page.jsx')).toMatch(/action: 'sync', displayName, avatar, stats: myStats, periodYear: calcPeriod\.year, periodMonth: calcPeriod\.month/)
  expect(read('components/SettingsModal.jsx')).not.toMatch(/action:\s*'sync'/)

  const { buildPublishPayload } = require('../friendsPublish')
  const p = buildPublishPayload({
    enrichedItems: [{ id: '1', value: 100 }], returnYTD: 0, returnMTD: 0, dailyChange: 0, totalAssets: 100,
    profile: { name: 'Ana' }, user: { email: 'ana@x.com' },
  })
  // Medianoche local: a las 18:00 GT del 31 dic (00:00Z) el navegador sigue en
  // diciembre de 2026, y declara su zona.
  expect(p).toMatchObject({ periodYear: 2026, periodMonth: 12, timeZone: 'America/Guatemala' })
})

describe('medianoche local: la zona declarada decide el período', () => {
  test('desde Guatemala, 2026 se acepta hasta la medianoche local y se guarda la zona', async () => {
    setTime('2027-01-01T05:59:00Z') // 31 dic 23:59 GT
    const ok = await call(sync({ periodYear: 2026, periodMonth: 12, timeZone: 'America/Guatemala' }))
    expect(ok.status).toBe(200)
    expect(mockDb.store.get('friendProfiles/a')).toMatchObject({ periodYear: 2026, periodMonth: 12, periodTz: 'America/Guatemala' })

    setTime('2027-01-01T06:01:00Z') // 1 ene 00:01 GT
    const before = structuredClone(mockDb.store.get('friendProfiles/a'))
    mockDb.resetCounts()
    expectRejectedWithoutAccess(await call(sync({ periodYear: 2026, periodMonth: 12, timeZone: 'America/Guatemala' })), before)
    const jan = await call(sync({ periodYear: 2027, periodMonth: 1, timeZone: 'America/Guatemala' }))
    expect(jan.status).toBe(200)
    expect(mockDb.writes).toBe(1)
    expect(mockDb.store.get('friendProfiles/a')).toMatchObject({ periodYear: 2027, periodMonth: 1, periodTz: 'America/Guatemala' })
  })

  test('una zona inválida se trata como UTC (la convención anterior)', async () => {
    setTime('2027-01-01T05:59:00Z')
    const before = structuredClone(mockDb.store.get('friendProfiles/a'))
    expectRejectedWithoutAccess(await call(sync({ periodYear: 2026, periodMonth: 12, timeZone: 'Nada/Nada' })), before)
  })

  test('ranking global: cada quien ve el ranking de SU año, con una sola lectura compartida', async () => {
    const put = (id, extra) => mockDb.store.set('friendProfiles/' + id, {
      uid: id, displayName: id, pseudonym: 'P ' + id, globalOptIn: true, updatedAt: '2027-01-01T06:30:00Z', ...extra,
    })
    put('a', { periodYear: 2026, periodMonth: 12, periodTz: 'America/Los_Angeles', stats: { all: { ytd: 30, mtd: 2, day: 0, movers: [] } } })
    put('b', { periodYear: 2027, periodMonth: 1, periodTz: 'America/Guatemala', stats: { all: { ytd: 0.5, mtd: 0.5, day: 0, movers: [] } } })
    // 1 ene 01:00 GT = 31 dic 23:00 en Los Ángeles.
    setTime('2027-01-01T07:00:00Z')
    mockDb.resetCounts()
    const gt = await call({ action: 'global', metric: 'ytd', timeZone: 'America/Guatemala' }, 'b')
    expect(gt.status).toBe(200)
    expect(gt.top.map((r) => r.pseudonym)).toEqual(['P b'])
    const readsAfterFirst = mockDb.reads
    const la = await call({ action: 'global', metric: 'ytd', timeZone: 'America/Los_Angeles' }, 'a')
    expect(la.top.map((r) => r.pseudonym)).toEqual(['P a'])
    // La segunda vista sale de la caché: sin otro escaneo de perfiles.
    expect(mockDb.reads).toBe(readsAfterFirst)
    // A la medianoche de Los Ángeles, su fila de 2026 vence para todos.
    setTime('2027-01-01T08:01:00Z')
    const laLater = await call({ action: 'global', metric: 'ytd', timeZone: 'America/Los_Angeles' }, 'a')
    expect(laLater.top.map((r) => r.pseudonym)).toEqual(['P b'])
  })
})

// Catálogo cerrado de productos y funciones que la analítica de uso puede
// nombrar. El cliente y el servidor leen ESTA lista: un id que no está acá
// se descarta, así un payload manipulado no puede inventar cubos ni colar
// texto libre (nombres, montos, correos).
//
// Los productos coinciden con las pestañas de Header.jsx. Costos es una
// pantalla de Patrimonio, no un producto aparte.

export const PRODUCTS = ['networth', 'flow', 'spreadsheet', 'friends', 'world']

export const PRODUCT_BY_PATH = {
  '/dashboard': 'networth',
  '/finances': 'flow',
  '/flujo': 'flow',
  '/spreadsheet': 'spreadsheet',
  '/friends': 'friends',
  '/world': 'world',
  '/costs': 'networth',
}

export const FEATURES = [
  // Patrimonio: página y secciones
  'networth.page',
  'networth.welcome',
  'networth.hero',
  'networth.ytd-breakdown',
  'networth.chart',
  'networth.chart.day',
  'networth.chart.1w',
  'networth.chart.mtd',
  'networth.chart.1m',
  'networth.chart.3m',
  'networth.chart.ytd',
  'networth.chart.1y',
  'networth.chart.all',
  'networth.chart.custom',
  'networth.suggestions',
  'networth.allocation',
  'networth.allocation.type',
  'networth.allocation.institution',
  'networth.allocation.sector',
  'networth.allocation.returnType',
  'networth.allocation.geography',
  'networth.allocation.currency',
  'networth.allocation.maturity',
  'networth.analysis',
  'networth.analysis.health',
  'networth.analysis.risk',
  'networth.analysis.concentration',
  'networth.analysis.benchmark',
  'networth.analysis.attribution',
  'networth.analysis.gains',
  'networth.analysis.quality',
  'networth.invested',
  'networth.income',
  'networth.costs',
  'networth.costs-page',
  'networth.lots-audit',
  'networth.activity',
  'networth.goals',
  'networth.rebalance',
  'networth.projections',
  'networth.comparator',
  'networth.month-end',
  'networth.report',
  // Patrimonio: recorridos y modales
  'networth.onboarding',
  'networth.guided-setup',
  'networth.add-asset',
  'networth.quick-add',
  'networth.import',
  'networth.asset-detail',
  'networth.edit-asset',
  'networth.sell',
  'networth.transfer',
  'networth.cashflow',
  'networth.settings',
  'networth.chat',
  'networth.review',
  'networth.enrich',
  'networth.search',
  'networth.print',
  'networth.price-alerts',
  'networth.connections',
  'networth.broker-sync',
  'networth.calibrate',
  'networth.liquid-yield',
  'networth.quarterly',
  'networth.optimize',
  // Otros productos: tiempo de página, reutilizable por cada PM
  'flow.page',
  'spreadsheet.page',
  'friends.page',
  // Amigos: una sección a la vez. El medidor compartido ya elige la marca
  // más profunda; estas ids son las que el PM de Amigos lee cada semana.
  'friends.personal-card',
  'friends.groups',
  'friends.member-details',
  'friends.period-selector',
  'friends.global-ranking',
  'friends.invitations',
  'friends.friends-off',
  'world.page',
]

export const FEATURE_SET = new Set(FEATURES)
export const PRODUCT_SET = new Set(PRODUCTS)

export const FEATURE_LABELS = {
  'networth.page': { es: 'Patrimonio (página)', en: 'Net Worth (page)' },
  'networth.welcome': { es: 'Bienvenida', en: 'Welcome' },
  'networth.hero': { es: 'Patrimonio (cifra)', en: 'Net worth hero' },
  'networth.ytd-breakdown': { es: 'Desglose YTD', en: 'YTD breakdown' },
  'networth.chart': { es: 'Gráfica', en: 'Chart' },
  'networth.chart.day': { es: 'Gráfica · Hoy', en: 'Chart · Day' },
  'networth.chart.1w': { es: 'Gráfica · 1S', en: 'Chart · 1W' },
  'networth.chart.mtd': { es: 'Gráfica · Mes', en: 'Chart · MTD' },
  'networth.chart.1m': { es: 'Gráfica · 1M', en: 'Chart · 1M' },
  'networth.chart.3m': { es: 'Gráfica · 3M', en: 'Chart · 3M' },
  'networth.chart.ytd': { es: 'Gráfica · Año', en: 'Chart · YTD' },
  'networth.chart.1y': { es: 'Gráfica · 1A', en: 'Chart · 1Y' },
  'networth.chart.all': { es: 'Gráfica · Todo', en: 'Chart · All' },
  'networth.chart.custom': { es: 'Gráfica · Rango', en: 'Chart · Custom' },
  'networth.suggestions': { es: 'Sugerencias', en: 'Suggestions' },
  'networth.allocation': { es: 'Asignación', en: 'Allocation' },
  'networth.allocation.type': { es: 'Asignación · Tipo', en: 'Allocation · Type' },
  'networth.allocation.institution': { es: 'Asignación · Institución', en: 'Allocation · Institution' },
  'networth.allocation.sector': { es: 'Asignación · Sector', en: 'Allocation · Sector' },
  'networth.allocation.returnType': { es: 'Asignación · Retorno', en: 'Allocation · Return' },
  'networth.allocation.geography': { es: 'Asignación · Geografía', en: 'Allocation · Geography' },
  'networth.allocation.currency': { es: 'Asignación · Moneda', en: 'Allocation · Currency' },
  'networth.allocation.maturity': { es: 'Asignación · Vencimiento', en: 'Allocation · Maturity' },
  'networth.analysis': { es: 'Análisis', en: 'Analysis' },
  'networth.analysis.health': { es: 'Análisis · Salud', en: 'Analysis · Health' },
  'networth.analysis.risk': { es: 'Análisis · Métricas', en: 'Analysis · Metrics' },
  'networth.analysis.concentration': { es: 'Análisis · Concentración', en: 'Analysis · Concentration' },
  'networth.analysis.benchmark': { es: 'Análisis · Benchmark', en: 'Analysis · Benchmark' },
  'networth.analysis.attribution': { es: 'Análisis · Atribución', en: 'Analysis · Attribution' },
  'networth.analysis.gains': { es: 'Análisis · Ganancias', en: 'Analysis · Gains' },
  'networth.analysis.quality': { es: 'Análisis · Calidad', en: 'Analysis · Quality' },
  'networth.invested': { es: 'Invertido por año', en: 'Invested by year' },
  'networth.income': { es: 'Ingresos', en: 'Income' },
  'networth.costs': { es: 'Costos', en: 'Costs' },
  'networth.costs-page': { es: 'Costos (pantalla)', en: 'Costs (page)' },
  'networth.lots-audit': { es: 'Auditoría de lotes', en: 'Lots audit' },
  'networth.activity': { es: 'Actividad reciente', en: 'Recent activity' },
  'networth.goals': { es: 'Metas', en: 'Goals' },
  'networth.rebalance': { es: 'Rebalanceo', en: 'Rebalance' },
  'networth.projections': { es: 'Proyecciones', en: 'Projections' },
  'networth.comparator': { es: 'Comparador', en: 'Comparator' },
  'networth.month-end': { es: 'Cierre de mes', en: 'Month-end check-in' },
  'networth.report': { es: 'Generar reporte', en: 'Generate report' },
  'networth.onboarding': { es: 'Tour de inicio', en: 'Onboarding tour' },
  'networth.guided-setup': { es: 'Alta guiada', en: 'Guided setup' },
  'networth.add-asset': { es: 'Agregar activo', en: 'Add asset' },
  'networth.quick-add': { es: 'Alta rápida', en: 'Quick add' },
  'networth.import': { es: 'Importar', en: 'Import' },
  'networth.asset-detail': { es: 'Detalle de activo', en: 'Asset detail' },
  'networth.edit-asset': { es: 'Editar activo', en: 'Edit asset' },
  'networth.sell': { es: 'Vender', en: 'Sell' },
  'networth.transfer': { es: 'Transferir', en: 'Transfer' },
  'networth.cashflow': { es: 'Movimiento de efectivo', en: 'Cash flow' },
  'networth.settings': { es: 'Ajustes', en: 'Settings' },
  'networth.chat': { es: 'Chat', en: 'Chat' },
  'networth.review': { es: 'Revisión de cuentas', en: 'Account review' },
  'networth.enrich': { es: 'Completar datos', en: 'Complete data' },
  'networth.search': { es: 'Búsqueda', en: 'Search' },
  'networth.print': { es: 'Imprimir / PDF', en: 'Print / PDF' },
  'networth.price-alerts': { es: 'Alertas de precio', en: 'Price alerts' },
  'networth.connections': { es: 'Conexiones', en: 'Connections' },
  'networth.broker-sync': { es: 'Sincronizar broker', en: 'Broker sync' },
  'networth.calibrate': { es: 'Calibrar', en: 'Calibrate' },
  'networth.liquid-yield': { es: 'Rendimiento líquido', en: 'Liquid yield' },
  'networth.quarterly': { es: 'Historial trimestral', en: 'Quarterly history' },
  'networth.optimize': { es: 'Optimizar', en: 'Optimize' },
  'flow.page': { es: 'Flujo', en: 'Flow' },
  'spreadsheet.page': { es: 'Hoja', en: 'Spreadsheet' },
  'friends.page': { es: 'Amigos', en: 'Friends' },
  'friends.personal-card': { es: 'Amigos · Tarjeta personal', en: 'Friends · Personal card' },
  'friends.groups': { es: 'Amigos · Grupos', en: 'Friends · Groups' },
  'friends.member-details': { es: 'Amigos · Detalle de miembro', en: 'Friends · Member details' },
  'friends.period-selector': { es: 'Amigos · Selector de periodo', en: 'Friends · Period selector' },
  'friends.global-ranking': { es: 'Amigos · Ranking global', en: 'Friends · Global ranking' },
  'friends.invitations': { es: 'Amigos · Invitaciones', en: 'Friends · Invitations' },
  'friends.friends-off': { es: 'Amigos · Apagado', en: 'Friends · Turned off' },
  'world.page': { es: 'Mundo', en: 'World' },
}

export const PRODUCT_LABELS = {
  networth: { es: 'Patrimonio', en: 'Net Worth' },
  flow: { es: 'Flujo', en: 'Flow' },
  spreadsheet: { es: 'Hoja', en: 'Spreadsheet' },
  friends: { es: 'Amigos', en: 'Friends' },
  world: { es: 'Mundo', en: 'World' },
}

export function productFromPath(pathname) {
  if (!pathname) return null
  if (PRODUCT_BY_PATH[pathname]) return PRODUCT_BY_PATH[pathname]
  if (pathname.startsWith('/dashboard')) return 'networth'
  if (pathname.startsWith('/finances') || pathname.startsWith('/flujo')) return 'flow'
  if (pathname.startsWith('/spreadsheet')) return 'spreadsheet'
  if (pathname.startsWith('/friends')) return 'friends'
  if (pathname.startsWith('/world')) return 'world'
  if (pathname.startsWith('/costs')) return 'networth'
  return null
}

export function defaultFeatureForPath(pathname) {
  if (!pathname) return null
  if (pathname.startsWith('/costs')) return 'networth.costs-page'
  const product = productFromPath(pathname)
  if (!product) return null
  if (product === 'networth') return 'networth.page'
  return `${product}.page`
}

export function chartFeatureForPeriod(period) {
  const key = String(period || '').toLowerCase()
  const id = `networth.chart.${key}`
  return FEATURE_SET.has(id) ? id : 'networth.chart'
}

export function isKnownFeature(id) {
  return FEATURE_SET.has(id)
}

export function isKnownProduct(id) {
  return PRODUCT_SET.has(id)
}

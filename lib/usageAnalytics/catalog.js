// Catálogo de productos, secciones y acciones que la analítica de uso PUEDE
// guardar. Cualquier otra llave se descarta: un cliente no puede colar un
// monto, un comercio ni una descripción aunque lo intente.
//
// Hoy solo Flujo está instrumentado. Los otros cuatro productos ya tienen
// entrada para que el mismo motor, el mismo documento diario y el mismo
// reporte semanal sirvan el día que se enciendan, sin reescribir nada.

export const USAGE_PRODUCTS = Object.freeze({
  flow: 'flow',
  netWorth: 'netWorth',
  spreadsheet: 'spreadsheet',
  friends: 'friends',
  world: 'world',
})

export const FLOW_SECTIONS = Object.freeze([
  'quick_add',
  'monthly_summary',
  'category_chart',
  'yearly_view',
  'insights',
  'subscriptions',
  'installments',
  'credit_cards',
  'transaction_list',
  'unclassified_triage',
  'weekday_rhythm',
  'income_plan',
  'financial_profile',
  'add_modal',
  'import',
  'auto_capture',
  'categories',
  'manage',
])

export const FLOW_ACTIONS = Object.freeze([
  'log_quick',
  'log_modal',
  'import',
  'filter',
  'search',
  'recategorize',
  'recategorize_bulk',
  'recategorize_triage',
  'export_csv',
  'change_month',
  'donut_scope',
  'open_categories',
  'save_categories',
  'toggle_reminder',
  'delete_tx',
  'toggle_annual',
  'open_auto',
  'open_manage',
  'open_import',
  'open_add',
])

export const PRODUCT_CATALOG = Object.freeze({
  flow: Object.freeze({
    sections: FLOW_SECTIONS,
    actions: FLOW_ACTIONS,
  }),
  netWorth: Object.freeze({ sections: Object.freeze([]), actions: Object.freeze([]) }),
  spreadsheet: Object.freeze({ sections: Object.freeze([]), actions: Object.freeze([]) }),
  friends: Object.freeze({ sections: Object.freeze([]), actions: Object.freeze([]) }),
  world: Object.freeze({ sections: Object.freeze([]), actions: Object.freeze([]) }),
})

export const USAGE_DEVICES = Object.freeze(['phone', 'desktop'])

export const SECTION_LABELS = Object.freeze({
  quick_add: { es: 'Anotar rápido', en: 'Quick add' },
  monthly_summary: { es: 'Resumen del mes', en: 'Monthly summary' },
  category_chart: { es: 'Gráfica de categorías', en: 'Category chart' },
  yearly_view: { es: 'Vista anual', en: 'Yearly view' },
  insights: { es: 'Insights', en: 'Insights' },
  subscriptions: { es: 'Suscripciones', en: 'Subscriptions' },
  installments: { es: 'Cuotas', en: 'Installments' },
  credit_cards: { es: 'Tarjetas de crédito', en: 'Credit cards' },
  transaction_list: { es: 'Lista de movimientos', en: 'Transaction list' },
  unclassified_triage: { es: 'Sin clasificar', en: 'Unclassified' },
  weekday_rhythm: { es: 'Ritmo semanal', en: 'Weekday rhythm' },
  income_plan: { es: 'Plan de ingresos', en: 'Income plan' },
  financial_profile: { es: 'Perfil financiero', en: 'Financial profile' },
  add_modal: { es: 'Alta completa', en: 'Full add' },
  import: { es: 'Importar', en: 'Import' },
  auto_capture: { es: 'Captura automática', en: 'Automatic capture' },
  categories: { es: 'Categorías', en: 'Categories' },
  manage: { es: 'Administrar', en: 'Manage' },
})

export const ACTION_LABELS = Object.freeze({
  log_quick: { es: 'Anotar rápido', en: 'Quick add' },
  log_modal: { es: 'Alta completa', en: 'Full add' },
  import: { es: 'Importar', en: 'Import' },
  filter: { es: 'Filtrar', en: 'Filter' },
  search: { es: 'Buscar', en: 'Search' },
  recategorize: { es: 'Recategorizar', en: 'Recategorize' },
  recategorize_bulk: { es: 'Reclasificar en lote', en: 'Bulk reclassify' },
  recategorize_triage: { es: 'Clasificar por comercio', en: 'Merchant triage' },
  export_csv: { es: 'Exportar CSV', en: 'Export CSV' },
  change_month: { es: 'Cambiar de mes', en: 'Change month' },
  donut_scope: { es: 'Mes/año en la dona', en: 'Donut month/year' },
  open_categories: { es: 'Abrir categorías', en: 'Open categories' },
  save_categories: { es: 'Guardar categorías', en: 'Save categories' },
  toggle_reminder: { es: 'Recordatorio mensual', en: 'Monthly reminder' },
  delete_tx: { es: 'Borrar movimiento', en: 'Delete transaction' },
  toggle_annual: { es: 'Marcar pago anual', en: 'Toggle annual payment' },
  open_auto: { es: 'Abrir automático', en: 'Open automatic' },
  open_manage: { es: 'Abrir administrar', en: 'Open manage' },
  open_import: { es: 'Abrir importar', en: 'Open import' },
  open_add: { es: 'Abrir alta', en: 'Open add' },
})

export function isKnownProduct(product) {
  return typeof product === 'string' && Object.prototype.hasOwnProperty.call(PRODUCT_CATALOG, product)
}

export function catalogFor(product) {
  return isKnownProduct(product) ? PRODUCT_CATALOG[product] : null
}

export function isAllowedSection(product, section) {
  const cat = catalogFor(product)
  return !!(cat && cat.sections.includes(section))
}

export function isAllowedAction(product, action) {
  const cat = catalogFor(product)
  return !!(cat && cat.actions.includes(action))
}

export function usageDocId(day, product) {
  return `${day}_${product}`
}

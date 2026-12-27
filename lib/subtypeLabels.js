// Rótulos de subtipo para superficies que hoy imprimen la llave interna
// (`corporate`, `private_debt`). Las llaves no cambian: solo el texto visible.
const LABELS = {
  common: { es: 'Común', en: 'Common' },
  preferred: { es: 'Preferente', en: 'Preferred' },
  private_common: { es: 'Privada común', en: 'Private common' },
  private_preferred: { es: 'Privada preferente', en: 'Private preferred' },
  private: { es: 'Privada', en: 'Private' },
  holding: { es: 'Holding', en: 'Holding' },
  staking: { es: 'Staking', en: 'Staking' },
  defi_yield: { es: 'DeFi yield', en: 'DeFi yield' },
  lending: { es: 'Préstamo', en: 'Lending' },
  etf: { es: 'ETF', en: 'ETF' },
  mutual: { es: 'Fondo mutuo', en: 'Mutual fund' },
  liquid_fund: { es: 'Fondo líquido', en: 'Liquid fund' },
  money_market: { es: 'Mercado monetario', en: 'Money market' },
  corporate: { es: 'Corporativo', en: 'Corporate' },
  government: { es: 'Gobierno', en: 'Government' },
  convertible: { es: 'Convertible', en: 'Convertible' },
  private_debt: { es: 'Deuda privada', en: 'Private debt' },
  checking: { es: 'Corriente', en: 'Checking' },
  savings: { es: 'Ahorro', en: 'Savings' },
  cd: { es: 'Depósito a plazo', en: 'CD' },
  property: { es: 'Propiedad', en: 'Property' },
  reit: { es: 'REIT', en: 'REIT' },
  crowdfunding: { es: 'Crowdfunding', en: 'Crowdfunding' },
  club_deal: { es: 'Club deal', en: 'Club deal' },
  safe_note: { es: 'SAFE', en: 'SAFE note' },
  vc_fund: { es: 'Fondo VC', en: 'VC fund' },
  private_equity: { es: 'Capital privado', en: 'Private equity' },
  collectible: { es: 'Coleccionable', en: 'Collectible' },
  vehicle: { es: 'Vehículo', en: 'Vehicle' },
  land: { es: 'Terreno', en: 'Land' },
  mortgage: { es: 'Hipoteca', en: 'Mortgage' },
  personal_loan: { es: 'Préstamo personal', en: 'Personal loan' },
  credit_card: { es: 'Tarjeta de crédito', en: 'Credit card' },
  financing: { es: 'Financiamiento', en: 'Financing' },
  auto_loan: { es: 'Préstamo auto', en: 'Auto loan' },
  student_loan: { es: 'Préstamo estudiantil', en: 'Student loan' },
  receivable: { es: 'Cuenta por cobrar', en: 'Receivable' },
  other: { es: 'Otro', en: 'Other' },
}

export function subtypeLabel(sub, lang = 'es') {
  if (!sub) return ''
  const key = String(sub).toLowerCase()
  const row = LABELS[key]
  if (!row) return String(sub)
  return lang === 'en' ? row.en : row.es
}

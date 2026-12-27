// Colores de World que NO dependen del tema. El entorno (suelo, muros,
// vidrio, sombras) vive en variables `--w-*` de globals.css, con versión
// clara y oscura; acá solo quedan los acentos de cada arquetipo y las
// personas, que se leen igual sobre los dos fondos. Ninguno se usa como
// TEXTO: son rellenos de figuras, puntos de leyenda y franjas de piso.
export const ARCHETYPE_ACCENT = {
  BANK: '#345578',              // pizarra azulada mate
  FINANCE: '#5E4D82',           // índigo piedra mate
  TECH: '#786688',              // lavanda piedra mate
  INFRASTRUCTURE: '#B86B3B',    // terracota arquitectura
  CONSTRUCTION: '#C29A45',      // ocre latón
  ENERGY: '#2D6A4F',            // verde bosque mate
  REAL_ESTATE: '#5E8A6E',       // salvia mineral
  RETAIL: '#AD6576',            // rosa arcilla
  HEALTHCARE: '#9E3B33',        // carmesí editorial
  LOGISTICS: '#6E472B',         // nogal bronce
  AGRICULTURE: '#7C8F3D',       // oliva seco
  GENERIC_CORPORATE: '#767470', // piedra concreto
  // FASE PR: tonos editoriales mate con dE >= 9 contra los 12 anteriores
  FUND_HALL: '#1C7898',         // petróleo profundo
  SOVEREIGN: '#241B17',         // nogal oscuro
  DIGITAL_VAULT: '#8A2368',     // borgoña ciruela
}

export const SKINS = ['#E8C3A4', '#D29D79', '#A8714F', '#7A4C32', '#DFB696']
export const HAIRS = ['#2C221E', '#5A3E2B', '#3B3632', '#7D5B3E', '#B89B6E']
export const SHIRTS = ['#FAF8F5', '#D6D3CD', '#B8C4CC', '#E2D4B7', '#C9DFD2', '#DFC8C4']
export const HAT = '#B08D57'
export const PANTS = ['#3D3A37', '#2C221E', '#5C646B']

export function accentOf(archetype) {
  return ARCHETYPE_ACCENT[archetype] || ARCHETYPE_ACCENT.GENERIC_CORPORATE
}

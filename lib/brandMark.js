// El isotipo "Bloques de horizonte" de Chispu: 3 bloques horizontales apilados
// alineados por el borde derecho con una barra vertical de latón a la derecha.
// Geometría compartida entre Logo.jsx (cliente), icon.jsx / apple-icon.jsx
// (edge/ImageResponse) y los SVG/PNG de PWA.
export const MARK_VIEWBOX = '0 0 32 32'

export const MARK_PATHS = {
  // Bloque superior gris claro: esquina superior izquierda redondeada, derechas rectas
  topBlock: 'M11.1,5.5 H24.2 V11 H9.5 V7.1 A1.6,1.6 0 0 1 11.1,5.5 Z',
  // Barra vertical de latón a la derecha, su base (y=11) coincide con topBlock
  brassPillar: 'M26.6,2 H28.9 A1.1,1.1 0 0 1 30,3.1 V9.9 A1.1,1.1 0 0 1 28.9,11 H26.6 A1.1,1.1 0 0 1 25.5,9.9 V3.1 A1.1,1.1 0 0 1 26.6,2 Z',
  // Bloque medio gris azulado: esquina superior izquierda redondeada, derechas rectas
  midBlock: 'M7.8,12.5 H30 V19 H6 V14.3 A1.8,1.8 0 0 1 7.8,12.5 Z',
  // Bloque inferior nogal: izquierdas e inferior derecha redondeadas, superior derecha recta
  baseBlock: 'M4,20.5 H30 V27 A2,2 0 0 1 28,29 H4 A2,2 0 0 1 2,27 V22.5 A2,2 0 0 1 4,20.5 Z',
}

export const MARK_DOT = { cx: 16, cy: 24.75, r: 1.65 }

export const MARK_COLORS = {
  light: {
    canvas: '#EFECE6',
    base: '#2C221E',
    dot: '#FAF8F5',
    mid: '#5C646B',
    top: '#D6D3CD',
    brass: '#B08D57',
  },
  dark: {
    canvas: '#1F1916',
    base: '#EFECE6',
    dot: '#1F1916',
    mid: '#8E969E',
    top: '#5A5049',
    brass: '#C4A26B',
  },
  inverted: {
    canvas: 'transparent',
    base: '#FAF8F5',
    dot: '#2C221E',
    mid: 'rgba(250, 248, 245, 0.72)',
    top: 'rgba(250, 248, 245, 0.42)',
    brass: '#C4A26B',
  },
}

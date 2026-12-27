// El isotipo "Bloques de horizonte" de Chispu: 3 bloques horizontales apilados
// alineados a la derecha con un remate vertical en latón. Constante sin React
// para compartir geometría exacta entre Logo.jsx (cliente), icon.jsx y
// apple-icon.jsx (edge/ImageResponse) y los SVG/PNG de PWA.
export const MARK_VIEWBOX = '0 0 32 32'

export const MARK_SHAPES = {
  // Bloque superior izquierdo (concreto pulido / piedra cálida)
  topBlock: { x: 10, y: 5.5, width: 13, height: 5, rx: 1.2 },
  // Remate vertical derecho (latón cepillado)
  brassPillar: { x: 25, y: 2, width: 5, height: 8.5, rx: 1.2 },
  // Bloque medio (acero cepillado)
  midBlock: { x: 6, y: 12.5, width: 24, height: 5.5, rx: 1.4 },
  // Bloque base (nogal profundo) + punto central
  baseBlock: { x: 2, y: 20, width: 28, height: 8, rx: 2 },
  baseDot: { cx: 16, cy: 24, r: 1.85 },
}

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

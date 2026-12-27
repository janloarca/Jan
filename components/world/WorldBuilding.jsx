'use client'

// Un edificio de World: una institución. Zócalo con puerta, un piso por
// inversión (galería de vidrio alrededor de un núcleo, ver lib/worldLayout),
// techo con un remate según el tipo de negocio, y su lote con farol.
//
// El tamaño lo decide el capital (escalón en lib/worldModel), la gente es una
// metáfora acotada, y nada de lo que se dibuja acá cambia un número.
import { memo } from 'react'
import { GALLERY, PLINTH, ROOF, PLOT_MARGIN, gallerySlots } from '@/lib/worldLayout'
import { accentOf } from '@/lib/worldPalette'
import { poly, planeY, planeX } from './isoDraw'
import { IsoBox, Worker, Desk, SlotProp, WallFeature, Rooftop, RoofMark, PlotProp, Lamp } from './WorldPieces'
import { markFor } from '@/lib/worldMarks'
import { perfTone } from '@/lib/worldModel'

// Rendimiento -> color (siempre acompanado de flecha en rotulos y panel).
export const TONE_COLOR = { up: 'var(--accent-green)', down: 'var(--text-negative)', flat: 'var(--text-muted)' }

const SL = 3.2 // grosor de cada losa
const HAT_TYPES = new Set(['CONSTRUCTION', 'INFRASTRUCTURE', 'ENERGY'])

// Variedad determinista de materiales arquitectónicos mates por edificio:
// travertino claro, lamas de nogal (#5A4336 / #2C221E), acero cepillado (#5C646B)
// y remates mínimos de latón (#B08D57). Solo visual; no altera datos ni interacción.
const MATERIAL_BY_ARCHETYPE = {
  SOVEREIGN: 'walnut-louvers',
  REAL_ESTATE: 'walnut-louvers',
  LOGISTICS: 'walnut-louvers',
  DIGITAL_VAULT: 'walnut-louvers',
  BANK: 'travertine-walnut',
  FINANCE: 'travertine-walnut',
  FUND_HALL: 'travertine-walnut',
  CONSTRUCTION: 'travertine-walnut',
  INFRASTRUCTURE: 'travertine-walnut',
  TECH: 'steel-travertine',
  ENERGY: 'steel-travertine',
  HEALTHCARE: 'steel-travertine',
  RETAIL: 'steel-travertine',
  AGRICULTURE: 'travertine-walnut',
  GENERIC_CORPORATE: 'steel-travertine',
}

function facadeStyleOf(building) {
  if (building.archetype && MATERIAL_BY_ARCHETYPE[building.archetype]) {
    return MATERIAL_BY_ARCHETYPE[building.archetype]
  }
  const styles = ['travertine-walnut', 'walnut-louvers', 'steel-travertine']
  return styles[(building.variant || 0) % styles.length]
}

function floorScene({ floor, dept, ox, oy, fw, fd, highlighted, facadeStyle, floorIdx }) {
  const tone = perfTone(dept.returnPct)
  const D = GALLERY
  const z0 = floor.z0
  const zf = z0 + SL
  const zt = z0 + floor.h
  const accent = accentOf(dept.archetype)
  const xi = ox + fw - D // borde del núcleo en gx
  const yi = oy + fd - D // borde del núcleo en gy

  // Franja visible de la pared del fondo: por arriba la tapa la losa del piso
  // siguiente, así que lo que cuelga en la pared vive en la banda baja.
  const fh = Math.max(5, Math.min(12, floor.h - SL - 18))
  const wl = Math.min(15, (fw - D) * 18 - 5)
  const wr = Math.min(15, (fd - D) * 18 - 5)

  const slots = gallerySlots(ox, oy, fw, fd)
  const k = Math.min(dept.workers.length, slots.length)
  const used = new Set()
  for (let i = 0; i < k; i++) used.add(Math.floor(((i + 0.5) * slots.length) / k))

  const things = []
  let w = 0
  slots.forEach((s, idx) => {
    const isL = s.strip === 'L'
    const at = (off) => (isL ? { gx: s.along, gy: s.base + off } : { gx: s.base + off, gy: s.along })
    const dir = isL ? 'x' : 'y'
    if (used.has(idx)) {
      const wk = dept.workers[w++]
      const center = s.n === 1 ? 0 : (s.i / (s.n - 1)) - 0.5
      const sign = center > 0 ? -1 : 1
      if (wk.pose === 'desk') {
        const p = at(0.24)
        const q = at(0.56)
        things.push({ depth: p.gx + p.gy, el: <Worker key={wk.id} {...p} gz={zf} seed={wk.seed} pose="desk" hat={false} dir={dir} /> })
        things.push({ depth: q.gx + q.gy + 0.01, el: <Desk key={`${wk.id}-d`} {...q} gz={zf} dir={dir} /> })
      } else {
        const p = at(wk.pose === 'screen' ? 0.22 : 0.5)
        things.push({ depth: p.gx + p.gy, el: <Worker key={wk.id} {...p} gz={zf} seed={wk.seed} pose={wk.pose} hat={HAT_TYPES.has(dept.archetype)} dir={dir} sign={sign} /> })
      }
    } else if (things.length < 14 && (idx % 2 === 1 || k === 0)) {
      const p = at(0.3)
      things.push({ depth: p.gx + p.gy, el: <SlotProp key={`p${idx}`} {...p} gz={zf} archetype={dept.archetype} seed={idx * 7 + k} /> })
    }
  })
  things.sort((a, b) => a.depth - b.depth)

  const mullions = []
  for (let g = 0.6; g < fw - 0.05; g += 0.6) mullions.push(poly([[ox + g, oy + fd, zf], [ox + g, oy + fd, zt]]))
  for (let g = 0.6; g < fd - 0.05; g += 0.6) mullions.push(poly([[ox + fw, oy + g, zf], [ox + fw, oy + g, zt]]))

  const glassL = poly([[ox, oy + fd, zf], [ox + fw, oy + fd, zf], [ox + fw, oy + fd, zt], [ox, oy + fd, zt]])
  const glassR = poly([[ox + fw, oy, zf], [ox + fw, oy + fd, zf], [ox + fw, oy + fd, zt], [ox + fw, oy, zt]])
  const glassStyle = highlighted
    ? { fill: accent, fillOpacity: 0.16, stroke: accent, strokeWidth: 1.2 }
    : { fill: 'var(--w-glass)', stroke: 'var(--w-glass-edge)', strokeWidth: 0.4 }

  return (
    <g key={floor.id}>
      {/* Losa: el canto lleva el color del tipo de esa inversión. */}
      <IsoBox x0={ox} y0={oy} z0={z0} x1={ox + fw} y1={oy + fd} z1={zf} top="var(--w-floor)" left="var(--w-slab-l)" right="var(--w-slab-r)" />
      <polygon points={poly([[ox, oy + fd, z0 + 0.7], [ox + fw, oy + fd, z0 + 0.7], [ox + fw, oy + fd, z0 + 1.7], [ox, oy + fd, z0 + 1.7]])} style={{ fill: accent, opacity: 0.72 }} />
      <polygon points={poly([[ox + fw, oy, z0 + 0.7], [ox + fw, oy + fd, z0 + 0.7], [ox + fw, oy + fd, z0 + 1.7], [ox + fw, oy, z0 + 1.7]])} style={{ fill: accent, opacity: 0.56 }} />
      {/* Piso de la galería, con un baño tenue del color del tipo. */}
      <polygon points={poly([[ox, yi, zf], [xi, yi, zf], [xi, oy, zf], [ox + fw, oy, zf], [ox + fw, oy + fd, zf], [ox, oy + fd, zf]])} style={{ fill: accent, fillOpacity: 0.07 }} />
      <polygon points={poly([[ox, yi, zf], [xi, yi, zf], [xi, oy, zf], [ox + fw, oy, zf], [ox + fw, oy + fd, zf], [ox, oy + fd, zf]])} style={{ fill: 'var(--w-interior)' }} />
      {/* Núcleo: las dos paredes que dan a la galería. */}
      <polygon points={poly([[ox, yi, zf], [xi, yi, zf], [xi, yi, zt], [ox, yi, zt]])} style={{ fill: 'var(--w-wall-l)' }} />
      <polygon points={poly([[xi, oy, zf], [xi, yi, zf], [xi, yi, zt], [xi, oy, zt]])} style={{ fill: 'var(--w-wall-r)' }} />
      {wl > 6 && (
        <g transform={planeY(ox + ((fw - D) * 18 - wl) / 36, yi, zf + 3 + fh)}>
          <WallFeature archetype={dept.archetype} w={wl} h={fh} />
        </g>
      )}
      {wr > 6 && (
        <g transform={planeX(xi, oy + ((fd - D) * 18 - wr) / 36, zf + 3 + fh)}>
          <WallFeature archetype={dept.archetype} w={wr} h={fh} />
        </g>
      )}
      {things.map((t) => t.el)}
      {/* Vidrio esmerilado y envolvente arquitectónica mate */}
      <polygon points={glassL} style={glassStyle} />
      <polygon points={glassR} style={glassStyle} />
      {TONE_COLOR[tone] && (
        <>
          <polygon points={glassL} style={{ fill: TONE_COLOR[tone], fillOpacity: tone === 'flat' ? 0.08 : 0.14 }} />
          <polygon points={glassR} style={{ fill: TONE_COLOR[tone], fillOpacity: tone === 'flat' ? 0.06 : 0.10 }} />
        </>
      )}
      {/* Pilastras esquineras de piedra travertino */}
      {(() => {
        const p = Math.min(0.26, fw * 0.12)
        const pr = Math.min(0.26, fd * 0.12)
        const spH = Math.max(5.5, (zt - zf) * 0.26)
        const isWalnutLouvers = facadeStyle === 'walnut-louvers'
        const isWalnutBand = facadeStyle === 'travertine-walnut' && floorIdx % 2 === 0
        const spFillL = isWalnutBand ? 'var(--w-walnut-l)' : facadeStyle === 'steel-travertine' ? 'var(--w-steel-l)' : 'var(--w-side-l)'
        const spFillR = isWalnutBand ? 'var(--w-walnut-r)' : facadeStyle === 'steel-travertine' ? 'var(--w-steel-r)' : 'var(--w-side-r)'
        const slatLinesL = []
        const slatLinesR = []
        if (isWalnutLouvers) {
          for (let g = p + 0.16; g < fw - p - 0.08; g += 0.22) {
            slatLinesL.push(poly([[ox + g, oy + fd, zf], [ox + g + 0.11, oy + fd, zf], [ox + g + 0.11, oy + fd, zt], [ox + g, oy + fd, zt]]))
          }
          for (let g = pr + 0.16; g < fd - pr - 0.08; g += 0.22) {
            slatLinesR.push(poly([[ox + fw, oy + g, zf], [ox + fw, oy + g + 0.11, zf], [ox + fw, oy + g + 0.11, zt], [ox + fw, oy + g, zt]]))
          }
        }
        return (
          <>
            {isWalnutLouvers ? (
              <>
                {slatLinesL.map((pts, i) => <polygon key={`wl-${i}`} points={pts} style={{ fill: 'var(--w-walnut-l)', fillOpacity: 0.88 }} />)}
                {slatLinesR.map((pts, i) => <polygon key={`wr-${i}`} points={pts} style={{ fill: 'var(--w-walnut-r)', fillOpacity: 0.9 }} />)}
              </>
            ) : (
              <>
                {/* Antepecho arquitectónico (nogal, acero cepillado o travertino) */}
                <polygon points={poly([[ox + p, oy + fd, zf], [ox + fw - p, oy + fd, zf], [ox + fw - p, oy + fd, zf + spH], [ox + p, oy + fd, zf + spH]])} style={{ fill: spFillL, fillOpacity: 0.92 }} />
                <polygon points={poly([[ox + fw, oy + pr, zf], [ox + fw, oy + fd - pr, zf], [ox + fw, oy + fd - pr, zf + spH], [ox + fw, oy + pr, zf + spH]])} style={{ fill: spFillR, fillOpacity: 0.94 }} />
                {mullions.map((m, i) => <polyline key={i} points={m} style={{ fill: 'none', stroke: facadeStyle === 'steel-travertine' ? 'var(--w-steel-r)' : 'var(--w-glass-edge)', strokeWidth: facadeStyle === 'steel-travertine' ? 0.65 : 0.45 }} />)}
              </>
            )}
            {/* Pilastras de travertino en los extremos y esquina frontal */}
            <polygon points={poly([[ox, oy + fd, zf], [ox + p, oy + fd, zf], [ox + p, oy + fd, zt], [ox, oy + fd, zt]])} style={{ fill: 'var(--w-side-l)' }} />
            <polygon points={poly([[ox + fw - p, oy + fd, zf], [ox + fw, oy + fd, zf], [ox + fw, oy + fd, zt], [ox + fw - p, oy + fd, zt]])} style={{ fill: 'var(--w-side-l)' }} />
            <polygon points={poly([[ox + fw, oy, zf], [ox + fw, oy + pr, zf], [ox + fw, oy + pr, zt], [ox + fw, oy, zt]])} style={{ fill: 'var(--w-side-r)' }} />
            <polygon points={poly([[ox + fw, oy + fd - pr, zf], [ox + fw, oy + fd, zf], [ox + fw, oy + fd, zt], [ox + fw, oy + fd - pr, zt]])} style={{ fill: 'var(--w-side-r)' }} />
          </>
        )
      })()}
      <polyline points={poly([[ox, oy + fd, zf + 7], [ox + fw, oy + fd, zf + 7], [ox + fw, oy, zf + 7]])} style={{ fill: 'none', stroke: 'var(--w-post)', strokeWidth: 0.5, strokeOpacity: 0.6 }} />
      <polyline points={poly([[ox + fw, oy + fd, zf], [ox + fw, oy + fd, zt]])} style={{ fill: 'none', stroke: 'var(--w-side-r)', strokeWidth: 0.9 }} />
    </g>
  )
}

function WorldBuildingImpl({ building, placement, selected, dimmed, highlightFloor, onSelect, ariaLabel }) {
  const { ox, oy, fw, fd, floors, top } = placement
  const accent = accentOf(building.archetype)
  const facadeStyle = facadeStyleOf(building)
  const M = PLOT_MARGIN
  const deptById = new Map(building.departments.map((d) => [d.id, d]))

  const plot = poly([[ox - M, oy - M, 0], [ox + fw + M, oy - M, 0], [ox + fw + M, oy + fd + M, 0], [ox - M, oy + fd + M, 0]])
  const shadow = poly([[ox + 0.05, oy - 0.25, 0], [ox + fw + 0.55, oy - 0.25, 0], [ox + fw + 0.55, oy + fd + 0.2, 0], [ox + 0.05, oy + fd + 0.2, 0]])

  const onKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(building.key) }
  }

  return (
    <g
      className="w-building"
      data-selected={selected ? 'true' : 'false'}
      style={{ opacity: dimmed ? 0.5 : 1, transition: 'opacity var(--dur-fast) var(--ease-out)' }}
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-pressed={selected}
      onClick={(e) => { e.stopPropagation(); onSelect(building.key) }}
      onKeyDown={onKeyDown}
    >
      <polygon className="w-plot" points={plot} style={{ fill: 'var(--w-plot)', stroke: 'var(--w-plot-edge)', strokeWidth: 0.6 }} />
      <polygon points={shadow} style={{ fill: 'var(--w-shadow)', filter: 'url(#w-soft)' }} />
      <PlotProp archetype={building.archetype} gx={ox - 0.45} gy={oy + fd + 0.45} />

      {/* Zócalo: el lobby, con puerta y vitrina. */}
      <IsoBox x0={ox} y0={oy} z0={0} x1={ox + fw} y1={oy + fd} z1={PLINTH} top="var(--w-roof)" left="var(--w-side-l)" right="var(--w-side-r)" />
      <g transform={planeY(ox, oy + fd, PLINTH - 0.6)}>
        <rect x={fw * 9 - 4} y="0" width="8" height={PLINTH - 0.6} rx="0.6" style={{ fill: 'var(--w-window)' }} />
        <rect x={fw * 9 - 0.25} y="0.6" width="0.5" height={PLINTH - 1.4} style={{ fill: 'var(--w-glass-edge)' }} />
      </g>
      <g transform={planeX(ox + fw, oy, PLINTH - 1.4)}>
        <rect x="2.5" y="0" width={fd * 18 - 5} height={PLINTH - 2.8} rx="0.6" style={{ fill: 'var(--w-window)' }} />
      </g>

      {floors.map((f, idx) => {
        const dept = deptById.get(f.id)
        if (!dept) return null
        return floorScene({ floor: f, dept, ox, oy, fw, fd, highlighted: highlightFloor === f.id, facadeStyle, floorIdx: idx })
      })}

      {/* Techo con banda de color y su remate. */}
      <IsoBox x0={ox} y0={oy} z0={top} x1={ox + fw} y1={oy + fd} z1={top + ROOF} top="var(--w-roof)" left="var(--w-side-l)" right="var(--w-side-r)" />
      <polygon points={poly([[ox, oy + fd, top + ROOF - 2.2], [ox + fw, oy + fd, top + ROOF - 2.2], [ox + fw, oy + fd, top + ROOF - 0.9], [ox, oy + fd, top + ROOF - 0.9]])} style={{ fill: accent, opacity: 0.78 }} />
      <polygon points={poly([[ox + fw, oy, top + ROOF - 2.2], [ox + fw, oy + fd, top + ROOF - 2.2], [ox + fw, oy + fd, top + ROOF - 0.9], [ox + fw, oy, top + ROOF - 0.9]])} style={{ fill: accent, opacity: 0.62 }} />
      {/* Remate mínimo de latón cepillado en el pretil */}
      <polygon points={poly([[ox + 0.08, oy + 0.08, top + ROOF], [ox + fw - 0.08, oy + 0.08, top + ROOF], [ox + fw - 0.08, oy + fd - 0.08, top + ROOF], [ox + 0.08, oy + fd - 0.08, top + ROOF]])} style={{ fill: 'none', stroke: 'var(--w-brass)', strokeWidth: 1.15, strokeOpacity: 0.9 }} />
      <Rooftop archetype={building.archetype} ox={ox} oy={oy} fw={fw} fd={fd} z={top + ROOF} />
      <RoofMark mark={markFor(building.archetype, building.variant)} archetype={building.archetype} ox={ox} oy={oy} fw={fw} fd={fd} z={top + ROOF} />

      {TONE_COLOR[perfTone(building.returnPct)] && (() => {
        // Esquina derecha de la azotea: queda en la silueta, lejos de las antenas.
        const fx = ox + fw - 0.3, fy = oy + 0.3, z = top + ROOF
        return (
          <g aria-hidden="true">
            <polyline points={poly([[fx, fy, z], [fx, fy, z + 34]])} style={{ fill: 'none', stroke: 'var(--w-post)', strokeWidth: 1 }} />
            <polygon points={poly([[fx, fy, z + 34], [fx, fy, z + 22], [fx - 1.1, fy + 1.1, z + 28]])} style={{ fill: TONE_COLOR[perfTone(building.returnPct)], stroke: 'var(--w-post)', strokeWidth: 0.3 }} />
          </g>
        )
      })()}
      <Lamp gx={ox + fw + M * 0.6} gy={oy + fd + M * 0.6} />
    </g>
  )
}

const WorldBuilding = memo(WorldBuildingImpl)
export default WorldBuilding

import { MARK_VIEWBOX, MARK_PATHS, MARK_DOT } from '@/lib/brandMark'

// El isotipo "Bloques de horizonte" como glifo de estado (carga, pull-to-refresh).
// Toma los tokens del tema para verse igual en claro y oscuro.
export default function BrandMarkGlyph({ size = 16, className = '', style }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={MARK_VIEWBOX}
      aria-hidden="true"
      className={className}
      style={style}
    >
      <path d={MARK_PATHS.topBlock} fill="var(--logo-top)" />
      <path d={MARK_PATHS.brassPillar} fill="var(--logo-brass)" />
      <path d={MARK_PATHS.midBlock} fill="var(--logo-mid)" />
      <path d={MARK_PATHS.baseBlock} fill="var(--logo-base)" />
      <circle cx={MARK_DOT.cx} cy={MARK_DOT.cy} r={MARK_DOT.r} fill="var(--logo-dot)" />
    </svg>
  )
}

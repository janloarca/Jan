import { ImageResponse } from 'next/og'
import { MARK_VIEWBOX, MARK_SHAPES, MARK_COLORS } from '@/lib/brandMark'

export const runtime = 'edge'
export const size = { width: 180, height: 180 }
export const contentType = 'image/png'

export default function AppleIcon() {
  const c = MARK_COLORS.light
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: c.canvas,
        }}
      >
        <svg width="120" height="120" viewBox={MARK_VIEWBOX}>
          <rect {...MARK_SHAPES.topBlock} fill={c.top} />
          <rect {...MARK_SHAPES.brassPillar} fill={c.brass} />
          <rect {...MARK_SHAPES.midBlock} fill={c.mid} />
          <rect {...MARK_SHAPES.baseBlock} fill={c.base} />
          <circle {...MARK_SHAPES.baseDot} fill={c.dot} />
        </svg>
      </div>
    ),
    { ...size }
  )
}

import { ImageResponse } from 'next/og'
import { MARK_VIEWBOX, MARK_SHAPES, MARK_COLORS } from '@/lib/brandMark'

export const runtime = 'edge'
export const size = { width: 512, height: 512 }
export const contentType = 'image/png'

export default function Icon() {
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
        <svg width="340" height="340" viewBox={MARK_VIEWBOX}>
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

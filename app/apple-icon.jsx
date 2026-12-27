import { ImageResponse } from 'next/og'
import { MARK_VIEWBOX, MARK_PATHS, MARK_DOT, MARK_COLORS } from '@/lib/brandMark'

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
          <path d={MARK_PATHS.topBlock} fill={c.top} />
          <path d={MARK_PATHS.brassPillar} fill={c.brass} />
          <path d={MARK_PATHS.midBlock} fill={c.mid} />
          <path d={MARK_PATHS.baseBlock} fill={c.base} />
          <circle cx={MARK_DOT.cx} cy={MARK_DOT.cy} r={MARK_DOT.r} fill={c.dot} />
        </svg>
      </div>
    ),
    { ...size }
  )
}

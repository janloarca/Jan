'use client'

import { useState } from 'react'
import { MARK_VIEWBOX, MARK_SHAPES, MARK_COLORS } from '@/lib/brandMark'

// El único punto donde se dibuja la marca Chispu ("Bloques de horizonte").
// variant="full": isotipo + wordmark "chispu" en minúsculas (Plus Jakarta Sans 600).
// variant="icon": solo el isotipo cuadrado.
// tone: 'brand' (usa tokens de tema claro/oscuro), 'inverted' (sobre fondo
// oscuro sólido), 'ink' (siempre paleta clara fija, p.ej. landing).
export default function Logo({
  variant = 'full',
  size = 20,
  disabled = false,
  interactive = false,
  tone = 'brand',
  className = '',
  style = {},
  as: WordmarkTag = 'span',
  title,
  wordmarkClassName,
}) {
  const [hovered, setHovered] = useState(false)
  const palette = tone === 'inverted'
    ? MARK_COLORS.inverted
    : tone === 'ink'
      ? MARK_COLORS.light
      : {
          base: 'var(--logo-base)',
          dot: 'var(--logo-dot)',
          mid: 'var(--logo-mid)',
          top: 'var(--logo-top)',
          brass: 'var(--logo-brass)',
        }

  const wordmarkColor = disabled
    ? 'var(--text-muted)'
    : tone === 'inverted'
      ? MARK_COLORS.light.dot
      : tone === 'ink'
        ? MARK_COLORS.light.base
        : 'var(--text-primary)'

  const fade = !disabled && interactive && hovered ? 0.78 : 1
  const iconSize = Math.round(size * 1.18)

  const mark = (
    <svg
      width={iconSize}
      height={iconSize}
      viewBox={MARK_VIEWBOX}
      aria-hidden={variant === 'full' ? 'true' : undefined}
      role={variant === 'icon' ? 'img' : undefined}
      focusable="false"
      style={{ flexShrink: 0 }}
    >
      {variant === 'icon' && <title>chispu</title>}
      <rect
        {...MARK_SHAPES.topBlock}
        fill={disabled ? 'var(--text-muted)' : palette.top}
        opacity={disabled ? 0.35 : 1}
      />
      <rect
        {...MARK_SHAPES.brassPillar}
        fill={disabled ? 'var(--text-muted)' : palette.brass}
        opacity={disabled ? 0.55 : 1}
      />
      <rect
        {...MARK_SHAPES.midBlock}
        fill={disabled ? 'var(--text-muted)' : palette.mid}
        opacity={disabled ? 0.65 : 1}
      />
      <rect
        {...MARK_SHAPES.baseBlock}
        fill={disabled ? 'var(--text-muted)' : palette.base}
      />
      <circle
        {...MARK_SHAPES.baseDot}
        fill={disabled ? 'var(--bg-surface)' : palette.dot}
      />
    </svg>
  )

  const hoverProps = interactive
    ? { onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false) }
    : {}

  if (variant === 'icon') {
    return (
      <span
        className={className}
        title={title}
        {...hoverProps}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          opacity: disabled ? 0.4 : fade,
          transition: interactive ? 'opacity 0.15s ease' : undefined,
          ...style,
        }}
      >
        {mark}
      </span>
    )
  }

  return (
    <span
      className={className}
      title={title}
      {...hoverProps}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: Math.max(6, Math.round(size * 0.38)),
        opacity: disabled ? 0.4 : fade,
        transition: interactive ? 'opacity 0.15s ease' : undefined,
        ...style,
      }}
    >
      {mark}
      <WordmarkTag
        className={wordmarkClassName}
        style={{
          fontFamily: "var(--font-display, 'Plus Jakarta Sans', Inter, sans-serif)",
          fontWeight: 600,
          fontSize: Math.round(size * 1.02),
          lineHeight: 1,
          letterSpacing: '-0.025em',
          color: wordmarkColor,
          whiteSpace: 'nowrap',
          margin: 0,
        }}
      >
        chispu
      </WordmarkTag>
    </span>
  )
}

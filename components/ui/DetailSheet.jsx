'use client'

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useEscClose } from '@/hooks/useEscClose'
import { useFocusTrap } from '@/hooks/useFocusTrap'

// El bloqueo del fondo se cuenta: un popup de información encima de otro no
// puede devolver el scroll al cerrarse, porque el de abajo sigue abierto.
let lockCount = 0
let lockScrollY = 0
let lockPrev = null

function lockBackground() {
  if (lockCount === 0) {
    const body = document.body
    const html = document.documentElement
    lockScrollY = window.scrollY
    lockPrev = {
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyWidth: body.style.width,
      htmlOverflow: html.style.overflow,
    }
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${lockScrollY}px`
    body.style.width = '100%'
    html.style.overflow = 'hidden'
  }
  lockCount += 1
}

function unlockBackground() {
  lockCount = Math.max(0, lockCount - 1)
  if (lockCount > 0 || !lockPrev) return
  const body = document.body
  const html = document.documentElement
  body.style.overflow = lockPrev.bodyOverflow
  body.style.position = lockPrev.bodyPosition
  body.style.top = lockPrev.bodyTop
  body.style.width = lockPrev.bodyWidth
  html.style.overflow = lockPrev.htmlOverflow
  lockPrev = null
  window.scrollTo(0, lockScrollY)
}

export function InfoButton({ onClick, label, expanded }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      aria-haspopup="dialog"
      aria-label={label}
      className="p-2 rounded-lg min-w-[44px] min-h-[44px] flex items-center justify-center"
      style={{ color: 'var(--text-muted)' }}
    >
      <span
        aria-hidden="true"
        className="inline-flex items-center justify-center rounded-full"
        style={{ width: 18, height: 18, fontSize: 11, border: '1px solid var(--border-primary)' }}
      >
        i
      </span>
    </button>
  )
}

// Popup centrado en teléfono, tablet y escritorio. Se porta a <body> porque
// el tablero anima sus secciones con transform. `suspended` apaga Esc y el
// foco de este popup mientras otro está encima, sin cerrarlo.
export default function DetailSheet({
  open,
  onClose,
  title,
  titleId,
  lang = 'es',
  headerRight = null,
  size = 'md',
  layer = 80,
  suspended = false,
  children,
}) {
  const trapRef = useFocusTrap(!!open && !suspended, !suspended)
  useEscClose(onClose, !!open && !suspended)

  useEffect(() => {
    if (!open) return undefined
    lockBackground()
    return () => unlockBackground()
  }, [open])

  if (!open || typeof document === 'undefined') return null
  const closeLabel = lang === 'es' ? 'Cerrar' : 'Close'

  return createPortal(
    <div
      className="modal-backdrop fixed inset-0 flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
      style={{ zIndex: layer }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        ref={trapRef}
        className={`modal-glass detail-popup w-full ${size === 'lg' ? 'sm:max-w-3xl' : 'sm:max-w-xl'} max-h-[min(88dvh,calc(100dvh-2rem))] flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 shrink-0">
          <h2 id={titleId} className="text-base font-semibold leading-snug min-w-0" style={{ color: 'var(--text-primary)' }}>
            {title}
          </h2>
          <div className="flex items-center gap-1 shrink-0">
            {headerRight}
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="p-2 -mr-2 rounded-lg min-w-[44px] min-h-[44px] flex items-center justify-center"
              style={{ color: 'var(--text-muted)' }}
            >
              <X size={18} />
            </button>
          </div>
        </div>
        <div className="px-5 pb-5 overflow-y-auto overscroll-contain min-h-0">{children}</div>
      </div>
    </div>,
    document.body
  )
}

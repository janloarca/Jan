'use client'

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useEscClose } from '@/hooks/useEscClose'
import { useFocusTrap } from '@/hooks/useFocusTrap'

// Popup centrado en teléfono, tablet y escritorio. Se porta a <body> porque
// el tablero anima sus secciones con transform: un `fixed` adentro de ese
// bloque queda anclado a la sección, se va con el scroll y la barra de abajo
// (fuera de ese bloque) lo tapa. El telón, Esc y la × cierran. El fondo no
// se mueve mientras el popup está abierto; el contenido largo scrollea adentro.
export default function DetailSheet({
  open,
  onClose,
  title,
  titleId,
  lang = 'es',
  headerRight = null,
  size = 'md',
  children,
}) {
  const trapRef = useFocusTrap(!!open)
  useEscClose(onClose, !!open)

  useEffect(() => {
    if (!open) return undefined
    const body = document.body
    const html = document.documentElement
    const scrollY = window.scrollY
    const prev = {
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyWidth: body.style.width,
      htmlOverflow: html.style.overflow,
    }
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.width = '100%'
    html.style.overflow = 'hidden'
    return () => {
      body.style.overflow = prev.bodyOverflow
      body.style.position = prev.bodyPosition
      body.style.top = prev.bodyTop
      body.style.width = prev.bodyWidth
      html.style.overflow = prev.htmlOverflow
      window.scrollTo(0, scrollY)
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null
  const closeLabel = lang === 'es' ? 'Cerrar' : 'Close'

  return createPortal(
    <div
      className="modal-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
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

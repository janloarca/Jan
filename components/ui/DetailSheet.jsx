'use client'

import { X } from 'lucide-react'
import { useEscClose } from '@/hooks/useEscClose'
import { useFocusTrap } from '@/hooks/useFocusTrap'

// Hoja de detalle compartida: en el teléfono sube desde abajo; desde sm es un
// modal centrado. El telón, Esc y la × cierran. El foco queda atrapado
// mientras está abierta y vuelve al control que la abrió al cerrar.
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
  if (!open) return null
  const closeLabel = lang === 'es' ? 'Cerrar' : 'Close'

  return (
    <div
      className="modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        ref={trapRef}
        className={`modal-glass detail-sheet-panel w-full ${size === 'lg' ? 'sm:max-w-3xl' : 'sm:max-w-xl'} max-h-[88vh] overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1" aria-hidden="true">
          <span className="block w-10 h-1 rounded-full" style={{ backgroundColor: 'var(--border-primary)' }} />
        </div>
        <div className="flex items-start justify-between gap-3 px-5 pt-3 sm:pt-5 pb-3">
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
        <div className="px-5 pb-5">{children}</div>
      </div>
    </div>
  )
}

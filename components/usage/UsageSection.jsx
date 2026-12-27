'use client'

// Marca un bloque para el reloj de uso. No cambia el layout: el observador
// mide ESTA caja, y si el hijo no dibuja nada la caja queda en 0 px y el
// reloj no la cuenta.
export default function UsageSection({ id, children, className }) {
  if (!id) return children
  return (
    <div data-usage-section={id} className={className}>
      {children}
    </div>
  )
}

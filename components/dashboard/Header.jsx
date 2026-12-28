'use client'

import Link from 'next/link'
import { useEscClose } from '@/hooks/useEscClose'
import { usePathname } from 'next/navigation'
import { useState, useEffect, useRef } from 'react'
import ChispudoRefreshButton from '@/components/ui/ChispudoRefreshButton'
import { RING_VIEWBOX, RING_CX, RING_CY, RING_R, sweepDash } from '@/lib/brandRing'
import Logo from '@/components/ui/Logo'
import { Search, Settings, LogOut, Plus, ChevronDown, MessageSquare } from 'lucide-react'
import { dashboardActionGroups } from '@/lib/dashboardActions'
import { useInstitutional } from '@/hooks/useInstitutional'

// ibkrNeedsAttention (not a raw `ibkrSyncStatus === 'error'`) drives the warning
// triangle: a single transient sync failure is not news while auto-sync is still
// retrying every 30min. The dashboard owns that rule so the pill, the top banner
// and the actions card dot always agree. See app/dashboard/page.jsx.

// FASE ME7: el arco del pill era la CUARTA copia de la geometría del anillo
// (R=13.5, 0.22/0.78 y su propio keyframe), exactamente lo que lib/brandRing.js
// existe para impedir; el guardián solo miraba tres archivos y este se le
// escapó. Ahora importa del módulo compartido y usa el keyframe global.

// Fuera del componente a propósito: un sub-componente definido DENTRO del
// render tiene identidad NUEVA en cada render, así que React lo desmonta y
// remonta, y un clic que caiga entre el mousedown y el mouseup del usuario se
// pierde (medido en QuickActionsCard.jsx: 40/40 clics perdidos adentro, 0/40
// afuera). Este menú re-renderiza con cada tick de precios igual que el
// tablero, así que el riesgo es el mismo.
function MenuRow({ it, tour, onSelect }) {
  return (
    <button role="menuitem" data-tour={tour}
      onClick={() => onSelect(it)}
      className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors hover:bg-theme-elevated">
      <it.icon size={15} className="mt-0.5 shrink-0" style={{ color: 'var(--accent-blue-text)' }} />
      <span className="min-w-0 flex-1">
        <span className="block text-body font-medium" style={{ color: 'var(--text-primary)' }}>{it.label}</span>
        <span className="block text-micro" style={{ color: 'var(--text-muted)' }}>{it.desc}</span>
      </span>
      {it.dot && (
        <span className="shrink-0 mt-1.5 w-2 h-2 rounded-full pulse-dot" style={{ backgroundColor: it.dot }} />
      )}
      {it.badge != null && !it.dot && (
        <span className="shrink-0 mt-0.5 text-[11px] font-mono px-1.5 py-0.5 rounded-full"
          style={{ backgroundColor: 'var(--alert-warn-bg)', color: 'var(--alert-warn-icon)' }}>
          {it.badge}
        </span>
      )}
    </button>
  )
}

function MenuGroupLabel({ children }) {
  return (
    <span className="block text-micro uppercase tracking-wider font-medium px-2.5 pt-2 pb-1" style={{ color: 'var(--text-muted)' }}>
      {children}
    </span>
  )
}

export default function Header({ user, lang, setLang, onImport, onSignOut, onRefresh, onSettings, pricesLoading, loadStagesDone = 0, loadStagesTotal = 0, refreshError = false, onAddAccount, onCommandPalette, onOpenConnections, ibkrConnected, ibkrAutoSyncing, ibkrSyncStatus, ibkrNeedsAttention = false, ibkrSyncSummary, ibkrLastSync, ibkrProgress = null, onIBKR, friendsEnabled = true, onEnrich, enrichGapCount = 0, onGuided, onQuickAdd, onCashFlow, onSell, onTransfer, onReview, onPriceAlerts, alertCount = 0, onChat, chatOpen = false }) {
  const [newMenuOpen, setNewMenuOpen] = useState(false)
  const newMenuRef = useRef(null)

  useEscClose(() => setNewMenuOpen(false), newMenuOpen)

  // IBKR pill success flash — mirrors ChispudoRefreshButton's own success-hold
  // effect (same shape: a `wasX` ref that only updates on the non-triggering
  // branch, so it inherits the same correctness across repeated cycles) so a
  // sync finishing cleanly is announced here too, not just a silent snap back
  // to the green dot. Short flash, not the full ring's spark burst — this is
  // a small pill, not the primary control.
  const [ibkrJustSynced, setIbkrJustSynced] = useState(false)
  const wasIbkrSyncing = useRef(false)
  useEffect(() => {
    if (wasIbkrSyncing.current && !ibkrAutoSyncing && !ibkrNeedsAttention) {
      setIbkrJustSynced(true)
      const id = setTimeout(() => setIbkrJustSynced(false), 700)
      return () => clearTimeout(id)
    }
    wasIbkrSyncing.current = ibkrAutoSyncing
  }, [ibkrAutoSyncing, ibkrNeedsAttention])
  // An attention flag arriving mid-flash (rare) cancels it rather than fighting it.
  useEffect(() => { if (ibkrNeedsAttention) setIbkrJustSynced(false) }, [ibkrNeedsAttention])

  // Short, human date: "21 jun 2026" / "Jun 21, 2026"
  const today = new Date().toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-US', {
    day: 'numeric', month: 'short', year: 'numeric'
  }).replace('.', '')
  const pathname = usePathname()
  // Modo institucional: las dos entradas solo existen para quien pertenece a
  // una firma o tiene un asesor con acceso activo. Para el resto, nada cambia.
  const inst = useInstitutional()

  const navItems = [
    // "Net Worth", not "Portfolio" — one name for the core concept everywhere
    // (matches the page's own h1 and the NetWorth card).
    { href: '/dashboard', label: lang === 'es' ? 'Patrimonio' : 'Net Worth' },
    { href: '/finances', label: lang === 'es' ? 'Flujo' : 'Flow' },
    { href: '/spreadsheet', label: lang === 'es' ? 'Hoja' : 'Spreadsheet' },
    ...(friendsEnabled !== false ? [{ href: '/friends', label: lang === 'es' ? 'Amigos' : 'Friends' }] : []),
    { href: '/world', label: lang === 'es' ? 'Mundo' : 'World' },
    ...(inst.isAdvisor ? [{ href: '/asesor', label: lang === 'es' ? 'Asesor' : 'Advisor' }] : []),
    ...(inst.hasAdvisor ? [{ href: '/tu-asesor', label: lang === 'es' ? 'Tu asesor' : 'Your advisor' }] : []),
  ]

  // Shared icon-button style (settings, logout, refresh) — 36px, hairline border.
  const iconBtn = 'w-9 h-9 flex items-center justify-center rounded-lg border transition-colors'
  const iconBtnStyle = { color: 'var(--text-muted)', borderColor: 'var(--card-border)' }

  // UNA sola definición de "qué puedes hacer acá" (lib/dashboardActions.js),
  // compartida con la tarjeta ACCIONES del tablero: antes cada superficie
  // tenía su propia lista y ya habían divergido (la tarjeta ofrecía 8 cosas
  // que este menú no tenía). El tour y el agrupado por secciones sí son de
  // ESTA superficie, así que se resuelven acá y no en el módulo compartido.
  // FASE PR dejo fuera "Registrar movimiento" y "Alertas de precio" de este
  // menu. Nota QA del 26 oct (decision del usuario): el movimiento vuelve, ya
  // que meter dinero a una cuenta no tenia entrada visible desde aqui. Las
  // alertas de precio siguen fuera (tarjeta ACCIONES y paleta de comandos).
  const actionGroups = dashboardActionGroups({
    lang, onCashFlow, onAddAccount, onSell, onTransfer,
    onImport, onIntegrations: onOpenConnections, onReview,
    onGuided, onQuickAdd, onEnrich,
    alertCount, enrichGapCount,
    ibkrSyncStatus, ibkrLastSync, ibkrNeedsAttention, ibkrProgress,
  })
  const selectMenuItem = (it) => { setNewMenuOpen(false); it.onClick() }
  const tourFor = (key) => (key === 'import' ? 'header-import' : undefined)

  return (
    <header className="border-b sticky top-0 z-20"
      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-hairline)', paddingTop: 'env(safe-area-inset-top, 0px)' }}>
      <div className="max-w-7xl mx-auto px-3 min-[380px]:px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-14">
          <div className="flex items-center gap-2 md:gap-4 min-w-0">
            <Logo size={19} as="h1" wordmarkClassName="sr-only min-[380px]:not-sr-only" title={lang === 'es' ? 'Tu dinero, tu control' : 'Your money, your control'} />

            {/* Navigation — segmented control */}
            <nav className="hidden sm:flex items-center gap-0.5 p-1 rounded-[10px] min-w-0 overflow-x-auto"
              style={{ backgroundColor: 'var(--bg-subtle)', scrollbarWidth: 'none' }}
              aria-label={lang === 'es' ? 'Navegación principal' : 'Main navigation'} data-tour="nav">
              {navItems.map(item => {
                const active = pathname === item.href || (item.href === '/asesor' && pathname.startsWith('/asesor/'))
                return (
                  <Link key={item.href} href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className="px-1.5 md:px-1 lg:px-4 py-1.5 text-body font-medium rounded-lg transition-all whitespace-nowrap shrink-0"
                    style={active
                      ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', boxShadow: 'var(--shadow-card)' }
                      : { color: 'var(--text-muted)' }}>
                    {item.label}
                  </Link>
                )
              })}
            </nav>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <span className="text-caption hidden lg:block" style={{ color: 'var(--text-muted)' }}>{today}</span>

            {onCommandPalette && (
              <button onClick={onCommandPalette}
                aria-label={lang === 'es' ? 'Buscar' : 'Search'}
                className="hidden lg:flex items-center gap-1.5 px-3 h-9 text-caption rounded-lg border transition-colors hover:bg-theme-elevated"
                style={{ color: 'var(--text-muted)', borderColor: 'var(--card-border)' }}>
                <Search size={13} strokeWidth={1.5} />
                <kbd className="text-micro" style={{ color: 'var(--text-muted)' }}>{typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl+K'}</kbd>
              </button>
            )}

            <ChispudoRefreshButton
              onClick={onRefresh}
              loading={pricesLoading}
              progress={loadStagesTotal > 0 ? Math.round((loadStagesDone / loadStagesTotal) * 100) : null}
              error={refreshError}
              lang={lang}
              // 36px = h-9, la MISMA altura que el resto de la fila (buscar,
              // el pill de IBKR, ajustes, salir). A 44 sobresalía arriba y
              // abajo y rompía la banda que forman los demás controles. El
              // área táctil de 44 la conserva el propio botón por dentro.
              size={36}
            />

            {ibkrConnected && (
              <button onClick={onIBKR} disabled={ibkrAutoSyncing}
                aria-label={ibkrAutoSyncing
                  ? (lang === 'es' ? 'Sincronizando IBKR' : 'Syncing IBKR')
                  : (lang === 'es' ? 'Sincronizar IBKR ahora' : 'Sync IBKR now')}
                title={ibkrAutoSyncing
                  ? (lang === 'es' ? 'Sincronizando IBKR…' : 'Syncing IBKR…')
                  : ibkrSyncSummary
                    ? (lang === 'es'
                        ? `IBKR conectado · ${ibkrSyncSummary.items ?? 0} posiciones · toca para sincronizar`
                        : `IBKR connected · ${ibkrSyncSummary.items ?? 0} positions · tap to sync`)
                    : (lang === 'es' ? 'Sincronizar IBKR ahora' : 'Sync IBKR now')}
                className="relative overflow-hidden px-2.5 h-9 text-xs font-medium rounded-full border transition-colors flex items-center gap-1.5 disabled:cursor-default"
                style={ibkrAutoSyncing
                  ? { color: 'var(--accent-brand-text)', borderColor: 'var(--accent-brand)', backgroundColor: 'var(--bg-subtle)' }
                  : ibkrNeedsAttention
                    // Was a hardcoded light-theme hex triplet with no dark-mode
                    // counterpart — the "needs attention" pill rendered light-theme
                    // cream/amber even in dark mode. These three vars match those
                    // exact hex values in light theme and pick up the real dark
                    // variant automatically (globals.css --alert-warn-*).
                    ? { color: 'var(--alert-warn-icon)', borderColor: 'var(--alert-warn-border)', backgroundColor: 'var(--alert-warn-bg)' }
                    : { color: 'var(--text-secondary)', borderColor: 'var(--card-border)' }
                }>
                {ibkrJustSynced && (
                  <span aria-hidden="true" className="absolute inset-0 rounded-full chispu-pill-anim"
                    style={{ backgroundColor: 'var(--accent-green)', animation: 'chispuPillFlash 700ms ease-out forwards' }} />
                )}
                <span className="font-mono relative hidden min-[400px]:inline">IBKR</span>
                {ibkrAutoSyncing ? (
                  // Same sweep language as the header refresh ring's own
                  // indeterminate state, at pill scale — not a bare browser spin.
                  <svg width="12" height="12" viewBox={RING_VIEWBOX} aria-hidden="true" className="relative">
                    {/* busy-ring-arc: con prefers-reduced-motion el barrido se hace
                        LENTO (regla global), nunca se congela: un indicador de
                        ocupado quieto se lee como pantalla trabada. */}
                    <circle cx={RING_CX} cy={RING_CY} r={RING_R} fill="none" strokeWidth="4" strokeLinecap="round"
                      className="busy-ring-arc"
                      style={{
                        stroke: 'currentColor',
                        strokeDasharray: sweepDash(),
                        transformOrigin: '16px 16px',
                        animation: 'chispuSweep 1.1s linear infinite',
                      }} />
                  </svg>
                ) : ibkrNeedsAttention ? (
                  <span className="relative">⚠</span>
                ) : (
                  <span className="relative" style={{ color: 'var(--accent-green)' }}>●</span>
                )}
              </button>
            )}

            {/* Every way of getting data IN lives behind one primary action, instead of
                spreading "Nuevo" + "Importar" across the bar (and hiding "Conectar" in
                Settings, where nobody looked for it). The language toggle moved into
                Settings — it is a preference you set once, not a per-session control. */}
            {onAddAccount && (
              <div className="relative" ref={newMenuRef}>
                <button onClick={() => setNewMenuOpen((v) => !v)}
                  aria-haspopup="menu" aria-expanded={newMenuOpen}
                  aria-label={enrichGapCount > 0
                    ? (lang === 'es' ? `Agregar, ${enrichGapCount} datos por completar` : `Add, ${enrichGapCount} details to complete`)
                    : (lang === 'es' ? 'Agregar' : 'Add')}
                  className="btn-primary text-body !rounded-full relative" data-tour="header-new">
                  {/* A 320 px el header no cabe con la etiqueta: queda el +,
                      y el aria-label ya dice "Agregar". */}
                  <Plus size={14} /> <span className="hidden min-[400px]:inline">{lang === 'es' ? 'Nuevo' : 'New'}</span>
                  <ChevronDown size={13} className={`hidden min-[400px]:block ${newMenuOpen ? 'rotate-180 transition-transform' : 'transition-transform'}`} />
                  {enrichGapCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-semibold leading-[18px] text-center"
                      style={{ backgroundColor: 'var(--alert-warn-icon)', color: 'var(--bg-canvas)' }}>
                      {enrichGapCount > 99 ? '99+' : enrichGapCount}
                    </span>
                  )}
                </button>
                {newMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setNewMenuOpen(false)} />
                    {/* max-h + scroll: el menú pasó de 5 a ~9 ítems al traer las
                        opciones de la tarjeta ACCIONES, y un teléfono bajo puede
                        no tener los 75vh que esto deja de margen. */}
                    <div role="menu"
                      className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-1.5rem)] max-h-[75vh] overflow-y-auto rounded-xl border p-1.5 z-40"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--card-border)', boxShadow: 'var(--shadow-modal)', backdropFilter: 'var(--glass-blur)' }}>
                      {actionGroups.record.length > 0 && (
                        <>
                          <MenuGroupLabel>{lang === 'es' ? 'Registrar lo que pasó' : 'Record what happened'}</MenuGroupLabel>
                          {actionGroups.record.map((it) => (
                            <MenuRow key={it.key} it={it} tour={tourFor(it.key)} onSelect={selectMenuItem} />
                          ))}
                        </>
                      )}
                      {actionGroups.data.length > 0 && (
                        <>
                          <MenuGroupLabel>{lang === 'es' ? 'Traer y revisar datos' : 'Bring in and review data'}</MenuGroupLabel>
                          {actionGroups.data.map((it) => (
                            <MenuRow key={it.key} it={it} tour={tourFor(it.key)} onSelect={selectMenuItem} />
                          ))}
                        </>
                      )}
                      {actionGroups.extra.length > 0 && (
                        <div className="mt-1 pt-1" style={{ borderTop: '1px solid var(--glass-border)' }}>
                          {actionGroups.extra.map((it) => (
                            <MenuRow key={it.key} it={it} tour={tourFor(it.key)} onSelect={selectMenuItem} />
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* FASE RC: el asistente vive en el header desde sm, nunca como
                boton flotante sobre los montos. En el telefono va en "Mas". */}
            {onChat && (
              <button onClick={onChat}
                className={`${iconBtn} hover:bg-theme-elevated hidden sm:flex`}
                style={chatOpen ? { color: '#ffffff', backgroundColor: 'var(--accent-blue)', borderColor: 'var(--accent-blue)' } : iconBtnStyle}
                aria-pressed={chatOpen}
                aria-label={lang === 'es' ? 'Asistente AI' : 'AI Assistant'}
                title={lang === 'es' ? 'Asistente AI' : 'AI Assistant'}>
                <MessageSquare size={15} />
              </button>
            )}

            <button onClick={onSettings}
              className={`${iconBtn} hover:bg-theme-elevated`}
              style={iconBtnStyle}
              data-tour="header-settings"
              aria-label={lang === 'es' ? 'Configuración' : 'Settings'}>
              <Settings size={17} strokeWidth={1.5} />
            </button>

            <button onClick={onSignOut} aria-label={lang === 'es' ? 'Cerrar sesión' : 'Log out'}
              className={`${iconBtn} hover:bg-theme-elevated`}
              style={iconBtnStyle}>
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </div>

      <style jsx>{`
        @keyframes chispuPillFlash {
          0%   { opacity: 0.55; transform: scale(0.4); }
          60%  { opacity: 0.22; transform: scale(1); }
          100% { opacity: 0;    transform: scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .chispu-pill-anim {
            animation: none !important;
          }
        }
      `}</style>
    </header>
  )
}

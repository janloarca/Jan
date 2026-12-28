'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useInstitutional } from '@/hooks/useInstitutional'
import { Home, Calculator, Plus, Menu, Upload, Download, Share2, Settings, Table, Users, Receipt, Building2, Sparkles, Zap, SlidersHorizontal, MessageSquare, Search } from 'lucide-react'

export default function MobileNav({ onAdd, addActions = null, onImport, onExport, onShare, onSettings, onSearch, onAuto, onManage, lang, friendsEnabled = true, onEnrich, enrichGapCount = 0, onChat }) {
  const [moreOpen, setMoreOpen] = useState(false)
  // FASE SE (B3): el «+» de abajo ofrece las cuatro acciones de registrar
  // (dinero, posición, venta, transferencia) en vez de ir directo al alta de
  // una posición. Salen de lib/dashboardActions.js (`record`), la MISMA lista
  // que el menú «Nuevo» del header, así las dos puertas dicen lo mismo. Sin
  // `addActions` (o con una sola) el botón hace lo de siempre: la bienvenida
  // de cero activos sigue entrando directo al recorrido guiado.
  const [addOpen, setAddOpen] = useState(false)
  const addSheet = Array.isArray(addActions) && addActions.length > 1
  const handleAdd = () => { if (addSheet) { setMoreOpen(false); setAddOpen((o) => !o) } else onAdd?.() }
  const t = (es, en) => lang === 'es' ? es : en
  const pathname = usePathname()
  const inst = useInstitutional()
  const moreActive = pathname === '/world' || pathname === '/costs'

  return (
    <>
      <div className="fixed bottom-0 left-0 right-0 z-40 sm:hidden border-t" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 4px)' }}>
        <nav aria-label={t('Navegación principal', 'Main navigation')} className="flex items-center justify-around h-14 px-1">
          <Link href="/dashboard" aria-current={pathname === '/dashboard' ? 'page' : undefined} aria-label={t('Patrimonio', 'Net Worth')} className="flex flex-1 min-w-0 flex-col items-center gap-0.5 transition-colors px-0.5 py-2.5 min-h-[44px] justify-center" style={{ color: pathname === '/dashboard' ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
            <Home size={20} strokeWidth={1.5} />
            <span className="text-micro font-medium">{t('Patrimonio', 'Net Worth')}</span>
            {pathname === '/dashboard' && <span aria-hidden="true" className="w-5 h-[2px] rounded-full mt-0.5" style={{ backgroundColor: 'var(--accent-brand)' }} />}
          </Link>
          <Link href="/finances" aria-current={pathname === '/finances' ? 'page' : undefined} aria-label={t('Flujo', 'Flow')} className="flex flex-1 min-w-0 flex-col items-center gap-0.5 transition-colors px-0.5 py-2.5 min-h-[44px] justify-center" style={{ color: pathname === '/finances' ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
            <Calculator size={20} strokeWidth={1.5} />
            <span className="text-micro font-medium">{t('Flujo', 'Flow')}</span>
            {pathname === '/finances' && <span aria-hidden="true" className="w-5 h-[2px] rounded-full mt-0.5" style={{ backgroundColor: 'var(--accent-brand)' }} />}
          </Link>
          <Link href="/spreadsheet" aria-current={pathname === '/spreadsheet' ? 'page' : undefined} aria-label={t('Hoja de Cálculo', 'Spreadsheet')} className="flex flex-1 min-w-0 flex-col items-center gap-0.5 transition-colors px-0.5 py-2.5 min-h-[44px] justify-center" style={{ color: pathname === '/spreadsheet' ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
            <Table size={20} strokeWidth={1.5} />
            <span className="text-micro font-medium">{t('Hoja', 'Sheet')}</span>
            {pathname === '/spreadsheet' && <span aria-hidden="true" className="w-5 h-[2px] rounded-full mt-0.5" style={{ backgroundColor: 'var(--accent-brand)' }} />}
          </Link>
          {friendsEnabled !== false && (
            <Link href="/friends" aria-current={pathname === '/friends' ? 'page' : undefined} aria-label={t('Amigos', 'Friends')} className="flex flex-1 min-w-0 flex-col items-center gap-0.5 transition-colors px-0.5 py-2.5 min-h-[44px] justify-center" style={{ color: pathname === '/friends' ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
            <Users size={20} strokeWidth={1.5} />
            <span className="text-micro font-medium">{t('Amigos', 'Friends')}</span>
            {pathname === '/friends' && <span aria-hidden="true" className="w-5 h-[2px] rounded-full mt-0.5" style={{ backgroundColor: 'var(--accent-brand)' }} />}
            </Link>
          )}
          <button onClick={handleAdd} aria-label={enrichGapCount > 0 ? t(`Agregar, ${enrichGapCount} datos por completar`, `Add, ${enrichGapCount} details to complete`) : t('Agregar', 'Add')} aria-expanded={addSheet ? addOpen : undefined} aria-haspopup={addSheet ? 'menu' : undefined} className="flex flex-1 min-w-0 flex-col items-center gap-0.5 transition-colors px-0.5 py-2.5 min-h-[44px] justify-center" style={{ color: 'var(--text-secondary)' }}>
            <div className="relative w-10 h-10 -mt-5 rounded-full flex items-center justify-center" style={{ backgroundColor: 'var(--text-primary)', color: 'var(--text-on-primary)', boxShadow: 'var(--shadow-elevated)' }}>
              <Plus size={20} strokeWidth={1.75} />
              {enrichGapCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-0.5 rounded-full text-[10px] font-semibold leading-4 text-center"
                  style={{ backgroundColor: 'var(--alert-warn-icon)', color: 'var(--bg-canvas)' }}>
                  {enrichGapCount > 99 ? '99+' : enrichGapCount}
                </span>
              )}
            </div>
            <span className="text-micro">{t('Agregar', 'Add')}</span>
          </button>
          <button onClick={() => { setAddOpen(false); setMoreOpen(!moreOpen) }} aria-label={t('Más opciones', 'More options')} aria-expanded={moreOpen} className="flex flex-1 min-w-0 flex-col items-center gap-0.5 transition-colors px-0.5 py-2.5 min-h-[44px] justify-center" style={{ color: moreActive ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
            <Menu size={20} strokeWidth={1.5} />
            <span className="text-micro font-medium">{t('Más', 'More')}</span>
            {moreActive && <span aria-hidden="true" className="w-5 h-[2px] rounded-full mt-0.5" style={{ backgroundColor: 'var(--accent-brand)' }} />}
          </button>
        </nav>
      </div>

      {addSheet && addOpen && (
        <div className="fixed inset-0 z-50 sm:hidden" onClick={() => setAddOpen(false)}>
          <div role="menu" aria-label={t('Registrar', 'Record')} className="absolute bottom-14 left-0 right-0 bg-theme-card border-t border-glass-border rounded-t-2xl p-4 space-y-1" style={{ backdropFilter: 'var(--glass-blur-strong)', WebkitBackdropFilter: 'var(--glass-blur-strong)', boxShadow: 'var(--shadow-modal)' }} onClick={(e) => e.stopPropagation()}>
            <p className="card-title px-4 pb-1">{t('¿Qué quieres registrar?', 'What do you want to record?')}</p>
            {addActions.map((a) => (
              <button key={a.key} role="menuitem" onClick={() => { setAddOpen(false); a.onClick() }}
                className="w-full flex items-center gap-3 px-4 py-3 min-h-[44px] text-left rounded-lg hover:bg-theme-elevated transition-colors">
                <span className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
                  <a.icon size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body" style={{ color: 'var(--text-primary)' }}>{a.label}</span>
                  {a.desc && <span className="block text-caption" style={{ color: 'var(--text-muted)' }}>{a.desc}</span>}
                </span>
                {a.badge != null && (
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-full shrink-0"
                    style={{ backgroundColor: 'var(--alert-warn-bg)', color: 'var(--alert-warn-icon)' }}>
                    {a.badge}
                  </span>
                )}
              </button>
            ))}
            {onEnrich && (
              <button role="menuitem" onClick={() => { setAddOpen(false); onEnrich() }}
                className="w-full flex items-center gap-3 px-4 py-3 min-h-[44px] text-left rounded-lg hover:bg-theme-elevated transition-colors">
                <span className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
                  <Sparkles size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body" style={{ color: 'var(--text-primary)' }}>{t('Completar información', 'Complete your data')}</span>
                  <span className="block text-caption" style={{ color: 'var(--text-muted)' }}>
                    {enrichGapCount > 0
                      ? t(`${enrichGapCount} ${enrichGapCount === 1 ? 'dato' : 'datos'} por completar`, `${enrichGapCount} ${enrichGapCount === 1 ? 'detail' : 'details'} to complete`)
                      : t('Fechas, costos y movimientos', 'Dates, costs and movements')}
                  </span>
                </span>
                {enrichGapCount > 0 && (
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-full shrink-0"
                    style={{ backgroundColor: 'var(--alert-warn-bg)', color: 'var(--alert-warn-icon)' }}>
                    {enrichGapCount}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {moreOpen && (
        <div className="fixed inset-0 z-50 sm:hidden" onClick={() => setMoreOpen(false)}>
          <div className="absolute bottom-14 left-0 right-0 bg-theme-card border-t border-glass-border rounded-t-2xl p-4 space-y-1" style={{ backdropFilter: 'var(--glass-blur-strong)', WebkitBackdropFilter: 'var(--glass-blur-strong)', boxShadow: 'var(--shadow-modal)' }} onClick={(e) => e.stopPropagation()}>
            {/* FASE SB (B4): onSearch llegaba y no se dibujaba en ningún lado, así
                que en un teléfono la búsqueda global no tenía puerta. Va primero:
                es la forma más rápida de llegar a cualquier cosa. */}
            {onSearch && (
              <button onClick={() => { setMoreOpen(false); onSearch() }}
                className="w-full flex items-center gap-3 px-4 py-3 min-h-[44px] text-left text-white rounded-lg hover:bg-theme-elevated transition-colors">
                <Search size={18} className="text-slate-400" />
                <span className="text-body">{t('Buscar', 'Search')}</span>
              </button>
            )}
            <Link href="/costs" aria-current={pathname === '/costs' ? 'page' : undefined} onClick={() => setMoreOpen(false)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left text-white rounded-lg hover:bg-theme-elevated transition-colors"
              style={{ color: pathname === '/costs' ? 'var(--accent-blue-text)' : undefined }}>
              <Receipt size={18} className="text-slate-400" />
              <span className="text-body">{t('Costos', 'Costs')}</span>
            </Link>
            <Link href="/world" aria-current={pathname === '/world' ? 'page' : undefined} onClick={() => setMoreOpen(false)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left text-white rounded-lg hover:bg-theme-elevated transition-colors"
              style={{ color: pathname === '/world' ? 'var(--accent-blue-text)' : undefined }}>
              <Building2 size={18} className="text-slate-400" />
              <span className="text-body">{t('Mundo', 'World')}</span>
            </Link>
            {inst.isAdvisor && (
              <Link href="/asesor" onClick={() => setMoreOpen(false)} className="w-full flex items-center gap-3 px-4 py-3 text-left text-white rounded-lg hover:bg-theme-elevated transition-colors">
                <Users size={18} className="text-slate-400" />
                <span className="text-body">{t('Asesor', 'Advisor')}</span>
              </Link>
            )}
            {inst.hasAdvisor && (
              <Link href="/tu-asesor" onClick={() => setMoreOpen(false)} className="w-full flex items-center gap-3 px-4 py-3 text-left text-white rounded-lg hover:bg-theme-elevated transition-colors">
                <MessageSquare size={18} className="text-slate-400" />
                <span className="text-body">{t('Tu asesor', 'Your advisor')}</span>
              </Link>
            )}
            {[
              // Completar información vive en Agregar, junto al resto de las
              // puertas de datos. Más ya no la duplica.
              onChat && { action: onChat, icon: MessageSquare, label: t('Asistente AI', 'AI Assistant') },
              { action: onImport, icon: Upload, label: t('Importar archivo', 'Import file') },
              { action: onExport, icon: Download, label: t('Exportar Excel', 'Export Excel') },
              onManage && { action: onManage, icon: SlidersHorizontal, label: t('Administrar gastos', 'Manage expenses') },
              onAuto && { action: onAuto, icon: Zap, label: t('Gastos automáticos', 'Automatic expenses') },
              { action: onShare, icon: Share2, label: t('Compartir resumen', 'Share summary') },
              { action: onSettings, icon: Settings, label: t('Configuración', 'Settings') },
            ].filter(Boolean).map((item, i) => (
              <button key={i} onClick={() => { item.action(); setMoreOpen(false) }}
                className="w-full flex items-center gap-3 px-4 py-3 text-left text-white rounded-lg hover:bg-theme-elevated transition-colors">
                <item.icon size={18} className="text-slate-400" />
                <span className="text-body flex-1">{item.label}</span>
                {item.badge && (
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-full"
                    style={{ backgroundColor: 'var(--alert-warn-bg)', color: 'var(--alert-warn-icon)' }}>
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="sm:hidden" style={{ height: 'calc(3.5rem + max(env(safe-area-inset-bottom, 0px), 4px))' }} />
    </>
  )
}

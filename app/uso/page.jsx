'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { onAuthStateChanged } from 'firebase/auth'
import { auth } from '@/lib/firebase'
import { authFetch, safeJson } from '@/lib/authFetch'
import { isoWeekId } from '@/lib/usageTime'
import { previousIsoWeekId } from '@/lib/usageAggregate'
import Logo from '@/components/ui/Logo'

function fmtMs(ms) {
  const total = Math.round((Number(ms) || 0) / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h} h ${m} min`
  if (m > 0) return `${m} min ${s} s`
  return `${s} s`
}

function labelOf(row, lang) {
  return row?.label?.[lang] || row?.id || ''
}

export default function UsageReportPage() {
  const router = useRouter()
  const [lang, setLang] = useState('es')
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [week, setWeek] = useState(() => isoWeekId())
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const t = (es, en) => (lang === 'es' ? es : en)

  useEffect(() => {
    try {
      const saved = localStorage.getItem('chispudo-lang')
      if (saved === 'en' || saved === 'es') setLang(saved)
    } catch { /* default es */ }
  }, [])

  useEffect(() => {
    if (!auth) { setAuthLoading(false); return undefined }
    return onAuthStateChanged(auth, (u) => {
      setUser(u)
      setAuthLoading(false)
      if (!u) router.push('/login')
    })
  }, [router])

  const load = useCallback(async (weekId) => {
    setLoading(true)
    setError('')
    try {
      const res = await authFetch(`/api/usage/report?week=${encodeURIComponent(weekId)}`)
      if (res.status === 403) {
        setReport(null)
        setError(t('Esta página es solo para el dueño y sus asistentes.', 'This page is only for the owner and their assistants.'))
        return
      }
      if (!res.ok) {
        setReport(null)
        setError(t('No se pudo leer el reporte.', 'Could not read the report.'))
        return
      }
      setReport(await safeJson(res))
    } catch {
      setReport(null)
      setError(t('No se pudo leer el reporte.', 'Could not read the report.'))
    } finally {
      setLoading(false)
    }
  }, [lang])

  useEffect(() => {
    if (user) load(week)
  }, [user, week, load])

  const download = () => {
    if (!report) return
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `chispu-uso-${report.week}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (authLoading || !user) {
    return (
      <div className="min-h-screen bg-theme-base flex items-center justify-center text-sm" style={{ color: 'var(--text-muted)' }}>
        {t('Cargando…', 'Loading…')}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-theme-base py-10 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <Logo size={22} />
            <h1 className="text-xl font-bold mt-3" style={{ color: 'var(--text-primary)' }}>
              {t('Uso semanal', 'Weekly usage')}
            </h1>
            <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
              {t('Tiempo activo visible, aperturas e interacciones. Sin montos ni datos personales.',
                 'Active visible time, opens and interactions. No amounts or personal data.')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setWeek(previousIsoWeekId(week) || week)}
              className="px-3 py-2 text-xs rounded-lg border" style={{ borderColor: 'var(--card-border)', color: 'var(--text-secondary)' }}>
              {t('Semana anterior', 'Previous week')}
            </button>
            <span className="text-sm font-mono" style={{ color: 'var(--text-primary)' }}>{week}</span>
            <button type="button" onClick={() => setWeek(isoWeekId())}
              className="px-3 py-2 text-xs rounded-lg border" style={{ borderColor: 'var(--card-border)', color: 'var(--text-secondary)' }}>
              {t('Esta semana', 'This week')}
            </button>
          </div>
        </div>

        {error && (
          <div className="card p-4 text-sm" style={{ color: 'var(--text-negative)' }}>{error}</div>
        )}

        {loading && !report && (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{t('Leyendo…', 'Reading…')}</p>
        )}

        {report && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="card p-4">
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('Personas', 'People')}</div>
                <div className="text-2xl font-bold font-mono" style={{ color: 'var(--text-primary)' }}>{report.uniqueUsers}</div>
              </div>
              <div className="card p-4">
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('Funciones con uso', 'Features used')}</div>
                <div className="text-2xl font-bold font-mono" style={{ color: 'var(--text-primary)' }}>{report.features.length}</div>
              </div>
              <div className="card p-4 col-span-2 sm:col-span-1">
                <button type="button" onClick={download}
                  className="w-full h-full px-3 py-2 text-sm rounded-lg"
                  style={{ backgroundColor: 'var(--accent-blue)', color: '#fff' }}>
                  {t('Descargar JSON', 'Download JSON')}
                </button>
              </div>
            </div>

            {report.friends && (
              <section className="card p-4 space-y-3">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{t('Amigos: retorno y tiempo por función', 'Friends: return and time by feature')}</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('Personas', 'People')}</div>
                    <div className="text-lg font-bold font-mono">{report.friends.users}</div>
                  </div>
                  <div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('Volvieron', 'Returned')}</div>
                    <div className="text-lg font-bold font-mono">{report.friends.returningUsers}</div>
                  </div>
                  <div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('Tasa de retorno', 'Return rate')}</div>
                    <div className="text-lg font-bold font-mono">{Math.round((report.friends.returnRate || 0) * 1000) / 10}%</div>
                  </div>
                  <div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{t('Tiempo activo', 'Active time')}</div>
                    <div className="text-lg font-bold font-mono">{fmtMs(report.friends.activeMs)}</div>
                  </div>
                </div>
                {(report.friends.features || []).length === 0 ? (
                  <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{t('Todavía no hay uso de Amigos esta semana.', 'No Friends usage yet this week.')}</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr style={{ color: 'var(--text-muted)' }}>
                        <th className="text-left font-medium pb-2">{t('Función', 'Feature')}</th>
                        <th className="text-right font-medium pb-2">{t('Tiempo', 'Time')}</th>
                        <th className="text-right font-medium pb-2">{t('Personas', 'Users')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.friends.features.map((row) => (
                        <tr key={row.id} className="border-t" style={{ borderColor: 'var(--card-border)' }}>
                          <td className="py-2" style={{ color: 'var(--text-primary)' }}>{labelOf(row, lang)}</td>
                          <td className="py-2 text-right font-mono">{fmtMs(row.ms)}</td>
                          <td className="py-2 text-right font-mono">{row.users}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            )}

            <section className="card p-4 overflow-x-auto">
              <h2 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>{t('Por producto', 'By product')}</h2>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ color: 'var(--text-muted)' }}>
                    <th className="text-left font-medium pb-2">{t('Producto', 'Product')}</th>
                    <th className="text-right font-medium pb-2">{t('Tiempo', 'Time')}</th>
                    <th className="text-right font-medium pb-2">{t('Personas', 'Users')}</th>
                    <th className="text-right font-medium pb-2">{t('Aperturas', 'Opens')}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.products.map((row) => (
                    <tr key={row.id} className="border-t" style={{ borderColor: 'var(--card-border)' }}>
                      <td className="py-2" style={{ color: 'var(--text-primary)' }}>{labelOf(row, lang)}</td>
                      <td className="py-2 text-right font-mono">{fmtMs(row.ms)}</td>
                      <td className="py-2 text-right font-mono">{row.users}</td>
                      <td className="py-2 text-right font-mono">{row.opens}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="card p-4 overflow-x-auto">
              <h2 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>{t('Por función', 'By feature')}</h2>
              {report.features.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{t('Todavía no hay datos esta semana.', 'No data yet this week.')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ color: 'var(--text-muted)' }}>
                      <th className="text-left font-medium pb-2">{t('Función', 'Feature')}</th>
                      <th className="text-right font-medium pb-2">{t('Tiempo', 'Time')}</th>
                      <th className="text-right font-medium pb-2">{t('Personas', 'Users')}</th>
                      <th className="text-right font-medium pb-2">{t('Aperturas', 'Opens')}</th>
                      <th className="text-right font-medium pb-2">{t('Toques', 'Taps')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.features.map((row) => (
                      <tr key={row.id} className="border-t" style={{ borderColor: 'var(--card-border)' }}>
                        <td className="py-2" style={{ color: 'var(--text-primary)' }}>{labelOf(row, lang)}</td>
                        <td className="py-2 text-right font-mono">{fmtMs(row.ms)}</td>
                        <td className="py-2 text-right font-mono">{row.users}</td>
                        <td className="py-2 text-right font-mono">{row.opens}</td>
                        <td className="py-2 text-right font-mono">{row.interactions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  )
}

'use client'

import { captureInstitutionalFlag } from '@/hooks/useInstitutional'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import Logo from '@/components/ui/Logo'
import ChispudoLoader from '@/components/ui/ChispudoLoader'

// Landing corta aprobada: paleta fija (travertino / lino / nogal / latón),
// bilingüe, sin tokens de tema. El visitante deslogueado no puede cambiar el
// tema, así que esta página no lee las variables de la app.
const C = {
  ink: '#2C221E',
  body: '#5C646B',
  line: '#D6D3CD',
  page: '#EFECE6',
  linen: '#FAF8F5',
  brass: '#B08D57',
  band: '#E7E2D9',
  realestate: '#2D6A4F',
  cash: '#C9C3B8',
}

const COPY = {
  en: {
    login: 'Log in',
    start: 'Get started',
    headline: ['Your whole net worth.', 'Not just stocks.'],
    lede: 'Stocks, crypto, real estate, debt and cash, in any currency.',
    create: 'Create your portfolio',
    setup: 'About two minutes to set up.',
    netWorth: 'Net worth',
    year: '+12.4% this year',
    stocks: 'Stocks',
    bonds: 'Bonds',
    realEstate: 'Real estate',
    cash: 'Cash',
    example: 'Example numbers, not a real account.',
    modes: [
      ['01', 'Wealth', 'What you own, and how it is doing.'],
      ['02', 'Flow', 'Income, spending and your savings rate.'],
      ['03', 'Sheet', 'Every month and every account, in one grid.'],
      ['04', 'Friends', 'Compare returns. Never amounts.'],
    ],
    trust: 'Private by default. Only you can read your data, and we never ask for your bank password.',
    terms: 'Terms',
    privacy: 'Privacy',
  },
  es: {
    login: 'Iniciar sesión',
    start: 'Empezar',
    headline: ['Todo tu patrimonio.', 'No solo acciones.'],
    lede: 'Acciones, cripto, bienes raíces, deudas y efectivo, en cualquier moneda.',
    create: 'Crear mi portafolio',
    setup: 'Se configura en unos dos minutos.',
    netWorth: 'Patrimonio neto',
    year: '+12.4% este año',
    stocks: 'Acciones',
    bonds: 'Bonos',
    realEstate: 'Bienes raíces',
    cash: 'Efectivo',
    example: 'Cifras de ejemplo, no de una cuenta real.',
    modes: [
      ['01', 'Patrimonio', 'Qué tienes y cómo va.'],
      ['02', 'Flujo', 'Ingresos, gastos y tu tasa de ahorro.'],
      ['03', 'Hoja', 'Cada mes y cada cuenta, en una sola tabla.'],
      ['04', 'Amigos', 'Compara rendimientos. Nunca montos.'],
    ],
    trust: 'Privado por defecto. Solo tú puedes leer tus datos, y nunca pedimos la contraseña de tu banco.',
    terms: 'Términos',
    privacy: 'Privacidad',
  },
}

function persistLang(next) {
  try { localStorage.setItem('chispudo-lang', next) } catch { /* sin storage */ }
  try { document.documentElement.setAttribute('lang', next) } catch { /* SSR */ }
}

export default function Home() {
  const router = useRouter()
  const [checking, setChecking] = useState(true)
  // Default inglés: es el idioma de la landing pública. Una preferencia ya
  // guardada manda, y al elegir idioma se escribe chispudo-lang para que el
  // login abra en el mismo idioma.
  const [lang, setLang] = useState(() => (
    typeof window !== 'undefined' && localStorage.getItem('chispudo-lang') === 'es' ? 'es' : 'en'
  ))
  const t = COPY[lang] || COPY.en

  useEffect(() => {
    persistLang(lang)
  }, [lang])

  useEffect(() => {
    let cancelled = false
    let unsub = null
    import('@/lib/firebase').then(({ auth }) => {
      if (!auth) { if (!cancelled) setChecking(false); return }
      return import('firebase/auth').then(({ onAuthStateChanged }) => {
        if (cancelled) return
        unsub = onAuthStateChanged(auth, (user) => {
          if (cancelled) return
          if (user) router.push(captureInstitutionalFlag() ? '/dashboard?institucional=1' : '/dashboard')
          else setChecking(false)
        })
      })
    }).catch(() => {
      if (!cancelled) setChecking(false)
    })
    return () => { cancelled = true; if (unsub) unsub() }
  }, [router])

  const go = () => {
    persistLang(lang)
    router.push('/login')
  }

  const chooseLang = (next) => {
    setLang(next)
    persistLang(next)
  }

  if (checking) {
    return <ChispudoLoader mode="fullscreen" state="initial-loading" lang={lang} />
  }

  return (
    <div className="landing-corta" style={{ backgroundColor: C.page, color: C.body }}>
      <style>{`
        .landing-corta { min-height: 100vh; font-family: Inter, system-ui, sans-serif; overflow-x: hidden; }
        .landing-corta .hero > * { min-width: 0; }
        .landing-corta .card { max-width: 100%; }
        .landing-corta .wrap { max-width: 1152px; margin: 0 auto; padding: 0 32px; }
        .landing-corta header { border-bottom: 1px solid ${C.line}; }
        .landing-corta .nav { height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .landing-corta .nav-right { display: flex; align-items: center; gap: 10px; }
        .landing-corta .lang { display: flex; border: 1px solid ${C.line}; border-radius: 999px; overflow: hidden; margin-right: 6px; }
        .landing-corta .lang button { border: 0; background: transparent; padding: 6px 10px; min-height: 32px; font: 600 12px Inter, sans-serif; letter-spacing: .04em; color: ${C.body}; cursor: pointer; }
        .landing-corta .lang button.on { background: ${C.ink}; color: #FAF8F5; }
        .landing-corta .btn { border: 0; border-radius: 10px; font: 600 14px Inter, sans-serif; padding: 10px 16px; cursor: pointer; white-space: nowrap; }
        .landing-corta .btn-ghost { background: transparent; color: ${C.body}; font-weight: 500; }
        .landing-corta .btn-dark { background: ${C.ink}; color: #FAF8F5; }
        .landing-corta .btn-lg { padding: 14px 22px; font-size: 15px; border-radius: 12px; }
        .landing-corta .hero { display: grid; grid-template-columns: 1.05fr .95fr; gap: 56px; align-items: center; padding-top: 72px; padding-bottom: 64px; }
        .landing-corta h1 { font-family: 'Plus Jakarta Sans', Inter, sans-serif; color: ${C.ink}; font-weight: 700; letter-spacing: -0.03em; font-size: clamp(2.25rem, 4.3vw, 3.5rem); line-height: 1.04; margin: 0 0 20px; }
        .landing-corta .lede { font-size: 19px; line-height: 1.5; margin: 0 0 28px; max-width: 30em; }
        .landing-corta .cta-row { display: flex; align-items: center; gap: 16px; }
        .landing-corta .note { font-size: 13px; color: ${C.body}; }
        .landing-corta .card { background: ${C.linen}; border: 1px solid ${C.line}; border-radius: 18px; padding: 22px 22px 16px; box-shadow: 0 18px 40px -28px rgba(44,34,30,.45); }
        .landing-corta .card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
        .landing-corta .k { font-size: 13px; color: ${C.body}; }
        .landing-corta .amt { font-family: 'IBM Plex Mono', ui-monospace, monospace; color: ${C.ink}; font-size: 34px; font-weight: 500; margin-top: 4px; letter-spacing: -0.02em; }
        .landing-corta .pill { background: rgba(45,106,79,.10); color: #2D6A4F; font-size: 12px; font-weight: 600; padding: 4px 8px; border-radius: 999px; white-space: nowrap; }
        .landing-corta .chart { width: 100%; height: 120px; margin-top: 8px; display: block; }
        .landing-corta .bar { display: flex; height: 8px; border-radius: 99px; overflow: hidden; margin-top: 6px; }
        .landing-corta .legend { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 10px; font-size: 12px; }
        .landing-corta .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 99px; margin-right: 6px; }
        .landing-corta .ex { margin: 12px 0 0; padding-top: 10px; border-top: 1px solid ${C.line}; font-size: 11px; color: ${C.body}; }
        .landing-corta .modes { border-top: 1px solid ${C.line}; border-bottom: 1px solid ${C.line}; background: rgba(250,248,245,.45); }
        .landing-corta .modes-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 28px; padding-top: 36px; padding-bottom: 36px; }
        .landing-corta .mode .n { font-family: 'IBM Plex Mono', ui-monospace, monospace; font-size: 12px; color: ${C.brass}; letter-spacing: .08em; }
        .landing-corta .mode h2 { font-family: 'Plus Jakarta Sans', Inter, sans-serif; font-size: 18px; color: ${C.ink}; margin: 8px 0 6px; letter-spacing: -0.02em; }
        .landing-corta .mode p { margin: 0; font-size: 14px; line-height: 1.45; }
        .landing-corta .trust { padding-top: 30px; padding-bottom: 34px; text-align: center; font-size: 15px; color: ${C.ink}; margin-top: 0; margin-bottom: 0; }
        .landing-corta footer { border-top: 1px solid ${C.line}; }
        .landing-corta .foot { display: flex; justify-content: space-between; gap: 16px; padding-top: 22px; padding-bottom: 22px; font-size: 13px; }
        .landing-corta .foot a { color: ${C.body}; text-decoration: none; margin-left: 16px; }
        @media (max-width: 860px) {
          .landing-corta .hero { grid-template-columns: 1fr; gap: 28px; padding-top: 40px; padding-bottom: 36px; }
        }
        @media (max-width: 720px) {
          .landing-corta .wrap { padding-left: 24px; padding-right: 24px; }
          .landing-corta .nav { height: 60px; }
          .landing-corta .nav-right { gap: 6px; }
          .landing-corta .getstarted { display: none; }
          .landing-corta .lang { margin-right: 0; }
          .landing-corta h1 { font-size: 40px; }
          .landing-corta .lede { font-size: 17px; margin-bottom: 22px; }
          .landing-corta .cta-row { flex-direction: column; align-items: stretch; gap: 10px; }
          .landing-corta .btn-lg { width: 100%; }
          .landing-corta .modes-grid { grid-template-columns: 1fr 1fr; gap: 22px 16px; padding-top: 28px; padding-bottom: 28px; }
          .landing-corta .amt { font-size: 28px; }
          .landing-corta .foot { flex-direction: column; align-items: center; text-align: center; }
          .landing-corta .foot a { margin: 0 8px; }
        }
        @media (max-width: 380px) {
          .landing-corta .wrap { padding-left: 24px; padding-right: 24px; }
          .landing-corta h1 { font-size: 36px; }
        }
      `}</style>

      <header>
        <div className="wrap nav">
          <Logo size={28} tone="ink" />
          <div className="nav-right">
            <div className="lang" role="group" aria-label={lang === 'es' ? 'Idioma' : 'Language'}>
              <button type="button" className={lang === 'en' ? 'on' : ''} aria-pressed={lang === 'en'} onClick={() => chooseLang('en')}>EN</button>
              <button type="button" className={lang === 'es' ? 'on' : ''} aria-pressed={lang === 'es'} onClick={() => chooseLang('es')}>ES</button>
            </div>
            <button type="button" className="btn btn-ghost" onClick={go}>{t.login}</button>
            <button type="button" className="btn btn-dark getstarted" onClick={go}>{t.start}</button>
          </div>
        </div>
      </header>

      <main>
        <section className="wrap hero">
          <div>
            <h1>{t.headline[0]}<br />{t.headline[1]}</h1>
            <p className="lede">{t.lede}</p>
            <div className="cta-row">
              <button type="button" className="btn btn-dark btn-lg" onClick={go}>{t.create}</button>
              <span className="note">{t.setup}</span>
            </div>
          </div>

          <div className="card" aria-hidden="true">
            <div className="card-top">
              <div>
                <div className="k">{t.netWorth}</div>
                <div className="amt">$248,000.00</div>
              </div>
              <span className="pill">{t.year}</span>
            </div>
            <svg className="chart" viewBox="0 0 420 120" preserveAspectRatio="none">
              <path d="M0 92 C 40 88, 70 80, 100 82 S 160 70, 190 66 S 250 58, 280 50 S 340 42, 370 30 S 400 22, 420 16" fill="none" stroke={C.ink} strokeWidth="2.2" />
              <path d="M0 92 C 40 88, 70 80, 100 82 S 160 70, 190 66 S 250 58, 280 50 S 340 42, 370 30 S 400 22, 420 16 L 420 120 L 0 120 Z" fill="rgba(176,141,87,.12)" />
            </svg>
            <div className="bar">
              <div style={{ width: '46%', background: C.ink }} />
              <div style={{ width: '24%', background: C.brass }} />
              <div style={{ width: '18%', background: C.realestate }} />
              <div style={{ width: '12%', background: C.cash }} />
            </div>
            <div className="legend">
              <span><i style={{ background: C.ink }} />{t.stocks}</span>
              <span><i style={{ background: C.brass }} />{t.bonds}</span>
              <span><i style={{ background: C.realestate }} />{t.realEstate}</span>
              <span><i style={{ background: C.cash }} />{t.cash}</span>
            </div>
            <p className="ex">{t.example}</p>
          </div>
        </section>

        <section className="modes">
          <div className="wrap modes-grid">
            {t.modes.map(([n, title, line]) => (
              <div className="mode" key={n}>
                <div className="n">{n}</div>
                <h2>{title}</h2>
                <p>{line}</p>
              </div>
            ))}
          </div>
        </section>

        <p className="wrap trust">{t.trust}</p>
      </main>

      <footer>
        <div className="wrap foot">
          <span>Chispu · chispu.xyz</span>
          <span>
            <a href="/terms">{t.terms}</a>
            <a href="/privacy">{t.privacy}</a>
          </span>
        </div>
      </footer>
    </div>
  )
}

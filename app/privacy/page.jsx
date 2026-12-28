'use client'

import { useEffect, useState } from 'react'
import Logo from '@/components/ui/Logo'

function Section({ title, children }) {
  return (
    <section className="mb-8">
      <h2 className="text-lg font-semibold text-white mb-3">{title}</h2>
      <div className="space-y-3 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {children}
      </div>
    </section>
  )
}

const COPY = {
  en: {
    title: 'Privacy Policy',
    updated: 'Last updated: December 28, 2026',
    back: '← Back',
    s1: '1. What we collect',
    s1items: [
      'Account data: email and password (or your Google account, if you sign in that way).',
      'Financial data you enter or import: assets, transactions, valuations, goals.',
      'Broker credentials, encrypted (AES-256-GCM), if you connect an API integration.',
      'Files you upload to import (CSV, Excel, PDF statements).',
      'Basic technical data (language, base currency, time zone) so the app works correctly.',
      'Product usage: which screens and sections you have open, how long they stay visible and active, and how many times you open or tap them. On Friends this includes the personal card, groups, member details, the period selector, the global ranking, invitations, and whether Friends is turned off. Weekly totals can also show how many Friends users came back from the previous week. This measurement never includes amounts, returns, symbols, account names, asset names, transaction details, file contents, chat messages, invitation codes, your name, or your email.',
    ],
    s1note: 'We never ask for or store your card number or your direct banking login credentials.',
    s2: '2. What we use it for',
    s2p: 'To calculate and show you the value and performance of your portfolio, sync with the brokers you connect, convert statements with AI when you ask us to, and send you the notifications you turn on (maturities, dividends, reminders, periodic summaries). Usage measurements are used only to see which parts of Chispu people actually spend time in, including which Friends features hold attention and how often existing Friends users return, so the product can be improved. We never sell your financial data.',
    s3: '3. Who we share it with',
    s3p: 'We use the following providers to operate the platform (data subprocessors):',
    s3items: [
      ['Firebase / Google Cloud', 'authentication and database (Firestore), including the aggregated usage measurements.'],
      ['Anthropic (Claude)', 'only if you upload a PDF to convert. The file is sent to their API to extract the data, with your confirmation before anything is saved.'],
      ['Public data sources', 'real-time market prices (stocks, crypto, exchange rates).'],
      ['Exchange rate providers', 'to convert between currencies.'],
      ['Vercel', 'application hosting.'],
      ['Email provider', 'to deliver the notification emails you turn on. Your address is used only to send them.'],
    ],
    s3brokers: 'With brokers (for example Interactive Brokers) there is only a READ connection, and only when you provide your token. We never share your credentials with anyone else.',
    s3friends: 'If you turn on the Friends feature, the only things shared with other members of your group are a pseudonym, your return as a percentage, and the symbols of your most active assets. Never money amounts, and never the detail of your portfolio.',
    s3usage: 'Weekly usage reports are visible only to the owner of Chispu and assistants the owner authorizes. Those reports are totals (time, number of people, opens). They do not list who used each screen.',
    s4: '4. Security',
    s4p: 'Broker credentials are encrypted with AES-256-GCM before being stored. Access to your data in the database is restricted by rules that deny everything by default except your own account. Cross-user data (such as Friends) is only read through server routes with identity verification, never directly from another user\'s browser. Usage totals are written by the server; browsers cannot read another person\'s measurements.',
    s5: '5. Cookies and local storage',
    s5p: 'We do not use advertising or tracking cookies of our own. Chispu stores data in your browser (local storage and a session cookie) to keep you signed in and to remember your preferences, such as theme, language, base currency, and whether you turned usage measurement off. The AdSense unit in the footer is served by Google and may set its own cookies, subject to Google\'s policies.',
    s6: '6. How long we keep your data',
    s6p: 'For as long as your account exists. If you delete your account or use "Delete everything" in Settings, we remove your assets, transactions, history, broker connections and your Friends profile. Usage measurements are stored as weekly totals. They stay only as long as needed for those weekly reviews.',
    s7: '7. Your rights',
    s7p: 'You can access, correct or delete your data yourself from inside the app at any time, without asking us. You can turn usage measurement off in Settings → General. If you would rather we do it, or you have any question about your data, write to us at',
    s8: '8. Minors',
    s8p: 'Chispu is not directed at people under 18 and we do not knowingly collect their data.',
    s9: '9. Changes to this policy',
    s9p: 'If we make significant changes we will let you know inside the app. The date at the top shows the last update.',
    s10: '10. Contact',
    terms: 'See also our',
    termsLink: 'Terms of Service',
  },
  es: {
    title: 'Política de privacidad',
    updated: 'Última actualización: 28 de diciembre de 2026',
    back: '← Volver',
    s1: '1. Qué recolectamos',
    s1items: [
      'Datos de cuenta: correo y contraseña (o tu cuenta de Google, si entras así).',
      'Datos financieros que ingresas o importas: activos, movimientos, valuaciones, metas.',
      'Credenciales de broker, cifradas (AES-256-GCM), si conectas una integración por API.',
      'Archivos que subes para importar (CSV, Excel, estados de cuenta en PDF).',
      'Datos técnicos básicos (idioma, moneda base, zona horaria) para que la app funcione bien.',
      'Uso del producto: qué pantallas y secciones tienes abiertas, cuánto tiempo permanecen visibles y activas, y cuántas veces las abres o las tocas. En Amigos eso incluye la tarjeta personal, los grupos, el detalle de un miembro, el selector de periodo, el ranking global, las invitaciones y si Amigos está apagado. Los totales semanales también pueden mostrar cuántas personas de Amigos volvieron respecto de la semana anterior. Esta medición nunca incluye montos, retornos, símbolos, nombres de cuentas, nombres de activos, detalle de movimientos, contenido de archivos, mensajes del chat, códigos de invitación, tu nombre ni tu correo.',
    ],
    s1note: 'Nunca pedimos ni guardamos el número de tu tarjeta ni las claves de tu banco.',
    s2: '2. Para qué lo usamos',
    s2p: 'Para calcular y mostrarte el valor y el rendimiento de tu portafolio, sincronizar con los brokers que conectas, convertir estados de cuenta con IA cuando nos lo pides, y enviarte los avisos que actives (vencimientos, dividendos, recordatorios, resúmenes periódicos). Las mediciones de uso sirven solo para ver en qué partes de Chispu la gente pasa tiempo, incluidas las funciones de Amigos y cuántas personas que ya usaban Amigos vuelven, y así mejorar el producto. Nunca vendemos tus datos financieros.',
    s3: '3. Con quién lo compartimos',
    s3p: 'Usamos estos proveedores para operar la plataforma (encargados del tratamiento):',
    s3items: [
      ['Firebase / Google Cloud', 'autenticación y base de datos (Firestore), incluidas las mediciones de uso agregadas.'],
      ['Anthropic (Claude)', 'solo si subes un PDF para convertirlo. El archivo se envía a su API para extraer los datos, con tu confirmación antes de guardar nada.'],
      ['Fuentes de datos públicas', 'precios de mercado en tiempo real (acciones, cripto, tipos de cambio).'],
      ['Proveedores de tipo de cambio', 'para convertir entre monedas.'],
      ['Vercel', 'hospedaje de la aplicación.'],
      ['Proveedor de correo', 'para entregar los avisos que actives. Tu dirección se usa solo para enviarlos.'],
    ],
    s3brokers: 'Con los brokers (por ejemplo Interactive Brokers) solo hay conexión de LECTURA, y solo cuando tú das el token. Nunca compartimos tus credenciales con nadie más.',
    s3friends: 'Si activas Amigos, lo único que se comparte con los demás miembros de tu grupo es un seudónimo, tu retorno en porcentaje y los símbolos de tus activos más activos. Nunca montos, y nunca el detalle de tu portafolio.',
    s3usage: 'Los reportes semanales de uso solo los ven el dueño de Chispu y los asistentes que el dueño autorice. Esos reportes son totales (tiempo, cantidad de personas, aperturas). No listan quién usó cada pantalla.',
    s4: '4. Seguridad',
    s4p: 'Las credenciales de broker se cifran con AES-256-GCM antes de guardarse. El acceso a tus datos en la base está restringido por reglas que niegan todo por defecto, salvo tu propia cuenta. Los datos entre usuarios (como Amigos) solo se leen por rutas de servidor con verificación de identidad, nunca directo desde el navegador de otra persona. Los totales de uso los escribe el servidor; el navegador no puede leer las mediciones de otra persona.',
    s5: '5. Cookies y almacenamiento local',
    s5p: 'No usamos cookies propias de publicidad ni de rastreo. Chispu guarda datos en tu navegador (almacenamiento local y una cookie de sesión) para mantenerte dentro y recordar preferencias como tema, idioma, moneda base, y si apagaste la medición de uso. El bloque de AdSense del pie lo sirve Google y puede poner sus propias cookies, según las políticas de Google.',
    s6: '6. Cuánto tiempo guardamos tus datos',
    s6p: 'Mientras exista tu cuenta. Si borras tu cuenta o usas "Eliminar todo" en Ajustes, quitamos tus activos, movimientos, historial, conexiones de broker y tu perfil de Amigos. Las mediciones de uso se guardan como totales semanales. Se conservan solo el tiempo necesario para esas revisiones semanales.',
    s7: '7. Tus derechos',
    s7p: 'Puedes acceder, corregir o borrar tus datos tú mismo desde la app, en cualquier momento, sin pedírnoslo. Puedes apagar la medición de uso en Ajustes → General. Si prefieres que lo hagamos nosotros, o tienes cualquier pregunta sobre tus datos, escríbenos a',
    s8: '8. Menores',
    s8p: 'Chispu no está dirigida a menores de 18 años y no recolectamos sus datos a sabiendas.',
    s9: '9. Cambios a esta política',
    s9p: 'Si hacemos cambios importantes te avisaremos dentro de la app. La fecha de arriba muestra la última actualización.',
    s10: '10. Contacto',
    terms: 'Ver también nuestros',
    termsLink: 'Términos de servicio',
  },
}

export default function PrivacyPage() {
  const [lang, setLang] = useState('en')

  useEffect(() => {
    try {
      const saved = localStorage.getItem('chispudo-lang')
      if (saved === 'en' || saved === 'es') setLang(saved)
    } catch { /* default inglés, igual que el resto del embudo público */ }
  }, [])

  const c = COPY[lang] || COPY.es

  return (
    <div className="min-h-screen bg-theme-base py-12 px-6">
      <div className="max-w-2xl mx-auto">
        <div className="mb-10">
          <a href="/login" className="inline-flex items-center gap-2 mb-6 text-sm" style={{ color: 'var(--accent-blue-text)' }}>
            {c.back}
          </a>
          <div className="flex items-center justify-between gap-3 mb-2">
            <Logo size={22} />
            <div className="flex gap-1">
              {['es', 'en'].map((key) => (
                <button key={key} type="button" onClick={() => setLang(key)}
                  className="px-2 py-1 text-xs rounded-md border"
                  style={lang === key
                    ? { color: 'var(--accent-blue-text)', borderColor: 'var(--accent-blue)' }
                    : { color: 'var(--text-muted)', borderColor: 'var(--card-border)' }}>
                  {key === 'es' ? 'Español' : 'English'}
                </button>
              ))}
            </div>
          </div>
          <h1 className="text-xl font-bold text-white">{c.title}</h1>
          <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary, var(--text-secondary))' }}>
            {c.updated}
          </p>
        </div>

        <Section title={c.s1}>
          <ul className="list-disc pl-5 space-y-1.5">
            {c.s1items.map((item) => <li key={item}>{item}</li>)}
          </ul>
          <p>{c.s1note}</p>
        </Section>

        <Section title={c.s2}>
          <p>{c.s2p}</p>
        </Section>

        <Section title={c.s3}>
          <p>{c.s3p}</p>
          <ul className="list-disc pl-5 space-y-1.5">
            {c.s3items.map(([name, desc]) => (
              <li key={name}><span className="text-white">{name}</span>: {desc}</li>
            ))}
          </ul>
          <p>{c.s3brokers}</p>
          <p>{c.s3friends}</p>
          <p>{c.s3usage}</p>
        </Section>

        <Section title={c.s4}><p>{c.s4p}</p></Section>
        <Section title={c.s5}><p>{c.s5p}</p></Section>
        <Section title={c.s6}><p>{c.s6p}</p></Section>
        <Section title={c.s7}>
          <p>
            {c.s7p}{' '}
            <a href="mailto:jan@chispu.xyz" style={{ color: 'var(--accent-blue-text)' }}>jan@chispu.xyz</a>.
          </p>
        </Section>
        <Section title={c.s8}><p>{c.s8p}</p></Section>
        <Section title={c.s9}><p>{c.s9p}</p></Section>
        <Section title={c.s10}>
          <p>
            <a href="mailto:jan@chispu.xyz" style={{ color: 'var(--accent-blue-text)' }}>jan@chispu.xyz</a>
          </p>
        </Section>

        <p className="text-xs pt-6 border-t border-glass-border" style={{ color: 'var(--text-tertiary, var(--text-secondary))' }}>
          {c.terms} <a href="/terms" style={{ color: 'var(--accent-blue-text)' }}>{c.termsLink}</a>.
        </p>
      </div>
    </div>
  )
}

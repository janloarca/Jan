#!/usr/bin/env node
// Reporte semanal de uso interno. Habla con el endpoint de administración;
// no lee Firestore desde esta máquina y no imprime datos financieros
// (el almacén no los tiene).
//
//   USAGE_REPORT_URL=https://chispu.xyz USAGE_REPORT_SECRET=... \
//     node scripts/usage-weekly-report.mjs
//   USAGE_REPORT_URL=http://localhost:3000 CRON_SECRET=... \
//     node scripts/usage-weekly-report.mjs --week 2026-12-21 --product flow --json

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`)
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1]
  return fallback
}

const base = process.env.USAGE_REPORT_URL
const secret = process.env.USAGE_REPORT_SECRET || process.env.CRON_SECRET
if (!base || !secret) {
  console.error('Need USAGE_REPORT_URL and USAGE_REPORT_SECRET (or CRON_SECRET).')
  process.exit(1)
}

const url = new URL('/api/admin/usage-report', base)
const week = arg('week')
if (week) url.searchParams.set('week', week)
url.searchParams.set('product', arg('product', 'flow'))
if (!process.argv.includes('--json')) url.searchParams.set('format', 'text')

const res = await fetch(url, { headers: { Authorization: `Bearer ${secret}` } })
const text = await res.text()
if (!res.ok) {
  console.error(text)
  process.exit(1)
}
process.stdout.write(text.endsWith('\n') ? text : `${text}\n`)

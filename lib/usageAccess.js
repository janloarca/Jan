// Quién puede leer el reporte semanal. El dueño entra por el correo ya
// publicado en la política de privacidad. Los asistentes se agregan con
// USAGE_REPORT_EMAILS (lista separada por comas) o USAGE_REPORT_UIDS,
// sin abrir el reporte a cualquier cuenta firmada.

export const DEFAULT_USAGE_REPORT_EMAILS = ['jan@chispu.xyz']

function splitList(value) {
  return String(value || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
}

export function usageReportAllowlist(env = process.env) {
  const emails = new Set([
    ...DEFAULT_USAGE_REPORT_EMAILS.map((e) => e.toLowerCase()),
    ...splitList(env.USAGE_REPORT_EMAILS),
  ])
  const uids = new Set(splitList(env.USAGE_REPORT_UIDS))
  return { emails, uids }
}

export function canReadUsageReport({ email, uid } = {}, env = process.env) {
  const { emails, uids } = usageReportAllowlist(env)
  if (uid && uids.has(String(uid).toLowerCase())) return true
  if (email && emails.has(String(email).trim().toLowerCase())) return true
  return false
}

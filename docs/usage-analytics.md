# Analítica de uso interno

Chispu mide uso **dentro** de la app y lo guarda en el Firebase que ya existe.
No hay un servicio externo. Hoy solo **Flujo** está instrumentado. El motor
(`lib/usageAnalytics/`) es compartido: Patrimonio, Hoja, Amigos y Mundo pueden
enchufarse después sin cambiar el almacén ni el reporte.

## Qué se guarda

Un documento por usuario, día (America/Guatemala) y producto:

`users/{uid}/usageDays/{YYYY-MM-DD}_{product}`

Campos: `uid`, `day`, `product`, `sections` (segundos), `actions` (conteos),
`devices` (`phone` / `desktop`, segundos), `sectionDevices`, `updatedAt`.

El identificador es el uid interno de Firebase Auth. **Nunca** se guardan
montos, comercios, descripciones, saldos ni ningún otro dato financiero.

## Cómo se mide el tiempo

- Solo cuenta una sección **visible** (no plegada, no fuera de pantalla).
- Pausa a los **60 s** sin interacción, y cuando la pestaña está oculta.
- Un segundo se atribuye a **una** sola sección (la del modal abierto, si hay
  uno; si no, la última con la que se interactuó; si no, la de mayor área
  visible). Así dos cards lado a lado no duplican el tiempo.
- Las escrituras se agrupan: un flush cada ~45 s, al ocultar la pestaña y al
  salir. Un fallo de analítica se traga: Flujo sigue funcionando.

## Privacidad y acceso

Las reglas actuales de `users/{userId}/{coll}` ya impiden que un usuario lea
o escriba la subcolección de otro. Un asesor institucional no tiene `usageDays`
en su lista de alcances, así que tampoco la lee. El reporte semanal usa el
Admin SDK en el servidor.

No hace falta desplegar reglas nuevas para que esto funcione. Un endurecimiento
posterior (validar llaves en las reglas) sería un paso manual aparte y **no**
forma parte de este cambio.

## Cómo sacar el reporte semanal

Hace falta `USAGE_REPORT_SECRET` (o, si no está, `CRON_SECRET`) en el entorno
del deploy. El endpoint no es público.

```bash
# JSON
curl -sS -H "Authorization: Bearer $USAGE_REPORT_SECRET" \
  "https://chispu.xyz/api/admin/usage-report?product=flow"

# Texto
curl -sS -H "Authorization: Bearer $USAGE_REPORT_SECRET" \
  "https://chispu.xyz/api/admin/usage-report?product=flow&format=text"

# Una semana concreta (cualquier día de esa semana lunes–domingo)
curl -sS -H "Authorization: Bearer $USAGE_REPORT_SECRET" \
  "https://chispu.xyz/api/admin/usage-report?week=2026-12-21&format=text"
```

Sin `week`, el reporte es la última semana **cerrada** (lunes a domingo,
Guatemala), comparada con la anterior.

Script (mismas credenciales; llama al endpoint, no abre Firestore):

```bash
USAGE_REPORT_URL=https://chispu.xyz USAGE_REPORT_SECRET=... \
  node scripts/usage-weekly-report.mjs --product flow

USAGE_REPORT_URL=https://chispu.xyz USAGE_REPORT_SECRET=... \
  node scripts/usage-weekly-report.mjs --week 2026-12-21 --json
```

El reporte muestra: tiempo por sección, personas únicas por función, teléfono
vs escritorio, y el cambio contra la semana previa.

## Índice de Firestore (recomendado)

La lectura rápida usa `collectionGroup('usageDays')` filtrando `product` y
`day`. Si el índice compuesto no existe, la ruta cae a un barrido por usuario
(más lecturas, mismo resultado). Crear el índice en la consola de Firebase:

- Collection group: `usageDays`
- Fields: `product` Ascending, `day` Ascending

Eso es un paso manual de release. Este cambio no lo crea en producción.

## Encender otro producto

1. Completar `PRODUCT_CATALOG.<producto>` con sus secciones y acciones.
2. Montar `useProductUsage({ product, uid })` en esa pantalla.
3. Envolver cada bloque con `<UsageSection id="...">`.
4. Llamar `trackUsageAction('...')` en las acciones que importen.

No reutilizar las secciones de Flujo para otro producto: cada uno tiene su
catálogo.

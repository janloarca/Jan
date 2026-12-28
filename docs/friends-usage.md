# Uso de Amigos: cómo leer la medición semanal

Amigos reutiliza el medidor compartido de producto (`lib/usageClient.js`,
`POST /api/usage`, colección `usageWeeks`). No hay un segundo sistema de
analítica ni un rastreador externo.

PR #652 dejó Amigos midiendo solo el tiempo total de la página
(`friends.page`). Este cambio marca las funciones de Amigos sobre ese mismo
motor.

## Qué se mide

- Tiempo **activo**: página visible y hubo interacción en los últimos 60 s.
- Una sola función a la vez: gana la marca más profunda, o el overlay
  (invitaciones, detalle de miembro, Amigos apagado).
- Funciones: tarjeta personal, grupos, detalle de miembro, selector de
  periodo, ranking global, invitaciones, Amigos apagado.
- Retorno: personas que usaron Amigos esta semana ISO (UTC) y también la
  anterior.

No se guardan montos, retornos, símbolos, nombres, correos ni códigos de
invitación. El uid solo vive como id del documento semanal del servidor; el
reporte no lo lista.

## Cómo leerlo (dueño)

1. Entra a [https://chispu.xyz/uso](https://chispu.xyz/uso) con
   `jan@chispu.xyz` (o un correo/uid de `USAGE_REPORT_EMAILS` /
   `USAGE_REPORT_UIDS`).
2. El bloque **Amigos** muestra personas, cuántas volvieron, tasa de retorno
   y tiempo por función.
3. El mismo JSON:

```bash
curl -sS "https://chispu.xyz/api/usage/report?week=2026-W53" \
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN"
```

Campos de Amigos: `friends.users`, `friends.returningUsers`,
`friends.returnRate`, `friends.activeMs`, `friends.features`.

Opt-out: Ajustes → General. Demo no se registra. Si la analítica falla,
Amigos sigue igual.

## Dependencia

Este trabajo depende de PR #652 (motor compartido). No depende de PR #655
(Flujo, otro almacén). No mezclar los dos motores.

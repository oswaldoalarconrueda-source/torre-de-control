# Webhooks de Effi (resumen del manual en `https://effi.com.co/app/webhook`, 2026-10-23)

- **Un webhook = un evento + una URL `https://`.** Se crean en Integraciones → Webhooks. No tienen costo ni límite por plan.
- **Secreto:** Effi genera 64 caracteres al crear el webhook y los muestra **una sola vez**. Si se pierde, se usa "Regenerar secreto".
- **Cabeceras adicionales:** opcionales, en JSON (p. ej. `{"Authorization": "Bearer xyz"}`).
- **Entrega:** `POST` con un JSON que trae los datos del registro como los devuelve la API, más el evento, la fecha y la empresa. Cabeceras:
  - `Content-Type: application/json`
  - `X-Effi-Event`: el evento.
  - `X-Effi-Delivery`: id único de la entrega. Si llega repetido es un reintento.
  - `X-Effi-Signature`: `sha256=` + HMAC-SHA256 del cuerpo con el secreto.
- **Respuesta:** cualquier 2xx en **menos de 5 s**. Si tarda más o devuelve otro código, la entrega cuenta como fallida.
- **Reintentos:** 12, a los 1m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 10h, 12h, 18h y 24h (unos 3 días en total). Si los 12 fallan, el webhook pasa a **Inactivo**.
  - **Reactivar** reanuda las entregas pendientes, pero no recupera los eventos ocurridos mientras estuvo inactivo; esos hay que consultarlos por la API.
  - **Anulado** es definitivo.
- **Lo que guarda Effi:** las entregas exitosas no se guardan. Las fallidas se conservan 30 días con el detalle de cada intento.

## Eventos útiles para la Torre de Control
- Logística:
  - Cambio de estado de Guía de transporte
  - Creación / Modificación / Anulación de Guía de transporte
  - Creación / Anulación de Novedad de guía de transporte
  - Solución de Novedad de guía de transporte
- Wallet:
  - Creación / Anulación de Movimiento de wallet
  - Creación / Autorización de Solicitud de retiro de wallet
  - Creación de Transferencia entre wallets
- Ventas:
  - Creación / Modificación / Anulación de Orden de venta
  - Cambio de estado de Orden de venta
  - Creación / Modificación / Anulación de Remisión de venta
  - Creación / Modificación / Anulación de Factura de venta
  - Creación / Anulación de Devolución de venta

La lista completa de eventos (unos 190, de todos los módulos) aparece en el selector "Evento" de esa pantalla.

## Webhooks registrados (Torre de Control)

**Receptor:** función de Supabase `effi-webhook` del proyecto "Super Data". Guarda cada aviso en `public.effi_webhook_events`.
- URL: `https://jlshlpotjpzwlxwdaktq.supabase.co/functions/v1/effi-webhook?cuenta=<SLUG>`. `<SLUG>` es el mismo de `effi_accounts` y del `.env` (TIENDA_CO, TIENDA_EC…).
- **Seguridad:** los avisos se tratan como *no confiables*. El procesador vuelve a consultar cada guía, orden o movimiento en la API de Effi con la key de la cuenta. Por eso no se guardan los secretos de cada webhook, y no se agregaron cabeceras.
- La firma `X-Effi-Signature` se guarda igual, para auditoría.
- **Nombre en Effi:** `Torre Control · <evento>`.
- **Plataforma destino:** Otra.

| `t_evento_webhook` | Nombre |
|---|---|
| `guia_transporte.tracking` | Cambio de estado de Guía |
| `guia_transporte.crear` / `.modificar` / `.anular` | Creación / Modificación / Anulación de Guía |
| `novedad_guia_transporte.crear` | Creación de Novedad |
| `gestion_novedad_guia_transporte.crear` | Solución de Novedad |
| `movimiento_dinero_effi.crear` / `.anular` | Creación / Anulación de Movimiento de wallet |
| `orden_v.crear` / `.estado` / `.anular` | Creación / Cambio de estado / Anulación de Orden de venta |
| `remision_v.crear` / `.anular` | Creación / Anulación de Remisión de venta |

| Cuenta | Estado |
|---|---|
| TIENDA_CO (NATURALFITT CO, ID 58004) | ✅ **151/151**: todos los eventos que Effi deja crear (13 del 2026-10-23 + 138 del 2026-10-31, "Torre Control · <evento>", plataforma "Otra", `?cuenta=TIENDA_CO`) |
| TIENDA_EC (NATURALFITT EC, ID 57380) | ✅ **151/151**: todos los eventos que Effi deja crear en esa empresa (13 del 2026-10-23 + 138 del 2026-10-28) |
| TIENDA_GT (NATURALFITT GT, ID 56172) | ✅ **103/103**: todos los eventos que Effi deja crear en esa empresa (los 13 de siempre + 90 creados el 2026-10-28, pedido del dueño "aunque hoy no se usen") |
| TIENDA_CR (NATURALFITT CR, ID 59798) | ✅ **103/103**: todos los eventos que Effi deja crear (13 que ya estaban + 90 del 2026-10-28) |
| AUNCLIC_GT (A UN CLIC GT, ID 54019) | ✅ **151/151**: todos los eventos que Effi deja crear, creados el 2026-10-28 con la sesión de la empresa (usuario de A un clic), nombre "Torre Control - <evento>", plataforma "Otra", `?cuenta=AUNCLIC_GT` |
| AUNCLIC_RD (A UN CLIC RD, ID 60948) | ✅ **13**: solo los que usa la Torre (pedido del dueño), creados el 2026-12-28 con la sesión de la empresa; "Torre Control - <evento>", plataforma "Otra", `?cuenta=AUNCLIC_RD` |
| VALKA_GT (VALKA GT, ID 56130, sociedad Valka) | ✅ **103/103**: todos los eventos que Effi deja crear (13 del 2026-10-25 + 90 del 2026-10-31 con el usuario de Valka; nombre "Torre Control - <evento>") |
| DISTRI_GT (DISTRIGUATEMALA, ID 25084, sociedad Distrilatam) | ✅ **151/151**: todos los eventos que Effi deja crear (37 del 2026-10-26 de proveeduría, inventario y compras + 114 del 2026-10-31; "Torre Control - <evento>") |
| DISTRI_CR (DISTRICOSTARICA, ID 40014, sociedad Distrilatam) | ✅ **151/151**: todos los eventos que Effi deja crear (37 del 2026-10-26 de proveeduría, inventario y compras + 114 del 2026-10-31; "Torre Control - <evento>") |
| DISTRI_LAB (DISTRILAB, ID 53639, sociedad Distrilatam) | ✅ **151/151**: todos los eventos que Effi deja crear (37 del 2026-10-26 de proveeduría, inventario y compras + 114 del 2026-10-31; "Torre Control - <evento>") |

**Proveedurías (Distrilatam):** no hacen guías, así que llevan otros 10 eventos. Todos se llaman "Torre Control - <evento>" y
apuntan a `effi-webhook?cuenta=DISTRI_…`:
- `remision_v.crear` / `.anular`
- `factura_v.crear` / `.anular`
- `orden_v.crear` / `.anular`
- `devolucion_v.crear` / `.anular`
- `movimiento_dinero_effi.crear` / `.anular`

Más 33 de inventario y compras (pedido del 2026-10-26):
- **Inventario (17):**
  - `articulo.crear` / `.modificar` / `.anular`
  - `ajuste_inventario.crear` / `.anular`
  - `traslado_inventario.crear` / `.autorizar` / `.anular`
  - `despacho_inventario`, `recepcion_inventario` y `conteo_inventario`: `.crear` / `.modificar` / `.anular`
- **Compras (16):**
  - `factura_c`, `orden_c`, `remision_c` y `nota_credito_c`: `.crear` / `.modificar` / `.anular`
  - `devolucion_c.crear` / `.anular`
  - `anticipo_proveedor.crear` / `.anular`
- **Cómo se crearon:** desde la sesión de Effi, con el mismo formulario de la página (`POST app/webhook/crear`), sin recargarla.

**Observación del 2026-10-23, unos 20 min después de crear los webhooks de CO y EC:**
- La API muestra cambios de estado y movimientos de wallet posteriores a la creación de los webhooks: CO tiene 1.840 cambios de estado en el día y EC 1.061.
- Aun así, Effi marca cada webhook "Último envío: Sin envíos", con 0 entregas fallidas.
- Los registros de la función en Supabase no muestran ninguna llamada de Effi.
- Effi todavía no está despachando. Falta confirmar con soporte si los cambios automáticos de las transportadoras y las liquidaciones disparan webhooks.
- Mientras tanto, el sync por API (cada pocos minutos) es la fuente principal.

**Al registrar:** al cerrar el aviso del secreto ("Ya lo guardé") Effi recarga la página, así que se crea un webhook por cada carga de la página.

**Diagnóstico del 2026-10-27:**
- `effi_webhook_events` sigue en 0 filas para todas las cuentas.
- En Effi, los 13 webhooks de CO siguen "Vigente - Activo", con "Último envío: Sin envíos" y 0 entregas fallidas. Effi nunca intentó enviar: no es que la Torre los rechace.
- Eventos reales desde que se crearon los webhooks (datos del sync por API):

  | Cuenta | Guías creadas | Cambios de estado | Movimientos de wallet | Avisos recibidos |
  |---|---|---|---|---|
  | TIENDA_CO (desde el 23-oct 15:00) | 1.363 | 9.620 | 6.068 | 0 |
  | TIENDA_EC (desde el 23-oct 15:00) | 1.331 | 7.002 | 2.816 | 0 |
  | VALKA_GT (desde el 25-oct 18:00) | 5 | 99 | 52 | 0 |

- El receptor funciona: un POST de prueba sin clave respondió 200 en 0,5 s y quedó guardado (la fila de prueba se borró).
- Pasa igual con lo creado por la API (remisiones y guías de la Torre) y con lo hecho en la pantalla de Effi.
- Conclusión: Effi no está despachando webhooks. Hay que abrir caso con soporte de Effi antes de crear los de GT y CR.

**2026-10-28 — Effi corrigió el despacho (aviso del ingeniero de Effi):**
- Desde las 09:55 UTC (4:55 a. m. Colombia) llegan avisos por primera vez: en la primera hora, 108 en CO, EC y GT.
  - `guia_transporte.tracking`: CO 61, EC 20, GT 15.
  - `movimiento_dinero_effi.crear`: CO 11.
  - `novedad_guia_transporte.crear`: EC 1.
- **Están completos:** los avisos coinciden con lo que trae la sincronización por API en la misma hora (09:55–11:00 UTC).
  - Cambios de estado de guía: CO 54, EC 18 y GT 15 por API; los avisos de tracking son esos mismos, más los del último minuto.
  - Movimientos de wallet de CO: 11 por API y 11 avisos.
  - Todos los avisos corresponden a guías que existen en `effi_guia_estados`.
- **Demora:** unos 30 s entre `fecha_evento` y la llegada. Effi los manda en tandas, más o menos cada minuto.
- **Forma del aviso:** `{ evento, empresa, entrega, fecha_evento, datos }`. En el tracking, `datos` es la guía completa (los mismos campos de `api/guia_transporte`, más `estado_anterior`).
- **GT ya recibe avisos de tracking**, aunque la Torre no le había creado webhooks: los configuraron del lado de Effi.
- **Ninguno tiene error, pero ninguno se procesa todavía** (`procesado_en` vacío): los datos en vivo siguen saliendo del `effi-sync` cada minuto.

**Guatemala, todos los eventos (2026-10-28):**
- Effi deja crear 103 eventos en NATURALFITT GT. Son menos que los ~190 de la lista general, porque depende de los módulos de la empresa.
- Se crearon los 90 que faltaban: terceros, CRM, inventario, compras, ventas, logística, wallet y contabilidad. Todos se llaman "Torre Control · <evento>", usan la plataforma "Otra" y apuntan a `?cuenta=TIENDA_GT`.
- Verificado en la lista de Effi (3 páginas): 103 webhooks, 103 eventos distintos, todos "Vigente - Activo".
- **Cómo se crean en lote:** desde la página de Webhooks con la sesión en la empresa correcta, con `jQuery.ajax` POST a `webhook/crear`, con los mismos campos del formulario (`nombre`, `t_evento_webhook`, `api=default`, `url`, `cabeceras`, `session_empresa`, `session_usuario`).
  - La respuesta es `{respuesta: "OK", mensaje: <secreto>}`; el secreto no se guarda.
  - Con `fetch` sin la cabecera `X-Requested-With`, Effi redirige a `/app` y no crea nada.
- Los eventos que la Torre todavía no usa solo se guardan en `effi_webhook_events` (`effi_webhook_aplicar` no los toca).

**Costa Rica y Ecuador, todos los eventos (2026-10-28):**
- Se hizo igual que en Guatemala.
- **Costa Rica:** ya tenía los 13 de siempre hacia `TIENDA_CR`. Se crearon 90 más, para un total de 103.
- **Ecuador:** permite 151 eventos porque tiene más módulos (nómina, ubicaciones de bodega…). Se crearon 138, para un total de 151.
  - Effi estuvo lento: un intento falló por conexión y se repitió.
- **Verificado en la lista de Effi:** un webhook por evento, sin repetidos, todos "Vigente - Activo".
- **Ojo al leer la lista:** si se pide una página después de la última, Effi devuelve otra vez la última. Hay que cortar cuando los ids se repiten.

**Todas las cuentas completas (2026-10-31):**
- Se completaron NATURALFITT CO (+138), VALKA GT (+90) y las 3 proveedurías de Distrilatam (+114 cada una). Ahora las 9 cuentas tienen un webhook por cada evento que Effi deja crear: 151 en CO, EC, A un clic y Distrilatam; 103 en GT, CR y Valka.
- Cada empresa necesita la sesión de un usuario que tenga acceso: distrishop.ven solo ve las 4 NaturalFitt; Valka, A un clic y Distrilatam tienen su propio usuario. Las 3 de Distrilatam se cambian con `a.cambiar-empresa[data-empresa=…]` sin volver a iniciar sesión (ese usuario ve también empresas de Effisystems/Efficommerce: no se tocan).
- Creados en serie (uno, esperar el OK, el siguiente) y verificados leyendo todas las páginas de la lista (`/app/webhook?page=N`, 50 por página): sin repetidos, todos "Vigente - Activo".

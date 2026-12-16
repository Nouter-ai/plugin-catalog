# La CLI del implementador: comandos, salida y códigos

`nouter-sor` es el programa del delegado. **Es la misma CLI del equipo con la audiencia cambiada**: trae solo los comandos
que un delegado puede correr y ninguno del operador. Un comando que no está en esta página no existe para vos: sale `64`
con «no es un comando» y la lista de los que sí.

## La salida

Sin `--json`, cada comando imprime texto legible: una línea por elemento, sin `null` ni `undefined` (un valor que no vino,
`-`). **Con `--json`, un solo objeto en stdout, también cuando falla**:

| Campo | Qué |
| --- | --- |
| `command` | el comando que corriste (`tenant list`) |
| `verb` | el verbo del servidor, si el comando llama a uno (`platform.environment.promote`) |
| `ok`, `exit` | si salió bien, y su código de salida |
| `execution_id` | el identificador que acuñó el servicio; se cita cuando se pide ayuda |
| `idempotency_key`, `replayed` | la clave que se mandó y si la respuesta es la de una corrida repetida |
| `record` | lo que devolvió el servicio: el cuerpo de una lectura, o el registro del verbo |
| `steps`, `projection`, `credential` | el procedimiento, la proyección del verbo y la credencial emitida, cuando aplican |
| `error` | `null`, o `{ code, kind, message, field, hint, cli_hint, details, stage }` |

**`error.hint` es lo que hay que hacer**, y siempre nombra el comando que lo resuelve. `stage` dice dónde falló: `usage`,
`auth`, `request`, `verb`, `procedure` o `transport`. El campo `cli_hint` es del servicio hacia la CLI; no se interpreta a
mano. **Cada `code` y cada `kind` tienen su próximo paso en [los errores](errors.md).**

## Los códigos de salida

| Código | Qué significa |
| --- | --- |
| `0` | salió bien |
| `1` | `tenant pin --check` con el `sor` del `tenant.json` atrás, `model lint` con hallazgos (PIN_BEHIND), o `model types --check` con `.nouter/types/` faltante o viejo |
| `2` | el servicio contestó un error: su `code`, `message` y `hint` dicen por qué |
| `3` | se cortó la conexión antes del resultado; lo hecho quedó anotado y se repite con la misma `--idempotency-key`; también el veredicto `history_stale` de `model check` y los veredictos `policy` o `metadata` de `mcp check` |
| `4` | el veredicto de `model check` que tenés que corregir; el `--json` dice cuál |
| `5` | el verbo se comprometió y su procedimiento falló en un paso; se reanuda con `environment resume`. Un alta de sandbox que no se puede migrar no se reanuda: dice ella misma que se abandona con `environment abandon` |
| `64` | error de uso: un comando que no existe, un argumento o una bandera que falta |
| `65` | la CLI y el servicio no se entienden: la API es otra e incompatible, o contestó algo que no se puede leer; también el chequeo previo de `model publish` que no pasó (sin publicar nada, con `record.verdict` `precheck_failed`), y el comando que escribe con una CLI de una menor más vieja que la que sirve el servicio: no cambió nada y se repite con la CLI actualizada |
| `69` | el control no está o pidió esperar, GCP no dejó verificar un paso del `tenant onboard --check`, o `mcp check` no pudo leer el ambiente. En el `--json`, el control caído no trae pasos y sí el `code` de su `error`; GCP deja un paso en `no verificable`, sin `error`. Se espera lo que diga y se repite |
| `70` | una falla interna de la CLI |
| `75` | el build sigue en vuelo; se vuelve a preguntar (IN_FLIGHT) |
| `77` | falta el login: no hay sesión, venció (7 días desde el login, o 24 h sin uso), es de otro servicio, o el comando pide una elevación vigente; se arregla con `login --paste` o con el `elevate` de la sesión, según cuál de los dos falte |
| `78` | la instalación no sirve la ruta de este comando (ROUTE_NOT_SERVED): sirve una plataforma anterior a la que trae la CLI. El `error` dice qué API sirve y qué versión es esta CLI; se actualiza el plano de control a una plataforma que incluya la ruta, o se usa la CLI que le corresponde. `releases --support --online` y `doctor` dicen cuál |

Un comando de operación **exige `--reason "…"`**: el motivo llega al verbo y queda en su evento. Uno sin motivo (o en
blanco) sale `64` antes de mirar la sesión y sin llamar a la API. Las lecturas puras no lo llevan —pasarlo es `64`—;
las lecturas por el camino de un verbo (`model status`, `model publications` y `grant list`) lo aceptan y, si no lo
pasás, mandan un motivo fijo.

**Los números se pisan a propósito, y lo que desambigua es el `--json`.** Los veredictos usan tres de esos números:
`model check` da `3` para `history_stale` (el mismo `3` de una conexión cortada) y `4` para `HISTORY_DRIFT`, `breaking` o
`invalid` (el veredicto que tenés que corregir); `mcp check` da `3` para `policy` o `metadata` y `69` cuando no pudo leer
el ambiente. Es la práctica de las CLI grandes: `gh` distingue cuatro casos —éxito,
error, cancelado, y `4` sin login— y deja el detalle para el `--json`
([la tabla](https://cli.github.com/manual/gh_help_exit-codes)); `gcloud` solo promete cero o distinto de cero y manda a
parsear el log estructurado para saber qué pasó
([scripting](https://docs.cloud.google.com/sdk/docs/scripting-gcloud)); la CLI de Salesforce reserva los números `3` a `9`
para lo que agregue y da el detalle en un sobre `{status, result}`
([patrones](https://developer.salesforce.com/docs/platform/salesforce-cli-plugin/guide/common-coding-patterns.html)).
Por eso **un pipeline no ramifica por el número**: con `--json` el sobre trae `record.verdict` —cuando el servicio
contestó— o `error` —cuando no—, **nunca los dos**, y el veredicto es el de `record.verdict`. El número es para `set -e` y
para el ojo humano; la causa, para el `--json`.

## Las globales

Sirven en cualquier comando: `--json`, `--api <url>` (a qué servicio ir), `--reason "…"` y `--idempotency-key <clave>`.
`--help` (o `help`) imprime el uso de la audiencia, sin sesión; `--version` da la versión del paquete y la API.

La misma `--idempotency-key` es el mismo pedido: con la publicación en vuelo o con el build exitoso repite la respuesta
guardada, y si la publicación terminó sin build exitoso (`failed`, `expired` o un disparo que se cortó) vuelve a disparar
el build y reemplaza la respuesta guardada. **Reintentar es repetir el mismo `model publish`, con la misma `--reason`**,
porque el motivo es parte de la clave (ver [el modelo](model.md#publicar-el-modelo)); una clave repetida con otro pedido
contesta `IDEMPOTENCY_KEY_REUSED`: se repite el mismo pedido, o se deja que la CLI derive la clave. Una clave pasada a
mano admite hasta 200 caracteres (`A-Za-z0-9._:-`).

En un **sitio**, además, la clave es del sitio y la política es no reusarla en el mismo sitio: el replay dura siete días y
es del mismo pedido, desde el mismo cliente (la CLI o el MCP) de la misma persona. Un `site provision` o un `site publish`
con una clave ya usada en el sitio contesta `IDEMPOTENCY_KEY_REUSED` (`details.reason: "used_on_site"`) cuando el comando
encola un despliegue o escribe una versión o un preview, sea otra persona del partner, la misma desde otro cliente (la CLI
y después el MCP), la misma después de los siete días o, en `publish`, una clave cuya versión la retención de diez ya podó;
`platform.site.preview` da el mismo código en lugar de `INTERNAL`. Conviene una clave aleatoria por comando, no una que se
repita.

## La tabla

| Comando | Qué hace |
| --- | --- |
| `nouter-sor login --api <url>` | abre la sesión con tu identidad |
| `nouter-sor logout` | revoca la sesión y borra el archivo local |
| `nouter-sor access` | tu identidad, tu partner y tus delegaciones, con su nivel y su vencimiento |
| `nouter-sor grant list` | tus sub-grants vivos: solo los `active` y sin vencer, con el nivel, el `workos_user_id`, la empresa, el vencimiento y la delegación; es de solo lectura y el `--reason` es opcional; con `--json`, `record.grants` |
| `nouter-sor releases [--all \| --version <v> \| --platform <sha> \| --support] [--online [--dir <ruta>]]` | la nota de la CLI que viaja con el paquete y el estado de soporte; `--support` imprime la tabla con la versión, la plataforma, el estado, la publicación y el `usable desde` (la publicación más 3 días en npm, la edad mínima para fijarla); sin argumentos, la versión instalada con la referencia de su plataforma, y `--online` trae las fechas de npm y la nota del espejo y, con tu sesión y el `tenant.json` del repo de la empresa (`--dir`), dice de cada versión si su plataforma es la que sirve la instalación (`served`), más nueva (`not_yet`), más vieja (`older`) o debajo del piso (`below_floor`); sin sesión o sin `tenant.json`, `unknown` con el motivo |
| `nouter-sor doctor` | el diagnóstico del entorno de una vez: la CLI y la última publicada, tu sesión, el `tenant.json` del repo, la plataforma que acepta el promote, el pin, la skill y la caché del lanzador; una línea por chequeo con `ok`, `aviso` o `falla`, y `0`, `1`, `69` o `77`; no cambia nada en el servicio ni en el repo |
| `nouter-sor tenant list` | las empresas sobre las que tenés delegación |
| `nouter-sor tenant show <empresa>` | una empresa y sus ambientes |
| `nouter-sor credential list <empresa>` | las credenciales de agente de una empresa |
| `nouter-sor credential issue <empresa> <ambiente> [--owner <user_id>] --scope <scope>… [--expires-at <instante>] [--label <texto>] --reason "…"` | emite una credencial de agente; sin `--owner`, el dueño sos vos; el secreto se ve una sola vez; `--expires-at` la vence en ese instante y `--label` es el nombre corto de la credencial en el registro de la empresa; la lista del delegado no lo muestra, lo ve el operador |
| `nouter-sor credential revoke <credential_id> --reason "…"` | la revoca |
| `nouter-sor control-credential issue <empresa> --scope <scope>… [--expires-at <instante>] [--label <texto>] --reason "…"` | emite la credencial del plano de control para la CI de la empresa; el `client_id` y el `client_secret` se ven una sola vez |
| `nouter-sor control-credential revoke <credential_id> --reason "…"` | revoca la credencial del plano de control; revocar una ya revocada es un no-op y lo dice («ya estaba»), con `no_op: true` y el `revoked_at` de la primera |
| `nouter-sor control-credential list <empresa>` | las credenciales del plano de control de una empresa |
| `nouter-sor tenant activate <empresa> --nouter-space-id <32 hex> [--async] --reason "…"` | activa la empresa de un espacio de tu delegación pendiente; con `--async`, contesta con la operación en vez de esperar el alta |
| `nouter-sor environment create <empresa> <sbx-N> --type sandbox_full --from prod [--from-point <id>] [--image sha256:…] [--connector <id>=<modo>]… [--blob-strategy <s>] [--expires-at <instante>] --reason "…"` | crea un sandbox de la empresa; el sink sale de ella. `--from-point` copia el sandbox al instante de un punto de restauración vivo de `--from` (solo en `sandbox_full`) y pide que la instalación haya verificado el endurecimiento de los logins del clon (si no, `DEPENDENCY_UNAVAILABLE` con `reason: clone_login_hardening_not_verified`; la instalación de producción no lo tiene); `--image` es la imagen del ambiente, `--connector` fija el modo de un conector (`<id>=<modo>`, repetible), `--blob-strategy` es `redact` o `empty` según el tipo y `--expires-at` el vencimiento (14 días por defecto, tope de 90) |
| `nouter-sor environment create <empresa> <sbx-N> --type sandbox_empty [--image sha256:…] [--connector <id>=<modo>]… [--blob-strategy <s>] [--expires-at <instante>] --reason "…"` | crea un sandbox vacío; sin `--image` nace con la plataforma servida (`platform_not_served` si no la hay) |
| `nouter-sor environment abandon <empresa> <ambiente> --reason "…"` | abandona el alta de un sandbox que falló; el alta no se retoma: el ambiente pasa a borrarse sin exportar la base (si el borrado cae en un paso, `environment resume` lo termina). Solo sirve para un `sandbox_empty` o un `sandbox_full` que nunca llegó a `active`, sin protección, y que emitió **tu delegación vigente**: uno emitido por otro partner, por el operador o por una delegación tuya ya renovada da `issued_by_another_delegation` y hay que pedirle a Nouter que lo abandone; la producción y los ambientes vivos no se abandonan; una retención legal activa de la empresa o del ambiente da `FORBIDDEN legal_hold`, y hay que avisarle al operador (la retención frena el aborto hasta que la libere) |
| `nouter-sor environment set-client-policy <empresa> <ambiente> --client <client_id> (--scope <scope>… \| --scope '*' \| --remove) [--approval-id <uuid>] --reason "…"` | cambia la política de clientes de un ambiente: en un sandbox, directo; en la producción de una empresa cliente, con `--approval-id`; la producción de una demo contesta `FORBIDDEN` con `production_environment`, y los clientes por defecto de la instalación no se tocan; `--scope '*'` da todo el catálogo y `--remove` saca el cliente; si la política y la revisión que sirve ya tienen ese estado, no despliega y lo dice («ya estaba») |
| `nouter-sor environment set-approval-client <empresa> <ambiente> --client <client_…\|URL del CIMD> --reason "…"` | pone el cliente que firma las aprobaciones de la página de un ambiente que no es producción y despliega una revisión nueva con la misma imagen |
| `nouter-sor environment status <empresa> <ambiente>` | el ambiente, el último despliegue (promote o rollback) y el último procedimiento del ambiente |
| `nouter-sor environment health <empresa> <ambiente> [--since <instante>] [--until <instante>]` | la salud del ambiente en una ventana (30 minutos por defecto, 24 h como máximo): las ejecuciones, las alertas y los umbrales; es una lectura y no lleva `--reason` |
| `nouter-sor environment events <empresa> <ambiente> [--since <instante>] [--until <instante>] [--limit <n>] [--cursor <cursor>] [--type <tipo>] [--aggregate-type <tipo>] [--decision <allow\|deny>] [--verb <verbo>]` | los eventos y las decisiones de autorización del ambiente, cerrados y paginados; nunca el `payload` ni el `before` |
| `nouter-sor environment logs <empresa> <ambiente> [--origin <execution\|runtime\|worker\|all>] [--execution <uuid>] [--call <uuid>] [--verb <verbo>] [--error-code <código>] [--level <nivel>] [--since <instante>] [--until <instante>] [--limit <n>] [--cursor <cursor>]` | las llamadas a verbos del ambiente y las líneas estructuradas de su runtime y su worker, sin texto libre |
| `nouter-sor environment deployments <empresa> <ambiente> [--limit <n>] [--cursor <cursor>]` | el historial de promociones y rollbacks del ambiente, del más nuevo al más viejo, en una página cerrada y paginada (100 por defecto, 1000 de tope); es una lectura y no lleva `--reason` |
| `nouter-sor environment point create <empresa> <ambiente> --label <texto> [--to <instante>] --reason "…"` | anota un punto de restauración nombrado en el ambiente: un ancla en la ventana de recuperación, sin copiar datos; `--label` es único entre los puntos vivos y los vencidos que una retención legal conserva (hasta 200 caracteres) y `--to` sigue las mismas reglas que `environment restore`; no pide elevación |
| `nouter-sor environment point list <empresa> <ambiente>` | los puntos de restauración vivos del ambiente, más nuevos primero, con su id, label, instante y vencimiento; es una lectura sin `--reason` |
| `nouter-sor environment point drop <empresa> <ambiente> <point> --reason "…"` | saca un punto de restauración por su id: no borra datos ni acorta la ventana de recuperación; un punto vencido da `NOT_FOUND` aunque lo conserve una retención, y uno vivo con retención legal `FORBIDDEN` `legal_hold`; no pide elevación |
| `nouter-sor mcp <empresa> <ambiente>` | la dirección del MCP del ambiente y la línea `claude mcp add` para conectarlo |
| `nouter-sor mcp check <empresa> <ambiente> [--scope <scope>]…` | el preflight: si el ambiente va a aceptar el login del MCP y, si no, qué le falta; si es la política de clientes, el `record.verdict` es `policy` sin `fix` y la cambiás con `environment set-client-policy` (en un sandbox, directo; en la producción de una empresa cliente, con `--approval-id`; la de una demo, no: la cambia el operador) |
| `nouter-sor environment resume <empresa> <ambiente> --reason "…"` | reanuda un procedimiento que se cortó en un paso; si no hay nada que reanudar, sale 0 y lo dice («ya estaba») |
| `nouter-sor environment refresh <empresa> <ambiente> [--from-point <id>] --reason "…"` | vuelve a copiar producción (anonimizada) sobre un sandbox que es copia; con `--from-point`, al instante de un punto de restauración vivo del origen, y pide la verificación del endurecimiento de los logins del clon de la instalación (`DEPENDENCY_UNAVAILABLE` con `reason: clone_login_hardening_not_verified`; producción no lo tiene) |
| `nouter-sor environment extend <empresa> <ambiente> --expires-at <instante ISO 8601> --reason "…"` | corre el vencimiento propio de un sandbox activo, con una elevación: el instante es RFC 3339 con zona, posterior al vencimiento vigente y no posterior al de la delegación que emitió el sandbox; cada sandbox tiene un tope de extensiones de por vida; solo lo extiende el delegado cuya delegación `operate` vigente lo emitió, y si no, lo extiende Nouter |
| `nouter-sor environment promote <empresa> <ambiente> <commit>+<sha> [--dry-run] [--approval-id <uuid>] --reason "…"` | promueve un commit publicado a un ambiente; con `--dry-run` no aplica nada y dice qué cambiaría; en la producción de una empresa cliente, `--approval-id` lleva la aprobación que autoriza el paso |
| `nouter-sor environment rollback <empresa> <ambiente> [<commit>+<sha>] [--dry-run] [--approval-id <uuid>] --reason "…"` | vuelve un ambiente atrás; con `--dry-run` no aplica nada y dice qué haría; en la producción de una empresa cliente, `--approval-id` lleva la aprobación |
| `nouter-sor environment restore <empresa> <ambiente> --to <instante> [--approval-id <uuid>] --reason "…"` | restaura la producción del ambiente a un instante anterior; en la producción de una empresa cliente, `--approval-id` lleva la aprobación |
| `nouter-sor environment cancel-restore <empresa> <ambiente> --reason "…"` | cancela un restore en curso antes de que cambie la base: el ambiente recupera su base y se descongela; no pide ni acepta la aprobación |
| `nouter-sor environment approvals <empresa> [--status <estado>] [--action <acción>] [--env <ambiente>]… [--cursor <cursor>]` | las solicitudes de aprobación de la empresa, con su estado y sus filtros; es una lectura, sin `--reason` |
| `nouter-sor environment request-approval <empresa> <ambiente> --action <promote\|rollback\|set_client_policy\|restore> [--ref <ref>] [--to <instante>] [--client <client_id>] [--scope <scope>]… [--remove] [--expires-in <horas, 1 a 72>] --reason "…"` | pide a la empresa que apruebe una acción sobre su producción; los argumentos de la acción viajan planos y el pedido vence a las 24 h (1 a 72 con `--expires-in`) |
| `nouter-sor environment revoke-approval <empresa> <ambiente> --approval-id <uuid> [--revoke-reason <texto>] --reason "…"` | retira una aprobación pendiente propia, o revoca una aprobada antes de que se consuma |
| `nouter-sor site build <dir> --entry <archivo> [--trusted-types <política>]… --out <dir> [--source-ref <commit\|ref>]` | arma un sitio en tu máquina; no usa sesión ni red |
| `nouter-sor site types (--tenant <empresa> \| --manifest <archivo>) --site <slug> --out <dir> [--check]` | los tipos de TypeScript y el esquema JSON de un sitio, desde el manifest compuesto de la empresa o de un archivo; `--check` no escribe y sale `1` si están atrasados |
| `nouter-sor site openapi --out <ruta>` | el documento OpenAPI del runtime que viaja con la CLI, escrito byte a byte; no usa sesión ni red |
| `nouter-sor site headers <dir> --site <slug> [--manifest <ruta>] [--frame-src <origen>]…` | los encabezados que el runtime daría a una respuesta del bundle, sin `X-Request-Id`; sin sesión ni red |
| `nouter-sor site dev --origin <origen> --front <dir\|url> (--session-file <ruta> \| --session-stdin) [--port <n>] [--spa] [--manifest <ruta>] [--frame-src <origen>]…` | corre el front en tu máquina contra el sitio de un sandbox, con la sesión de una persona de prueba; tu front usa rutas relativas, y el comando no usa tu login ni el servicio de control ni habla con producción; con `--front <dir>` sirve la CSP del runtime, que es lo que reproduce lo publicado |
| `nouter-sor site publish <empresa> <ambiente> <sitio> --from <dir> [--ack-write-verb <verbo>]… [--source-ref <commit\|ref>] [--wait <s>] --reason "…"` | publica el sitio armado en un ambiente; con `--wait <s>` espera el despliegue que encoló esta publicación hasta un estado de cierre o el tope (obligatorio y mayor que 0) |
| `nouter-sor site rollback <empresa> <ambiente> <sitio> --hash <bundle_hash> [--ack-write-verb <ref>]… --reason "…"` | vuelve a publicar una versión que el historial del sitio ya tiene; el contenido sale del servidor, no de un directorio |
| `nouter-sor site promote <empresa> <sitio> --from-env <ambiente> --to-env <ambiente> --bundle-hash <sha256> [--ack-write-verb <verbo>]… --reason "…"` | promueve una versión ya publicada de un sitio a otro ambiente; el hash es el que `from-env` tiene publicado; en producción la versión no se sirve hasta que un miembro de la empresa con `site.admin` la apruebe |
| `nouter-sor site preview open <empresa> <ambiente> <sitio> --from <dir> --ref <rama\|pr> [--ack-write-verb <verbo>]… --reason "…"` | publica una vista previa de una rama o un PR en un sitio de un sandbox sin tocar la versión publicada: host propio que vence a los 7 días, cuota de 5 vivos por sitio y uno por `ref`; pide una elevación |
| `nouter-sor site preview close <empresa> <ambiente> <sitio> <preview> --reason "…"` | retira un preview vivo por su id: deja la fila retirada y el runtime borra su host y su script; un id desconocido o de otro sitio da `NOT_FOUND`; no pide elevación |
| `nouter-sor site provision <empresa> <ambiente> <sitio> [--ui-redirect <url>…] [--agent-redirect <url>…] --reason "…"` | da de alta un sitio en un sandbox; el origen se deriva de la terna, y sin las banderas las redirecciones son las de ese origen; pide una elevación |
| `nouter-sor site status <empresa> <ambiente> <sitio> [--watch <s>]` | el estado, la URL, los hosts, la versión que sirve y la configuración pública, que es el `/config.json` del sitio; en un despliegue `failed`, `ejecución:` es el `execution_id` del comando que encoló el último despliegue del sitio (`site provision` o `site publish`), que puede ser de otra persona, nulo en los de antes; con `--watch <s>` sigue el último despliegue hasta un estado de cierre o el tope (obligatorio y mayor que 0) |
| `nouter-sor site domain status <empresa> <ambiente> <sitio> [<host>]` | los dominios propios del sitio: el estado de cada uno, el desafío `_nouter-challenge` y los registros DNS a cargar (el TXT de propiedad y el DCV) cuando la verificación los escriba, el certificado y el error; con un host, solo ese; es una lectura y no lleva `--reason` |
| `nouter-sor site domain add <empresa> <ambiente> <sitio> <host> --reason "…"` | pide un dominio de la empresa para el sitio: deja la fila `requested`; el desafío y los registros se leen con `site domain status` cuando la verificación esté disponible; pide una elevación |
| `nouter-sor site domain rm <empresa> <ambiente> <sitio> <host> --reason "…"` | retira el dominio propio: la fila pasa a `retiring`, o a `retired` si no hay host que borrar en el proveedor; hoy no corta el servicio por sí solo; pide una elevación |
| `nouter-sor site domain canonical <empresa> <ambiente> <sitio> <host> --reason "…"` | elige el host al que redirige la navegación del sitio, entre sus dominios activos o su origen; hoy el cambio llega al sitio servido con la activación; no pide elevación |
| `nouter-sor site test-person create <empresa> <ambiente> --site <sitio> --role <rol> --audience <customer\|partner\|learner> [--tag <tag>] --reason "…"` | da de alta una persona de prueba del sitio en el `sandbox_empty` de la instalación de dev, con un rol que el sitio declara para su audiencia; el ambiente la arma con tu mail (más `+<tag>`), así que la invitación solo la canjeás vos |
| `nouter-sor site test-person list <empresa> <ambiente> --site <sitio>` | las personas de prueba del sitio, con su id, su estado y el tag de su mail, nunca el mail; es una lectura y no lleva `--reason` |
| `nouter-sor site test-person revoke <empresa> <ambiente> <id> --site <sitio> --reason "…"` | da de baja una persona de prueba por su id: una pendiente se cancela en el acto y una activa pierde el acceso cuando el ambiente lo cierra |
| `nouter-sor model publish --commit <sha> [--dir <ruta>] [--dry-run] [--skip-precheck] --reason "…"` | publica el modelo de un commit (con `--dry-run`, solo el archivo y el digest); antes corre el chequeo previo del commit y, si falla, sale `65` sin publicar, y `--skip-precheck` lo saltea |
| `nouter-sor model check --commit <sha> [--dir <ruta>] [--write] --reason "…"` | ensaya el modelo del commit en el servidor y dice si el historial commiteado es el que la plataforma emite (con `--write`, el historial al día queda en `modules/ext/schema-history.json`) |
| `nouter-sor model lint [--dir <ruta>]` | la capa local, sin sesión ni red: valida `tenant.json` y `schema-history.json`, la frontera de `modules/` y, si el repo trae `typescript`, compila contra el DSL; `0` sin hallazgos, `1` con hallazgos, `65` lo ilegible y `69` si no pudo typechequear |
| `nouter-sor model types [--dir <ruta>] [--check] [--platform <sha>]` | escribe en `.nouter/types/` los tipos del DSL del `sor` del `tenant.json` (o del SHA de `--platform`) que publica la plataforma, con `stamp.json` y `README.md`; se commitea. **No pide login**: baja por la ruta pública del SHA, y un `--platform` mal formado sale `64`. Con `--check` no usa sesión ni red: `0` al día y `1` si el sello no coincide |
| `nouter-sor model status <empresa> [--commit <sha>] [--metadata-ref]` | cómo salió el build de una publicación: si salió (`0`), si falló (`3`, con el diagnóstico) o si sigue en vuelo (`75`); con `--metadata-ref`, solo el `<commit>+<plataforma>` que se promueve |
| `nouter-sor model publications <empresa> [--limit <n>]` | el historial de publicaciones de la empresa, las más nuevas primero (10 por defecto, de 1 a 20): el estado de cada build, el commit, la fecha y el `metadata_ref` que acepta `environment promote`; sale `0` con o sin filas |
| `nouter-sor model pull <empresa> [--commit <sha>] [--dir <ruta>] [--force]` | baja el archivo del modelo publicado (el de la última publicación exitosa, o el del commit), verifica el sha256 contra el digest y lo extrae en `--dir`; el `tenant.json` que baja es el publicado, con su `sor`; sin `--force` no pisa un archivo distinto; es una lectura y no lleva `--reason` |
| `nouter-sor tenant pin --commit <sha> \| --latest [--dir <ruta>] [--check] [--allow-unpublished] --reason "…"` | mueve el `sor` del `tenant.json` al `platform_sha` de la publicación de ese commit o, con `--latest`, al SHA que sirve `control--prod` (y escribe `.nouter/types/` de ese SHA e imprime la versión exacta de `@nouter/sor-cli` que se instala); con `--check`, no escribe y sale `1` si está atrás; si la publicación del commit sigue en la fila, no mueve el pin, dice desde hace cuánto espera y sale `75`; con la publicación vencida también sale `75`, y no se espera: se vuelve a publicar; con `--latest`, si la plataforma servida no tiene CLI publicada o el registro no contesta, no escribe y sale `1`, y `--allow-unpublished` (para el pin de un repo de dev) escribe el pin y los tipos igual y lo dice |

## Instalar

La CLI sale de npm público y no se configura: no hay archivo de credenciales, ni clave de GCP, ni repo de la plataforma que
clonar. Va con **Node 24** (el paquete de la CLI acepta desde 22; la guía y la prueba usan 24).

**Se instala en el repo, no en la máquina**: el `package.json` de la empresa la lleva como dependencia de desarrollo
exacta, y se usa con el ejecutor del gestor que tenga el repo (el de su lockfile), desde su raíz:

```sh
npm install   && ./node_modules/.bin/nouter-sor --version   # la primera vez: escribe el package-lock.json
npm ci        && ./node_modules/.bin/nouter-sor --version   # con el lockfile ya en el repo: lo que corre la CI
pnpm install  && pnpm exec nouter-sor --version          # pnpm-lock.yaml
yarn          && yarn nouter-sor --version               # yarn.lock
```

**La primera vez es `npm install`**: un repo recién creado no tiene `package-lock.json` y `npm ci` sin lockfile falla sin
hacer nada. Desde el primer commit, `npm ci`. Con npm se corre el binario por su ruta, `./node_modules/.bin/nouter-sor`:
`npx` usa el local, pero si falta lo baja del registro, y el alias `--no-install` de npm 11 solo saltea la pregunta («The
`--no-install` option is deprecated, and will be converted to `--no`», npm); la ruta no consulta el registro. En esta
guía, `nouter-sor <comando>` es esa invocación; nunca `npx sor` ni `npx nouter-sor`.

**Los tipos del DSL los escribe `nouter-sor model types`, no un paquete.** El `import` del `module.ts` sigue siendo
`@nouter/sor-dsl`, y lo resuelve el `paths` del `tsconfig.json` a `./.nouter/types/index.d.ts`: los tipos que ese comando
baja de la plataforma para el `sor` de tu `tenant.json` y deja en el repo, con su `stamp.json`, para que los commitees.
**No pide login**: desde TY2 baja por la ruta pública del SHA, así que un CI sin secretos lo puede correr. El primer día,
el primer paso es `nouter-sor model types`; se repite después de cada cambio de plataforma (el bump). Con `--platform
<sha>` baja los de otro SHA de 40 hex sin tocar el `tenant.json`, y el sello queda para ese SHA: sirve para compilar
contra la plataforma que el promote va a aceptar antes de mover el pin. Un `--platform` que no es un SHA de 40 hex en
minúscula sale `64` antes de la red, y un SHA que no publicó sus tipos contesta `TYPES_NOT_PUBLISHED`. `model lint` da
`types_missing` o `types_stale` y sale `1` si faltan o son de otro SHA; `model check` y `model publish` solo avisan. Un
`@nouter/sor-dsl` vendorizado en `modules/ext/node_modules` corta el build con `65`; el
del `node_modules` de la raíz, de un `pnpm install` viejo, solo avisa.

**`model lint` corre el `tsc` que el repo tiene instalado** (`node_modules/typescript`), con la misma confianza que
`npm ci`: no es un sandbox, y ese binario corre en tu máquina con tus permisos. Corré el lint —y el install— solo en un
repo que confías, como harías con cualquier script de su `package.json`. Sin `.nouter/types/` da `types_missing` y sale `1`
antes del `tsc`, con el comando exacto en el hint.

**Con `minimumReleaseAge` de pnpm, cada versión de la CLI pide su excepción.** La CLI se publica el mismo día en que el
repo la necesita, y `minimumReleaseAge` frena toda versión más nueva que su plazo, en minutos, 1440 por defecto
(https://pnpm.io/settings/dependency-resolution). La excepción es `minimumReleaseAgeExclude`, en `pnpm-workspace.yaml`, y
acepta versiones exactas («nx@21.6.5», «webpack@4.47.0 || 5.102.1», la misma página). Exceptuá la versión, no el paquete
entero, así el resto de las versiones sigue con el plazo:

```yaml
minimumReleaseAgeExclude:
  - "@nouter/sor-cli@<nueva> || <anterior>"
```

**Mientras dura el bump conviven las dos versiones**: la nueva, que sube el PR, y la anterior, que el lockfile todavía
resuelve hasta que se reinstala. La anterior se saca en el commit siguiente, cuando el lockfile ya la dejó.

Es la recomendación de Wrangler («installing Wrangler locally in your project (rather than globally)», Cloudflare) y
Prisma: la herramienta viaja con el proyecto y la CI usa la misma versión. `npm i -g @nouter/sor-cli` es **solo** para
operar fuera de un repo, donde no hay dónde fijarla.

`--version` dice la versión del paquete, la API que habla y el commit del build, con esta forma:
`nouter-sor <versión> (API <versión de la API>, <7 hex del commit>)`. Con la API en `0.x`, si el servicio sirve una
menor **más nueva**, un comando que **escribe** corta con `65` antes de cambiar nada y pide actualizar (una lectura
avisa y sigue). Una CLI más nueva que el servicio avisa y sigue; si la mayor es otra, corta con `65` en las dos. Se
actualiza con la versión que imprime `nouter-sor tenant pin --latest` —el install del lockfile trae la que el repo
fija— y se repite el comando, con la misma `--idempotency-key` si la llevaba.

**La CLI y el `sor` del repo son el mismo commit.** El SHA corto de `--version` es el que tiene que estar en el campo `sor`
del `tenant.json` de la empresa, y la dependencia del repo es la versión cuyo `nouter.platformRef` es ese SHA
(`npm view @nouter/sor-cli@<versión> nouter.platformRef`). Si no coinciden, `model check` y `model publish` se niegan con
un `64` que dice los dos SHAs y cómo emparejarlos. Lo que los empareja es la receta que sigue.

## Cuando Nouter saca una versión nueva

Nouter sube de vez en cuando la plataforma que sirve la instalación. Desde ese momento, el promote acepta solo
entregas compuestas sobre el SHA nuevo. Una publicación hecha sobre el anterior se rechaza con `platform_not_served`:
**«este plano de control no sirve la plataforma de esa entrega»**. No es un error de tu modelo, y no se arregla
reintentando. El repo tiene que pasar a la plataforma servida, y después se vuelve a publicar y a promover. El recorrido
entero lo hacés vos, sin pedirle nada a Nouter.

Un ejemplo real: una empresa estaba fijada en la plataforma `d86646a8` con `@nouter/sor-cli` 0.4.3, y la instalación
pasó a servir `43df4e37`, que es el `nouter.platformRef` de la 0.4.4.

Todo el recorrido corre con tu sesión de partner. Si no tenés una vigente, entrá con `nouter-sor login` si la máquina
tiene navegador, o con `nouter-sor login --paste` si no lo tiene. El paquete ya es el de un delegado: el login no lleva
otra bandera.

1. **Mirar.** `nouter-sor doctor`, en la raíz del repo. Si la plataforma subió, el chequeo `pin` sale en `aviso`: el SHA
   del `tenant.json` no es el servido. `platform` dice qué SHA acepta el promote, y `cli_version` dice si hay una CLI
   más nueva. `nouter-sor tenant pin --latest --check` contesta lo mismo con `1`, sin escribir.
2. **Mover el pin.** `nouter-sor tenant pin --latest --reason "subir a la plataforma servida"`. Escribe el `sor` del
   `tenant.json` y `.nouter/types/` del SHA servido, e imprime la versión de la CLI que le corresponde (en el ejemplo,
   0.4.4) con la línea para instalarla. **`--commit` no sirve para subir:** pide un commit de *tu* repo que ya
   publicaste (`model publications` los lista), y fija el pin a la plataforma con la que se publicó ese commit. Un SHA
   de la plataforma, o un commit tuyo sin publicar, no tiene publicación y contesta `NOT_FOUND`.
3. **Subir la CLI** con la línea que imprimió el paso 2 (`npm install --save-dev --save-exact @nouter/sor-cli@<versión>`
   o su par de pnpm o yarn). Esa línea actualiza el lockfile. `nouter-sor --version` tiene que mostrar los siete hex del
   SHA nuevo.
4. **Revisar el diff antes de commitear.** `git status` y `git diff --stat` tienen que mostrar solo esto: `tenant.json`
   (solo el campo `sor`), `package.json` (la devDependency), el lockfile y `.nouter/types/`. Con `minimumReleaseAge` de
   pnpm, también `pnpm-workspace.yaml` con su excepción. Cualquier otro archivo no es de la subida: va en otro commit, o
   se descarta.
5. **Ensayar y commitear.** `nouter-sor model check --commit <sha> --write --reason "…"` ensaya el modelo contra la
   plataforma nueva. Si cambia `modules/ext/schema-history.json`, ese cambio va en el mismo commit. Un veredicto `4`
   es algo de tu modelo que la plataforma nueva ya no acepta: el `--json` dice cuál. El commit, el PR y el merge son
   como cualquier otro cambio del repo (el detalle está en [cambiar de plataforma](#cambiar-de-plataforma)).
6. **Publicar y esperar el build.** `nouter-sor model publish --commit <sha> --reason "…"` y después
   `nouter-sor model status <empresa> --commit <sha>`, hasta que salga `0` (con `75` sigue en vuelo).
   `nouter-sor model status <empresa> --commit <sha> --metadata-ref` imprime el `<commit>+<plataforma>` que se
   promueve, que ya trae el SHA nuevo.
7. **Promover el sandbox y probar.** `nouter-sor environment promote <empresa> <sbx-N> <metadata_ref> --reason "…"`.
   Probá ahí lo que la empresa usa antes de tocar producción.
8. **Pedir la aprobación de producción.** `nouter-sor environment request-approval <empresa> prod --action promote --ref
   <metadata_ref> --reason "…"`. La empresa lo aprueba, y con su `approval_id` promovés:
   `nouter-sor environment promote <empresa> prod <metadata_ref> --approval-id <uuid> --reason "…"`.

Mientras no subas, lo que ya está desplegado sigue sirviendo: lo que deja de pasar es el promote de una entrega
nueva, y el alta de un sandbox sin `--image`.

## Cambiar de plataforma

Pasar el repo a otra plataforma es **un solo commit con cuatro cambios**: el `sor` de `tenant.json`, la devDependency
`@nouter/sor-cli` a la versión cuyo `nouter.platformRef` es ese SHA, el lockfile que actualiza el gestor, y los tipos de
`.nouter/types/` del SHA nuevo. **Lo hacés vos**: el script con el que Nouter lo hace en los repos de su organización abre
el PR con una cuenta de esa organización, y no llega a un repo de afuera.

1. **El comando.** En la raíz del repo, con la CLI del lockfile:

   ```sh
   nouter-sor tenant pin --latest --reason "subir a la plataforma que acepta el promote"
   ```

   Mueve el `sor` al **SHA que sirve `control--prod`** —el mismo que acepta el promote—, escribe `.nouter/types/` de ese
   SHA e imprime la versión exacta de `@nouter/sor-cli` que le corresponde y la línea para instalarla; con pnpm, además,
   la línea de `minimumReleaseAgeExclude` de esa versión (abajo). No toca el `package.json` ni el `pnpm-workspace.yaml`.
   Si el repo estaba atrás, esto sube de plataforma: volvé a correr `model check` antes de publicar, porque la
   declaración se revisa contra la plataforma nueva. Es idempotente: con el pin ya en ese SHA no escribe y sale `0`; con `--check`, no escribe y sale `1` si
   está atrás. Si venías de `tenant pin --commit <sha>` y la publicación de ese commit sigue en la fila, el pin no se
   mueve, dice desde hace cuánto espera (el mismo texto que `model status`) y sale `75`. Una publicación vencida (no
   hubo lugar en la fila) también sale `75` sin mover el pin: no se espera, se vuelve a publicar con `model publish`.

   **Un pin de un repo de desarrollo puede escribirse sobre una plataforma que todavía no tiene CLI publicada** con
   `--allow-unpublished`: el comando escribe el `sor` del `tenant.json` y los tipos igual, y lo dice con «CLI: sin CLI
   publicada (--allow-unpublished)». Sin la bandera, si la plataforma servida no tiene CLI publicada o el registro no
   contesta, no escribe nada y sale `1`, para no dejar el repo sin una CLI que pueda publicar contra esa plataforma.

   **La CLI del repo tiene que traer `--latest`.** Si `nouter-sor tenant pin --help` no lo nombra, o el comando sale `64`
   con `uso:`, la CLI del repo es anterior: va la receta manual del paso 3, que sube la CLI a una versión que ya lo trae.
   Desde entonces, cada subida es `--latest`.
2. **La versión de la CLI que imprime** es la última publicada cuyo `nouter.platformRef` es ese SHA. Instalala con la
   línea que el comando imprime, según el lockfile del repo, que actualiza el lockfile en el mismo paso:

   ```sh
   npm install --save-dev --save-exact @nouter/sor-cli@<versión>
   pnpm add --save-dev --save-exact @nouter/sor-cli@<versión>
   yarn add --dev --exact @nouter/sor-cli@<versión>
   ```

   Con `minimumReleaseAge` de pnpm, la versión nueva pide su excepción (arriba).
3. **Si el repo no tiene la CLI instalada, la tiene pero es anterior a `--latest`, o el comando no pudo resolver la
   versión**, va la receta manual: es la que deja la CLI en una versión que ya trae la bandera. El SHA es el que sirve
   `control--prod`: lo dice el aviso `platform_ref_not_served` de `model check` («este plano sirve …»), o el `floor` de un
   rechazo `platform_below_floor`. El registro lista cada versión con su `nouter.platformRef`:

   ```sh
   npm view '@nouter/sor-cli@*' version nouter.platformRef --json
   ```

   Si ninguna versión trae tu SHA, todavía no hay CLI para esa plataforma: no se sube a mano, se le avisa a tu contacto
   de Nouter. Antes de mover el pin podés probar: `nouter-sor model types --platform <sha>` baja los tipos de ese SHA y
   compilás contra ellos sin tocar el `tenant.json`. En `tenant.json`, `sor` pasa a ese SHA y nada más del archivo
   cambia. Después corré `nouter-sor model types`: baja los tipos de la plataforma nueva y reescribe `.nouter/types/`
   con el sello de ese SHA. Si el `tsconfig.json` no tiene el `paths`, sumalo (`"paths": { "@nouter/sor-dsl":
   ["./.nouter/types/index.d.ts"] }` en `compilerOptions`); si el `package.json` declara `@nouter/sor-dsl`, sacalo y
   reinstalá con el lockfile. El `import` del `module.ts` no cambia. En los repos de Nouter lo hace el bump.
4. **Comprobar.** `nouter-sor --version` muestra los primeros siete hex del SHA nuevo, y
   `nouter-sor model types --check` sale `0` con `.nouter/types/` al día. Después,
   `nouter-sor model check --commit <sha> --write --reason "…"` ensaya el modelo contra la plataforma nueva; si deja
   `schema-history.json` cambiado, va en el mismo commit.
5. **Un commit** con `tenant.json`, `package.json`, el lockfile, `.nouter/types/`, el `tsconfig.json` si cambió y, si cambió,
   el historial; el PR y el merge, como cualquier cambio del repo. Después se publica ese commit y se promueve su
   `metadata_ref`, que ya trae el SHA nuevo.

## Credenciales de agente

Una credencial de agente es una aplicación M2M de WorkOS, atada a un ambiente, que un agente usa para hablar con el SOR de
ese ambiente cuando no hay una persona detrás (una integración, un job).

```sh
nouter-sor credential issue <empresa> <ambiente> --scope <scope> --reason "…"
```

- **Sin `--owner`, el dueño sos vos**: el servicio pone tu `user_id` del SOR. Ese id —el único que va en `--owner`— lo
  muestra `nouter-sor whoami`; el `subject` es el `sub` de WorkOS y no sirve para esto. Si pasás `--owner` con otra
  persona, el verbo contesta `FORBIDDEN` con `owner_must_be_caller` y no emite nada.
- **No hace falta ser miembro de la empresa**: la credencial que emitís para vos sigue con el techo de tu nivel de
  delegación. (El operador sí exige un miembro: si no lo es, contesta `owner_not_member`.)
- **`--scope`** se repite (`--scope learning:read --scope crm:write`), y los scopes no pueden pasar el nivel de tu delegación.
- **`--expires-at`** es opcional (por defecto, 90 días) y **no puede pasar el vencimiento de la delegación**: si lo pasa,
  `INVALID_ARGUMENT` en `expires_at` con `reason: after_delegation` y el `max` que sí acepta.
- **`--label`** es texto libre: el nombre corto de la credencial en el registro de la empresa. **La lista del delegado no
  lo muestra** (`credential list` no lo trae): lo ve el operador.

**El secreto se ve una sola vez**: la salida trae `credential_id`, `client_id` y `client_secret`, y la propia CLI avisa
«Guardalo ahora: no se vuelve a mostrar». El token se pide con `client_credentials` contra el AuthKit del ambiente; no se
guarda en el repo de la empresa. Se da de baja con `credential revoke <credential_id> --reason "…"`.

**Para configurar el CRM y el LMS no hace falta**: con el MCP por OAuth el agente entra con tu login. La credencial es para
lo que corre sin vos.

## La credencial del plano de control

Es la que deja que la **CI de la empresa** publique el modelo y promueva su `sbx-*` sin una persona adelante. No tiene
ambiente: vale en el plano de control de la instalación, opera solo la empresa de tu delegación y su lista de scopes es
cerrada (`model.publish`, `environment.promote`, `environment.rollback`, `tenant.read`).

```sh
nouter-sor control-credential issue <empresa> --scope model.publish --scope environment.promote --scope tenant.read --reason "CI"
```

- **El dueño sos vos** y la credencial no vive más que tu delegación: 30 días por defecto, 90 como máximo, nunca después de
  ella (`after_delegation`, con el `max`).
- **Se entrega una sola vez**: la salida trae `credential_id`, `client_id` y `client_secret`; el secreto no vuelve a
  mostrarse y no va al evento ni al replay. Van como secretos del repo (`SOR_CLIENT_ID` y `SOR_CLIENT_SECRET`).
- **La CI lo pasa a la CLI en `SOR_TOKEN`**, con `SOR_API` para el servicio: con ese token la CLI no lee ni escribe la
  sesión de nadie y el `--json` lo dice en `credential_source: "env"`.
- **Cae sola** con la revocación, con el fin o el acortamiento de tu delegación, cuando salís del grupo de operadores o con
  su vencimiento; los tokens ya pedidos dejan de valer con ella. Se da de baja con
  `control-credential revoke <credential_id> --reason "…"`.

**El alta de la empresa no es tuya.** Lo que hacés, y es todo lo que la CI necesita de tu lado: si el modelo vive en una
subcarpeta del repo, el `tenant.json` lleva `"model": { "dir": "acme" }` —opcional, y ausente es la raíz— y la
receta lo pasa a `model check` y `model publish`; los dos secretos (`SOR_CLIENT_ID` y `SOR_CLIENT_SECRET`) van en los
secretos del repo. Lo demás lo hace el operador de la plataforma con `sor tenant onboard <empresa> --repo <org>/<repo>`,
que no está en tu CLI: la GitHub App en la organización del partner, la entrada en `tenant_repos` y el
`model_source = 'publish'`.

## El MCP

El MCP del ambiente implementa el flujo estándar: un pedido sin token contesta `401` con el `resource_metadata` del ambiente
(RFC 9728), y el autorizador es el AuthKit, con los scopes de la política de clientes **del ambiente**. Claude Code se
identifica con su CIMD; sus scopes en un ambiente son los que la política le da a ese cliente, por `client_id`.

**El preflight primero**: `nouter-sor mcp check <empresa> <ambiente>` dice si el ambiente va a aceptar el login —la fila
del ambiente con `mcp`, la política con el CIMD de Claude Code y sus scopes, el `.well-known` y el `401` del `/mcp`— y, si
no, qué falla. Sale 0 si todo está, 69 si el ambiente no contesta y 3 si hay algo que arreglar. El veredicto `policy`
(`record.verdict`) llega sin `fix`: la política la cambiás con `nouter-sor environment set-client-policy`, en un sandbox directo y en la producción de
una empresa cliente con la aprobación de la empresa (`--approval-id`); la de la producción de una demo no se puede —contesta
`FORBIDDEN production_environment`— y se le pide al operador. Para Claude Code el `--client` es su CIMD,
`https://claude.ai/oauth/claude-code-client-metadata`; `mcp check` muestra su host (`claude.ai`), no la URL entera. Si es la metadata del MCP que sirve el ambiente, el veredicto es
`metadata`, sin `fix`, y se le pasa la salida a tu contacto.

**La línea para copiar la imprime la CLI**, con la dirección del ambiente: `nouter-sor mcp <empresa> <ambiente>`. La
dirección **ya termina en `/mcp`**: se corre el `claude mcp add` que imprime, tal cual, sin agregarle nada.

```sh
nouter-sor mcp <empresa> <ambiente>
claude mcp add --transport http sor-<empresa>-<ambiente> <la dirección que imprime>
```

- **El login del MCP lo hace la persona, no el agente.** `claude mcp login` espera la URL de vuelta en la misma corrida y
  «needs an interactive terminal for the paste step» ([la doc de Claude Code](https://code.claude.com/docs/en/mcp)): desde
  el agente, que no tiene una, falla. Los dos caminos de la persona son `/mcp` en la
  sesión de Claude Code (elegir el servidor y autenticarse; si la vuelta del navegador da un error de conexión, se pega la
  dirección completa en el pedido de URL que muestra Claude Code) o `claude mcp login sor-<empresa>-<ambiente>` en una
  terminal propia.
- **En una máquina sin navegador** (una VM, un SSH), `claude mcp login <nombre>` lo detecta e imprime la URL de
  autorización (`--no-browser` lo fuerza); se abre en la máquina que sí tiene navegador y **se pega la URL de vuelta
  completa** en la terminal (hace falta `ssh -t`, para que la terminal sea interactiva). Si el reenvío de puertos no
  alcanza, `claude mcp add` acepta `--callback-port <puerto>` y se reenvía ese puerto.
- **El refresh es automático** después del login (por el `offline_access` que publica el ambiente y concede AuthKit): el token de una hora se renueva solo.
- **El token de un ambiente no abre otro**: contra `sbx-1` con un token emitido para `prod`, el ambiente contesta
  `audience_mismatch`. Un MCP por ambiente, con su login.
- **El respaldo por token**: `claude mcp add … --header "Authorization: Bearer <token>"`, con un token de una credencial de
  agente, sirve para una máquina sin navegador ni reenvío; ahí la renovación es a mano y hay que volver a emitirlo cuando
  vence.
- **`/mcp`** en la sesión de Claude Code dice si el servidor está conectado y lista sus herramientas: `search` y `execute`.

Dos cosas son de la configuración del ambiente: **tu persona en el AuthKit de la plataforma**, que sigue siendo del
operador, y **el CIMD de Claude Code con los scopes del agente en la política de clientes**. La política la cambiás vos con
`nouter-sor environment set-client-policy` en un sandbox o en la producción de una empresa cliente (con la aprobación de la
empresa); la de la producción de una demo no se puede, y el alta de tu persona en el AuthKit se le pide a tu contacto de
Nouter.

## Entrar

**Los comandos de sesión no están en la tabla de la audiencia** (`login`, `logout`, `whoami`, `elevate`, `sessions list` y
`sessions revoke`, más `help` y `version` aparte), porque `runCli` los atiende antes; su forma es la de siempre.

- **`login`** abre la sesión con PKCE; con navegador, escucha la vuelta en `127.0.0.1:53682` y la abre sola. En una
  máquina sin navegador —una sesión SSH sin `DISPLAY`, `WAYLAND_DISPLAY`, `BROWSER` ni WSL, o un Linux sin sesión
  gráfica— pasa solo al **modo pegado**; `--paste` lo fuerza en cualquier máquina y `--browser` lo apaga (las dos juntas
  son `64`). El modo pegado va en **dos pasos**: el primero imprime el link, sale `0` y no espera la sesión; el segundo
  recibe el `code#state` que muestra la página de vuelta del servicio
  (`nouter-sor login --paste '<code>#<state>'`), con o sin `--paste` cuando lo eligió la detección. Esa página es
  `${api}/cli/callback`: muestra el `code#state` y lo ofrece para copiar; no hay que esperar nada en tu máquina.
  **Ninguno de los dos pasos pide una terminal interactiva**: el agente los puede correr solo, con la persona en el medio
  para abrir el link y devolver el `code#state`. `claude mcp login` no es así: espera la dirección en la misma corrida y
  pide una terminal interactiva (ver [el MCP](#el-mcp)).
- **El servicio** sale de `--api`, después de `SOR_API`, después del que quedó en la sesión y, al final, de producción;
  **`login` no mira la sesión**. **Mientras tu acceso esté en la instalación de prueba, pasá `--api` o exportá `SOR_API`**:
  sin ninguno de los dos, `login` va a producción, donde el login de delegados está habilitado; para entrar a la de prueba
  se pasa `--api` o `SOR_API`.
- **La sesión** dura 7 días desde el login o 24 h sin uso, lo primero que pase; pasados los 7 días no se renueva y sale
  `77` con el comando para entrar de nuevo. El servidor mueve `last_used_at` con los comandos que usan la sesión, a lo sumo
  una vez por minuto; no lo mueven las lecturas de estado (`whoami`, `access`, `tenant list`, `tenant show`, `credential
  list`, `control-credential list`, `environment status`, `environment events`, `environment logs`, `environment health`,
  `environment deployments`, `environment approvals`, `environment point list`, `site status`, `site domain status`,
  `site get`, `site bundles`, `feedback list`, `feedback show`, `mcp` y `mcp check`), ni los planes `environment promote
  --dry-run` y `environment rollback --dry-run`. La lista cerrada que lo fija
  (`api/platform/service/no-touch-routes.ts`) es: GET /v1/whoami, GET /v1/tenants, GET /v1/tenants/{slug},
  GET /v1/tenants/{slug}/credentials, GET /v1/tenants/{slug}/control-credentials,
  GET /v1/tenants/{slug}/model-types, GET /v1/environments/{tenant}/{env},
  GET /v1/environments/{tenant}/{env}/events, GET /v1/environments/{tenant}/{env}/logs,
  GET /v1/environments/{tenant}/{env}/health, GET /v1/environments/{tenant}/{env}/contracts,
  GET /v1/environments/{tenant}/{env}/deployments, GET /v1/environments/{tenant}/{env}/restore-points,
  POST /v1/environments/{tenant}/{env}/promotion-plan, POST /v1/environments/{tenant}/{env}/rollback-plan,
  GET /v1/sites, GET /v1/sites/{tenant}/{env}/{site}, GET /v1/sites/{tenant}/{env}/{site}/domains,
  GET /v1/sites/{tenant}/{env}/{site}/bundles, GET /v1/feedback/mine, GET /v1/feedback/forms,
  GET /v1/feedback/issues/{n}, GET /v1/spec, GET /v1/dev-credentials y GET /v1/tenants/{tenant}/approvals.
- **La elevación** (el `elevate` de la sesión) es el step-up que piden los comandos destructivos o los que conceden acceso:
  `credential issue`, `control-credential issue`, `environment create`, `environment abandon`, `environment refresh`,
  `environment extend`, `environment promote`, `environment rollback`, `environment restore`, `environment cancel-restore`,
  `environment resume`, `environment set-client-policy`,
  `environment set-approval-client`, `directory upsert-person`, `directory upsert-group`,
  `directory set-group-members`, `directory assign-role`,
  `tenant activate`, `site publish`,
  `site preview open`, `site promote`, `site provision`, `site domain add`, `site domain rm`,
  `site rollback`, `demo create`, `demo delete`, `demo transfer` y `demo withdraw`;
  **`model publish` no**. Vale 2 h desde la elevación, con un tope de 8 h desde el step-up (una elevación nueva abre otra ventana). Si el
  servicio contesta `ELEVATION_REQUIRED`, la CLI lo dice y no reintenta sola: se corre el `elevate` de la sesión y se
  repite. `FRESH_LOGIN_REQUIRED` es de un token sin fila de sesión de la CLI sin un login reciente: la CLI pide volver a
  entrar y no un `elevate`. En una máquina sin navegador, el `elevate` de la sesión también pasa solo
  al modo pegado (`--paste` lo fuerza y `--browser` lo apaga) y va en dos pasos como el `login --paste`: el primero imprime
  el link, sale `0` y deja el pendiente; el segundo pega el `code#state` que muestra la página de vuelta del servicio
  (`${api}/cli/callback`), con o sin `--paste`; el `elevate --paste` explícito hace lo mismo. Ante un servicio anterior a
  esa página, la CLI reintenta una vez con el loopback
  (`http://127.0.0.1:…/callback?code=…&state=…`), que no carga.
- **La trampa del `auth_time`**: el instante fresco lo pone AuthKit, no la CLI. Un login que AuthKit resolvió con una
  autorización vieja (por ejemplo, la sesión del navegador ya abierta) puede volver sin ser fresco; en ese caso la CLI
  revoca esa autorización y pide repetir el login, y a veces hay que salir de la cuenta en la página de AuthKit —o borrar sus
  cookies— para que el login nuevo salga fresco de verdad.
- **`logout`** corta la sesión en el servicio (`DELETE /v1/cli/session`), pide a WorkOS que borre la aplicación
  autorizada y después borra el archivo local. Alcanza mientras la sesión vale o está inactiva (7 días desde el login: la
  ruta simple admite inactiva), no vencida ni revocada. Con `--all`, `DELETE /v1/cli/sessions` corta todas las
  de tu usuario solo mientras la sesión esté activa (menos de 24 h sin uso): con una inactiva contesta `401` (C6987).
  Ante `401` (vencida, revocada o inactiva con `--all`), el servicio no revoca ni toca WorkOS; la CLI borra lo local,
  lo avisa y sale `2` con `REVOKE_FAILED`. Si el servicio no contesta o WorkOS falla después de cortar, borra el archivo
  igual, lo avisa y sale `2` con `REVOKE_FAILED`.
- **El archivo** vive en `~/.config/nouter-sor-cli` y lo lee solo tu usuario. No se edita a mano ni se copia a otra máquina.

**`access`** es lo primero que se corre: una línea por partner y una por delegación, con la empresa, el nivel y el
vencimiento, sin tokens. Es el `whoami` del delegado; consulta `GET /v1/whoami`, que no mueve `last_used_at` (tampoco el
`whoami` del delegado). Con `--json`, `record` trae `principal_kind`, `client`, `user`, `session`, `partners` y
`delegations`.

**`grant list`** muestra tus **sub-grants vivos**: solo los `active` y sin vencer, con el nivel, la persona, la empresa,
el vencimiento y la delegación. Es con lo que comprobás que tu sub-grant sigue vivo y hasta cuándo; con `--json`, viene
en `record.grants`.

## El alta y los sandboxes

**`tenant activate`** es el alta delegada: crea la empresa del espacio de una delegación tuya pendiente, con su
`nouter_tenant` y su región tomados de esa delegación —por eso **no llevan `--nouter-tenant` ni `--region`**— y su `prod` en
`provisioning`, que el procedimiento termina de crear, con su Organization de WorkOS. Con el tope de activaciones del
partner cada 24 h. El alta tarda minutos; con **`--async`** la CLI no espera: el verbo corre entero y, si su procedimiento
sigue abierto, el servicio contesta con una operación, y la CLI imprime la operación, la ejecución, el monitor
(`environment status <empresa> prod`), el `Retry-After` y la `idempotency-key` que usó, y no sondea. Seguí con
`environment status`; **no repitas el alta con otra clave**, que es otra alta. Un replay con la misma clave puede contestar
con el desenlace (`done: true` y su `outcome`).

**`environment create`** crea un sandbox de una empresa delegada: `sandbox_full` (una copia anonimizada de su producción,
`--from prod`) o `sandbox_empty`, con nombre `sbx-<n>` de 1 a 999. **El sink es de la empresa**; lo demás sale de ella o de
tu delegación si no lo pasás, y podés fijarlo:

- **`--image`**: la imagen de la plataforma que corre el ambiente. `production` la exige. Un `sandbox_full` sin ella toma
  la imagen y el modelo de su origen (`--from prod`), que es una copia ya migrada. Un `sandbox_empty` sin ella nace con la
  imagen de la plataforma que sirve el plano de control, la misma que usa el alta: ya no pide `--image` ni copia la
  plataforma de producción. Si le pasás `--image`, tiene que ser esa servida; si el plano de control no tiene una imagen
  marcada, el alta se rechaza con `platform_not_served` antes de crear nada.
- **`--blob-strategy`**: con qué arrancan los archivos. Un `sandbox_full` siempre redacta, así que toma `redact` o nada
  (`empty` es un error); un `sandbox_empty` arranca sin archivos, así que toma `empty` o nada; `production` no lo toma.
  `copy` no está: copia sin anonimizar y pide una aprobación que esta versión no tiene.
- **`--from-point`**: solo con `--type sandbox_full` y `--from`: crea el sandbox al instante de un punto de restauración
  vivo de ese origen en vez de copiar el presente. El punto tiene que estar vigente, ser de ese ambiente y pasar las
  mismas reglas de instante que un restore; la copia gasta el tope mensual de restauraciones desde un punto de la
  empresa. Pide además que la instalación haya verificado el endurecimiento de los logins del clon; si no, contesta
  `DEPENDENCY_UNAVAILABLE` con `reason: clone_login_hardening_not_verified`, y hoy la instalación de producción no lo
  tiene. Un `sandbox_empty` o una producción lo rechazan.
- **`--expires-at`**: cuándo vence, en el futuro y a lo sumo 90 días; sin él, 14 días (o el vencimiento de tu delegación, el
  menor); si lo pasás de la delegación, contesta `INVALID_ARGUMENT` con `after_delegation`. `production` no vence y lo
  rechaza si viene.

El tope es de sandboxes vivos por empresa, entre partners, y no cuenta el que quedó trabado: por defecto, 3.

**Un sandbox tiene dos fechas de vencimiento**: la del **ambiente** y la de la **delegación** que lo emitió. La del
ambiente se corre con `environment extend` hasta el instante que pidas (`--expires-at`), con `--reason` y una **elevación**;
el instante es RFC 3339 con zona, posterior al vencimiento vigente y nunca más allá del de la delegación que emitió el
sandbox: si lo pasás, `INVALID_ARGUMENT` con `reason: after_delegation` y el `max` que sí acepta. También tiene que quedar
dentro del tope de días de la instalación (`beyond_max`, 90 por defecto) y del de extensiones de por vida (`BUDGET_EXCEEDED`
con el contador de extensiones, 4 por defecto); los dos topes los configura la instalación. Solo se extiende un sandbox
`active` o `expired` (`sandbox_empty` o `sandbox_full`) con vencimiento propio y sin procedimiento ni despliegue en curso;
la producción da `INVALID_ARGUMENT` con `reason: not_extendable`. La salida dice el vencimiento nuevo con sus días,
cuántas extensiones quedan y hasta cuándo llega la delegación emisora (o que lo emitió el operador). **Solo lo extiende
el delegado cuya delegación `operate` vigente lo emitió**: uno emitido por otra delegación o por el operador lo rechaza el
verbo, y ese sandbox lo extiende Nouter. **La de la delegación la extiende Nouter**: la CLI no la toca, y un partner no se
renueva solo el acceso. **Qué pasa al vencer, cómo se revive un `expired` y cuándo ya no se puede, en
[el sandbox](../SKILL.md#4-el-sandbox).**

**Un alta que falla se retoma o se abandona.** Si el procedimiento de `environment create` cae en un paso, el ambiente
queda `provisioning` con lo que el alta alcanzó a crear y la CLI sale `5`. Se retoma con `environment resume` cuando la
causa es pasajera —un permiso que faltaba, un recurso que no contestó—; un alta que pide una plataforma que el
procedimiento no sabe migrar no se arregla reanudando y su mensaje lo dice: se abandona con `environment abandon` y se
crea de nuevo. Los dos piden el `elevate` de la sesión. `abandon` no lleva `confirm`: solo acepta un `sandbox_empty` o un
`sandbox_full` que nunca llegó a `active` y no está protegido; un ambiente vivo o de producción no se abandona, y borrar
uno sigue siendo solo del operador de Nouter: se le pide a Nouter. `environment status` dice en qué paso quedó y qué hacer.

**`environment set-client-policy`** cambia la política de clientes de un ambiente: en un sandbox, directo; en la
producción de una empresa cliente, con la aprobación de la empresa (`--approval-id`); la producción de una demo sigue
contestando `FORBIDDEN` con `production_environment`, y los clientes por defecto de la instalación no se tocan. Para
Claude Code, `--client` es su CIMD, `https://claude.ai/oauth/claude-code-client-metadata` (`mcp check` nombra su host,
`claude.ai`, no la URL entera). Con
`--scope '*'` el cliente recibe todo el catálogo; con `--remove`, sale. Si la política de la base y la revisión que sirve
ya tienen ese estado, el paso queda `skipped`, no despliega y lo dice («ya estaba»). Pide una elevación.

**`environment set-approval-client`** pone el cliente que firma las aprobaciones de la página de un ambiente que **no es
de producción** (un `prod` contesta `FORBIDDEN` con `production_environment`): un `client_…` de WorkOS o la URL https del
documento de metadata de un cliente (CIMD). El servicio despliega una revisión nueva con la misma imagen y guarda el
cliente recién cuando esa revisión quedó lista; si no arranca, el ambiente vuelve al cliente que servía y el cambio
falla. El cliente de la instalación contesta `FORBIDDEN` con `installation_default_client`, y **sacar** el cliente
(`--remove`) es del operador: un delegado recibe el mismo `FORBIDDEN`.

## Ambientes y promoción

**`environment status`** da el ambiente —su tipo y su estado—, el `metadata_ref` y la **plataforma desplegada**
(`platform_ref`, lo que después necesita un `rollback`: la imagen con la que se creó el ambiente si nunca se promovió), el
último despliegue —promote o rollback, con su estado, su hora (`terminado <finished_at>` si está `completed`,
`actualizado <updated_at>` si está `failed` o `partial`, y «en curso» solo si está `planned` o `running`), su `execution_id`
y el paso fallido si lo hubo; `last_deployment` en el `--json`— y el último procedimiento de ambiente, que puede estar
corriendo o ser el que quedó guardado. Cuando el procedimiento se corta en un paso, la línea siguiente —y el
`next` del `--json`— dicen el `resume` exacto que lo retoma. Con la forma del delegado suma «(sin promover en los últimos 20 despliegues)»
cuando la lectura no trae ningún `promote` terminado.

**`platform_ref` es lo desplegado, no lo que acepta el promote.** La plataforma que el `control--prod` acepta en un promote
la dice `promote.accepts_platform_sha`, que `environment status` y `tenant show` traen en el `--json` y, en texto, como «el
promote acepta entregas de la plataforma `<12>`». Es un dato de la instalación —el SHA que sirve hoy `control--prod`—, el
mismo para todas las empresas y ambientes: si dice `null`, el servicio no tiene procedencia y no acepta ninguna entrega.
**Antes de publicar** miralo y componé contra ese SHA: el `sor` del `tenant.json` y la versión de `@nouter/sor-cli` tienen
que ser ese commit, o el promote contesta `platform_not_served` (ver [el modelo](model.md#publicar-el-modelo)).

**El `metadata_ref`** es **`<commit>+<sha de la plataforma>`**: dos SHA completos de 40 hex unidos por `+`. El primero es el
commit del repo de la empresa (`git rev-parse HEAD`, o el que publicaste); el segundo es el `sor` del `tenant.json` que
compiló ese commit, y con una publicación es el que la publicación registró. Un `metadata_ref` con otra forma da
`no_ci_release`; uno que no es una entrega, los otros rechazos de abajo.

**Promover un commit publicado** es la secuencia de siempre: `model publish` del commit, esperar su build
`tenant-<slug>-publish`, y promover ese `metadata_ref`. La imagen se etiqueta con el commit, y el piso de la plataforma
compara el `sha` de la plataforma con el piso vigente. El `metadata_ref` que se promueve es el que la publicación
registró: no se arma a mano, sale de `model status <empresa> --commit <sha> --metadata-ref`, que imprime solo ese
`<commit>+<plataforma>` y sale con el código del estado.

**`model status`** dice cómo salió el build de una publicación, que es lo que la CI espera antes de promover: la del
`--commit`, o la más reciente de la empresa si no lo pasás. Sin `--json`, cuatro líneas —el estado, el paso, el diagnóstico
con su `path:line` y el `metadata_ref` del promote—; con `--json`, el registro de la publicación tal cual.
`--metadata-ref` imprime solo el ref pelado —`<commit>+<plataforma>`, sin rótulo, que es el posicional de
`environment promote`—, sin las otras líneas, y sale con el mismo código; con `--json` es uso inválido (64). **Es una
lectura y no lo pide**: si no lo pasás, la CLI manda uno fijo —«lectura de model status»— porque el verbo lo exige y
queda en su evento; si lo pasás, **viaja tal cual** y es el que queda. **El código de salida es el veredicto**: `0` si
el build salió (`success`), `3` si falló —el mismo `3` de un `model check` que no da verde, porque es la misma
pregunta— y `75` (`EX_TEMPFAIL`) mientras sigue en vuelo, que no es un error sino «volvé a preguntar»: la CI lo usa para
esperar entre intentos. Un diagnóstico `unavailable` —el bucket de la empresa no contestó— también se reintenta, y no es
«no hay». La leen el operador, el delegado con `operate` y el `agent` de una credencial de control con `model.publish`; una
publicación de otra empresa, una que no existe y una que la RLS no deja leer dan el mismo `NOT_FOUND`, así que la respuesta
no deja adivinar si existe.

**Cuál promover.** `model status` contesta por un commit; para elegir qué commit promover,
`nouter-sor model publications <empresa>` lista las últimas publicaciones, las más nuevas primero (`--limit`, de 1 a 20;
10 por defecto). Cada línea dice el estado del build, el commit corto, la fecha y el `metadata_ref`
(`<commit>+<plataforma>`). Se promueve una fila en `success`: una `failed` o una `expired` (no hubo lugar en la fila de
builds) no es un commit publicado, y una en la cola dice desde hace cuánto espera. El código no es un veredicto: sale
`0` con o sin filas, y una empresa sin publicaciones imprime «sin publicaciones». Para esperar un build en un script, se
usa `model status`. Con `--json` va el `record` del verbo tal cual (`{ publications: [...] }`). Es una lectura: sin
`--reason`, la CLI manda «lectura de model publications». Una respuesta que no entiende sale `65`, y `--limit` fuera de
rango, `64`, sin pedido.

**El bucle del partner** —publicar, esperar el build, promover y subir el pin— sale con cinco desenlaces, y cada uno manda
a un comando:

| Lo que ves | Qué hace el implementador |
| --- | --- |
| `model status` `0` | el build salió y la receta del CI ya promovió; a mano, `nouter-sor environment promote <empresa> sbx-1 <ref>` con el ref que imprime `--metadata-ref` |
| `model status` `3` | el diagnóstico ya está impreso con su `path:line`: se arregla el modelo o el build, se corre `nouter-sor model check --write` y se pushea; el mismo commit no se republica |
| `model status` `75` | sigue en vuelo: se espera y no se promueve; `nouter-sor model status <empresa> --commit <sha>` vuelve a preguntar |
| `not_published` en el promote | el commit no tiene publicación de esa plataforma: `nouter-sor model publish --commit <sha>` y se espera su build |
| `PIN_BEHIND` de `tenant pin --commit <sha> --check` | el `sor` no es la plataforma con la que se publicó ese commit: `nouter-sor tenant pin --commit <sha> --reason "…"` lo escribe en `tenant.json`, y si la CLI del repo no es la de ese SHA, el mismo commit la sube ([cambiar de plataforma](#cambiar-de-plataforma)) |
| `PIN_BEHIND` de `tenant pin --latest --check` | el `sor` está atrás de la plataforma que sirve `control--prod`: `nouter-sor tenant pin --latest --reason "…"` lo mueve, escribe `.nouter/types/` e imprime la versión de la CLI; instalala con la línea que imprime y commiteá los cuatro cambios ([cambiar de plataforma](#cambiar-de-plataforma)) |
| `NOT_FOUND` «The publication of … was not found» de `tenant pin --commit <sha>` | ese commit no tiene publicación: `--commit` pide un commit de tu repo que ya publicaste, no el SHA de la plataforma. Para subir de plataforma, `nouter-sor tenant pin --latest --reason "…"` ([cuando Nouter saca una versión nueva](#cuando-nouter-saca-una-versión-nueva)) |
| el aviso «tu plataforma está detrás de main» | es un aviso, no un error: el build sigue. Para pasar a la plataforma nueva, [cambiar de plataforma](#cambiar-de-plataforma); `tenant pin` no la cambia |

**Por qué falló el build, desde el repo y sin cuenta de Nouter.** El diagnóstico también queda en el repo de la empresa
para quien no tiene la CLI ni una cuenta: en *Actions* → `diagnose` → *Run workflow*, con el commit que quieras (vacío es
la última publicación). Tiene que dispararlo quien tenga **acceso de escritura** al repo —GitHub lo pide para correr un
workflow a mano («Write access to the repository is required to perform these steps.»,
[Manually run a workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow))—: con
solo lectura no alcanza, y es el mismo círculo que ya puede pushear el modelo. El resumen del run trae la salida de
`model status` tal cual —el estado, el paso y el `message` con su `path:line`—, y el código del run es el veredicto de la
tabla de arriba: `3` es el diagnóstico y manda a corregir el modelo; `75` es «volvé a preguntar» y el run queda verde;
`NOT_FOUND` es «ese commit no tiene publicación de esta empresa» y manda a publicarlo. El repo va privado porque el
resumen y el log se leen con su mismo alcance.

**`environment refresh`** vuelve a copiar producción —anonimizada— sobre un sandbox que es copia (`sandbox_full`): la misma
base y los mismos secretos, con los datos **pisados** por los de producción. Por eso **pide una elevación**. Su sujeto es ese
tipo y ninguno más: un `prod` contesta `INVALID_ARGUMENT` porque no tiene de dónde copiar, y un sandbox **vacío** no se
refresca —se rehace con `environment create`—. El tipo lo fija el alta; el `refresh` no lo cambia. Con
`--from-point <id>` copia al instante de un punto de restauración vivo del origen en vez de ahora, con las mismas reglas
de instante que un restore y el mismo tope mensual de restauraciones desde un punto; sin la bandera copia el presente.
Pide la misma verificación de los logins del clon que `environment create --from-point`: sin ella, la instalación
contesta `DEPENDENCY_UNAVAILABLE` con `reason: clone_login_hardening_not_verified`, y hoy producción no la tiene.

**`environment rollback`** devuelve el tráfico a una revisión anterior, sobre la misma base, y también pide una elevación. Va
al `metadata_ref` que le pases —uno que el ambiente ya sirvió— o, sin argumento, al de antes del vigente. La precondición es
dura: no puede haber corrido una migración `contract` (ni `destructive`) desde ese ref; si corrió, el procedimiento se corta
en `plan` con `contract_since` y el rechazo trae el motivo. Vuelve la revisión que esa promoción registró, con su imagen y
su `.d.ts`: lo que leen `search` y el sandbox.

**`environment deployments`** lee el historial de promociones y rollbacks del ambiente, del más nuevo al más viejo, en una
página cerrada y paginada (`--limit`, 100 por defecto y 1000 de tope; `--cursor` para la siguiente). Es una lectura: no
lleva `--reason`, y sirve para saber qué se sirvió y desde cuándo. **Un `rollback` con `--dry-run`** pide el plan sin
escribir: dice qué revisión volvería y qué lo frenaría, y no cambia el ambiente.

**Los puntos de restauración** son anclas nombradas en la ventana de recuperación por punto en el tiempo (PITR) de un
ambiente: no copian datos, guardan un instante al que después un sandbox se puede restaurar o refrescar. Se anotan, se
listan y se sacan con `environment point create`, `environment point list` y `environment point drop`; ninguna de las tres
pide elevación, y solo `list` es lectura (sin `--reason`).

```sh
nouter-sor environment point list <empresa> <ambiente>
nouter-sor environment point create <empresa> <ambiente> --label <texto> [--to <instante>] --reason "…"
nouter-sor environment point drop <empresa> <ambiente> <point> --reason "…"
```

- **`create`** pide `--label` (hasta 200 caracteres, único entre los puntos vivos y los vencidos que una retención legal
  conserva): un ambiente guarda hasta 20 puntos —los vivos y los vencidos retenidos—, y los vencidos sin retención se
  podan. `--to` es el instante que guarda; sin él, el verbo toma el de hace un minuto. Tiene que estar al menos
  un minuto en el pasado, dentro de los últimos 7 días y después de que el ambiente se creó, se promovió, se hizo rollback
  o se restauró por última vez; son las mismas reglas que un restore. El ambiente tiene que estar quieto: sin procedimiento
  ni despliegue en curso. La salida dice `expires_at` (`to` más 7 días, cuando el punto deja de servir y se poda) y
  `retained_until` (el mismo instante, o `null` mientras una retención legal lo conserva).
- **`list`** devuelve los vivos, los más nuevos primero, con su id, su label, el instante que guardan, su vencimiento, quién
  los creó y cuándo; no pagina (son hasta 20) y nunca lista los vencidos.
- **`drop`** saca el punto por su id: no borra datos ni acorta la ventana de recuperación. Un punto vencido da `NOT_FOUND`
  aunque una retención legal lo conserve; uno vivo con una retención legal activa de la empresa o del ambiente da
  `FORBIDDEN` con `reason: legal_hold`.
- **Desde un punto.** `environment create --type sandbox_full --from <ambiente> --from-point <id>` crea el sandbox al
  instante de un punto vivo del origen, y `environment refresh <ambiente> [--from-point <id>]` lo refresca desde ahí en
  vez de ahora. El punto tiene que ser del origen y estar vigente, y su instante pasa las mismas reglas que un restore.
  Cada empresa puede hacer hasta 100 restauraciones desde un punto por mes (el tope que configura la instalación);
  pasarlo es `INVALID_ARGUMENT` con `reason: monthly_restore_cap`. Copiar desde un punto pide además que la instalación
  haya verificado el endurecimiento de los logins del clon: sin eso contesta `DEPENDENCY_UNAVAILABLE` con
  `reason: clone_login_hardening_not_verified`, y hoy la instalación de producción no lo tiene; los tres comandos de
  puntos (`create`, `list` y `drop`) andan igual.

**Los rechazos de un `promote`** llegan en `error.details.reason`, y cada uno manda a otra cosa:

| `reason` | Qué pasó | Qué hacer |
| --- | --- | --- |
| `no_ci_release` | el `metadata_ref` no tiene la forma `<commit>+<sha>`, o no hay imagen de ese commit | revisar la forma y esperar el build |
| `no_main_build` | el camino de GitHub: el build de `main` de la empresa no dio verde | esperar ese build o promover otro `metadata_ref` |
| `not_on_main` | el camino de GitHub: el commit no está en `main` de la empresa | promover un commit de `main` |
| `not_published` | el camino de la publicación: el commit no tiene publicación, o su build no dio verde | publicarlo (`model publish`) y esperar su build |
| `platform_below_floor` | el `sha` de la plataforma del `metadata_ref` no desciende del piso que el control exige; el `error.details.floor` dice cuál es | subir el `sor` del `tenant.json` y promover ese release (abajo) |
| `platform_unknown` | ese `sha` no es un commit de la plataforma: se copió mal, o es el commit de la empresa | rehacer el `metadata_ref` con el `sor` que registró la publicación |

**El piso de la plataforma**: la imagen se compone con la plataforma de ese `sha`, y una que no trae los arreglos de
seguridad que el ambiente de hoy pide se rechaza. **No se corrige recompilando**: el `sha` es una parte del `metadata_ref`, y
recompilar el mismo commit con el mismo `tenant.json` da el mismo `sha`. Lo que se corrige es el `tenant.json`: se sube su
`sor` a un commit de la plataforma que **descienda del piso** —el `floor` del rechazo sirve él mismo; el `platform_ref` es
la plataforma de lo desplegado, no la que el control exige, y esa la dice `promote.accepts_platform_sha` de la misma
lectura—, con la receta de [cambiar de plataforma](#cambiar-de-plataforma): mergeado, se publica ese commit y se promueve
**ese** `metadata_ref`, cuyo `sha` ya es el nuevo. El `platform_unknown` es otra cosa: un `sha` que no está en la plataforma no se arregla subiendo nada, se rehace.

**`environment health`** es la foto agregada del ambiente en una ventana (30 minutos por defecto, 24 h como máximo): las
ejecuciones (`total`, `running`, `failed`, `partial`, `error_rate` y `p95_ms`), las alertas y los umbrales con que se
calcularon, el piso al que se recortó `--since` y si la ventana cortó ítems (`truncated`). Las alertas son un conjunto
cerrado: `error_rate` (aviso desde 5 %, crítico desde 20 %) y `latency_p95` (aviso desde 5.000 ms, crítico desde 15.000 ms),
las dos solo con 20 ejecuciones terminadas o más, `deployment_failed` (crítico) y `environment_not_active` (aviso). Miralo
antes y después de un promote, en vez de leer los logs uno por uno. Es una lectura con su propio tope (6 por minuto por
delegación); al pasarlo sale `69` con el `Retry-After` del servicio.

**`environment events`** lee los eventos de dominio y las decisiones de autorización del ambiente, los más nuevos primero
dentro de la página: cada ítem dice su `origin` (`event` o `authz`), su hora y sus ids, y el tipo y el agregado del evento
o, en una autorización, el verbo, la capa, la decisión y el `reason_code`. Los filtros son `--since`/`--until`, `--limit`,
`--cursor`, `--type`, `--aggregate-type`, `--decision` y `--verb`, y cada valor se valida contra una gramática cerrada: uno
que no cierra es `INVALID_ARGUMENT` y no toca la consulta. Un `--cursor ""` vacío es uso inválido (`64`) en la CLI y
`INVALID_ARGUMENT` en el servidor, igual que uno mal formado: no devuelve la primera página. La ventana es de 30 minutos por defecto y 24 h como máximo, y la
página, de 100 ítems por defecto y 1.000 como máximo; el pie dice «siguiente: --cursor <cursor>» cuando hay otra página,
«truncado» cuando la ventana o el tope cortaron ítems, y el piso al que se recortó `--since` (el inicio de tu delegación o
el alta del ambiente, lo más nuevo). **No devuelve el `payload` ni el `before` del evento, el `principal`, ni una fila de la
auditoría de lecturas**: los campos son estructurados y el `user_id` propio sale tal cual y el de otra persona, como un
alias estable dentro de la delegación.

**`environment logs`** lee las llamadas a verbos de las ejecuciones del ambiente y, desde esta versión, las líneas
estructuradas de su runtime y su worker, las más nuevas primero. `--origin` elige el origen: `execution` (el default),
`runtime`, `worker`, o `all` para los tres. Con un solo origen la página sigue con `--cursor`; con más de uno los ítems se
mezclan por hora en una sola página que **no pagina**: si algo quedó afuera, el pie dice «truncado» y conviene acotar el
origen o la ventana. El ítem de una ejecución trae su `origin`, su hora, el `execution_id`, el `call_id`, el verbo, el
desenlace, el `error_code`, el `status` y la latencia. El del runtime y el worker es **cerrado**: `origin`, hora,
`severity`, `code`, `status`, `verb`, `execution_id`, `call_id`, `request_id` y `latency_ms`, sin `message`. Un comando
de control (`site provision`, `site publish`, `environment promote`) no aparece acá: su `execution_id` es el que se cita
al pedir ayuda, y para un despliegue lo muestra `site status`. Se filtra por
`--execution` y `--call` (los ids del sobre de error, que tienen que ser un UUID o el comando sale `64` antes de la
sesión), `--verb`, `--error-code`, `--level`, `--since`/`--until`, `--limit` y `--cursor`, con la misma ventana, el mismo
tope y el mismo piso que `events`. En `execution`, `--level` es exacto; en runtime y worker es un **mínimo**: `error`
incluye `critical`, `alert` y `emergency`. **No devuelve el texto del contenedor (`stdout`/`stderr`), el `intent`, el
`abort_reason`, el `principal` ni la `idempotency_key`, ni PII en claro o secretos**: lo que no es un campo permitido
queda afuera y se cuenta en `omitted.unstructured` (texto libre) o `omitted.foreign` (de otro servicio), y **no hay
`--follow`**: cada pedido es una página acotada. Si la vista de logs del ambiente falta, `--origin all` devuelve lo que
sí hay y avisa qué origen de Logging queda afuera, sin pedir reintentar: `environment promote` crea la vista, y el aviso
dice a quién pedirle el código de soporte si sigue faltando (no `refresh`: en prod no aplica y en un sandbox reemplaza
datos). Si la vista existe pero la plataforma no la puede leer, ni el promote ni el refresh lo arreglan: el aviso pide
reportarlo a Nouter con el código de soporte. Leer el runtime o el worker tiene **presupuesto propio**: cada página que
se le pide a Logging gasta una ficha, de 6 por minuto por delegación y 3 por minuto por persona. Si se acaba antes de la
primera página, el comando sale `69` con `RATE_LIMITED` y el `Retry-After` del servicio («Esperá N s»). Si se acaba entre
páginas, devuelve lo leído con el cursor para seguir. No conviene leerlo en un bucle.

**`environment promote --dry-run`** pide el plan de la promoción en vez de promover: corre los mismos chequeos —el estado
del ambiente, el despliegue abierto, el piso de la plataforma, la marca de CI y el paso `plan` con la verificación de la
entrega— y **no aplica nada**: no escribe el despliegue ni un evento, no migra y no lanza un build. Devuelve
`verification.ok` con su `reason` y su `detail` acotado, `would_change` y cada cambio de `changes`, así que un
`metadata_ref` que no verificaría es `200` con `verification.ok: false`, no un error. La salida del comando es `0` cuando el
plan corrió, aunque `would_change` sea verdadero: **el veredicto va en la salida y en el `--json`, no en el código de
salida**. Lleva `--reason` como el promote y no pide una elevación (es una lectura); un ambiente inexistente sigue siendo
`NOT_FOUND`, y una empresa borrada o en `deleting` también. `notes` dice cuándo la promoción necesita la aprobación de la
empresa —un delegado sobre la producción de una empresa cliente— o cuándo la empresa está suspendida. El plan tiene su
tope de 4 por minuto por delegación; la segunda lectura de `environment status` —los contract pendientes— tiene el suyo,
de 6 por minuto (feedback#105): la ficha que gasta uno ya no se descuenta del otro.

**Qué escribe cada comando** (el verbo es el que va a `verb` en el `--json` y, cuando el verbo escribe, al evento; la
elevación, lo que el servicio le pide):

| Comando | Verbo | Elevación |
| --- | --- | --- |
| `nouter-sor tenant activate` | `platform.tenant.activate` | sí |
| `nouter-sor environment create` | `platform.environment.create` | sí |
| `nouter-sor environment abandon` | `platform.environment.abandon` | sí |
| `nouter-sor environment set-client-policy` | `platform.environment.set_client_policy` | sí |
| `nouter-sor environment set-approval-client` | `platform.environment.set_approval_client` | sí |
| `nouter-sor environment refresh` | `platform.environment.refresh` | sí |
| `nouter-sor environment extend` | `platform.environment.extend` | sí |
| `nouter-sor environment point create` | `platform.environment.create_restore_point` | no |
| `nouter-sor environment point drop` | `platform.environment.drop_restore_point` | no |
| `nouter-sor environment promote` | `platform.environment.promote` | sí |
| `nouter-sor environment rollback` | `platform.environment.rollback` | sí |
| `nouter-sor environment restore` | `platform.environment.restore` | sí |
| `nouter-sor environment cancel-restore` | `platform.environment.cancel_restore` | sí |
| `nouter-sor environment request-approval` | `platform.environment.request_approval` | no |
| `nouter-sor environment revoke-approval` | `platform.environment.revoke_approval` | no |
| `nouter-sor environment resume` | el que retoma el procedimiento | sí, si el verbo retomado lo pide |
| `nouter-sor credential issue` | `platform.agent_credential.issue` | sí |
| `nouter-sor credential revoke` | `platform.agent_credential.revoke` | no: corta acceso |
| `nouter-sor control-credential issue` | `platform.control_credential.issue` | sí: entrega un secreto con el que se publica y se promueve |
| `nouter-sor control-credential revoke` | `platform.control_credential.revoke` | no: corta acceso |
| `nouter-sor site publish` | `platform.site.publish` | sí |
| `nouter-sor site rollback` | `platform.site.publish` | sí |
| `nouter-sor site provision` | `platform.site.provision` | sí |
| `nouter-sor site preview open` | `platform.site.preview` | sí |
| `nouter-sor site preview close` | `platform.site.preview_retire` | no |
| `nouter-sor site status` | — (lee `GET /v1/sites/…`) | no |
| `nouter-sor site domain status` | — (lee `GET /v1/sites/…/domains`) | no |
| `nouter-sor site domain add` | `platform.site.domain_add` | sí |
| `nouter-sor site domain rm` | `platform.site.domain_remove` | sí |
| `nouter-sor site domain canonical` | `platform.site.domain_canonical` | no |
| `nouter-sor model publish` | `platform.model.publish` | no: tiene que poder correr desde una integración |
| `nouter-sor model check` | `platform.model.check` | no |
| `nouter-sor model status` | `platform.model.publication` | no |
| `nouter-sor tenant pin` | `platform.model.publication` | no |

Las lecturas —`access`, `tenant list`, `tenant show`, `credential list`, `control-credential list`, `environment status`,
`environment events`, `environment logs`, `environment point list`, `site status`, `site domain status`— no
llaman a un verbo: leen una ruta del control y quedan en `delegate_reads`. **`releases` es local**: lee la nota y el
estado de soporte que viajan en el paquete y no usa tu sesión; `--online` sale a npm y al espejo público y, para decir qué
plataforma sirve la instalación, la consulta con tu sesión, como `tenant pin --latest --check`. **`model status`, `model publications` y `grant list` son la
excepción**: son lecturas por el camino de un verbo (`platform.model.publication`, `platform.model.publications` y
`platform.partner_member_grant.grant_list`), así que van en `verb` y cuentan en `delegate_reads`, pero
**no escriben evento** (son `calls_only`: no reservan clave, no guardan respuesta y no dejan hecho); como no escriben, **no
llevan clave de idempotencia** y volver a preguntar no repite nada.

**Lo que queda registrado**: cada verbo escribe su evento con `via` (la delegación, el cliente y si fue a mano o por una
integración) y, en la publicación, `platform.model.published`. **Las lecturas también quedan**: el control anota cada lectura
por persona, ruta y hora (`delegate_reads`), sin datos personales, y tu cliente lo ve en la actividad de *Partners* de
Nouter. Eso es lo que después se lee para saber quién hizo qué: no hace falta anotarlo aparte, y no se puede deshacer con
`logout` —el registro es de la operación, no de la sesión.

# Los errores que ves: cada código con su próximo paso

Esta página es la otra mitad de [la salida](commands.md#la-salida): el sobre trae un `code`, un `kind` y un `hint`, y acá
está qué hacer con cada uno. No reemplaza al `hint`: lo completa cuando el mensaje del servicio no alcanza.

## Cómo se lee un error

Un error de la API llega en el sobre del `--json` (`error`) o en el texto que imprime la CLI:

| Campo | Qué te dice |
| --- | --- |
| `code` | el código del catálogo; es la clave de esta página |
| `kind` | uno de los siete de abajo: qué hizo el sistema |
| `message` | qué pasó, en una frase |
| `field` | el campo que lo causó, cuando hay uno |
| `hint` | el próximo paso que escribió el servicio; si nombra un comando, es el que resuelve |
| `cli_hint` | del servicio hacia la CLI; no se interpreta a mano |
| `details` | los valores que hacen falta para decidir: límites, versiones, violaciones, candidatos |
| `stage` | dónde falló: `usage`, `auth`, `request`, `verb`, `procedure` o `transport` |
| `execution_id` | el identificador que acuñó el servicio; no se publica: para pedir ayuda va el `support_ref` |

**La regla es una:** primero se lee el `kind` para saber si el error se arregla, se espera o se reporta; después el
`details` y el `hint` para el caso concreto. Si el `code` no está en esta página, el `kind` sigue valiendo.

## Los siete `kind`

| kind | Qué hizo el sistema | Qué hacés vos |
| --- | --- | --- |
| `invalid_input` | rechazó la forma o una regla de la empresa | corregí con `field` y `hint`, y repetí |
| `forbidden` | el scope, el permiso o el estado del principal no alcanzan | pará; decile a la persona qué autorización falta, o pedíselo a Nouter |
| `conflict` | el registro cambió o la transición ya no aplica | volvé a leer y decidí de nuevo |
| `transient` | una dependencia no está disponible | el binding ya reintentó; si persiste, pedíselo a Nouter |
| `exhausted` | se acabó un presupuesto o una cuota | pará; decile a la persona, que puede ampliarlo |
| `confirmation_required` | una persona tiene que aprobar | no esperes ni reintentes: informá la aprobación y terminá |
| `internal` | un bug de la plataforma | pará; pedíselo a Nouter con el código de soporte (`support_ref`) |

## Los códigos

Los 88 códigos publicados en el catálogo que no son de regla —`published` quiere decir que tienen región en el `.d.ts`,
no que el delegado los vea—. Los que el delegado recibe y no están publicados van en C4452. Los códigos de las reglas
(`source: rule`, de tu modelo o de los módulos de la plataforma) no están acá: viajan dentro de `RULE_VIOLATION`, en
`details.violations[]` (ver [un código de tu modelo](#un-código-de-tu-modelo)).

| Código | kind | Qué pasó | Próximo paso |
| --- | --- | --- | --- |
| `AMBIGUOUS_REFERENCE` | invalid_input | `resolve` encontró varios registros que se parecen y no elige | leé `details.candidates` y elegí el `id`; repetí con ese id |
| `APPROVAL_PENDING` | confirmation_required | una persona tiene que aprobar la operación | informá `approval_id` y `approver_names` del valor y terminá; no esperes ni reintentes |
| `ATTACHMENT_LIMIT_EXCEEDED` | invalid_input | el campo de archivos del registro ya tiene su máximo (`details.max_count`) | corregí: sacá uno del registro con `core.file.detach_file` antes de adjuntar otro (el archivo no se borra), o pedí que suban el tope en la declaración del campo |
| `ATTEMPT_EXPIRED` | invalid_input | el intento de login o del step-up venció: el código ya no se canjea | volvé a correr `nouter-sor login` y completá el ingreso nuevo; el step-up, repetilo con `nouter-sor elevate` |
| `ATTENDANCE_POLICY_NOT_VISIBLE` | forbidden | una fila de la que se deriva el valor existe y no la podés ver | pedíselo a Nouter: el permiso de esa fila no se arregla desde la CLI |
| `BUDGET_EXCEEDED` | exhausted | se acabó el presupuesto de la ejecución o del evento raíz | esperá o partí el trabajo: `details.unit`, `details.limit` y `details.used` dicen cuánto |
| `BUSINESS_CALENDAR_INVALID` | invalid_input | el calendario que nombró un `business_add` o un `business_elapsed` de un trigger de la fila no existe, está archivado o su configuración no es válida; no se escribió nada | corregí `field` en la fila (o el calendario que referencia) y repetí la operación; `details.trigger` dice qué trigger lo leyó y `details.reason` si faltó o era inválido |
| `BUSINESS_MINUTES_OUT_OF_RANGE` | invalid_input | el `minutes` que un trigger de la fila resolvió para un `business_add` queda fuera del rango permitido; no se escribió nada | corregí `field` en la fila: es un entero dentro del rango que dicen `details.limit_low` y `details.limit_high`; `details.trigger` dice qué trigger lo leyó |
| `CHECKSUM_MISMATCH` | invalid_input | los bytes subidos no coinciden con el `sha256` que declaró `request_upload` | corregí: subí los mismos bytes, o pedí otra subida con el hash correcto; `details.declared` y `details.computed` dicen cuáles |
| `CHILD_LIMIT_REACHED` | exhausted | el registro al que apunta `field` ya tiene el máximo de hijos | leé `details.relation` y `details.root`; un hijo anterior vuelve restaurándolo, y si el tope no alcanza, pedíselo a Nouter |
| `CHILD_MINIMUM_NOT_MET` | invalid_input | el alta de una relación anidada no trae el mínimo de hijas que su declaración exige (`min_children`); no se escribió nada | corregí la entrada con `field` y `details`: mandá al menos `details.min_children` filas en esa relación o ruta y repetí (`details.counted` dice cuántas llegaron) |
| `CONFIGURATION_MISSING` | conflict | la escritura necesita una configuración que no cierra: la sociedad del `legal_entity` no tiene su moneda funcional (o el `ref` es nulo), o la moneda de gestión del catálogo y la clave `core.management_currency` no son la misma, faltan o no es un código de tres letras (`details.reason` dice cuál) | corregí esa configuración —la moneda funcional de la sociedad, o la clave y la fila `is_management` del catálogo— y repetí la misma escritura con la misma `--idempotency-key`; es de la empresa y no toma un default |
| `CONFLICT_IN_FLIGHT` | conflict | otra ejecución tiene el registro, la clave o el sujeto | repetí con la misma `--idempotency-key` cuando la otra termine; leé `details.blocked_on` |
| `DEPENDENCY_UNAVAILABLE` | transient | una dependencia de la plataforma no contesta o no está configurada (el `hint` dice cuál) | repetí con la misma `--idempotency-key` después de `retry_after_ms`; si el `hint` dice que falta una clave o una configuración, pedíselo a Nouter; el estado del servicio está en https://status.nouter.ai |
| `DEV_CREDENTIAL_LIMIT` | exhausted | la persona ya tiene tres credenciales de desarrollo activas en esta instalación; la cuarta no se emite y no se revoca ninguna sola | informá: revocá una activa con `nouter-sor dev-credential revoke <id>` (las activas salen de `nouter-sor dev-credential list`) y volvé a emitir; una credencial dura 12 horas desde la emisión y 2 horas sin uso |
| `DUPLICATE_SUSPECTED` | conflict | ya existe un registro con la misma clave natural | leé `details.id` o `details.ids` y usá ese registro; si no lo ves, pedíselo a Nouter |
| `EACH_CHILD_INVISIBLE` | forbidden | una fila viva de la relación del `inTx.each` no es visible para quien llama o no se puede bloquear con `for update`; no se escribió nada | pedíselo a Nouter: `details.trigger` y `details.relation` dicen cuál es; no hay cuentas ni ids que corregir |
| `EACH_ROWS_LIMIT_EXCEEDED` | invalid_input | el `inTx.each` del trigger recorrería más filas vivas de la relación que el `max_rows` de la llamada; no se escribió nada | corregí la llamada o la declaración: `details.trigger`, `details.relation`, `details.verb`, `details.matched` y `details.max_rows` dicen cuánto; no trunca |
| `EACH_SCAN_LIMIT_EXCEEDED` | invalid_input | el `inTx.each` del trigger leería más filas vivas de la relación que el techo de lectura; no se bloqueó ni escribió nada | corregí la relación o acotá la escritura: `details.trigger`, `details.relation` y `details.max_scan` dicen cuál; no hay una cuenta de vivas que ajustar |
| `ENV_MISMATCH` | conflict | el `env` que pasaste no es el del servidor | corregí el ambiente: el que sirve el servidor está en la descripción de la tool; `nouter-sor environment status <empresa> <ambiente>` lo muestra |
| `ENVIRONMENT_EXPIRED` | forbidden | el ambiente llegó a su vencimiento y la instalación lo pausó (`pause_on_expiry`): todo verbo, lectura incluida, contesta este código; `details.expired_at` es cuándo venció y `details.delete_after` cuándo se borra solo (nulo si no se borra solo: sin borrado automático, sin pausa, protegido o sin vencimiento propio) | corregí: si lo emitió tu delegación `operate` vigente, revivilo con `environment extend` y una fecha futura (`--expires-at`); si no, pedíselo a Nouter (un operador lo revive con `environment extend`). Mientras siga `expired` revive aunque pase la gracia; si está en borrado (`deleting`) o borrado (`deleted`), `environment extend` contesta `ENVIRONMENT_DELETED` y no hay vuelta |
| `EXCHANGE_RATE_MISSING` | conflict | no hay tasa para el par y la fecha de la conversión dentro de la ventana de la política (ni por el pivote), el calendario está archivado, una moneda no está en el catálogo o la tasa da cero (`details.reason`, `details.from`, `details.to`, `details.on`) | informá el par y la fecha de `details` para que se cargue la tasa, y repetí la misma escritura con la misma `--idempotency-key`; no es una dependencia caída y reintentar no la carga |
| `EXPAND_FAILED` | invalid_input | la expansión del verbo falló en una ocurrencia | corregí la ocurrencia que nombran `details.entity`, `details.occurrence`, `details.cause` y `details.field`, y repetí |
| `EXTERNAL_ACCESS_BATCH_ASSEMBLER_ONLY` | invalid_input | el lote lo arma una persona o un agente, y el pedido llegó con un servicio, una integración, un operador o un externo | corregí: armá el lote desde la sesión de una persona; si es una integración la que tiene que armarlo, pedíselo a Nouter |
| `EXTERNAL_ACCESS_BATCH_CAP` | invalid_input | el lote pasaría su tope de filas: guarda hasta 100 y se envía con entre 1 y 100 | corregí con `details.row_count` y `details.limit`: agregá o sacá filas, o abrí otro lote con las que sobran; al agregar o enviar, nada cambió |
| `EXTERNAL_ACCESS_BATCH_NO_CONTACT` | invalid_input | una fila del lote no tiene a quién invitar: la persona no tiene un email primario activo | corregí: cargá el email primario de la persona y volvé a agregar la fila; la fila vuelve en `rejected` con este código y las demás siguen |
| `EXTERNAL_ACCESS_BATCH_STATE` | conflict | el lote no está en un estado que el verbo acepte | leé `details.from`, el estado actual, y elegí el verbo que ese estado admite: `add_rows` y `submit` piden `draft`, `cancel` pide `draft`, `submitted` o `approved` |
| `FAN_OUT_FAILED` | invalid_input | la proyección no pudo materializar una fila | corregí la fila que nombran `details.fan_out`, `details.row`, `details.cause` y `details.field`, y repetí |
| `FAN_OUT_LIMIT_EXCEEDED` | invalid_input | la fuente de la proyección leyó más filas que su `max_rows` | corregí la declaración: más `max_rows` o una fuente más angosta, y verificá con `nouter-sor model check --commit <sha>` |
| `FIELD_NOT_EDITABLE` | invalid_input | el estado actual no permite escribir ese campo | leé `details.editable_now`; el cambio de estado va por una transición, no por el `update` |
| `FILE_NOT_COMMITTED` | conflict | el archivo no está aceptado todavía, o ya no se puede leer (`details.status`) | leé `details.status`: si es `pending` o `scanning`, subí los bytes y adjuntá el archivo con `attach_file`; si es `deleted`, `purged`, `infected` o `quarantined`, no vuelve: una subida nueva es un archivo nuevo |
| `FILE_TOO_LARGE` | invalid_input | el archivo pasa el tope de tamaño del campo (`details.size` contra `details.max_size`) | corregí: subí un archivo más chico, o pedí que suban el tope en la declaración del campo |
| `FORBIDDEN` | forbidden | el permiso del verbo dijo que no | leé `field` y `details`; si la autorización no es tuya, pedíselo a Nouter |
| `GATEKEEPER_CONTEXT_FORBIDDEN` | invalid_input | un cliente que no es del gatekeeper mandó `Nouter-Gatekeeper-Context`; la puerta lo rechazó antes del verbo | corregí: no mandes el encabezado desde un cliente que no es del gatekeeper; el encabezado no autoriza nada y solo lo usa el gatekeeper |
| `GATEKEEPER_CONTEXT_INVALID` | invalid_input | `Nouter-Gatekeeper-Context` no parsea o no coincide con el `client` del token o con la `Idempotency-Key`; el log guarda largo, sha256 y miembro, nunca el crudo | corregí el encabezado: un Dictionary con `client`, `tenant` y `binding`, y `action` solo si es igual a la `Idempotency-Key`; cada miembro usa el charset `[A-Za-z0-9._:-]` |
| `GATEKEEPER_CONTEXT_REQUIRED` | invalid_input | una llamada de `soradmin` a un verbo llegó sin `Nouter-Gatekeeper-Context` | corregí: mandá el encabezado con `client`, `tenant` y `binding`; `action` es opcional y, si va, tiene que ser igual a la `Idempotency-Key` |
| `GRANT_LIMIT_REACHED` | exhausted | el sujeto ya tiene el máximo de concesiones activas | esperá a que venza una, o pedíselo a Nouter para revocar una |
| `IDEMPOTENCY_KEY_REUSED` | conflict | la misma clave se usó con otro pedido, o en un cliente del gatekeeper el `actionId` del contexto ya lo usó ese cliente (aunque la clave de idempotencia haya vencido); en un sitio (`details.reason: "used_on_site"`), además, ya la usó un comando anterior: otra persona, la misma desde otro cliente (la CLI y después el MCP) o hace más de 7 días | corregí la `--idempotency-key`: una clave es de un pedido exacto; usá una nueva, aleatoria, para el nuevo, y no repitas un `actionId` del contexto en el mismo cliente. En un sitio no la reuses: el servidor la rechaza cuando el comando encola un despliegue o escribe una versión o un preview |
| `IMPORT_ONLY_ARGUMENT` | invalid_input | el campo solo lo puede mandar la importación, con una corrida válida, y este pedido no la trae | corregí el pedido: sacá ese campo de la entrada; el valor llega con el archivo de la corrida, y la importación lo escribe por vos |
| `IMPORT_REQUESTER_WITHOUT_PARTY` | invalid_input | el archivo es de una importación (`purpose: import_staging`) y la persona por la que actuás todavía no tiene parte | corregí: creá la parte de esa persona y repetí el `request_upload`; el archivo es de su parte, no de la tuya |
| `IMPORT_ACTIVE_LIMIT` | exhausted | la persona ya tiene tres corridas activas, o el ambiente diez | informá: terminá o cancelá una corrida y volvé a intentar; `details.scope` y `details.limit` dicen cuál tope se llenó |
| `IMPORT_ENTITY_NOT_IMPORTABLE` | invalid_input | la entidad del verbo mapeado no declara `import` | corregí el mapeo con `details.row_type` y `details.entity`; si la entidad tiene que admitir importación, pedíselo a Nouter |
| `IMPORT_FILE_EXPIRED` | invalid_input | el archivo de staging venció y la rutina ya lo purgó | corregí: subí el archivo de nuevo (el staging dura siete días) y arrancá una corrida nueva con ese `file_id` |
| `IMPORT_FILE_NOT_FOUND` | invalid_input | el archivo no existe, no está comprometido o es de otra persona | corregí `file_id`: subí el archivo con la sesión de esta persona y esperá a que quede comprometido; las tres fallas dan el mismo código |
| `IMPORT_FILE_NOT_STAGING` | invalid_input | el archivo no se subió como staging de importación | corregí `file_id`: una corrida usa el archivo de una subida de staging, no el adjunto de un registro |
| `IMPORT_FORMAT_INVALID` | invalid_input | el `format` declarado no es el del archivo | corregí `format`: `csv` y `json` son los únicos, y `details.mime` dice qué es el archivo |
| `IMPORT_HISTORY_NOT_DECLARED` | invalid_input | el mapeo escribe una fecha que la entidad no declara en `import.history` | corregí el mapeo: quitá esa columna o pedíselo a Nouter, que la entidad la declare |
| `IMPORT_HISTORY_NOT_IN_CREATE` | invalid_input | un campo de `import.history` no lo escribe el verbo mapeado | corregí el mapeo: el verbo elegido tiene que escribir cada fecha histórica, o pedíselo a Nouter |
| `IMPORT_ROW_ENDED_UNSUPPORTED` | invalid_input | una fila de alta trae un campo de la historia import-only de la entidad y el `create` no lo escribe: ese campo viaja por la transición que escribe la fecha | corregí el mapeo: sacá esa columna del `row_type` de alta y mandala por el `row_type` de la transición; el `field` del error dice cuál |
| `IMPORT_IN_PROGRESS` | conflict | otra corrida del mismo `source_system` está aplicando el mismo id de origen | esperá a que la otra corrida termine, leé su estado y repetí |
| `IMPORT_MAPPING_INVALID` | invalid_input | el mapeo no cierra: un verbo que no existe, una columna que no es entrada de su verbo o un `row_type` mal formado | corregí con `details.row_type`, `details.column` y `details.field`, y repetí |
| `IMPORT_MISSING_FIELD` | invalid_input | una entrada obligatoria del verbo no está cubierta por el mapeo | corregí: sumá la columna que cubre `field` y repetí |
| `IMPORT_PRINCIPAL_KIND` | forbidden | un servicio, una integración o un externo intentó arrancar una corrida | informá: una importación corre con la autoridad de una persona; que la arranque ella desde su sesión |
| `IMPORT_SCOPE_DENIED` | forbidden | faltan scopes de los verbos, clases de campo o expansiones que el mapeo va a llamar | pedíselo a Nouter: `details.scopes` lista los que faltan y el rol que los concede |
| `IMPORT_SOURCE_ID_CONFLICT` | conflict | el id de origen ya está mapeado a otra fila y el `on_existing` es `fail` | leé `details.id`: elegí `skip` o `update` para ese `row_type`, o corregí el archivo, y repetí |
| `IMPORT_SOURCE_SYSTEM_NOT_OWNED` | forbidden | el `source_system` está registrado a otra unidad | pedíselo a Nouter: liberá el `source_system` con `core:import_any_source`, o usá la unidad que lo registró |
| `IMPORT_UNIT_REQUIRED` | invalid_input | un `apply` llegó sin `unit_id` | corregí: pasá la unidad donde se escriben las filas; el seco puede omitirla |
| `IMPORT_UNMAPPED_COLUMN` | invalid_input | una columna del archivo no está mapeada ni marcada `ignore` | corregí el mapeo con `details.column`: mapeala a una entrada del verbo, o marcala `ignore` |
| `IMPORT_UNRESOLVED_REFERENCE` | invalid_input | una referencia del archivo no se pudo resolver | corregí el mapeo o la fila con `details.field` y `details.row_number`; el alias por `source_system` la resuelve dentro de la corrida |
| `IMPORT_VERB_REQUIRES_APPROVAL` | invalid_input | el verbo mapeado pide una aprobación o una confirmación | corregí el mapeo: una corrida no abre aprobaciones; usá un verbo sin aprobación |
| `INSUFFICIENT_SCOPE` | forbidden | el scope que pide el verbo no es tuyo en este ambiente | pedíselo a Nouter: `details.required_scope` y `details.cause` dicen qué falta y por qué |
| `INTERNAL` | internal | una invariante de la plataforma se rompió | pedíselo a Nouter con el código de soporte (`support_ref`); el estado del servicio está en https://status.nouter.ai |
| `INVALID_ARGUMENT` | invalid_input | la validación de la forma rechazó la entrada | corregí `field` con lo que dice `hint` y repetí |
| `INVALID_TOKEN` | invalid_input | el token no se aceptó: falta, no vale o la sesión venció | volvé a entrar con `nouter-sor login` |
| `INVALID_TRANSITION` | conflict | el estado actual no admite la transición | leé `details.allowed_from` y las transiciones que publica `inspect`, y elegí la que corresponda |
| `LEGAL_RETENTION_ACTIVE` | forbidden | la evidencia del sujeto sigue bajo una retención legal y la purga no corre (`details.retained_until`, nula si no tiene plazo) | esperá: no reintentes antes de `details.retained_until`; con la fecha nula, la evidencia se conserva y no hay nada que hacer |
| `NESTED_CHILDREN_LIMIT_EXCEEDED` | invalid_input | un alta con hijas anidadas (`create.children`) pasa de 500 filas contando la raíz, las hijas y las nietas; no se escribió nada | leé `details.rows` y `details.limit` y mandá menos filas en la llamada; cada relación conserva su propio tope de hijos (`CHILD_LIMIT_REACHED`) |
| `NOT_FOUND` | invalid_input | el id no existe o no es visible para vos | leé el `field` y resolvé el id con un `find` del MCP; los ids salen de las lecturas |
| `PARTY_HIERARCHY_CYCLE` | invalid_input | el padre metería el registro dentro de su propio subárbol | corregí el padre que dice `field`; una jerarquía no tiene ciclos |
| `PARTY_MERGE_LIVE_EMPLOYMENTS` | invalid_input | las dos personas del merge tienen un empleo vivo en RRHH y unirlas chocaría con el único de empleo por persona y empleador; no se escribió nada | corregí: pedile a RRHH que resuelva los empleos vigentes antes de unir; los ids vienen en `details` solo si tenés `hr:read_employment` |
| `PRINCIPAL_SUSPENDED` | forbidden | el usuario o la credencial no está activo, o la revocación es posterior al instante de autenticación (`details.reason` dice cuál) | leé el `hint` y `details.reason`: si la sesión está revocada, volvé a entrar con `nouter-sor login --paste`; si la credencial o el usuario no están activos, pedíselo a Nouter |
| `RATE_LIMITED` | transient | se pasó la cuota de intentos de una ventana (`details` dice cuál) | esperá `retry_after_ms` y repetí con una `--idempotency-key` nueva: con la misma vuelve el rechazo guardado; pedir de nuevo antes no levanta el bloqueo |
| `READ_ONLY_FIELD` | invalid_input | el campo lo deriva la plataforma y no se escribe | corregí el pedido: `field` es derivado (la `version`, los timestamps) |
| `RESPONSE_TOO_LARGE` | invalid_input | una respuesta superó el tope de tamaño, o la lectura superó su techo de tiempo (`details.reason: cost`) | corregí la consulta: menos `fields`, filtros más angostos o paginación, y repetí; con `reason: cost` y una lectura que ya es angosta, la base está cargada: reintentá más tarde, no en un bucle |
| `RESTRICTED_BY_REFERENCES` | conflict | hay filas vivas que referencian esta y el archive las dejaría colgadas | leé `details.references` y resolvé esas filas primero; el `hint` dice qué hacer con ellas |
| `RULE_VIOLATION` | invalid_input | varias reglas de tu modelo rechazaron la transición | leé `details.violations[]`: cada una trae su `code`, `field` y `hint`; corregí y repetí |
| `SANDBOX_CRASHED` | internal | el sandbox murió por algo ajeno a tu script | repetí la ejecución con la misma `executionKey`; si vuelve, pedíselo a Nouter con el código de soporte (`support_ref`) |
| `SANDBOX_RUNTIME_ERROR` | invalid_input | tu script lanzó algo que no es un `ApiCallError` | corregí el script con `details.line` y `details.stack`, y repetí |
| `SEGREGATION_OF_DUTIES` | forbidden | el aprobador es la misma persona que pidió la aprobación | pedíselo a Nouter: la aprobación necesita otro aprobador |
| `SETTING_NOT_WRITABLE` | invalid_input | la `key` no es una clave escribible de la declaración | corregí `key`: solo se escribe la lista de claves con `write` en el manifest (hoy las tres de `crm` con `crm:write_setting` y las dos de `party` con `party:write_setting`); una clave inexistente, con otras mayúsculas o declarada sin `write` contestan lo mismo |
| `STALE_VERSION` | conflict | el `expected_version` no es la versión actual | leé `details.current_version` y repetí la escritura con ese `expected_version` |
| `STORAGE_QUOTA_EXCEEDED` | exhausted | el almacenamiento de archivos del ambiente se llenó (`details.resource`: `bytes` u `objects`), o la persona ya tiene sus stagings de importación vivos (`stagings`), y no se reservó nada; un llamador interno ve además `details.used` y `details.limit` | informá a la persona: no se reservó nada, y se libera borrando archivos con `core.file.delete_file` o si el administrador de archivos sube la cuota; un staging se libera borrándolo |
| `SUBJECT_ERASED` | invalid_input | el sujeto del registro se suprimió y su clave ya no vuelve | pedíselo a Nouter: el registro no se restaura desde la CLI |
| `TIMEOUT` | transient | el resultado de una escritura quedó desconocido | repetí con la misma `--idempotency-key`: el binding ya reintentó y la clave evita duplicar |
| `TYPE_ERROR` | invalid_input | el script no compiló contra los tipos o usa `import`/`require` | corregí `details.diagnostics[]` (línea, columna y mensaje) y repetí con la misma `executionKey` |
| `UNSUPPORTED_MEDIA_TYPE` | invalid_input | el campo no acepta ese tipo (`details.allowed`), los bytes no son del tipo declarado (`details.reason`), o la política del ambiente exige un escaneo que el archivo de staging no puede hacer (`details.reason: scan_required`) | corregí: subí un tipo de `details.allowed`, o el archivo tal cual es; un `text/plain` va en UTF-8 y sin bytes NUL; si pide escaneo, pedile al administrador de archivos que lo deje apagado para las importaciones |
| `VERB_NOT_AVAILABLE` | forbidden | el verbo está declarado, pero el kernel de este ambiente no lo sirve | pedíselo a Nouter: `details.needs` dice qué falta y el verbo no corrió |
| `team_has_assigned_rows` | invalid_input | la cola todavía tiene registros asignados y no se archiva | leé `details` y reasigná o cerrá esas filas antes de archivar; si no las ves, pedíselo a Nouter |

`FIELD_FORBIDDEN` no es un código publicado (no tiene fila arriba): sale cuando un campo `pii` pide un scope que el cliente
no tiene. En un archivo, `filename` pide `core:read_sensitive_file`, que concede `sor.member`; con ese rol, subir, leer y
descargar un archivo con nombre funciona.

## Un código de tu modelo

Los códigos de las reglas de tu declaración **no son filas de la tabla de arriba**: son del modelo de cada empresa y
cambian con su repo. Viajan dentro de `RULE_VIOLATION`:

```json
{
  "code": "RULE_VIOLATION",
  "kind": "invalid_input",
  "message": "…",
  "details": {
    "violations": [
      { "code": "OPEN_QUOTES", "field": null, "hint": "…" }
    ]
  }
}
```

`details.violations[]` trae una entrada por regla que rechazó la operación, con su `code`, su `field` y su `hint`. Si
rechaza **una sola** regla, el sobre lleva el código de esa regla y sus `details`, no `RULE_VIOLATION`. La corrección es
de la entrada que estás escribiendo: se corrige el registro y se repite. Solo si la regla está **mal declarada** se
cambia en la declaración del modelo de la empresa y se publica con `nouter-sor model publish`; la CLI no conoce esos
códigos de antemano.

## Los rechazos con un motivo

`DEPENDENCY_UNAVAILABLE`, `FORBIDDEN`, `RATE_LIMITED` y `NOT_FOUND` llevan `details.reason` cuando el motivo es
conocido; la sesión suma `INVALID_ARGUMENT`. Hay cinco familias.

**El plan de promoción** (`environment promote`, 20 motivos). El comando que los evita es el mismo: se corrige lo que
falta y se vuelve a pedir el plan con
`nouter-sor environment promote <empresa> <ambiente> <commit>+<sha> --dry-run --reason "…"`.

| reason | Qué pasó |
| --- | --- |
| `no_ci_release` | el commit de la empresa no tiene una entrega con la marca de CI |
| `no_main_build` | el commit no tiene build de `main` |
| `not_on_main` | el commit no está en `main` |
| `not_published` | la empresa no publicó ese modelo |
| `platform_below_floor` | el SHA de la plataforma está debajo del piso de la empresa |
| `platform_unknown` | el SHA de la plataforma no se conoce |
| `platform_not_served` | el SHA de la plataforma no lo sirve este plano de control: Nouter subió la plataforma después de que se compuso esa entrega. La flota recompone y promueve la entrega que el ambiente sirve, por anillos; esperá tu anillo o consultá a tu contacto de Nouter. Para un cambio nuevo, publicá contra la plataforma servida y promové el ref que imprime `model status --metadata-ref` ([cuando Nouter sube la plataforma](commands.md#cuando-nouter-sube-la-plataforma)) |
| `served_platform_too_old` | el ambiente sirve hoy una plataforma anterior a la ola A2 y el destino trae la compuerta de actualización humana: promové primero una entrega con la ola A2 y reintentá después |
| `release_unverified` | la entrega no recompone con este árbol |
| `chain_hash_mismatch` | el hash de la cadena no coincide |
| `platform_contract_pending` | falta aplicar el contrato de la plataforma |
| `contract_pending` | falta aplicar el contrato del modelo |
| `contract_not_last` | el contrato no es el último de la cadena |
| `site_slug_retired` | el slug del sitio se retiró |
| `site_audience_changed` | la audiencia del sitio cambió |
| `role_content_conflict` | la entrega cambia el contenido de un rol de empresa (`ext.*`) que tiene asignaciones que cuentan |
| `base_modules_invalid` | las etiquetas de módulos de la imagen servida no cierran: falta una del par, están mal formadas, fuera de la clausura o desordenadas, o no coinciden con su hash |
| `declared_narrowing_disabled` | la empresa declara menos módulos que los que compone la plataforma y el angostamiento de la declaración todavía no se sirve |
| `module_exposure_breaking` | un módulo deja de exponerse y sus tablas tienen filas en el destino: no se borran datos |
| `client_scopes_undeclared` | un scope de la política de clientes nombra un módulo que la entrega no declara |

**La entrega que se pide** (`ReleaseRefusal`, 4 motivos; son los primeros cuatro del plan). También los evita una entrega
buena: `nouter-sor environment promote` la busca y los nombres dicen qué falta.

| reason | Qué pasó |
| --- | --- |
| `no_ci_release` | no hay entrega con la marca de CI |
| `no_main_build` | no hay build de `main` |
| `not_on_main` | el commit no está en `main` |
| `not_published` | el modelo no se publicó |

**Los literales sueltos del modelo.** Cada uno se evita con el comando de su fila; el archivo y la línea quedan
versionados en el test de la guía, para que el nombre no cambie en silencio.

| reason | Cuándo | El comando que lo evita |
| --- | --- | --- |
| `release_not_found` | el ambiente no tiene una entrega registrada, o la que sirve no está en el registro | pedíselo a Nouter |
| `model_source_github` | la empresa lee su modelo del repo que no es este camino | se publica con el build de `main` del repo de la empresa; pedíselo a Nouter si no tenés ese camino |
| `publish_rate_limited` | se pasó el tope de publicaciones por hora | `nouter-sor model publish --commit <sha> --reason "…"` |
| `publish_in_flight` | ya hay dos builds de publicación en vuelo | `nouter-sor model publish --commit <sha> --reason "…"` |
| `publish_retry_exhausted` | un mismo commit y digest ya usó sus builds del día | `nouter-sor model publish --commit <sha nuevo> --reason "…"` |
| `publish_retry_wait` | falta esperar entre reintentos de la misma publicación | `nouter-sor model publish --commit <sha> --reason "…"` |
| `publish_rate_unavailable` | no se pudo contar el tope de publicaciones de la empresa: la base de control no está disponible | esperá un poco y repetí; es transitorio |
| `upload_missing` | la fuente que publicó el modelo no está | `nouter-sor model publish --commit <sha> --reason "…"` |
| `build_queue_expired` | el build del ensayo venció en la cola sin arrancar | `nouter-sor model check --commit <sha> --reason "…"` |
| `check_objects_missing` | el ensayo no dejó los objetos que el control lee | `nouter-sor model check --commit <sha> --reason "…"` |
| `check_objects_stale` | el ensayo es de otro digest | `nouter-sor model check --commit <sha> --reason "…"` |
| `check_build_queued` | el build del ensayo sigue en la cola | `nouter-sor model check --commit <sha> --reason "…"` |
| `check_build_timeout` | el build del ensayo no terminó a tiempo | `nouter-sor model check --commit <sha> --reason "…"` |
| `check_build_unavailable` | el build del ensayo no se pudo disparar | `nouter-sor model check --commit <sha> --reason "…"` |
| `check_build_failed` | el build del ensayo falló y no dejó veredicto | `nouter-sor model check --commit <sha> --reason "…"` |
| `accepted_history_unavailable` | el historial aceptado no está disponible | `nouter-sor model check --commit <sha> --reason "…"` |
| `production_requires_operator` | un delegado no opera el ambiente de producción de una empresa real | pedíselo a Nouter |
| `judge_busy` | el juez del ensayo no contestó a tiempo | `nouter-sor model check --commit <sha> --reason "…"` |
| `runner_failed` | el runner falló después de que el modelo arrancó; el reintento no es automático | `nouter-sor model check --commit <sha> --reason "…"` |

**El alta y el aborto de un ambiente.** `platform.environment.abandon` contesta `FORBIDDEN` con `details.reason` cuando
el ambiente no es un alta caída que ese principal pueda abortar; `platform.environment.create` contesta
`INVALID_ARGUMENT` con `details.reason` cuando el ambiente nacería con un modelo que una base vacía no puede migrar.
`platform.environment.refresh` contesta `FORBIDDEN` con `environment_protected` cuando el ambiente o su empresa están
protegidos, y el `environment delete` del operador contesta lo mismo antes de su confirmación.

| reason | Cuándo | El comando que lo evita |
| --- | --- | --- |
| `issued_by_another_delegation` | el sandbox lo emitió el operador, otro partner, el alta de un paquete por defecto (no tiene procedencia de una delegación), o una delegación tuya que venció y se renovó (la renovación es otra fila) | pedíselo a Nouter: lo abandona el operador, con el mismo `environment abandon`; si es un lugar del paquete a mitad de camino, se repite el alta con su misma `--idempotency-key` |
| `not_extendable` | `environment extend` sobre la producción o sobre un sandbox del paquete, que no tiene vencimiento propio | no lo extiendas: lo que corta es la delegación y la extiende Nouter; para un sandbox propio, usá uno que haya emitido tu delegación `operate` vigente |
| `environment_protected` | el ambiente o su empresa están protegidos: `abandon`, `refresh` y `delete` (aun con la confirmación) no operan sobre un ambiente protegido ni sobre los de una empresa protegida; el `hint` dice cuál de los dos lo está | pedíselo a Nouter: un operador desprotege el ambiente o la empresa, o borra el ambiente protegido con la confirmación de `environment delete` |
| `platform_not_tree` | el ambiente nacería con una entrega de la empresa y una base vacía solo se migra al árbol de este servicio | `nouter-sor environment create <empresa> <ambiente> --type sandbox_empty --reason "…"` sin `--image`: nace con la plataforma servida; o un sandbox_full desde producción, que ya trae el modelo |

**El tope de sandboxes propios.** `environment create` con tres sandboxes vivos de tu delegación contesta `BUDGET_EXCEEDED` con `details.unit` «delegate_sandboxes», `details.limit: 3` y `details.window: live`; los del paquete por defecto no cuentan. Crear con un nombre que ya existe —incluido un `sbx-1` del paquete— contesta `DUPLICATE_SUSPECTED` con el identificador del ambiente que ya existe: no lo repitas, leelo o elegí otro nombre (para volver a copiar producción, `environment refresh`).

**El sitio.** `site test-person create` y `site agent-link set` contestan `FORBIDDEN` con `details.reason: site_not_active` cuando el sitio no está `active`: si falta el alta, corré `nouter-sor site provision` (deja el sitio `active` en el control); si está activo en el control pero falta la fila `site.Site` en el ambiente, creá y activá `site.site.create` y `site.site.activate` (rol `site.admin`), y repetí. En `site test-person list`, una persona `failed (site_not_active)` dice que el sitio no está activo en el ambiente: activá `site.Site` y volvé a crear la persona.

**Las aprobaciones de los ambientes.** El delegado las recibe al correr `promote`, `rollback`, `set-client-policy` o
`restore` sobre la producción de una empresa cliente, y al pedir, mirar o retirar una aprobación. El motivo dice si
falta pedirla, si la empresa todavía no decidió, si el ambiente cambió desde el pedido o si la aprobación ya se usó. El
comando que las evita es `nouter-sor environment approvals <empresa>` para leer el estado, y
`nouter-sor environment request-approval …` para pedir una; la acción se repite con `--approval-id`.

| reason | Cuándo | El comando que lo evita |
| --- | --- | --- |
| `approval_required` | la producción de una empresa cliente pide una aprobación y la acción no llevó el id | `nouter-sor environment request-approval …`, y repetí la acción con `--approval-id` |
| `approval_not_approved` | la aprobación existe pero la empresa todavía no la aprobó, la rechazó o la retiró | `nouter-sor environment approvals <empresa>` y esperá la decisión; no reintentes la acción |
| `approval_expired` | la aprobación venció | `nouter-sor environment request-approval …` de nuevo |
| `approval_stale` | el ambiente o la acción cambiaron desde que se pidió | `nouter-sor environment request-approval …` con el cambio de ahora |
| `approval_consumed` | la aprobación ya se usó en otra corrida | `nouter-sor environment request-approval …` para el próximo cambio |
| `approval_auth_stale` | el step-up de la persona que decide está viejo o adelantado | pedíselo a Nouter: la persona vuelve a entrar y decide |
| `approval_approver_unresolved` | quien decidió no resuelve a una persona activa de la plataforma | pedíselo a Nouter |
| `approval_decided_via_mismatch` | la forma de decidir no condice con el principal o con el estado | pedíselo a Nouter |
| `already_decided` | la solicitud ya no está pendiente, o la aprobación ya no está aprobada | `nouter-sor environment approvals <empresa>` y leé el estado; no reintentes |
| `approval_exists` | ya hay una solicitud viva para ese ambiente y esa acción | `nouter-sor environment approvals <empresa>` y usá la que está |
| `approval_not_requester` | no sos quien pidió, o quien decide es quien pidió | pedíselo a Nouter: solo el solicitante retira lo suyo |
| `operator_cannot_approve` | el operador intentó aprobar, y solo puede rechazar | pedíselo a Nouter: la empresa decide |
| `approval_not_company_member` | quien decide no es una persona activa y miembro de la empresa | pedíselo a Nouter |
| `approval_partner_approver` | quien decide es de la unidad de operadores de un partner | pedíselo a Nouter: decide la empresa |
| `production_requires_operator` | un delegado no opera la producción de una empresa real por esta etapa | pedíselo a Nouter |

**La sesión.** El `login` de la CLI y el step-up devuelven `FORBIDDEN`, `INVALID_ARGUMENT` o `DEPENDENCY_UNAVAILABLE` con
`details.reason` cuando el motivo es conocido. El comando que los evita es `nouter-sor login`; el step-up es
`nouter-sor elevate` (o lo dispara la CLI sola cuando un comando elevado lo pide). En una terminal remota los dos usan el
flujo de dispositivo: link y código corto, que la persona tipea en la página. Si la persona rechaza el ingreso o el
step-up, sale `77`; si el pedido remoto vence a los 10 minutos, `75`.

| reason | Qué pasó | Qué hacer |
| --- | --- | --- |
| `attempt_expired` | el intento de login o del step-up venció: el código ya no se canjea | volvé a correr `nouter-sor login` y completá el ingreso nuevo; el step-up, repetilo con `nouter-sor elevate` |
| `client_not_allowed` | el cliente con el que la CLI inicia el login no puede abrir sesión en esta instalación | actualizá la CLI a la última publicada con `nouter-sor releases`; si sigue, pedíselo a Nouter |
| `elevate_attempts` | la sesión ya abrió cinco step-ups en diez minutos y el tope la frenó; no se aplicó ninguno | terminá o descartá el step-up abierto, esperá diez minutos y volvé a intentar |
| `missing_id_token` | la identidad contestó el canje sin el token de identidad, así que no hay a quién atar la sesión | volvé a entrar con `nouter-sor login`; si se repite, pedíselo a Nouter |
| `passkey_required` | la cuenta tiene una passkey activa o la instalación la exige, y el step-up no la usó | actualizá la CLI con `nouter-sor releases` y repetí `nouter-sor elevate`; confirmá con tu passkey o un código de respaldo |
| `redirect_not_allowed` | el servidor todavía no acepta la página de vuelta del login o del step-up (una instalación anterior a la página `cli/callback`); la CLI reintenta sola una vez con el loopback | si igual sale, actualizá la CLI a la última publicada con `nouter-sor releases`, o avisá a soporte |
| `remote_login_disabled` | la organización tiene apagado el login remoto de la CLI en esta instalación | entrá desde una máquina local con navegador o pedile a tu contacto de Nouter que revise la política de la organización |
| `token_exchange_rejected` | el servidor de identidad rechazó el código del login o del step-up, y el intento ya quedó gastado | corré `nouter-sor login` de nuevo; el step-up, repetilo con `nouter-sor elevate` |

### El directorio

Los comandos del directorio escriben la empresa, no un ambiente. Antes de asignar un rol, el rechazo dice qué corregir:
los roles asignables son los del grant de tu empresa y los reservados los asigna su operador; un `ext.*` sin clasificar
no es un rol de la plataforma. Si lo que falta es el grant o un permiso del partner, pedíselo a tu contacto de Nouter.

| reason | Qué pasó | El comando que lo evita |
| --- | --- | --- |
| `reserved_role` | el rol existe y la plataforma lo marca reservado: no se le asigna a una delegación | `nouter-sor directory assign-role <empresa> <grupo> <rol> --reason "…"` con un rol asignable del grant; si no sabés cuál, pedíselo a la empresa |
| `role_not_assignable` | el rol no está en la lista del grant de esa empresa | pedí a la empresa que sume el rol al grant del directorio |
| `role_unknown` | el rol no es de la declaración de la plataforma: un `ext.*` sin clasificar, uno inventado o un desfase | `nouter-sor directory assign-role <empresa> <grupo> <rol> --reason "…"` con un rol declarado que esté en el grant; un `ext.*` de la empresa entra cuando una release viva lo clasifica |
| `directory_not_granted` | la delegación no tiene grant del directorio vivo sobre esa empresa | pedíselo a tu contacto de Nouter |
| `sub_grant_read_only` | el grant del directorio es de lectura y el verbo escribe | pedí a la empresa un grant del directorio con nivel `operate` |
| `partner_member` | la persona es del grupo de operadores de un partner que delega esa empresa | pedíselo a tu contacto de Nouter: no toques personas del partner |
| `protected_member` | la persona es operadora o tiene un rol reservado de la empresa | pedíselo a tu contacto de Nouter: no toques operadoras ni roles reservados |
| `sandbox_scope` | la persona o el grant son de sandbox y el verbo va a producción, o al revés | pedíselo a tu contacto de Nouter: el grant y la persona tienen que ser del mismo alcance |

## Los códigos de salida

La tabla está en [los códigos de salida](commands.md#los-códigos-de-salida) y **no se repite acá**. Los tres números que
se pisan se leen con el `--json`:

- **`4`** es el veredicto de `nouter-sor model check` que tenés que corregir: el `record.verdict` del `--json` dice
  cuál. No es una sesión vencida, y `mcp check` no lo usa.
- **`77`** es la sesión: no hay, venció (7 días desde el login, o 24 h sin uso), es de otro servicio, o el comando pide
  una elevación vigente. Se arregla con `nouter-sor login` o con `nouter-sor elevate`, según cuál de los dos falte.
- **`3`** también es el veredicto `history_stale` de `model check` y los veredictos `policy` o `metadata` de
  `mcp check`: el `--json` lo distingue de una conexión cortada.

Si el error es de elevación (`ELEVATION_REQUIRED`), el step-up de la sesión es lo que lo resuelve: corré `nouter-sor
elevate` (o dejá que la CLI lo dispare sola si tenés terminal, local o remota) y repetí el comando. No se reintenta antes
de eso. El step-up se confirma en el navegador con tu passkey o un código de respaldo; si no tenés passkey, volviendo a
entrar con tu cuenta (ver [los comandos](commands.md#entrar)). `FRESH_LOGIN_REQUIRED` es de un token sin fila de sesión de la CLI sin un login
reciente: ahí se vuelve a entrar con `nouter-sor login`.

## Cuando nada de esto alcanza

Si el `code` no está en esta página, el `kind` no dice qué hacer o el error se repite, se pide ayuda a Nouter con un
**código de soporte**.

### El código de soporte

El código es la llave con la que Nouter encuentra el error sin que salga nada de la empresa: es **opaco** (`SOR-…`, no
se interpreta ni se construye a mano), **uno por error**, dura **90 días** y **solo Nouter lo resuelve** — el delegado no
puede: no hay comando para eso, y en el pedido solo viaja el código.

**Dónde aparece.** Después del `code` del error, en el texto de la CLI:

```
  support ref SOR-7Q2M-4XK9-...
```

y en el `--json`, como campo `support_ref` de la salida. Si el que llama a la API es tu código, también llega en el
header `X-Nouter-Support-Ref` de la respuesta HTTP. El código lo acuña el plano de control (`/v1/verbs/*` y `/resume`);
un verbo que corre en el plano de datos de un ambiente no lo trae.

**Cuándo no hay código.** El servicio lo acuña después de autenticar y después de la compuerta: un 401, un `FORBIDDEN`
por scope o rol, un tope agotado o un `NOT_FOUND` de la delegación salen **sin** código, y una lectura tampoco lo trae.
Si el error no lo trae, se pide uno con `nouter-sor support ref` para el ambiente, el build, el despliegue o la ejecución
del error, siempre con un motivo. Las cuatro fuentes son excluyentes:

```sh
nouter-sor support ref --environment <empresa>/<ambiente> --reason "…"
nouter-sor support ref --execution <id> --environment <empresa>/<ambiente> --reason "…"
nouter-sor support ref --build <id> --tenant <empresa> --reason "…"
nouter-sor support ref --deployment <id> --tenant <empresa> --reason "…"
```

Pide tu sesión (no una elevación) y `--reason`; imprime el código y su vencimiento, y con `--json` el registro.

Un verbo de dominio que falló dentro de un ambiente trae `execution_id`, no un código: se genera con la ejecución y su
ambiente (`--execution <id> --environment <empresa>/<ambiente>`) y se pega el código.

Si con `--idempotency-key` el código ya se había emitido, la CLI dice que no se vuelve a mostrar y no imprime ninguno:
se genera otro con una clave distinta. Un código vencido, para Nouter, es un `NOT_FOUND` con `support_ref_expired`: se
pide uno nuevo.

**Qué se pega en un issue público: solo el código, entero.** Nunca la empresa, el ambiente, los ids, los logs, el
detalle del `--json` ni capturas de la pantalla. El `execution_id` y el `request_id` **no** se publican; si el error no
trajo código, se genera uno.

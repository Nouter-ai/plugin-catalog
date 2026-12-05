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
| `execution_id` | el identificador que acuñó el servicio; se cita cuando se pide ayuda |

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
| `internal` | un bug de la plataforma | pará; pedíselo a Nouter con el `execution_id` |

## Los códigos

Los 60 códigos publicados en el catálogo —`published` quiere decir que tienen región en el `.d.ts`, no que el delegado
los vea—. Los que el delegado recibe y no están publicados van en C4452. Los códigos de las reglas de una empresa no
están acá: viajan dentro de `RULE_VIOLATION`, en `details.violations[]` (ver
[un código de tu modelo](#un-código-de-tu-modelo)).

| Código | kind | Qué pasó | Próximo paso |
| --- | --- | --- | --- |
| `AMBIGUOUS_REFERENCE` | invalid_input | `resolve` encontró varios registros que se parecen y no elige | leé `details.candidates` y elegí el `id`; repetí con ese id |
| `APPROVAL_PENDING` | confirmation_required | una persona tiene que aprobar la operación | informá `approval_id` y `approver_names` del valor y terminá; no esperes ni reintentes |
| `ATTACHMENT_LIMIT_EXCEEDED` | invalid_input | el campo de archivos del registro ya tiene su máximo (`details.max_count`) | corregí: borrá uno con `core.file.delete_file` antes de adjuntar otro, o pedí que suban el tope en la declaración del campo |
| `ATTENDANCE_POLICY_NOT_VISIBLE` | forbidden | una fila de la que se deriva el valor existe y no la podés ver | pedíselo a Nouter: el permiso de esa fila no se arregla desde la CLI |
| `BUDGET_EXCEEDED` | exhausted | se acabó el presupuesto de la ejecución o del evento raíz | esperá o partí el trabajo: `details.unit`, `details.limit` y `details.used` dicen cuánto |
| `CHECKSUM_MISMATCH` | invalid_input | los bytes subidos no coinciden con el `sha256` que declaró `request_upload` | corregí: subí los mismos bytes, o pedí otra subida con el hash correcto; `details.declared` y `details.computed` dicen cuáles |
| `CHILD_LIMIT_REACHED` | exhausted | el registro al que apunta `field` ya tiene el máximo de hijos | leé `details.relation` y `details.root`; un hijo anterior vuelve restaurándolo, y si el tope no alcanza, pedíselo a Nouter |
| `CONFLICT_IN_FLIGHT` | conflict | otra ejecución tiene el registro, la clave o el sujeto | repetí con la misma `--idempotency-key` cuando la otra termine; leé `details.blocked_on` |
| `DUPLICATE_SUSPECTED` | conflict | ya existe un registro con la misma clave natural | leé `details.id` o `details.ids` y usá ese registro; si no lo ves, pedíselo a Nouter |
| `ENV_MISMATCH` | conflict | el `env` que pasaste no es el del servidor | corregí el ambiente: el que sirve el servidor está en la descripción de la tool; `nouter-sor environment status <empresa> <ambiente>` lo muestra |
| `EXPAND_FAILED` | invalid_input | la expansión del verbo falló en una ocurrencia | corregí la ocurrencia que nombran `details.entity`, `details.occurrence`, `details.cause` y `details.field`, y repetí |
| `FAN_OUT_FAILED` | invalid_input | la proyección no pudo materializar una fila | corregí la fila que nombran `details.fan_out`, `details.row`, `details.cause` y `details.field`, y repetí |
| `FAN_OUT_LIMIT_EXCEEDED` | invalid_input | la fuente de la proyección leyó más filas que su `max_rows` | corregí la declaración: más `max_rows` o una fuente más angosta, y verificá con `nouter-sor model check --commit <sha>` |
| `FIELD_NOT_EDITABLE` | invalid_input | el estado actual no permite escribir ese campo | leé `details.editable_now`; el cambio de estado va por una transición, no por el `update` |
| `FILE_NOT_COMMITTED` | conflict | el archivo no está aceptado todavía, o ya no se puede leer (`details.status`) | leé `details.status`: si es `pending` o `scanning`, subí los bytes y adjuntá el archivo con `attach_file`; si es `deleted`, `purged`, `infected` o `quarantined`, no vuelve: una subida nueva es un archivo nuevo |
| `FILE_TOO_LARGE` | invalid_input | el archivo pasa el tope de tamaño del campo (`details.size` contra `details.max_size`) | corregí: subí un archivo más chico, o pedí que suban el tope en la declaración del campo |
| `FORBIDDEN` | forbidden | el permiso del verbo dijo que no | leé `field` y `details`; si la autorización no es tuya, pedíselo a Nouter |
| `GRANT_LIMIT_REACHED` | exhausted | el sujeto ya tiene el máximo de concesiones activas | esperá a que venza una, o pedíselo a Nouter para revocar una |
| `IDEMPOTENCY_KEY_REUSED` | conflict | la misma clave se usó con otro pedido | corregí la `--idempotency-key`: una clave es de un pedido exacto; usá una nueva para el nuevo |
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
| `INTERNAL` | internal | una invariante de la plataforma se rompió | pedíselo a Nouter con el `execution_id` |
| `INVALID_ARGUMENT` | invalid_input | la validación de la forma rechazó la entrada | corregí `field` con lo que dice `hint` y repetí |
| `INVALID_TOKEN` | invalid_input | el token no se aceptó: falta, no vale o la sesión venció | volvé a entrar con `nouter-sor login --paste` |
| `INVALID_TRANSITION` | conflict | el estado actual no admite la transición | leé `details.allowed_from` y las transiciones que publica `inspect`, y elegí la que corresponda |
| `NOT_FOUND` | invalid_input | el id no existe o no es visible para vos | leé el `field` y resolvé el id con un `find` del MCP; los ids salen de las lecturas |
| `PARTY_HIERARCHY_CYCLE` | invalid_input | el padre metería el registro dentro de su propio subárbol | corregí el padre que dice `field`; una jerarquía no tiene ciclos |
| `READ_ONLY_FIELD` | invalid_input | el campo lo deriva la plataforma y no se escribe | corregí el pedido: `field` es derivado (la `version`, los timestamps) |
| `RESPONSE_TOO_LARGE` | invalid_input | una respuesta superó el tope de tamaño | corregí la consulta: menos `fields`, filtros más angostos o paginación, y repetí |
| `RESTRICTED_BY_REFERENCES` | conflict | hay filas vivas que referencian esta y el archive las dejaría colgadas | leé `details.references` y resolvé esas filas primero; el `hint` dice qué hacer con ellas |
| `RULE_VIOLATION` | invalid_input | varias reglas de tu modelo rechazaron la transición | leé `details.violations[]`: cada una trae su `code`, `field` y `hint`; corregí y repetí |
| `SANDBOX_CRASHED` | internal | el sandbox murió por algo ajeno a tu script | repetí la ejecución con la misma `executionKey`; si vuelve, pedíselo a Nouter con el `execution_id` |
| `SANDBOX_RUNTIME_ERROR` | invalid_input | tu script lanzó algo que no es un `ApiCallError` | corregí el script con `details.line` y `details.stack`, y repetí |
| `SEGREGATION_OF_DUTIES` | forbidden | el aprobador es la misma persona que pidió la aprobación | pedíselo a Nouter: la aprobación necesita otro aprobador |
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
conocido. Hay tres familias.

**El plan de promoción** (`environment promote`, 14 motivos). El comando que los evita es el mismo: se corrige lo que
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
| `platform_not_served` | el SHA de la plataforma no lo sirve este plano de control |
| `release_unverified` | la entrega no recompone con este árbol |
| `chain_hash_mismatch` | el hash de la cadena no coincide |
| `platform_contract_pending` | falta aplicar el contrato de la plataforma |
| `contract_pending` | falta aplicar el contrato del modelo |
| `contract_not_last` | el contrato no es el último de la cadena |
| `site_slug_retired` | el slug del sitio se retiró |
| `site_audience_changed` | la audiencia del sitio cambió |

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

## Los códigos de salida

La tabla está en [los códigos de salida](commands.md#los-códigos-de-salida) y **no se repite acá**. Los tres números que
se pisan se leen con el `--json`:

- **`4`** es el veredicto de `nouter-sor model check` que tenés que corregir: el `record.verdict` del `--json` dice
  cuál. No es una sesión vencida, y `mcp check` no lo usa.
- **`77`** es la sesión: no hay, venció (7 días desde el login, o 24 h sin uso), es de otro servicio, o el comando pide
  una elevación vigente. Se arregla con `nouter-sor login --paste` o con el `elevate` de la sesión.
- **`3`** también es el veredicto `history_stale` de `model check` y los veredictos `policy` o `metadata` de
  `mcp check`: el `--json` lo distingue de una conexión cortada.

Si el error es de elevación (`ELEVATION_REQUIRED`), el step-up de la sesión es lo que lo resuelve; **en producción hoy no
anda** y se le pide a Nouter (C3341). No se reintenta antes de eso.

## Cuando nada de esto alcanza

Si el `code` no está en esta página, el `kind` no dice qué hacer o el error se repite, se pide ayuda a Nouter con:

1. el `execution_id` del sobre (`commands.md`, [la salida](commands.md#la-salida));
2. el comando y el ambiente (`<empresa>/<ambiente>`);
3. el mensaje del error y el `code`/`kind`, **sin datos del cliente**;
4. el `--json` completo solo si no trae datos personales.

**Pendiente de `sor-support-ref`** (feedback#58, `release-tools`): la guía todavía no tiene un código de soporte
versionado. El contrato esperado es:

- **opaco**: no se interpreta ni se construye a mano;
- **uno por error**, no uno por sesión;
- **impreso en texto y en `--json`**;
- **suficiente para que Nouter resuelva la ejecución**.

Hasta que ese contrato entre, se pega el `execution_id` y no se inventa un formato. Cuando exista, se pega el código
entero en el pedido y nunca el detalle.

# Cargar datos: el importador (`data`)

`data` es el espacio de la carga masiva. Sube un archivo —CSV o JSON— y un **mapeo** que dice qué columna va a qué
entrada y con qué verbo se escribe cada tipo de fila; el ambiente lo corre y deja una **corrida** con su estado, sus
conteos y un informe de rechazos. La CLI **no interpreta el mapeo**: sube el archivo, transporta el mapeo y lee la
corrida. Del CSV lee solo el **encabezado** (la primera línea): si le falta una columna que el mapeo usa, corta con `64`
antes de subir. La validación del contenido es del servidor, que es quien conoce el modelo compuesto de la empresa.

**El orden: primero el MCP, después el import.** La carga no es el primer paso de la implementación: el agente tiene que
estar conectado al MCP del ambiente (§5 de la guía) y el CRM y el LMS ya configurados por `search` y `execute`. El `--unit`
que pide el `--apply` se lee con `core.unit.query` por el MCP, y las referencias del archivo se resuelven contra lo que esa
configuración cargó; sin la unidad, la CLI corta con `64` antes de tocar la red (el seco puede omitirla, pero una referencia
que el mapeo no puede resolver contesta `IMPORT_UNRESOLVED_REFERENCE`). El [modelo](model.md) y el `tenant.json` van antes
que todo esto.

`data` habla con el **ambiente**, no con el control: su URL es la del ambiente y su bearer es la sesión de la persona
contra el ambiente (`data login`) o una credencial de máquina de esa audiencia (`SOR_ENV_TOKEN`). La sesión del control no
viaja, y `--api` se ignora. El espacio llega con `nouter-sor` 0.4.4: con una versión
anterior, sus comandos salen `64` como todo comando que no está.

## La URL y el bearer del ambiente

- La URL va en `--env-url`, o en `SOR_ENV_URL` una vez por terminal. Es la URL `https` del ambiente, sin path ni query
  (la que da `environment status --json`: el texto humano no imprime la URL).
- El bearer sale de **`SOR_ENV_TOKEN`** si está en el entorno; si no, de **la sesión del ambiente** que guarda
  `nouter-sor data login --env-url <url>`. La sesión del control no viaja, y `--api` se ignora.
- `SOR_ENV_TOKEN` es una **credencial de máquina de la audiencia del ambiente**, para CI, cron o una integración. No dice
  quién tecleó: la corrida queda a nombre de su dueño, y no la emite el partner a nombre de un miembro: la emite la
  empresa, para su dueño. **No pegues el token en un comando ni en un log**; va en el entorno.
- Sin `SOR_ENV_TOKEN` ni sesión guardada del ambiente, o si el ambiente rechaza el bearer, el comando sale `77`.

```sh
nouter-sor data login --env-url https://acme--dev.example
export SOR_ENV_URL=https://acme--dev.example
nouter-sor data import importaciones/clientes.csv --mapping importaciones/clientes.mapping.json \
  --source-system crm-x --dry-run --env-url "$SOR_ENV_URL"
```

### El login de la persona contra el ambiente

`data login` abre **la sesión de la persona contra el ambiente**, no la del control:

```sh
nouter-sor data login --env-url <url-del-ambiente> [--browser] [--issuer <url>]
```

- Lee el PRM del ambiente (`/.well-known/oauth-protected-resource`), descubre el emisor OAuth que anuncia (o usa el
  exacto de `--issuer <url>`, uno de `authorization_servers`), abre la página de ingreso y espera la vuelta en
  `127.0.0.1` con PKCE S256. Guarda la sesión del ambiente en
  `<config>/environments/<sha256(env-url)>/credentials.json` (archivo `0600` en carpeta `0700`), separada de la del
  control; los comandos `data` la leen solos sin `SOR_ENV_TOKEN`. No imprime tokens.
- La sesión dura **7 días desde el login o 24 h sin uso**, lo primero que pase. Si el emisor concede un refresh token
  (cuando el PRM pide `offline_access`), renueva el access token sola antes de que venza; si no tiene refresh o el refresh
  falla, el comando siguiente sale `77` y hay que repetir `data login`.
- **En una máquina con navegador** abre el navegador; **en una terminal remota** (SSH o sin pantalla) este comando no
  inventa un flujo remoto: sale `69` con la pista de usar `SOR_ENV_TOKEN` o `--browser` si el navegador
  alcanza esta máquina. En **CI** (`CI` definida y distinta de `false`) sin `--browser` sale `64` antes de la red; con
  `--browser` intenta el navegador. Para CI o cron, la credencial de máquina es el camino.
- `75` si nadie vuelve en 10 minutos; `77` si el emisor rechaza el code o la persona cancela; `130` con Ctrl-C en el
  inicio; `64` si falta la URL o no es válida. En los rechazos no se guarda nada.
- No pide `--reason` y no usa la sesión del control.

Para cerrar la sesión del ambiente:

```sh
nouter-sor data logout --env-url <url-del-ambiente>
nouter-sor data logout --all
```

`data logout` borra la sesión local del ambiente (o todas con `--all`) y, si había refresh token, lo revoca en el emisor
cuando su metadata publica un `revocation_endpoint` https del mismo origen que admita `none`; si no se pudo, lo avisa. El
access token ya emitido sigue válido hasta su vencimiento; la sesión del control no se toca. Sale `0` aunque no hubiera
nada guardado.

### Una credencial de máquina emitida por vos (solo sandbox de dev)

> **Solo en un sandbox de la instalación de dev.** Para el login de una persona usá `data login`; para una integración o
> CI, la empresa te entrega su credencial de máquina. Mientras `data credential set` no existe, en un sandbox de dev
> podés emitirte una vos mismo con tu sesión del delegado y usarla como `SOR_ENV_TOKEN`.

Requisitos: una **sesión fresca** (`nouter-sor login`, o `nouter-sor login --paste` sin terminal), un ambiente de dev con la
credencial proyectada, y un `nouter-sor` que traiga los comandos `credential`. Cada persona emite la suya; el dueño es
quien teclea el `credential issue`. Los scopes mínimos para cargar datos son los seis:

- `core:request_upload_file`, `core:get_download_url_file`, `core:start_import_run`, `core:read_import_run`,
  `core:resume_import_run` y `core:cancel_import_run`;
- sumá los scopes de create y update de los verbos de tu mapeo, y el `read` del módulo para `data export`;
- **nunca** `core:approve_import_run`: la aprobación es de una persona de la empresa y está excluida para el delegado.

**1. Emití la credencial** a un archivo con permisos cerrados. El `client_secret` no va a tus notas, ni al repo, ni a un
chat, y no se pasa por el argv de un comando:

```sh
umask 077
nouter-sor credential issue <empresa> <ambiente> \
  --scope core:request_upload_file --scope core:get_download_url_file \
  --scope core:start_import_run --scope core:read_import_run \
  --scope core:resume_import_run --scope core:cancel_import_run \
  --reason "carga de datos en sandbox (camino provisorio)" --json > credencial.json
chmod 600 credencial.json
CLIENT_ID=$(jq -r '.record.client_id' credencial.json)
```

**2. Leé los extremos del ambiente** (el emisor de OAuth y su token endpoint), sin autenticarte:

```sh
ENV_URL='https://<empresa>--<ambiente>.<dominio-del-ambiente>'
ISSUER=$(curl -sS "$ENV_URL/.well-known/oauth-protected-resource" | jq -r '.authorization_servers[0]')
TOKEN_ENDPOINT=$(curl -sS "$ISSUER/.well-known/oauth-authorization-server" | jq -r '.token_endpoint')
```

**3. Canjeá la credencial por un access token** sin pasar el secreto por el argv: va en un archivo de configuración de
`curl` temporal que se borra al terminar. `credencial.json` **no se borra** hasta que termines: lo volvés a usar para
renovar el token.

```sh
SECRET_FILE=$(mktemp)
CONFIG_FILE=$(mktemp)
chmod 600 "$SECRET_FILE" "$CONFIG_FILE"
jq -j '.credential.client_secret' credencial.json > "$SECRET_FILE"
cat > "$CONFIG_FILE" <<EOF
url = "$TOKEN_ENDPOINT"
data-urlencode = "grant_type=client_credentials"
data-urlencode = "client_id=$CLIENT_ID"
data-urlencode = "client_secret@$SECRET_FILE"
EOF
TOKEN=$(curl -sS -K "$CONFIG_FILE" | jq -r '.access_token')
rm -f "$SECRET_FILE" "$CONFIG_FILE"
export SOR_ENV_URL="$ENV_URL"
export SOR_ENV_TOKEN="$TOKEN"
```

`SOR_ENV_TOKEN` es **solo el access token**; nunca pongas el `client_secret` en esa variable ni en una variable del
entorno. El access token dura alrededor de una hora: si el comando sale `77` o el ambiente contesta `401`, repetí el paso 3
con el mismo `credencial.json`; no emitas otra credencial.

**4. Cargá como siempre.** Con `SOR_ENV_URL` y `SOR_ENV_TOKEN` exportados, el seco, el informe y el apply son los de abajo
(`nouter-sor data import … --dry-run --json`, `data status`, `data import … --apply --unit …`).

**Al terminar**, revocá la credencial con su id (`record.credential_id` de `credencial.json`) y borrá `credencial.json`:

```sh
nouter-sor credential revoke <credential_id> --reason "terminó la carga en el sandbox"
rm -f credencial.json
```

El camino de credencial de máquina **no da atribución a la persona**: el servidor registra `requested_by_kind: "agent"` y
el `user_id` del dueño de la credencial. La atribución real la da el login de la persona con `data login`.

## El mapeo: un archivo de la empresa, versionado

El mapeo es **datos, no código**: un JSON que se guarda en el repo de la empresa (por ejemplo
`importaciones/clientes.mapping.json`) y se commitea con el cambio que lo pida. El archivo de datos, si tiene datos
personales, no se commitea; el mapeo sí, porque es la declaración de cómo se lee y lo que permite repetir la corrida.
El `start` congela el mapeo en la corrida: cambiarlo después no cambia lo que ya se corrió.

El archivo puede ser el arreglo de filas o un objeto `{ "rows": [...] }`; la CLI manda siempre el arreglo. Cada fila del
mapeo declara un `row_type`:

| Clave | Qué es |
| --- | --- |
| `row_type` | la etiqueta del tipo de fila en el archivo; una por entrada, y no se repite |
| `verb` | el ref del verbo de alta que escribe cada fila (`modulo.entidad.create`) |
| `source_id` | la columna del archivo que trae el id de origen de la fila |
| `columns` | un objeto `{ "<columna del archivo>": "<entrada del verbo>" }` |
| `ignore` | las columnas que la corrida lee y no escribe |
| `references` | las relaciones que el mapeo resuelve por alias: `{ "field": "<entrada>", "column": "<columna>" }` |
| `update_verb` | el verbo que reescribe una fila que una corrida anterior creó |
| `on_existing` | `skip`, `update` o `fail` para esa fila; si no está, vale el `--on-existing` de la corrida |

```json
{
  "rows": [
    {
      "row_type": "personas",
      "verb": "party.person.create",
      "source_id": "Id",
      "columns": { "Nombre": "given_name", "Apellido": "family_name" },
      "references": [{ "field": "party", "column": "Cuenta" }],
      "ignore": ["Email"]
    }
  ]
}
```

Las claves y los verbos del ejemplo son la forma, no una receta: los tuyos salen del modelo de la empresa. El mapeo no
lleva expresiones, fórmulas ni transformaciones —lo que no es una columna a una entrada, se rechaza—, y la CLI no lo
completa. El servidor valida cada pieza y contesta con su `code`, su `field` y su `hint`:
`IMPORT_ENTITY_NOT_IMPORTABLE` (la entidad no declara `import`), `IMPORT_MAPPING_INVALID`, `IMPORT_UNMAPPED_COLUMN`,
`IMPORT_MISSING_FIELD`, `IMPORT_UNRESOLVED_REFERENCE`, `IMPORT_VERB_REQUIRES_APPROVAL` (el verbo mapeado pide una
aprobación y una corrida no las abre). Cada uno tiene su próximo paso en [los errores](errors.md).

El `source_system` es el origen del archivo y queda registrado en la unidad de la primera corrida `apply`: el mismo
`source_system` no cambia de unidad (`IMPORT_SOURCE_SYSTEM_NOT_OWNED`) y no admite dos corridas activas a la vez
(`IMPORT_IN_PROGRESS`).

## El recorrido: seco, informe y `--apply`

**1. El seco, primero.** Una corrida `--dry-run` recorre el archivo entero y llama a cada verbo con el modo seco: no
escribe registros del dominio y cierra con los conteos de lo que *habría* hecho. Es la vista previa: no hay una local.
Con `--wait <s>` se espera el final; sin la bandera, el comando vuelve apenas abre la corrida.

```sh
nouter-sor data import importaciones/clientes.csv --mapping importaciones/clientes.mapping.json --source-system crm-x --dry-run --wait 120 --json --env-url https://acme--dev.example
```

Guardá el sobre del `--json`: `record.id` es la corrida, `record.file` es el archivo del staging e `idempotency_key` es
la base de la clave (abajo). El texto humano va a stderr —el peso y el `sha256` del archivo, y la corrida con su
estado—; stdout queda para el sobre. Sin `--json` el id del archivo **no se imprime**: el seco solo deja ver la corrida,
así que el `record.file` que pide el `--file-id` sale del sobre o de la pista de un error posterior a la subida.

**2. El informe y los conteos.** `data status` muestra el estado, su razón, los conteos (`read`, `created`, `updated`,
`skipped`, `rejected`), el checkpoint, las horas y el informe. Con `--errors <ruta>` baja el informe a esa ruta, tal cual
lo escribió el servidor: un CSV con `row_number,row_type,code,field`, sin valores y sin ids de origen. La CLI no lo
reescribe.

```sh
nouter-sor data status 6c1e… --errors rechazos.csv --check --env-url https://acme--dev.example
```

`--check` sale `1` si la corrida no terminó `succeeded`; sin él, la lectura funcionó y sale `0` aunque la corrida haya
fallado. `--errors` sin informe **no es un error**: la corrida sigue en vuelo o cerró sin informe (una corrida vencida no
escribe uno), y el comando dice cuál de las dos es. Un seco puede escribir informe: `status --errors` lo baja igual si
existe.

**3. El apply, sobre el mismo archivo.** `--file-id` reusa el staging del seco y no vuelve a subir: se salta
`request_upload` y el `PUT`. Con `--file-id` el `--format` es obligatorio, porque no hay extensión de la que sacarlo. El
archivo del staging es de la credencial que lo subió: el `--apply` va con el mismo bearer (cambiar de credencial a mitad
de camino da `IMPORT_FILE_NOT_FOUND`). Repetí las demás banderas: el `start` lleva el mismo cuerpo.

`--apply` pide `--unit`: el UUID de la unidad en la que se escriben las filas (la de la cuenta; se lee con
`core.unit.query` por el MCP). Sin `--unit`, la CLI corta con `64` antes de tocar la red. El seco puede omitirla.

```sh
nouter-sor data import --mapping importaciones/clientes.mapping.json --source-system crm-x --unit <unit_id> --file-id <record.file> --format csv --apply --wait 600 --json --env-url https://acme--dev.example
```

**4. La espera y la salida.** `--wait <s>` es opcional, el valor es obligatorio y mayor que `0` (`--wait 0` es `64`):
consulta el estado cada 2 s hasta un estado terminal, uno que espera a una persona (`paused`, `awaiting_approval`) o el
tope. Al tope la corrida sigue viva: sale `75` con el último estado en `record`, y se vuelve a mirar con `data status`.
Terminar en `failed` o `cancelled` sale `1`; el estado y la pista de `data status --errors` van en el sobre.

Una corrida que ya está abierta se espera con `data status --wait`, con el mismo tope y las mismas salidas de la lectura
(sin `--check`, sale `0` aunque la corrida falle):

```sh
nouter-sor data status <corrida> --wait 600 --check --env-url https://acme--dev.example
```

**El registro que ya existe y el tope de filas.** `--on-existing skip|update|fail` es el default de la corrida para una
fila cuyo id de origen ya trajo un registro (por omisión `skip`); el `on_existing` de cada entrada del mapeo lo pisa.
`update` pide que la entidad declare `import.update`: si no, el servidor rechaza el mapeo (`IMPORT_MAPPING_INVALID`).
`--max-rows <n>` es lo más que acepta la corrida: un entero de al menos `1` (otro valor es `64` antes de la red) y de a
lo sumo 100.000, que es el tope y el default del servidor. Sirve para un seco acotado:

```sh
nouter-sor data import importaciones/clientes.csv --mapping importaciones/clientes.mapping.json --source-system crm-x --on-existing fail --max-rows 500 --dry-run --env-url https://acme--dev.example
```

**5. En producción, la aprobación.** Un `apply` de producción deja la corrida en `awaiting_approval`: el alta es un
éxito, no un error. `data approve` **abre** la solicitud; no la aprueba ni mueve la corrida. Deja `approval_id`,
`approvers`, `approver_names`, `expires_at` y `approval_url` en `record`. El `approval_url` es la página de aprobaciones
del **ambiente** (no la del control), y viene en `record.approval_url` del `--json`; el texto humano también la imprime.
Pasásela a otro `import_admin`: el que pidió no aprueba; si no queda otro aprobador, el verbo contesta
`SEGREGATION_OF_DUTIES`.

```sh
nouter-sor data approve <corrida> --json --env-url https://acme--dev.example
```

**6. Una corrida que espera a una persona.** Si `data status` da `paused` o `failed`, se corrige lo que la pausó y se
reanuda con `data resume`: vuelve a la cola desde el checkpoint y **no deshace** lo aplicado; las filas que ya se
escribieron quedan. Solo se reanuda desde `paused` o `failed`, y solo si el staging sigue vivo (`IMPORT_STAGING_EXPIRED`
si venció). `data cancel` cierra una corrida que no terminó y **no revierte** lo aplicado: cada fila ya es un hecho y se
corrige fila por fila.

```sh
nouter-sor data resume <corrida> --wait 600 --env-url https://acme--dev.example
nouter-sor data cancel <corrida> --env-url https://acme--dev.example
```

## Sacar una entidad a un CSV (`data export`)

`data export <módulo>.<Entidad> --out <archivo>` lee la entidad del ambiente página por página y la escribe en un CSV.
No hay un job en el servidor: las páginas las va leyendo la CLI. La entidad se nombra como `party.Party` (o
`party.Party.query`). El módulo tiene que ser uno de `core`, `crm`, `engagement`, `learning`, `party` o `site`, y la
entidad tiene que publicar `query`.

```sh
nouter-sor data export party.Party --out partidos.csv --env-url https://acme--dev.example
nouter-sor data export party.Party --out partidos.csv --no-bom --env-url https://acme--dev.example
```

- **No es una foto consistente:** cada página se lee en su momento. Al lado del CSV queda `<archivo>.meta.json`, con
  las horas de inicio y de fin, `consistent: false`, los campos tapados (`masked`) y la cuenta de valores no confiables.
  Al terminar, la CLI también lo avisa en stderr.
- **El archivo:** sale en UTF-8 y con BOM por defecto, para que lo abra una planilla. `--no-bom` saca el BOM cuando lo
  lee una máquina. El encabezado son las claves del primer registro. Sin filas, el archivo queda vacío. Un campo tapado
  sale tapado, como lo devuelve `query`.
- **Las fórmulas:** una celda que empieza con `=`, `+`, `-` o `@` sale con un `'` adelante, y ese `'` no se revierte si
  el archivo se vuelve a importar.
- **Un corte no deja un archivo a medias:** mientras pagina, la CLI escribe `<archivo>.partial` y lo renombra a
  `<archivo>` recién al terminar. Ctrl-C termina la página en curso, deja el `.partial` y el sidecar, y sale `130`. Si la
  red se cae después de la primera página, sale `3` con el `.partial`; si se cae antes, sale `69` y basta con volver a
  correrlo. Si el ambiente rechaza la lectura (la entidad no existe o no publica `query`), sale `2`.

## La clave de idempotencia

Cada invocación acuña una **base** (un UUID, o la que pases con `--idempotency-key`), y la CLI le suma el paso:
`<base>:upload`, `<base>:start`, `<base>:resume`, `<base>:approve`, `<base>:cancel`, `<base>:download`. Reintentar es
**repetir con la misma base**, nunca con un sufijo de paso pegado a mano: `--idempotency-key <base>:start` armaría
`<base>:start:start`, una corrida nueva. El `--json` trae la base en `idempotency_key`; si vas a reintentar, pasá la
tuya y anotala (por ejemplo, el origen y la fecha: `--idempotency-key clientes-2026-12-20`).

La base es de **una corrida**: la del seco **no se reutiliza para el apply**. El `start` del apply cambia `mode` en el
cuerpo y, con la misma base, contesta `IDEMPOTENCY_KEY_REUSED` (`2`): acuñá una base nueva para el apply y guardá la del
seco solo para repetir el seco. La base admite hasta 246 caracteres ASCII imprimibles sin espacios (del `!` al `~`). Con
la misma base, `start` repite la respuesta guardada y no duplica la corrida; `request_upload` devuelve el mismo staging;
el `PUT` es idempotente sobre el staging. Ctrl-C durante
el alta o la subida corta la llamada en vuelo y sale `130` con la pista: la misma base, y el `--file-id` cuando el
archivo ya entró. No hay `--reason`: la corrida no registra un motivo y `requested_reason` queda vacío; mandarlo sale
`64`.

## Las banderas

| Comando | Banderas |
| --- | --- |
| `data import` | `<archivo>` (opcional con `--file-id`), `--mapping <archivo>` (obligatoria), `--source-system <nombre>` (obligatoria), `--dry-run` \| `--apply` (exactamente una), `--unit <id>` (obligatoria con `--apply`), `--file-id <id>`, `--format csv\|json`, `--on-existing skip\|update\|fail` (por omisión `skip`), `--max-rows <n>`, `--wait <s>`, `--env-url <url>` |
| `data status` | `<corrida>`, `--errors <ruta>`, `--wait <s>`, `--check`, `--env-url <url>` |
| `data resume` | `<corrida>`, `--wait <s>`, `--env-url <url>` |
| `data approve` | `<corrida>`, `--env-url <url>` |
| `data cancel` | `<corrida>`, `--env-url <url>` |
| `data export` | `<módulo>.<Entidad>`, `--out <archivo>` (obligatoria), `--no-bom`, `--env-url <url>` |
| `data login` | `--env-url <url>`, `--browser`, `--issuer <url>` |
| `data logout` | `--env-url <url>`, `--all` |

Las globales que sí valen: `--json`, `--idempotency-key <clave>` y `--timeout <s>` (el `PUT` nunca pide menos que el
tope escalado por tamaño). `--api` se **ignora**: la URL del ambiente va solo en `--env-url` o `SOR_ENV_URL`. `--reason`
no es de `data` y sale `64`. `data login` y `data logout` operan sobre `<config>/environments/` y no usan la sesión del
control ni `SOR_ENV_TOKEN`.

## Los códigos de salida

| Código | Cuándo |
| --- | --- |
| `0` | la corrida quedó abierta (seco o apply), se leyó, se reanudó, se abrió la aprobación o se canceló; con `--wait`, terminó `succeeded` o espera a una persona |
| `1` | `data import` o `data resume` con `--wait` terminó `failed` o `cancelled`; `data status --check` sin `succeeded`. `data status --wait` **sin** `--check` sale `0` aunque la corrida haya fallado: la lectura funcionó |
| `2` | el ambiente rechazó el verbo: el sobre trae su `code`, su `message` y su `hint` |
| `3` | se cortó a mitad del cuerpo: la subida de `import`, o la descarga del informe de `status --errors` |
| `64` | uso: falta una bandera, `--wait 0`, un mapeo ilegible, un archivo vacío o de más de 25 MB, el encabezado del CSV sin una columna del mapeo, `--reason`; en `data login`, URL inválida o CI sin `--browser` |
| `65` | el ambiente contestó algo que la CLI no entiende (o un `202` que este comando no pide) |
| `69` | el servicio no contestó o la red se cayó antes de la respuesta: el pedido pudo entrar y se repite con la misma base; en `data login`, el ambiente o el emisor no contestan, o la terminal remota no tiene navegador |
| `70` | una falla propia de la CLI |
| `75` | `--wait` llegó al tope con la corrida viva; no se cortó nada; en `data login`, nadie volvió en 10 minutos |
| `77` | no hay `SOR_ENV_TOKEN` ni sesión guardada del ambiente, el ambiente rechazó el bearer, la sesión del ambiente venció sin refresh, el link de subida/descarga venció, o `data login` fue rechazado o cancelado |
| `130` | Ctrl-C en `import`, `status`, `resume` o `data login`: la corrida sigue en el servidor, o no se creó / no se guardó nada |

`data export` tiene los suyos (arriba): `0`, `2`, `3`, `64`, `65`, `69`, `77` y `130`.

`approve` y `cancel` no instalan el manejo de Ctrl-C ni esperan: sus códigos son `0`, `2`, `64`, `65`, `69` y `77`. El
`3` tampoco sale por `resume`, `approve` ni `cancel`: es de un cuerpo cortado, y esos comandos no bajan cuerpos.

## Los topes

- El archivo: 25 MB y al menos un byte. Más grande o vacío sale `64` antes de la red, sin gastar un staging.
- Los stagings vivos: 10 por persona, y cada uno dura 7 días. Al tope, `STORAGE_QUOTA_EXCEEDED` con
  `details.resource: "stagings"`: se libera borrando un staging que no se use (`core.file.delete_file` por el MCP).
- Las corridas activas: 3 por persona y 10 por ambiente (`IMPORT_ACTIVE_LIMIT`); el `details.scope` dice cuál se llenó.
- Las filas: `--max-rows` es un entero de al menos 1, y el tope de una corrida es 100.000.

## Rehacer un reporte de Salesforce

El SOR no tiene un motor de reportes ni un BI encima: un reporte de Salesforce se rehace como una consulta que el agente
corre contra la API (`aggregate` o `query`) bajo la RLS de quien mira. Lo ad hoc es la respuesta del agente en la
conversación; lo que dura es un gadget de Nouter Work que muestra la consulta, y un blueprint si se reusa. No hay SQL
libre ni copia de los datos: las dimensiones y las medidas salen de lo que declara el módulo dueño de la entidad.

La traducción, pieza por pieza:

| En Salesforce | En el SOR |
| --- | --- |
| *Report type* (objeto primario y relaciones) | La entidad primaria del `aggregate`; una relación es una dimensión por ruta (de 1 a 3 saltos) que declara el dueño del módulo |
| Agrupación por campo | Una dimensión de `group_by`, por su nombre de superficie (`owner_id`, no `owner`) |
| Agrupación por fecha (mes, trimestre) | Una dimensión por período (`day`, `week`, `month`, `quarter`) declarada sobre un campo de fecha: su valor es el primer día del balde, `YYYY-MM-DD` |
| *Summary* (suma, promedio, mínimo, máximo, cuenta) | Una medida declarada (`sum`, `avg`, `min`, `max`, `count`, `count_distinct`) |
| *Matrix* (filas y columnas cruzadas) | Un `group_by` de hasta 4 dimensiones en la misma llamada; el gadget pivotea |
| Filtro | `filters`, los mismos de `query` |
| Fórmula de resumen, *bucket field*, porcentaje del total | Se calcula en el gadget sobre los grupos que devuelve la llamada |
| *Tabular* | `query` con filtros |
| Dashboard | Un gadget de Nouter Work; un blueprint si se reusa |

**La suscripción todavía no entra en la receta.** Una tarea programada que corre un tablero sin la persona depende de que
la conexión de Nouter Work se renueve sola, y eso Nouter no lo documentó aún; se suma cuando lo confirme.

### La llamada

`aggregate` agrupa y suma las filas que quien llama ve, con las medidas que la entidad declara: la llamada elige
`group_by` y `filters`, no las medidas. Devuelve `record.groups` —cada uno con `dimensions` y `measures`— y
`record.total`, que es el total de todas las filas visibles aunque los grupos se recorten. Así se rehace el pipeline por
etapa y dueño del último trimestre en el ambiente de demo (`demo-a`):

```ts
const { record } = await api.crm.opportunity.aggregate({
  filters: { stage: ["qualified", "proposal", "negotiating"], close_date_after: "2026-09-30", close_date_before: "2027-01-01" },
  group_by: ["stage", "owner_id"],
});
return record.groups.map((g) => ({ ...g.dimensions, ...g.measures }));
```

- **Las cotas de fecha son estrictas:** `close_date_after: "2026-09-30"` excluye ese día y `close_date_before:
  "2027-01-01"` excluye el 1 de enero; el par cubre el último trimestre de 2026.
- **Con `format: "csv"` sale la misma tabla como texto** (RFC 4180, con el saneo de fórmulas): `record.csv` y
  `record.total`, sin `groups`. Es lo que se pega en una planilla o lo que un gadget devuelve como archivo:

```ts
const { record } = await api.crm.opportunity.aggregate({
  filters: { stage: ["qualified", "proposal", "negotiating"] },
  group_by: ["stage", "owner_id"],
  format: "csv",
});
return { total: record.total, csv: record.csv };
```

- **Un *tabular* es `query` con filtros**, ordenado y acotado:

```ts
const { items } = await api.crm.opportunity.query({
  filters: { stage: ["qualified", "proposal"], amount_gte: 10000 },
  order_by: "amount",
  order: "desc",
  limit: 50,
});
```

**Los topes no truncan.** `aggregate` lee como máximo 20.000 filas visibles y devuelve hasta 1.000 grupos por llamada;
pasarse contesta `RESPONSE_TOO_LARGE` con `details.reason` (`too_many_rows` o `max_groups`) y ningún grupo. El reporte
se rehace con un período obligatorio o un filtro más cerrado; el tope no se sube.

### Qué cubre y qué no

Lo que los líderes resuelven con una acción tipada sobre su capa semántica, acá lo da `aggregate` sobre lo declarado:

| Lo que hace un líder | Cómo lo cubre el SOR |
| --- | --- |
| Salesforce (Query Records with Aggregate): el agente agrega con una acción tipada, no con SQL libre, y consulta un objeto con una relación padre-hijo o hijo-padre | `aggregate` sobre una entidad primaria, con relaciones como dimensiones por ruta de 1 a 3 saltos |
| HubSpot Breeze: el reporte de un objeto tiene topes declarados (hasta 20 métricas por reporte) | La entidad declara hasta 12 dimensiones y hasta 6 medidas; la llamada elige hasta 4 dimensiones y no elige medidas |
| dbt Semantic Layer y Cube: el agente usa métricas gobernadas de la capa semántica, no SQL libre | Dimensiones y medidas declaradas por el módulo dueño, y la RLS corre en cada llamada |
| Power BI Copilot (resume visuales de menos de 30.000 filas) y Looker (hasta 50.000 filas por consulta) | 20.000 filas visibles y 1.000 grupos, contestando con error en vez de truncar |

Las URLs oficiales y las frases de cada líder están citadas en la spec de `sor-mp-reports` del repo del SOR
(`docs/superpowers/specs/2026-12-17-sor-mp-reports-design.md`, §2); acá van solo las cifras que cambian la consulta.

**Lo que queda afuera hoy** es un pedido, no una consulta a mano:

- **Una dimensión, una medida o una ruta que la entidad no declara** —o una ruta de más de 3 saltos—: se le pide al dueño
  del módulo (a tu contacto de Nouter, si es una entidad de la plataforma; en una entidad propia de la empresa se declara
  en tu repo, en su `surface.aggregate`).
- **Un *joined report* de objetos no relacionados:** no se expresa como una llamada; se separa en una por objeto o se
  pide la relación.
- **Más de 20.000 filas visibles:** la familia se rehace con un período obligatorio o un filtro más cerrado.
- **Un campo personal:** una dimensión o una medida sobre un campo `pii` o `sensitive` pide el scope sensible
  (`<módulo>:read_sensitive_<entidad>`); sin él contesta `FIELD_FORBIDDEN`. Un `read_set` que recorta un campo que lee
  una medida también falla cerrado.

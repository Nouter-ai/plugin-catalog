# El sitio: lo que declarás y lo que se provisiona

Un sitio es lo que la empresa le abre **a una audiencia de afuera** (`customer`, `partner` o `learner`): una superficie con
roles propios, entidades expuestas y, si hace falta, un agente que atiende. Se declara en `modules/ext/module.ts` como los
campos y los roles, y **no lleva migración**: no cambia el esquema.

## Lo que declarás

```ts
sites: [site({
  slug: "academy", audience: "learner",
  roles: [{ name: "student", scopes: ["party:read_person"], doc: "A student." }],
  expose: { "party.Person": { verbs: ["query"], fields: ["id", "party", "given_name"] } },
  doc: "The academy site.",
})],
```

- **`slug`** es un slug (`^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`, de 3 a 63) y no se repite en el módulo.
- **`audience`** es la que el sitio sirve, y **`expose` no puede salirse del techo que la entidad declara para esa audiencia**
  (`external.<audiencia>`): una entidad sin bloque de esa audiencia no se puede exponer, y un campo fuera de su techo hace
  fallar el build. **La extensión sí suma a ese techo** (1g): el `ext_*` que publica y agrega a `external.<audiencia>` se
  puede exponer, y una entidad propia declara su bloque `external` de solo lectura. El sitio elige un **subconjunto
  explícito** de ese techo, sin comodín y sin nada por defecto (F2): lo que no nombra no viaja aunque el bloque lo abra, y
  solo se expone lo que la superficie interna publica (C3579: la build rechaza el resto).
- **`roles`** son los del sitio: cada scope tiene que salir de los verbos que el sitio expone.
- **`public_flags`** (hasta 30) es lo que el `/config.json` del sitio entrega **al navegador**: claves y valores escalares,
  nada con aspecto de secreto. El runtime lo arma desde la declaración.
- **`frame_src`** son los orígenes que el sitio puede embeber en un `iframe`, de la lista cerrada de la plataforma
  (`https://player.vimeo.com`, `https://www.youtube-nocookie.com`): van al `frame-src` de la CSP del runtime, no al
  navegador. Sumar uno pasa por la revisión de tu contacto de Nouter.
- **`remote_hosts`** (hasta 10) son los orígenes `https://<host>` que el bundle puede llamar desde el navegador
  (`fetch`/XHR): van al `connect-src` de la CSP del runtime, en orden y sin repetidos, después de `'self'`. El host es
  ASCII en minúsculas, de al menos dos etiquetas, sin IP, `localhost`, comodín, puerto, ruta, barra final ni mayúsculas; el
  punycode ASCII (`xn--…`) se acepta y la U-label Unicode no. No lleva credenciales de Nouter: el BFF no hace `fetch` a
  esos hosts y la cookie del sitio es `__Host-` y `SameSite`.
- **`session`** es cuánto dura la sesión del sitio: `idle_seconds` de 15 min a 24 h y `absolute_seconds` de 1 h a 90 días,
  con el inactivo nunca mayor que el absoluto (por defecto, 8 h y 30 días).

Los topes de una lista que se pasa se rechazan con un solo problema: 20 sitios por empresa, 20 roles por sitio, 256 scopes por
rol, 64 entidades expuestas y 32 verbos y 256 campos por entidad.

### Lecturas públicas sin sesión (`public_reads`)

`public_reads` es opcional en `site()` (ausente no cambia el `manifest_hash`) y declara lecturas anónimas de solo lectura de
entidades expuestas, servidas en `GET /api/v1/public/reads/{read}`. El BFF devuelve `{ items }` con exactamente los campos
declarados, en su orden; la query acepta solo los filtros declarados, cada uno una vez (desconocido, repetido o vacío es
422). Una lectura no declarada da 404 local; sin la credencial M2M `site-public` —la ponen el deploy y SITE_CONFIG— da
503. El `where` lo aplica la policy del SOR y no viaja en el descriptor ni en SITE_CONFIG; `public_reads` no va a
`/config.json`. La cadena `fields ⊆ expose ⊆ external.<audiencia>` es obligatoria, y la build rechaza campos `pii`,
`sensitive`, `secret`, `data_subject_ref` o referencias a personas, `where` vacío o de tipo incorrecto y filtros u orden no
expuestos.

```ts
sites: [site({
  slug: "careers",
  audience: "customer",
  roles: [{ name: "visitor", scopes: ["hr:read_job_posting"], doc: "Reads the published job postings." }],
  expose: {
    "hr.JobPosting": {
      verbs: ["query", "get"],
      fields: ["id", "code", "title", "department", "location", "status", "published_at"],
    },
  },
  public_reads: {
    jobs: {
      entity: "hr.JobPosting",
      fields: ["id", "code", "title", "department", "location", "published_at"],
      filters: ["location", "department"],
      where: { status: ["published"] },
      order_by: "published_at",
      limit: 20,
      ttl_seconds: 60,
    },
  },
  doc: "Careers site with its public job board.",
})],
```

- **Topes de la declaración.** Hasta 16 lecturas por sitio, 64 campos por lectura, 8 filtros, 8 entradas de `where` y 32
  valores por campo; `filters` vacío es error y ausente es `[]`.
- **`order_by`, `limit` y `ttl_seconds`.** `order_by` está en el orden expuesto de la entidad (si no hay default de la
  entidad es obligatorio); el cliente no elige orden. `limit` va de 1 a 50 (20 por defecto) y `ttl_seconds` de 0 a 300 (60 por defecto; `0` es `no-store`).
- **La respuesta y la caché.** Un 200 lleva `Cache-Control: public, max-age=<ttl>`; TTL `0`, la marca de bypass o
  `Cookie`/`Authorization` llevan `no-store`. Sin `Set-Cookie`, `Vary` ni `X-Request-Id`. `Cf-Cache-Status` (HIT,
  MISS, BYPASS) lo pone el borde: en un HIT no corre el Worker ni hay línea `public_read`; el HIT real se
  verifica desplegado porque Vitest local no ejercita Workers Caching. La línea `public_read` de fallo o bypass solo lleva
  campos cerrados (nunca query, IP, cookie, `Authorization`, valor de filtro ni host).
- **Un despacho desde el sitio.** El descriptor de despliegue y SITE_CONFIG llevan `entity`, `fields`, `filters`,
  `order_by`, `limit` y `ttl_seconds`; `where` no. La credencial la ponen el deploy y SITE_CONFIG; la app M2M
  `site-public` y su secreto son de la instalación.

### Un campo derivado en el sitio

Un total, una edad o un nombre compuesto llegan al sitio solo como **fórmula guardada** de una entidad propia: con
`stored: true` tiene columna, va en `surface.fields` y en el bloque `external.<audiencia>`, y el sitio la expone como
cualquier otro campo.

```ts
display: t.formula({ as: "text", stored: true, trust: "trusted", expr: { op: "concat", args: [field("status"), lit("!")] } }),
```

- **Se guarda como `string`, `text` o `decimal`.** Si es de texto, declara `trust` (`"trusted"` o `"untrusted"`): sin eso,
  la build la rechaza, porque el agente del sitio recibe envuelto el texto que viene de un tercero. Declarar `"trusted"`
  no pisa la derivación: si la fórmula lee un campo `untrusted`, el agente la recibe envuelta igual.
- **Lee solo campos del mismo techo.** Si la fórmula lee un campo que el bloque `external.<audiencia>` no tiene, la build la
  rechaza (C3753). Tampoco lee `pii`, `sensitive` ni `secret` (XP1B T6). Es más estricto que Salesforce, donde una fórmula
  «can also be visible to users even though they reference fields that your users can’t see»
  (<https://help.salesforce.com/s/articleView?id=platform.users_profiles_field_perms.htm&language=en_US&type=5>). Acá
  la fórmula no lee nada fuera del techo de la audiencia, pero exponerla es exponer lo que lee, aunque el sitio no exponga
  esa fuente: un `display` que concatena `status` deja ver `status`.
- **No llega al sitio:**
  - una fórmula sin `stored`: vive en `surface.read.computed`, no en `surface.fields`, y la build la rechaza (C3579);
  - un `lookup` o un `rollup`: el techo externo lleva solo columnas escalares o una fórmula (C3753);
  - una fórmula con una referencia viva (`lookupValue`), que ya no admite `stored`.

  Para esos casos no hay receta: es un límite (C4662).

## El agente del sitio

```ts
agents: [agent({
  name: "academy-tutor",
  verbs: ["party.person.query"],
  doc: "Answers a learner's questions about their own record.",
})],
```

- **`name`** es un slug, único en el módulo, y el sitio lo nombra con `agent: "<name>"`; un sitio sin agente deja esa clave
  afuera y su cliente `agent` no recibe ningún scope.
- **`verbs`** son solo **lecturas** (`get` o `query`) por su ref, hasta 24, y **el sitio tiene que exponer cada uno**. Una
  escritura, una transición, `find` o un verbo que no existe hacen fallar el build.
- El cliente `agent` llega a **una sola tool**, `<prefijo>_read`, con los scopes de lo que el sitio expone y el rol concede: de
  a un verbo por llamada, y un `query` suyo toma hasta 20 registros. Su definición publicada tiene un tope de 6.000 tokens:
  conviene exponer los campos y los filtros que se usan, no todos.
- **`budget`** son los topes por acceso y por sitio —llamadas por hora y por día, lecturas por entidad y por hora, y a las
  cuántas lecturas rechazadas se avisa al administrador—, cada uno con su default y su rango. **`refuse_if`** corta toda
  llamada cuando un lookup de la plataforma contesta.
- Los canales y el traspaso a una persona todavía no están.

**El portal del aprendiz es un sitio de audiencia `learner`, y el bloque de esa audiencia existe** desde L2-1 sobre
`learning.learner_session`, `learning.enrollment`, `learning.attendance` y `learning.learner_level`, y después sobre las
entidades de `party` y `core.Notice`: el aprendiz entra con una invitación y lee su agenda, su inscripción, su asistencia
y su nivel. La lista entera, con sus campos y sus verbos, está en [el LMS](lms.md#qué-ve-el-alumno). Lo que la plataforma
no trae es la aplicación: la armás vos con `site build` y la das de alta con `site provision` y publicás con
`site publish`. En un sandbox, `site publish` dispara el despliegue del runtime (lo corre control); en producción, el alta
y el despliegue son de tu contacto (ver [un sitio en producción](#un-sitio-en-producción)).

## La clave de Platform del ambiente

El agente de cada sitio habla con Platform con dos claves por empresa y ambiente: la de **sesiones** (`sessions`) y la de
**uso** (`usage`). **Las acuñás y las cargás vos**, en tu máquina, en la consola de Platform de la organización de la
empresa: una clave de service account del ambiente (rol de organización `developer`, miembro del workspace del ambiente,
alcance el workspace del ambiente y vencimiento a no más de seis meses). Nouter no carga ni te entrega la clave.

```sh
nouter-sor site platform-key status <empresa> <ambiente>
nouter-sor site platform-key set <empresa> <ambiente> --kind sessions --workspace wrkspc_… --service-account svac_… --default-workspace wrkspc_… --reason "…"
nouter-sor site platform-key rollback <empresa> <ambiente> --kind sessions --to-version <N> --reason "…"
nouter-sor site platform-key retire-previous <empresa> <ambiente> --kind sessions --reason "…"
nouter-sor site platform-key binding-change <empresa> <ambiente> --kind sessions --workspace wrkspc_… --service-account svac_… --reason "…"
```

- **La clave entra por la entrada estándar o por el pedido sin eco de tu terminal, nunca en una bandera, un archivo ni un
  chat**: no la guardes en el repo, en un archivo ni la pegues en un mensaje o en un issue. La CLI no la imprime, ni en
  un error ni con `--json`, ni queda en el evento; con un pipe lee hasta EOF, quita un salto de línea final y rechaza
  una clave vacía, con espacios internos o de más de 512 bytes (`64`, sin llamar al servidor).
- **`set` la prueba contra el ancla antes de fijarla**: la organización de la empresa, el workspace y la service account
  del ambiente y el Default que se registra en la primera carga (`--default-workspace` es obligatorio mientras no haya
  Default; después es opcional). Si la clave es de otra organización, workspace o cuenta, o no alcanza, rechaza sin
  escribir. Pide sesión de los últimos 10 minutos y una **elevación**; `status` es una lectura sin `--reason` y muestra
  el ancla y las versiones fijadas de `sessions` y `usage` con su último cambio, nunca el valor.
- **`--kind sessions` o `usage`**: `sessions` es la clave de las sesiones del agente y `usage`, la de uso de Platform.
  Cada una fija su propia versión.
- **Después de cargarla, redesplegá los sitios del ambiente:** la clave es un binding del runtime. `set`, `rollback` y
  `binding-change` devuelven los sitios con **redeploy pendiente** y no encolan nada. **Un sitio desplegado sigue usando
  la clave vieja hasta que lo redesplegues; si la revocás en Platform antes del redeploy, deja de funcionar.** Revocá la
  clave vieja en la consola de Platform recién cuando el redeploy de cada sitio terminó. En `production`, `sandbox_full` o
  un ambiente protegido la lista de redeploy sale vacía aunque la clave se escriba: ahí el redespliegue lo coordina tu
  contacto de Nouter.
- **Vuelta atrás y retiro.** `rollback --kind … --to-version <N> --reason "…"` fija de nuevo una versión anterior
  habilitada y no retirada, después de probarla contra el ancla; pide sesión de los últimos 10 minutos y una elevación.
  Una versión retirada contesta `key_retired`. `retire-previous --kind … --reason "…"` deshabilita las versiones
  anteriores a la fijada y guarda su huella **solo si** todos los sitios con agente del ambiente se desplegaron después
  de fijarla (si no, `redeploy_pending` con la lista); nunca deshabilita la fijada y no pide elevación.
- **Cambiar el ancla.** `binding-change --kind … --workspace wrkspc_… --service-account svac_… --reason "…"` cambia el
  workspace y la service account anclados de un sandbox activo sin protección, con una clave nueva por entrada estándar
  o pedido sin eco; pide sesión de los últimos 10 minutos y una elevación. En `production` o un ambiente protegido hoy
  queda `binding_locked`. El operador de Nouter es el único que puede cortar la clave (`disable`) y habilitarla
  (`enable`) en el SOR.

## El camino de la primera publicación

De la declaración a la primera visita, en orden. Lo que cada paso pide está en las secciones de abajo.

1. **Declarar** `site()` y, si el sitio atiende con un agente, `agent()`, en `modules/ext/module.ts`; el `expose` y los
   `roles` salen del techo `external.<audiencia>` de cada entidad.
2. **Ensayar y publicar el modelo**: `nouter-sor model check --commit <sha> --write --reason "…"`, commitear los dos
   archivos y `nouter-sor model publish --commit <sha> --reason "…"`. El sitio viaja en el build del modelo: no se publica
   aparte.
3. **Promover** el `metadata_ref` a un sandbox con `nouter-sor environment promote` (en un sandbox la elevación
   alcanza; en producción de una empresa cliente, con la aprobación de la empresa: [la salida a producción](go-live.md)).
4. **Dar de alta el sitio** en ese sandbox: `nouter-sor site provision <empresa> <ambiente> <sitio> --reason "…"`. Sin
   esto, el sitio queda `declared` y publicar contesta `site_not_provisioned`. En un `sandbox_empty` lo hacés vos; en un
   `sandbox_full`, un `sandbox_partial`, un ambiente protegido o producción, tu contacto de Nouter.
5. **Armar los archivos** en tu máquina con `nouter-sor site build` (o `site dev` para probar el front contra el sitio del
   sandbox antes de publicar).
6. **Publicar** con `nouter-sor site publish` y mirar cómo quedó con `nouter-sor site status`: el estado, la URL, la
   versión que sirve y la configuración pública. Publicar encola un despliegue; `--wait` espera a que termine.
7. **Probar como la audiencia**: una persona de prueba del sitio (`site test-person create`), su credencial si el agente
   usa un vault de Platform, y el login real en la URL del sitio (abajo, «Probar el agente en un sandbox»).

## Probar el agente en un sandbox

El agente del sitio se prueba en un `sandbox_empty` de dev. El **vínculo del agente** del sitio lleva el workspace y el
agente de Platform con su versión, el ambiente, el presupuesto, el modo de login y si exige la misma sesión del
navegador. En un `sandbox_empty` activo y sin proteger de dev, de una empresa que no sea demo ni `control`, lo leés, lo
ponés y lo borrás vos; en el resto, te lo da tu contacto de Nouter. La clave de Platform del runtime —la que usa el
worker del agente para hablar con Platform— **la cargás vos** en tu máquina con `nouter-sor site platform-key set`
([la clave de Platform del ambiente](#la-clave-de-platform-del-ambiente)). Hay dos maneras de probar el agente; las
dos empiezan por tener el vínculo y la clave.

```sh
nouter-sor site agent-link show <empresa> <ambiente> <sitio>
nouter-sor site agent-link set <empresa> <ambiente> <sitio> --provider <proveedor> --agent <id> --agent-version <n> --environment <id> --workspace <wrkspc_…> --budget-usd <monto> --expected-version 0 --reason "…"
nouter-sor site agent-link clear <empresa> <ambiente> <sitio> --expected-version 1 --reason "…"
```

- **`show`** es una lectura sin `--reason` (la CLI manda un motivo fijo): devuelve `agent_link` o `null` si el sitio no
  tiene vínculo. El workspace sale recortado a sus últimos cuatro caracteres; el presupuesto solo lo ve el delegado si la
  última escritura fue suya.
- **`set`** escribe o actualiza el vínculo: exige una **elevación** y una sesión de los últimos 10 minutos, y `--expected-version`
  es `0` en el alta y la versión que leíste con `show` en un update (si no coincide, `STALE_VERSION` con la versión
  actual). `--provider` nombra al proveedor del modelo; `--agent`, `--agent-version` y `--environment` son el agente y su
  ambiente en Platform; `--workspace` es el id `wrkspc_…`; `--budget-usd` es un monto positivo con hasta dos decimales.
  `--agent-login` es `lazy_fresh` o `eager` y `--require-same-sid` es `true` o `false`: si no los pasás, en el alta valen
  `lazy_fresh` y `false`, y en un update conservan lo guardado. Un delegado tiene un tope de presupuesto por vínculo (USD
  50 por defecto; si lo pasa, `FORBIDDEN` con `details.reason: agent_link_budget_exceeded` y `details.max_budget_usd`).
- **`clear`** borra el vínculo: no pide una sesión reciente, pide una **elevación** y `--expected-version` tiene que coincidir con
  la versión actual (o ser `0` si no hay vínculo).
- **Dónde:** el delegado solo escribe y lee el vínculo en un `sandbox_empty` activo y sin proteger de la instalación de
  **dev**; en producción o en otra clase de ambiente contesta `FORBIDDEN` (por ejemplo, `prod_installation`,
  `environment_type` o `protected_environment`).

**La URL del MCP es la del ambiente, no la del sitio.** Es `<origen del ambiente>/mcp`: el origen del ambiente es
`https://<empresa>--<ambiente>.<dominio>`, con el `<dominio>` de los ambientes de tu instalación (te lo da tu contacto),
más `/mcp`. La URL del sitio (`https://s-<empresa>--<ambiente>--<sitio>.<zona>`) sirve
tu front y su `/api/v1/…`, no el MCP. La llamada tiene que ir a esa URL **exacta**: el servidor MCP del agente de Platform y
su vault se eligen por la URL byte a byte.

**La tool.** Se llama `<prefijo>_read`: el prefijo es `<empresa>-<ambiente>` con los guiones pasados a `_`. Para `acme` y
`sbx-1`, la tool es `acme_sbx_1_read`. Un `tools/list` la publica como `acme_sbx_1_read`, y en los eventos de Platform de la
sesión, si el servidor MCP de tu agente se llama `site`, la llamada aparece como `agent.mcp_tool_use` con
`name: "mcp__site__acme_sbx_1_read"`.

**Forma 1: por el sitio, con la persona de prueba.** Es el camino completo del partner. Das de alta una persona de prueba
(arriba, «Una persona de prueba del sitio»), esperás a que `site test-person list` la muestre `active`, entrás a
`https://<host>` y hacés el login real de la persona (el de `/api/v1/auth/login`, no el de la CLI): la invitación llega a
tu buzón, al mail de tu cuenta con el `+qa`. Al abrir el chat, la primera vez el runtime contesta **403 `FORBIDDEN`** con
`details.reason: "agent_reconnect"` en `POST /api/v1/agent/sessions`, y `GET /api/v1/session` trae `"agent": "reconnect"`.
**No es un 401 ni un error de MCP** (MCP usa el 403 para scopes insuficientes; que la persona todavía no conectó su agente
es de Nouter): tu sesión del sitio sigue viva. El gesto de reconectar navega a `GET /api/v1/auth/agent/login?return_to=<ruta>`;
tras la vuelta del login, `GET /api/v1/session` trae `"agent": "ready"` y el chat funciona. Si el vínculo tiene
`agent_login: "eager"`, el encadenado pasa solo en la vuelta del login de la UI.

**Forma 2: con tu propia credencial de Platform.** Si querés probar el MCP del ambiente desde tu propio workspace de
Platform, sin navegador, la CLI emite una credencial para una persona de prueba en dos pasos: el primero imprime la URL
del login de la persona (vence a los 10 minutos) y el segundo, con el `code#state` que muestra la página, canjea.
**Es solo para la instalación de dev**, en un `sandbox_empty` activo, con el sitio activo y una persona de prueba viva:
no se ofrece en producción ni en una demo, donde el servidor lo rechaza con `FORBIDDEN` (por ejemplo, `prod_installation`).

```sh
nouter-sor site test-person credential <empresa> <ambiente> <sitio> <persona> --reason "…"
nouter-sor site test-person credential <empresa> <ambiente> <sitio> <persona> --code '<code>#<state>' --out <ruta> --reason "…"
```

El primer paso pide una elevación y tu delegación `operate`. **La credencial necesita un cliente de evaluación
(`eval_client`) activo en el sitio**: sin él contesta `FORBIDDEN` con `details.reason: "eval_client_missing"`, porque el
cliente se pide al dar de alta el sitio con `nouter-sor site provision … --eval-client`, o al repetir el alta con esa
bandera. Si el sitio ya está provisionado sin él, pedile a tu contacto de Nouter que repita el alta con el cliente de
evaluación y repetí el comando. Sin terminal en stdout el segundo paso no imprime la
credencial: pasale `--out <ruta>` (el archivo se crea nuevo, con modo `0600`). La salida ya tiene la forma del `auth` de un
vault `static_bearer`:

```json
{ "type": "static_bearer", "mcp_server_url": "<origen del ambiente>/mcp", "token": "<token>" }
```

- **El token vale cinco minutos** y es de ese ambiente; la corrida en Platform tiene que entrar en esa ventana. No hay
  refresh ni `mcp_oauth` en la v1: solo `static_bearer`.
- **El vault es de tu workspace.** Platform lo envuelve con su nombre y su vault, y lo cargás con tu propia clave de
  Platform. Un vault es de todo el workspace: cualquier clave con acceso al workspace lo puede usar, y por eso la clave del
  runtime del sitio no se comparte.
- **El agente de Platform** lleva el servidor MCP en la URL exacta de arriba y `auth: "vault"`. Para ver la tool en acción
  mandá un mensaje que obligue a leer (un saludo no la llama): en el stream de Platform aparecen `agent.mcp_tool_use` con
  `mcp__site__<prefijo>_read`, su resultado y `session.status_idle`.
- **El corte:** `site test-person revoke <empresa> <ambiente> <id> --site <sitio> --reason "…"` da de baja a la persona, y
  el borde deja de aceptar su token en ≤ 10 s.

**Ante el 403 `agent_reconnect`.** Es de Nouter, no un error de MCP ni un 401 `AUTH_REQUIRED`. Pide el gesto de reconectar
(`/api/v1/auth/agent/login?return_to=<ruta>`), no el login de la UI: la persona ya está adentro. En las rutas del agente
(`POST /api/v1/agent/sessions`, los mensajes y el stream), un 403 con `details.reason: "agent_reconnect"` y
`details.source: "site_runtime"` dice que el agente no tiene token para esa persona; `GET /api/v1/session` lo anticipa con
`data.agent: "reconnect"`. El 404 `agent_not_enabled` es otra cosa: el sitio todavía no tiene el agente en su despliegue;
pedile a tu contacto que lo despliegue. Un 403 `agent_not_available` dice que la persona no tiene acceso al agente; avisá a
tu contacto.

## Un sitio en producción

En producción, y en un `sandbox_full` o un `sandbox_partial`, el reparto de un sitio es este:

- **Quién pide y cuándo espera aprobación.** Vos publicás, promovés o volvés atrás una versión (`site publish`, `site promote`, `site rollback`). La aprobación de producción es un interruptor de la empresa, `site.Site.release_approval`, apagado por omisión: solo un miembro de la empresa con `site.admin` lo prende o apaga con `site.site.set_release_approval` (`enabled`), nunca el delegado. Apagado, tus publicaciones, promociones y rollbacks en producción se publican directo y reemplazan la versión vigente, como en un sandbox; el publish directo del operador en producción siempre publica directo. Prendido, quedan `pending_approval` (también una promoción del operador) y esperan la aprobación. Un rollback en producción vuelve a cualquier versión que el sitio sirvió y la retención conserva, aprobada antes o no; una versión `revoked` se rechaza.
- **Quién aprueba.** Un miembro de la empresa con `site.admin` en el ambiente de la empresa (`site.release.approve`), nunca quien publicó ni un delegado. Hasta que la apruebe no se sirve: si el sitio ya tenía una versión vigente, esa sigue servida. Si la empresa tiene una sola persona con `site.admin`, esa persona puede aprobar lo que pidió un delegado o el operador. Apagar el interruptor no publica lo pendiente: una pendiente necesita su aprobación o una publicación nueva.
- **Quién sirve.** Después de la aprobación o de una publicación directa, la versión la sirve el despliegue del sitio, que hoy hace el operador de Nouter.
- **Qué ve el partner.** En `production`, `sandbox_full` y `sandbox_partial` el alta (`site provision`), la lectura del estado y de los dominios (`site status`, `site domain status`) y el manejo de dominios (`site domain add`, `rm`, `canonical`) los hace el operador de Nouter (tu contacto). A vos el servidor te contesta `FORBIDDEN` en las escrituras y `NOT_FOUND` en las lecturas; el alta solo la hacés en un `sandbox_empty` activo y no protegido. El dominio propio hoy da `FORBIDDEN` con `prod_installation` en la instalación de producción.

## Lo que hacés vos y lo que hace tu contacto

| El paso | Quién |
| --- | --- |
| La declaración (`site()` y `agent()`) en el `module.ts`, con su historial regenerado y publicada | vos |
| El vínculo del agente del sitio (el workspace, el agente y su versión, el ambiente y el presupuesto de Platform) | vos, con `site agent-link show`, `set` y `clear`, solo en un `sandbox_empty` activo de dev de una empresa que no sea demo ni `control`; en el resto, tu contacto de Nouter |
| La clave de Platform del ambiente (`sessions` y `usage`) para el runtime del agente | vos, en tu máquina, con `site platform-key set`, `status`, `rollback`, `binding-change` y `retire-previous`, en cualquier ambiente activo de una empresa con tu delegación `operate`; la clave entra por la entrada estándar o el pedido sin eco, nunca en una bandera, un archivo ni un chat; el corte y la habilitación son del operador de Nouter |
| El armado de los archivos del sitio en tu máquina | vos, con `nouter-sor site build` |
| La prueba del front en tu máquina contra el sitio de un sandbox, antes de publicar | vos, con `nouter-sor site dev` |
| El alta del sitio en un `sandbox_empty`, con sus redirecciones | vos, con `nouter-sor site provision` (el origen se deriva de la terna) |
| El alta del sitio en un `sandbox_full` o un `sandbox_partial` (datos reales) | tu contacto de Nouter: a vos el servidor te contesta `FORBIDDEN` con `reason: sandbox_full` |
| El alta en un ambiente protegido o que no está activo (borrándose, congelado, por vencer o desincronizado) | tu contacto de Nouter: a vos, `FORBIDDEN` con `reason: protected_environment` o `environment_not_live` |
| La publicación de esos archivos en el ambiente | vos, con `nouter-sor site publish` |
| La vista previa de una rama o un PR en un sandbox, sin tocar la versión publicada | vos, con `nouter-sor site preview open` y `site preview close` |
| La promoción de una versión ya publicada a otro ambiente | vos, con `site promote`; en producción, con el interruptor `release_approval` prendido, la aprueba un miembro de la empresa con `site.admin` |
| El estado del sitio, su URL, la versión que sirve y su configuración pública | vos, con `nouter-sor site status` |
| El alta del dominio propio, su retiro y su host canónico | vos, con `nouter-sor site domain add`, `rm` y `canonical` (en un sandbox de dev; en producción, tu contacto) |
| Los registros DNS del dominio propio | vos en el DNS de la empresa, con lo que devuelve `nouter-sor site domain status` |
| El alta y el despliegue en producción | tu contacto de Nouter ([un sitio en producción](#un-sitio-en-producción)) |

```sh
nouter-sor site build <dir> --entry <archivo> [--trusted-types <política>]… --out <dir> [--source-ref <commit|ref>]
nouter-sor site types (--tenant <empresa> | --manifest <archivo>) --site <slug> --out <dir> [--check]
nouter-sor site headers <dir> --site <slug> [--manifest <archivo>] [--frame-src <origen>]… [--json]
nouter-sor site openapi --out <ruta>
nouter-sor site publish <empresa> <ambiente> <sitio> --from <dir> [--ack-write-verb <verbo>]… [--source-ref <commit|ref>] [--wait <s>] --reason "…"
nouter-sor site preview open <empresa> <ambiente> <sitio> --from <dir> --ref <rama|pr> [--ack-write-verb <verbo>]… --reason "…"
nouter-sor site preview close <empresa> <ambiente> <sitio> <preview> --reason "…"
nouter-sor site promote <empresa> <sitio> --from-env <ambiente> --to-env <ambiente> --bundle-hash <sha256> [--ack-write-verb <verbo>]… --reason "…"
nouter-sor site provision <empresa> <ambiente> <sitio> [--ui-redirect <url>…] [--agent-redirect <url>…] [--eval-client] --reason "…"
nouter-sor site status <empresa> <ambiente> <sitio> [--watch <s>]
nouter-sor site domain status <empresa> <ambiente> <sitio> [<host>]
nouter-sor site domain add <empresa> <ambiente> <sitio> <host> --reason "…"
nouter-sor site domain rm <empresa> <ambiente> <sitio> <host> --reason "…"
nouter-sor site domain canonical <empresa> <ambiente> <sitio> <host> --reason "…"
nouter-sor site test-person create <empresa> <ambiente> --site <sitio> --role <rol> --audience <customer|partner|learner> [--tag <tag>] --reason "…"
nouter-sor site test-person list <empresa> <ambiente> --site <sitio>
nouter-sor site test-person revoke <empresa> <ambiente> <id> --site <sitio> --reason "…"
```

**El origen del sitio no se elige: sale de la terna.** Es `https://s-<empresa>--<ambiente>--<sitio>.<zona>`, con `<zona>`
la zona de sitios de tu instalación, y `site provision` no lleva `--origin`. **Las redirecciones son opcionales:** sin
`--ui-redirect` ni `--agent-redirect`, el alta usa las del origen derivado, `<origen>/api/v1/auth/callback` y
`<origen>/api/v1/auth/agent/callback`, y en un sitio que ya tiene sus clientes, una lista que no pasás deja la registrada.
Pasalas solo para sumar otra vuelta: cada una es exactamente la ruta de su bandera sobre ese host, y la lista de
`--ui-redirect` incluye la del origen. **`--eval-client`** suma el cliente público de evaluación que pide `site test-person
credential`; solo vale en dev y en un `sandbox_empty`. Otro host, un puerto o un dominio propio dan `INVALID_ARGUMENT` con
`reason: host_not_origin`; en dev también se acepta una vuelta a loopback, para probar con `site dev`. Si la etiqueta
`s-<empresa>--<ambiente>--<sitio>` pasa de 63 caracteres, el servidor la recorta; `site status` muestra el origen que quedó.

Para la empresa `acme`, el ambiente `sbx-1` y el sitio `portal`:

```sh
nouter-sor site provision acme sbx-1 portal --reason "alta del portal en el sandbox"
# con una vuelta a loopback para `site dev` (solo en dev), la lista de ui lleva también la del origen:
nouter-sor site provision acme sbx-1 portal \
  --ui-redirect https://s-acme--sbx-1--portal.<zona>/api/v1/auth/callback \
  --ui-redirect http://127.0.0.1:5173/api/v1/auth/callback \
  --reason "alta del portal con site dev"
```

`--source-ref` anota de qué commit o referencia salió el sitio; sin la bandera, `site build` y `site publish` anotan el
commit del repo de la carpeta que arman o publican (el sitio, o el artefacto del `--from`), aunque se corran desde otra;
si esa carpeta no está en un repo, `site publish` usa el repo desde donde se corre, y si no hay ninguno, lo avisan y
siguen. Una referencia con otra forma (letras, dígitos y `. _ / @ : + -`, hasta 200) sale `64`.

`site types` escribe el `.d.ts` y el `site.schema.json` del sitio, con solo lo que el `expose` deja ver de su audiencia, de
dos maneras. Con `--tenant <empresa>` pide el manifest compuesto de tu empresa a la plataforma con tu sesión (un delegado
con lectura sobre la empresa) y no baja nada más: es la forma normal del implementador. Con `--manifest <archivo>` lo lee de
un archivo, sin sesión ni red, que es lo que corre la CI con el manifest commiteado o cacheado. En los dos modos `--check`
no escribe y sale `1` si los archivos del repo están atrasados, y `64` con `site_not_found` si el `--site` no está en el
manifest.

`site types` emite las lecturas (`query`) y las escrituras que el sitio expone y la build acepta, con el mismo techo que
aplica el pedido:

- **`create`**, si está en `expose.verbs` y el bloque lo abre con `stamp`: la entrada son los campos del alta que el sitio
  expone, sin el sello ni el `id`, con la opcionalidad, el `null` y el mínimo del `create.input`; la guarda del alta sale
  en los `@throws` como `forbidden`.
- **`update`**, si está en `expose.writes`: `{ id }` más los campos de `writes.update.fields` que el sitio expone y la
  entidad deja editar en algún estado.
- **Una transición**, si está en `expose.writes` y el bloque la declara en `writes` (puede no estar en `verbs`): la entrada
  es `{ id }` con `WriteOptions`, sin `INVALID_TRANSITION` entre los `@throws`.

Un campo `pii` se escribe en claro, y un `attachment` es el `FileRef` de un `core.File` ya subido. Las tres devuelven
`WriteResult<Tipo del sitio>`, el registro recortado a lo que el sitio expone. Un verbo de `expose.writes` que el bloque no
declara, un techo de alta vacío o un campo del techo sin su tipo salen `65` y lo nombran. `ForAgent` no cambia: las
escrituras son del `ui`. `aggregate` todavía no se proyecta en el sitio: sale `65` con su propio mensaje.

El `site.schema.json` trae en `$defs` la forma de cada entidad y enum del sitio, la entrada y la salida de cada verbo
(`<Tipo>.<verbo>.input` y `<Tipo>.<verbo>.output`, con los sobres `ListResult` y `WriteResult` resueltos y `FileRef` y
`Money` inline), y en la entidad un `x-verbs` con cada verbo, su `scope` y si escribe (`write`).

**Contra un control anterior.** El control tiene que proyectar el techo de las escrituras (la marca `write_ceiling` del
manifest; el modo archivo la deriva del manifest compuesto, no de una proyección guardada). Si no lo trae, `site types` no
emite una escritura sin su techo: cuando el sitio expone una escritura en `verbs`, sale `78` con `write_ceiling_missing` y
pide actualizar el control o usar `--manifest`; cuando solo lee, emite `.d.ts` y `site.schema.json` de lectura y avisa por
stderr que el control no proyecta las escrituras (si el sitio expone alguna en `writes`, no está en estos tipos).

`site headers` lee el `bundle.json` de `<dir>` y el manifest de tu empresa (`--manifest`, local y sin sesión ni red) y
escribe los encabezados que el runtime daría a una respuesta del bundle, sin `X-Request-Id`, que es por pedido: la CSP con
el `frame_src` y los `remote_hosts` que declara el sitio —`--frame-src` es solo el repuesto cuando no hay manifest— y las
políticas de Trusted Types del bundle. Con `--json` los da como objeto, con `frame_src`, `frame_src_source`
(`"declaration"`, `"flag"` o `"none"`), `remote_hosts` y `remote_hosts_source` (`"declaration"` o `"none"`); sin él, un
encabezado por línea. Sale `64` si el `--site` no está en el manifest y `65` si el bundle o el manifest no se leen.
Sirve para cargar esos mismos encabezados en otro servidor —el de pruebas propio, un contenedor, el staging de tu CDN— y
ver lo que va a servir el runtime sin publicar: la CSP del runtime no se cambia desde el bundle.

`site openapi` escribe el documento del runtime que viaja con la CLI (`runtime-openapi.json`), byte a byte: es la forma
legible del contrato del navegador, para leerlo o para un mock, sin abrir sesión.

`site build` no usa sesión ni red: arma los archivos en tu máquina. Con `--trusted-types <nombre>` declarás una política de
Trusted Types del bundle (no se admiten `default` ni `allow-duplicates`). Para probar el front antes de publicar, `nouter-sor site
dev` lo sirve en tu máquina y reenvía la API al sitio de un sandbox, con la sesión de una persona de prueba (abajo, «Probar el
front en tu máquina»). `site publish` los sube al ambiente y **pide una elevación** —`platform.site.publish` está entre
los verbos que la exigen—, igual que promover: si el servicio contesta `ELEVATION_REQUIRED`, se corre el `elevate` de la
sesión y se repite. **El sitio tiene que estar provisionado:** uno que la entrega declara y todavía no se dio de alta
(`declared`) se rechaza con `RULE_VIOLATION` y `site_not_provisioned`; corrés `site provision` primero, y si tu delegación
no puede darla de alta en ese ambiente, la da un operador de Nouter. Un sitio pausado (la entrega dejó de declararlo) sí
publica, pero la pausa retiene la versión hasta que la entrega lo declare de nuevo: el registro lo dice con `will_serve:
false` y `held_by: ["site_paused"]`. `held_by` también lleva `pending_approval` cuando la publicación espera la aprobación
de la empresa y, si el sitio está pausado, los dos motivos juntos (`["site_paused", "pending_approval"]`); aprobarla no la
sirve mientras la entrega no vuelva a declarar el sitio. `will_serve` no promete un despliegue: publicar no despliega, y
`site status` informa el último despliegue terminado.

**Con `--wait <s>`** (`site publish`) la CLI espera el despliegue que encoló esa publicación; **con `--watch <s>`**
(`site status`) sigue el último despliegue del sitio. Las dos piden un tope en segundos, obligatorio y mayor que 0 (si no,
`64` antes de la sesión y sin pedido), y sin la bandera los comandos hacen lo mismo que antes. Imprimen una línea por
cambio de estado (`queued`, `running`, `done`, `failed` o `superseded`) y salen `0` cuando termina `done`, `1` si terminó
`failed` o `superseded` (o si la publicación no encoló un despliegue, DEPLOY_NOT_FOUND), `75` si se acabó el tope con el
despliegue en curso (IN_FLIGHT) o si la publicación quedó retenida sin servir (DEPLOY_HELD, por ejemplo esperando la
aprobación), y `130` con Ctrl-C. Al cortarse, el despliegue sigue en el servidor y el mensaje trae el `execution_id` y el
comando exacto (`site status … --watch 600`) para retomar. Con `--json`, el sobre suma la clave `deploy`. `done` quiere
decir que el job terminó de escribir: la propagación puede tardar hasta un minuto o más en servirse en todas las
ubicaciones. Con `--watch`, si el sitio no tiene ningún despliegue, imprime su estado y sale `0` sin esperar.
`--ack-write-verb <verbo>` reconoce cada escritura —y cada lectura fuera del techo
del sitio— que tu aplicación llame: sin ese reconocimiento, la publicación la rechaza. `site provision` también pide una
elevación: da de alta el sitio en un sandbox con las
redirecciones que cuelgan del origen derivado, y no recibe los secretos de los clientes (los deja entregados). `site status`
es una lectura sin `--reason`: muestra el estado, la URL, los hosts, la versión que sirve y la **configuración pública**, que
es exactamente el `/config.json` del sitio. En producción, `sandbox_full` y `sandbox_partial`, el alta, las lecturas y los dominios son del operador de Nouter. Solo en producción y con el interruptor de la empresa (`release_approval`) prendido, la publicación, la promoción y el rollback esperan la aprobación de la empresa; con el interruptor apagado (el default) publican directo. Después, la versión la sirve el despliegue del sitio: [un sitio en producción](#un-sitio-en-producción). Mientras el sitio esté `declared` (sin provisionar), publicar se rechaza con `site_not_provisioned`.

## Previews de una rama en un sandbox

Un preview es la UI de una rama o un PR servida en un sitio de un sandbox, **sin tocar la versión publicada**: sus
bytes van a un prefijo propio y su fila vive en `site_previews`, no en `site_bundles`. Es para mostrarle a alguien lo
que estás armando antes de publicarlo. Son tres comandos: `site preview open` sobre el verbo `platform.site.preview`,
`site preview close` sobre `platform.site.preview_retire`, y la lectura `site preview list`.

```sh
nouter-sor site preview list <empresa> <ambiente> <sitio>
nouter-sor site preview open <empresa> <ambiente> <sitio> --from <dir> --ref <rama|pr> [--ack-write-verb <verbo>]… --reason "…"
nouter-sor site preview close <empresa> <ambiente> <sitio> <preview> --reason "…"
```

`site preview list` muestra los previews vivos del sitio (hasta 5, vencen a los 7 días) con su `preview_id`, `ref`, `url`,
versión, quién la abrió y cuándo vence, y debajo de cada uno la línea `cerrar:` con el comando exacto de `site preview
close`. La `url` solo viene con nivel `operate`; con `read` la columna muestra `—`. Es una lectura: no lleva `--reason`.

`open` reusa el empaquetado de `site publish` (`--from <dir>`) y suma `--ref`, que es el porqué del preview (la rama o
el PR): el servidor lo **normaliza** —recorta los espacios, pasa a minúsculas, cambia cada corrida de caracteres que no
son `[a-z0-9]` por un guion y saca los guiones de los extremos—, así que PR 27 y `pr-27` son el mismo `ref`. La salida
imprime el `preview` (el id que va en `close`), la `url`, la `versión`, el `vence` y la línea `cerrar:` con el comando exacto para este preview. **La `url`
es la que se comparte:** un host propio del preview, distinto del origen del sitio, y **vence a los 7 días**.

Hay **5 previews vivos por sitio** y **uno por `ref`**: abrir el mismo `ref` otra vez retira el anterior en la misma
transacción y lo dice en la salida. Con el sexto `ref` distinto el servidor contesta `RULE_VIOLATION` con
`reason: preview_quota` y la lista de los vivos (`live_previews`, cada uno con su id, su `ref` y su `expires_at`) para
que retires el que ya no uses con `site preview close`; sin esa lista, la CLI nombra los `live_refs`. `open` pide una
elevación, como `site publish`; `close` no.

Las reglas del ambiente son las de un sandbox: **producción no** (`reason: preview_production`), y un ambiente
protegido, `sandbox_full` o `sandbox_partial` tampoco (`reason: preview_protected_source`): un preview es código de una rama sin revisar y
no se publica en una URL con bearer sobre datos reales. El sitio tiene que estar provisionado, o se rechaza con
`site_not_provisioned` (feedback#136). **Un preview no compite con la versión publicada ni la reemplaza**: el sitio
sigue sirviendo su versión, y retirar el preview —o dejarlo vencer— no cambia la publicación. Cuando el preview ya no
hace falta, `site preview close <preview>` deja la fila `retired` y el runtime borra su host y su script; un id
desconocido, o de otro sitio, da `NOT_FOUND`.

## Un dominio propio del sitio

Un dominio propio es un subdominio de la empresa —`tienda.empresa.com`— que sirve el mismo sitio que su origen. Tiene que
ser un subdominio: el apex (`empresa.com`) pide un `A` y una IP estática y hoy el alta lo rechaza con `INVALID_ARGUMENT`
(`details.reason: "host_apex"`). Tampoco entra un dominio de Nouter (`host_platform`), uno que otro sitio ya haya tomado
(`host_taken`) ni más de 9 dominios no retirados por sitio (`too_many_hosts`).

El dominio propio está disponible para el delegado en un **sandbox de dev** (`sandbox_empty`, activo y sin proteger); en
un `sandbox_full`/`sandbox_partial` los tres verbos contestan `FORBIDDEN` (`sandbox_full`); en `production`, `production_environment`; y en la
instalación de producción, `prod_installation`, hasta la fila 6.1. El camino lo lleva la CLI (`nouter-sor`): vos declarás el host, cargás el DNS de
tu empresa con lo que te dice `site domain status` y mirás el estado; la plataforma crea el custom hostname y el
certificado, activa el host y lo sirve. La CLI no tiene credenciales del proveedor ni de la nube.

Los cuatro comandos:

```sh
nouter-sor site domain add <empresa> <ambiente> <sitio> <host> --reason "…"
nouter-sor site domain status <empresa> <ambiente> <sitio> [<host>] [--json]
nouter-sor site domain rm <empresa> <ambiente> <sitio> <host> --reason "…"
nouter-sor site domain canonical <empresa> <ambiente> <sitio> <host> --reason "…"
```

Los tres verbos de escritura piden `--reason`; `add` y `rm` además piden una elevación (si el servicio contesta
`ELEVATION_REQUIRED`, corrés el `elevate` de la sesión y repetís el comando); `canonical` no la pide, y `status` es una
lectura sin `--reason`. `add` es idempotente mientras la fila no esté retirada y devuelve la fila tal como está; `rm`
también es idempotente (un host que el sitio no tiene contesta `retired`).

**El camino:**

1. **El alta.** `nouter-sor site domain add <empresa> <ambiente> <sitio> <host> --reason "…"` deja el dominio
   `requested`. El host se normaliza (minúsculas, punycode); si ya es de otro sitio en un estado posterior al desafío,
   contesta `host_taken` en el alta; si otro sitio recién lo pidió (`requested`/`challenge_pending`), no bloquea: gana el
   que pruebe su DNS.
2. **El desafío.** El trabajo de la plataforma pasa la fila a `challenge_pending` con un TXT
   `_nouter-challenge.<host>` con su valor. `nouter-sor site domain status` te lo devuelve en `dns_records`. Cargalo
   **primero** en el DNS de la empresa: es la prueba de que el dominio es tuyo y sin él no se crea nada en el proveedor.
3. **Los registros de la plataforma.** Cuando el desafío resuelve, la fila pasa a `challenge_verified`, se crea el custom
   hostname y queda en `awaiting_dns`; `site domain status` trae los `dns_records` completos: el **TXT de propiedad**
   (informativo, el `ownership_verification`) y los registros de **validación del certificado** (DCV: un
   CNAME `_acme-challenge.<host>` con delegación, o un TXT si tu DNS no permite delegar) y el **CNAME de ruteo** del host
   al target de la zona que configura Nouter (hoy `edge.nouter.page`). Cargá los que devuelve; si el host no apunta a
   ese target, la fila queda con `error: dns_not_pointing` y se reintenta.
4. **La activación.** Con el hostname y el certificado `active` y el DNS apuntando al target, la fila pasa a `verified` y
   la plataforma la activa (`active`): suma los callbacks exactos del host a los clientes y encola el despliegue que
   escribe el host en el borde. El host tarda hasta 60 s en servirse por la caché del borde; comprobalo con
   `curl -sS "https://<host>/config.json"`.
5. **El canónico y el retiro.** `site domain canonical <empresa> <ambiente> <sitio> <host> --reason "…"` elige el host
   al que redirige la navegación del sitio, entre sus dominios **activos** o su propio origen (para volver al host de la
   plataforma). El resto de los hosts redirige con **308** solo las navegaciones (`GET`/`HEAD` con `Sec-Fetch-Mode:
   navigate` o `Accept: text/html`); no redirige `/api/*`, el callback, `/api/internal` ni `/invite*`, y la sesión está
   sellada al host que la minteó (una cookie de otro host no autentica). `site domain rm <empresa> <ambiente> <sitio>
   <host> --reason "…"` retira el dominio: la fila pasa a `retiring`, se sacan los callbacks y el host del KV, y el
   custom hostname se borra en el proveedor; `site domain status` lo muestra `retired` cuando terminó. Para volver a usar
   el mismo host, esperá `retired` y pedilo de nuevo.

**Los estados:** `requested`, `challenge_pending`, `challenge_verified`, `awaiting_dns`, `pending_ssl`, `verified`,
`active`, `moved`, `expired`, `retiring` y `retired`. `pending_ssl` espera el certificado; `verified` es «host y
certificado listos»; `active` es «el sitio se sirve en ese host»; `moved` es que el DNS dejó de apuntar al target (o
venció la validación) y el host deja de servirse: retiralo y pedilo de nuevo; `expired` es el desafío que no se verifica en **7 días**, y para reintentar también se retira y se vuelve a pedir. Un `error` en la salida lo explica: `host_taken` (otro
sitio ganó el host), `host_orphan` (había en el proveedor un custom hostname que la fila no creó: no se adopta y lo mira
tu contacto de Nouter), `dns_not_pointing` (el CNAME no apunta al target) o los del alta (`host_apex`, `host_platform`,
`too_many_hosts`). El runbook del operador está en `docs/operacion-sitios.md` («El dominio propio: estados y runbook del
fallo») y el detalle del job y del segundo token en `scripts/sites/README.md`.

## El acceso de una persona al sitio

Una persona entra al sitio con su acceso (`party.external_access`), y el ciclo es fijo:

- `create` lo deja `invited`, y la invitación la manda `site.invitation.send`.
- Pasa a `active` solo cuando la persona canjea la invitación en el sitio: ningún verbo lo activa en su nombre.
- Con el acceso `active`, `suspend` lo pausa y `reactivate` lo vuelve a abrir.
- `revoke` lo cierra para siempre, desde cualquiera de los tres estados. Para frenar una invitación que todavía no se canjeó,
  se revoca: `suspend` y `reactivate` sobre un acceso `invited` dan `INVALID_TRANSITION`.

## Las páginas de la invitación y de error

El runtime sirve las páginas de la invitación y de error; no son del bundle de tu aplicación y las rutas `/invite`,
`/invite/` y `/invite/verify` están reservadas (`site build` rechaza el bundle que las trae).

- **La invitación** llega por correo como `https://<origen>/invite#code=<código>`: el código va en el fragmento, así que
  el navegador no lo manda en ningún pedido. La página 1 lo lee, lo envía por `POST /api/v1/auth/invitation` y navega a
  `/invite/verify`, otro documento que ya no tiene el código y que pide un desafío de Turnstile antes de
  `POST /api/v1/auth/invitation:verify`. En un dominio propio las dos rutas redirigen al origen canónico del sitio, que
  es donde queda la sesión.
- **El diseño:** las páginas usan el marco de las páginas de Nouter (`nouter-page`): el nombre del sitio (y su logo, si
  lo declaraste) arriba, una tarjeta centrada de 512 px, los tokens de color de Kumo y modo oscuro según
  `prefers-color-scheme`; los estilos y las fuentes van inline y no se cargan recursos externos.
- **Un solo idioma por página:** el del sitio (`site.Site.locale` si está definido) o el que pide el navegador en
  `Accept-Language`, con `es` por omisión; ya no se apilan español e inglés en la misma página.
- **La invitación no muestra recuperación de contraseña:** la página de la invitación y `invitation_failed` no llevan el
  renglón de recuperación, porque el ingreso es por código. `/signin` y las páginas de error con reintento sí lo muestran
  cuando el ingreso usa contraseña.
- **Las páginas de error** usan la misma marca y muestran al pie una referencia (`Referencia: <request_id>`) y el
  contacto de soporte del sitio, si lo tiene. `login_failed` e `invitation_failed` ofrecen «Volver a intentar»;
  `invitation_reopen` aparece cuando `/invite/verify` no tiene una invitación pendiente que sirva y pide volver a abrir
  el enlace en una pestaña nueva; `account_suspended`, `rate_limited`, `site_not_found` y `site_unavailable` explican el
  caso sin botón.
- **Si una invitación falla:** abrí el enlace en una pestaña nueva (el código queda en el historial de la pestaña y la
  página 2 se niega a correr si lo encuentra); si el desafío de Turnstile no carga, probá otro navegador o desactivá un
  bloqueador que lo frene; si sigue fallando, pedí una invitación nueva. Para una persona de prueba, esa «invitación
  nueva» es darla de alta de nuevo (o el reenvío que corresponda).

## Una persona de prueba del sitio

Para entrar al sitio de un sandbox como lo haría alguien de la audiencia, das de alta una **persona de prueba**:

```sh
nouter-sor site test-person create <empresa> <ambiente> --site <sitio> --role <rol> --audience learner --tag qa --reason "probar el alta"
```

- **Dónde:** solo en el `sandbox_empty` de la instalación de dev, con el sitio `active`. Con producción, con
  `sandbox_full` o en la instalación de producción contesta `FORBIDDEN`, y una demo no tiene sandbox. Si el sitio no está
  `active`, contesta `FORBIDDEN` con `details.reason: site_not_active`: si falta el alta, corré `site provision`; si está
  activo en el control pero en el ambiente falta su fila `site.Site` o no está activa, el alta puede quedar
  `failed (site_not_active)` en la lista: creá y activá `site.Site` en el ambiente (`site.site.create` y
  `site.site.activate`, rol `site.admin`) y volvé a crear la persona.
- **Quién:** pedís con tu delegación activa de nivel `operate` sobre la empresa.
- **El rol y la audiencia:** el rol tiene que ser uno de los que el sitio declara para su audiencia, y no de administración
  (`admin`, `owner` y parecidos se rechazan). La audiencia (`customer`, `partner` o `learner`) es la del sitio.
- **El mail:** no lo elegís. El ambiente arma la persona con el mail de tu cuenta, con `+<tag>` si pasás `--tag`
  (minúsculas, dígitos y guiones, hasta 20); si tu mail ya tiene un `+`, el pedido se rechaza. Por eso la invitación solo la
  canjeás vos, aunque el link se filtre: la herramienta no sirve para invitar a terceros.
- **El tope:** 10 personas vivas por defecto, por sitio y por delegado; las pendientes cuentan.

El alta no es instantánea: la toma el worker del ambiente, así que `site test-person list` la muestra primero `pending` y
después `active`. La lista trae el id, el estado, el estado del acceso, el estado de la entrega de la invitación, el tag y
una pista debajo de cada problema, nunca el mail: las columnas de entrega son `entrega pendiente`, `entregada`,
`en sumidero`, `rebotada` y `entrega fallida` (con su código entre paréntesis si lo hay, por ejemplo
`entrega fallida (quota)`). Una invitación `rebotada` avisa que revisés que tu mail exista; cada `finish_code`
(`site_not_active`, `role_forbidden`, `invitation_sender`, …) tiene su pista con lo que hay que hacer. Cuando terminás,
`site test-person revoke <empresa> <ambiente> <id> --site <sitio> --reason "…"` la da de baja: una pendiente se cancela
en el acto y una activa pierde el acceso cuando el ambiente lo cierra.

## Probar el front en tu máquina

`site dev` sirve tu front en `http://127.0.0.1:<puerto>` y reenvía la API al sitio publicado de un **sandbox de dev**, con la
sesión de una persona de prueba. Así ves el front con la API, los permisos y los errores reales, sin publicar cada cambio.
No usa tu login de la CLI ni habla con producción.

```sh
nouter-sor site dev --origin https://<host> --front dist --session-file ~/.sitio-sesion --spa
nouter-sor site dev --origin https://<host> --front http://127.0.0.1:5173 --session-file ~/.sitio-sesion
```

- **`--origin`** es el origen del sitio en el sandbox, como lo da tu contacto: `https://` y el host, sin ruta. Solo acepta
  sitios de un sandbox de dev sin datos reales (`sandbox_empty`); con producción o con un sandbox de datos reales
  (`sandbox_full` o `sandbox_partial`) sale 64, y no hay forma de saltearlo.
- **`--front`** es la carpeta que armó tu bundler (o la que dejó `site build`; si tiene `bundle.json`, se sirve su `entry`) o
  tu servidor de desarrollo, si ya lo tenés corriendo en tu máquina (solo `http://127.0.0.1`, `http://localhost` o
  `http://[::1]` con puerto). Con el servidor de desarrollo, la recarga en caliente funciona por el mismo puerto.
- **`--spa`** contesta con `index.html` una ruta que no es un archivo, como el runtime. **`--port`** cambia el 7357.
- **La sesión** va en un archivo que solo podés leer vos (`chmod 600`), o por la entrada estándar con `--session-stdin`.
  Nunca por argumento.

Al arrancar, imprime una URL con `?token=`: abrila tal cual. Es el secreto de esa corrida, y sin él el proxy contesta 403. Si
cerrás y volvés a arrancar, la URL cambia.

**La sesión de la persona de prueba.** `site dev` no hace el login: lo hacés vos en el sitio del sandbox.

1. Abrí `https://<host>` en el navegador y entrá como la persona de prueba (arriba, «Una persona de prueba del sitio»).
2. En las herramientas del navegador (Application → Cookies → `https://<host>`), copiá el valor de `__Host-session`. Es
   `HttpOnly`: `document.cookie` no lo muestra, las herramientas sí.
3. Guardalo solo en un archivo con `chmod 600`, sin que quede en el historial de la terminal: nada de `echo <valor> >`.
   Con `umask 077; cat > ~/.sitio-sesion`, pegás, Enter y Ctrl-D, y el archivo nace con `600`. O no lo guardes: pasalo por la
   entrada estándar con `--session-stdin` (en macOS, `pbpaste | nouter-sor site dev --origin https://<host> --front dist --session-stdin`).
4. Si la sesión vence, la API contesta `SESSION_EXPIRED` (401): volvé a entrar, copiá la nueva y reiniciá `site dev`.

**Lo que tenés que saber:**

- Tu front llama a la API con rutas **relativas** (`/api/v1/...`, `/config.json`), como en producción. Un front que escribe
  `https://<host>` se saltea el proxy y el navegador lo bloquea.
- El login (`/api/v1/auth/...`, el logout incluido) no pasa por `site dev`: la sesión se cambia en el sitio del sandbox.
- La sesión de prueba usa los topes reales del sitio: un front que consulta en bucle ve `429`, como lo vería publicado.
- **La CSP depende del modo.** Con `--front <dir>`, `site dev` sirve los mismos encabezados que el runtime —la CSP completa,
  con el `frame-src` y el `connect-src` de la declaración (`frame_src` y `remote_hosts`) y Trusted Types— y **es el modo
  que reproduce lo publicado**: si tu front carga así, carga publicado. Para que `frame_src` y `remote_hosts` salgan de la
  declaración, pasá `--manifest <archivo>`; sin manifest, `--frame-src` o `frame-src 'none'`. Con `--front <url>`, la CSP
  mínima queda aplicada —Vite inyecta el CSS en un `<style>` y con la del
  runtime no cargaría nada en dev— y la del runtime viaja en `Content-Security-Policy-Report-Only`, con `report-to` hacia
  un endpoint local del proxy: cada violación se imprime en la terminal como `site dev: la CSP del runtime bloqueó …`.
  Hasta 32 por envío, y si hay más, una línea con «… y N más»; el envío puede demorar unos segundos porque el navegador
  las junta antes de mandarlas. Ese modo avisa y no bloquea; lo que quieras bloquear de verdad, probalo con `--front
  <dir>`. En el modo dev server (`--front <url>`), sin `--manifest` ni `--frame-src`, al arrancar avisa por stderr que la
  CSP del runtime va con `frame-src 'none'`: si tu front enmarca un player, pasá los orígenes con `--frame-src` o
  declaralos en el manifest.

**Lo que ni el e2e en Chromium ni el modo dev server muestran.** Una rama que solo corre en WebKit de iOS: React Aria, por
ejemplo, inserta un `<style>` en `usePreventScroll` solo ahí, y la CSP del runtime (`style-src 'self'`) lo bloquea. En un
e2e con Playwright y WebKit, fijá `navigator.platform` con `addInitScript` antes de cargar la página
(`Object.defineProperty(navigator, "platform", { get: () => "iPhone" })`), así la rama corre en tu máquina; y probá el front
con `--front <dir>`, que es el modo que aplica la CSP del runtime.

Para volver a una versión anterior no hace falta rearmar nada: `site rollback` vuelve a publicar una que el historial del
sitio ya tiene, y **el contenido sale del servidor, no de un directorio**. El `--hash` es el `bundle_hash` que devolvió una
publicación anterior; el historial lo lee el equipo con `sor site bundles` y te pasa el hash. El rollback es una publicación
nueva: **pide la misma elevación** que `site publish` y el ack de los verbos que hoy son escritura o no están declarados.
En un ambiente `production` el rollback vuelve a cualquier versión que el sitio sirvió y la retención conserva, aprobada
antes o no. Con el interruptor de aprobación apagado (el default) se publica directo, como en un sandbox; con el
interruptor prendido vuelve como **versión pendiente**, con [el mismo reparto que una publicación](#un-sitio-en-producción).
Un hash `revoked` contesta `RULE_VIOLATION` (`bundle_revoked`), y uno que solo existió como pendiente reemplazada, nunca
servida, contesta `FORBIDDEN` (`bundle_never_served`). Lo que todavía no se puede es iniciar el rollback desde la empresa
sin un delegado ni el operador (D5, C3931).

```sh
nouter-sor site rollback <empresa> <ambiente> <sitio> --hash <bundle_hash> [--ack-write-verb <ref>]… --reason "…"
```

## Una aplicación hecha con un bundler (React y Vite)

`site build` no compila nada: toma la carpeta que ya armó tu bundler, la valida y escribe la misma carpeta con un
`bundle.json` (la ruta, el `sha256` y el tamaño de cada archivo). La identidad de la versión es el hash de ese `bundle.json`.
Con React y Vite, el camino completo es el de abajo. El ejemplo completo, versionado y probado contra las reglas del bundle
está en [examples/react-vite/README.md](examples/react-vite/README.md): copialo, corré `npm ci && npm run build` y seguí con
los comandos.

```sh
npm create vite@latest mi-sitio -- --template react
cd mi-sitio && npm install
npx vite build                                   # deja dist/
nouter-sor site build dist --entry index.html --out ../mi-sitio-bundle
nouter-sor site publish <empresa> <ambiente> <sitio> --from ../mi-sitio-bundle --reason "…"
```

`site build` sale 0 si el bundle sirve y escribe `--out`, que tiene que no existir o ser una carpeta vacía. Sale 2 con
`RULE_VIOLATION` (`details.reason` `bundle_problem`, más la lista de problemas) cuando el bundle rompe una regla, y en ese
caso no escribe nada. Sale 64 si la carpeta de entrada no existe. Para volver a armar, borrá `--out` o usá otra.

**Lo que tiene que cumplir la configuración del bundler:**

- **`--entry index.html`, con `index.html` en la raíz.** Toda ruta que no es un archivo (un deep link como `/agenda/3`) la
  contesta el runtime con `/index.html` y un 200: es el modo SPA del runtime. El builder acepta otro `--entry`, pero
  entonces los deep links no vuelven a tu aplicación: **la vuelta de la SPA es `/index.html`, no el `entry`**, y `site build`
  lo avisa por `stderr` cuando el `entry` no es `index.html`.
- **`base` en `/`, que es lo que trae Vite.** Con `base: "/app/"` o `"./"` el build pasa igual, pero la página pide sus
  scripts a una ruta que no existe. El runtime contesta esas rutas con `index.html`, así que el script llega como HTML y la
  aplicación no monta. Nada lo avisa antes de publicar.
- **Sin `_headers`, `_redirects`, `sw.js` ni `_worker.js`; nada bajo `/api` ni `/__runtime`; y ni `/config.json`, ni
  `/invite`, ni `/invite/`, ni `/invite/verify`** (esas cuatro, exactas: `/invite/x` es tuya). Esas rutas son del runtime. Si alguno de esos archivos o rutas está en el bundle, el build falla. Los encabezados y la CSP los pone el
  runtime, y un archivo del bundle no los cambia.
- **Los topes**, provisorios: 4 MiB por archivo, 5 MiB en total, 1000 archivos y 512 bytes por ruta, y 8 MiB por pedido (el cuerpo completo que viaja al publicar o abrir un preview).

**La CSP es estricta y solo se abre por declaración:** `script-src`, `style-src`, `connect-src` y `font-src` aceptan solo
el mismo origen, salvo los `remote_hosts` que declares en el `connect-src`; `img-src` acepta además `data:`; y Trusted Types
está prendido. La app que arma la plantilla de React de Vite
funciona sin cambios: lo medimos el 30/11 con Vite 8.4.0, en Chrome y con la CSP exacta. Lo que se rompe:

- **Una fuente chica que Vite pasa a `data:`.** `build.assetsInlineLimit` (4 KiB por defecto) inlinea los assets chicos, y una
  fuente en `data:` queda bloqueada. Excluí las fuentes con
  `assetsInlineLimit: (file) => /\.(woff2?|ttf|otf)$/.test(file) ? false : undefined`. Una imagen inlineada sí pasa. El
  ejemplo usa `assetsInlineLimit: 0`, que no inlinea nada; si preferís que las imágenes vayan como `data:` y las fuentes no,
  la función también sirve.
- **El estilo inline** (`<style>` o el atributo `style=""`), las hojas y las fuentes de otro origen (un CDN de fuentes),
  `eval` y `new Function`, y `innerHTML` con un string. Los estilos van en archivos del bundle. Si una librería necesita una
  política de Trusted Types, declarala con `--trusted-types <nombre>` (no se admiten `default` ni `allow-duplicates`).
- **Un `fetch` a otro origen**, incluido el servidor de desarrollo de Vite: el sitio solo habla con su propio runtime, salvo
  los hosts que declares en `remote_hosts`.

**Cómo habla tu aplicación con el SOR.** No compiles una URL de API. Al arrancar, leé `GET /config.json`: trae `site`,
`tenant`, `env`, `env_type`, `audience`, `min_age`, los `flags` públicos y `api_base` (`/api/v1`). Después:

- `GET /api/v1/session` dice si la persona entró. Si entró, trae el `csrf_token`, el `whoami`, el aviso de una invitación
  fallida en `invitation` y el estado del agente del sitio en `agent`: `"ready"` (se puede conversar), `"reconnect"` (hay
  que reconectar una vez, con el gesto a `/api/v1/auth/agent/login`), `"relogin"` o `null` (el sitio no tiene agente para esta
  persona ahora). Si
  no entró, mandala a `/api/v1/auth/login?return_to=<ruta>`, y lo mismo con un 401 `AUTH_REQUIRED` de cualquier llamada.
- **Si el sitio declara agente**, el bundle conversa con él por `POST /api/v1/agent/sessions` (abrir), `POST
  /api/v1/agent/sessions/{conversation_id}/messages`, `GET …/stream` (el SSE) y `POST …/close`, del mismo origen, con
  `credentials: "same-origin"` y `X-CSRF-Token` salvo el `GET` del stream. La apertura devuelve `conversation_id`,
  `stream_url` y `ai`; un 403 con `details.reason: "agent_reconnect"` pide el gesto de reconectar, no el login.
- Cada verbo es `POST /api/v1/verbs/<verbo>`, del mismo origen y con `credentials: "same-origin"`, con
  `Content-Type: application/json` y con `X-CSRF-Token`. Sin el token, o con otro `Origin`, contesta `CSRF_INVALID`. En
  una escritura mandá una `Idempotency-Key`, así reintentar no la duplica.
- `POST /api/v1/verbs:batch` agrupa hasta 12 lecturas. No admite escrituras.

**Los verbos que llama tu aplicación.** `site build` lista los que encuentra escritos en los `.js` y `.html`
(«verbos observados»). Si encuentra una URL armada en tiempo de ejecución, lo marca con `dynamic`. Al publicar, cada
escritura (y cada lectura fuera del techo del sitio) pide su `--ack-write-verb <verbo>`. Ese reconocimiento es gobierno, no
seguridad: el SOR autoriza cada llamada con la sesión de la persona.

**Si el sitio publicado no se ve.** Un `dist/` incompleto no da 404: la vuelta de la SPA devuelve `index.html` con `200`, así
que un chunk que falta, o un `base` que no es `/`, llega como `text/html` y el navegador marca un error de MIME (`nosniff`).
Mirá la consola y el panel de red antes de volver a publicar. Además, un bundle que pasa los 5 MiB se rechaza en el publish, y
una versión **publicada** no es lo mismo que una **servida**: en producción, con el interruptor `release_approval` prendido, espera la aprobación de la empresa, y después la sirve el despliegue del sitio ([un sitio en producción](#un-sitio-en-producción)); hasta entonces la URL no la sirve.

Cada cambio de superficie externa —un sitio, un rol suyo, un agente, un `frame_src`— aparece como una fila en el informe de
permisos del PR, y desde la declaración hasta la ejecución lo impone el servidor.

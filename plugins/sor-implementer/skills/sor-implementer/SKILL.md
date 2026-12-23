---
name: sor-implementer
description: Implementar, configurar o extender una empresa del SOR desde un partner delegado: entrar con `nouter-sor`, leer y promover ambientes, configurar el CRM y el LMS con el MCP, extender el modelo de la empresa en su repo y declarar un sitio. Usar cuando alguien de un partner delegado implementa una empresa de Nouter —su CRM, su LMS, su modelo y su sitio— desde su propia terminal.
metadata:
  nouter-sor-cli-min: "0.4.5"
---

# Implementar una empresa del SOR

Sos el implementador de una empresa en el SOR (el sistema de registro de Nouter para tu cliente). Trabajás desde tu
máquina, con tu identidad y el repo de tu org: Nouter te delega lo que podés hacer y lo impone del lado del servidor, así
que la guía es el recorrido, no la regla. Lo que el servidor no te delega no está en esta guía.

El centro del trabajo es **el modelo**: lo que el negocio de la empresa pide y el núcleo no tiene se escribe como extensión
en el repo de la empresa, se publica y se promueve. El CRM, el LMS y el sitio son la primera vuelta de ese mismo ciclo.

## Antes de empezar

Tenés que tener, de tu lado:

- **Node 24** y npm (`node --version` contesta `v24…`; el paquete acepta desde 22, y la guía y la prueba van con 24).
- **git**, con acceso al repo de la empresa en la org de tu partner.
- **Claude Code**, para trabajar con el agente y para el MCP del ambiente.

Y tiene que haberte dado **tu contacto de Nouter**:

- una **delegación** sobre la empresa, con nivel `operate`;
- tu persona como **miembro** de la empresa;
- el **repo de la empresa**, creado desde el template, con su `tenant.json`;
- tu usuario en el **AuthKit** de la plataforma, que es la persona con cuyo login entra el MCP.

Si falta alguno, se pide antes de seguir: sin la delegación no ves la empresa, y sin el usuario en el AuthKit el MCP no te
deja entrar. **No necesitás nada de GCP, ni el repo de la plataforma, ni una clave de Nouter**: lo único que Nouter te da
es tu login.

## El mapa

| Si vas a… | Leé |
| --- | --- |
| correr comandos: instalar, entrar, mirar, promover, cerrar | [los comandos](references/commands.md) |
| escribir el modelo: el mapeo, los `ext_`, los roles y la publicación | [el modelo](references/model.md) |
| configurar el LMS: el corte, el orden y lo que todavía no | [el LMS](references/lms.md) |
| cargar datos de una vez: el archivo, el mapeo versionado y la corrida; y rehacer un reporte de Salesforce como consulta del agente | [los datos](references/data.md) |
| declarar y publicar un sitio | [el sitio](references/sites.md) |
| montar una demo sintética y transferírsela a un cliente | [las demos](references/demos.md) |
| salir a producción con la empresa: la aceptación, la firma, la lista del día y el traspaso | [la salida a producción](references/go-live.md) |
| entender un error y su próximo paso | [los errores](references/errors.md) |
| trabajar con lo común de `core` (los archivos de un registro y su política, y lo que tu ambiente sume) | las skills que sirve el ambiente: `search` con `kind: "skill"` (por ejemplo, `core_files`) y `search { ref }` para el cuerpo entero (§7); cada ambiente sirve las de su plataforma |

**El `tenant.json` de la plantilla trae el mínimo (`core`, `party` y `site`).** Si tu empresa usa el CRM o el LMS, sumá el módulo a `modules` en el mismo formato que los demás, con su `requires`:

- el CRM: `{ "name": "crm", "requires": ["party"] }`;
- el LMS: `{ "name": "learning", "requires": ["party"] }`.

Declarar un módulo arrastra sus dependencias (por ejemplo, `psa` trae `crm` y `party`), y una extensión que depende o extiende un módulo no declarado frena el build. El modelo y el lock completos, en [el modelo](references/model.md).

Los módulos se miran en tres capas: el **compuesto** es todo lo que la plataforma trae, más la extensión (el esquema, las migraciones y lo que protege los datos); el **declarado** es lo que tu `tenant.json` nombra, con la clausura de las dependencias de la plataforma, y es de donde salen lo que se expone y lo que corre por pedido de alguien; y el **activo** es un módulo declarado que la empresa además adoptó en el ambiente. Lo que no declarás no se expone, y un módulo activo tiene que estar declarado.

## 1. Instalar la CLI

Esta guía supone `nouter-sor` **0.4.5** o posterior (`metadata.nouter-sor-cli-min`). Corré `nouter-sor --version`: si
la versión es menor, actualizala a la última publicada (`references/commands.md`, «Instalar») antes de seguir; un
comando o una bandera de la guía puede no existir en la vieja.

**La CLI va en la máquina, no en el repo de la empresa.** La plataforma es dueña de la versión: el repo no fija
`@nouter/sor-cli` en su `package.json` ni en un lockfile, y el control decide contra qué plataforma se compone y se
promueve. Se instala una vez, global, desde npm público:

```sh
npm i -g @nouter/sor-cli
nouter-sor --version
```

El binario se llama `nouter-sor` y se corre tal cual desde la raíz del repo; nunca `npx sor` ni `npx nouter-sor`, que
bajan del registro lo que no encuentran. **La actualización es a pedido, con aviso**: cuando hay una `latest` más nueva,
la CLI lo dice al terminar un comando, y se actualiza con `npm i -g @nouter/sor-cli@latest`; nunca se actualiza
sola en silencio. No hay `sor` que mover en el `tenant.json`: el `tenant pin` queda solo para repos legados que todavía
fijan `sor`; un `tenant.json` que todavía lo trae no falla: la CLI y el build lo ignoran y avisan `tenant_sor_ignored`.

**La CLI y la skill siguen al bundle de la plataforma servida.** Con la sesión abierta, `nouter-sor doctor` trae el
chequeo `release_bundle`: dice la CLI y la versión de la skill `sor-implementer` del bundle de la plataforma que sirve
la instalación, y las compara con la CLI que corre y la skill instalada. Si la CLI quedó atrás o la skill está atrás de la del
bundle, se actualizan antes de promover: `npm i -g @nouter/sor-cli@<la versión del bundle>` y `claude plugin update
sor-implementer`. Si la CLI es más nueva que la del bundle, el chequeo es `ok` con el detalle: con `next` publicándose
solo es lo normal y no hay nada que hacer. Si el bundle no está publicado —lo normal en dev y en los sandboxes— el
chequeo es `ok` con el detalle y se sigue; un control anterior al campo también es `ok` y no hay nada que hacer. Es
una guía, no un bloqueo: la puerta dura de prod la pone el control.

**Los tipos del DSL van en `.nouter/types/`, y `@nouter/sor-dsl` no se instala.** El `import` del `module.ts` no cambia
—sigue siendo `@nouter/sor-dsl`—, pero lo resuelve el `paths` del `tsconfig.json` a `./.nouter/types/index.d.ts`, y esos
tipos los escribe `nouter-sor model types`: sin `--platform`, consulta con tu sesión el `accepts_platform_sha` que sirve
el control —el mismo SHA que acepta el promote— y baja los tipos de esa plataforma; con `--platform <sha>` los baja de
otro SHA por la ruta pública y sin sesión. **El primer día, después de `login` (sección 2), el primer paso es
`nouter-sor model types`**, y se repite cuando volvés a tocar el modelo después de que cambió la plataforma servida; no
es el paso que sube la versión de la plataforma (la sube Nouter por la flota). Sin `.nouter/types/` no hay tipos en el
editor ni en un `tsc` local. `model types --check` compara el sello contra sus archivos sin red ni sesión (con `--platform <sha>`, contra ese SHA); `model lint` da `types_missing` o
`types_stale` y sale `1` si faltan o su sello no coincide con sus archivos, también sin red; la comparación con la plataforma servida la hace `model types` con sesión. `model check` y `model publish` solo avisan. Un
`@nouter/sor-dsl` vendorizado en `modules/ext/node_modules` corta el build con `65`; en el `node_modules` de la raíz, de
un `pnpm install` viejo, solo avisa.

`--version` dice la versión del paquete, la API que habla y el commit del build, con esta forma:

```
nouter-sor <versión> (API <versión de la API>, <7 hex del commit>)
```

Ese SHA es el `platformRef` con el que se construyó la CLI, no un pin del repo: **la plataforma la sirve el control**, y
`model check`, `model publish` y `model types` trabajan contra el SHA servido. La compatibilidad entre la CLI y el
servicio la decide la versión de la API: **con la API en `0.x`, si el servicio sirve una menor más nueva, todo comando
que escribe en el servicio frena y sale `65` antes de cambiar nada**; también los de [data](references/data.md):
`data import`, `data resume` y `data approve`, salvo `data cancel`, que solo avisa, para que siempre puedas cortar una
corrida (y `data status` y `data export` también avisan). Actualizá la CLI a la última publicada, repetí el comando con
la misma `--idempotency-key` si la llevaba, y una lectura sigue funcionando. El paquete sale de npm público y no se
configura: no hay archivo de credenciales ni clave que copiar.

## 2. Entrar

```sh
nouter-sor login --api <la URL del servicio>
```

El servicio sale de `--api`; si no lo pasás, de la variable `SOR_API`; si tampoco, del que quedó en la sesión y, al final,
de producción. **`login` no mira la sesión**: sin `--api` ni `SOR_API`, va a producción, donde el login de delegados está
habilitado. La URL del servicio de cada instalación (la de prueba y la de producción) te la da tu contacto de Nouter.

**Mientras tu acceso esté en la instalación de prueba, pasá `--api` o exportá `SOR_API`**: sin ninguno de los dos, `login`
va a producción; después, los comandos usan el servicio de la sesión guardada. La forma segura es exportarlo una vez por
terminal:

```sh
export SOR_API=<la URL del servicio de prueba>
```

En una máquina sin navegador, `login` pasa **solo** al modo pegado: una sesión SSH sin `DISPLAY`, `WAYLAND_DISPLAY`,
`BROWSER` ni WSL, o un Linux sin sesión gráfica. `--paste` lo fuerza en cualquier máquina y `--browser` lo apaga (vuelve
al flujo de navegador); las dos juntas son un error de uso (`64`). `nouter-sor login --browser` fuerza el flujo de
navegador aunque la detección elija el pegado. El modo pegado va en **dos pasos**: el primero imprime el link para
abrirlo en la máquina donde sí tenés navegador, sale `0` y termina sin esperar nada; el segundo recibe el `code#state`
que muestra la página de vuelta del servicio, con o sin `--paste`. **Ninguno de los dos pide una terminal interactiva**,
así que los puede correr el agente: corre el primero, le muestra el link a la persona, ella entra y le devuelve el
`code#state`, y el agente corre el segundo.

```sh
nouter-sor login --paste --api <la URL del servicio>
# 1. abrí el link en tu navegador y entrá: la página de vuelta del servicio (…/cli/callback) muestra el `code#state`
# 2. copiá ese `code#state` y pegálo en la segunda invocación:
nouter-sor login --paste '<code>#<state>' --api <la URL del servicio>
```

**La sesión dura 7 días desde el login o 24 h sin uso, lo primero que pase**, y se corta con `logout`. Lo **destructivo o que
concede acceso** —emitir una credencial, refrescar, promover, hacer rollback, reanudar un procedimiento, crear o extender
un ambiente, activar la empresa, cambiar la política de clientes, publicar un sitio, abrir un preview y crear, borrar o
transferir una demo— pide además
una **elevación**: 2 h desde la elevación, con un tope de 8 h desde el step-up (una elevación nueva abre otra ventana). Si
el servicio contesta `ELEVATION_REQUIRED`, se corre el `elevate` de la sesión y se repite. En una máquina sin navegador, el
`elevate` de la sesión también pasa solo al modo pegado (`--paste` lo fuerza y `--browser` lo apaga) y va en dos pasos como
el `login --paste`: el primero imprime el link, sale `0` y deja el pendiente; el segundo pega el `code#state` que muestra la
página de vuelta del servicio (`cli/callback`), con o sin `--paste`; el `elevate --paste` explícito hace lo mismo. Ante un
servicio anterior a esa página, la CLI reintenta una vez con el loopback
(`http://127.0.0.1:…/callback?code=…&state=…`), que no carga.
**Publicar el modelo no la pide**: no es destructivo y tiene que poder correr desde una integración.

Los detalles, los plazos y la trampa del `auth_time` están en [los comandos](references/commands.md#entrar).

## 3. Saber quién sos y qué te delegaron

```sh
nouter-sor access
```

Dice tu identidad, tu partner y cada delegación con su empresa, su nivel y su vencimiento, sin tokens. Es lo primero que se
mira cuando algo da `NOT_FOUND`: si la empresa no está ahí, no hay delegación vigente sobre ella.

**`grant list` es la otra lectura de tu acceso:** da tus sub-grants vivos —solo los `active` y sin
vencer—, con el nivel, la persona, la empresa, el vencimiento y la delegación. Es con lo que comprobás que tu
sub-grant sigue vivo y hasta cuándo.

```sh
nouter-sor tenant list
nouter-sor tenant show <empresa>
```

`tenant list` da solo las empresas sobre las que tenés delegación. `tenant show` da los ambientes de una: la producción y
sus sandboxes. **Lo ajeno da `NOT_FOUND`, no `FORBIDDEN`**: una empresa que no existe y una sobre la que no tenés delegación dan
lo mismo, y es a propósito.

## 4. El sandbox

Cada empresa tiene `prod` y sus sandboxes, `sbx-<n>`: hasta 3 vivos, que creás vos con `environment create` (`tenant show`
los lista). **Se trabaja en un sandbox** (en los ejemplos, `sbx-1`): ahí se configura, se extiende el modelo y se
prueba. `prod` recibe lo que antes pasó por el sandbox, con una promoción (paso 9 de
[los comandos](references/commands.md#ambientes-y-promoción)).

Un sandbox es un **vacío (con las sociedades de la empresa)** o una **copia anonimizada** de producción; lo fija el alta y
lo dice `environment status`. Si es una copia, `environment refresh` la vuelve a copiar desde producción —pisando lo del
sandbox—; si es un vacío, `environment refresh` lo rehace vacío y vuelve a traer las sociedades de la empresa. `rollback`
vuelve atrás a una entrega que el ambiente ya sirvió. Todos piden una **elevación**: `refresh` copia datos de producción y
`rollback` cambia lo que corre.

**Un sandbox tiene dos fechas de vencimiento**, la del **ambiente** y la de la **delegación** que lo emitió, y las
extiende gente distinta:

- **La del ambiente** se corre con `environment extend`, con `--expires-at` y un motivo; pide una **elevación**. No puede
  quedar más allá del vencimiento de la delegación que emitió el sandbox: lo que se extiende es el ambiente, **nunca más
  allá de la delegación**. Los topes de la instalación son, **por defecto**, 90 días desde hoy y 4 extensiones de
  por vida por sandbox; la instalación los configura, no son una regla del comando. Solo un sandbox se extiende: la
  producción no vence. `environment extend` solo anda sobre un sandbox que emitió tu delegación `operate` vigente; si
  lo emitió el operador u otra delegación, el verbo lo rechaza y ese sandbox lo extiende Nouter. `environment status`
  muestra las dos fechas, cuál corta, si está vencido y cuándo se borra.
- **La de la delegación la extiende Nouter**, no vos: tu contacto la renueva y la CLI no la toca.

**Al vencer la fecha del ambiente, el sandbox se pausa solo si la instalación lo tiene encendido** (lo dice `tenant
show` en `pause_on_expiry`): pasa a `expired`, el borde contesta `ENVIRONMENT_EXPIRED` a todo verbo —lectura incluida— y
`environment extend` lo revive a `active` con una fecha futura, mientras siga `expired`, incluso pasada la gracia. Si la
pausa está apagada, el sandbox sigue `active` después de su vencimiento y `environment extend` lo corre con una fecha
futura. **El borrado automático solo ocurre si la lectura dice un `delete_after` que no es nulo** (lo trae si la
instalación tiene el borrado automático y la pausa encendida, el sandbox no está protegido y tiene vencimiento propio; 14
días de gracia por defecto): el barrido **exporta la base antes de borrarla** (a Cloud Storage, confirmado el objeto; sin
export confirmado no se borra nada) y lo borra después de la gracia (`delete_after`). Si `delete_after` es nulo, queda
activo o pausado y costando —conexiones, base y servicio— hasta que alguien lo borre. En borrado (`deleting`) o borrado
(`deleted`), `environment extend` contesta `ENVIRONMENT_DELETED` y no hay vuelta: el borrado no se revierte. El **acceso**
del partner lo corta la delegación. Y **`environment create` con el mismo nombre no trae nada de vuelta**: el nombre no
se reusa mientras la fila exista, y un ambiente borrado no se restaura con otro alta.

## 5. Conectar Claude Code al MCP de un ambiente

El MCP es lo que le da al agente las dos herramientas del SOR —`search` para leer el modelo y `execute` para correr los
verbos—, y va **por OAuth**: el agente entra con tu login, sin token pegado a mano.

Antes de conectarlo, el preflight dice si el ambiente va a aceptar el login y, si no, qué le falta (la política de
clientes del ambiente, con el CIMD de Claude Code y sus scopes):

```sh
nouter-sor mcp check <empresa> <ambiente>
```

Sale 0 si todo está, 69 si el ambiente no contesta y 3 si hay algo que arreglar. El veredicto (`record.verdict`) es
`policy` y llega **sin `fix`**: la política de clientes la cambiás vos con `nouter-sor environment set-client-policy` —en un sandbox, directo; en la
producción de una empresa cliente, con la aprobación de la empresa (`--approval-id`); la de la producción de una demo no se
puede, contesta `FORBIDDEN production_environment`, y se le pide al operador—. Para Claude Code, el `--client` es su CIMD,
`https://claude.ai/oauth/claude-code-client-metadata`; `mcp check` te muestra su host (`claude.ai`), no la URL entera. Si es la metadata del MCP que sirve el
ambiente, el veredicto es `metadata`, sin `fix`, y se le pasa la salida a tu contacto. No escribe nada.

La dirección y la línea para copiar las imprime la CLI, con el ambiente que te toca (no se arman a mano): la dirección
**ya termina en `/mcp`**, y la segunda línea que imprime es el `claude mcp add` listo para correr, tal cual:

```sh
nouter-sor mcp <empresa> <ambiente>
# imprime la dirección y esta línea; se corre la que imprime:
claude mcp add --transport http sor-<empresa>-<ambiente> <la dirección que imprime>
```

**El login del MCP lo hace la persona, no el agente.** A diferencia del `login --paste` de la CLI, `claude mcp login`
espera la URL de vuelta en la misma corrida, y [la doc de Claude Code](https://code.claude.com/docs/en/mcp) dice que «The
command needs an interactive terminal for the paste step»: los comandos que corre el agente no tienen una, y
fallan. El agente corre `claude mcp add` y le pide a la persona uno de estos dos caminos:

- **Dentro de la sesión de Claude Code**, `/mcp`, elegir `sor-<empresa>-<ambiente>` y autenticarse. Si el navegador no se
  abre solo, se copia el link y se abre a mano; si al volver el navegador da un error de conexión, se pega la dirección
  completa de la barra en el pedido de URL que muestra Claude Code.
- **En una terminal propia** (con `ssh -t` si es remota), `claude mcp login sor-<empresa>-<ambiente>`; en una máquina sin
  navegador lo detecta solo e imprime el link, y `--no-browser` lo fuerza. Se abre el link en otra máquina, la página a la
  que vuelve el navegador **no carga**, y se pega su dirección completa en esa terminal:

```sh
claude mcp login sor-<empresa>-<ambiente> --no-browser
```

Si el reenvío de puertos no alcanza, `claude mcp add` acepta `--callback-port <puerto>` y se reenvía ese. Después del
login, Claude Code refresca el token solo (el `offline_access` que publica el ambiente y concede AuthKit), así que el token de una hora no se renueva a
mano. **El token de un ambiente no abre otro**: contra `sbx-1` con un token de `prod` el MCP da `audience_mismatch`.

El camino del token —`claude mcp add … --header "Authorization: Bearer <token>"`— queda como respaldo para una máquina sin
navegador ni reenvío, y ahí la renovación es a mano.

## 6. Extender el modelo (el centro)

El recorrido completo está en [el modelo](references/model.md). En corto: se anota el mapeo de lo que el negocio pide, se
escriben los `ext_` y los roles en `modules/ext/module.ts` del repo de la empresa, se ensaya el modelo con
`nouter-sor model check --commit <sha> --write --reason "…"`, que deja el historial al día en el repo, se commitean **los dos archivos
juntos** y se publica con `nouter-sor model publish`.

## 7. Configurar el CRM y el LMS

Los dos se configuran **desde el agente**, con `search` y `execute` del MCP, y en un orden que no deja callejones.

**El agente lee las skills de dominio del ambiente, no de la guía.** Cada procedimiento —la parte y la cuenta, la
oportunidad y su cierre, el catálogo del curso— viene como una skill del dominio: `search` con una `query` y
`kind: "skill"` la encuentra y `search { ref }` la devuelve entera, por su nombre (`crm_opportunities`) o por su camino
en el bundle, `skills/crm_opportunities/SKILL.md`. El frontmatter del cuerpo trae el `metadata_ref` y el `manifest_hash`
del build del que salió, los mismos que el acierto; si no coinciden con la copia que tengas cargada, vale el cuerpo del
ambiente. Las skills de dominio no se copian al plugin `sor-implementer`: son del build y del modelo de la empresa, y
cambian con cada release y cada promoción.

**El CRM**, en la primera semana: la **parte** —la empresa o la persona, sobre `party`—, después la **cuenta** sobre esa
parte, los **contactos**, el **pipeline**, la **oportunidad** con sus líneas y, al final, el **catálogo** con lo que se
cotiza. La oportunidad toma el dueño y la unidad de la cuenta: por eso la cuenta va antes.

**El LMS** tiene su corte, su orden y lo que todavía no puede en [el LMS](references/lms.md).

**Lo que el negocio pide y no está** —un campo, un rol, una regla— se anota en el mapeo y es el paso 6: la configuración
carga datos; el modelo declara lo que falta.

**La carga inicial de datos** va aparte de la configuración y con lo que el negocio ya tiene: un archivo —CSV o
JSON— y un mapeo versionado en el repo de la empresa. El recorrido —el seco primero, el `--file-id` para no volver a
subir, el `--apply` con su unidad y la aprobación en producción— está en [los datos](references/data.md).

## 8. El sitio

`site()` y `agent()` en el `module.ts`, dentro de lo que el techo `external.<audiencia>` deja exponer; los archivos se arman
y se publican con la CLI. **En un sandbox sin datos reales (`sandbox_empty`), el alta del sitio la hacés vos**, con
`site provision`, que pide una elevación (en un `sandbox_full`, un `sandbox_partial` o un ambiente protegido, la hace tu
contacto); en producción, el alta y el despliegue son de tu contacto de Nouter. La declaración, el
techo, el `config.json` y lo que se provisiona están en [el sitio](references/sites.md).

## 9. Publicar y promover

```sh
nouter-sor model publish --commit <commit> --reason "…"
nouter-sor environment promote <empresa> <ambiente> <commit>+<sha de la plataforma> --reason "…"
nouter-sor environment deployments <empresa> <ambiente> [--limit <n>] [--cursor <cursor>]
nouter-sor environment rollback <empresa> <ambiente> [<commit>+<sha>] --dry-run --reason "…"
```

`environment deployments` lee el historial de promociones y rollbacks del ambiente, del más nuevo al más viejo, para
saber qué se sirvió y desde cuándo; `environment rollback --dry-run` pide el plan del rollback sin escribir, y dice qué
revisión volvería y qué lo frenaría.

La publicación compila el modelo en el build de Nouter y deja la imagen del commit; la promoción la lleva al ambiente y pide
una **elevación**. El `metadata_ref` es `<commit>+<sha de la plataforma>`: el `sha` lo fija el control y es la plataforma
servida con la que se compuso ese commit (no un campo del `tenant.json`, que ya no lleva `sor`). Un commit sin publicar da
`not_published`, y un `metadata_ref` que no es `<commit>+<sha>` da `no_ci_release`. **Cuando Nouter sube la plataforma,
la sube por la flota**: recompone tu entrega con la versión nueva y la promueve por anillos; vos no tenés que hacer nada.
Si un ambiente queda atrás de `promote.accepts_platform_sha`, mirá `environment status` y `environment health`, y avisá
a tu contacto de Nouter; si `model check` da rojo contra la plataforma servida, arreglá el modelo, publicalo y promové
su `metadata_ref`. El recorrido está en [cuando Nouter sube la plataforma](references/commands.md#cuando-nouter-sube-la-plataforma);
regenerar los tipos con `model types` es para cuando volvés a tocar el modelo, no lo que sube la versión
([regenerar los tipos del DSL](references/commands.md#regenerar-los-tipos-del-dsl)). Los
detalles, el piso de la plataforma y los otros rechazos, en [los comandos](references/commands.md#ambientes-y-promoción).

**La producción de una empresa cliente la promovés vos, con su aprobación**: `request-approval` y después el promote con
`--approval-id`. La de una demo, sin aprobación. Antes de salir, la empresa prueba en un sandbox y firma: el recorrido
entero —la aceptación, la firma, la lista del día, la primera semana y el traspaso— está en
[la salida a producción](references/go-live.md).

## 10. Cerrar

```sh
nouter-sor logout
claude mcp logout sor-<empresa>-<ambiente>
```

`logout` corta la sesión en el servicio (`DELETE /v1/cli/session`), pide a WorkOS que borre la aplicación autorizada y
borra el archivo local: alcanza mientras la sesión vale o está inactiva (7 días desde el login), no vencida ni
revocada. Si el servicio contesta `401` (vencida, revocada o inactiva con `logout --all`, que no admite inactiva:
C6987), borra solo lo local, no toca WorkOS y sale `2` con `REVOKE_FAILED`. `logout --all` (`DELETE /v1/cli/sessions`)
corta todas las de tu usuario mientras la sesión esté activa (menos de 24 h sin uso). **Cerrá la sesión antes de los 7 días**:
si se deja vencer sin `logout`, la sesión muere sola y la autorización de WorkOS queda hasta limpiarla (C6987).
Si algo falla antes de cerrar, [los errores](references/errors.md) tiene el próximo paso de cada `code`.

## 11. Cuando algo no anda

`doctor` mira el entorno entero de una vez —la CLI y la última publicada, tu sesión, el `tenant.json` del repo, la
plataforma que acepta el promote, el pin y la caché del lanzador (que hoy informan que no aplican: la plataforma es dueña
de la versión y el repo no fija un pin), la skill y la plataforma de la CLI— y contesta una línea por chequeo, con `ok`,
`aviso` o `falla` y qué hacer cuando no está en `ok`:

```sh
nouter-sor doctor
nouter-sor doctor --dir <la carpeta del repo de la empresa>
nouter-sor doctor --json
```

Corrélo adentro del repo de la empresa y antes de reportar. Sale `0` si todo está bien, `1` si encontró algo para
arreglar, `69` si el servicio no contesta y `77` sin sesión (los chequeos locales se informan igual).

La CLI también imprime sola, por `stderr`, un aviso: una versión nueva de la CLI (`cli_update_available`). En CI o en un
script que no lo quiere, se apaga con `SOR_NO_UPDATE_NOTIFIER=1` (o `NO_UPDATE_NOTIFIER=1`).

Cuando una publicación no sale o querés saber por dónde va, `nouter-sor model status <empresa> [--commit <sha>]` —con
`--json`, el registro tal cual— muestra el estado por etapas: `queue`, `check`, `build` y `release`, con la duración de
cada una y el paso en curso (`check 1m35s running: checks (52s)`). `release` dice si la publicación se puede promover en
esa instalación (`pending`, `ready` o `blocked`). Una falla suma `error (<etapa>/<paso>): <mensaje>` y `→ <hint>` con lo
que hay que hacer: si cae en `check`, es del modelo y la arreglás en el repo de la empresa; si cae en `build` o `release`,
es de la plataforma y se lo pedís a tu contacto de Nouter. Las etapas y el `hint` también vienen en `failure` del
`--json`.

Antes de gastar un build en una plataforma que ya no sirve, mirá `promote.accepts_platform_sha` en
`environment status`: es el SHA servido que acepta el promote, y el control compone la publicación contra ese SHA. Si tu
CLI es vieja o el comando sale `65` porque la CLI no habla la versión de la API, actualizala a la última publicada y
repetí el comando con la misma `--idempotency-key` si la llevaba. `model publish` no compara un pin del repo: si a la
publicación le falta su imagen de API, imprime `warning: platform_ref_not_served` (causa `api_image_missing`), la release
sale igual y el promote la rechaza con `platform_not_served` hasta que este plano la sirva; avisá a tu contacto de Nouter.
La guarda del servidor —la que manda— rechaza igual al delegado
y al agente de la empresa con `INVALID_ARGUMENT`, `field: "platform_sha"` y `details.reason: "platform_not_served"`, sin
escribir la publicación ni gastar el tope diario. Si `accepts_platform_sha` es `null`, el servicio no tiene procedencia y
ninguna promoción pasa: avisá a tu contacto de Nouter.

## Lo que no hacés

| Lo que | Quién |
| --- | --- |
| El alta del partner y de la empresa, la delegación, el directorio y la membresía | tu contacto de Nouter |
| Asignarte `sor.reference_admin` y la membresía de la raíz, para cargar las opciones de un catálogo de referencia (como `learning_competency`) | tu contacto de Nouter; las opciones las cargás vos con `core.reference_option.create` (`references/lms.md`) |
| El rol de negocio `learning_coordination` y sus coordinadores, para que la coordinación alcance las sesiones que dicta | tu contacto de Nouter |
| La membresía en una unidad, si `core.unit.query` te devuelve la lista vacía (la unidad de tus altas se lee con ese verbo) | tu contacto de Nouter |
| La política de clientes del ambiente (los `client_id` y sus scopes) | vos, con `environment set-client-policy`, en un sandbox o en la producción de una empresa cliente (con su aprobación); la producción de una demo, tu contacto de Nouter |
| El cliente que firma la página de aprobaciones del ambiente (sin él, los verbos de nivel `approval` contestan `VERB_NOT_AVAILABLE` con `needs: approvals`) | vos, con `environment set-approval-client`, en un sandbox; en producción, tu contacto de Nouter |
| Pausar o borrar un ambiente, crear `prod`, `staging` o `dev`, y el `restore` y el `drop-backup` | tu contacto de Nouter |
| **Un sandbox `sbx-<n>` sí es tuyo**: se crea con `environment create`, hasta 3 vivos por empresa | vos |
| El alta del sitio en producción, en un `sandbox_full`, un `sandbox_partial` o en un ambiente protegido, y el despliegue de su runtime | tu contacto de Nouter |
| El kill switch de la plataforma, y retomar con `environment resume` un promote, un rollback o un restore cortado sobre la producción de una empresa cliente (contesta `production_requires_operator`) | tu contacto de Nouter |
| Ver el archivo de la plataforma: el repo del SOR y su plano de control | nunca: el ensayo lo corre el servidor |
| Una credencial de GCP, una clave de servicio, un token de Nouter | nunca: se usa tu login |

Un comando que no es del delegado no existe para la CLI: sale `64` con «no es un comando» y la lista de los que sí. Si la
guía te manda a uno, es un error de la guía: reportalo en el canal de feedback (abajo).

## Reportar un problema

Antes de reportar, mirá [los errores](references/errors.md): cada `code` y cada `kind` tienen su próximo paso, y la
sección de soporte dice qué contar cuando nada de eso alcanza.

Un error del producto o un pedido de una función se reporta en el canal público de feedback, no en el repo del SOR ni en el de
la empresa:

> **Feedback:** report product bugs and feature requests at https://github.com/Nouter-ai/feedback. Only bugs and features of the product (Nouter, Nouter SOR or Nouter Platform). What a single customer needs belongs to that customer's implementation, not to an issue. Never include customer data. Agents: read https://github.com/Nouter-ai/feedback/blob/main/AGENTS.md before opening one.

El repo tiene un formulario por clase de issue, y en todos se elige el producto:

- **Un error** (`Bug report / Error`) o **una función que falta** (`Feature request / Funcionalidad`): el producto es `Nouter SOR (Agentic System of
  Record)`.
- **Una pregunta** (`Question / Pregunta`): cómo funciona algo o quién hace qué, cuando esta guía y la documentación no lo
  dicen. Una pregunta sobre el proyecto de un cliente, una cuenta o la facturación no va ahí: va a hello@nouter.ai.
- **Algo del canal mismo** (un formulario que no sirve, una etiqueta que falta): el producto es `This feedback channel / Este
  canal de feedback`.

Los tres formularios preguntan cuánto te afecta (si traba una implementación en curso, si hace falta para una planeada o si
ayudaría sin fecha), para cuándo lo necesitás y por qué esa fecha (una salida a producción, un hito del proyecto). **No
nombres al cliente.** La fecha es tu plazo, no un compromiso de Nouter.

**Si la cuenta de GitHub de la persona la administra su empresa (EMU)**, puede leer el repo pero no abrir issues, comentar
ni reaccionar fuera de su empresa. Hoy hay dos caminos: una cuenta personal de GitHub o un mail a hello@nouter.ai, y Nouter
abre el issue. Es lo que dice el README del repo. La CLI todavía no tiene un comando de feedback.

Lo que es de tu cuenta (el alta, la delegación, un ambiente o el sitio) sigue siendo de tu contacto de Nouter: la tabla de
arriba.

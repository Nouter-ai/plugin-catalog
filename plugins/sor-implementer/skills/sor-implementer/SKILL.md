---
name: sor-implementer
description: Implementar, configurar o extender una empresa del SOR desde un partner delegado: entrar con `nouter-sor`, leer y promover ambientes, configurar el CRM y el LMS con el MCP, extender el modelo de la empresa en su repo y declarar un sitio. Usar cuando alguien de un partner delegado implementa una empresa de Nouter —su CRM, su LMS, su modelo y su sitio— desde su propia terminal.
metadata:
  nouter-sor-cli-min: "0.2.1"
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
| declarar y publicar un sitio | [el sitio](references/sites.md) |
| montar una demo sintética y transferírsela a un cliente | [las demos](references/demos.md) |

## 1. Instalar la CLI

Esta guía supone `nouter-sor` **0.2.1** o posterior (`metadata.nouter-sor-cli-min`). Corré `nouter-sor --version`: si
la versión es menor, subí la CLI del repo de la empresa (`references/commands.md`, «Instalar») antes de seguir; un
comando o una bandera de la guía puede no existir en la vieja.

**La CLI va en el repo de la empresa, no en la máquina.** El `package.json` del repo la fija como dependencia de
desarrollo y exacta; se instala con el gestor del repo (el de su lockfile) y se usa con su ejecutor, desde la raíz:

```sh
npm install   && ./node_modules/.bin/nouter-sor --version   # la primera vez: escribe el package-lock.json
npm ci        && ./node_modules/.bin/nouter-sor --version   # con el lockfile ya en el repo: lo que corre la CI
pnpm install  && pnpm exec nouter-sor --version          # pnpm-lock.yaml
yarn          && yarn nouter-sor --version               # yarn.lock
```

**La primera vez es `npm install`**: un repo recién creado no tiene `package-lock.json`, y `npm ci` sin lockfile falla sin
hacer nada. Desde el primer commit, `npm ci`. Con npm se corre el binario por su ruta, `./node_modules/.bin/nouter-sor`:
`npx` usa el local, pero si falta lo baja del registro, y el alias `--no-install` de npm 11 solo saltea la pregunta («The
`--no-install` option is deprecated, and will be converted to `--no`», npm); la ruta no consulta el registro.

**En esta guía, `nouter-sor <comando>` es esa invocación**: `./node_modules/.bin/nouter-sor`, `pnpm exec nouter-sor` o
`yarn nouter-sor`, según el lockfile. El binario se llama `nouter-sor`; nunca `npx sor` ni `npx nouter-sor`, que bajan del
registro lo que no encuentran en el repo.

**Los tipos del DSL van en `.nouter/types/`, y `@nouter/sor-dsl` no se instala.** El `import` del `module.ts` no cambia
—sigue siendo `@nouter/sor-dsl`—, pero lo resuelve el `paths` del `tsconfig.json` a `./.nouter/types/index.d.ts`, y esos
tipos los escribe `nouter-sor model types` desde el objeto que publica la plataforma para el `sor` de tu `tenant.json`.
**El primer día, después de `login` (sección 2), el primer paso es `nouter-sor model types`**, y se repite después de cada
cambio de plataforma (el bump); sin `.nouter/types/` no hay tipos en el editor ni en un `tsc` local.
`model lint` da `types_missing` o `types_stale` y sale `1` si faltan o quedaron de otro SHA; `model check` y
`model publish` solo avisan. Un `@nouter/sor-dsl` vendorizado en `modules/ext/node_modules` corta el build con `65`; en el
`node_modules` de la raíz, de un `pnpm install` viejo, solo avisa.

Es lo que recomiendan Wrangler («installing Wrangler locally in your project (rather than globally)», Cloudflare) y
Prisma: la herramienta viaja con el proyecto, dos repos de plataformas distintas no se pelean por un binario global, y la
CI usa la misma versión que vos. `npm i -g @nouter/sor-cli` es solo para operar fuera de un repo, donde no hay dónde
fijarla.

**La CLI y el `sor` de tu repo son el mismo commit.** `--version` muestra la versión, la API y los primeros siete hex del
SHA con el que se construyó, con esta forma:

```
nouter-sor <versión> (API <versión de la API>, <7 hex del commit>)
```

Ese SHA —completo, 40 hex— es el del campo `sor` del `tenant.json`, y es el `nouter.platformRef` de la versión que tenés
fijada: `npm view @nouter/sor-cli@<versión> nouter.platformRef` lo dice para una versión, y `npm view @nouter/sor-cli
nouter.platformRef` para la última. La relación va en las dos direcciones: **cuando el repo sube de versión de la
plataforma, `sor` en `tenant.json` pasa a ser el `platformRef` de esa versión**, y el mismo commit sube la dependencia: la
receta es [cambiar de plataforma](references/commands.md#cambiar-de-plataforma), y la corrés vos. `nouter-sor tenant pin`
no sirve para eso: mueve el `sor` a la plataforma con la que ya se publicó un commit de tu repo. No hace falta compararlos
a mano: si no coinciden, `model check` y `model publish` se niegan con un `64` que dice los dos y
el comando que los empareja. El paquete sale de npm público y no se configura: no hay archivo de credenciales ni clave
que copiar.

## 2. Entrar

```sh
nouter-sor login --api <la URL del servicio>
```

El servicio sale de `--api`; si no lo pasás, de la variable `SOR_API`; si tampoco, del que quedó en la sesión y, al final,
de producción. **`login` no mira la sesión**: sin `--api` ni `SOR_API`, va a producción. La URL del servicio de cada instalación (la de prueba y la de producción) te la da tu contacto de Nouter.

**Mientras tu acceso esté en la instalación de prueba, `SOR_API` es obligatorio.** Sin él, la CLI va a la de producción,
donde el login de delegados todavía no está habilitado: el `login` sale `64` y te dice que entres a la de prueba con
`--api`. La forma segura es exportarlo una vez por terminal:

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
concede acceso** —emitir una credencial, refrescar, promover, hacer rollback, reanudar un procedimiento, crear un ambiente,
activar la empresa, cambiar la política de clientes, publicar un sitio y crear, borrar o transferir una demo— pide además
una **elevación**: 2 h desde la elevación, con un tope de 8 h desde el step-up (una elevación nueva abre otra ventana). Si
el servicio contesta `ELEVATION_REQUIRED`, se corre el `elevate` de la sesión y se repite. En una máquina sin navegador, el
`elevate` de la sesión también pasa solo al modo pegado (`--paste` lo fuerza y `--browser` lo apaga) y va en dos pasos como
el `login --paste`: el primero imprime el link, sale `0` y deja el pendiente; el segundo pega la URL de vuelta del loopback
(`http://127.0.0.1:…/callback?code=…&state=…`), que no carga, con o sin `--paste`; el `elevate --paste` explícito hace lo
mismo.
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
el sandbox. **Lo ajeno da `NOT_FOUND`, no `FORBIDDEN`**: una empresa que no existe y una sobre la que no tenés delegación dan
lo mismo, y es a propósito.

## 4. El sandbox

Cada empresa tiene dos ambientes: `prod` y `sbx-1`. **Se trabaja en `sbx-1`**: ahí se configura, se extiende el modelo y se
prueba. `prod` recibe lo que antes pasó por el sandbox, con una promoción (paso 9 de
[los comandos](references/commands.md#ambientes-y-promoción)).

`sbx-1` puede ser una **copia anonimizada** de producción o un sandbox **vacío**; lo fija el alta y lo dice `environment
status`. Si es una copia, `environment refresh` la vuelve a copiar desde producción —pisando lo del sandbox— y `rollback`
vuelve atrás a una entrega que el ambiente ya sirvió. Los dos piden una **elevación**: `refresh` copia datos de producción y
`rollback` cambia lo que corre.

## 5. Conectar Claude Code al MCP de un ambiente

El MCP es lo que le da al agente las dos herramientas del SOR —`search` para leer el modelo y `execute` para correr los
verbos—, y va **por OAuth**: el agente entra con tu login, sin token pegado a mano.

Antes de conectarlo, el preflight dice si el ambiente va a aceptar el login y, si no, qué le falta y qué tiene que pedirle
tu contacto de Nouter (la política de clientes del ambiente, con el CIMD de Claude Code y sus scopes):

```sh
nouter-sor mcp check <empresa> <ambiente>
```

Sale 0 si todo está, 69 si el ambiente no contesta y 3 si hay algo que arreglar: si es la política de clientes, con el
`fix` exacto que corre el operador; si es la metadata del MCP que sirve el ambiente, sin `fix`, y se le pasa la salida a tu
contacto. No escribe nada.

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

**El CRM**, en la primera semana: la **parte** —la empresa o la persona, sobre `party`—, después la **cuenta** sobre esa
parte, los **contactos**, el **pipeline**, la **oportunidad** con sus líneas y, al final, el **catálogo** con lo que se
cotiza. La oportunidad toma el dueño y la unidad de la cuenta: por eso la cuenta va antes.

**El LMS** tiene su corte, su orden y lo que todavía no puede en [el LMS](references/lms.md).

**Lo que el negocio pide y no está** —un campo, un rol, una regla— se anota en el mapeo y es el paso 6: la configuración
carga datos; el modelo declara lo que falta.

## 8. El sitio

`site()` y `agent()` en el `module.ts`, dentro de lo que el techo `external.<audiencia>` deja exponer; los archivos se arman
y se publican con la CLI. El alta en el ambiente la corre tu contacto de Nouter: **no es del delegado**. La declaración, el
techo, el `config.json` y lo que se provisiona están en [el sitio](references/sites.md).

## 9. Publicar y promover

```sh
nouter-sor model publish --commit <commit> --reason "…"
nouter-sor environment promote <empresa> <ambiente> <commit>+<sha de la plataforma> --reason "…"
```

La publicación compila el modelo en el build de Nouter y deja la imagen del commit; la promoción la lleva al ambiente y pide
una **elevación**. El `metadata_ref` es `<commit>+<sha de la plataforma>`: el `sha` es el `sor` del `tenant.json` que compiló
ese commit. Un commit sin publicar da `not_published`, y un `metadata_ref` que no es `<commit>+<sha>` da `no_ci_release`. Los
detalles, el piso de la plataforma y los otros rechazos, en [los comandos](references/commands.md#ambientes-y-promoción).

## 10. Cerrar

```sh
nouter-sor logout
claude mcp logout sor-<empresa>-<ambiente>
```

`logout` revoca la sesión en WorkOS y borra el archivo local, aunque esté vencida. **Cerrá la sesión antes de los 7 días**: una
sesión que se deja vencer sin `logout` deja el consentimiento en WorkOS, y el login siguiente puede nacer vencido.
Si algo falla antes de cerrar, [los errores](references/errors.md) tiene el próximo paso de cada `code`.

## Lo que no hacés

| Lo que | Quién |
| --- | --- |
| El alta del partner y de la empresa, la delegación, el directorio y la membresía | tu contacto de Nouter |
| La política de clientes del ambiente (los `client_id` y sus scopes) | tu contacto de Nouter |
| Pausar o borrar un ambiente, crear `prod`, `staging` o `dev`, y el `restore` y el `drop-backup` | tu contacto de Nouter |
| **Un sandbox `sbx-<n>` sí es tuyo**: se crea con `environment create`, hasta 3 vivos por empresa | vos |
| Provisionar el sitio y desplegar su runtime | tu contacto de Nouter |
| Promover a producción de una empresa real, y el kill switch de la plataforma | tu contacto de Nouter |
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

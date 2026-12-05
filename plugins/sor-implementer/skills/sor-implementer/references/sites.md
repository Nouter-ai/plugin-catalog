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
- **`audience`** es la que el sitio sirve, y **`expose` no puede salirse del techo que la plataforma declara en cada entidad
  para esa audiencia** (`external.<audiencia>`): una entidad sin bloque de esa audiencia no se puede exponer, y un campo
  fuera de su techo hace fallar el build. **La extensión no suma a ese techo**: un `ext_` no se expone, y una entidad propia
  no declara `external` —la empresa no crea bloques de audiencia—, así que lo que el sitio muestra es lo que el núcleo
  publica. Un campo propio en el portal se pide al núcleo.
- **`roles`** son los del sitio: cada scope tiene que salir de los verbos que el sitio expone.
- **`public_flags`** (hasta 30) es lo que el `/config.json` del sitio entrega **al navegador**: claves y valores escalares,
  nada con aspecto de secreto. El runtime lo arma desde la declaración.
- **`frame_src`** son los orígenes que el sitio puede embeber en un `iframe`, de la lista cerrada de la plataforma
  (`https://player.vimeo.com`, `https://www.youtube-nocookie.com`): van al `frame-src` de la CSP del runtime, no al
  navegador. Sumar uno pasa por la revisión de tu contacto de Nouter.
- **`session`** es cuánto dura la sesión del sitio: `idle_seconds` de 15 min a 24 h y `absolute_seconds` de 1 h a 90 días,
  con el inactivo nunca mayor que el absoluto (por defecto, 8 h y 30 días).

Los topes de una lista que se pasa se rechazan con un solo problema: 20 sitios por empresa, 20 roles por sitio, 256 scopes por
rol, 64 entidades expuestas y 32 verbos y 256 campos por entidad.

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
y el despliegue siguen siendo de tu contacto.

## Lo que hacés vos y lo que hace tu contacto

| El paso | Quién |
| --- | --- |
| La declaración (`site()` y `agent()`) en el `module.ts`, con su historial regenerado y publicada | vos |
| El armado de los archivos del sitio en tu máquina | vos, con `nouter-sor site build` |
| La prueba del front en tu máquina contra el sitio de un sandbox, antes de publicar | vos, con `nouter-sor site dev` |
| El alta del sitio en un `sandbox_empty` (o un `sandbox_partial`, si tu empresa tiene uno), con sus redirecciones | vos, con `nouter-sor site provision` (el origen se deriva de la terna) |
| El alta del sitio en un `sandbox_full` (datos reales), igual que con `site dev` | tu contacto de Nouter: a vos el servidor te contesta `FORBIDDEN` con `reason: sandbox_full` |
| El alta en un ambiente protegido o que no está activo (borrándose, congelado, por vencer o desincronizado) | tu contacto de Nouter: a vos, `FORBIDDEN` con `reason: protected_environment` o `environment_not_live` |
| La publicación de esos archivos en el ambiente | vos, con `nouter-sor site publish` |
| El estado del sitio, su URL, la versión que sirve y su configuración pública | vos, con `nouter-sor site status` |
| El alta y el despliegue en producción | tu contacto de Nouter (fila 6.1) |

```sh
nouter-sor site build <dir> --entry <archivo> [--trusted-types <política>]… --out <dir> [--source-ref <commit|ref>]
nouter-sor site types --manifest <archivo> --site <slug> --out <dir> [--check]
nouter-sor site openapi --out <ruta>
nouter-sor site publish <empresa> <ambiente> <sitio> --from <dir> [--ack-write-verb <verbo>]… [--source-ref <commit|ref>] --reason "…"
nouter-sor site provision <empresa> <ambiente> <sitio> --ui-redirect <url>… --agent-redirect <url>… --reason "…"
nouter-sor site status <empresa> <ambiente> <sitio>
```

**El origen del sitio no se elige: sale de la terna.** Es `https://s-<empresa>--<ambiente>--<sitio>.nouter.page`, y
`site provision` no lleva `--origin`. Las redirecciones cuelgan de ese host y cada bandera lleva su ruta: `--ui-redirect`
es exactamente `<origen>/api/v1/auth/callback`, y `--agent-redirect`, `<origen>/api/v1/auth/agent/callback`. Otro host,
un puerto o un dominio propio dan `INVALID_ARGUMENT` con `reason: host_not_origin`; en dev también se acepta una vuelta a
loopback, para probar con `site dev`.

Si la etiqueta `s-<empresa>--<ambiente>--<sitio>` pasa de 63 caracteres, se recorta: quedan hasta 51 caracteres (los
primeros 51, sin los guiones del final), más `--` y los diez primeros hex del sha256 de la etiqueta entera, que podés calcular con
`printf %s 's-<empresa>--<ambiente>--<sitio>' | sha256sum | cut -c1-10`. Si no querés calcularla, el primer
`site provision` con una vuelta cualquiera contesta `INVALID_ARGUMENT` con la vuelta exacta en el mensaje
(`one ui redirect URI must be the callback of origin, <origen>/api/v1/auth/callback`): repetilo con ese valor.
`site status` da `NOT_FOUND` hasta el alta, así que no sirve para esto. Que la CLI arme sola las redirecciones cuando no
pasás `--origin` está pedido y va a salir; hasta entonces, van a mano.

Para la empresa `acme`, el ambiente `sbx-1` y el sitio `portal`:

```sh
nouter-sor site provision acme sbx-1 portal \
  --ui-redirect https://s-acme--sbx-1--portal.nouter.page/api/v1/auth/callback \
  --agent-redirect https://s-acme--sbx-1--portal.nouter.page/api/v1/auth/agent/callback \
  --reason "alta del portal en el sandbox"
```

`--source-ref` anota de qué commit o referencia salió el sitio; sin la bandera, la CLI toma el commit del repo donde
corre, y fuera de un repo la versión queda sin fuente. Una referencia con otra forma (letras, dígitos y `. _ / @ : + -`,
hasta 200) sale `64`.

`site types` tampoco usa sesión ni red: desde el manifest compuesto de la empresa escribe el `.d.ts` y el
`site.schema.json` del sitio, con solo lo que el `expose` deja ver de su audiencia. `--check` no escribe y sale `1` si los
archivos del repo están atrasados, y `64` con `site_not_found` si el `--site` no está en el manifest. El manifest compuesto
hoy lo baja tu contacto.

`site openapi` escribe el documento del runtime que viaja con la CLI (`runtime-openapi.json`), byte a byte: es la forma
legible del contrato del navegador, para leerlo o para un mock, sin abrir sesión.

`site build` no usa sesión ni red: arma los archivos en tu máquina. Con `--trusted-types <nombre>` declarás una política de
Trusted Types del bundle (no se admiten `default` ni `allow-duplicates`). Para probar el front antes de publicar, `nouter-sor site
dev` lo sirve en tu máquina y reenvía la API al sitio de un sandbox, con la sesión de una persona de prueba (abajo, «Probar el
front en tu máquina»). `site publish` los sube al ambiente y **pide una elevación** —`platform.site.publish` está entre
los verbos que la exigen—, igual que promover: si el servicio contesta `ELEVATION_REQUIRED`, se corre el `elevate` de la
sesión y se repite. `--ack-write-verb <verbo>` reconoce cada escritura —y cada lectura fuera del techo
del sitio— que tu aplicación llame: sin ese reconocimiento, la publicación la rechaza. `site provision` también pide una
elevación: da de alta el sitio en un sandbox con las
redirecciones que cuelgan del origen derivado, y no recibe los secretos de los clientes (los deja entregados). `site status`
es una lectura sin `--reason`: muestra el estado, la URL, los hosts, la versión que sirve y la **configuración pública**, que
es exactamente el `/config.json` del sitio. En producción, el alta y el despliegue siguen siendo de tu contacto: hasta que
los corre, el sitio está declarado y publicado, pero no se sirve.

## El acceso de una persona al sitio

Una persona entra al sitio con su acceso (`party.external_access`), y el ciclo es fijo:

- `create` lo deja `invited`, y la invitación la manda `site.invitation.send`.
- Pasa a `active` solo cuando la persona canjea la invitación en el sitio: ningún verbo lo activa en su nombre.
- Con el acceso `active`, `suspend` lo pausa y `reactivate` lo vuelve a abrir.
- `revoke` lo cierra para siempre, desde cualquiera de los tres estados. Para frenar una invitación que todavía no se canjeó,
  se revoca: `suspend` y `reactivate` sobre un acceso `invited` dan `INVALID_TRANSITION`.

## Probar el front en tu máquina

`site dev` sirve tu front en `http://127.0.0.1:<puerto>` y reenvía la API al sitio publicado de un **sandbox de dev**, con la
sesión de una persona de prueba. Así ves el front con la API, los permisos y los errores reales, sin publicar cada cambio.
No usa tu login de la CLI ni habla con producción.

```sh
nouter-sor site dev --origin https://<host> --front dist --session-file ~/.sitio-sesion --spa
nouter-sor site dev --origin https://<host> --front http://127.0.0.1:5173 --session-file ~/.sitio-sesion
```

- **`--origin`** es el origen del sitio en el sandbox, como lo da tu contacto: `https://` y el host, sin ruta. Solo acepta
  sitios de un sandbox de dev (`sandbox_partial` o `sandbox_empty`); con producción o con un sandbox de datos reales sale 64,
  y no hay forma de saltearlo.
- **`--front`** es la carpeta que armó tu bundler (o la que dejó `site build`; si tiene `bundle.json`, se sirve su `entry`) o
  tu servidor de desarrollo, si ya lo tenés corriendo en tu máquina (solo `http://127.0.0.1`, `http://localhost` o
  `http://[::1]` con puerto). Con el servidor de desarrollo, la recarga en caliente funciona por el mismo puerto.
- **`--spa`** contesta con `index.html` una ruta que no es un archivo, como el runtime. **`--port`** cambia el 7357.
- **La sesión** va en un archivo que solo podés leer vos (`chmod 600`), o por la entrada estándar con `--session-stdin`.
  Nunca por argumento.

Al arrancar, imprime una URL con `?token=`: abrila tal cual. Es el secreto de esa corrida, y sin él el proxy contesta 403. Si
cerrás y volvés a arrancar, la URL cambia.

**La sesión de la persona de prueba.** `site dev` no hace el login: lo hacés vos en el sitio del sandbox.

1. Abrí `https://<host>` en el navegador y entrá como la persona de prueba.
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
- La CSP local es mínima: solo limita a dónde se conecta tu front. La CSP estricta del runtime (arriba) se prueba publicando
  en el sandbox.

Para volver a una versión anterior no hace falta rearmar nada: `site rollback` vuelve a publicar una que el historial del
sitio ya tiene, y **el contenido sale del servidor, no de un directorio**. El `--hash` es el `bundle_hash` que devolvió una
publicación anterior; el historial lo lee el equipo con `sor site bundles` y te pasa el hash. El rollback es una publicación
nueva: **pide la misma elevación** que `site publish` y el ack de los verbos que hoy son escritura o no están declarados.
En un ambiente `production` un delegado no lo puede correr —contesta `FORBIDDEN` con `release_requires_approval`—: lo hace una
persona de la empresa con `site.admin`.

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
- **Los topes**, provisorios: 4 MiB por archivo, 5 MiB en total, 1000 archivos y 512 bytes por ruta.

**La CSP es estricta y no se configura:** `script-src`, `style-src`, `connect-src` y `font-src` aceptan solo el mismo
origen; `img-src` acepta además `data:`; y Trusted Types está prendido. La app que arma la plantilla de React de Vite
funciona sin cambios: lo medimos el 30/11 con Vite 8.4.0, en Chrome y con la CSP exacta. Lo que se rompe:

- **Una fuente chica que Vite pasa a `data:`.** `build.assetsInlineLimit` (4 KiB por defecto) inlinea los assets chicos, y una
  fuente en `data:` queda bloqueada. Excluí las fuentes con
  `assetsInlineLimit: (file) => /\.(woff2?|ttf|otf)$/.test(file) ? false : undefined`. Una imagen inlineada sí pasa. El
  ejemplo usa `assetsInlineLimit: 0`, que no inlinea nada; si preferís que las imágenes vayan como `data:` y las fuentes no,
  la función también sirve.
- **El estilo inline** (`<style>` o el atributo `style=""`), las hojas y las fuentes de otro origen (un CDN, Google Fonts),
  `eval` y `new Function`, y `innerHTML` con un string. Los estilos van en archivos del bundle. Si una librería necesita una
  política de Trusted Types, declarala con `--trusted-types <nombre>` (no se admiten `default` ni `allow-duplicates`).
- **Un `fetch` a otro origen**, incluido el servidor de desarrollo de Vite: el sitio solo habla con su propio runtime.

**Cómo habla tu aplicación con el SOR.** No compiles una URL de API. Al arrancar, leé `GET /config.json`: trae `site`,
`tenant`, `env`, `env_type`, `audience`, `min_age`, los `flags` públicos y `api_base` (`/api/v1`). Después:

- `GET /api/v1/session` dice si la persona entró. Si entró, trae el `csrf_token`. Si no, mandala a
  `/api/v1/auth/login?return_to=<ruta>`, y lo mismo con un 401 `AUTH_REQUIRED` de cualquier llamada.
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
una versión **publicada** no es lo mismo que una **servida**: en producción espera la aprobación, y hasta que tu contacto
despliegue el runtime la URL no la sirve.

Cada cambio de superficie externa —un sitio, un rol suyo, un agente, un `frame_src`— aparece como una fila en el informe de
permisos del PR, y desde la declaración hasta la ejecución lo impone el servidor.

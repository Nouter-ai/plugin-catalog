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
`learning.learner_session`, `learning.enrollment` y `learning.attendance`: el aprendiz entra con una invitación y lee su
agenda, su inscripción y su asistencia. Lo que la plataforma no trae es la aplicación: la armás vos con `site build` y la
publicás con `site publish`; tu contacto la da de alta y despliega el runtime.

## Lo que hacés vos y lo que hace tu contacto

| El paso | Quién |
| --- | --- |
| La declaración (`site()` y `agent()`) en el `module.ts`, con su historial regenerado y publicada | vos |
| El armado de los archivos del sitio en tu máquina | vos, con `nouter-sor site build` |
| La publicación de esos archivos en el ambiente | vos, con `nouter-sor site publish` |
| El alta del sitio en el ambiente (`sor site provision`, con su origen y sus redirecciones) y el despliegue del runtime | tu contacto de Nouter |

```sh
nouter-sor site build <dir> --entry <archivo> --out <dir>
nouter-sor site publish <empresa> <ambiente> <sitio> --from <dir> --reason "…"
```

`site build` no usa sesión ni red: arma los archivos en tu máquina. `site publish` los sube al ambiente y **pide un login de
los últimos 10 minutos** —`platform.site.publish` está entre los verbos que lo exigen—, igual que promover: si la sesión
venció, se vuelve a entrar y se repite. El alta y el despliegue no son del delegado: hasta que tu contacto los corre, el sitio
está declarado y publicado, pero no se sirve.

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

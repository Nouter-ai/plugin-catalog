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

Cada cambio de superficie externa —un sitio, un rol suyo, un agente, un `frame_src`— aparece como una fila en el informe de
permisos del PR, y desde la declaración hasta la ejecución lo impone el servidor.

# El modelo de la empresa: los `ext_`, el historial y la publicación

El modelo es lo que tu empresa le agrega al de la plataforma: `core` y `crm` (y `learning`, cuando la imagen lo trae) ya
existen, y **lo que el negocio pide y el núcleo no tiene se declara acá**, no se parchea en la base ni se guarda en un campo
genérico. Es el centro del trabajo: el CRM y el LMS se configuran con datos, y el modelo se escribe.

## El repositorio de la empresa

| Archivo | Qué es |
| --- | --- |
| `tenant.json` | la empresa (`tenant`), la versión de la plataforma (`sor`, un SHA completo), los módulos de la plataforma (`core`, `crm`) y el nombre de la extensión (`ext`) |
| `modules/ext/module.ts` | la extensión: los campos `ext_`, los índices, los roles `ext.<rol>`, los sitios y los agentes |
| `modules/ext/schema-history.json` | el historial de las migraciones de la extensión, que **emite la plataforma** en el ensayo (`model check --write`), no vos |

**La carpeta de la extensión lleva esos dos archivos y nada más**: el build de publicación se niega si encuentra otro, un
symlink, o si falta alguno. Lo demás del repo —el `README`, el `model-change.json`, lo que quieras— no viaja al build.

`sor` cambia cuando el repo pasa a otra plataforma, y nunca solo: el mismo commit sube la CLI a la versión de ese SHA
([cambiar de plataforma](commands.md#cambiar-de-plataforma)). Los `import` del `module.ts` son del especificador
`@nouter/sor-dsl`, no una ruta del repo de la plataforma, y no cambian: el `paths` del `tsconfig.json` lo mapea a
`./.nouter/types/index.d.ts`, los tipos que escribe `nouter-sor model types` del objeto que publica la plataforma para el
`sor` de tu `tenant.json`. Esa es la superficie contra la que escribís —la de ese SHA— y la implementación no viaja a tu
repo. **Corré `nouter-sor model types` el primer día y después de cada cambio de plataforma** (el bump);
`model lint` da `types_missing` o `types_stale` y sale `1` si faltan o son de otro SHA, y `model check` y `model publish`
solo avisan. Un `@nouter/sor-dsl` vendorizado en `modules/ext/node_modules` corta el build con `65`; el del
`node_modules` de la raíz, de un `pnpm install` viejo, solo avisa.

### El `tenant.json` y el `module.ts`, mínimos

**El `tenant.json` lo crea el alta de la empresa**, desde el template (`templates/tenant-repo/`), cuando tu contacto de
Nouter te entrega el repo: no lo escribís vos, y el `sor` lo mueve la plataforma. Para revisarlo, es esto:

```json
{
  "tenant": "acme",
  "sor": "<los 40 hex del SHA de la plataforma>",
  "modules": [
    { "name": "core", "requires": [] },
    { "name": "crm", "requires": ["party"] },
    { "name": "party", "requires": [] }
  ],
  "extension": "ext"
}
```

- `modules` es **una lista de objetos**, no un objeto: cada módulo con su `name` y, en `requires`, los que necesita. Los del
  template son los que la imagen sirve —`core`, `crm`, `party`, `site` y, si tu imagen lo trae, `learning`—; un nombre que la
  plataforma no tiene frena el build.
- `extension` es el nombre de la carpeta bajo `modules/` donde vive la extensión: `ext`, o sea `modules/ext/`. Tiene que
  coincidir con el `name` del `module.ts`.

Y el `module.ts` mínimo, el que el ensayo acepta sin declarar nada:

```ts
import { module } from "@nouter/sor-dsl";

export const ext = module({
  name: "ext",
  version: "0.1.0",
  enums: [],
  entities: [],
  extends: [],
});

export default ext;
```

`extends` dice a qué módulos de la plataforma se engancha la extensión —los que sus campos `ext_` tocan—; vacío, la
extensión no toca entidades de la plataforma y solo puede declarar las propias (`entity`) y roles (XP1A).

Y el `tsconfig.json`, que resuelve el `import` del `module.ts` a los tipos que escribe `nouter-sor model types`. El
mínimo, para el primer día de un repo viejo que no lo tenga:

```json
{
  "compilerOptions": {
    "paths": { "@nouter/sor-dsl": ["./.nouter/types/index.d.ts"] }
  }
}
```

En los repos de Nouter lo agrega el bump; en uno de afuera que ya tenía el `@nouter/sor-dsl` en el `package.json`, lo
sumás vos y lo sacás del `package.json` en el mismo commit, y reinstalás con el lockfile.

**De dónde sale el `sor`**: del `platformRef` del paquete que tenés instalado, el mismo commit que imprime
`nouter-sor --version`; `npm view @nouter/sor-cli nouter.platformRef` lo contesta sin instalar nada. El `tenant.json` lo
lleva completo (40 hex) y `model check` y `model publish` salen `64` si no coincide con tu CLI.

### El modelo en una subcarpeta del repo

El repo del proyecto puede tener el modelo en una subcarpeta —`sor/`, por ejemplo, con `sor/tenant.json` y
`sor/modules/ext/{module.ts,schema-history.json}`— y el resto del proyecto al lado. Todo manda `--dir <esa carpeta>`:

```sh
nouter-sor model check --commit $(git rev-parse HEAD) --dir sor --write --reason "…"
nouter-sor model publish --commit $(git rev-parse HEAD) --dir sor --reason "…"
```

- **El `tenant.json` y el archivo del modelo se leen de esa carpeta del commit**, no de la raíz del repo; y lo que se
  publica es el contenido de esa carpeta, no el repo entero: los archivos del resto del proyecto no viajan al build.
- **El árbol sucio se mira en esa carpeta**: un archivo sin commitear de otro proyecto del monorepo no frena el publish; uno
  del modelo sí, y se lista.
- **El `import` es el mismo**, `@nouter/sor-dsl`: no se vuelve relativo por estar en una subcarpeta.
- **El tope de 10 MiB es del archivo comprimido del modelo**, no del repo: lo de afuera no cuenta.

## El mapeo, antes de escribir nada

El mapeo es una tabla y es lo primero que se escribe, porque decide dónde va cada cosa:

| Lo que el negocio pide | Entidad | Campo | Tipo | Clase | Quién lo escribe |
| --- | --- | --- | --- | --- | --- |
| el color con que se pinta el embudo | `crm.PipelineStage` | `ext_tone` | `enum` | `public` | el administrador del catálogo, por `surface.editable` |
| el documento del contacto | `party.Person` | `ext_document` | `string` | `pii` | una persona, por `update` |

- **Si la plataforma ya lo tiene, es configuración, no modelo**: un pipeline, un estado, un catálogo, una cuenta. Eso se
  carga por el MCP y no toca el repo.
- **Si no lo tiene y es un dato de la empresa, es un campo `ext_`** sobre la entidad que corresponda.
- **Si es un permiso, es un rol `ext.<rol>`.**
- **Si es una pantalla para gente de afuera, es un sitio** ([el sitio](sites.md)) — y **la extensión no llega ahí**: los
  bloques `external` son de los módulos de la plataforma y la empresa no los declara, así que un `ext_` o una entidad propia
  no aparecen en el sitio ni en el agente que lo atiende.

La clase no es un detalle: un dato personal mal clasificado se guarda en claro. **`pii` y `sensitive` solo van sobre una
entidad con sujeto** —la que declara `data_subject: true` o un `data_subject_ref` a una `ref` de `party.Party`—, porque
necesitan un sujeto al que sellar. Los subtipos de la parte (`party.Person`, `party.Account`), `party.ContactPoint` y, en
`learning`, `Enrollment`, `Attendance`, `GroupMembership`, `LearnerLevel` y `LearnerSession` lo tienen; `crm.Account`,
`crm.Opportunity` y `learning.Lesson`, que no, no los admiten: el build falla.

Hasta (A) (C3789): no declares una entidad propia con `data_subject_ref` a `party.Party` ni a sus subtipos
`party.Person` y `party.Account`, ni `grants` sobre una propia que publique `archive`; el `archive` de la parte (por el
`data_subject_ref`) o el de la propia (por los `grants`) da `INTERNAL`. Hasta entonces, un dato personal de la empresa
va como campo `ext_` `pii` sobre `party.Person` o `party.Account`. Para una `ref` restrict a una archivable, el hint de
la build: «Usá un campo string con el id (sin FK) hasta (A); ver C3789».

## Los campos

Los tipos con columna propia: `string`, `text`, `email`, `int`, `bigint`, `decimal`, `bool`, `date`, `timestamp`, `enum`,
una `ref` a una entidad de la plataforma que **no publique `archive`** (un subtipo de la parte tampoco vale: cuenta como
`party.Party`; `on_delete` `restrict` o `nullify`, nunca `cascade`; una `ref` a `core.User` declara `on_deactivate`) y un
`money` en las monedas que publica la plataforma.

- **La clase**: `public`, `internal`, `pii` o `sensitive`.
- **Una `ref` hacia una entidad que publica `archive` no se puede (C3789)**: deja el `archive` de esa entidad en
  `INTERNAL` y la build la rechaza; `nullify` tampoco, porque una entidad que publica `archive` no la recibe (L20-R7).
  La salida es un `string` con el id, sin FK ni integridad referencial: «Usá un campo string con el id (sin FK) hasta
  (A); ver C3789». Los subtipos cuentan como su supertipo: una `ref` a `party.Person` o a `party.Account` deja el
  `archive` de `party.Party` en `INTERNAL`. El sujeto de una entidad propia (`data_subject_ref`) la plataforma lo exige
  como `ref` a `party.Party`, y archivar la parte que lo tiene contesta `INTERNAL`: por eso, hasta (A), no se declara
  (ver arriba).
- **Un campo `pii`** declara su `pii_shape` (`name`, `email`, `phone`, `document`, `date`, `amount` o `free_text`), se
  enmascara al leer, no se busca, no se filtra, no se ordena —solo admite un índice único— y sobre un subtipo de la parte se
  escribe con `update`, en los estados que abre el `editable` del destino.
- **Un `enum`** lleva sus valores y no un tipo con nombre: el `.d.ts` publica `ext_tier: "gold" | "basic"`.
- **Un requerido sobre una entidad que tiene `create`** (como `crm.Opportunity`) declara `sql_default`, o se declara
  opcional: el `create` de la plataforma no lo manda y cada alta caería con `23502`. Con solo `backfill`, el build sale `2`.
- **`indexes`** (opcional) son los índices propios, con `name` de prefijo `ext_`, `on` campos de la extensión, y `order`,
  `where` y `case_insensitive` opcionales. Un único sobre una columna nueva y opcional es aditivo; sobre una que ya existe,
  breaking.
- **`searchable` y `surface.match`** declaran superficie de búsqueda; hoy `find` no busca ni devuelve los campos de la
  extensión, así que la declaración no le promete nada al agente.

**Lo que el agente ve y puede escribir se declara en `surface`**, por entidad: `fields` publica un campo (`hidden` lo declara
sin publicarlo), `filters` suma filtros al `query`, `create` lista los campos publicados que toma el alta y `editable` lista,
por estado del destino, los que edita el `update`. **`filters` y `order_by` solo nombran campos publicados**: filtrar u ordenar por
uno sin publicar deja deducir su valor, así que la build lo rechaza (C3776) y un `computed` sin columna —el de días— exige
publicado el timestamp del que sale. Un estado que la plataforma cierra no se abre, y un campo que entra a
`create` es opcional para quien llama. **`editable` pide que el destino publique `update`**, y `create` que publique
`create`: sobre una entidad que no lo hace —hoy `crm.Account` no tiene `update`— el campo se declara y se lee, pero no se
publica para escribir.

## Los roles de la empresa

Un rol es un conjunto de scopes con nombre, armado con `role()`: se llama `ext.<rol>` (`ext.seller`) y concede scopes de
cualquier módulo del manifest compuesto (`crm:read_account`, `core:read_team`), **salvo los `platform:`, que no son de ningún
ambiente**. Un scope que el manifest no tiene hace fallar el build. Un rol no cambia el esquema y no lleva migración; se
asigna a un grupo del directorio como cualquier otro rol (el alta del grupo es de tu contacto de Nouter) y el PR de tu repo lo
muestra como un cambio de permisos.

## El historial del modelo

```sh
nouter-sor model check --commit <sha> --reason "…"
nouter-sor model check --commit <sha> --write --reason "…"
```

**El ensayo lo corre el servidor sobre el archivo del commit**, con la misma plataforma del `sor` de tu `tenant.json`: dice
si el `schema-history.json` que tenés commiteado es el que la plataforma emite. Con `--dir <ruta>` si el repo no es el
directorio actual. El ensayo no pide un login fresco, pero sí sesión (`login`).

- **El veredicto es el código de salida:** `0` `ok`, el historial está al día; `3` `history_stale`, la declaración cambió y
  el historial commiteado quedó atrás; `4` `HISTORY_DRIFT`, `breaking` o `invalid`, el historial no es una versión anterior
  del que la plataforma compone (o la declaración no se puede aplicar). Con `--json`, el veredicto viene en
  `record.verdict` y `record.diagnostics`, que es **texto**: las líneas que escribió la composición (el final del codegen o
  un `diff -u`), una por renglón, sin campos estructurados. Cuando la declaración no construye por una condición de §4.11
  (por ejemplo, un sitio que expone un campo de texto sin `trust`), `invalid` trae esa lista —`la build falla por N
  condición(es) de §4.11:` y una línea por condición—, recalculada por la plataforma y no copiada del log; una línea que
  nombra algo con forma de dirección o de secreto sale tapada. Una clave de prototipo en la spec del `ext` —`__proto__`,
  `constructor` o `prototype`, a cualquier profundidad— también da `invalid`: el diagnóstico nombra la ruta de cada una, una
  por renglón, y pide renombrarla. **No escribas `__proto__` en una spec:** un literal en el `module.ts` fija el prototipo
  del objeto, el build local ve una clave que hereda (por ejemplo `pii`) y el publicado no la ve porque no se serializa, así
  que ese campo queda como si no lo hubieras declarado —y no hay ruta que el ensayo pueda nombrarte—. Si no se pudo
  recalcular (el `module.ts` no carga, por
  ejemplo), queda la línea genérica de que el modelo no compuso. **El `4` también es el de una sesión vencida o
  ausente** (el mismo número, a propósito): el mensaje —y el `record.verdict` del `--json`— dicen cuál de los dos.
- **Cuando el modelo no compone, la respuesta trae además `record.log_tail`** (en texto, bajo «log de la composición (cola
  redactada)»): la cola del log del paso compose, hasta 40 líneas u 8 KiB, con los secretos con forma conocida, las
  credenciales de una URL y los paths absolutos del worker tapados o vueltos relativos. Es para no depender de un log del
  build que no podés leer. Es best-effort: lo que la composición imprimió con una forma que el redactor no reconoce pasa
  tal cual, así que no pegues la cola en un lugar público sin mirarla. Si el campo no viene, el ensayo no dejó cola —falló
  antes de componer, o el build no arrancó— y no hay nada más que leer.
- **`accepted` no es el veredicto** (es el campo `record.accepted` del `--json`): dice si *este* ensayo guardó un
  historial emitido nuevo como el aceptado de la empresa. Con `ok`, la primera vez o después de un cambio de la
  declaración sale `true`; si el repo ya trae exactamente lo que estaba aceptado, sale `false` **y no hay nada que
  guardar**: el repo está bien. **El publish no depende de este campo**: usa el último historial aceptado, sea el que
  guardó este ensayo o el que ya estaba.
- **Con `3` y `--write`**, el historial emitido por la plataforma queda en `modules/ext/schema-history.json` del repo: es lo
  que se commitea. El remedio depende del veredicto: con `history_stale`, `--write` repone el historial; con
  `HISTORY_DRIFT`, el historial commiteado se editó y se repone sobre la base correcta (`--write` no lo escribe); con
  `breaking` o `invalid`, se corrige la declaración.
- **Se niega con `64` si el `sor` del `tenant.json` no es el SHA con el que se construyó la CLI**: los dos tienen que ser el
  mismo commit. La CLI del repo la fija su `package.json` (ver [los comandos](commands.md#instalar)): cuando el repo cambia
  de `sor`, el mismo commit sube la dependencia a la versión cuyo `nouter.platformRef` es ese SHA
  ([cambiar de plataforma](commands.md#cambiar-de-plataforma)).
- **Se commitean los dos archivos juntos**, `module.ts` y `schema-history.json`, en el mismo commit. El build compara el
  historial con el que compone: uno que no coincide lo frena.
- **El historial no se formatea.** `schema-history.json` no sale con el formato de Prettier, y el build lo compara tal
  como lo emitió la plataforma: un formateador que lo reescribe lo deja distinto del que compone. Si el repo corre Prettier
  en la CI o al guardar, sumalo a `.prettierignore` («To exclude files from formatting, create a `.prettierignore` file in
  the root of your project», https://prettier.io/docs/ignore), con la ruta del repo: `modules/ext/schema-history.json`, o
  `sor/modules/ext/schema-history.json` si el modelo vive en una subcarpeta.

## Publicar el modelo

```sh
nouter-sor model publish --commit <sha> --reason "…"
```

Se publica **un commit**, no un árbol sin commitear: la imagen y la marca se identifican por ese SHA. Con `--dir <ruta>` si
el repo no es el directorio actual, y con `--dry-run` para ver el archivo y su digest **sin subir nada**. **No pide login
fresco**, porque no es destructivo y tiene que poder correr desde una integración.

**Antes de publicar, mirá qué plataforma acepta el promote.** `nouter-sor environment status <empresa> <ambiente>` (o
`nouter-sor tenant show <empresa>`) trae `promote.accepts_platform_sha` —en texto, «el promote acepta entregas de la
plataforma `<12>`»—: el SHA que sirve hoy `control--prod`, el mismo para toda la instalación. Componé contra ese commit (el
`sor` del `tenant.json` y la versión de `@nouter/sor-cli`): una release con otro SHA se publica igual, pero el promote la
rechaza con `platform_not_served`. Si el valor es `null`, el servicio no tiene procedencia y ninguna promoción pasa: avisá a
tu contacto de Nouter. **`platform_ref` del ambiente no es eso**: es la plataforma de lo que el ambiente tiene desplegado
—la imagen con la que se creó, si nunca se promovió—, no la que el promote acepta. Ver [los comandos](commands.md#ambientes-y-promoción).

Lo que pasa después:

1. La CLI arma el archivo del modelo, calcula su `sha256` y pide la subida; el archivo va directo al bucket por una URL
   firmada. Un `412` significa que el objeto ya está —el nombre es el digest— y se sigue.
2. El registro dispara el build **`tenant-<slug>-publish`**, que primero compara el `sha256` de lo que bajó con el digest: si
   no coincide, no hay imagen ni marca.
3. Adentro, tu extensión se compone con la plataforma del SHA fijado en un contenedor **sin red**, y la imagen se arma con
   eso: `tenant-<slug>/api:<commit>`. El manifest queda en `published/<commit>.json`.
4. El mismo commit con el mismo digest es idempotente; con **otro** digest, `409` (`PUBLICATION_IMMUTABLE`): un commit
   publicado no cambia de contenido.

**Tu repo no tiene la CI de Nouter.** El trigger de los PR es de las empresas cuyo repo vive en `Nouter-ai`; uno que publica
no lo tiene, así que la puerta es el build de publicación, y lo que corre ahí es la composición y la comparación del
historial, no `typecheck` ni los tests de la plataforma. Si el build falla, `model status` dice el paso y el diagnóstico; se
corrige en el repo y se publica **otro commit**.

**Volver a publicar el mismo commit, si lo que falló fue el build.** Un build `failed` no es un commit publicado (D13), así
que el mismo commit se puede publicar de nuevo. Reintentar es **repetir el mismo comando**: la clave derivada
`model-publish:<empresa>:<commit>:<digest>` es la misma, y el servidor ve que la publicación terminó sin build exitoso (el
build `failed`, venció en la cola, o el disparo se cortó) y vuelve a disparar el build en lugar de devolver la respuesta
guardada; con el build en vuelo o en `success`, repite la respuesta guardada. El `--reason` es parte de la clave: el
reintento lleva el mismo de la primera publicación, y con otro contesta `IDEMPOTENCY_KEY_REUSED`.

```sh
nouter-sor model publish --commit <sha> --reason "<el mismo motivo de la primera publicación>"
```

Si lo que se publica cambió, es otro commit y otro digest. Pasar `--idempotency-key` a mano solo cambia la clave, que el
reintento tiene que repetir igual; admite hasta 200 caracteres (`A-Za-z0-9._:-`).

Los topes de hoy: 10 MiB de archivo, 600 s de vigencia de la URL de subida, 20 publicaciones por hora y 2 builds sin
terminar por empresa (`429` con `Retry-After`). Cada publicación deja su evento, y la marca de la promoción prueba que
**Nouter compiló esos bytes**: el objeto es inmutable por digest y el build es de Nouter; que el commit sea el que contiene
esos bytes lo afirma tu repo.

Promover es el paso siguiente y está en [los comandos](commands.md#ambientes-y-promoción), con el `metadata_ref` que la
publicación registró y el piso de la plataforma.

## El primer ciclo, de punta a punta

La primera vez no hay historial commiteado, así que el ciclo tiene un paso más. Los comandos van con `--dir <ruta>` si el
modelo no está en la raíz del repo, y con `SOR_API` exportado mientras tu acceso esté en la instalación de prueba.

1. Editás el módulo (`modules/ext/…`) y commiteás **el cambio del modelo**: el `tenant.json` con el `sor` nuevo —si el
   repo recién se da de alta— y el `module.ts`. **El ensayo lee el commit, no el árbol**: lo que no esté commiteado no
   existe para él.
2. `nouter-sor model check --commit <sha> --write --reason "primer ensayo"`: sin `schema-history.json` en el commit no
   hace falta un archivo inicial: sale `3` (`history_stale`), devuelve el historial que emitió la plataforma y lo deja en
   `modules/ext/schema-history.json`.
3. Commiteás los dos archivos juntos: el módulo y el historial.
4. `nouter-sor model check --commit <sha> --reason "ensayo del commit"`: sale `0`.
5. `nouter-sor model publish --commit <sha> --reason "primer publish"`.
6. `nouter-sor model status <empresa> --commit <sha>`: mientras el build corre sale `75` (se vuelve a preguntar); al
   terminar sale `0` si salió o `3` si falló, con el diagnóstico y su `path:line`.
7. Con `0`, `nouter-sor model status <empresa> --commit <sha> --metadata-ref` imprime el `<commit>+<plataforma>` del
   promote.
8. `nouter-sor login` **de nuevo** —el promote pide un login de los últimos 10 minutos— y
   `nouter-sor environment promote <empresa> sbx-1 <metadata_ref> --reason "primer promote al sandbox"`.

Si el build falla: se corrige en el repo y se publica **otro commit** (o se vuelve a publicar el mismo con una clave de
reintento, si lo que falló fue el build, D13). El mismo commit no se republica con otro contenido.

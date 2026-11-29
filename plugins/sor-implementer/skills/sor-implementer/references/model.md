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

`sor` lo fija la plataforma cuando sube a la empresa una versión nueva; no se cambia a mano salvo el caso del piso, que está
en [los comandos](commands.md#el-piso-de-la-plataforma). Los `import` del `module.ts` apuntan al DSL de la plataforma por
ruta relativa (`../../api/kernel/dsl/module.ts`): **resuelven cuando el build de la plataforma compone la extensión, no en tu
editor**, y es a propósito —el DSL es el de la plataforma en ese SHA—.

## El mapeo, antes de escribir nada

El mapeo es una tabla y es lo primero que se escribe, porque decide dónde va cada cosa:

| Lo que el negocio pide | Entidad | Campo | Tipo | Clase | Quién lo escribe |
| --- | --- | --- | --- | --- | --- |
| la industria de la cuenta | `crm.Account` | `ext_industry` | `enum` | `public` | el agente, por `surface.editable` |
| el documento del contacto | `party.Person` | `ext_document` | `string` | `pii` | una persona, por `update` |

- **Si la plataforma ya lo tiene, es configuración, no modelo**: un pipeline, un estado, un catálogo, una cuenta. Eso se
  carga por el MCP y no toca el repo.
- **Si no lo tiene y es un dato de la empresa, es un campo `ext_`** sobre la entidad que corresponda.
- **Si es un permiso, es un rol `ext.<rol>`.**
- **Si es una pantalla para gente de afuera, es un sitio** ([el sitio](sites.md)).

La clase no es un detalle: un dato personal mal clasificado se guarda en claro. **`pii` y `sensitive` solo sobre los
subtipos de la parte** (`party.Person`, `party.Account`), porque necesitan un sujeto al que sellar; una entidad sin sujeto,
como `crm.Opportunity`, no los admite.

## Los campos

Los tipos con columna propia: `string`, `text`, `email`, `int`, `bigint`, `decimal`, `bool`, `date`, `timestamp`, `enum`,
una `ref` a una entidad de la plataforma (`on_delete` `restrict` o `nullify`, nunca `cascade`; una `ref` a `core.User`
declara `on_deactivate`) y un `money` en las monedas que publica la plataforma.

- **La clase**: `public`, `internal`, `pii` o `sensitive`.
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
por estado del destino, los que edita el `update`. Un estado que la plataforma cierra no se abre, y un campo que entra a
`create` es opcional para quien llama.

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
  un `diff -u`), una por renglón, sin campos estructurados. **El `4` también es el de una sesión vencida o
  ausente** (el mismo número, a propósito): el mensaje —y el `record.verdict` del `--json`— dicen cuál de los dos.
- **Con `3` y `--write`**, el historial emitido por la plataforma queda en `modules/ext/schema-history.json` del repo: es lo
  que se commitea. El remedio depende del veredicto: con `history_stale`, `--write` repone el historial; con
  `HISTORY_DRIFT`, el historial commiteado se editó y se repone sobre la base correcta (`--write` no lo escribe); con
  `breaking` o `invalid`, se corrige la declaración.
- **Se niega con `64` si el `sor` del `tenant.json` no es el SHA con el que se construyó la CLI**: los dos tienen que ser el
  mismo commit. Se actualiza la CLI con `npm i -g @nouter/sor-cli` (ver [los comandos](commands.md#instalar)).
- **Se commitean los dos archivos juntos**, `module.ts` y `schema-history.json`, en el mismo commit. El build compara el
  historial con el que compone: uno que no coincide lo frena.

## Publicar el modelo

```sh
nouter-sor model publish --commit <sha> --reason "…"
```

Se publica **un commit**, no un árbol sin commitear: la imagen y la marca se identifican por ese SHA. Con `--dir <ruta>` si
el repo no es el directorio actual, y con `--dry-run` para ver el archivo y su digest **sin subir nada**. **No pide login
fresco**, porque no es destructivo y tiene que poder correr desde una integración.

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
historial, no `typecheck` ni los tests de la plataforma. Si el build falla, el log dice por qué; se corrige en el repo y se
publica **otro commit**.

Los topes de hoy: 10 MiB de archivo, 600 s de vigencia de la URL de subida, 20 publicaciones por hora y 2 builds sin
terminar por empresa (`429` con `Retry-After`). Cada publicación deja su evento, y la marca de la promoción prueba que
**Nouter compiló esos bytes**: el objeto es inmutable por digest y el build es de Nouter; que el commit sea el que contiene
esos bytes lo afirma tu repo.

Promover es el paso siguiente y está en [los comandos](commands.md#ambientes-y-promoción), con el `metadata_ref` que la
publicación registró y el piso de la plataforma.

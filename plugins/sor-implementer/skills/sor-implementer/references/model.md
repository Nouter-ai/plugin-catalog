# El modelo de la empresa: los `ext_`, el historial y la publicación

El modelo es lo que tu empresa le agrega al de la plataforma: `core` y `party` son la base, y `crm` o `learning` existen
en tu imagen cuando los declarás en `tenant.json`; **lo que el negocio pide y el núcleo no tiene se declara acá**, no se
parchea en la base ni se guarda en un campo genérico. Es el centro del trabajo: el CRM y el LMS se configuran con datos, y
el modelo se escribe.

## El repositorio de la empresa

| Archivo | Qué es |
| --- | --- |
| `tenant.json` | la empresa (`tenant`), los módulos que la empresa declara (`core`, `party`, `site` y `support` en la plantilla) y el nombre de la extensión (`ext`); no fija una versión de la plataforma |
| `modules/ext/module.ts` | la extensión: los campos `ext_`, las entidades propias, los enums, las reglas, los índices, los roles `ext.<rol>`, los sitios, las plantillas de correo (`mail_templates`) y los agentes |
| `modules/ext/schema-history.json` | el historial de las migraciones de la extensión, que **emite la plataforma** en el ensayo (`model check --write`), no vos |

**La carpeta de la extensión lleva esos dos archivos y nada más**: el build de publicación se niega si encuentra otro, un
symlink, o si falta alguno. Lo demás del repo —el `README`, el `model-change.json`, lo que quieras— no viaja al build.

**Si el repo no está en tu máquina o querés partir de lo que la empresa tiene publicado**, `nouter-sor model pull <empresa> [--commit <sha|prefijo>] --dir <ruta>` baja el último modelo publicado (o el de ese commit), verifica su
`sha256` contra el digest y lo extrae en `--dir`: el `tenant.json` que baja es el publicado, igual que el `module.ts` y
su `schema-history.json`. Es una lectura y no lleva `--reason`; sin `--force` no pisa un archivo distinto.

El `tenant.json` ya no lleva un `sor`: la plataforma es dueña de la versión y la sirve el control. Un `tenant.json` que
todavía lo trae no falla: la CLI y el build lo ignoran y avisan `tenant_sor_ignored`. Los `import` del
`module.ts` son del especificador `@nouter/sor-dsl`, no una ruta del repo de la plataforma, y no cambian: el `paths` del
`tsconfig.json` lo mapea a `./.nouter/types/index.d.ts`, los tipos que escribe `nouter-sor model types` del objeto que
publica la plataforma para el `accepts_platform_sha` que sirve el control. Esa es la superficie contra la que escribís —la
de ese SHA— y la implementación no viaja a tu repo. **Corré `nouter-sor model types` el primer día y cuando volvés a tocar el modelo después de cada cambio de plataforma**; no es el paso que sube la versión de la plataforma (la sube Nouter por la flota). Sin `--platform` consulta el control con tu sesión, y con `--platform <sha>` baja los de otro SHA
por la ruta pública sin sesión. `model types --check` compara el sello contra sus archivos sin red ni sesión (con `--platform <sha>`, contra ese SHA); `model lint` da `types_missing` o `types_stale` y sale `1` si faltan o su sello no coincide con sus archivos, también sin red; la comparación con la plataforma servida la hace `model types` con sesión. `model check` y `model publish` solo avisan. Un `@nouter/sor-dsl` vendorizado en `modules/ext/node_modules` corta el build con `65`; el del `node_modules` de la raíz, de un `pnpm install` viejo, solo avisa.

**En un monorepo, el `typescript` de la raíz sirve para el paquete.** `model lint` busca `node_modules/typescript` desde el
repo pedido hacia arriba, como Node: si el paquete no tiene uno propio, usa el de la raíz del monorepo. La caminata parte
del camino real —resuelve symlinks— y se detiene, inclusive, en el primer ancestro que tenga `.git` o
`pnpm-workspace.yaml`: no ejecuta un `tsc` de fuera del repo; sin ese centinela, mira solo el repo pedido. Lo que se hereda
es el binario; el `tsconfig.json` y el directorio de trabajo siguen siendo los del repo de la empresa. Si no lo encuentra,
sale `69` y el mensaje dice desde qué directorio buscó y hasta dónde llegó.

### El `tenant.json` y el `module.ts`, mínimos

**El `tenant.json` lo crea el alta de la empresa**, desde el template (`templates/tenant-repo/`), cuando tu contacto de
Nouter te entrega el repo: no lo escribís vos, y no lleva un `sor` que mover. Para revisarlo, es esto:

```json
{
  "tenant": "acme",
  "modules": [
    { "name": "core", "requires": [] },
    { "name": "party", "requires": [] },
    { "name": "site", "requires": ["party"] },
    { "name": "support", "requires": ["party", "site"] }
  ],
  "extension": "ext"
}
```

- `modules` es **una lista de objetos**, no un objeto: cada módulo con su `name` y, en `requires`, los que necesita. La
  plantilla trae el mínimo (`core`, `party`, `site` y `support`). **Para sumar un módulo, editá este archivo**: agregá el
  objeto a `modules`, con el `requires` que es el `depends` de la plataforma (`core` no se nombra: es el directorio y está
  exento), y commitealo con el cambio del modelo; un nombre que la plataforma no tiene frena el build. Los módulos y sus
  `requires` son:
  - el CRM: `{ "name": "crm", "requires": ["party"] }`;
  - el LMS: `{ "name": "learning", "requires": ["party"] }`;
  - engagement (conversaciones y control de lo que sale): `{ "name": "engagement", "requires": ["party", "site", "support"] }`;
  - `hr`: `{ "name": "hr", "requires": ["party"] }`;
  - `psa`: `{ "name": "psa", "requires": ["crm", "party"] }`;
  - `support`: `{ "name": "support", "requires": ["party", "site"] }`;
  - `site`: `{ "name": "site", "requires": ["party"] }`.
  No hay un alta aparte del módulo: se edita el `tenant.json`, se valida con `model lint` y sigue el ciclo de `model check`,
  `model publish` y `promote`. Declarar un módulo lo expone.
- `modules` es el **selector**: lo que no declarás no se expone. La clausura sale del `depends` de la plataforma (declarar
  `psa` arrastra `crm` y `party`); cuando cambia la plataforma servida se sincronizan los `requires` y se listan los
  módulos nuevos como disponibles sin escribirlos. Una extensión que depende o extiende un módulo no declarado frena el
  build.
- Las **tres capas**: el **compuesto** es todo lo que la plataforma compone, más tu extensión —el esquema, las
  migraciones, `manifest_hash` y lo que protege los datos: la RLS, los grants, el borrado de privacidad, la anonimización y
  las copias—; el **declarado** es lo que tu `tenant.json` nombra, con la clausura de las dependencias de la plataforma,
  más `core` y tu extensión, y de ahí salen lo que se expone y lo que se ejecuta por pedido de alguien (los tipos, la
  búsqueda, las rutas, los verbos, los scopes, los roles y los programados); y el **activo** es un módulo declarado que la
  empresa adoptó en el ambiente. Lo que protege o mantiene se arma del compuesto; lo que expone o ejecuta por pedido, del
  declarado.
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

En un repo de Nouter ya viene en el template; en uno de afuera que ya tenía el `@nouter/sor-dsl` en el `package.json`, lo
sumás vos y lo sacás del `package.json` en el mismo commit, y reinstalás con el lockfile.

**De dónde sale la plataforma.** Del control: `promote.accepts_platform_sha` es el SHA servido que acepta el promote, y
`model types` sin `--platform` escribe los tipos de ese SHA con tu sesión. Regenerar los tipos no sube la versión de la
plataforma: eso lo hace Nouter por la flota ([cuando Nouter sube la plataforma](commands.md#cuando-nouter-sube-la-plataforma)).
El `tenant.json` no lleva `sor`, y `model check` y `model publish` no comparan un pin: la guarda de la versión es la de
la API (abajo).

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

## Qué puede declarar la extensión

La extensión es **el módulo de la empresa** —se llama `ext` y la plataforma lo marca con `tenant`— y se arma con el
mismo `module()` que un módulo de la plataforma (`api/kernel/dsl/module.ts`); la build le admite un subconjunto
cerrado. Lo que sigue no es una restricción del repositorio: lo rechaza la build de la plataforma, con el mensaje que se
cita, y lo que no entra se pide al núcleo.

| Declara | Con qué | Lo cierra |
| --- | --- | --- |
| Campos `ext_` sobre una entidad de la plataforma | `extends: [{ entity, fields }]`, con los tipos de campo de [Los campos](#los-campos) | `EXTENSION_FIELD_TYPES` y `extensionField` (`api/kernel/dsl/extension.ts`), y `extensionFieldProblems` (`api/kernel/manifest/build-checks.ts`) |
| Renombrar un campo `ext_` | `renamed_from: "ext_viejo"` en el campo nuevo | `extensionField` y `resolveExtensions` (`api/kernel/dsl/extension.ts`) |
| Retirar un campo `ext_` | `drop_field: ["ext_viejo"]` en la entrada `extends` | `resolveExtensions` (`api/kernel/dsl/extension.ts`) |
| Una entidad propia | `entity("ext", "<Entidad>", …)`; la tabla es `ext_<entidad>` y el id `ext.<Entidad>` | `extensionEntityProblems` y `ownEntityProblems` (`api/kernel/manifest/build-checks.ts`) |
| Enums propios | `t.enumType(...)` en `enums`, o un `enum` en línea | `module()` (`api/kernel/dsl/module.ts`) |
| Reglas de la empresa | `rule("ext.<Entidad>.<regla>", { entity, code, assert })`, atadas con `invariants`, `update` o `archive` | `tenantRuleProblems` (`api/kernel/manifest/build-checks.ts`) |
| Roles | `role({ name: "ext.<rol>", scopes })` | `rolesInvalidos` (`api/kernel/manifest/build-checks.ts`) |
| Sitios, plantillas de correo y agentes | `site()`, `mailTemplate()` y `agent()` | `siteBuildProblems`, `mailTemplateBuildProblems` y `agentBuildProblems` (`api/kernel/manifest/build-checks.ts`) |

El namespace es de la empresa: el módulo se llama `ext`, sus roles llevan el prefijo `ext.` —«el módulo de la empresa
declara sus roles como ext.<rol>» (`rolesInvalidos`)— y sus campos el prefijo `ext_`; una entidad propia no se llama `ext`
ni empieza con `ext_` (su tabla sería `ext_ext…`), porque «el módulo de una empresa se llama `ext`» (`tenantProblems`) y
un nombre propio no toma el que es de todos: «su tabla "ext_…" repite el prefijo "ext_" (o la entidad se llama "ext"): el
namespace es de la empresa» (`extensionEntityProblems`).

### Renombrar y retirar un campo

Un campo `ext_` se renombra con `renamed_from` en el nombre nuevo, y se retira con `drop_field` en la entrada `extends`.
Las dos son cambios de forma guardada y **piden plan expand/contract**: el renombre copia la columna vieja a la nueva y el
retiro la borra, y lo que se declara es el estado final. El nombre viejo no puede seguir en `fields` ni en la `surface`, y
un campo no se renombra y se retira en la misma entrada. El `model-change.json` del repo lo cuenta con su `requires`,
su `plan` y su `evidence` (`templates/tenant-repo/README.md` lo documenta); la plataforma lo contrasta al publicar
(`api/platform/release.ts`).

Los tipos y las reglas de un campo `ext_` —la clase, el `pii_shape`, la `ref` a una entidad sin `archive`, el
`sql_default` y los `indexes`— son los de [Los campos](#los-campos), y el sujeto que exige un `pii` es el de
[El mapeo](#el-mapeo-antes-de-escribir-nada). Acá va solo lo que es propio de la empresa.

### Cuando una entidad propia recibe una `ref` desde la plataforma

Si una entidad de la plataforma que el importer ya puede importar —las 19 del apagado de Salesforce y `crm.Product`—
llega a una entidad tuya por una `ref` (un campo `ext_` sobre esa entidad que apunta a `ext.<Entidad>`), no tenés que
declarar nada: al promover, la plataforma deriva la lectura que el importer necesita sobre tu tabla
(`<tabla>_importer_ref_select`, con la misma visibilidad de la persona que corre la importación), y la entrega compone.
Declará `import: {}` en tu entidad solo si querés importar filas en ella: es el bloque vacío —sin fechas históricas ni
escritura de update— y, con él, la lectura es la del import y no se deriva otra. `importer_read` no sirve en una
entidad tuya: es una clave de la plataforma y la build la rechaza. Agregar o sacar el bloque es un cambio de forma:
`nouter-sor model check --write`, publicar y promover.

Para verificar lo importado: una parte retirada en el origen (o archivada al importar) oculta su cuenta de
`crm.account.query` y de `aggregate` por defecto. Para verla, pasá `include_retired: true`.

### Lo que la build rechaza

- **Sobre una entidad de la plataforma solo se agregan campos.** No hay `computed`, `attachment`, `json` ni
  `secret_ref`: «es computed; una extensión agrega…» (`extensionField`), y la clase `secret` cae con «…la empresa no
  declara el puntero a un secreto de la plataforma» (`extensionField`, `api/kernel/dsl/extension.ts`).
- **La `ref` de la empresa es `restrict` o `nullify`, nunca `cascade`**, y una `nullify` es `optional`; una ref a
  `core.User` declara `on_deactivate` (`extensionField`: «on_delete es restrict o nullify, nunca cascade» y «una ref
  nullify tiene que ser opcional»).
- **Un dato personal necesita un sujeto que sea la parte.** En una entidad de la plataforma, el destino declara
  `data_subject` o un `data_subject_ref` a `party.Party`, y la build lo exige («es pii y … no declara un sujeto de
  datos», `extensionFieldProblems`); en una entidad propia, «el único sujeto de un objeto propio es la parte»
  (`extensionEntityProblems`).
- **La entidad propia es un subconjunto cerrado**: «una entidad propia declara escalares, enum en línea, money, ref,
  computed con formula() y rollup sobre una relación propia», y nada de `json`, `attachment` ni `secret_ref`
  (`extensionEntityProblems`), y una clave que no está en el subconjunto —`tx_triggers`, `contexts`— cae con «…que una
  entidad propia no admite en esta etapa» (`ownEntityProblems`).
- **La empresa no ejecuta código en la transacción**: «una regla de empresa no tiene check» (`tenantRuleProblems`), no
  hay `tx_trigger` («la empresa no escribe en la transacción», `extensionEntityProblems`), «una transición de la empresa
  solo mueve sus entidades» (`extensionEntityProblems`) y va con `confirmation: "none"`.
- **La lógica de la empresa no lee la plataforma**: una regla lee solo entidades propias, y «el settings_schema de la
  empresa sigue cerrado» (`tenantRuleProblems`: «la empresa no lee la plataforma en la transacción»). `contexts` y
  `evidence` los declara solo la plataforma: «solo la plataforma los declara» (`contextBuildProblems`) y «solo la
  plataforma declara evidencia» (`evidenceProblems`).
- **Los sitios, las plantillas y los agentes son del módulo de la empresa**: un módulo sin la marca `tenant` que los
  declare falla con «solo el módulo de la empresa los declara» (`siteBuildProblems` y `agentBuildProblems`) y «solo el
  módulo de la empresa las declara» (`mailTemplateBuildProblems`, por las plantillas).

### Un ejemplo

Un campo `ext_` sobre una sesión del LMS, una entidad propia con su rol y el mismo `module()` de siempre:

```ts
import { entity, everyone, input, module, role, t } from "@nouter/sor-dsl";

export const ext = module({
  name: "ext",
  version: "0.1.0",
  enums: [],
  entities: [
    entity("ext", "SessionNote", {
      fields: {
        session: t.ref("learning.Session", { class: "internal", on_delete: "restrict", doc: "The session the note is about." }),
        body: t.text({ class: "internal", doc: "The note." }),
      },
      permissions: { read: everyone(), create: everyone() },
      create: { input: [input("session"), input("body")] },
      services: [],
      surface: { verbs: ["create", "get"], fields: ["id", "session", "body", "version"] },
      doc: {
        summary: "A note the teacher keeps about a session.",
        verbs: {
          create: { summary: "Creates a note.", keywords: ["note", "create"], idempotency: "Same key, same note.",
            example: "return await api.ext.session_note.create({ session_id: \"018f6a8a-0000-7000-8000-000000000001\", body: \"Room change.\" });" },
          get: { summary: "Reads one note.", keywords: ["note", "read"],
            example: "return await api.ext.session_note.get({ id: \"018f6a8a-0000-7000-8000-000000000011\" });" },
        },
      },
    }),
  ],
  extends: [
    {
      entity: "learning.Session",
      fields: {
        ext_room: t.string({ class: "internal", max_length: 40, optional: true, renamed_from: "ext_previous_room",
          doc: "The room of the session." }),
      },
      drop_field: ["ext_retired_room"],
    },
  ],
  roles: [role({
    name: "ext.teacher",
    scopes: ["learning:read_session", "ext:read_session_note", "ext:create_session_note"],
    doc: "Keeps notes about sessions.",
  })],
});
```

El `ref` a `learning.Session` vale porque una sesión no publica `archive` (C3789); si lo publicara, iría un `string`
con el id. `ext_room` es `optional` porque la sesión tiene `create`: un `ext_` requerido sin `sql_default` haría caer
cada alta de la plataforma con `23502`. El `renamed_from` y el `drop_field` del ejemplo también pasan la build; en un
cambio real piden el plan expand/contract de arriba.

`everyone()` en la lectura no abre la fila a cualquiera: el scope del verbo y la
RLS del módulo son la puerta, y la empresa puede acotarla con `rel`, `member_of_unit` o los constructores de siempre. Un
sitio, una plantilla o un agente se declaran en el mismo `module()`, con las claves `sites`, `mail_templates` y
`agents`.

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

Hasta (A) (C3789), el sujeto de una entidad propia y una `ref` a una entidad que publica `archive` tienen la salida que
fija [Los campos](#los-campos): no se declara, o va como un `string` con el id.

## Los campos

Los tipos con columna propia: `string`, `text`, `email`, `int`, `bigint`, `decimal`, `bool`, `date`, `timestamp`, `enum`,
`ref` y `money`. Una `ref` va a una entidad de la plataforma que **no publique `archive`** (un subtipo de la parte tampoco
vale: cuenta como `party.Party`; `on_delete` `restrict` o `nullify`, nunca `cascade`; una `ref` a `core.User` declara
`on_deactivate`) y un `money` en las monedas que publica la plataforma.

- **La clase**: `public`, `internal`, `pii` o `sensitive`.
- **Una `ref` hacia una entidad que publica `archive` no se puede (C3789)**: deja el `archive` de esa entidad en
  `INTERNAL` y la build la rechaza; `nullify` tampoco, porque una entidad que publica `archive` no la recibe (L20-R7).
  La salida es un `string` con el id, sin FK ni integridad referencial: «Usá un campo string con el id (sin FK) hasta
  (A); ver C3789». Los subtipos cuentan como su supertipo: una `ref` a `party.Person` o a `party.Account` deja el
  `archive` de `party.Party` en `INTERNAL`. Hasta (A) no declares una entidad propia con `data_subject_ref` a
  `party.Party` ni a sus subtipos `party.Person` y `party.Account`, ni `grants` sobre una propia que publique `archive`;
  el `archive` de la parte (por el `data_subject_ref`) o el de la propia (por los `grants`) da `INTERNAL`. El sujeto de
  una entidad propia (`data_subject_ref`) la plataforma lo exige como `ref` a `party.Party`, y archivar la parte que lo
  tiene contesta `INTERNAL`: por eso, hasta (A), no se declara. Hasta entonces, un dato personal de la
  empresa va como campo `ext_` `pii` sobre `party.Person` o `party.Account`.
- **Un campo `pii`** declara su `pii_shape` (`name`, `email`, `phone`, `document`, `date`, `amount` o `free_text`) y se
  enmascara al leer **para un lector interno sin el permiso de lo sensible**: el resultado lo lista en `masked`, con
  nombres de campos y sin valores, y la marca sale de la política y nunca de mirar el valor. Con el permiso
  (`<módulo>:read_sensitive_<entidad>`) sale en claro, y en un ambiente sin la máscara configurada el que no
  es `free_text` sale `hidden`. El lector de un sitio que lo expone, si su techo lo admite, lo recibe en claro
  (feedback#216). Un campo que no está es `hidden`, y `hidden` no se lista. No se busca, no se filtra, no se
  ordena —solo admite un índice único— y sobre un subtipo de la parte se escribe con `update`, en los estados que abre el
  `editable` del destino.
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

> **Defecto conocido (C5036): `before` y `after` sobre un campo `timestamp`.** El servidor los compara con `$n::date`: el
> filtro mira el día entero, no el instante, y el borde del día sigue el TimeZone de la sesión (UTC por defecto). Un
> `"2026-01-01T15:00:00Z"` se recorta a su día, y las filas cerca del borde vuelven mal sin ningún error. Pasá fechas
> (`"2026-01-01"`), no instantes, y contá con bordes de día entero hasta que se corrija.

## Los roles de la empresa

Un rol es un conjunto de scopes con nombre, armado con `role()`: se llama `ext.<rol>` (`ext.seller`) y concede scopes de
cualquier módulo del manifest compuesto (`crm:read_account`, `core:read_team`), **salvo los `platform:`, que no son de ningún
ambiente**. Un scope que el manifest no tiene hace fallar el build. Un rol no cambia el esquema y no lleva migración; se
asigna a un grupo del directorio como cualquier otro rol (el alta del grupo es de tu contacto de Nouter) y el PR de tu repo lo
muestra como un cambio de permisos.

**Reservado o asignable lo decide la plataforma, no lo declarás vos.** La build deriva de lo que el rol concede si administra
el acceso o el modelo y lo clasifica `reservado`; el control lo revalida contra la release que sirve cada ambiente. Un rol
reservado no lo asigna un delegado —el rechazo es `reserved_role`— y no hay nada que configurar para cambiarlo: si el negocio
necesita asignarlo, hablalo con tu contacto de Nouter. Y si el ambiente vivo recién se creó y todavía no tiene release, las
asignaciones de todo `ext.*` de la empresa quedan bloqueadas hasta su primera promoción: es lo seguro, no un error tuyo;
avisá a tu contacto de Nouter y esperá esa promoción.

## El historial del modelo

```sh
nouter-sor model check --commit <sha> --reason "…"
nouter-sor model check --commit <sha> --write --reason "…"
```

**El ensayo lo corre el servidor sobre el archivo del commit**, con la plataforma servida por el control
(`promote.accepts_platform_sha`), la misma que acepta el promote: dice si el `schema-history.json` que tenés commiteado es
el que la plataforma emite. Con `--dir <ruta>` si el repo no es el directorio actual. El ensayo no pide una elevación,
pero sí sesión (`login`).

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
  ejemplo), queda la línea genérica de que el modelo no compuso. **El `4` es solo el veredicto.** Si además no hay
  sesión, o venció, el código es `77`: el mensaje —y el `record.verdict` o el `error` del `--json`— dicen cuál de los dos.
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
- **Con la API en `0.x`**, si el servicio sirve una menor más nueva, el ensayo que escribe corta con `65` antes de cambiar
  nada y pide actualizar la CLI; se actualiza a la última publicada y se repite el comando con la misma `--idempotency-key` si la llevaba.
  No hay pin del repo que comparar: la plataforma la sirve el control y el `tenant.json` no lleva `sor`
  ([instalar](commands.md#instalar)).
- **Se commitean los dos archivos juntos**, `module.ts` y `schema-history.json`, en el mismo commit. El build compara el
  historial con el que compone: uno que no coincide lo frena.
- **El historial no se formatea.** `schema-history.json` no sale con el formato de Prettier, y el build lo compara tal
  como lo emitió la plataforma: un formateador que lo reescribe lo deja distinto del que compone. Si el repo corre Prettier
  en la CI o al guardar, sumalo a `.prettierignore` («To exclude files from formatting, create a `.prettierignore` file in
  the root of your project», https://prettier.io/docs/ignore), con la ruta del repo: `modules/ext/schema-history.json`, o
  `sor/modules/ext/schema-history.json` si el modelo vive en una subcarpeta.

## Publicar el modelo

**La empresa tiene que estar con `model_source = publish`**, que lo deja el alta de Nouter (el mismo alta que crea el
repo y la app). **En el camino `publish` no hace falta GitHub ni una CI en el repo de la empresa**: `model publish` sube
el archivo del commit a Nouter y el build de publicación lo compila; no hay workflow que agregar ni build de `main` que
esperar. Si la empresa todavía lee su modelo desde el repo por su build de `main` (`model_source = github`), `model
publish` y `model check` contestan `FORBIDDEN` con `details.reason: "model_source_github"`: ese camino publica con el
build de `main` del repo; si tenés que publicar con la CLI, pedile a tu contacto de Nouter que pase la empresa a
`model_source = publish`.

```sh
nouter-sor model publish --commit <sha> --reason "…"
```

Se publica **un commit**, no un árbol sin commitear: la imagen y la marca se identifican por ese SHA. Con `--dir <ruta>` si
el repo no es el directorio actual, y con `--dry-run` para ver el archivo y su digest **sin subir nada**. **No pide login
fresco**, porque no es destructivo y tiene que poder correr desde una integración.

**Antes de archivar y de pedir el build, `model publish` corre un chequeo previo sobre el commit** (no sobre el
árbol de trabajo): que `modules/<extension>/schema-history.json` del commit pase las claves cerradas del servidor
—el `extension` sale del `tenant.json` del mismo commit, y un repo sin ese archivo no falla— y que un repo viejo que
todavía declara `@nouter/sor-cli` o `@nouter/sor-dsl` en su `package.json` los tenga en versión exacta, sin `^`, `~`,
rangos ni comodines; un `package.json` ausente tampoco falla. Después de archivar el modelo, con el árbol ya limpio,
compila el repo con el `typescript` del repo (o el de su workspace, si está dentro de un monorepo) y su `tsconfig.json`
(`tsc -p tsconfig.json`, sin red), **solo si el `HEAD` es el `--commit`**: si no lo es, o si falta `typescript` o
`tsconfig.json`, avisa que lo saltea y sigue. Si una regla falla, sale `65` **sin publicar nada** —ni sube el archivo, ni
llama a la API, ni ocupa un lugar en la fila—: por stderr dice `el chequeo previo falló (<rule>): <detail>` y que
corrijas o pases `--skip-precheck` para publicar igual; con `--json`, `record` es `{ verdict: "precheck_failed", rule,
detail }` y `error` queda nulo. El chequeo corre siempre en `model publish`, **también con `--dry-run`**, y **no** corre
en `model check`. `--skip-precheck` saltea solo las tres reglas del chequeo y avisa por stderr qué saltea; no saltea la
compatibilidad de la API: si la CLI no habla la versión que sirve el servicio, sale `65` igual. Si ya sabés qué regla
falla y querés publicar igual, lo hacés así:

```sh
nouter-sor model publish --commit <sha> --skip-precheck --reason "…"
```

**Antes de publicar, mirá qué plataforma acepta el promote.** `nouter-sor environment status <empresa> <ambiente>` (o
`nouter-sor tenant show <empresa>`) trae `promote.accepts_platform_sha` —en texto, «el promote acepta entregas de la
plataforma `<12>`»—: el SHA que sirve hoy el control de la instalación, el mismo para toda la instalación. **El control compone cada
publicación contra ese SHA**; si volviste a tocar el modelo, `nouter-sor model types` escribe `.nouter/types/` de ese
servido: commitealos junto al cambio del modelo y publicá. Regenerar los tipos no sube la versión de la plataforma: la
sube Nouter por la flota. Si tu CLI es vieja y el comando sale `65`, actualizala a la última publicada y repetí el
comando con la misma `--idempotency-key` si la llevaba. Si a la publicación le falta su imagen de API, `model publish`
imprime `warning: platform_ref_not_served` (causa `api_image_missing`): la release se publica, pero el promote la rechaza
con `platform_not_served` hasta que este plano la sirva; avisá a tu contacto de Nouter. Si `accepts_platform_sha` es `null`, el servicio no tiene procedencia y ninguna
promoción pasa: avisá a tu contacto de Nouter. **`platform_ref` del ambiente no es eso**: es la plataforma de lo que el
ambiente tiene desplegado —la imagen con la que se creó, si nunca se promovió—, no la que el promote acepta. Ver
[regenerar los tipos del DSL](commands.md#regenerar-los-tipos-del-dsl) y
[cuando Nouter sube la plataforma](commands.md#cuando-nouter-sube-la-plataforma).

Lo que pasa después:

1. La CLI arma el archivo del modelo, calcula su `sha256` y pide la subida; el archivo va directo al bucket por una URL
   firmada. Un `412` significa que el objeto ya está —el nombre es el digest— y se sigue.
2. El registro dispara el build **`tenant-<slug>-publish`**, que primero compara el `sha256` de lo que bajó con el digest: si
   no coincide, no hay imagen ni marca.
3. Adentro, tu extensión se compone con la plataforma servida por el control en un contenedor **sin red**, y la imagen se
   arma con eso: `tenant-<slug>/api:<commit>`. El manifest queda en `published/<commit>.json`.
4. El mismo commit con el mismo digest es idempotente; con **otro** digest, `409` (`PUBLICATION_IMMUTABLE`): un commit
   publicado no cambia de contenido.

**Tu repo no tiene la CI de Nouter.** El trigger de los PR es de las empresas cuyo repo vive en `Nouter-ai`; uno que publica
no lo tiene, así que la puerta es el build de publicación, y lo que corre ahí es la composición y la comparación del
historial, no `typecheck` ni los tests de la plataforma. Si el build falla, `model status` dice el paso y el diagnóstico; se
corrige en el repo y se publica **otro commit**.

**Los estados de `model status` y qué hacer con cada uno.** `model status <empresa> [--commit <sha>]` contesta por la
publicación de ese commit (o por la más reciente de la empresa). Sin `--json`, imprime el estado, las etapas
`queue`/`check`/`build`/`release`, la falla (`error (<etapa>/<paso>): <mensaje>` y `→ <hint>`) y el diagnóstico con su
`path:line`; con `--json`, el registro trae además `failure` (con stage, step, cause y hint), `stages`, `diagnosis`,
`metadata_ref`, `compatibility` y, si corresponde, `reintento: <comando>`. **El código de salida es el veredicto**:

| `state` | sale | Qué significa | Qué hacer |
| --- | --- | --- | --- |
| `success` | `0` | el build salió; la publicación ya existe | `nouter-sor model status <empresa> --commit <sha> --metadata-ref` imprime el `<commit>+<plataforma>` y se promueve |
| `failed` | `3` | el build falló | leé `error (<etapa>/<paso>)`, `→ <hint>` y el diagnóstico con `path:line`: si falló `check` (el modelo), corregí el repo, corré `model check --write` y publicá **otro** commit; si falló `build` o `release` (la plataforma), repetí `model publish` del mismo commit con la misma `--reason`; con `--json` mirá `failure` y `stages` (el código `3` es el mismo de `model check` que no da verde) |
| `in_flight` | `75` | sigue en la cola o corriendo | esperá y volvé a preguntar con `model status`; no promuevas todavía; `release` puede estar `pending` o `ready` |
| `expired` | `75` | no hubo lugar en la fila de builds; **no es un fallo del modelo** | repetí `model publish` del mismo commit con la misma `--reason` en un minuto; no cambies el modelo ni hagas otro commit |

`release` dice si la publicación se puede promover en esa instalación (`pending`, `ready` o `blocked`). Si el diagnóstico
es `unavailable` (el bucket de la empresa no contestó), se reintenta; no es «no hay». `model publications <empresa>` lista
las últimas publicaciones con su estado: solo una fila `success` es un commit publicado (`failed` y `expired` no lo son), y
una fila en la cola dice desde hace cuánto espera.

**Volver a publicar el mismo commit, si lo que falló fue el build.** Un build `failed` no es un commit publicado (D13), así
que el mismo commit se puede publicar de nuevo. Reintentar es **repetir el mismo comando**: la clave derivada
`model-publish:<empresa>:<commit>:<digest>:<huella del motivo>` es la misma (la huella son los primeros 16 caracteres
del sha256 del `--reason`), y el servidor ve que la publicación terminó sin build exitoso (el build `failed`, venció en
la cola, o el disparo se cortó) y vuelve a disparar el build en lugar de devolver la respuesta guardada; con el build en
vuelo o en `success`, repite la respuesta guardada. **Con otro `--reason` no es un error:** la CLI deriva otra clave, y si
el commit y el digest ya están publicados con su build, el servidor contesta `no_op: true`, la CLI sale `0` y dice «ya
estaba: la publicación ya existía» (un typo en el motivo no corta). `IDEMPOTENCY_KEY_REUSED` queda solo para una
`--idempotency-key` explícita repetida con otro pedido.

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
modelo no está en la raíz del repo, y con `SOR_API` exportado mientras tu acceso esté en una instalación que no es la de
producción.

1. Editás el módulo (`modules/ext/…`) y commiteás **el cambio del modelo**: el `module.ts` y, si la plataforma servida
   cambió desde el último commit, `.nouter/types/` que escribe `nouter-sor model types` (los tipos son para trabajar
   contra la plataforma servida; no suben la versión). **El ensayo lee el commit, no el árbol**: lo que no
   esté commiteado no existe para él.
2. `nouter-sor model check --commit <sha> --write --reason "primer ensayo"`: sin `schema-history.json` en el commit no
   hace falta un archivo inicial: sale `3` (`history_stale`), devuelve el historial que emitió la plataforma y lo deja en
   `modules/ext/schema-history.json`.
3. Commiteás los dos archivos juntos: el módulo y el historial.
4. `nouter-sor model check --commit <sha> --reason "ensayo del commit"`: sale `0`.
5. `nouter-sor model publish --commit <sha> --reason "primer publish"`.
6. `nouter-sor model status <empresa> --commit <sha>`: mientras el build corre sale `75` (`in_flight` y se vuelve a
   preguntar); si venció en la fila sale `75` con estado `expired` (se repite el mismo `model publish` con la misma
   `--reason`); al terminar sale `0` si salió o `3` si falló, con el diagnóstico y su `path:line`.
7. Con `0`, `nouter-sor model status <empresa> --commit <sha> --metadata-ref` imprime el `<commit>+<plataforma>` del
   promote.
8. Elevá la sesión —el promote pide una elevación— y corré
   `nouter-sor environment promote <empresa> sbx-1 <metadata_ref> --reason "primer promote al sandbox"`.

Si el build falla: se corrige en el repo y se publica **otro commit** (o se vuelve a publicar el mismo con una clave de
reintento, si lo que falló fue el build, D13). El mismo commit no se republica con otro contenido.

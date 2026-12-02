# El LMS: qué se modela hoy y en qué orden

El módulo `learning` es de la plataforma y trae el núcleo de una academia. **Configurarlo es cargar datos con los verbos
del agente**, por el MCP: `search` para encontrar el verbo y sus campos, `execute` para correrlo. No hace falta escribir una
línea de modelo para lo que ya está; lo que falte, se anota en el mapeo y va a [el modelo](model.md).

## El corte de hoy

Esto es lo que se puede modelar y configurar; el resto está diseñado y todavía no existe.

| Lo que | Con qué |
| --- | --- |
| La escala y los niveles | `learning.LevelScale` con sus `Level`: la escala es de la empresa y sus niveles llevan nombre y orden |
| El nivel de una persona | `learning.LearnerLevel`: la competencia, la escala, el nivel, desde cuándo y con qué evidencia |
| Los cursos y sus versiones | `learning.Course` y `learning.CourseVersion`: la versión es lo que se ofrece y lo que se dicta |
| La oferta y los grupos | `learning.Offering` —formato, grupo, capacidad y fechas— con `learning.Group` y su roster |
| Las clases y la recurrencia | `learning.Session` y `learning.Series`: la serie declara su regla semanal (el subconjunto de RFC 5545) y **en este corte nada la materializa** —no genera sesiones; las ocurrencias llegan con T11b (C1970)—, así que cada clase se da de alta con `session.create` |
| Los instructores | `learning.SessionInstructor` en cada sesión |
| La asistencia | `learning.AttendancePolicy` y `learning.Attendance`, con el conjunto cerrado de estados y la corrección con motivo |
| La inscripción | `learning.Enrollment`, hija de la oferta, con el cupo por rollup y el retiro |

## El orden de la primera semana

0. **La coordinación de learning**, antes que nada y antes de que L5-1b cambie las policies: el **rol de negocio**
   `learning_coordination` con sus coordinadores adentro. Hasta que exista, la coordinación solo alcanza las sesiones que dicta
   —`GET /v1/whoami` lo dice con `LEARNING_COORDINATION_MISSING` o `LEARNING_COORDINATION_NOT_MEMBER`—, y la receta completa
   (el grupo, los miembros y `core.business_role.create`) está en `docs/operacion-infraestructura.md`, «La coordinación de
   learning (L5-1)». Verificá con `/v1/whoami` que no queda aviso antes de pasar al resto.
1. **La escala y los niveles**, si la empresa evalúa por competencias. Sin eso, el resto no la necesita.
2. **Los cursos y una versión de cada uno**: el catálogo. Una versión nace en `draft`, pasa a `in_review` y de ahí a
   `published`, y una vez publicada queda congelada: cambiarla es **una versión nueva**, no una edición. Publicar la corre
   **una persona** —el agente la manda a revisión, no la publica—, y retirarla es la última transición de su vida.
3. **La oferta** de la versión —el formato, las fechas, la capacidad— y **el grupo** de quien la cursa.
4. **La serie de clases** de la oferta y los **instructores** de cada sesión.
5. **Las inscripciones**, con el cupo. La inscripción es lo que ocupa el lugar; el retiro lo libera.
6. **La asistencia**, clase por clase, con la política que la empresa declare.

**Un ejemplo es un ejemplo.** Una academia de idiomas con niveles y cohortes semanales es un caso, no el producto: el
procedimiento es el de arriba, y lo que la empresa pida de distinto va al mapeo y se declara como `ext_` o se pide al núcleo.

## Lo que todavía no

Está diseñado y no implementado; si el negocio lo pide el 15/12, se dice que no se puede, con nombre y apellido:

- **Un portal armado por la plataforma**: no lo hay. El bloque externo `learner` **sí existe** desde L2-1 sobre
  `learning.learner_session`, `learning.enrollment` y `learning.attendance`: el aprendiz entra por un sitio de audiencia
  `learner` con una invitación y lee lo suyo —su agenda, su inscripción, su asistencia—; la aplicación del sitio la armás
  vos ([el sitio](sites.md)).
- **La lista de espera, la promoción y el traslado** entre ofertas o grupos, y **el cupo por cuenta** patrocinante.
- **La evaluación** (banco de preguntas, intentos, notas) y **la credencial** (Open Badges): no entran en este corte.
- **La aprobación de la corrección de una sesión cerrada**, la **excepción de una ocurrencia** (cancelar o mover una clase de
  la serie) y la **disponibilidad del instructor**.
- **Extender el LMS más allá de un campo**: los derivados sobre una entidad de `learning`, los adjuntos, los punteros a
  secretos, los renombres y las transiciones o reglas sobre una entidad ajena. Eso es una petición al núcleo, no una
  configuración: una entidad propia **no puede ser hija** de una de `learning` (el `hasMany` y el `rollup` solo valen dentro
  de `ext`).

Lo que sí se puede: un `ext_` sobre las entidades del LMS —un código de aula, una sede, una bandera, un dato personal donde
haya sujeto— con el mismo recorrido de [el modelo](model.md); una entidad propia (`entity("ext", "LessonNote", …)`), con su
tabla y su migración `xNNNN`, y con `rule`, `formula` y `rollup` (`transactional`) sobre ella desde XP1B; y un rol
`ext.<rol>` que ajuste quién ve qué.

**Para colgar de una de `learning`, la `ref` solo vale si esa entidad no publica `archive`** (`Session`, `Course`, `Program`,
`Series`, `Enrollment`, `Attendance`, `GroupMembership`, `LearnerLevel`); en las que se archivan (`Lesson`,
`CourseVersion`, `Group`, `Offering`, `Content`, `Level`, `LevelScale`, `CourseSection`, `ProgramVersion`, `ProgramItem`,
`AttendancePolicy`, `Listing`) la `ref` deja el `archive` del destino en `INTERNAL` y la build la rechaza, y `nullify` tampoco
vale (L20-R7) — C3789. `LearnerSession` tampoco: es una proyección y la build rechaza una `restrict` hacia ella. Ahí va un
campo `string` con el id: sin FK y sin integridad referencial. Después se lee la fila del destino por su id, con su `get`; un
`string` que no es la clave natural no es filtro de `query`, así que si hace falta se consulta el objeto propio y se filtra
el resultado en el agente.

Hasta (A) (C3789): no declares una entidad propia con `data_subject_ref` a `party.Party` ni a sus subtipos
`party.Person` y `party.Account`, ni `grants` sobre una propia que publique `archive`; el `archive` de la parte (por el
`data_subject_ref`) o el de la propia (por los `grants`) da `INTERNAL`. Hasta entonces, un dato personal de la empresa
va como campo `ext_` `pii` sobre `party.Person` o `party.Account`. Para una `ref` restrict a una archivable, el hint de
la build: «Usá un campo string con el id (sin FK) hasta (A); ver C3789».

Un `ext_` admite escalares, `enum`, `ref`, `money`, `pii`/`sensitive` con su `pii_shape` y `searchable`, pero la `ref` solo
si el destino no publica `archive` (si lo publica, queda el `string` con el id de arriba, C3789), y un `pii` o
`sensitive` solo va donde la entidad tenga sujeto —`Enrollment`, `Attendance`, `GroupMembership`, `LearnerLevel` y
`LearnerSession` declaran su `data_subject_ref`—; en `Lesson`, `Course`, `Session`, `Series` y las demás, solo `public` o
`internal` ([el modelo](model.md) tiene la regla entera).

## Cómo se corre

Con el agente, sobre el ambiente, y de a un verbo: se busca la entidad (`search`), se mira la entrada del verbo y sus
estados, y se ejecuta (`execute`). Las lecturas que el agente puede hacer y las escrituras que puede correr son las que
declara la superficie del núcleo; no hay ninguna herramienta de administración que se salte el verbo, y por eso lo que queda
registrado es lo que pasó.

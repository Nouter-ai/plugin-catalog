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
| El contenido de una versión | `learning.Content` —el material reutilizable, con su revisión—, `learning.CourseSection` y `learning.Lesson`: el temario ordenado de una versión en `draft` (la skill `learning_content`) |
| Las tareas y su evaluación | `learning.Coursework` —la tarea de una oferta, con sus puntos máximos y lo que acepta como entrega—, `learning.Submission` y `learning.SubmissionReturn`: la entrega del alumno y su devolución con feedback y puntos (la skill `learning_attendance` del lado de quien evalúa, `learning_enrollment` del lado del alumno) |
| Los programas y sus listados | `learning.Program` con su `ProgramVersion` e `ProgramItem` (la skill `learning_programs`), y `learning.Listing` para publicar un curso o un programa a una audiencia (la skill `learning_listings`) |
| Los logros del catálogo | `learning.Achievement`: lo que la empresa certifica o certifica un tercero, con su emisor, su tipo Open Badges y su vigencia (la skill `learning_credentials`) |
| La oferta y los grupos | `learning.Offering` —formato, grupo, capacidad y fechas— con `learning.Group` y su roster |
| Las clases y la recurrencia | `learning.Session` y `learning.Series`: la serie declara su regla semanal (el subconjunto de RFC 5545) y **en este corte nada la materializa** —no genera sesiones; las ocurrencias llegan con T11b (C1970)—, así que cada clase se da de alta con `session.create` |
| Los instructores | `learning.SessionInstructor` en cada sesión |
| La asistencia | `learning.AttendancePolicy` y `learning.Attendance`, con el conjunto cerrado de estados y la corrección con motivo |
| El avance y el resumen de la clase | `learning.LessonProgress`, el avance por lección del alumno, y el resumen de la sesión, que se escribe y se publica (la skill `learning_attendance`) |
| La inscripción | `learning.Enrollment`, hija de la oferta, con el cupo por rollup y el retiro |
| El estado del alumno | `learning.LearnerStatus` (el estado vigente por persona: `active`, `paused` o `withdrawn`) y `learning.LearnerStatusChange` (su historial fechado): la pausa con vuelta esperada, la baja y el reingreso, con motivo y nota del personal |
| La recuperación y la tutoría | `learning.MakeupRequest` (la skill `learning_makeup`) y `learning.TutoringRequest` con `learning.TutoringSlot`; los dos perfiles se encienden por ambiente |
| La cuota de asientos de una cuenta | `learning.SeatQuota`: la cuenta patrocinante, la oferta o el programa, los asientos y su ventana; la guarda del alta |

## Lo que tiene que existir antes

El paso 1 no se puede hacer en un sandbox recién creado hasta que existan dos cosas: las opciones del catálogo de
competencias y la unidad. Las dos las resolvés vos con el MCP; lo único que le pedís a tu contacto de Nouter es el rol que
carga las opciones.

**Las opciones del catálogo `learning_competency`.** `learning.level_scale.create` pide `competency`, y un
`learning.Group` o un `learning.LearnerLevel` también: es el código de una opción activa de ese catálogo. En un sandbox
vacío el catálogo no tiene ninguna, y la escritura contesta `INVALID_ARGUMENT` en `competency`, con
`details.reason: "unknown_option"` y `details.empty_domain: true`. Las opciones las carga un **administrador de
catálogos**, el rol `sor.reference_admin`, con
`core.reference_option.create({ set: "learning_competency", code, label })`. El rol concede las cuatro escrituras del
catálogo (`create`, `update`, `deprecate_option` y `merge_option`) y no decide acceso: no es reservado. La escritura
pide además ser miembro de la unidad raíz de la empresa. En una empresa cliente, pedile a tu contacto de Nouter que te
asigne `sor.reference_admin` y la membresía de la raíz; en una demo, el rol lo asignás vos con
`nouter-sor directory assign-role <demo> <grupo> sor.reference_admin --reason "…"` y la membresía de la raíz te la da tu
contacto. Cargá las opciones vos. Después las listás con
`core.reference_option.query({ filters: { set: "learning_competency", status: "active" } })`. La lectura pide
`core:read_reference_option`, que concede `sor.member`; si la consulta contesta
[`INSUFFICIENT_SCOPE`](errors.md), pedile a tu contacto que sume `sor.member` a tu grupo.

El otro catálogo del LMS es `learning_course_kind`, para el `kind` de `learning.Course`, `learning.Series` y
`learning.Session`. Es opcional y **ya viene sembrado** en todo ambiente, con `regular`, `workshop`, `masterclass`,
`club`, `exam` y `tutoring`; `sor.reference_admin` lo edita —depreca las opciones que no se usan y agrega las
suyas— con los mismos verbos. Un curso sin `kind` es `regular`.

**La unidad.** `learning.level_scale.create` y `learning.course.create` piden `unit_id`. Las unidades se leen con
`core.unit.query({ kind: "root" })`, o por nombre con `core.unit.query({ name })`; `core.unit.get({ id })` lee una. Cada
una vuelve como `{ id, name, kind, parent_id }`, y `kind` es `root`, `security` o `collaboration`. `api.resolve({ q,
types: ["core.unit"] })` la busca por texto. La lectura pide `core:read_unit`, que concede `sor.member`, y ves las
unidades de tus membresías y las que cuelgan de ellas: si la consulta vuelve vacía, no sos miembro de la unidad que
buscás, y la membresía se la pedís a tu contacto. El `owner_id` es un `core.User` de la empresa: el `user_id` con
el que te identifica el MCP es ese mismo id si tu usuario está en el directorio del ambiente. Si el alta contesta que
el dueño no existe, el `owner_id` se lo pedís al contacto.

## El orden de la primera semana

0. **La coordinación de learning**, antes que nada: el **rol de negocio** `learning_coordination` con sus coordinadores
   adentro lo crea tu contacto de Nouter (está en «Lo que no hacés» de [la guía](../SKILL.md)). Las policies de la
   asistencia y de la asignación leen ese rol: **sin la membresía, la coordinación no ve ni escribe la asistencia de
   nadie** —lectura vacía, `FORBIDDEN` al registrar, `NOT_FOUND` al corregir una fila que no ve—, y solo alcanza la
   asistencia de las sesiones que dicta como docente. Lo mismo vale para **asignar docentes**: el scope
   `learning:create_session_instructor` abre el verbo, pero sin la membresía el alta de una asignación a otra persona da
   `FORBIDDEN` y no escribe nada. El `GET /v1/whoami` de una persona con permisos de coordinación lo dice con
   `LEARNING_COORDINATION_MISSING` o `LEARNING_COORDINATION_NOT_MEMBER` (el de tu delegación no trae ese aviso). Pedile a
   tu contacto que cree el rol y lo verifique con el `/v1/whoami` de un coordinador antes de armar la academia.
1. **La escala y los niveles**, si la empresa evalúa por competencias. Sin eso, el resto no la necesita.
2. **Los cursos y una versión de cada uno**: el catálogo. Una versión nace en `draft`, pasa a `in_review` y de ahí a
   `published`, y una vez publicada queda congelada: cambiarla es **una versión nueva**, no una edición. Publicar la corre
   **una persona** —el agente la manda a revisión, no la publica—, y retirarla es la última transición de su vida.
   **Cómo publica esa persona**: entra al MCP con su login (no con una credencial emitida: el agente y la credencial de
   máquina no publican) y manda `learning.course_version.publish` o `learning.program_version.publish` con
   `published_by_id` igual a su propio `user_id`; si no, la guarda contesta `PUBLISH_REQUIRES_HUMAN` (o
   `PROGRAM_PUBLISH_REQUIRES_HUMAN`). La versión tiene que estar en `in_review` —el `submit` sí lo puede hacer el agente
   o un autor— y el curso no retirado. Necesita el rol `learning.publisher`, que trae publicar, retirar y archivar
   versiones pero **no** leer el catálogo: para listar y leer versiones suma un rol de lectura, como `learning.author`
   (si además edita) o `learning.coordinator`. El agente del partner ya trae `learning.author` por la delegación y arma
   catálogo y contenido sin una persona; `learning.publisher` se usa con persona. En el sandbox de una empresa cliente,
   ese rol lo asigna **tu contacto de Nouter** por el directorio (el grant del directorio es de Nouter y el partner no
   es miembro); en una demo lo puede asignar el dueño de la demo a un grupo, y en producción, si el cliente dio un grant
   con `learning.publisher`, se lo asigna a una persona del cliente.
   Antes de mandarla a revisión va **el contenido**: las secciones y las lecciones ordenadas de esa versión en `draft` y el
   material reutilizable con su revisión (la skill `learning_content`). Publicar congela la estructura: cambiar una sección
   o una lección después es otra versión.
3. **La oferta** de la versión —el formato, las fechas, la capacidad— y **el grupo** de quien la cursa.
4. **La serie de clases** de la oferta y los **instructores** de cada sesión. La clase tiene que existir antes que la
   tarea que se evalúa en ella.
5. **Las tareas y su evaluación**: cada tarea se crea sobre la oferta con su título, lo que acepta como entrega y, si
   corresponde, las instrucciones, la fecha tope y los puntos; nace en `draft` y se publica sobre una sesión de la oferta
   (una tarea de la oferta sola no se publica todavía). Publicar escribe una fila de la tarea para cada alumno cuya agenda
   tiene esa sesión, y la inscripción que entra después reparte las tareas ya publicadas de las sesiones de su agenda
   (el segundo eje del alta: una fila por tarea publicada y por inscripción): el alumno que se inscribe tarde ve las tareas
   de sus sesiones igual. Cerrar la tarea frena entregas nuevas sin borrar las que ya entraron. Las entregas se leen por
   tarea y se devuelven con su feedback y sus puntos. Si la evaluación no es una tarea sino un examen con banco de
   preguntas, todavía no está: llega en una versión próxima.
6. **Las inscripciones**, con el cupo. La inscripción es lo que ocupa el lugar; el retiro lo libera.
7. **La asistencia**, clase por clase, con la política que la empresa declare; el avance por lección lo sigue
   `learning.LessonProgress` y el resumen de la clase se escribe y se publica.

**Un ejemplo es un ejemplo.** Una academia de idiomas con niveles y cohortes semanales es un caso, no el producto: el
procedimiento es el de arriba, y lo que la empresa pida de distinto va al mapeo y se declara como `ext_` o se pide al núcleo.

## Importar el catálogo

La carga masiva del catálogo va por `core.import_run.start` con un CSV y un `mapping` que declara, por tipo de fila, el
verbo y qué columna alimenta cada entrada. El worker que escribe las filas llega con FF-IMP T4 (dev 23/12); hasta
entonces `start` valida el mapeo y el `dry_run` informa, y las filas se cargan con los verbos del agente. Las cuatro
entidades del catálogo declaran `import` y su mapeo es:

| Entidad | Verbo | Columnas → entradas | Referencias |
| --- | --- | --- | --- |
| `learning.LevelScale` | `learning.level_scale.create` | `Code`→`code`, `Name`→`name`, `Competency`→`competency`, `OwnerId`→`owner_id`, `UnitId`→`unit_id` | — |
| `learning.Level` | `learning.level.create` | `Code`→`code`, `Label`→`label`, `Ordinal`→`ordinal` | `ScaleSourceId`→`scale_id` |
| `learning.Course` | `learning.course.create` | `Code`→`code`, `Title`→`title`, `Summary`→`summary`, `Kind`→`kind`, `OwnerId`→`owner_id`, `UnitId`→`unit_id` | — |
| `learning.CourseVersion` | `learning.course_version.create` | `VersionNumber`→`version_number`, `Language`→`language`, `DeliveryMode`→`delivery_mode`, `CompletionPolicy`→`completion_policy`, `EquivalenceToPrevious`→`equivalence_to_previous`, `EstimatedMinutes`→`estimated_minutes` | `CourseSourceId`→`course_id` |

- **Las referencias van por id de origen**, en `references`, con el mismo `source_system` de la corrida: el alias que
  dejó la fila del catálogo resuelve el `scale_id` y el `course_id`. Si el catálogo se cargó con otro `source_system`,
  se declara en la referencia. Una referencia a una fila que aparece **más abajo** en el archivo no resuelve: la fila
  referenciada va antes, o en una corrida anterior.
- **`owner_id` y `unit_id` son UUID** del directorio (los de `core.User` y `core.Unit`), no códigos. `competency` y
  `kind` son el **código de una opción viva** de `learning_competency` y `learning_course_kind`. `learning_course_kind`
  viene sembrado; `learning_competency` no: se siembra antes de la corrida con `core.reference_option.create` (lo que
  exige pertenecer a la unidad raíz). Sin opciones, el alta de la escala falla con `unknown_option` y
  `details.empty_domain: true`.
- **CourseVersion nace `draft`.** El import no publica: la publica una persona (`PUBLISH_REQUIRES_HUMAN`), y recién
  entonces una oferta puede referenciarla. Una versión histórica que estaba retirada se carga `draft`, se publica y
  después se retira.
- **El orden del archivo.** Una fila va después de las que referencia: la escala antes que sus niveles, el curso antes
  que sus versiones. El archivo solo crea: **los `retire` no van en el import** —el `start` rechaza un verbo de
  transición con `IMPORT_MAPPING_INVALID`, porque el importer no tiene autoridad de update— y una persona los corre
  después de la corrida, en el orden niveles → escala (`SCALE_HAS_ACTIVE_LEVELS` lo exige), y el curso después de que
  sus versiones estén publicadas (una versión nueva no se publica sobre un curso retirado). Un curso o un nivel
  retirado sigue legible y sigue siendo una referencia válida.
- **Sin `update`.** El import del catálogo inserta y lee; no reescribe una fila que ya existe. Una segunda corrida con
  el mismo id de origen no duplica: la fila se saltea.


## La cuota de asientos de una cuenta patrocinante

Una empresa puede pagar los asientos de sus personas en una oferta. Eso se declara con `learning.SeatQuota`: la **cuenta
patrocinante** (`account`, una `party.Account`), el **objetivo** —`quota_kind: "offering"` con su `offering`, o
`"program"` con su `program`, y exactamente la `ref` que el `kind` nombra, o `SEAT_QUOTA_TARGET_MISMATCH`—, los
**asientos** (`seats`, entero desde 1) y la **ventana** (`valid_from` y `valid_to`, el fin opcional; `valid_to` es el
primer día **fuera** y tiene que ser **posterior** a `valid_from`, o `SEAT_QUOTA_WINDOW`: una cuota vigente solo hasta el
31/12/2027 lleva `valid_to: "2028-01-01"`). Los dos días se leen en **UTC**, no en la zona de la oferta. **La cuota es un
límite, no un contador**: no guarda cuántos asientos se tomaron; al inscribir se cuentan las inscripciones vivas de la
cuenta en la oferta contra los `seats` de la cuota vigente.
Una sola cuota `active` por `(cuenta, oferta)` y por `(cuenta, programa)`; `active` significa **vigente**, así que una que
termina se **retira** (`learning.seat_quota.retire`) y `restore` la vuelve. No hay `archive` de una cuota: el fin de su
vida es un estado, no el borrado lógico.

**Quién la carga.** Escribirla es una decisión de gestión: lo hace el rol **`learning.admin`** (reservado), con los scopes
`learning:create_seat_quota`, `learning:update_seat_quota`, `learning:retire_seat_quota` y `learning:restore_seat_quota`
—`learning.seat_quota.create`, `.update`, `.retire` y `.restore`—. **Bajar los `seats` por debajo de lo que la cuenta ya
consume está permitido**: las inscripciones vivas siguen `enrolled` (ninguna se retira) y solo fallan las nuevas hasta que
bajen las tomadas. La **coordinación** (`learning.coordinator`,
asignable) la **lee** con `learning:read_seat_quota` (`learning.seat_quota.get` y `.query`, con filtros por `account_id`,
`quota_kind`, `offering_id`, `program_id` y `status`); el instructor no la lee. La inscripción lleva la cuenta
patrocinante en `sponsor_account_id`, así que el consumo se lee por las inscripciones con
`learning.enrollment.query({ filters: { sponsor_account_id } })`, que no cambia lo que ya ves.

**Si la oferta exige cuota, se marca en la oferta.** `learning.Offering.seat_quota_required` (booleano, por defecto
`false`, editable desde `learning.offering.create` y `.update`) hace que inscribir a una persona de una cuenta sin cuota
vigente falle. **Lo escribe la administración**: `learning.coordinator` crea y edita la oferta, pero su `write_set` deja
fuera `seat_quota_required` (lo lee; mandarlo da `FIELD_NOT_EDITABLE`). Una cuota vigente limita el alta **aunque la
oferta no la exija**: la marca solo suma el caso «no hay cuota»; la cuota que existe se respeta siempre.

**Qué contesta `learning.enrollment.create` cuando no alcanza.** Las dos guardas corren al inscribir, para todas las
fuentes, y antes de `CAPACITY_EXCEEDED` (el cupo de la oferta es una invariante y corre después del INSERT). Ni el
`message` ni el `hint` dicen los asientos, cuántos se tomaron ni cuántos quedan; el campo es siempre `sponsor_account`.
Los textos son los del servidor, tal cual:

- **`SEAT_QUOTA_NOT_FOUND`** — la oferta exige cuota y la cuenta no tiene una vigente para esa oferta, o la inscripción no
  lleva `sponsor_account_id`. `message`: «The sponsoring account has no seat quota in force for this offering». `hint`:
  «the offering requires a seat quota (`seat_quota_required`), and the enrollment has no `sponsor_account_id` or the
  account has no quota active whose window contains today; the quota of an account for an offering comes from the
  administration. The error does not disclose the seats, the taken or the remaining ones.»
- **`SEAT_QUOTA_EXCEEDED`** — hay cuota vigente y el consumo ya alcanzó sus `seats`. `message`: «The sponsoring account
  has no seat left in its quota for this offering». `hint`: «the account's seat quota in force for this offering has no
  seat left: the live enrollments of the account in the offering already reached its seats; a bigger quota comes from the
  administration, and a withdrawal of one of the account's enrollments frees a seat. The error does not disclose the
  seats, the taken or the remaining ones.»

La cuota **por programa** no limita el alta: es registro comercial, y el acuerdo de T32 la suma. Y una cuota fuera de su
ventana no cuenta, aunque su fila diga `active`: la vigencia la fija `valid_from`/`valid_to`, no el estado.

## Qué ve el alumno

El bloque `external.learner` de cada entidad es la superficie del alumno: un sitio de audiencia `learner` la expone, la
invitación lo identifica y el `read` —`ext_self(...)` sobre la persona del acceso —en la sesión de uso, además el
sitio del token—, o `ext_published(...)` sobre la agenda viva del acceso— acota cada fila a lo suyo. Son las veintiuna
entidades de la tabla, de `core`, `party`, `site` y `learning`, con su `read`, sus verbos y sus escrituras: **no es una
superficie nueva ni una tool aparte**, y lo que el alumno no puede ver no se declara. Dos de ellas no son del alumno
sino del catálogo: `learning.Listing` y `learning.Offering` se leen con `ext_published`, que publica las filas que su
función deja ver (`learning_listing_eligible`, según la inscripción y el nivel de quien lee, y `learning_offering_listed`),
no lo suyo.

| Entidad | Campos que lee | `read` | ¿Solo lo suyo? | Verbos | Escribe |
| --- | --- | --- | --- | --- | --- |
| `core.Notice` | `id`, `state`, `level`, `subject`, `body`, `created_at`, `expires_at`, `read_at` | `ext_self("person")` | sí | `query` | `mark_read` (self) |
| `learning.Attendance` | `id`, `session`, `status`, `minutes` | `ext_self("learner")` | sí | `query` | — |
| `learning.Coursework` |  | `ext_published` | no |  | — |
| `learning.Enrollment` | `id`, `course_version`, `offering`, `group`, `source`, `state`, `access_until`, `start_date`, `end_date` | `ext_self("learner")` | sí | `query` | — |
| `learning.FeedbackResponse` | `id`, `form`, `session`, `offering`, `submitted_at`, `ratings`, `texts`, `comment` | `ext_self("learner")` | sí | `query` | — |
| `learning.LearnerCoursework` | `id`, `coursework`, `enrollment`, `session`, `title`, `instructions`, `due_at`, `accepts`, `max_points`, `state`, `published_at` | `ext_self("learner")` | sí | `query` | — |
| `learning.LearnerLevel` | `id`, `competency`, `scale`, `level`, `effective_from`, `source` | `ext_self("learner")` | sí | `query` | — |
| `learning.LearnerSession` | `id`, `session`, `enrollment`, `starts_at`, `ends_at`, `timezone`, `title`, `course_title`, `location_label`, `join_url`, `kind`, `status`, `summary` | `ext_self("learner")` | sí | `query` | — |
| `learning.LearnerStatus` | `id`, `status`, `since`, `return_on`, `reason`, `source`, `created_at` | `ext_self("learner")` | sí | `query` | — |
| `learning.LearnerStatusChange` | `id`, `status`, `effective_on`, `return_on`, `reason`, `source`, `created_at` | `ext_self("learner")` | sí | `query` | — |
| `learning.Listing` | `id`, `code`, `title`, `target_kind`, `course`, `program`, `course_kind`, `enrollment_policy`, `visible_from`, `visible_to` | `ext_published` | no | `query` | — |
| `learning.MakeupRequest` | `id`, `enrollment`, `missed_session`, `target_session`, `reason`, `state`, `requested_at`, `decided_at`, `decision_code` | `ext_self("learner")` | sí | `query` | — |
| `learning.Offering` | `id`, `course_version`, `format`, `timezone`, `enroll_until`, `location`, `status` | `ext_published` | no | `query` | — |
| `learning.Submission` | `id`, `coursework`, `enrollment`, `body`, `url`, `state`, `turned_in_at`, `created_at` | `ext_self("learner")` | sí | `query`, `create` | `turn_in` (self), `reclaim` (self) |
| `learning.SubmissionReturn` | `id`, `submission`, `feedback`, `points`, `returned_at` | `ext_self("learner")` | sí | `query` | — |
| `learning.TutoringRequest` | `id`, `topic`, `description`, `state`, `requested_at`, `scheduled_session`, `scheduled_at`, `ends_at`, `timezone`, `join_url`, `location`, `decision_code` | `ext_self("learner")` | sí | `query` | — |
| `learning.TutoringSlot` | `id`, `request`, `starts_at`, `ends_at`, `timezone`, `source` | `ext_self("learner")` | sí | `query` | — |
| `party.ContactPoint` | `id`, `party`, `type`, `value`, `is_primary`, `verified_at`, `status` | `ext_self("party")` | sí | `query` | — |
| `party.Party` | `id`, `kind`, `status` | `ext_self("id")` | sí | `query` | — |
| `party.Person` | `id`, `party`, `given_name`, `family_name`, `second_family_name`, `preferred_name`, `name_order` | `ext_self("party")` | sí | `query` | — |
| `site.UsageSession` | `id`, `site`, `started_at`, `day`, `last_activity_at`, `ended_at`, `duration_seconds`, `state` | `all` | no | `query` | — |

La sesión de uso es la única con `all`: su `read` es `ext_self("person")` **y** `ext_site("site")`, la persona del acceso
y el sitio del token. El «no» de la columna es porque el `read` no es un `ext_self` de primer nivel, no porque vea lo
ajeno.

**El alumno lee lo suyo y escribe solo donde el bloque abre una escritura.** `core.Notice` abre `mark_read`, la
transición del propio sujeto (`writes: { mark_read: { scope: "self" } }`); `learning.Submission` abre `turn_in` y
`reclaim`, las dos del propio sujeto, y su `create` (entregar es crear la entrega); fuera de eso, este corte no abre
otra escritura. Los `pii` del techo son los del propio sujeto —los nombres de `party.Person`, el `value` de `party.ContactPoint`,
el `subject` y el `body` del aviso, el `reason` del pedido de recuperación y el `topic` y la `description` del pedido de
tutoría—: el `read` es la persona del acceso; el estado y su historial no publican la `note` ni `changed_by`, y ningún
bloque declara `third_party_pii`, y la
tabla no publica ningún campo fuera de los que declara el bloque. El `join_url` del aula virtual está en el bloque de
`LearnerSession` y, desde C3579, también en su superficie interna: el sitio solo expone lo que esa superficie publica, y
ahora la publica, así que **el link de la clase llega al alumno por la agenda del sitio** cuando el `expose` de
`LearnerSession` lo nombra. La tabla sale de la declaración: si una entidad
suma o pierde su bloque `learner`, o cambia sus campos o sus verbos, esta tabla cambia con ella.

## Lo que todavía no

Está diseñado y no implementado; si el negocio lo pide, se dice que no se puede, con nombre y apellido:

- **Un portal armado por la plataforma**: no lo hay. El bloque externo `learner` **sí existe** sobre las veintiuna entidades de
  la tabla de arriba —las dieciséis de `learning` (las cuatro de L2-1, el pedido de recuperación de LRN6, la tarea, la agenda de
  tareas, la entrega y la devolución de LRN5, el pedido de tutoría con sus franjas de LRN7, el estado del alumno con su
  historial de FB84, la respuesta de la encuesta de LRN7 S1 y el catálogo de `Listing`/`Offering` de L5-4 T2), las de
  `party` desde X1a1 (T4), `core.Notice` desde P5 y `site.UsageSession` (el tiempo de uso por persona)—: sus avisos, su
  agenda, su inscripción, su asistencia, su nivel, su estado como alumno y su historial, sus pedidos de recuperación, sus
  tareas con su entrega y su devolución, su perfil, sus datos de contacto, sus respuestas de la encuesta, los cursos que
  puede ver y sus sesiones de uso; la aplicación del sitio la armás vos ([el sitio](sites.md)).
- **La lista de espera, la promoción y el traslado** entre ofertas o grupos,.
- **El examen y el banco de preguntas**: la tarea sobre la oferta (`learning.Coursework`), la entrega y su devolución con
  puntos y feedback sí existen (arriba); el examen con banco de preguntas e intentos llega en una versión próxima.
- **La emisión de la credencial**: el catálogo de logros (`learning.Achievement`) existe y se carga; lo que no existe
  todavía es la credencial emitida a una persona, su voucher y el Open Badge.
- **La tutoría tiene sus verbos y su techo del alumno, pero no una skill de dominio**: `learning.TutoringRequest` y
  `learning.TutoringSlot` se leen y escriben con `search` y `execute`; el recorrido lo da el `search` del verbo, no un
  procedimiento armado como los demás.
- **La aprobación de la corrección de una sesión cerrada**, la **excepción de una ocurrencia** (cancelar o mover una clase de
  la serie) y la **disponibilidad del instructor**.
- **Extender el LMS más allá de un campo**: los derivados sobre una entidad de `learning`, los adjuntos, los punteros a
  secretos y las transiciones o reglas sobre una entidad ajena. Eso es una petición al núcleo, no una
  configuración: una entidad propia **no puede ser hija** de una de `learning` (el `hasMany` y el `rollup` solo valen dentro
  de `ext`).

Lo que sí se puede: un `ext_` sobre las entidades del LMS —un código de aula, una sede, una bandera, un dato personal donde
haya sujeto— con el mismo recorrido de [el modelo](model.md), que es donde se explica cómo se renombra o se retira un campo
(`renamed_from` y `drop_field`, con su plan expand/contract: [Renombrar y retirar un campo](model.md#renombrar-y-retirar-un-campo)); una entidad propia (`entity("ext", "LessonNote", …)`), con su
tabla y su migración `xNNNN`, y con `rule`, `formula` y `rollup` (`transactional`) sobre ella desde XP1B; y un rol
`ext.<rol>` que ajuste quién ve qué.

**Para colgar de una de `learning`, la `ref` solo vale si esa entidad no publica `archive`** (`Session`, `Course`, `Program`,
`Series`, `Enrollment`, `Attendance`, `GroupMembership`, `LearnerLevel`, `LearnerStatus`, `LearnerStatusChange`); en las que se archivan (`Lesson`,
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
`sensitive` solo va donde la entidad tenga sujeto —`Enrollment`, `Attendance`, `GroupMembership`, `LearnerLevel` y `LearnerSession`,
`LearnerStatus` y `LearnerStatusChange` declaran su `data_subject_ref`—; en `Lesson`, `Course`, `Session`, `Series` y las demás, solo `public` o
`internal` ([el modelo](model.md) tiene la regla entera).

## Cómo se corre

Con el agente, sobre el ambiente, y de a un verbo: se busca la entidad (`search`), se mira la entrada del verbo y sus
estados, y se ejecuta (`execute`). Las lecturas que el agente puede hacer y las escrituras que puede correr son las que
declara la superficie del núcleo; no hay ninguna herramienta de administración que se salte el verbo, y por eso lo que queda
registrado es lo que pasó.

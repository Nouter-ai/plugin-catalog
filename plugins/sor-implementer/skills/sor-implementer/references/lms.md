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
| Las clases y la recurrencia | `learning.Session` y `learning.Series`: una serie semanal genera sus ocurrencias de una vez y por encima de un tope quedan en `draft` |
| Los instructores | `learning.SessionInstructor` en cada sesión |
| La asistencia | `learning.AttendancePolicy` y `learning.Attendance`, con el conjunto cerrado de estados y la corrección con motivo |
| La inscripción | `learning.Enrollment`, hija de la oferta, con el cupo por rollup y el retiro |

## El orden de la primera semana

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

- **La superficie del aprendiz**: no hay portal, ni login de alumnos, ni bloque externo `learner`. El aprendiz no entra al
  sistema.
- **La lista de espera, la promoción y el traslado** entre ofertas o grupos, y **el cupo por cuenta** patrocinante.
- **La evaluación** (banco de preguntas, intentos, notas) y **la credencial** (Open Badges): no entran en este corte.
- **La aprobación de la corrección de una sesión cerrada**, la **excepción de una ocurrencia** (cancelar o mover una clase de
  la serie) y la **disponibilidad del instructor**.
- **Extender las entidades del LMS con campos propios más allá de los escalares**: la extensión de una empresa agrega campos
  `ext_` escalares; no agrega `ref`, ni datos personales, ni entidades. Un campo que no sea escalar es una petición al
  núcleo, no una configuración.

Lo que sí se puede: un `ext_` escalar sobre las entidades del LMS —un código de aula, una sede, una bandera— con el mismo
recorrido de [el modelo](model.md), y un rol `ext.<rol>` que ajuste quién ve qué.

## Cómo se corre

Con el agente, sobre el ambiente, y de a un verbo: se busca la entidad (`search`), se mira la entrada del verbo y sus
estados, y se ejecuta (`execute`). Las lecturas que el agente puede hacer y las escrituras que puede correr son las que
declara la superficie del núcleo; no hay ninguna herramienta de administración que se salte el verbo, y por eso lo que queda
registrado es lo que pasó.

# El CRM: qué se configura hoy y en qué orden

El módulo `crm` es de la plataforma y trae el núcleo de un CRM: la cuenta, la oportunidad, la cotización, el pedido, el
contrato, el catálogo y la actividad. **Configurarlo es cargar datos con los verbos del agente**, por el MCP: `search`
para encontrar el verbo y sus campos, `execute` para correrlo. No hace falta escribir una línea de modelo para lo que ya
está; lo que falte, se anota en el mapeo y va a [el modelo](model.md).

## Pedile esto a tu contacto antes de empezar

Hay cosas que el delegado no puede hacer ni asignar. Si te faltan, pedíselas antes de arrancar; la tabla «Lo que no
hacés vos y qué hace tu contacto de Nouter» de [la guía](../SKILL.md) es la que manda, y esta es la lista corta que el CRM
necesita sí o sí:

- **La sociedad de la empresa**, si el ambiente no la trae. Un `sandbox_empty` nace con las sociedades del prod activo,
  así que `party.legal_entity.query` ya devuelve la de la empresa si el prod la tiene; si vuelve vacío, la crea tu
  contacto (`party.legal_entity.create` pide el rol reservado `party.legal_admin` y una aprobación). Sin sociedad no hay
  cotización, pedido ni contrato.
- **El rol `sor.access_admin`** en un grupo, si vas a crear equipos, colas, sus miembros o roles de negocio:
  `core.team.create`, `core.team_member.*` y `core.business_role.*` piden sus scopes, y tu delegación no lo trae ni lo
  puede asignar porque es reservado.
- **Los otros roles reservados** que necesite la empresa: `party.legal_admin`, `party.external_access_admin`,
  `sor.import_admin`, `sor.file_admin`, `sor.auditor`, `sor.builder`, `site.admin`.
- **El cliente que firma la página de aprobaciones en producción** (`environment set-approval-client`); en un sandbox lo
  ponés vos. Sin él, `crm.opportunity.request_discount`, la afiliación de `crm.lead.convert` y
  `party.legal_entity.create` contestan `VERB_NOT_AVAILABLE` con `needs: approvals`.
- **Tu membresía en una unidad de seguridad** si no tenés el grant del directorio para crear el grupo (lo que sigue), y
  la de cada persona que va a trabajar el CRM. Sin ella, no hay alta: el error exacto está en la sección siguiente.
- **El `workos-user-id`** de cada persona de la empresa, para `directory upsert-person`: la cuenta de identidad la crea
  Nouter.

## El corte de hoy

Esto es lo que se puede modelar y configurar; el resto está diseñado y todavía no existe. Cada capacidad tiene la skill
de dominio que la enseña, y el detalle de campos y errores está en la skill, no acá.

| Lo que | Con qué | Dónde se enseña |
| --- | --- | --- |
| La cuenta: la empresa y su cuenta | `crm.Account`, `party.Party` | `crm_accounts`, `party` |
| Los contactos, sus datos y el equipo de cuenta | `party.Person`, `party.ContactPoint`, `party.AccountTeam` | `party_records` |
| El lead y su conversión en cuenta | `party.PartyLifecycle` | `party_lifecycle`, `crm_lead_convert` |
| El embudo: procesos y etapas | `crm.SalesProcess`, `crm.PipelineStage` | `crm_pipeline` |
| La oportunidad y sus líneas | `crm.Opportunity`, `crm.OpportunityLineItem` | `crm_opportunities` |
| El equipo, los grants y el grupo de compra de la oportunidad | `crm.OpportunityTeamMember`, `crm.OpportunityGrant`, `crm.OpportunityContactRole` | `crm_opportunities` |
| La salud del negocio | `crm.Opportunity` (lectura) | `deal_health` |
| La revisión de entrega | `crm.DeliveryReview`, `crm.DeliveryReviewItem` | `crm_opportunities` |
| El catálogo y las listas | `crm.Product`, `crm.PriceBook`, `crm.PriceBookEntry` | `crm_catalog` |
| La cotización y su aceptación | `crm.Quote`, `crm.QuoteLineItem`, `crm.QuoteAcceptance` | `crm_quote_to_close` |
| El pedido | `crm.Order`, `crm.OrderItem`, `crm.OrderGrant` | `crm_orders` |
| El contrato | `crm.Contract`, `crm.ContractGrant` | `crm_contracts` |
| La actividad y las notas | `crm.Activity`, `crm.ActivityParticipant`, `crm.ActivityRelation`, `crm.Note` | `crm_activity` |
| Las campañas | `crm.Campaign`, `crm.CampaignMember` | `crm_campaigns` |
| Los competidores | `crm.Competitor`, `crm.OpportunityCompetitor` | `crm_competitors` |
| Los horarios hábiles y los feriados | `core.BusinessHours`, `core.HolidayCalendar` | `core_business_calendars` |
| La configuración y los umbrales del ambiente | `core.Setting` | `core_settings` |

Los umbrales de la configuración (`core.Setting`) se leen y se escriben con `core_settings`: `core.setting.query` pide
`core:read_setting` y `core.setting.set` escribe las claves que el manifest declara escribibles con el scope de escritura
de cada una (`crm:write_setting` para las claves del CRM, que concede `crm.manager`; `party:write_setting` para las de
`party`, que concede `party.manager`). Las claves, sus rangos y los errores están en la skill.

Tres aclaraciones para no confundir nombres:

- **«Listas» son los libros de precios** (`crm.PriceBook`): el catálogo `crm_catalog` carga productos, libros de precios y
  sus precios con fecha. No es una lista de personas ni de opciones.
- **«Equipos» son tres cosas**: los equipos y colas de la organización (`core.Team`, skill `core_organization`); el
  equipo de una cuenta (`party.AccountTeam`, skill `party_records`), que abre la cuenta y sus negocios a quien tiene un
  asiento; y el equipo de una oportunidad (`crm.OpportunityTeamMember`, skill `crm_opportunities`), que abre solo ese
  negocio. La sociedad y la jerarquía de cuentas son `party_structure`.
- **Un contacto es una parte persona** (`party.Party` de tipo persona), no una entidad del CRM: se crea con
  `party.party.create`, sus datos van por `party_records` y se suma a la oportunidad con
  `crm.opportunity_contact_role.create`. Los splits (`crm.OpportunitySplit`, `crm.OpportunitySplitType`) no tienen skill
  todavía: van en «Lo que todavía no».

## Lo que tiene que existir antes: quién puede ver qué

El paso que más altas nuevas traba no es del CRM: son **la unidad de seguridad y el grupo del operador**. Se hace una
vez por empresa y va antes de cargar cuentas, contactos y oportunidades.

### La unidad de seguridad y el grupo del operador

Las unidades y las membresías **no tienen verbo de dominio ni de MCP**: las escribe el directorio de la empresa (el
mismo para todos los ambientes) y cada ambiente las ve por la proyección. En el directorio, un **grupo** se proyecta
como una unidad de seguridad (`core.Unit` con `kind: "security"`) colgada de la raíz. La API no crea unidades ni suma
personas a una unidad: eso lo hace el directorio, con los comandos del delegado y el grant del directorio que te da tu
contacto ([los comandos](commands.md)) o tu contacto.

El orden en el directorio:

1. `directory upsert-person <empresa> <email> --workos-user-id <user_…> --name "<nombre>" --reason "…"`: da de alta a
   la persona. La suma a la **raíz**.
2. `directory upsert-group <empresa> <grupo> --name "<nombre>" --reason "…"`: crea el grupo (la futura unidad de
   seguridad).
3. `directory set-group-members <empresa> <grupo> --member <user_…> --member <user_…> --reason "…"`: deja el grupo
   **exactamente** con los miembros que pasás; reemplaza, no suma, así que va la lista completa, incluido vos.
4. `directory assign-role <empresa> <grupo> <rol> --reason "…"`: le asigna un rol al grupo (los de la sección
   siguiente).

Todas piden `elevate` y `--reason`. El grupo del operador tiene que incluir a tu persona y a la gente que va a trabajar
el CRM.

**La raíz no cuenta.** `directory upsert-person` te deja en la raíz, que no es una unidad `security`. Una alta pide
`member_of_unit` sobre la unidad del registro: membresía **directa** en una unidad `kind = "security"`, que la raíz y
las unidades de colaboración no cumplen. Si solo sos miembro de la raíz, esto es lo que ves:

| Verbo | El error exacto si te falta la membresía en la unidad `security` |
| --- | --- |
| `crm.company.onboard` | `FORBIDDEN`: «you are not a member of the unit in `unit_id` (the party and the account are created there).» |
| `crm.account.create`, `crm.opportunity.create`, `party.party.create` | `FORBIDDEN`: «you are not a member of the unit in `unit_id` (also when that unit does not exist).» |
| `core.team.create` | `FORBIDDEN`: «you are not a member of the unit in `unit_id`, or it is the root.» |
| `party.person.ensure_for_user` | `INVALID_ARGUMENT`: «places a new party.Person in your first security unit, and you are in none», con el hint «You are not a member of any security unit; an administrator can add you to one.» |

El `unit_id` de las altas es el `id` de una de esas unidades:

```ts
const { items } = await api.core.unit.query({ kind: "security" });
return items.map((u) => ({ id: u.id, name: u.name }));
```

Ver una unidad no es ser miembro: `core.unit.query` muestra también las que cuelgan de tus unidades y todas si sos
miembro de la raíz, pero `member_of_unit` mira solo tu membresía directa en una unidad `security`. Si la lista vuelve
vacía, o si la unidad que querés no está entre tus membresías, la membresía se la pedís a tu contacto (o la creás con el
grant del directorio).

**Quién ve qué.** La unidad de seguridad es la frontera: leen una cuenta o una oportunidad su dueño, los miembros de su
unidad, el jefe del dueño y lo compartido. Dos personas de la misma unidad ven todo lo de la unidad; para que dos equipos
no se vean, van en unidades distintas. Lo compartido son los grants de la oportunidad, el pedido y el contrato (a un
usuario, una unidad, un equipo de acceso o un rol de negocio), el asiento del equipo de cuenta (`viewer` lee, `editor`
edita, y con `include_children` alcanza a las cuentas hijas) y el asiento del equipo de la oportunidad (`access_level`).
Abren lo que está fuera de tu unidad; no cierran lo que la unidad deja ver.

### Los roles

Los roles son de la empresa, no del ambiente: valen en todos sus ambientes. Se asignan a grupos del directorio con
`directory assign-role <empresa> <grupo> <rol> --reason "…"`, nunca a una persona. Los scopes de tu agente en el
ambiente salen de los roles de sus grupos; la delegación `operate` es del plano de control y no da scopes de dominio.
Un rol concede scopes solo de su módulo, así que los del CRM y los de la parte se asignan juntos.

| Para | Roles del grupo | Por qué |
| --- | --- | --- |
| Tu agente que configura | `sor.member`, `party.manager` (o `party.user`), `crm.manager` (o `crm.user`) | `sor.member` lee unidades, equipos, opciones de referencia, archivos e inbox. Sin `party.*`, el alta o la adopción de la parte contesta `INSUFFICIENT_SCOPE`; sin `crm.*` no llama los verbos del CRM |
| Una persona que vende | `sor.member`, `crm.user`, `party.user` | `crm.user` no lee `party`; `party.user` trae los nombres en claro (`party:read_sensitive_person`) y el alta de la parte |
| El jefe del CRM | `crm.manager`, `party.manager` | Ya traen lo de `crm.user` y `party.user`, y suman los campos sensibles, el catálogo y las campañas |
| Las opciones de catálogo | `sor.reference_admin` y membresía de la raíz | `core.reference_option.create` pide la raíz (`core_reference_catalogs`) |
| El traspaso a delivery | `crm.delivery_reviewer` | Acepta o rechaza la revisión de entrega; no la abre, no la envía y no mueve sus ítems |

Los roles **reservados** no los asigna el delegado aunque estén en el grant del directorio: los asigna tu contacto y el
directorio contesta `reserved_role`. Son `sor.access_admin`, `party.legal_admin`, `party.external_access_admin`,
`sor.import_admin`, `sor.file_admin`, `sor.auditor`, `sor.builder` y `site.admin`.

Los roles son de la empresa: un rol asignado para probar en un sandbox vale también en producción. La prueba en un
sandbox no se hace dándole un rol a una persona real.

### Equipos, colas y roles de negocio

`core.Team` es un equipo de una unidad: `access` es un grupo con el que se comparte un registro (sujeto de un grant) y
`queue` es una cola a la que se asigna (por ejemplo `crm.account.assign` con `queue_id`). `core.TeamMember` suma
personas (el `member_id` es el `user_id` de la persona; nadie se agrega a sí mismo) y `core.BusinessRole` es un rol de
negocio al que un registro se comparte por su clave. Lo enseña `core_organization`.

Los tres piden scopes que solo tiene `sor.access_admin` (reservado) y membresía de la unidad `security`: sin que tu
contacto asigne `sor.access_admin` a un grupo, no creás equipos, colas ni roles de negocio.

El **equipo de cuenta** no es esto: es el asiento de una persona de la empresa en una cuenta, lo crea el dueño de la
cuenta o su jefe con `party.account_team.create` (`party_records`), y su `account_id` es el `party_id` de la cuenta, no
el `id` de `crm.Account`.

### La sociedad y la página de aprobaciones

La cotización, el pedido y el contrato piden `legal_entity_id`: la sociedad de la empresa. Se lee con
`party.legal_entity.query`; un `sandbox_empty` nace con las sociedades del prod activo. Si el ambiente no tiene ninguna,
la crea tu contacto (`party_structure`).

Sin cliente que firme la página de aprobaciones, los verbos de nivel `approval` contestan `VERB_NOT_AVAILABLE` con
`needs: approvals`. En el CRM son `crm.opportunity.request_discount`, la afiliación de `crm.lead.convert`
(`party.party_relationship.create`) y `party.legal_entity.create`. En un sandbox la configura el delegado con
`environment set-approval-client`; en producción, tu contacto. El que pide no aprueba su propio pedido
(`SEGREGATION_OF_DUTIES`).

### Los horarios hábiles y los feriados

Un calendario laboral (`core.BusinessHours`) es el horario de la empresa: los días de la semana, la hora de inicio y fin
en una zona horaria IANA y, opcionalmente, la región de feriados que observa. El feriado (`core.HolidayCalendar`) es un
día de una región (por ejemplo, Argentina) que suspende los plazos de todos los calendarios de esa región; no se ata a un
calendario. Los escriben las personas con el rol `sor.reference_admin` y membresía de la raíz; cualquier miembro de la
empresa los lee (`sor.member` trae `core:read_business_hours` y `core:read_holiday_calendar`). La skill es
`core_business_calendars` y enseña los catorce verbos; una política o un SLA nombran el calendario por su `name`, que no
se edita.

```ts
const cal = await api.core.business_hours.create({
  name: "default", timezone: "America/Argentina/Buenos_Aires",
  days: ["mon", "tue", "wed", "thu", "fri"], start_time: "09:00", end_time: "18:00", region: "AR",
});
const feriado = await api.core.holiday_calendar.create({
  name: "Día de la Independencia", region: "AR", date: "2026-07-09", source: "Ley 27.399",
});
return { calendar_id: cal.record.id, holiday_id: feriado.record.id };
```

### Dónde se traba un alta nueva

- Sin la delegación, tu persona en el directorio y tu usuario de identidad no hay nada: te los da tu contacto.
- Sin el grant del directorio o sin la lista de roles, `directory upsert-group`, `set-group-members` y `assign-role`
  rechazan.
- Sin un grupo `security` que te incluya, `crm.company.onboard`, `crm.account.create`, `party.party.create` y
  `core.team.create` fallan por `member_of_unit` (la tabla de arriba).
- Sin `party.user` o `party.manager`, el alta o la adopción de la parte falla por `INSUFFICIENT_SCOPE`.
- Sin `sor.access_admin` en un grupo, lo asigna tu contacto, no hay equipos, colas ni roles de negocio.
- Cada persona de la empresa necesita su `workos-user-id`, que da Nouter, para `directory upsert-person`.
- Los roles son de la empresa: un rol asignado en un sandbox vale en producción.

## El orden de la primera semana

0. **La unidad de seguridad, el grupo del operador y los roles.** Lo de arriba; hasta que exista no hay alta. El
   `unit_id` se lee con `core.unit.query({ kind: "security" })`.
1. **El embudo.** Ya viene el proceso por omisión `default` con las seis etapas (`open`, `qualified`, `proposal`,
   `negotiating`, `closed_won`, `closed_lost`), su probabilidad y su categoría de pronóstico. Si la empresa vende
   distinto, `crm_pipeline` ajusta etiquetas, probabilidades y categorías, o crea otro proceso —necesita las seis
   etapas para poder ser el default—.
2. **La cuenta.** Resolvé primero con `crm.account.get_by` (el `name` es la clave natural) o `party.account.find`
   (búsqueda por texto) para no duplicar. `crm.company.onboard` crea la parte y la cuenta en una llamada, o adopta una
   parte existente con `party_id` y `name`; toma dueño y unidad de seguridad, no una cola: para que nazca en una cola,
   `crm.account.create` con `queue_id`. `crm.account.assign` la pasa a un dueño o a una cola y `crm.account.assign_unit`
   la mueve de unidad. La skill es `crm_accounts`.
3. **Los contactos y el equipo de cuenta.** Un contacto es una parte persona: `party.party.create` con
   `kind: "person"`, `owner_id`, `unit_id` y los nombres; escribir los nombres pide `party:read_sensitive_person`, que
   trae `party.user`. Sus datos de contacto van con `party.contact_point.create` y su consentimiento con
   `party.consent.create` (`party_records`). El asiento del equipo de cuenta va con `party.account_team.create`
   (`account_id` = el `party_id` de la cuenta, `user_id`, `access_level` `viewer` o `editor`, `role`,
   `include_children`). La oportunidad suma a la persona a su grupo de compra con `crm.opportunity_contact_role.create`
   (`role`: `decision_maker`, `economic_buyer`, `champion`, `influencer`, `technical_buyer`, `end_user`, `other`).

   ```ts
   const r = await api.party.party.create({
     kind: "person",
     person: { given_name: "Ana", family_name: "Gómez" },
     owner_id: "<owner_id>",
     unit_id: "<unit_id>",
   });
   return { party_id: r.record.id };
   ```

4. **El catálogo y las listas.** `crm_catalog`: productos (`crm.product.create`; un `service` o `subscription` pide
   `service_role`), el libro de precios estándar (`crm.price_book.create`, moneda USD) y los precios con fecha
   (`crm.price_book_entry.create`). Si falta la opción del catálogo `service_role` o `tax_category`, se carga con
   `core_reference_catalogs` (`core.reference_option.create`, que pide la raíz y `sor.reference_admin`).
5. **La oportunidad.** `crm.opportunity.create` con `name`, `account_id`, `owner_id`, `unit_id` y `amount`; nace en
   `open`. Las líneas van con `crm.opportunity_line_item.create` (el total lo calculás vos: `LINE_TOTAL_MISMATCH` si no
   cierra), el equipo con `crm.opportunity_team_member.create`, los grants con `crm.opportunity_grant.create` y el
   grupo de compra con `crm.opportunity_contact_role.create`. `deal_health` la lee y dice el próximo paso;
   `crm_opportunities` la mueve (`qualify`, `propose`, `negotiate`), la reasigna (`assign`, `assign_unit`), la cierra
   (`close`, `lose`) y pide descuento (`request_discount`).

   ```ts
   const r = await api.crm.opportunity.create({
     name: "Expansión anual",
     account_id: "<account_id>",
     owner_id: "<owner_id>",
     unit_id: "<unit_id>",
     amount: { amount: "50000.0000", currency: "USD" },
   });
   return { opportunity_id: r.record.id, stage: r.record.stage };
   ```

6. **La cotización, la aceptación y el cierre.** `crm_quote_to_close`: `crm.quote.create` con `opportunity_id`,
   `legal_entity_id`, `version_number` (la primera es 1), `amount` y `valid_until`; las líneas con `crm.quote_line_item.create`;
   `crm.quote.send` congela la cotización; la respuesta del cliente se registra con `crm.quote_acceptance.create` o
   `crm.quote.reject`; si el descuento supera la política, `crm.opportunity.request_discount` abre la aprobación; se
   cierra con `crm.opportunity.close` cuando la cotización ya no está abierta (`OPEN_QUOTES` si lo está).
7. **El pedido y el contrato.** `crm_orders`: `crm.order.create` desde la cotización aceptada (`source_quote_id`,
   `kind` `new`), las líneas con `crm.order_item.create`, `crm.order.activate` —para un pedido `new` crea el contrato en
   la misma transacción; el id del contrato viene en el evento del contrato—, `crm.order.fulfill` o `crm.order.cancel`.
   El contrato se lee con `crm.contract.query` por `source_order_id`; en `draft` se le pone la fecha de inicio con
   `crm.contract.update` (`start_date`) y recién entonces se activa con `crm.contract.activate` —sin `start_date`
   contesta `MISSING_START_DATE`—; su vida sigue en `crm_contracts` (`expire`, `renew`, `terminate`; terminar es del
   jefe del dueño).
8. **La actividad y las notas.** `crm_activity`: `crm.activity.create` con `kind`, `subject`, `subject_party_id`,
   `owner_id` y `unit_id`; participantes y vínculos con `crm.activity_participant.create` y
   `crm.activity_relation.create`; `crm.activity.complete` o `crm.activity.cancel`; la nota larga con `crm.note.create`
   (`subject_party_id`, `title`, `body`).
9. **Según la empresa.** `crm_campaigns`, con el consentimiento de marketing (`party.consent.query`) leído antes de
   invitar; `crm_competitors`, el perfil y la presencia en la oportunidad; la revisión de entrega
   (`crm.delivery_review.create`, `crm.delivery_review.submit`, los ítems con `crm.delivery_review_item.create`; aceptar
   o rechazar pide `crm.delivery_reviewer`); y `crm_lead_convert` con `party_lifecycle` si la empresa trabaja leads.

**Un ejemplo es un ejemplo.** Una empresa que vende servicios por proyecto es un caso, no el producto: el procedimiento
es el de arriba, y lo que la empresa pida de distinto va al mapeo y se declara como `ext_` o se pide al núcleo
([el modelo](model.md)).

## Lo que todavía no

Esto es el estado de hoy en `main`; si el negocio lo pide, se dice que no se puede, con nombre y apellido:

- **Montos solo en USD.** `core.Currency` y `core.ExchangeRate` no publican verbos; un libro de precios solo acepta USD
  (`PRICE_BOOK_CURRENCY_UNSUPPORTED`), y no hay verbo para cambiar la moneda corporativa. La multimoneda está
  planificada.
- **Historial de cambios.** Hoy solo `crm.Opportunity` publica `history` (`crm.opportunity.history`); las demás
  entidades del CRM no guardan historial.
- **No existen** `crm.Asset` (no hay entidad), territorios, cuotas y pronóstico, suscripciones e ingresos recurrentes, ni
  el portal de aceptación de la cotización.
- **La importación masiva por archivo no está hoy de punta a punta**: el worker de `import` no corre en los
  despliegues y el partner no tiene la credencial del ambiente; la carga inicial va por los verbos y el MCP
  ([los datos](data.md) describe el importador para cuando esté).
- **Los splits de la oportunidad** (`crm.OpportunitySplit` y `crm.OpportunitySplitType`) tienen once verbos publicados
  y ninguna skill los enseña todavía (están en la allowlist de la deuda de skills, C4296); se llaman con `search` y
  `execute` y su `.d.ts`, sin receta.

Lo que sí se puede: un `ext_` sobre las entidades del CRM y una entidad propia, con el recorrido de
[el modelo](model.md).

## Cómo se corre

Con el agente, sobre el ambiente, y de a un verbo: se busca la entidad (`search`), se mira la entrada del verbo y sus
estados, y se ejecuta (`execute`). Las lecturas que el agente puede hacer y las escrituras que puede correr son las que
declara la superficie del núcleo; no hay ninguna herramienta de administración que se salte el verbo, y por eso lo que
queda registrado es lo que pasó. Las skills de dominio del ambiente son la fuente del detalle: `search` con
`kind: "skill"` o `search { ref: "crm_opportunities" }` traen el cuerpo entero.

# El directorio de la empresa: personas, grupos y roles

El directorio es de **la empresa**, no de un ambiente: las personas, los grupos y sus roles se escriben una vez y todos
los ambientes los ven por la proyección. No se repite el alta por ambiente. Para operarlo necesitás tu delegación
`operate` y el **grant del directorio** que te da tu contacto de Nouter; en una demo, solo podés tocar a los miembros
del grupo de operadores de tu partner (ver [las demos](demos.md)).

No hay un comando para leer el directorio: no se listan grupos, miembros ni roles desde `nouter-sor`. Por eso el alta
se hace desde los datos que ya tenés y, sobre todo, **`set-group-members` se pasa con la lista completa**.

## El orden

1. **La persona:** `directory upsert-person` la crea o actualiza y la suma a la raíz de la empresa. Su identidad es un
   `--workos-user-id` (el `sub` del emisor de identidad) o el par `--issuer <url> --subject <id>`; si no lo tenés,
   pedíselo a tu contacto de Nouter: la CLI no lo busca sola.
2. **El grupo:** `directory upsert-group` crea el grupo (el `managed_by` queda `delegate` y el id es `delegate:<id>`) y
   `--parent <grupo>` lo cuelga de otro. Un grupo que no creó tu delegación no se toca: da `FORBIDDEN` sin un motivo
   tipado.
3. **Quiénes están:** `directory set-group-members` deja el grupo **exactamente** con los `--member` que pasás.
4. **El rol:** `directory assign-role` le da al grupo un rol asignable de la empresa.
5. **Sacar** a una persona con `directory remove-person`; un rol de un grupo con `directory unassign-role`; un grupo
   entero con `directory remove-group` (las personas siguen en la empresa).

```sh
nouter-sor directory upsert-person <empresa> <email> --workos-user-id <user_…> --name "<nombre>" --reason "…"
nouter-sor directory upsert-person <empresa> <email> --issuer <url> --subject <id> --name "<nombre>" --reason "…"
nouter-sor directory upsert-group <empresa> <grupo> --name "<nombre>" [--parent <grupo>] --reason "…"
nouter-sor directory set-group-members <empresa> <grupo> --member <persona-1> --member <persona-2> --reason "…"
nouter-sor directory assign-role <empresa> <grupo> <rol> --reason "…"
nouter-sor directory unassign-role <empresa> <grupo> <rol> --reason "…"
nouter-sor directory remove-group <empresa> <grupo> --reason "…"
nouter-sor directory remove-person <empresa> <user_id|email|user_…> --reason "…"
```

## `set-group-members` reemplaza, no suma

Ese es el error que hay que evitar en cada corrida:

```sh
nouter-sor directory set-group-members acme ventas --member ana@acme.example --member beto@acme.example --reason "grupo completo de ventas"
```

La lista que pasás **reemplaza** la del grupo: suma a quien falta **y saca a quien no está en la lista**. Si el grupo
tenía tres personas y pasás una, las otras dos salen. Pasá **siempre la lista completa**, incluidas las personas que ya
estaban. El `--member` es obligatorio en la CLI, así que no se puede vaciar un grupo desde el comando (el verbo sí lo
acepta con una lista vacía; si necesitás hacerlo, pedíselo a tu contacto de Nouter). No hay lectura para ver quién está
antes: si no tenés la lista completa, no corras `set-group-members` hasta tenerla.

El alta de la persona en la raíz no alcanza para un grupo `security`: el grupo es la unidad que después da acceso. El
recorrido del CRM y la unidad de seguridad está en [el CRM](crm.md#la-unidad-de-seguridad-y-el-grupo-del-operador).

## El techo de roles

Los roles asignables son los que tu empresa te dio en el **grant del directorio** y que la plataforma marca como
asignables. Los roles reservados —los de administración de acceso, modelo y plataforma— no se le asignan a una
delegación: los asigna un operador de la empresa. La guía no enumera los roles; **mirá el rechazo** para corregir:

| `details.reason` | Qué significa | Qué hacer |
| --- | --- | --- |
| `reserved_role` | el rol existe y la plataforma lo marca reservado | asigná un rol asignable del grant; si no sabés cuál, pedíselo a la empresa |
| `role_not_assignable` | el rol no está en la lista del grant de esa empresa | pedí a la empresa que sume ese rol al grant |
| `role_unknown` | el rol no es de la declaración de la plataforma (un `ext.*` sin clasificar, uno inventado o un desfase) | usá un rol declarado de la plataforma que esté en el grant; un `ext.*` de la empresa se asigna cuando una release viva lo clasifica |
| `directory_not_granted` | tu delegación no tiene grant del directorio vivo sobre esa empresa | pedíselo a tu contacto de Nouter |
| `sub_grant_read_only` | tu grant del directorio es de lectura y el verbo escribe | pedí a la empresa un grant del directorio con nivel `operate` |
| `partner_member` | la persona es del grupo de operadores de un partner que delega esa empresa | no toques personas del partner: lo hace su operador o la empresa |
| `protected_member` | la persona es operadora o tiene un rol reservado de la empresa | no toques operadoras ni roles reservados: lo confirma Nouter o la empresa |
| `sandbox_scope` | la persona o el grant son de sandbox y el verbo va a producción, o al revés | usá el grant que corresponda al tipo de persona y al verbo |

Un rol `ext.*` que no está clasificado da `role_unknown` aunque el nombre parezca de la empresa; el orden del techo es
el de la tabla: primero el catálogo, después la lista del grant y por último la marca. El rechazo de un grupo que no
creó tu delegación es un `FORBIDDEN` común, **sin** `details.reason`.

## La elevación y lo que no podés hacer

`directory upsert-person`, `directory upsert-group`, `directory set-group-members` y `directory assign-role` piden una
**elevación** (`nouter-sor elevate`); `directory remove-person`, `directory unassign-role` y `directory remove-group` no
la piden: cortan acceso o quitan algo. Todas piden `--reason "…"`.

- **No hay lectura del directorio** para el delegado: no podés listar grupos, miembros ni roles, ni ver el `roles` y el
  `scope` del grant por un comando.
- **No podés** invitar a alguien (no existe `invite_person`), asignar un rol reservado, tocar un grupo de Nouter o de
  otra delegación, operar sobre una persona del partner ni sobre una operadora de la empresa, ni usar
  `directory set-reports-to` (es del operador).
- En una **demo**, el delegado solo maneja a los miembros del grupo de operadores de su partner y no puede crear ni
  borrar grupos (`not_open`); el alta de la demo y su transferencia están en [las demos](demos.md).
- Para lo que no podés hacer, pedíselo a tu contacto de Nouter o a la empresa.

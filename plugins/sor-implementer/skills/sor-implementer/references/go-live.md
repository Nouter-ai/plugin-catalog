# Salir a producción: la aceptación, la firma, la lista y el traspaso

Esta referencia es el recorrido para salir a producción. Cada comando está explicado en [los comandos](commands.md):
acá va el orden y quién hace cada cosa. La salida tiene cinco partes:

1. la empresa prueba en un sandbox;
2. la empresa firma;
3. se sale con una lista;
4. se sigue de cerca la primera semana;
5. se hace el traspaso.

Las listas van con casillas para que las copies al repo de la empresa y las vayas tildando con ella.

**Quién promueve la producción:**

- **Hoy la producción de una empresa cliente la corre el operador de Nouter, sin `--approval-id`**
  (`environment promote`, `rollback`, `restore` y `set-client-policy`): la empresa decide desde Nouter y esa pantalla
  todavía no está, así que es temporal; su aprobación (la firma de `request-approval`) queda como constancia.
- **La producción de una demo la promovés vos, sin aprobación.**
- **Si un promote, un rollback o un restore sobre la producción de una empresa cliente se corta,** no lo retomás vos:
  `environment resume` contesta `production_requires_operator` y lo termina tu contacto de Nouter.
- **El kill switch de la plataforma no es del delegado:** lo corre tu contacto de Nouter.

**Los permisos elevados.** Varios de los comandos de este recorrido piden una **elevación** además de la sesión:
`environment promote`, `environment rollback`, `environment set-client-policy`, `directory set-group-members`,
`directory assign-role` y `site promote`. Con una terminal —local o remota—, un comando que la exige dispara el step-up
solo y se repite una vez; en una terminal remota usa el flujo de dispositivo (link y código) y sin terminal local sale
`77` con el `nouter-sor elevate` exacto. El step-up se confirma en el navegador con tu passkey o un código de respaldo;
si no tenés passkey, volviendo a entrar con tu cuenta. La elevación vale 2 h desde que se abre, con un tope de 8 h desde el step-up.

Si la empresa viene de otro sistema y hay que congelarlo, cargar el delta y cortar, ese corte es otro recorrido, con su
runbook. Esta referencia cubre la salida del modelo, la configuración y el sitio.

## 1. La aceptación, en un sandbox

La aceptación la corren las personas de la empresa. No la corrés vos. Vos preparás el ambiente y arreglás lo que
aparece. Y en producción no se prueba.

- [ ] **Los casos, escritos.**
  - Un archivo por flujo de negocio en el repo de la empresa (por ejemplo, `acceptance/<flujo>.md`).
  - Cada caso lleva el escenario, los pasos, el resultado esperado y quién lo corre.
  - Los escribe la persona de referencia de la empresa, con vos.
  - Cubren todos los flujos que la empresa va a usar el primer día: lo que no se probó es lo que falla al salir.
- [ ] **El sandbox, con la entrega que va a salir.** Promové al sandbox el mismo `metadata_ref` que después va a
  producción:
  - `nouter-sor model status <empresa> --commit <sha> --metadata-ref` te da el ref;
  - `nouter-sor environment promote <empresa> <sbx-N> <metadata_ref> --reason "…"` lo lleva al sandbox.

  Si la aceptación necesita una copia de producción, la da un `sandbox_full` o un `sandbox_partial` anonimizado, que crea tu contacto.
- [ ] **Los datos de prueba, antes de la primera sesión.** Se cargan con el importador, en seco primero, con el informe
  y después con `--apply` ([los datos](data.md#el-recorrido-seco-informe-y---apply)). Por ejemplo:
  `nouter-sor data import importaciones/clientes.csv --mapping importaciones/clientes.mapping.json --source-system crm-x --dry-run --env-url <url del sandbox>`.
- [ ] **Quién prueba y con qué rol.** El directorio es de la empresa, no del ambiente: un rol que se asigna vale en todos
  sus ambientes, producción incluida. Por eso:
  - **nunca se le da un rol a una persona real para que pruebe;**
  - el permiso de directorio limitado a un sandbox todavía no existe (C5096): se suspendió porque las personas de prueba
    se proyectaban también a producción;
  - hasta que C5096 cierre, la persona clave corre los casos del CRM y del MCP **en una sesión guiada sobre el sandbox**,
    con vos, sin un rol propio;
  - el sitio sí tiene personas de prueba que no son reales, en un `sandbox_empty`:
    `nouter-sor site test-person create <empresa> <sbx-N> --site <sitio> --role <rol> --audience <customer|partner|learner> --tag uat --reason "aceptación"`
    ([el sitio](sites.md#una-persona-de-prueba-del-sitio)).
- [ ] **Los defectos, por un canal acordado.** Cada arreglo sigue el mismo ciclo:
  - un commit nuevo;
  - `model publish`, y su build;
  - promover al sandbox;
  - volver a correr los casos que tocó.

  Nunca promuevas a producción un ref distinto del que se aceptó.

## 2. La firma

Cuando todos los casos pasan, la empresa firma. **La firma es su aprobación del promote**:

```sh
nouter-sor environment request-approval <empresa> prod --action promote --ref <metadata_ref aceptado> --reason "…"
```

La aprobación queda atada a lo que pediste:

- **El `metadata_ref` del pedido.** Un promote de otro ref con ese `approval_id` contesta `approval_stale`.
- **El estado de producción en el momento del pedido.** Si producción cambia entre el pedido y la salida, la aprobación
  también queda `approval_stale`.
- **Un solo uso**, y solo la consume quien la pidió, con su delegación viva.
- **Un vencimiento:** 24 h por defecto, o de 1 a 72 con `--expires-in <horas>`.

Por eso se pide **después del último promote al sandbox, cerca de la ventana**, y producción no se toca hasta la salida.
Hoy la firma queda como constancia: la producción de una empresa cliente la corre el operador (ver
[«Quién promueve la producción»](#quién-promueve-la-producción)).
El estado del pedido se mira con
`nouter-sor environment approvals <empresa> [--status <estado>] [--action <acción>] [--env <ambiente>]… [--cursor <cursor>]`.
La versión del sitio tiene su propia firma: después del `site promote`, en producción no se sirve hasta que la aprueba un
miembro de la empresa con `site.admin` cuando la empresa prendió `release_approval` (apagado por omisión, el promote
publica directo; [un sitio en producción](sites.md#un-sitio-en-producción)).

## 3. La lista del día

**Antes del promote:**

- [ ] La ventana, acordada con la empresa: el momento que menos corta su trabajo, y la gente entrenada poco antes. Un
  entrenamiento de hace meses ya se olvidó.
- [ ] El build salió: `nouter-sor model status <empresa> --commit <sha> --metadata-ref` sale `0`.
- [ ] El promote acepta la entrega. La versión de la plataforma la maneja Nouter: la flota actualiza los ambientes
  por anillos, primero los sandboxes y después producción, sin que tengas que fijar un SHA ni abrir un PR para subir
  de versión. Si el promote contesta `platform_not_served`, la plataforma del ambiente y la de la entrega todavía no
  coinciden: esperá a que la flota lo alinee en su anillo o consultá a tu contacto de Nouter.
- [ ] El plan, sin escribir: `nouter-sor environment promote <empresa> prod <metadata_ref> --dry-run --reason "…"` dice
  `verification.ok: true`, y sus `notes`, que la aprobación es obligatoria.
- [ ] La línea de base: `nouter-sor environment health <empresa> prod`.
- [ ] Un ancla para volver: `nouter-sor environment point create <empresa> prod --label pre-go-live --reason "…"`. Vence a
  los 7 días.
- [ ] La vuelta atrás, pensada:
  - si producción ya sirvió una entrega,
    `nouter-sor environment rollback <empresa> prod --dry-run --reason "…"` dice qué revisión volvería y qué lo frenaría;
  - un rollback no pasa por encima de una migración `contract`;
  - si producción es nueva, la vuelta atrás es la entrega anterior del sandbox, no un rollback.
- [ ] La carga de datos de la salida, con el informe en seco revisado por la empresa.
- [ ] La política de clientes de producción, si la empresa conecta un cliente MCP o una integración:
  `environment set-client-policy` ([los comandos](commands.md)).

**En la ventana:**

- [ ] Tu contacto de Nouter corre `nouter-sor environment promote <empresa> prod <metadata_ref> --reason "…"` (sin
  `--approval-id`: hoy la producción de una empresa cliente la corre el operador, ver
  [«Quién promueve la producción»](#quién-promueve-la-producción)).
- [ ] `nouter-sor environment deployments <empresa> prod --limit 5` muestra el despliegue `completed`.
- [ ] `nouter-sor environment health <empresa> prod` de nuevo, contra la línea de base.
- [ ] Los roles de producción, recién ahora, después de la firma: los grupos de la empresa con
  `nouter-sor directory set-group-members <empresa> <grupo> --member <persona> --reason "…"` y
  `nouter-sor directory assign-role <empresa> <grupo> <rol> --reason "…"`.
- [ ] Uno o dos casos de aceptación corridos en producción por la persona clave, con registros de prueba que después
  se anulan.
- [ ] A quién le falta un rol:
  `nouter-sor environment events <empresa> prod --decision deny --limit 50`.
- [ ] El sitio: `nouter-sor site promote <empresa> <sitio> --from-env <sbx-N> --to-env prod --bundle-hash <sha256> --reason "…"`,
  y, si la empresa prendió `release_approval`, la aprobación de `site.admin` ([un sitio en producción](sites.md#un-sitio-en-producción)).

## 4. La primera semana

- [ ] `nouter-sor environment health <empresa> prod` una vez por día como mínimo. Ante una alerta,
  `nouter-sor environment logs <empresa> prod --error-code <código>` y [los errores](errors.md).
- [ ] **El uso real, no solo los errores.** Mirá las ejecuciones de `environment health` día por día contra lo que la
  empresa dijo que iba a hacer. Si son pocas, puede ser que la gente siga en el sistema viejo: se habla con la persona de
  referencia esa misma semana.
- [ ] Un arreglo urgente sigue el mismo ciclo: sandbox, casos y un `request-approval` nuevo. No hay atajo a producción.
- [ ] El punto `pre-go-live` vence a los 7 días. Si hace falta más tiempo, se crea otro.
- [ ] **Lo que no se hace:** probar en producción, promover sin aprobación, o refrescar un sandbox encima de lo que la
  empresa está usando para comparar.

## 5. El traspaso

- [ ] **Quién opera desde ahora.**
  - Si sigue tu partner, la delegación queda.
  - Si opera la empresa, la empresa le pide a su contacto de Nouter que baje o retire tu delegación.
- [ ] **Las credenciales de la implementación, revocadas.**
  - `nouter-sor credential revoke <credential_id> --reason "…"` y
    `nouter-sor control-credential revoke <credential_id> --reason "…"`, para las que ya no hacen falta.
  - Si una CI de la empresa sigue publicando, la suya queda, a nombre de la empresa.
- [ ] **Una nota de traspaso en el repo** (por ejemplo, `acceptance/handover.md`), con:
  - el `metadata_ref` en producción;
  - los casos y su resultado;
  - los grupos y sus roles;
  - dónde se reportan los problemas;
  - la fecha de la revisión a los 30 días.
- [ ] **La revisión a los 30 días**, con la empresa: lo que quedó afuera de esta salida, en orden, para la próxima vuelta.
- [ ] Cerrar tu sesión: `nouter-sor logout` y `claude mcp logout sor-<empresa>-prod` ([cerrar](../SKILL.md#10-cerrar)).

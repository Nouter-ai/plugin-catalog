# Las demos: mostrar el SOR sin datos reales

Una **demo** es una empresa tuya, con su `prod` listo para publicar, que no es de un cliente y no le cuesta a nadie.
Sirve para que el equipo de ventas del partner muestre el SOR a un prospecto sin gastar una empresa real. Se crea, se
extiende, se borra o se deja vencer; y cuando el cliente dice que sí, se le **transfiere** y pasa a ser su empresa.

**Una demo solo lleva datos sintéticos.** No es una recomendación: la creación exige la atestación
`attest_synthetic_data`, y el servidor no crea la demo sin ella. Cargarle datos de una empresa real —de un prospecto, de
un cliente, de una prueba que mezcló lo real— rompe el contrato con el que nació, y el día que `with_data` deje de estar
diferido esos datos quedarían en la empresa del cliente.

## Crear

```sh
nouter-sor demo create <demo> --name "<nombre>" --attest-synthetic-data --reason "demo para el equipo de ventas"
```

- **`--attest-synthetic-data` es obligatorio** y va sin valor: atestigua que la demo solo tiene datos sintéticos. Sin
  él, la CLI sale `64` antes de llamar al servicio.
- **La demo es tuya**: la crea cualquier miembro del grupo de operadores de tu partner, sin delegación previa. Nace con
  su delegación de dueño, su `prod` en provisioning y el procedimiento de alta corriendo en el mismo pedido.
- **La región es la del partner**, igual que en el alta de una empresa: no se elige por demo.
- **Los topes son del partner**, con el default de la instalación: hasta **5 demos vivas** a la vez y el mismo cupo de
  altas por 24 h que una empresa real, porque cuestan lo mismo en infraestructura.
- **El slug ocupado** devuelve el mismo `slug_unavailable` que un alta, para que no se pueda sondear qué nombres existen.

## Vencimiento, extensión y borrado

**Una demo vence a los 60 días** (el TTL del partner o el default). El corte es exacto: la delegación de dueño vence con
la demo, así que desde ese instante el partner ya no entra, aunque el `prod` siga arriba y sin tráfico de nadie. La demo
aparece como `expired` en la lectura del operador.

**Se extiende solo en los últimos 14 días antes de vencer**, y cada extensión suma otros 60 días:

```sh
nouter-sor demo extend <demo> --reason "el cliente pidió dos semanas más"
```

El tope es de **2 extensiones**, así que una demo llega a 180 días como máximo. Pedirla fuera de la ventana da
`INVALID_ARGUMENT` con `details.reason: extend_window`; pasarse del tope, `BUDGET_EXCEEDED` con
`details.unit: demo_extensions`. La delegación de dueño se mueve con la demo al vencimiento nuevo.

Una vez vencida, el partner ya no puede extenderla; durante los **14 días de gracia** el operador sí puede hacerlo a
pedido del partner. Pasada la gracia, el reconciliador **borra la demo** (por default, a los 14 días del vencimiento).

**Se borra a mano** sin los 30 días de gracia de una empresa real —una demo declaró que no tiene datos que proteger— y
pide una elevación:

```sh
nouter-sor demo delete <demo> --reason "la demo ya no se usa"
```

Borra el `prod` y la empresa. Una demo transferida, una que no es tuya y una que no existe dan el mismo `NOT_FOUND`.

## Transferirla al cliente

La transferencia son **dos actos, cada uno de su dueño**. Primero el partner **ofrece** la demo al espacio de Nouter del
cliente:

```sh
nouter-sor demo transfer <demo> --space <32 hex del espacio> --mode model_only --reason "el cliente quiere verla con sus datos"
```

- **`--space`** es el id inmutable del espacio de Nouter del cliente, 32 hex.
- **`--mode`** es `model_only` (el default) o `with_data`. Con `model_only`, la empresa del cliente arranca con el `prod`
  rehecho vacío. **`with_data` está diferido**: hoy la oferta y la aceptación lo rechazan con `INVALID_ARGUMENT` y
  `details.reason: with_data_deferred`, hasta que la aceptación deje fuera a la gente del partner y proyecte el ambiente
  en el mismo acto. Ofrecé `model_only`.
- La oferta **vence a los 14 días**, nunca después de la demo, y hay una sola viva por demo: una oferta nueva reemplaza a
  la anterior. Se retira con:

```sh
nouter-sor demo withdraw <demo> --reason "el cliente quiere otro alcance"
```

Después, **el Owner del cliente la acepta desde Nouter**: el partner no la puede aceptar por él. El SOR confía en el
espacio y acepta a cualquier Owner, no solo al Primary. Al aceptar:

- la empresa pasa a ser del cliente, con su espacio y su tenant de Nouter; deja de vencer;
- la delegación de dueño del partner **termina** (`transferred`): desde ahí el partner entra solo con la delegación que el
  Owner le dé en Nouter, que es **otro acto** y puede ir en la misma pantalla pero no es la transferencia;
- **el directorio de la empresa se vacía** en la misma transacción, sin condición: salen **todas** las membresías de
  todas sus unidades (no solo las del grupo de operadores del partner, y aunque el partner esté suspendido). Una demo no
  debería tener gente del cliente, así que tampoco sobrevive la que hubiera entrado por el espacio; la gente del espacio
  entra después con `nouter-sync`. Los roles de las unidades quedan: sin membresía, la persona no los tiene, y la gente del
  cliente que comparta una unidad los conserva;
- la región de la demo tiene que ser la del cliente; si no coincide, `INVALID_ARGUMENT` con `details.reason:
  region_mismatch`. El `nouter_tenant` del cliente es obligatorio, y uno que ya tiene otra empresa viva es
  `DUPLICATE_SUSPECTED` sin escribir nada.

La transferencia termina en **la entrega de la demo**, no en la plataforma de la demo: con `model_only`, el `prod` nuevo
corre la plataforma que sirve el SOR y, como último paso, se promueve a la entrega que la demo corría, con la
verificación de siempre (el piso y la marca). Si la aceptación se corta, `nouter-sor environment resume <empresa> prod
--reason "…"` la termina; si esa promoción falla es **terminal** —no se re-registra— y se corrige con un `promote` normal
a la entrega que corresponda.

Lo que la aceptación puede contestar, con su `details.reason`: **`release_not_served`** si el `prod` nuevo no correría
la entrega de la demo (piso, marca de CI o el SHA de la plataforma que sirve el proceso; la oferta queda abierta, y el
partner recompone la entrega contra esa plataforma y la promueve); **`CONFLICT_IN_FLIGHT` con `prod_changed`** si la
demo cambió entre los chequeos y el candado —no escribió nada, se reintenta con la misma clave—; y, al reanudar,
**`transfer_promotion_blocked`** si la promoción pendiente no puede correr, con `blocked_reason`: el `prod` queda activo
en la plataforma servida y se corrige con un `promote` normal a la entrega que corresponda.

Mientras Nouter no llame a la aceptación como su servicio, el **operador** la corre como puente, con la evidencia del
pedido del cliente. Ese comando no es del delegado y no aparece en tu tabla.

## El prospecto no entra a la demo

La demo se muestra, no se comparte. La gente de una demo son **solo miembros del grupo de operadores de tu partner**: su
directorio no admite a nadie de afuera, ni Nouter lo empuja, ni un sitio, ni una invitación. Una demo no tiene login de
externos, ni credenciales de integración, ni credencial de control, ni sandboxes. El prospecto mira la demo por la
pantalla de tu gente; nunca recibe un usuario con el que entrar.

## Los conectores después de transferir

La aceptación **no toca los conectores**: el `prod` nuevo nace sin modos declarados, y encenderlos es un acto del cliente
o de su delegado, con las reglas de siempre.

Mientras no exista un catálogo real de conectores (C3360), una empresa **transferida y sin modos declarados corre todo en
`mock`**: su servicio lleva la marca `TENANT_TRANSFERRED`, y `connectorMode` resuelve `mock` para cualquier conector que
no tenga modo. No hace falta que el cliente declare nada al aceptar para no cargar datos reales por accidente. En cuanto
declara **un** modo, vuelve la regla normal: lo no declarado en `production` se resuelve como `live`. Las reglas de
siempre siguen: `live` solo en producción, y la demo nunca lo permite.

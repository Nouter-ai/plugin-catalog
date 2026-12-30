// La validación del `blueprint.json` de un blueprint suelto (`blueprints/<carpeta>`): las reglas son las del fork, el
// parser con el que se importan y se arman los blueprints (`cloudflare-os/packages/bundled-blueprints/src/manifest.ts`,
// `parseBundledBlueprintManifest`). El CI no deja entrar un manifiesto que el upstream después rechace; es el espejo de
// la validación que hace el plano de control al recibir un envío (`packages/yunta-control/src/directory/blueprint-manifest.ts`).

/** Los iconos que un blueprint puede declarar (`OUTPUT_ICONS` del fork). */
export const BLUEPRINT_OUTPUT_ICONS = ["fileText", "gridNine", "presentation", "appWindow", "flowArrow",
  "kanban", "chartBar", "table", "notebook", "listChecks"];

/** Las claves de la biblioteca que el fork reserva y no pueden ser un `blueprintId` (`isReservedBlueprintKey`). */
const RESERVADAS = new Set([".featured", ".adminConfig"]);

/** Las claves que el fork admite en un `blueprint.json`: las obligatorias, las opcionales de Yunta y `$comment`. */
const CONOCIDAS = new Set(["blueprintId", "title", "description", "output", "author", "revision", "created", "version",
  "lastUpdated", "bindings", "yuntaRequiresGatekeeper", "yuntaRequiresEnv", "$comment"]);

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const textoNoVacio = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const enteroPositivo = (v: unknown): boolean => typeof v === "number" && Number.isInteger(v) && v >= 1;
const fechaIso = (v: unknown): boolean => typeof v === "string" && Number.isFinite(Date.parse(v));

/** Los motivos por los que un `blueprint.json` ya parseado no pasa el parser del fork; vacío si es válido. */
export function blueprintManifestErrors(raw: unknown): string[] {
  const errores: string[] = [];
  const mal = (m: string): string[] => [m];
  if (!esObjeto(raw)) return mal("tiene que ser un objeto JSON");
  const desconocidas = Object.keys(raw).filter((k) => !CONOCIDAS.has(k));
  if (desconocidas.length > 0) return mal(`claves desconocidas: ${desconocidas.join(", ")}`);

  const { blueprintId, title, description, output, author, revision, yuntaRequiresGatekeeper, yuntaRequiresEnv,
    created, version, lastUpdated, bindings } = raw;
  if (typeof blueprintId !== "string" || !/^[a-zA-Z0-9._-]+$/.test(blueprintId)) {
    errores.push("blueprintId tiene que ser un texto de [a-zA-Z0-9._-]");
  } else if (RESERVADAS.has(blueprintId)) {
    errores.push(`blueprintId ${blueprintId} está reservado`);
  }
  if (!textoNoVacio(title)) errores.push("title tiene que ser un texto no vacío");
  if (!textoNoVacio(description)) errores.push("description tiene que ser un texto no vacío");
  if (!enteroPositivo(revision)) errores.push("revision tiene que ser un entero positivo");
  if (yuntaRequiresGatekeeper !== undefined && (typeof yuntaRequiresGatekeeper !== "string"
    || !/^[a-z][a-z0-9]*$/.test(yuntaRequiresGatekeeper))) {
    errores.push("yuntaRequiresGatekeeper tiene que ser el id de un gatekeeper en minúsculas [a-z0-9]");
  }
  if (yuntaRequiresEnv !== undefined
    && (typeof yuntaRequiresEnv !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(yuntaRequiresEnv))) {
    errores.push("yuntaRequiresEnv tiene que ser el nombre de una variable de entorno en mayúsculas [A-Z0-9_]");
  }
  if (!esObjeto(output)) {
    errores.push("falta output");
  } else {
    const { id, noun, plural, icon, ...resto } = output;
    const extras = Object.keys(resto);
    if (extras.length > 0) errores.push(`claves desconocidas en output: ${extras.join(", ")}`);
    if (!textoNoVacio(id)) errores.push("output.id tiene que ser un texto no vacío");
    if (!textoNoVacio(noun)) errores.push("output.noun tiene que ser un texto no vacío");
    if (!textoNoVacio(plural)) errores.push("output.plural tiene que ser un texto no vacío");
    if (typeof icon !== "string" || !(BLUEPRINT_OUTPUT_ICONS as readonly string[]).includes(icon)) {
      errores.push(`output.icon tiene que ser uno de: ${BLUEPRINT_OUTPUT_ICONS.join(", ")}`);
    }
  }
  if (!esObjeto(author)) {
    errores.push("falta author");
  } else {
    const { type, name, id, ...resto } = author;
    const extras = Object.keys(resto);
    if (extras.length > 0) errores.push(`claves desconocidas en author: ${extras.join(", ")}`);
    if (type !== undefined && type !== "user") errores.push('author.type tiene que ser "user"');
    if (!textoNoVacio(name)) errores.push("author.name tiene que ser un texto no vacío");
    if (!textoNoVacio(id)) errores.push("author.id tiene que ser un texto no vacío");
  }
  if (!enteroPositivo(version)) errores.push("version tiene que ser un entero positivo");
  if (!fechaIso(created)) errores.push("created tiene que ser una fecha ISO");
  if (!fechaIso(lastUpdated)) errores.push("lastUpdated tiene que ser una fecha ISO");
  if (!esObjeto(bindings)) errores.push("bindings tiene que ser un objeto");
  return errores;
}

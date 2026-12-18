// La medición de las URLs MCP que trae el seed (docs/nouter/producto/conectores/nouter-directory.md, «Las URLs de los
// `.mcp.json` sembrados», y SMP1 a SMP7 de nouter-directory-decisiones.md, en Nouter-ai/nouter): un `initialize` de MCP sin
// credenciales a cada URL nueva o cambiada de un `.mcp.json`, como la medición a mano del 2026-11-28.
//
// Lo que devuelve el servidor es contenido externo: al informe va solo lo que elige este módulo (el status, el nombre y la
// versión de `serverInfo` y el host del servidor de autorización), recortado a una lista blanca de caracteres y dentro de
// `code`. Nunca el texto de un error, un link ni HTML del servidor. Solo `https:` a `*.mcp.claude.com` (el runner del job es
// nuestro y no tiene que pegarle a lo que diga un `.mcp.json`), sin seguir redirecciones, sin cabeceras más allá de las dos
// del protocolo, 10 s por URL y 60 s en total. Una medición nunca tira: informa.

export type Medicion =
  | { estado: "medida"; status: number; nombre?: string; version?: string; autoriza?: string }
  | { estado: "sin medir"; motivo: string }
  | { estado: "no se pudo medir"; motivo: "timeout" | "red" | "respuesta inválida" };

export interface ProbeOptions {
  fetch?: typeof globalThis.fetch;
  /** El reloj, en ms (para el tope total). */
  ahora?: () => number;
  /** El plazo de cada URL, con sus pedidos de metadata (SMP4). */
  porUrl?: number;
  /** El tope de toda la medición (SMP4). */
  tope?: number;
}

export const POR_URL = 10_000;
export const TOPE = 60_000;
const SUFIJO = ".mcp.claude.com";
// Lo que se lee de una respuesta: un `initialize` entra de sobra; el resto no se lee (un SSE puede no cerrar nunca).
const MAX_CUERPO = 64 * 1024;
const MAX_TEXTO = 64;

/** Por qué una URL no se mide, o null si se mide (SMP1). */
export function motivoSinMedir(url: string): string | null {
  if (!url) return "sin URL";
  let u: URL;
  try { u = new URL(url); } catch { return "URL inválida"; }
  if (u.protocol !== "https:") return "no es https";
  if (u.username || u.password || u.port) return "URL con credenciales o puerto";
  if (!u.hostname.endsWith(SUFIJO) || u.hostname.length <= SUFIJO.length) return "fuera de `*.mcp.claude.com`";
  return null;
}

/** Un texto del servidor, reducido a `[A-Za-z0-9._ -]` y recortado; «—» si no queda nada (SMP5). */
export function limpio(v: unknown): string {
  if (typeof v !== "string") return "—";
  const s = v.replace(/[^A-Za-z0-9._ -]/g, "").replace(/ +/g, " ").trim().slice(0, MAX_TEXTO).trim();
  return s || "—";
}

/** El host de una URL del servidor, pasado por `new URL` y reducido a `[a-z0-9.-]`; «—» si no es http(s) (SMP5). */
export function hostLimpio(v: unknown): string {
  if (typeof v !== "string") return "—";
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "—";
    return u.hostname.toLowerCase().replace(/[^a-z0-9.-]/g, "").slice(0, MAX_TEXTO) || "—";
  } catch { return "—"; }
}

/** Una URL del `.mcp.json` (dato del upstream) para el informe: solo caracteres de URL, sin espacios, backticks ni `<>`,
 * recortada y dentro de `code`; «sin URL» si queda vacía. */
export function urlMostrable(v: string): string {
  const s = v.replace(/[^A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]/g, "").slice(0, 200);
  return s ? `\`${s}\`` : "sin URL";
}

/** La medición como texto del informe: cada valor del servidor, dentro de `code` (SMP5). */
export function lineaMedicion(m: Medicion): string {
  if (m.estado === "sin medir") return `sin medir: ${m.motivo}`;
  if (m.estado === "no se pudo medir") return `no se pudo medir: \`${m.motivo}\``;
  const partes = [`medida: \`${Math.trunc(m.status)}\``];
  if (m.nombre || m.version) partes.push([m.nombre, m.version].filter(Boolean).map((v) => `\`${limpio(v)}\``).join(" "));
  if (m.autoriza) partes.push(`autoriza \`${limpio(m.autoriza)}\``);
  return partes.join(" · ");
}

// Lee como mucho MAX_CUERPO bytes; en un SSE corta en el primer evento con `data:` completo.
async function leerCuerpo(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let texto = "";
  try {
    while (texto.length < MAX_CUERPO) {
      const { done, value } = await reader.read();
      if (done) break;
      texto += dec.decode(value, { stream: true });
      if (/^data:.*\r?\n\r?\n/m.test(texto)) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return texto.slice(0, MAX_CUERPO);
}

function jsonRpc(texto: string, tipo: string): unknown {
  if (tipo.includes("text/event-stream")) {
    const data = texto.split(/\r?\n/).find((l) => l.startsWith("data:"));
    if (!data) throw new Error("sin data");
    return JSON.parse(data.slice(5).trim());
  }
  return JSON.parse(texto);
}

const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "nouter-seed-probe", version: "1.0.0" } },
});

// Con 401, el host del servidor de autorización sale de rutas fijas del mismo origen (SMP2): el `resource_metadata` del
// `WWW-Authenticate` no se sigue, porque puede apuntar a otro host.
async function hostDeAutorizacion(origen: string, fetch: typeof globalThis.fetch, signal: AbortSignal): Promise<string | undefined> {
  const pedir = async (ruta: string): Promise<Record<string, unknown> | undefined> => {
    const res = await fetch(`${origen}${ruta}`, { method: "GET", headers: { Accept: "application/json" }, redirect: "manual", credentials: "omit", signal });
    if (res.status !== 200) { await res.body?.cancel().catch(() => {}); return undefined; }
    try {
      const j = JSON.parse(await leerCuerpo(res)) as unknown;
      return j && typeof j === "object" ? (j as Record<string, unknown>) : undefined;
    } catch { return undefined; }
  };
  // Primero, dónde se loguea la persona: el `authorization_endpoint` de la metadata del servidor de autorización del mismo
  // origen (el de microsoft365.mcp.claude.com es un proxy cuyo `issuer` es él mismo y cuyo login es de Microsoft).
  const as = await pedir("/.well-known/oauth-authorization-server");
  for (const campo of [as?.authorization_endpoint, as?.issuer]) {
    const h = hostLimpio(campo);
    if (h !== "—") return h;
  }
  const recurso = await pedir("/.well-known/oauth-protected-resource");
  const servidores = recurso?.authorization_servers;
  const h = Array.isArray(servidores) ? hostLimpio(servidores[0]) : "—";
  return h !== "—" ? h : undefined;
}

async function medirUna(url: string, fetch: typeof globalThis.fetch, porUrl: number): Promise<Medicion> {
  const signal = AbortSignal.timeout(porUrl);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: INITIALIZE, redirect: "manual", credentials: "omit", signal,
    });
    const status = res.status;
    // Un 3xx se informa solo con su status: el `Location` lo elige el servidor y no va al informe (SMP3).
    if (status === 401) {
      await res.body?.cancel().catch(() => {});
      const autoriza = await hostDeAutorizacion(new URL(url).origin, fetch, signal).catch(() => undefined);
      return { estado: "medida", status, ...(autoriza ? { autoriza } : {}) };
    }
    if (status < 200 || status >= 300) {
      await res.body?.cancel().catch(() => {});
      return { estado: "medida", status };
    }
    let cuerpo: unknown;
    try { cuerpo = jsonRpc(await leerCuerpo(res), res.headers.get("content-type") ?? ""); }
    catch (e) {
      if (signal.aborted) throw e;
      return { estado: "no se pudo medir", motivo: "respuesta inválida" };
    }
    const info = (cuerpo as { result?: { serverInfo?: { name?: unknown; version?: unknown } } } | null)?.result?.serverInfo;
    const nombre = info ? limpio(info.name) : "—";
    const version = info ? limpio(info.version) : "—";
    return { estado: "medida", status, ...(nombre !== "—" ? { nombre } : {}), ...(version !== "—" ? { version } : {}) };
  } catch {
    return { estado: "no se pudo medir", motivo: signal.aborted ? "timeout" : "red" };
  }
}

/** Mide cada URL de a una, con el plazo por URL y el tope total (SMP4). Nunca tira. */
export async function probeMcp(urls: string[], o: ProbeOptions = {}): Promise<Map<string, Medicion>> {
  const fetch = o.fetch ?? globalThis.fetch;
  // Un reloj monótono: un ajuste del reloj del runner no estira el tope.
  const ahora = o.ahora ?? (() => performance.now());
  const porUrl = o.porUrl ?? POR_URL;
  const tope = o.tope ?? TOPE;
  const inicio = ahora();
  const salida = new Map<string, Medicion>();
  for (const url of urls) {
    if (salida.has(url)) continue;
    const motivo = motivoSinMedir(url);
    if (motivo) { salida.set(url, { estado: "sin medir", motivo }); continue; }
    if (ahora() - inicio > tope - porUrl) { salida.set(url, { estado: "sin medir", motivo: `tope de ${Math.round(tope / 1000)} s` }); continue; }
    salida.set(url, await medirUna(url, fetch, porUrl));
  }
  return salida;
}

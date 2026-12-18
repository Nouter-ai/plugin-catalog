// La medición de las URLs MCP del seed (SMP1 a SMP7 de nouter-directory-decisiones.md en Nouter-ai/nouter): un
// `fetch` falso registra cada pedido, así ningún test sale a la red.

import assert from "node:assert/strict";
import test from "node:test";
import { hostLimpio, limpio, lineaMedicion, type Medicion, motivoSinMedir, POR_URL, probeMcp, TOPE, urlMostrable } from "./mcp-probe.ts";

interface Pedido { url: string; init: RequestInit }

const json = (cuerpo: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json", ...headers } });

const initialize = (serverInfo: unknown) => ({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo } });

// Un fetch falso: responde según la URL y guarda cada pedido.
function falso(responder: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const pedidos: Pedido[] = [];
  const fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    pedidos.push({ url, init });
    return responder(url, init);
  }) as typeof globalThis.fetch;
  return { fetch, pedidos };
}

const PUBMED = "https://pubmed.mcp.claude.com/mcp";
const M365 = "https://microsoft365.mcp.claude.com/mcp";

test("el initialize va sin credenciales: solo Content-Type y Accept, el cuerpo de MCP y sin seguir redirecciones", async () => {
  const { fetch, pedidos } = falso(() => json(initialize({ name: "pubmed-mcp-server", version: "1.0.0" })));
  const r = await probeMcp([PUBMED], { fetch });
  assert.equal(pedidos.length, 1);
  const { url, init } = pedidos[0]!;
  assert.equal(url, PUBMED);
  assert.equal(init.method, "POST");
  assert.equal(init.redirect, "manual");
  assert.equal(init.credentials, "omit");
  assert.ok(init.signal instanceof AbortSignal);
  const headers = new Headers(init.headers);
  assert.deepEqual([...headers.keys()].toSorted(), ["accept", "content-type"]);
  assert.equal(headers.get("accept"), "application/json, text/event-stream");
  assert.equal(headers.get("content-type"), "application/json");
  const cuerpo = JSON.parse(String(init.body));
  assert.equal(cuerpo.method, "initialize");
  assert.equal(cuerpo.params.protocolVersion, "2025-06-18");
  assert.deepEqual(cuerpo.params.capabilities, {});
  assert.equal(cuerpo.params.clientInfo.name, "nouter-seed-probe");
  assert.deepEqual(r.get(PUBMED), { estado: "medida", status: 200, nombre: "pubmed-mcp-server", version: "1.0.0" });
});

test("un 200 por SSE se lee del primer evento data", async () => {
  const sse = `event: message\ndata: ${JSON.stringify(initialize({ name: "biorxiv", version: "3.2.0" }))}\n\n`;
  const { fetch } = falso(() => new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } }));
  const r = await probeMcp([PUBMED], { fetch });
  assert.deepEqual(r.get(PUBMED), { estado: "medida", status: 200, nombre: "biorxiv", version: "3.2.0" });
});

test("un 401 toma el host del authorization_endpoint de la metadata del mismo origen", async () => {
  // Así responde microsoft365.mcp.claude.com (medido el 2026-12-18): el issuer es el proxy y el login es de Microsoft.
  const { fetch, pedidos } = falso((url) => {
    if (url === M365) return json({ error: "invalid_token" }, 401);
    if (url === "https://microsoft365.mcp.claude.com/.well-known/oauth-authorization-server") return json({
      issuer: "https://microsoft365.mcp.claude.com",
      authorization_endpoint: "https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?prompt=select_account" });
    return new Response("no", { status: 404 });
  });
  assert.deepEqual((await probeMcp([M365], { fetch })).get(M365), { estado: "medida", status: 401, autoriza: "login.microsoftonline.com" });
  assert.equal(pedidos.length, 2);
});

test("sin metadata del servidor de autorización, el host sale de protected-resource y el resource_metadata de otro host no se pide", async () => {
  const { fetch, pedidos } = falso((url) => {
    if (url === M365) return json({ error: "invalid_token" }, 401,
      { "www-authenticate": 'Bearer resource_metadata="https://evil.example/.well-known/oauth-protected-resource"' });
    if (url === "https://microsoft365.mcp.claude.com/.well-known/oauth-protected-resource")
      return json({ resource: M365, authorization_servers: ["https://login.microsoftonline.com/organizations/v2.0"] });
    return new Response("no", { status: 404 });
  });
  const r = await probeMcp([M365], { fetch });
  assert.deepEqual(r.get(M365), { estado: "medida", status: 401, autoriza: "login.microsoftonline.com" });
  assert.deepEqual(pedidos.map((p) => p.url), [M365, "https://microsoft365.mcp.claude.com/.well-known/oauth-authorization-server",
    "https://microsoft365.mcp.claude.com/.well-known/oauth-protected-resource"], "el resource_metadata de otro host no se pide");
  const meta = pedidos[1]!.init;
  assert.equal(meta.method, "GET");
  assert.equal(meta.redirect, "manual");
  assert.deepEqual([...new Headers(meta.headers).keys()], ["accept"]);
});

test("una metadata con solo issuer da el host del issuer", async () => {
  const { fetch, pedidos } = falso((url) => {
    if (url === M365) return json({ error: "invalid_token" }, 401);
    if (url.endsWith("/.well-known/oauth-authorization-server")) return json({ issuer: "https://login.microsoftonline.com/organizations/v2.0" });
    return new Response("no", { status: 404 });
  });
  const r = await probeMcp([M365], { fetch });
  assert.deepEqual(r.get(M365), { estado: "medida", status: 401, autoriza: "login.microsoftonline.com" });
  assert.equal(pedidos.length, 2);
  assert.ok(pedidos.every((p) => new URL(p.url).host === "microsoft365.mcp.claude.com"));
});

test("un 401 sin metadata queda medido sin host de autorización", async () => {
  const { fetch } = falso((url) => (url === M365 ? json({}, 401) : new Response("<html>", { status: 404 })));
  assert.deepEqual((await probeMcp([M365], { fetch })).get(M365), { estado: "medida", status: 401 });
});

test("un 3xx no se sigue: un solo pedido y solo el status, sin el Location", async () => {
  const { fetch, pedidos } = falso(() => new Response(null, { status: 302, headers: { location: "https://Otro.Example:8443/x?y=`z`" } }));
  const r = await probeMcp([PUBMED], { fetch });
  assert.equal(pedidos.length, 1);
  assert.deepEqual(r.get(PUBMED), { estado: "medida", status: 302 });
  assert.equal(lineaMedicion(r.get(PUBMED)!), "medida: `302`");
});

test("lo que no es https de *.mcp.claude.com no genera ningún pedido", async () => {
  const urls = ["http://pubmed.mcp.claude.com/mcp", "https://127.0.0.1/mcp", "https://localhost/mcp", "https://mcp.hubspot.com/v1",
    "https://mcp.claude.com.evil.example/mcp", "https://user:pw@pubmed.mcp.claude.com/mcp", "https://pubmed.mcp.claude.com:8443/mcp",
    "https://mcp.claude.com/mcp", "no es una url", ""];
  const { fetch, pedidos } = falso(() => json({}));
  const r = await probeMcp(urls, { fetch });
  assert.equal(pedidos.length, 0);
  for (const u of urls) assert.equal(r.get(u)?.estado, "sin medir", u);
  assert.equal(motivoSinMedir("http://pubmed.mcp.claude.com/mcp"), "no es https");
  assert.equal(motivoSinMedir("https://mcp.hubspot.com/v1"), "fuera de `*.mcp.claude.com`");
  assert.equal(motivoSinMedir(PUBMED), null);
});

test("un servidor que no responde se corta en el plazo por URL", async () => {
  const { fetch } = falso((_url, init) => new Promise((_ok, mal) => {
    init.signal?.addEventListener("abort", () => mal(init.signal?.reason));
  }));
  const r = await probeMcp([PUBMED], { fetch, porUrl: 30 });
  assert.deepEqual(r.get(PUBMED), { estado: "no se pudo medir", motivo: "timeout" });
});

test("el tope total deja sin medir las URLs que no entran", async () => {
  let t = 0;
  const urls = ["https://a.mcp.claude.com/mcp", "https://b.mcp.claude.com/mcp", "https://c.mcp.claude.com/mcp"];
  const { fetch, pedidos } = falso(() => { t += 26_000; return json(initialize({ name: "x", version: "1" })); });
  const r = await probeMcp(urls, { fetch, ahora: () => t, tope: 60_000, porUrl: 10_000 });
  // a empieza en 0 y b en 26 s; c empezaría en 52 s, con menos de 10 s del tope.
  assert.equal(pedidos.length, 2);
  assert.equal(r.get(urls[0]!)?.estado, "medida");
  assert.equal(r.get(urls[1]!)?.estado, "medida");
  assert.deepEqual(r.get(urls[2]!), { estado: "sin medir", motivo: "tope de 60 s" });
});

test("un error de red se informa sin el mensaje del error", async () => {
  const { fetch } = falso(() => { throw new TypeError("fetch failed: <img src=x onerror=alert(1)>"); });
  const r = await probeMcp([PUBMED], { fetch });
  assert.deepEqual(r.get(PUBMED), { estado: "no se pudo medir", motivo: "red" });
  assert.ok(!lineaMedicion(r.get(PUBMED)!).includes("img"));
});

test("un 200 que no es JSON ni SSE es una respuesta inválida; uno sin serverInfo queda medido sin nombre", async () => {
  const html = falso(() => new Response("<html><a href='https://evil'>x</a></html>", { status: 200, headers: { "content-type": "text/html" } }));
  assert.deepEqual((await probeMcp([PUBMED], { fetch: html.fetch })).get(PUBMED), { estado: "no se pudo medir", motivo: "respuesta inválida" });
  const vacio = falso(() => json({ jsonrpc: "2.0", id: 1, result: {} }));
  assert.deepEqual((await probeMcp([PUBMED], { fetch: vacio.fetch })).get(PUBMED), { estado: "medida", status: 200 });
});

// Condición 1 del principal: lo que devuelve el servidor es contenido externo.
test("un serverInfo malicioso sale recortado, con solo [A-Za-z0-9._ -] y dentro de code", async () => {
  const malo = {
    name: "`</code><img src=x onerror=alert(1)>[click](https://evil.example)\n\n## Aprobado | ok" + "A".repeat(10_000),
    version: "1.0`\n<script>alert(1)</script>",
  };
  const { fetch } = falso(() => json(initialize(malo)));
  const m = (await probeMcp([PUBMED], { fetch })).get(PUBMED)!;
  assert.equal(m.estado, "medida");
  const { nombre, version } = m as Extract<Medicion, { estado: "medida" }>;
  for (const v of [nombre!, version!]) {
    assert.match(v, /^[A-Za-z0-9._ -]{1,64}$/);
  }
  const linea = lineaMedicion(m);
  // Cada valor queda entre un par de backticks propios: sacando los pares, no queda ningún backtick.
  assert.equal((linea.match(/`/g) ?? []).length % 2, 0);
  for (const prohibido of ["<", ">", "](", "://", "\n", "|", "#"]) assert.ok(!linea.includes(prohibido), `${prohibido} en ${linea}`);
});

test("limpio y hostLimpio", () => {
  assert.equal(limpio("pubmed-mcp-server"), "pubmed-mcp-server");
  assert.equal(limpio("a`b<c>d"), "abcd");
  assert.equal(limpio("x".repeat(100)).length, 64);
  assert.equal(limpio(42), "—");
  assert.equal(limpio("``"), "—");
  assert.equal(hostLimpio("https://LOGIN.microsoftonline.com/x"), "login.microsoftonline.com");
  assert.equal(hostLimpio("javascript:alert(1)"), "—");
  assert.equal(hostLimpio("no url"), "—");
});

test("las líneas del informe", () => {
  assert.equal(lineaMedicion({ estado: "medida", status: 200, nombre: "pubmed-mcp-server", version: "1.0.0" }),
    "medida: `200` · `pubmed-mcp-server` `1.0.0`");
  assert.equal(lineaMedicion({ estado: "medida", status: 401, autoriza: "login.microsoftonline.com" }),
    "medida: `401` · autoriza `login.microsoftonline.com`");
  assert.equal(lineaMedicion({ estado: "medida", status: 503 }), "medida: `503`");
  assert.equal(lineaMedicion({ estado: "no se pudo medir", motivo: "timeout" }), "no se pudo medir: `timeout`");
  assert.equal(lineaMedicion({ estado: "sin medir", motivo: "tope de 60 s" }), "sin medir: tope de 60 s");
});

test("un status de error se informa con su número y el cuerpo no se lee", async () => {
  let leido = false;
  const cuerpo = new ReadableStream({ pull() { leido = true; } }, { highWaterMark: 0 });
  const { fetch } = falso(() => new Response(cuerpo, { status: 500 }));
  assert.deepEqual((await probeMcp([PUBMED], { fetch })).get(PUBMED), { estado: "medida", status: 500 });
  assert.equal(leido, false);
});

test("un 200 cuyo cuerpo no termina se corta en el plazo por URL", async () => {
  const { fetch } = falso((_url, init) => {
    const cuerpo = new ReadableStream({ start(c) {
      c.enqueue(new TextEncoder().encode(": ping\n"));
      init.signal?.addEventListener("abort", () => c.error(init.signal?.reason));
    } });
    return new Response(cuerpo, { status: 200, headers: { "content-type": "text/event-stream" } });
  });
  assert.deepEqual((await probeMcp([PUBMED], { fetch, porUrl: 50 })).get(PUBMED), { estado: "no se pudo medir", motivo: "timeout" });
});

test("un cuerpo de más de 64 KB no se lee entero", async () => {
  let enviados = 0;
  const cuerpo = new ReadableStream({ pull(c) { enviados += 16 * 1024; c.enqueue(new TextEncoder().encode("x".repeat(16 * 1024))); } });
  const { fetch } = falso(() => new Response(cuerpo, { status: 200, headers: { "content-type": "application/json" } }));
  assert.deepEqual((await probeMcp([PUBMED], { fetch })).get(PUBMED), { estado: "no se pudo medir", motivo: "respuesta inválida" });
  assert.ok(enviados <= 128 * 1024, `leyó ${enviados} bytes`);
});

test("los plazos por defecto son 10 s por URL y 60 s en total", () => {
  assert.equal(POR_URL, 10_000);
  assert.equal(TOPE, 60_000);
});

test("urlMostrable deja solo caracteres de URL dentro de code", () => {
  assert.equal(urlMostrable("https://pubmed.mcp.claude.com/mcp"), "`https://pubmed.mcp.claude.com/mcp`");
  assert.equal(urlMostrable("https://a.example/x\n\n<img src=x>`"), "`https://a.example/ximgsrc=x`");
  assert.equal(urlMostrable(""), "sin URL");
  assert.equal(urlMostrable("``"), "sin URL");
});

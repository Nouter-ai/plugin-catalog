// El job del seed del Directory (nouter-directory.md, «La siembra»): compara los dos upstream de Anthropic en los pines del
// lock, importa lo que cambió con el mismo importador del seed, deja el informe que va al PR y mueve el lock solo si los
// bytes copiados cambiaron. Nunca mergea ni publica: el PR lo revisa y lo mergea una persona.
//
// Uso: node scripts/sync-anthropic.ts --clones <dir> [--informe <archivo>]
//   <dir> guarda los dos clones (`kwp` y `skills`); el script los clona y los deja en el pin nuevo. Sale 0 si hay algo para
//   un PR o nada que hacer, 1 si frena cerrado (un item que se fue del upstream, una licencia distinta, un pin que no existe).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type AnthropicLock, EXCLUDED, type Excluded, importAnthropic, KWP_REPO, leerLock, LOCK_FILE, PLUGINS, type PluginRow,
  SKILLS, type SkillRow, SKILLS_REPO, type VersionBump } from "./import-anthropic.ts";
import { licenseOf } from "./marketplace.ts";
import { limpio, lineaMedicion, probeMcp, urlMostrable } from "./mcp-probe.ts";

const ROOT = resolve(fileURLToPath(import.meta.url), "../..");

export interface SyncOptions {
  clones: string;
  informe?: string;
  out?: string;
  lock?: string;
  tables?: { plugins: PluginRow[]; skills: SkillRow[] };
  excluded?: Excluded[];
  clonar?: (repo: string, destino: string, pin: string) => Promise<void>;
  head?: (dir: string) => Promise<string>;
  /** El fetch de la medición de las URLs MCP (los tests inyectan uno falso). */
  fetch?: typeof globalThis.fetch;
}

// El clon de los upstream: uno nuevo queda en el tip; uno que ya existe se trae el tip de la rama por defecto (si no, su
// HEAD se queda en el día que se clonó y el job nunca ve los commits nuevos). Después se comprueba el pin del lock, que
// tiene que seguir existiendo en el upstream (un force-push lo borra), antes de importar nada.
export async function actualizarClon(url: string, destino: string, pin: string): Promise<void> {
  if (!existsSync(join(destino, ".git"))) {
    execFileSync("git", ["clone", "--quiet", "--depth", "1", url, destino], { stdio: "inherit" });
  } else {
    execFileSync("git", ["-C", destino, "fetch", "--quiet", "--depth", "1", "origin", "HEAD"], { stdio: "inherit" });
    execFileSync("git", ["-C", destino, "reset", "--quiet", "--hard", "FETCH_HEAD"], { stdio: "inherit" });
  }
  execFileSync("git", ["-C", destino, "fetch", "--quiet", "--depth", "1", "origin", pin], { stdio: "inherit" });
}

const clonarGit = (repo: string, destino: string, pin: string): Promise<void> =>
  actualizarClon(`https://github.com/${repo}.git`, destino, pin);

const headGit = async (dir: string): Promise<string> =>
  execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

const leer = (file: string) => readFile(file, "utf8").catch(() => "");

// La huella de una carpeta copiada: si cambió, los bytes que vería el tenant cambiaron.
async function huella(dir: string): Promise<string> {
  if (!existsSync(dir)) return "";
  const h = createHash("sha256");
  const walk = async (rel: string): Promise<void> => {
    for (const e of (await readdir(join(dir, rel), { withFileTypes: true })).toSorted((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(r);
      else h.update(`${r}\0`).update(await readFile(join(dir, r))).update("\0");
    }
  };
  await walk("");
  return h.digest("hex");
}

// Los servidores mcp de un plugin: nombre → URL (o "" si la completa el tenant).
async function servidores(dir: string): Promise<Record<string, string>> {
  const raw = await leer(join(dir, ".mcp.json"));
  if (!raw) return {};
  try {
    const j = JSON.parse(raw) as { mcpServers?: Record<string, { url?: string }> & Record<string, unknown> };
    const servers = (j.mcpServers ?? j) as Record<string, { url?: string }>;
    return Object.fromEntries(Object.entries(servers).map(([k, v]) => [k, typeof v?.url === "string" ? v.url : ""]));
  } catch { return {}; }
}

const licenciaDe = async (file: string): Promise<string> =>
  existsSync(file) ? licenseOf(await readFile(file, "utf8")) ?? "sin licencia" : "sin licencia";

// Lo que apareció en el upstream y no está decidido: se informa, no entra (la curaduría es de una persona). Lo partner-built
// y lo de fuente externa no se informan: la tabla del documento ya los excluye.
async function loNuevo(fx: { kwp: string; skills: string }, tables: { plugins: PluginRow[]; skills: SkillRow[] }, excluded: Excluded[]) {
  const salida = { plugins: [] as string[], skills: [] as string[] };
  const raiz = await licenciaDe(join(fx.kwp, "LICENSE"));
  const origin = JSON.parse(await leer(join(fx.kwp, ".claude-plugin/marketplace.json")) || "{}") as { plugins?: { name?: string; source?: unknown }[] };
  const conocidos = new Set([...tables.plugins.map((p) => p.name), ...excluded.filter((x) => x.type === "plugin").map((x) => x.name)]);
  for (const p of origin.plugins ?? []) {
    if (typeof p.source !== "string" || !p.source.startsWith("./") || p.source.startsWith("./partner-built/")) continue;
    if (typeof p.name !== "string" || conocidos.has(p.name)) continue;
    salida.plugins.push(`${p.name} (${existsSync(join(fx.kwp, p.name, "LICENSE")) ? await licenciaDe(join(fx.kwp, p.name, "LICENSE")) : raiz})`);
  }
  const conocidas = new Set([...tables.skills.map((s) => s.name), ...excluded.filter((x) => x.type === "skill").map((x) => x.name)]);
  for (const e of await readdir(join(fx.skills, "skills"), { withFileTypes: true }).catch(() => [])) {
    if (!e.isDirectory() || conocidas.has(e.name)) continue;
    salida.skills.push(`${e.name} (${await licenciaDe(join(fx.skills, "skills", e.name, "LICENSE.txt"))})`);
  }
  return salida;
}

// Antes de copiar nada: cada fila de las tablas tiene que seguir en el upstream y con su licencia.
async function preflight(fx: { kwp: string; skills: string }, tables: { plugins: PluginRow[]; skills: SkillRow[] }): Promise<string[]> {
  const problemas: string[] = [];
  for (const row of tables.plugins) {
    const from = join(fx.kwp, row.name);
    if (!existsSync(join(from, ".claude-plugin/plugin.json"))) {
      problemas.push(`${KWP_REPO}: no hay un plugin ${row.name} (falta ${row.name}/.claude-plugin/plugin.json). Si se fue del upstream, lo decide una persona: sale de la tabla o vuelve a entrar.`);
      continue;
    }
    // La licencia efectiva es la que trae el plugin o, si no trae, la del root (lo mismo que copia el importador).
    const propia = (await readdir(from).catch(() => [] as string[])).find((f) => /^LICENSE/i.test(f));
    const lic = licenseOf(await readFile(propia ? join(from, propia) : join(fx.kwp, "LICENSE"), "utf8").catch(() => ""));
    if (lic !== "Apache-2.0") {
      problemas.push(`${KWP_REPO}: el plugin ${row.name} ya no trae Apache-2.0 (${lic ?? "sin licencia"}): no se copia nada con otra licencia sin que una persona lo decida.`);
    }
  }
  for (const row of tables.skills) {
    const from = join(fx.skills, "skills", row.name);
    if (!existsSync(join(from, "SKILL.md"))) {
      problemas.push(`${SKILLS_REPO}: no hay una skill ${row.name} (falta skills/${row.name}/SKILL.md). Si se fue del upstream, lo decide una persona.`);
      continue;
    }
    const lic = existsSync(join(from, "LICENSE.txt")) ? licenseOf(await readFile(join(from, "LICENSE.txt"), "utf8")) : null;
    if (lic !== row.license) {
      problemas.push(`${SKILLS_REPO}: la skill ${row.name} ya no trae ${row.license} (${lic ?? "sin LICENSE.txt"}): no se copia nada con otra licencia sin que una persona lo decida.`);
    }
  }
  return problemas;
}

export async function syncAnthropic(o: SyncOptions): Promise<number> {
  const out = o.out ?? ROOT;
  const lockFile = o.lock ?? LOCK_FILE;
  const tables = o.tables ?? { plugins: PLUGINS, skills: SKILLS };
  const excluded = o.excluded ?? EXCLUDED;
  const clonar = o.clonar ?? clonarGit;
  const head = o.head ?? headGit;
  const fx = { kwp: join(o.clones, "kwp"), skills: join(o.clones, "skills") };
  const lineas: string[] = ["# El seed del Directory de Anthropic", ""];
  const informe = async (codigo: number): Promise<number> => {
    const texto = `${lineas.join("\n")}\n`;
    if (o.informe) await writeFile(o.informe, texto);
    console.log(texto);
    return codigo;
  };

  try {
    const lock: AnthropicLock = await leerLock(lockFile);
    await clonar(KWP_REPO, fx.kwp, lock.kwp);
    await clonar(SKILLS_REPO, fx.skills, lock.skills);
    const nuevo: AnthropicLock = { kwp: await head(fx.kwp), skills: await head(fx.skills) };

    lineas.push(`- knowledge-work-plugins: ${lock.kwp} → ${nuevo.kwp}`, `- skills: ${lock.skills} → ${nuevo.skills}`, "");

    // Sin pines nuevos no hay nada que hacer, y el corte va antes de importar: «sin cambios» no toca el árbol ni aunque el
    // seed commiteado no coincida con lo que daría el importador (eso lo arregla una persona, no un job que dice no escribir).
    if (nuevo.kwp === lock.kwp && nuevo.skills === lock.skills) {
      lineas.push("## Lo que hizo el job", "", "Sin cambios: los dos upstream están en los pines del lock y no toca el árbol ni el lock.");
      return informe(0);
    }

    const problemas = await preflight(fx, tables);
    if (problemas.length) {
      lineas.push("El job no pudo traer el seed:", "", ...problemas.map((p) => `- ${p}`), "");
      lineas.push("No escribió nada: el lock y el árbol quedan como están.");
      return informe(1);
    }

    // La foto de antes: lo que el tenant ve hoy en el catálogo.
    const carpetas = async () => new Map<string, string>([
      ...await Promise.all(tables.plugins.map(async (r) => [`plugins/${r.name}`, await huella(join(out, "plugins", r.name))] as const)),
      ...await Promise.all(tables.skills.map(async (r) => [`skills/${r.name}`, await huella(join(out, "skills", r.name))] as const)),
    ]);
    const antes = await carpetas();
    const mcpAntes = new Map(await Promise.all(tables.plugins.map(async (r) => [r.name, await servidores(join(out, "plugins", r.name))] as const)));
    const mapaAntes = await leer(join(out, ".claude-plugin/marketplace.json"));
    const itemsAntes = await leer(join(out, ".nouter/directory.json"));

    // Las versiones anteriores salen del marketplace que el importador abre; acá se recogen los bumps que escribió para
    // que el informe diga si el salto lo pidió el upstream o nuestro contenido.
    const bumps: VersionBump[] = [];
    const importados = await importAnthropic({ kwp: fx.kwp, skills: fx.skills, out, commits: nuevo, tables, excluded, bumps });

    const despues = await carpetas();
    const mapaDespues = await leer(join(out, ".claude-plugin/marketplace.json"));
    const itemsDespues = await leer(join(out, ".nouter/directory.json"));
    const sinPines = (t: string) => t.split(nuevo.kwp).join(lock.kwp).split(nuevo.skills).join(lock.skills);
    const arbolIgual = [...antes].every(([k, v]) => despues.get(k) === v);
    const soloPines = sinPines(mapaDespues) === sinPines(mapaAntes) && sinPines(itemsDespues) === sinPines(itemsAntes);

    const nuevos = await loNuevo(fx, tables, excluded);
    if (nuevos.plugins.length || nuevos.skills.length) {
      lineas.push("## Lo nuevo del upstream (no entra solo: la categoría, el tagline y si entra los decide una persona)", "");
      for (const p of nuevos.plugins) lineas.push(`- plugin ${p}`);
      for (const s of nuevos.skills) lineas.push(`- skill ${s}`);
      lineas.push("");
    }

    if (arbolIgual && soloPines) {
      // El upstream se movió pero los bytes copiados son idénticos: el lock se queda en el commit que una persona vio.
      if (mapaAntes) await writeFile(join(out, ".claude-plugin/marketplace.json"), mapaAntes);
      if (itemsAntes) await writeFile(join(out, ".nouter/directory.json"), itemsAntes);
      lineas.push("## Lo que hizo el job", "",
        `El upstream se movió, pero lo copiado es idéntico: el lock se queda en los pines de antes y el árbol no cambia.`);
      return informe(0);
    }

    // Cambió lo copiado: el informe dice qué, para que el PR se revise sin abrir cada archivo.
    const parse = (t: string) => { try { return JSON.parse(t) as { plugins?: { name?: string; version?: string }[] }; } catch { return { plugins: [] }; } };
    const cambios: string[] = [];
    // Las URLs MCP nuevas o cambiadas se miden después (SMP1): el índice de su línea y la URL.
    const aMedir: { linea: number; url: string }[] = [];
    for (const row of tables.plugins) {
      if (antes.get(`plugins/${row.name}`) === despues.get(`plugins/${row.name}`)) continue;
      const de = parse(mapaAntes).plugins?.find((p) => p.name === row.name)?.version;
      const a = parse(mapaDespues).plugins?.find((p) => p.name === row.name)?.version;
      const bump = bumps.find((b) => b.name === row.name);
      const porque = bump ? ` (${bump.reason === "upstream" ? "upstream" : "contenido nuestro"})` : "";
      cambios.push(`- plugin ${row.name}${de && a && de !== a ? `: ${de} → ${a}${porque}` : ""}`);
      const antesMcp = mcpAntes.get(row.name) ?? {};
      const despuesMcp = await servidores(join(out, "plugins", row.name));
      // El nombre y la URL vienen del `.mcp.json` del upstream: van saneados al informe, como la medición (SMP5).
      for (const [servidor, url] of Object.entries(despuesMcp)) {
        if (!(servidor in antesMcp)) cambios.push(`  - servidor mcp ${limpio(servidor)}: ${urlMostrable(url)} (nuevo)`);
        else if (antesMcp[servidor] !== url) cambios.push(`  - servidor mcp ${limpio(servidor)}: ${urlMostrable(antesMcp[servidor] ?? "")} → ${urlMostrable(url)}`);
        else continue;
        aMedir.push({ linea: cambios.length - 1, url });
      }
      for (const servidor of Object.keys(antesMcp)) if (!(servidor in despuesMcp)) cambios.push(`  - servidor mcp ${limpio(servidor)}: ya no está`);
    }
    // La medición informa y nunca tira ni cambia la salida (SMP4); lo que dice el servidor llega saneado (SMP5).
    if (aMedir.length) {
      const medidas = await probeMcp(aMedir.map((m) => m.url), { fetch: o.fetch }).catch(() => new Map());
      for (const { linea, url } of aMedir) {
        const m = medidas.get(url);
        if (m) cambios[linea] += ` · ${lineaMedicion(m)}`;
      }
    }
    for (const row of tables.skills) {
      if (antes.get(`skills/${row.name}`) !== despues.get(`skills/${row.name}`)) cambios.push(`- skill ${row.name}`);
    }
    lineas.push("## Lo que se copió", "", ...(cambios.length ? cambios : [`- El manifiesto cambió sin archivos nuevos (${importados} items): mirá el diff.`]), "");

    await writeFile(lockFile, `${JSON.stringify(nuevo, null, 2)}\n`);
    lineas.push("## Lo que hizo el job", "", "Deja los cambios para el PR y mueve el lock a los pines nuevos. El release y `directory:update` siguen a mano.");
    return informe(0);
  } catch (e) {
    lineas.push("El job no pudo traer el seed:", "", `- ${(e as Error).message}`, "");
    lineas.push("No escribió nada: el lock y el árbol quedan como están.");
    return informe(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const valor = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const clones = valor("--clones");
  if (!clones) throw new Error("uso: node scripts/sync-anthropic.ts --clones <dir> [--informe <archivo>]");
  process.exitCode = await syncAnthropic({ clones: resolve(clones), informe: valor("--informe") });
}

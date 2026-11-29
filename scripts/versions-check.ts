// El check del CI (CV4): compara la huella de cada plugin de la base del PR con la del head; si los bytes cambiaron y
// la versión no subió, es rojo. Sin base (una corrida local, el primer push de una rama sin PR) se saltea con un aviso,
// nunca un rojo ni un verde falso. Uso: node scripts/versions-check.ts --base <ref> (o BASE_SHA en el entorno).

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hashOf, isGreater, versionAt } from "./versions.ts";

export interface CheckOptions {
  /** La raíz del catálogo. La CLI usa la carpeta del script; los tests pasan un fixture. */
  root?: string;
  /** La base del PR (`github.event.pull_request.base.sha || github.event.before`). Sin ella, se saltea. */
  base?: string | null;
}
export interface CheckResult { code: number; lines: string[] }

const git = (root: string, ...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

// Los plugins del marketplace en HEAD: es la lista que el check recorre.
function pluginsAt(root: string): string[] {
  try {
    const m = JSON.parse(git(root, "show", "HEAD:.claude-plugin/marketplace.json")) as { plugins?: { name?: unknown }[] };
    return (m.plugins ?? []).map((p) => p.name).filter((n): n is string => typeof n === "string");
  } catch {
    return [];
  }
}

// Los archivos del plugin que cambian en el rango, para que el rojo se lea sin abrir el diff.
function archivosCambiados(root: string, base: string, name: string): string[] {
  const dir = `plugins/${name}/`;
  try {
    return git(root, "diff", "--name-only", "--no-renames", `${base}..HEAD`, "--", `plugins/${name}`)
      .split("\n").filter(Boolean).map((p) => p.startsWith(dir) ? p.slice(dir.length) : p);
  } catch {
    return [];
  }
}

export async function checkVersions(o: CheckOptions = {}): Promise<CheckResult> {
  const root = o.root ?? resolve(fileURLToPath(import.meta.url), "../..");
  const base = (o.base ?? process.env.BASE_SHA ?? "").trim();
  if (!base) return { code: 0, lines: ["versiones: sin base (una corrida local), se saltea el chequeo de que la version suba"] };

  const errores: string[] = [];
  const names = pluginsAt(root);
  for (const name of names) {
    const antes = hashOf(root, base, name);
    if (antes === null) continue; // el plugin no existe en la base: es nuevo, no se chequea
    const despues = hashOf(root, "HEAD", name);
    if (despues === null || antes === despues) continue; // borrado o bytes idénticos
    const de = versionAt(root, base, name);
    const a = versionAt(root, "HEAD", name);
    if (isGreater(a, de)) continue; // la versión subió: está bien
    const archivos = archivosCambiados(root, base, name);
    errores.push(`plugin ${name}: el contenido cambió y la version no subió (${de ?? "sin version"} → ${a ?? "sin version"})` +
      (archivos.length ? ` (archivos: ${archivos.join(", ")})` : ""));
  }
  if (errores.length) return { code: 1, lines: errores.map((e) => `MAL ${e}`) };
  return { code: 0, lines: [`versiones: ${names.length} plugins, contenido y version en orden`] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--base");
  const { code, lines } = await checkVersions({ base: i >= 0 ? args[i + 1] : process.env.BASE_SHA });
  for (const line of lines) console.log(line);
  process.exitCode = code;
}

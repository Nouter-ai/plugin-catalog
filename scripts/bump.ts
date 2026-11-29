// El comando a mano (CV6): sube la versión de un plugin del catálogo en el mismo PR que cambia su contenido, en el
// manifiesto y en la entrada del marketplace (CV2: una sola versión, el manifiesto manda y la entrada la refleja).
// Uso: node scripts/bump.ts <plugin> [--patch|--minor|--major]   (el defecto es patch)

import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type BumpKind, bumpVersion, parseSemver } from "./versions.ts";

export interface BumpOptions { root?: string; plugin: string; kind?: BumpKind }
export interface Bumped { from: string; to: string }

const json = async (file: string) => JSON.parse(await readFile(file, "utf8")) as Record<string, any>;
const write = (file: string, v: unknown) => writeFile(file, `${JSON.stringify(v, null, 2)}\n`);
const KINDS: BumpKind[] = ["patch", "minor", "major"];

export async function bumpPlugin(o: BumpOptions): Promise<Bumped> {
  const root = o.root ?? process.cwd();
  const name = o.plugin;
  const marketplaceFile = join(root, ".claude-plugin/marketplace.json");
  const manifestFile = join(root, "plugins", name, ".claude-plugin/plugin.json");
  const marketplace = await json(marketplaceFile);
  const plugins = (marketplace.plugins ?? []) as Record<string, any>[];
  const entry = plugins.find((p) => p.name === name);
  if (!entry) throw new Error(`no hay un plugin ${name} en .claude-plugin/marketplace.json`);
  if (!existsSync(manifestFile)) throw new Error(`no hay plugins/${name}/.claude-plugin/plugin.json`);

  const manifest = await json(manifestFile);
  const delManifiesto = String(manifest.version ?? "");
  const deLaEntrada = String(entry.version ?? "");
  if (delManifiesto !== deLaEntrada) {
    throw new Error(`plugin ${name}: el plugin.json dice version ${delManifiesto} y la entrada dice ${deLaEntrada}: ` +
      "tienen que coincidir antes de subir (CV2)");
  }
  if (!parseSemver(delManifiesto)) throw new Error(`plugin ${name}: la version ${delManifiesto} no es semver exacta (1.0.0)`);

  const to = bumpVersion(delManifiesto, o.kind ?? "patch");
  // El manifiesto suele ser compacto: se cambia solo el valor de `version` para que el diff no reformatee el archivo.
  const texto = await readFile(manifestFile, "utf8");
  const nuevo = texto.replace(`"version": "${delManifiesto}"`, `"version": "${to}"`);
  if (nuevo === texto) await write(manifestFile, { ...manifest, version: to });
  else await writeFile(manifestFile, nuevo);
  await write(marketplaceFile, { ...marketplace, plugins: plugins.map((p) => p.name === name ? { ...p, version: to } : p) });
  return { from: delManifiesto, to };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const plugin = args.find((a) => !a.startsWith("--"));
  if (!plugin) throw new Error("uso: node scripts/bump.ts <plugin> [--patch|--minor|--major]");
  const kind = KINDS.find((k) => args.includes(`--${k}`)) ?? "patch";
  const { from, to } = await bumpPlugin({ plugin, kind });
  console.log(`plugin ${plugin}: ${from} → ${to}`);
}

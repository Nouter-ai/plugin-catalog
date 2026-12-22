// Lo que Nouter muestra de este repo en Customize → Discover: el índice `directory.json` de cada release, con la forma de
// DirectoryReleaseIndex (el mismo contrato que publica mcp-catalog). Sale del marketplace (plugins), de .nouter/directory.json
// (skills y blueprints sueltos) y de .nouter/featured.json (el banner de Skills y de Plugins).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { DirectoryCategory } from "./categories.ts";
import { blueprintManifestErrors } from "./blueprint.ts";
import { editorsErrors } from "./editors.ts";
import { parseFrontmatter, taglineOf } from "./frontmatter.ts";
import { isObj, licenseErrors, marketplaceErrors, metaErrors } from "./marketplace.ts";

export type DirectoryEntryType = "connector" | "plugin" | "skill" | "blueprint";
export interface DirectoryReleaseEntry {
  id: string; type: DirectoryEntryType; name: string; tagline: string; description: string; publisher: string; verified: boolean;
  categories: DirectoryCategory[]; added: string; logo?: string; flag?: string; offered?: boolean;
  connector?: { kind: "native" | "mcp"; signIn: "account" | "company" | "none" };
  path?: string; plugin?: string; skills?: string[]; license?: string; licenses?: string[]; source?: { repo: string; commit: string };
}
export interface FeaturedCollection { id: string; title: string; subtitle: string; items: string[] }
export interface DirectoryReleaseIndex {
  repo: "mcp-catalog" | "plugin-catalog"; version: string; entries: DirectoryReleaseEntry[]; featured: FeaturedCollection[];
  banner?: { skills?: string; plugins?: string };
}

const json = (file: string): Promise<unknown> => readFile(file, "utf8").then((t) => JSON.parse(t) as unknown);
const SLUG = /^[a-z][a-z0-9-]{0,59}$/;
const ITEM_TYPES = ["skill", "blueprint"];
const ITEM_FILE: Record<string, string> = { skill: "SKILL.md", blueprint: "blueprint.json" };

interface Item { type: "skill" | "blueprint"; name: string; path: string; tagline?: string; description: string; category: DirectoryCategory; tags: DirectoryCategory[];
  author: string; license: string; licenses?: string[]; verified: boolean; flag?: string; source?: { repo: string; commit: string } }

async function readItems(root: string): Promise<unknown[] | string> {
  try {
    const d = await json(join(root, ".nouter/directory.json"));
    return isObj(d) && Array.isArray(d.items) ? d.items : ".nouter/directory.json: { items: [...] }";
  } catch { return ".nouter/directory.json: no existe o no es JSON"; }
}

// Al menos un archivo adentro de la carpeta (recursivo): un blueprint sin nada en `files/` no es un blueprint.
async function hasAnyFile(dir: string): Promise<boolean> {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return false; }
  for (const e of entries) {
    if (e.isFile()) return true;
    if (e.isDirectory() && await hasAnyFile(join(dir, e.name))) return true;
  }
  return false;
}

// .nouter/directory.json: las skills y los blueprints sueltos, con las mismas reglas que un plugin.
export async function directoryItemsErrors(root: string): Promise<string[]> {
  const items = await readItems(root);
  if (typeof items === "string") return [items];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const [i, it] of items.entries()) {
    if (!isObj(it)) { errors.push(`items[${i}]: tiene que ser un objeto`); continue; }
    const at = `item ${typeof it.name === "string" ? it.name : i}`;
    const known = ["type", "name", "path", "tagline", "description", "category", "tags", "author", "license", "licenses", "verified", "flag", "source"];
    for (const k of Object.keys(it)) if (!known.includes(k)) errors.push(`${at}: clave desconocida ${k}`);
    if (!ITEM_TYPES.includes(it.type as string)) { errors.push(`${at}.type: skill o blueprint (tipo)`); continue; }
    if (typeof it.name !== "string" || !SLUG.test(it.name)) errors.push(`${at}.name: slug en minúsculas, letras, números y guiones`);
    const key = `${String(it.type)}:${String(it.name)}`;
    if (seen.has(key)) errors.push(`${at}: ${key} repetido`);
    seen.add(key);
    if (typeof it.description !== "string" || it.description.length < 1) errors.push(`${at}.description: obligatoria`);
    if (it.tagline !== undefined && !(typeof it.tagline === "string" && it.tagline.length >= 1 && it.tagline.length <= 100)) errors.push(`${at}.tagline: de 1 a 100 caracteres`);
    const dir = join(root, typeof it.path === "string" ? it.path : "\0");
    if (typeof it.path !== "string" || it.path.includes("..") || !existsSync(dir)) { errors.push(`${at}.path: ${String(it.path)} no existe`); continue; }
    const file = ITEM_FILE[it.type as string];
    if (!existsSync(join(dir, file))) errors.push(`${at}.path: ${it.path} no tiene ${file}`);
    else if (it.type === "skill") {
      const folder = it.path.split("/").pop();
      if (it.name !== folder) errors.push(`${at}.name: tiene que ser el nombre de su carpeta (${String(folder)})`);
      try {
        const fm = parseFrontmatter(await readFile(join(dir, file), "utf8"));
        if (fm.name !== it.name) errors.push(`${at}.name: el frontmatter de su SKILL.md dice ${fm.name}`);
      } catch (e) { errors.push(`${at}: SKILL.md: ${(e as Error).message} (frontmatter)`); }
    } else {
      // Un blueprint suelto vive en `blueprints/<carpeta>`, con `blueprint.json` (las reglas del fork) y al menos un
      // archivo en `files/`, que es lo que el formato empaqueta.
      const folder = it.path.split("/").pop();
      if (it.name !== folder) errors.push(`${at}.name: tiene que ser el nombre de su carpeta (${String(folder)})`);
      if (it.path !== `blueprints/${String(it.name)}`) errors.push(`${at}.path: un blueprint suelto vive en blueprints/<carpeta> (${String(it.path)})`);
      try {
        const raw = JSON.parse(await readFile(join(dir, file), "utf8")) as unknown;
        for (const e of blueprintManifestErrors(raw)) errors.push(`${at}: blueprint.json: ${e}`);
      } catch (e) { errors.push(`${at}: blueprint.json: ${(e as Error).message}`); }
      if (!(await hasAnyFile(join(dir, "files")))) errors.push(`${at}.path: ${it.path} no trae archivos en files/`);
    }
    errors.push(...metaErrors(at, { category: it.category, tags: it.tags ?? [], author: it.author, flag: it.flag, verified: it.verified, source: it.source, where: "item" }));
    // `licenses` se valida acá y viaja al índice (solo si viene con valores): el plano de control lo valida cerrado.
    errors.push(...await licenseErrors(at, it.license, it.licenses, dir));
  }
  return errors;
}

async function readFeatured(root: string): Promise<Record<string, unknown> | string> {
  try {
    const f = await json(join(root, ".nouter/featured.json"));
    return isObj(f) ? f : ".nouter/featured.json: tiene que ser un objeto";
  } catch { return ".nouter/featured.json: no existe o no es JSON"; }
}

// .nouter/featured.json: el banner de Skills (`skills`, un `skill:<name>`) y el de Plugins (`plugins`, un `plugin:<name>`), con ids que existan.
export async function featuredErrors(root: string, entries: ReadonlyMap<string, { flag?: string }>): Promise<string[]> {
  const f = await readFeatured(root);
  if (typeof f === "string") return [f];
  const errors: string[] = [];
  for (const [k, v] of Object.entries(f)) {
    if (k !== "skills" && k !== "plugins") { errors.push(`featured.json: clave desconocida ${k}`); continue; }
    const prefix = k === "skills" ? "skill:" : "plugin:";
    if (typeof v !== "string" || !v.startsWith(prefix) || !entries.has(v)) errors.push(`featured.json: ${k} tiene que ser el id de un ${prefix.slice(0, -1)} que exista (${String(v)})`);
    else if (entries.get(v)?.flag) errors.push(`featured.json: ${k} nombra ${v}, que está detrás del flag ${entries.get(v)!.flag}: el banner lo vería quien no lo puede usar`);
  }
  return errors;
}

async function sources(root: string): Promise<{ plugins: Record<string, unknown>[]; items: Item[] }> {
  const m = await json(join(root, ".claude-plugin/marketplace.json")).catch(() => null);
  const items = await readItems(root);
  return { plugins: (isObj(m) && Array.isArray(m.plugins) ? m.plugins : []) as Record<string, unknown>[], items: (typeof items === "string" ? [] : items) as Item[] };
}

// El OS copia todo archivo de la rama y toma como plugin cualquier carpeta con .claude-plugin/plugin.json y como skill cualquier SKILL.md:
// fuera de plugins/ y skills/ no puede haber ninguno (un fixture de test, un ejemplo en docs/ llegarían a cada tenant).
export async function strayErrors(root: string): Promise<string[]> {
  const errors: string[] = [];
  const walk = async (rel: string): Promise<void> => {
    for (const e of await readdir(join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!rel && [".git", "node_modules", "dist", "plugins", "skills"].includes(e.name)) continue;
        await walk(r);
      } else if (e.name === "SKILL.md" || (e.name === "plugin.json" && rel.endsWith(".claude-plugin"))) {
        errors.push(`${r}: un ${e.name} fuera de plugins/ y skills/ llegaría a cada tenant como ${e.name === "SKILL.md" ? "skill" : "plugin"} del Directory`);
      }
    }
  };
  await walk("");
  return errors;
}

// El OS deja una sola copia de un SKILL.md idéntico dentro de una colección: si dos plugins (o un plugin y una skill suelta)
// traen el mismo, uno llegaría al tenant sin esa skill. Hasta que el OS deduplique por raíz de plugin, el CI no lo deja pasar.
export async function duplicateSkillErrors(root: string): Promise<string[]> {
  const raices = new Map<string, Set<string>>();
  const walk = async (rel: string, raiz: string): Promise<void> => {
    let entries;
    try { entries = await readdir(join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) await walk(r, raiz || r);
      else if (e.name === "SKILL.md") {
        const hash = createHash("sha256").update(await readFile(join(root, r))).digest("hex");
        raices.set(hash, (raices.get(hash) ?? new Set()).add(raiz));
      }
    }
  };
  await walk("plugins", ""); await walk("skills", "");
  return [...raices.values()].filter((s) => s.size > 1)
    .map((s) => `${[...s].toSorted().join(" y ")}: traen un SKILL.md idéntico; el OS guarda una sola copia y uno llegaría sin esa skill`);
}

// Todo lo que el CI exige del repo: el marketplace, los items sueltos, los editores y los destacados.
export async function validateRepo(root: string): Promise<string[]> {
  const errors = [...await marketplaceErrors(root), ...await directoryItemsErrors(root), ...await editorsErrors(root),
    ...await strayErrors(root), ...await duplicateSkillErrors(root)];
  const { plugins, items } = await sources(root);
  const ids = new Map<string, { flag?: string }>([
    ...plugins.map((p) => [`plugin:${String(p.name)}`, { flag: (p["x-nouter"] as { flag?: string } | undefined)?.flag }] as const),
    ...items.map((i) => [`${i.type}:${i.name}`, { flag: i.flag }] as const)]);
  return [...errors, ...await featuredErrors(root, ids)];
}

// La fecha del primer commit que agregó la ruta (la más vieja). Sin commit, falla: un release sale de commits.
export function gitAddedAt(root: string): (path: string) => string {
  return (path) => {
    const out = execFileSync("git", ["log", "--diff-filter=A", "--format=%cI", "--", path], { cwd: root, encoding: "utf8" }).trim().split("\n").filter(Boolean);
    if (!out.length) throw new Error(`${path}: no tiene un commit que lo agregue (added sale del historial de git)`);
    // Normalizado a UTC con milisegundos: %cI da «+00:00» o «Z» según la versión de git.
    return new Date(out[out.length - 1]).toISOString();
  };
}

export async function buildDirectory(root: string, version: string, addedOf: (path: string) => string): Promise<DirectoryReleaseIndex> {
  const errors = await validateRepo(root);
  if (errors.length) throw new Error(errors.join("; "));
  const { plugins, items } = await sources(root);
  const entries: DirectoryReleaseEntry[] = [];
  for (const p of plugins) {
    const name = p.name as string, x = p["x-nouter"] as { verified: boolean; tagline?: string; flag?: string; licenses?: string[]; source?: { repo: string; commit: string } };
    const skillsDir = join(root, "plugins", name, "skills");
    const skills = existsSync(skillsDir) ? (await readdir(skillsDir)).filter((s) => existsSync(join(skillsDir, s, "SKILL.md"))).toSorted() : [];
    entries.push({ id: `plugin:${name}`, type: "plugin", name: typeof p.displayName === "string" ? p.displayName : name,
      tagline: x.tagline ?? taglineOf(p.description as string), description: p.description as string, publisher: (p.author as { name: string }).name,
      verified: x.verified, categories: [p.category as DirectoryCategory, ...(p.tags as DirectoryCategory[] ?? [])],
      added: addedOf(`plugins/${name}`), ...(x.flag ? { flag: x.flag } : {}), path: `plugins/${name}`, skills, license: p.license as string,
      ...(x.licenses?.length ? { licenses: x.licenses } : {}), ...(x.source ? { source: x.source } : {}) });
  }
  for (const it of items) {
    entries.push({ id: `${it.type}:${it.name}`, type: it.type, name: it.name, tagline: it.tagline ?? taglineOf(it.description), description: it.description,
      publisher: it.author, verified: it.verified, categories: [it.category, ...it.tags], added: addedOf(it.path), ...(it.flag ? { flag: it.flag } : {}),
      path: it.path, license: it.license, ...(it.licenses?.length ? { licenses: it.licenses } : {}), ...(it.source ? { source: it.source } : {}) });
  }
  const featured = await json(join(root, ".nouter/featured.json")) as { skills?: string; plugins?: string };
  return { repo: "plugin-catalog", version, entries, featured: [], banner: { ...(featured.skills ? { skills: featured.skills } : {}), ...(featured.plugins ? { plugins: featured.plugins } : {}) } };
}

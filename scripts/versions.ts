// La huella del contenido de un plugin y el semver (CV3): la versión tiene que subir cuando cambian los bytes de la
// carpeta, sin contar el campo `version` del propio plugin.json (que es lo que se sube). Puro y testeable con una
// carpeta temporal; el adaptador de git arma los archivos de un ref para que el CI compare base y head sin red.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export type BumpKind = "patch" | "minor" | "major";
export type Semver = { major: number; minor: number; patch: number };

// El semver que exige el catálogo: major.minor.patch exacto, sin prefijo ni pre-release.
const EXACTO = /^(\d+)\.(\d+)\.(\d+)$/;

export function parseSemver(v: unknown): Semver | null {
  if (typeof v !== "string") return null;
  const m = EXACTO.exec(v);
  return m ? { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) } : null;
}

export function isGreater(a: unknown, b: unknown): boolean {
  const x = parseSemver(a), y = parseSemver(b);
  if (!x || !y) return false;
  if (x.major !== y.major) return x.major > y.major;
  if (x.minor !== y.minor) return x.minor > y.minor;
  return x.patch > y.patch;
}

export function bumpVersion(v: string, kind: BumpKind = "patch"): string {
  const s = parseSemver(v);
  if (!s) throw new Error(`version no es semver: ${String(v)}`);
  if (kind === "major") return `${s.major + 1}.0.0`;
  if (kind === "minor") return `${s.major}.${s.minor + 1}.0`;
  return `${s.major}.${s.minor}.${s.patch + 1}`;
}

export const bumpPatch = (v: string): string => bumpVersion(v, "patch");

// La mayor de dos versiones; si una no parsea, gana la otra. Sin ninguna válida, la que venga como texto.
export function mayor(a: string | null | undefined, b: string | null | undefined): string | null {
  const x = parseSemver(a), y = parseSemver(b);
  if (!x) return b ?? null;
  if (!y) return a ?? null;
  if (x.major !== y.major) return x.major > y.major ? a! : b!;
  if (x.minor !== y.minor) return x.minor > y.minor ? a! : b!;
  return x.patch >= y.patch ? a! : b!;
}

export type Files = Record<string, string | Uint8Array>;

// El campo que se sube no cuenta como contenido: se saca del plugin.json antes de hashear, con las claves en el orden
// del archivo y el mismo espaciado, así un bump no cambia la huella y un cambio de formato solo no la cambia de más.
function normalizar(path: string, content: string | Uint8Array): string | Uint8Array {
  if (path.split("/").pop() !== "plugin.json") return content;
  let obj: unknown;
  try {
    obj = JSON.parse(typeof content === "string" ? content : Buffer.from(content).toString("utf8"));
  } catch {
    return content;
  }
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) return content;
  const { version: _version, ...resto } = obj as Record<string, unknown>;
  return `${JSON.stringify(resto, null, 2)}\n`;
}

// La huella de un conjunto de archivos con los paths ordenados: el path entra en el hash, así renombrar cuenta.
export function contentHash(files: Files): string {
  const h = createHash("sha256");
  for (const path of Object.keys(files).toSorted()) {
    const normal = normalizar(path, files[path]);
    h.update(path).update("\0").update(typeof normal === "string" ? Buffer.from(normal) : normal).update("\0");
  }
  return h.digest("hex");
}

// La huella de una carpeta en disco, con los paths relativos. `null` si no existe (un plugin nuevo no se chequea).
export async function hashDir(dir: string): Promise<string | null> {
  if (!existsSync(dir)) return null;
  const files: Files = {};
  const walk = async (rel: string): Promise<void> => {
    for (const e of (await readdir(join(dir, rel), { withFileTypes: true })).toSorted((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(r);
      else files[r] = await readFile(join(dir, r));
    }
  };
  await walk("");
  return contentHash(files);
}

const git = (root: string, args: string[], encoding?: "utf8") =>
  execFileSync("git", ["-C", root, ...args], { encoding, maxBuffer: 64 * 1024 * 1024 });

// El adaptador de git para el CI: los archivos del plugin `name` en el ref `ref` (un commit o una rama), con los paths
// relativos a la carpeta del plugin. `null` si el plugin no existe en ese ref.
export function hashOf(root: string, ref: string, name: string): string | null {
  const dir = `plugins/${name}`;
  let list: string[];
  try {
    list = git(root, ["ls-tree", "-r", "--name-only", ref, "--", dir], "utf8").split("\n").filter(Boolean);
  } catch {
    return null;
  }
  if (!list.length) return null;
  const files: Files = {};
  for (const path of list) {
    const content = git(root, ["show", `${ref}:${path}`]);
    files[path.slice(dir.length + 1)] = content;
  }
  return contentHash(files);
}

// La versión del manifiesto en un ref, para comparar la base con el head. `null` si no está.
export function versionAt(root: string, ref: string, name: string): string | null {
  try {
    const raw = git(root, ["show", `${ref}:plugins/${name}/.claude-plugin/plugin.json`], "utf8");
    const v = (JSON.parse(raw) as { version?: unknown }).version;
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

// El check del CI (CV4): si cambian los bytes de un plugin y la versión no sube, es rojo; con la base a mano, sin red.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkVersions } from "./versions-check.ts";

const MP = ".claude-plugin/marketplace.json";
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
const commit = (dir: string, msg: string): string => { git(dir, "add", "--", "."); git(dir, "commit", "-qm", msg); return git(dir, "rev-parse", "HEAD"); };

async function escribir(dir: string, version = "1.0.0", skill = "hola\n", name = "demo"): Promise<void> {
  await mkdir(join(dir, `plugins/${name}/.claude-plugin`), { recursive: true });
  await writeFile(join(dir, `plugins/${name}/.claude-plugin/plugin.json`), `${JSON.stringify({ name, version, description: "d" }, null, 2)}\n`);
  await writeFile(join(dir, `plugins/${name}/SKILL.md`), skill);
  const file = join(dir, MP);
  await mkdir(join(dir, ".claude-plugin"), { recursive: true });
  const m = existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : { name: "nouter", owner: { name: "Nouter" }, plugins: [] };
  m.plugins = [...m.plugins.filter((p: { name: string }) => p.name !== name), { name, source: `./plugins/${name}`, description: "d", version }];
  await writeFile(file, `${JSON.stringify(m, null, 2)}\n`);
}

// Un repo temporal con un plugin `demo` en 1.0.0 y su commit base.
async function semilla(): Promise<{ dir: string; base: string }> {
  const dir = await mkdtemp(join(tmpdir(), "version-check-"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "t");
  git(dir, "config", "user.email", "t@t");
  await escribir(dir);
  return { dir, base: commit(dir, "base") };
}

test("cambiar el contenido sin subir la versión da rojo con el plugin y las dos versiones", async () => {
  const { dir, base } = await semilla();
  await escribir(dir, "1.0.0", "hola!\n");
  commit(dir, "cambio sin bump");
  const { code, lines } = await checkVersions({ root: dir, base });
  assert.equal(code, 1);
  assert.match(lines.join("\n"), /MAL plugin demo: el contenido cambió y la version no subió \(1\.0\.0 → 1\.0\.0\)/);
});

test("el mismo cambio con el bump en el manifiesto y la entrada pasa", async () => {
  const { dir, base } = await semilla();
  await escribir(dir, "1.0.1", "hola!\n");
  commit(dir, "cambio con bump");
  const { code } = await checkVersions({ root: dir, base });
  assert.equal(code, 0);
});

test("cambiar solo la versión, sin tocar contenido, no da error", async () => {
  const { dir, base } = await semilla();
  await escribir(dir, "1.0.1", "hola\n");
  commit(dir, "solo version");
  assert.equal((await checkVersions({ root: dir, base })).code, 0);
});

test("un plugin que no existe en la base no se chequea", async () => {
  const { dir, base } = await semilla();
  await escribir(dir, "1.0.0", "soy nuevo\n", "nuevo");
  commit(dir, "plugin nuevo");
  assert.equal((await checkVersions({ root: dir, base })).code, 0);
});

test("sin base no hace nada y no tira", async () => {
  const { dir } = await semilla();
  await escribir(dir, "1.0.0", "hola!\n");
  commit(dir, "sin base");
  const { code, lines } = await checkVersions({ root: dir, base: undefined });
  assert.equal(code, 0);
  assert.match(lines.join("\n"), /sin base|se saltea/i);
});

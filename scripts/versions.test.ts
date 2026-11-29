// La huella de un plugin y el semver (CV3): la versión sube cuando cambian los bytes, y el campo `version` del
// plugin.json no cuenta como byte.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { bumpPatch, bumpVersion, contentHash, hashDir, isGreater, parseSemver } from "./versions.ts";

test("parseSemver solo acepta major.minor.patch exacto", () => {
  assert.deepEqual(parseSemver("1.2.3"), { major: 1, minor: 2, patch: 3 });
  assert.deepEqual(parseSemver("0.1.0"), { major: 0, minor: 1, patch: 0 });
  assert.deepEqual(parseSemver("1.35.2"), { major: 1, minor: 35, patch: 2 });
  for (const v of ["1.0", "v1.0.0", "basura", "", "1.0.0-beta", "1.0.0.0"]) assert.equal(parseSemver(v), null, v);
});

test("isGreater compara major, minor y patch; igual no es mayor y un null nunca es mayor", () => {
  assert.equal(isGreater("1.0.1", "1.0.0"), true);
  assert.equal(isGreater("1.0.0", "1.0.0"), false, "igual no es mayor");
  assert.equal(isGreater("1.1.0", "1.0.9"), true);
  assert.equal(isGreater("2.0.0", "1.9.9"), true);
  assert.equal(isGreater("1.0.9", "1.1.0"), false);
  assert.equal(isGreater("1.0.0", "1.0.1"), false);
  assert.equal(isGreater(null, "1.0.0"), false);
  assert.equal(isGreater("1.0.0", null), false);
  assert.equal(isGreater("basura", "1.0.0"), false);
});

test("bumpPatch sube el patch y arrastra el acarreo", () => {
  assert.equal(bumpPatch("1.0.0"), "1.0.1");
  assert.equal(bumpPatch("1.9.9"), "1.9.10");
  assert.equal(bumpPatch("0.0.0"), "0.0.1");
});

test("bumpVersion respeta patch, minor y major (y resetea lo de abajo)", () => {
  assert.equal(bumpVersion("1.2.3", "patch"), "1.2.4");
  assert.equal(bumpVersion("1.2.3", "minor"), "1.3.0");
  assert.equal(bumpVersion("1.2.3", "major"), "2.0.0");
  assert.equal(bumpVersion("1.2.3"), "1.2.4", "el defecto es patch");
  assert.throws(() => bumpVersion("basura", "patch"), /semver|versión/i);
});

test("contentHash: mismo contenido, misma huella; un byte la cambia; el campo version no cuenta", () => {
  const files = (version: string, skill: string) => ({
    ".claude-plugin/plugin.json": `${JSON.stringify({ name: "demo", version, description: "x", author: { name: "N" } }, null, 2)}\n`,
    "skills/demo/SKILL.md": skill,
  });
  const base = contentHash(files("1.0.0", "hola\n"));
  assert.equal(contentHash(files("1.0.0", "hola\n")), base, "mismo contenido, misma huella");
  assert.notEqual(contentHash(files("1.0.0", "hola!\n")), base, "un byte cambia la huella");
  assert.equal(contentHash(files("2.5.9", "hola\n")), base, "cambiar solo version no cambia la huella");
  assert.notEqual(contentHash({ ...files("1.0.0", "hola\n"), "extra.md": "" }), base, "un archivo más la cambia");
});

test("hashDir hashea una carpeta temporal con dos archivos y normaliza su plugin.json", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hash-"));
  await mkdir(join(dir, ".claude-plugin"), { recursive: true });
  const escribir = async (version: string, texto: string) => {
    await writeFile(join(dir, ".claude-plugin/plugin.json"), JSON.stringify({ name: "demo", version, description: "x" }));
    await writeFile(join(dir, "SKILL.md"), texto);
  };
  await escribir("1.0.0", "hola\n");
  const base = await hashDir(dir);
  assert.ok(base && /^[0-9a-f]{64}$/.test(base));
  assert.equal(await hashDir(dir), base);
  await escribir("1.0.0", "hola!\n");
  assert.notEqual(await hashDir(dir), base, "un byte cambia la huella");
  await escribir("9.9.9", "hola!\n");
  assert.equal(await hashDir(dir), await hashDir(dir), "idempotente");
  assert.equal(await hashDir(join(dir, "no-existe")), null, "una carpeta que no existe no tiene huella");
});

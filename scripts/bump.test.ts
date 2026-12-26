// El comando a mano (CV6): nuestros plugins no pasan por el sync, y el CI exige el bump en el mismo PR que cambia el
// contenido. Escribe la versión en el manifiesto y en la entrada, y frena si ya no coinciden.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { validateRepo } from "./directory.ts";
import { baseRepo } from "./test-util.ts";
import { bumpPlugin } from "./bump.ts";
import { bumpVersion } from "./versions.ts";

const MP = ".claude-plugin/marketplace.json";
const json = async (p: string) => JSON.parse(await readFile(p, "utf8"));
const entrada = async (root: string) => (await json(join(root, MP))).plugins.find((p: any) => p.name === "nouter-platform").version;
const manifiesto = async (root: string) => (await json(join(root, "plugins/nouter-platform/.claude-plugin/plugin.json"))).version;

test("el bump sube el patch por defecto y escribe el manifiesto y la entrada", async () => {
  const root = await baseRepo();
  const desde = await manifiesto(root);
  const hasta = bumpVersion(desde, "patch");
  assert.deepEqual(await bumpPlugin({ root, plugin: "nouter-platform" }), { from: desde, to: hasta });
  assert.equal(await entrada(root), hasta);
  assert.equal(await manifiesto(root), hasta);
  assert.match(await readFile(join(root, "plugins/nouter-platform/.claude-plugin/plugin.json"), "utf8"),
    /"author": \{ "name": "Nouter" \}/, "no reformatea el manifiesto: cambia solo el valor de version");
  assert.deepEqual(await validateRepo(root), []);
});

test("--minor y --major suben lo que corresponde", async () => {
  const minor = await baseRepo();
  const toMinor = bumpVersion(await manifiesto(minor), "minor");
  assert.equal((await bumpPlugin({ root: minor, plugin: "nouter-platform", kind: "minor" })).to, toMinor);
  assert.equal(await manifiesto(minor), toMinor);
  const major = await baseRepo();
  const toMajor = bumpVersion(await manifiesto(major), "major");
  assert.equal((await bumpPlugin({ root: major, plugin: "nouter-platform", kind: "major" })).to, toMajor);
  assert.equal(await entrada(major), toMajor);
});

test("un plugin que no existe falla", async () => {
  const root = await baseRepo();
  await assert.rejects(bumpPlugin({ root, plugin: "no-existe" }), /no-existe/);
});

test("si el manifiesto y la entrada ya no coinciden, falla sin escribir", async () => {
  const root = await baseRepo();
  const desde = await entrada(root);
  const distinta = bumpVersion(desde, "major");
  const file = join(root, "plugins/nouter-platform/.claude-plugin/plugin.json");
  await writeFile(file, `${JSON.stringify({ ...(await json(file)), version: distinta }, null, 2)}\n`);
  await assert.rejects(bumpPlugin({ root, plugin: "nouter-platform" }), /coincid|dice/);
  assert.equal(await entrada(root), desde, "la entrada no se tocó");
  assert.equal(await manifiesto(root), distinta, "el manifiesto no se tocó");
});

test("el CLI: node scripts/bump.ts <plugin> --minor", async () => {
  const root = await baseRepo();
  const toMinor = bumpVersion(await manifiesto(root), "minor");
  const script = fileURLToPath(new URL("./bump.ts", import.meta.url));
  execFileSync(process.execPath, [script, "nouter-platform", "--minor"], { cwd: root, stdio: "pipe" });
  assert.equal(await entrada(root), toMinor);
  assert.equal(await manifiesto(root), toMinor);
});

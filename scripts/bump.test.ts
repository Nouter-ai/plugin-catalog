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
const entrada = async (root: string) => (await json(join(root, MP))).plugins.find((p: any) => p.name === "delivery-salesforce").version;
const manifiesto = async (root: string) => (await json(join(root, "plugins/delivery-salesforce/.claude-plugin/plugin.json"))).version;

test("el bump sube el patch por defecto y escribe el manifiesto y la entrada", async () => {
  const root = await baseRepo();
  const desde = await manifiesto(root);
  const hasta = bumpVersion(desde, "patch");
  assert.deepEqual(await bumpPlugin({ root, plugin: "delivery-salesforce" }), { from: desde, to: hasta });
  assert.equal(await entrada(root), hasta);
  assert.equal(await manifiesto(root), hasta);
  assert.match(await readFile(join(root, "plugins/delivery-salesforce/.claude-plugin/plugin.json"), "utf8"),
    /"author": \{ "name": "Nouter" \}/, "no reformatea el manifiesto: cambia solo el valor de version");
  assert.deepEqual(await validateRepo(root), []);
});

test("--minor y --major suben lo que corresponde", async () => {
  const minor = await baseRepo();
  assert.equal((await bumpPlugin({ root: minor, plugin: "delivery-salesforce", kind: "minor" })).to, "1.1.0");
  assert.equal(await manifiesto(minor), "1.1.0");
  const major = await baseRepo();
  assert.equal((await bumpPlugin({ root: major, plugin: "delivery-salesforce", kind: "major" })).to, "2.0.0");
  assert.equal(await entrada(major), "2.0.0");
});

test("un plugin que no existe falla", async () => {
  const root = await baseRepo();
  await assert.rejects(bumpPlugin({ root, plugin: "no-existe" }), /no-existe/);
});

test("si el manifiesto y la entrada ya no coinciden, falla sin escribir", async () => {
  const root = await baseRepo();
  const desde = await entrada(root);
  const distinta = bumpVersion(desde, "major");
  const file = join(root, "plugins/delivery-salesforce/.claude-plugin/plugin.json");
  await writeFile(file, `${JSON.stringify({ ...(await json(file)), version: distinta }, null, 2)}\n`);
  await assert.rejects(bumpPlugin({ root, plugin: "delivery-salesforce" }), /coincid|dice/);
  assert.equal(await entrada(root), desde, "la entrada no se tocó");
  assert.equal(await manifiesto(root), distinta, "el manifiesto no se tocó");
});

test("el CLI: node scripts/bump.ts <plugin> --minor", async () => {
  const root = await baseRepo();
  const script = fileURLToPath(new URL("./bump.ts", import.meta.url));
  execFileSync(process.execPath, [script, "delivery-salesforce", "--minor"], { cwd: root, stdio: "pipe" });
  assert.equal(await entrada(root), "1.1.0");
  assert.equal(await manifiesto(root), "1.1.0");
});

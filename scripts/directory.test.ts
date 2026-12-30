import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { buildDirectory, duplicateSkillErrors } from "./directory.ts";
import { baseRepo, realRoot } from "./test-util.ts";
import { validateRepo } from "./validate.ts";

const APACHE = await readFile(new URL("../LICENSE", import.meta.url), "utf8");
const item = () => ({ type: "skill", name: "skill-creator", path: "skills/skill-creator", description: "d", category: "engineering", tags: [],
  author: "Anthropic", license: "Apache-2.0", verified: true, source: { repo: "anthropics/skills", commit: "2c5958e" } });

const copia = baseRepo;
async function conItems(items: unknown[], extra?: (root: string) => Promise<void>): Promise<string> {
  const root = await copia();
  await mkdir(join(root, "skills/skill-creator"), { recursive: true });
  await writeFile(join(root, "skills/skill-creator/SKILL.md"), "---\nname: skill-creator\ndescription: d\n---\n");
  await writeFile(join(root, "skills/skill-creator/LICENSE.txt"), APACHE);
  await writeFile(join(root, ".nouter/directory.json"), JSON.stringify({ items }));
  await extra?.(root);
  return root;
}
const falla = async (root: string, re: RegExp) => assert.match((await validateRepo(root)).join(" | "), re);

test("un item suelto válido pasa, con su SKILL.md y su licencia", async () => {
  assert.deepEqual(await validateRepo(await conItems([item()])), []);
});

test("cada regla de un item suelto falla con su palabra", async () => {
  await falla(await conItems([{ ...item(), type: "otro" }]), /type|tipo/);
  await falla(await conItems([{ ...item(), path: "skills/nada" }]), /path|no existe/);
  await falla(await conItems([item()], (r) => rm(join(r, "skills/skill-creator/LICENSE.txt"))), /licencia|license/);
  await falla(await conItems([{ ...item(), category: "otra" }]), /category|categoría/);
  await falla(await conItems([{ ...item(), license: "GPL-3.0" }]), /licencia|license/);
  await falla(await conItems([item(), item()]), /repetid/);
  await falla(await conItems([{ ...item(), flag: "no-existe" }]), /flag/);
  await falla(await conItems([{ ...item(), verified: "sí" }]), /verified/);
  await falla(await conItems([{ ...item(), type: "blueprint", name: "bp", path: "skills/skill-creator" }]), /blueprint\.json|path/);
});

const BLUEPRINT = {
  blueprintId: "order-flow", title: "Order flow", description: "Un pedido de punta a punta.",
  output: { id: "orders", noun: "order", plural: "orders", icon: "kanban" },
  author: { type: "user", name: "Nouter", id: "nouter" },
  revision: 1, created: "2026-01-01T00:00:00Z", lastUpdated: "2026-01-02T00:00:00Z", version: 1, bindings: {},
};
const bp = () => ({ type: "blueprint", name: "order-flow", path: "blueprints/order-flow", description: "d", category: "engineering", tags: [],
  author: "Nouter", license: "Apache-2.0", verified: true });

// Un repo temporal con un blueprint suelto en `blueprints/order-flow`: su `blueprint.json` (mutable por el test),
// `files/` con un archivo y su licencia.
async function conBlueprint(row: unknown = bp(), manifest: unknown = BLUEPRINT, extra?: (root: string) => Promise<void>): Promise<string> {
  const root = await conItems([row]);
  const dir = join(root, "blueprints/order-flow");
  await mkdir(join(dir, "files"), { recursive: true });
  await writeFile(join(dir, "blueprint.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest));
  await writeFile(join(dir, "files/order.js"), "export const order = 1;\n");
  await writeFile(join(dir, "LICENSE"), APACHE);
  await extra?.(root);
  return root;
}

test("un blueprint suelto válido pasa y entra al índice como blueprint:<name>", async () => {
  const root = await conBlueprint();
  assert.deepEqual(await validateRepo(root), []);
  const idx = await buildDirectory(root, "v1", () => "2026-01-01T00:00:00Z");
  const b = idx.entries.find((e) => e.id === "blueprint:order-flow")!;
  assert.deepEqual([b.type, b.name, b.path, b.publisher, b.license], ["blueprint", "order-flow", "blueprints/order-flow", "Nouter", "Apache-2.0"]);
});

test("un blueprint suelto exige su carpeta en blueprints/<name>, blueprint.json y algo en files/", async () => {
  await falla(await conBlueprint({ ...bp(), name: "otro", path: "blueprints/order-flow" }), /carpeta|name/);
  await falla(await conBlueprint({ ...bp(), path: "skills/order-flow" }), /blueprints|path/);
  await falla(await conBlueprint(bp(), BLUEPRINT, (r) => rm(join(r, "blueprints/order-flow/blueprint.json"))), /blueprint\.json/);
  await falla(await conBlueprint(bp(), BLUEPRINT, (r) => rm(join(r, "blueprints/order-flow/files"), { recursive: true })), /files/);
  await falla(await conBlueprint(bp(), BLUEPRINT, async (r) => {
    await rm(join(r, "blueprints/order-flow/files/order.js"));
    await mkdir(join(r, "blueprints/order-flow/files/vacia"), { recursive: true });
  }), /files/);
  await falla(await conBlueprint(bp(), BLUEPRINT, (r) => rm(join(r, "blueprints/order-flow/LICENSE"))), /licencia|license/);
  await falla(await conBlueprint({ ...bp(), type: "blueprint", path: "blueprints/nada" }), /no existe/);
});

test("un blueprint.json sigue las reglas del fork: campos obligatorios, claves cerradas y tipos", async () => {
  const malo = (cambio: Record<string, unknown>) => conBlueprint(bp(), { ...BLUEPRINT, ...cambio });
  await falla(await conBlueprint(bp(), "{no es json"), /blueprint\.json/);
  await falla(await conBlueprint(bp(), []), /objeto/);
  await falla(await malo({ claveDeMas: 1 }), /desconocidas/);
  await falla(await malo({ blueprintId: "con espacio" }), /blueprintId/);
  await falla(await malo({ blueprintId: ".featured" }), /reservado/);
  await falla(await malo({ title: " " }), /title/);
  await falla(await malo({ description: "" }), /description/);
  await falla(await malo({ revision: 0 }), /revision/);
  await falla(await malo({ revision: 1.5 }), /revision/);
  await falla(await malo({ version: "1.0.0" }), /version/);
  await falla(await malo({ created: "ayer" }), /created/);
  await falla(await malo({ lastUpdated: 3 }), /lastUpdated/);
  await falla(await malo({ bindings: [] }), /bindings/);
  await falla(await malo({ yuntaRequiresGatekeeper: "Delivery" }), /yuntaRequiresGatekeeper/);
  await falla(await malo({ yuntaRequiresEnv: "partner" }), /yuntaRequiresEnv/);
  await falla(await malo({ output: { ...BLUEPRINT.output, icon: "cohete" } }), /output\.icon/);
  await falla(await malo({ output: { ...BLUEPRINT.output, extra: 1 } }), /output/);
  await falla(await malo({ output: { ...BLUEPRINT.output, id: "" } }), /output\.id/);
  await falla(await malo({ author: { ...BLUEPRINT.author, type: "org" } }), /author\.type/);
  await falla(await malo({ author: { ...BLUEPRINT.author, id: "" } }), /author\.id/);
  await falla(await malo({ author: { ...BLUEPRINT.author, extra: 1 } }), /author/);
  await falla(await malo({ output: "x" }), /output/);
  await falla(await malo({ author: null }), /author/);
  // Los opcionales de Yunta y $comment se aceptan.
  const ok = await conBlueprint(bp(), { ...BLUEPRINT, yuntaRequiresGatekeeper: "delivery", yuntaRequiresEnv: "NOUTER_PARTNER", $comment: "x" });
  assert.deepEqual(await validateRepo(ok), []);
});

test("el armado: delivery-salesforce con sus categorías, su ruta, su added, sus skills y el banner", async () => {
  const idx = await buildDirectory(realRoot, "v1", () => "2026-01-01T00:00:00Z");
  assert.equal(idx.repo, "plugin-catalog");
  assert.equal(idx.version, "v1");
  assert.deepEqual(idx.featured, []);
  const p = idx.entries.find((e) => e.id === "plugin:delivery-salesforce")!;
  assert.equal(p.type, "plugin");
  assert.deepEqual(p.categories, ["sales", "engineering", "automation-workflows"]);
  assert.equal(p.path, "plugins/delivery-salesforce");
  assert.equal(p.added, "2026-01-01T00:00:00Z");
  assert.equal(p.publisher, "Nouter");
  assert.equal(p.verified, true);
  assert.equal(p.flag, "salesforce-delivery");
  assert.equal(p.skills!.length, 6);
  assert.ok(p.skills!.includes("delivery-salesforce-build"));
  assert.ok(p.tagline.length <= 100);
  const ids = new Set(idx.entries.map((e) => e.id));
  for (const id of Object.values(idx.banner!)) assert.ok(ids.has(id), id);
  // La skill canvas-design trae fuentes OFL: su Apache-2.0 viaja con la licencia adicional en el índice.
  const canvas = idx.entries.find((e) => e.id === "skill:canvas-design")!;
  assert.deepEqual([canvas.license, canvas.licenses], ["Apache-2.0", ["OFL-1.1"]]);
});

test("un item suelto entra al índice como skill:<name>", async () => {
  const root = await conItems([item()]);
  const idx = await buildDirectory(root, "v1", () => "2026-01-01T00:00:00Z");
  const s = idx.entries.find((e) => e.id === "skill:skill-creator")!;
  assert.deepEqual([s.type, s.path, s.publisher, s.license, s.source], ["skill", "skills/skill-creator", "Anthropic", "Apache-2.0", { repo: "anthropics/skills", commit: "2c5958e" }]);
});

test("un destacado que nombra un id que no existe o de otro tipo falla", async () => {
  const con = async (featured: unknown) => {
    const root = await copia();
    await writeFile(join(root, ".nouter/featured.json"), JSON.stringify(featured));
    return root;
  };
  await falla(await con({ skills: "skill:nada" }), /featured/);
  await falla(await con({ plugins: "plugin:nada" }), /featured/);
  await falla(await con({ plugins: "skill:skill-creator" }), /featured/);
  await falla(await con({ otro: "x" }), /featured/);
  await assert.rejects(async () => buildDirectory(await con({ plugins: "plugin:nada" }), "v1", () => "x"), /featured/);
});

test("el repo real vale, y los dos workflows existen", async () => {
  assert.deepEqual(await validateRepo(realRoot), []);
  const ci = await readFile(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(ci, /npm test/);
  assert.match(ci, /node scripts\/validate\.ts/);
  const rel = await readFile(new URL("../.github/workflows/release.yml", import.meta.url), "utf8");
  assert.match(rel, /fetch-depth: 0/);
  assert.match(rel, /dist\/directory\.json/);
  assert.match(rel, /release-branch\.ts/);
  assert.match(rel, /contents: write/);
});

test("no puede haber plugin.json ni SKILL.md fuera de plugins/ y skills/: el OS tomaría cualquier carpeta de la rama como un plugin o una skill", async () => {
  assert.deepEqual((await validateRepo(realRoot)).filter((e) => /fuera de plugins/.test(e)), []);
  const root = await baseRepo();
  await mkdir(join(root, "scripts/__fixtures__/x/.claude-plugin"), { recursive: true });
  await writeFile(join(root, "scripts/__fixtures__/x/.claude-plugin/plugin.json"), "{}");
  await mkdir(join(root, "docs/y"), { recursive: true });
  await writeFile(join(root, "docs/y/SKILL.md"), "x");
  const errors = (await validateRepo(root)).join(" | ");
  assert.match(errors, /scripts\/__fixtures__\/x.*fuera de plugins/);
  assert.match(errors, /docs\/y.*fuera de plugins/);
});

test("el name de un item es el de su carpeta y el del frontmatter de su SKILL.md", async () => {
  await falla(await conItems([{ ...item(), name: "otro" }]), /carpeta|name/);
  await falla(await conItems([item()], (r) => writeFile(join(r, "skills/skill-creator/SKILL.md"), "---\nname: otro\ndescription: d\n---\n")), /frontmatter/);
});

test("el banner no puede nombrar un item que tenga flag: lo vería quien no lo puede usar", async () => {
  const con = async (featured: unknown, items: unknown[] = []) => {
    const root = await conItems(items);
    await writeFile(join(root, ".nouter/featured.json"), JSON.stringify(featured));
    return root;
  };
  await falla(await con({ plugins: "plugin:delivery-salesforce" }), /flag/);
  await falla(await con({ skills: "skill:skill-creator" }, [{ ...item(), flag: "directory-nativos" }]), /flag/);
  assert.deepEqual(await validateRepo(await con({ skills: "skill:skill-creator" }, [item()])), []);
});

test("el tagline de un item es opcional y de hasta 100 caracteres; si falta sale la primera oración", async () => {
  await falla(await conItems([{ ...item(), tagline: "x".repeat(101) }]), /tagline/);
  const idx = await buildDirectory(await conItems([{ ...item(), tagline: "Make skills" }]), "v1", () => "x");
  assert.equal(idx.entries.find((e) => e.id === "skill:skill-creator")!.tagline, "Make skills");
});

const OFL = "Copyright 2025 The Alpha Project Authors\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\n";

test("un item suelto declara licenses junto a su licencia y el índice lo copia; sin licenses la clave no aparece", async () => {
  const conFuentes = (r: string) => (async () => {
    await mkdir(join(r, "skills/skill-creator/canvas-fonts"), { recursive: true });
    await writeFile(join(r, "skills/skill-creator/canvas-fonts/Alpha-Regular.ttf"), "");
    await writeFile(join(r, "skills/skill-creator/canvas-fonts/Alpha-OFL.txt"), OFL);
  })();
  const root = await conItems([{ ...item(), licenses: ["OFL-1.1"] }], conFuentes);
  assert.deepEqual(await validateRepo(root), []);
  const idx = await buildDirectory(root, "v1", () => "x");
  const s = idx.entries.find((e) => e.id === "skill:skill-creator")!;
  assert.deepEqual(s.license, "Apache-2.0");
  assert.deepEqual(s.licenses, ["OFL-1.1"]);
  const sin = await buildDirectory(await conItems([item()]), "v1", () => "x");
  assert.ok(!("licenses" in sin.entries.find((e) => e.id === "skill:skill-creator")!), "sin licencias adicionales la clave no viaja");
  // La regla de las fuentes también vale en un item: sin fuentes no hay OFL.
  await falla(await conItems([{ ...item(), licenses: ["OFL-1.1"] }]), /licenses|fuente/i);
});

test("un plugin declara licenses en x-nouter y el índice lo copia; sin licenses la clave no aparece", async () => {
  const root = await baseRepo();
  const mp = JSON.parse(await readFile(join(root, ".claude-plugin/marketplace.json"), "utf8"));
  const p = mp.plugins.find((x: { name: string }) => x.name === "delivery-salesforce");
  const antes = await buildDirectory(root, "v1", () => "x");
  assert.ok(!("licenses" in antes.entries.find((e) => e.id === "plugin:delivery-salesforce")!));
  p["x-nouter"].licenses = ["OFL-1.1"];
  await writeFile(join(root, ".claude-plugin/marketplace.json"), JSON.stringify(mp, null, 2));
  await falla(root, /licenses|fuente/i);
  await mkdir(join(root, "plugins/delivery-salesforce/fonts"), { recursive: true });
  await writeFile(join(root, "plugins/delivery-salesforce/fonts/Alpha-Regular.ttf"), "");
  await writeFile(join(root, "plugins/delivery-salesforce/fonts/Alpha-OFL.txt"), OFL);
  assert.deepEqual(await validateRepo(root), []);
  const idx = await buildDirectory(root, "v1", () => "x");
  assert.deepEqual(idx.entries.find((e) => e.id === "plugin:delivery-salesforce")!.licenses, ["OFL-1.1"]);
});

test("un SKILL.md idéntico en dos plugins (o en un plugin y una skill suelta) falla: el OS guarda una sola copia y un plugin llegaría sin esa skill", async () => {
  const root = await baseRepo();
  assert.deepEqual(await duplicateSkillErrors(root), []);
  const skill = await readFile(join(root, "plugins/delivery-salesforce/skills/delivery-salesforce-build/SKILL.md"), "utf8");
  await mkdir(join(root, "skills/copia"), { recursive: true });
  await writeFile(join(root, "skills/copia/SKILL.md"), skill);
  assert.match((await duplicateSkillErrors(root)).join(), /skills\/copia.*plugins\/delivery-salesforce|plugins\/delivery-salesforce.*skills\/copia/);
  // Dentro de un mismo plugin no es asunto de este chequeo.
  await rm(join(root, "skills"), { recursive: true });
  assert.deepEqual(await duplicateSkillErrors(root), []);
});

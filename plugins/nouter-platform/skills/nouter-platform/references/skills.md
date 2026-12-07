# Skills as directories

A skill is a directory with a `SKILL.md` at its root and any scripts or resources it needs. `apply` publishes it
under `/v1/skills`, and a second run without changes does not create a new version.

## The directory

```text
skills/summarize-reports/
├── SKILL.md
└── scripts/
    └── summarize.py
```

`SKILL.md` starts with its YAML frontmatter. `name` is lowercase letters, digits and hyphens, up to 64 characters,
and the server validates it again; `description` says when the skill applies.

```markdown
---
name: summarize-reports
description: Summarizes the weekly reports of a workspace.
---

Read the reports and return one paragraph per workspace.
```

The directory you pass is the root of the package: each file goes with its relative POSIX path, without a top-level
folder. A new version is a complete snapshot, not a delta, so a file you omit in the next upload is not carried
over.

## Publish it

```sh
nouter-platform apply -f ./skills/summarize-reports --dry-run
nouter-platform apply -f ./skills/summarize-reports
```

A skill directory and a document can go in the same `-f`: a directory with `SKILL.md` at its root is a skill, and a
directory without it keeps the agent and environment path. The same skill name twice in one run is a usage error
before any request.

Before writing, `apply` lists the `custom` skills of the organization, all pages, and compares each `display_name`
with the `name` of the frontmatter:

- No match: `created skill "name"` (`POST /v1/skills`).
- One match: download its latest version and compare paths and bytes. Equal: `unchanged`, with no `POST`. Different:
  `updated skill "name" (version <id>)` (`POST /v1/skills/{skillId}/versions`). The version is a string id, never a
  number.
- More than one: an error that lists the ids and writes nothing, because `display_name` is not unique and `apply`
  does not guess.

`--dry-run` prints the same `would create`, `would update` and `would leave … unchanged` lines. It downloads the
latest version to compare, which is a `GET`, and sends no `POST`.

A server failure prints the HTTP status and the stable `error_code`, never the package body; a 413 on an upload says
the package exceeds the server's per-request limit, with the request id. `apply` has no `--json`.

## What is not uploaded

The exclusions are the console's, with no opt-in, so a secret in a skill stays out of every version:

- Names: `.env` and `.env.*` (except `.env.example`, `.env.sample` and `.env.template`), `.envrc`, `*.pem`, `*.key`,
  `*.p12`, `*.pfx`, `*.p8`, `*.ppk`, `*.jks`, `*.keystore`, `id_rsa`, `id_ed25519`, `id_ecdsa`, `id_dsa`,
  `credentials*` (`credentials.md` is excluded; `credentials-*.md` and `credentials_*.md` are allowed),
  `.git-credentials`, `.npmrc`, `.netrc`, `.pypirc`, `.pgpass`, `.htpasswd`, `client_secret*.json`,
  `service-account*.json`, `service_account*.json`, `serviceaccount*.json`, `firebase-adminsdk*.json`,
  `token.json`, `token.pickle`, `*.tfstate`, `*.tfstate.*`, `*.tfvars`, `*.tfvars.json`, `.yarnrc.yml`, `.my.cnf`,
  `.dockercfg`, `kubeconfig`, `*.kubeconfig`, `secret.json`, `secret.yaml`, `secret.yml`, `secret.toml`, `secret.env`
  and the same names with `secrets`.
- Public names that are allowed: `.env.example`, `.env.sample`, `.env.template`, `example.env`, `sample.env`,
  `template.env`, `*.pub`, `credentials-*.md` and `credentials_*.md`.
- Folders: `.docker`, `.kube`, `.ssh`, `.aws`, `.gnupg`, `node_modules`, `.venv`, `venv`, `__pycache__` and `.git`.
- Tool noise: `.DS_Store`; a symlink is skipped too, because following it could upload a file outside the package.

The exclusions run before the limits, over what is actually uploaded: 500 files, 32 MB per file and 100 MB in
total. Those are the compiler's ceilings, and HTTP never reaches them: every upload is one multipart request and
the edge accepts at most 25 MiB per request, so a package over 25 MiB fails with a 413 `request_too_large` even when
each file is under 32 MB. A `node_modules` with many files does not make the run fail; it is excluded. Each excluded
path and its reason go to `stderr`, and its content is never read or printed.

## The `display_name` the console sets

The console pre-fills `display_name` with the `name` of the frontmatter, but it is editable. `apply` matches only
by `display_name`, so a skill saved with a different one is not recognized and gets a second skill. Create the skill
from its directory with `apply`, or keep the two names equal.

## From the SDK

`client.platform.skills` types the eight methods below. No call sends a beta header: the whole surface uses the
stable form, with `skver_…` version ids, `source` as an object and `latest` resolved by the route. The `POST`s keep
`maxRetries: 0`, and an error is a `PlatformApiError`.

```ts
import { NouterPlatform } from "@nouter/platform";

const client = new NouterPlatform({
  apiKey: process.env.NOUTER_PLATFORM_API_KEY,
  baseURL: process.env.NOUTER_PLATFORM_BASE_URL,
});
const files = [{ path: "SKILL.md", content: new TextEncoder().encode(skillMarkdown) }];
const page = await client.platform.skills.list({ source: "custom", limit: 20 });
const skill = await client.platform.skills.retrieve(page.data[0]!.id);
const versions = await client.platform.skills.versions.list(skill.id, { limit: 20 });
const latest = await client.platform.skills.versions.retrieve(skill.id, "latest");
const created = await client.platform.skills.create({ files });
const version = await client.platform.skills.versions.create(created.id, { files });
// The zip comes back as the raw Response: read or cancel its body.
const zip = await client.platform.skills.versions.content(created.id, version.id);
await client.platform.skills.delete(created.id);
```

The CLI exposes the same cycle from a directory or a `.zip`:

```sh
nouter-platform skills create ./skills/summarize-reports
nouter-platform skills versions create <skill-id> ./skills/summarize-reports
nouter-platform skills versions download <skill-id> latest -o summarize-reports.zip
```

`download` is the name of the reference CLI for the route's `content`, and the archive it writes is a package that
`skills create` and `skills versions create` accept again.

## API routes

All of these are in `api/openapi.yaml` and use the stable form, with no beta header. `DELETE` on a skill deletes it
and every version.

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/skills` | `skills:read` |
| `POST` | `/v1/skills` | `skills:write` |
| `GET` | `/v1/skills/{skillId}` | `skills:read` |
| `DELETE` | `/v1/skills/{skillId}` | `skills:admin` |
| `POST` | `/v1/skills/{skillId}/versions` | `skills:write` |
| `GET` | `/v1/skills/{skillId}/versions` | `skills:read` |
| `GET` | `/v1/skills/{skillId}/versions/{version}` | `skills:read` |
| `GET` | `/v1/skills/{skillId}/versions/{version}/content` | `skills:read` |

## Pitfalls

- The `name` in the frontmatter is the one `apply` compares; a console `display_name` that differs makes a second
  skill.
- A new version replaces the whole file set; send every file again, not just the changed one.
- The exclusions have no opt-in: rename a file you really need instead of expecting a flag.
- A symlink is skipped, not followed: copy the file into the package if it belongs there.

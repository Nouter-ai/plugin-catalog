# Skills as directories

A skill is a directory with a `SKILL.md` at its root and any scripts or resources it needs. `apply` publishes it
under `/v1/skills`; the lockfile follows it by directory path, and a second run without changes does not create a new
version.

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

The CLI validates the same rules before the credential and before any request, with the server's texts: the name
(lowercase letters, digits and hyphens only, up to 64 characters, without `anthropic` or `claude`), the description
(not empty, up to 1024 characters, without XML tags) and valid UTF-8 frontmatter. A package the server would reject is
rejected locally, so `skills create`, `skills versions create` and `apply --dry-run` fail before the first request.

The directory you pass is the root of the package: each file goes with its relative POSIX path, without a top-level
folder. A new version is a complete snapshot, not a delta, so a file you omit in the next upload is not carried
over.

## Publish it

```sh
nouter-platform apply ./skills/summarize-reports --dry-run
nouter-platform apply ./skills/summarize-reports --yes
```

Pass files and directories as positional paths; `-f`/`--file` is an alias of the paths, in the order given. `-f -` is
rejected with 64 because a stdin document has no path for the lockfile. A directory with `SKILL.md` at its root is one
skill. A directory without `SKILL.md` is walked recursively for resources and skill directories, skipping unsupported
files. You can pass several paths in one invocation: `nouter-platform apply ./out ./out/skills/a ./skills/b`. Two
untracked files with the same kind and name in one run is an error before any request.

The lockfile `nouter-lock.json` tracks each skill by its directory path. On the first run it is written in the current
directory; later runs find it upward, or use `--lock-file <path>`. Before creating an untracked skill, `apply`
lists the `custom` skills of the organization, all pages, and compares each `display_name` with the `name` of the
frontmatter:

- No match: `+ <dir>  created    <skill-id>` (`POST /v1/skills`).
- One match: if it is already tracked in the lockfile, download its latest version and compare paths and bytes. Equal:
  `unchanged`, with no `POST`. Different: `~ <dir>  updated    <skill-id>`
  (`POST /v1/skills/{skillId}/versions`). The lockfile saves the new version id, a string, never a number. If it is
  not tracked, the plan blocks with `APPLY_ADOPT_REQUIRED`; `--adopt` adds the file to the lockfile without uploading
  anything, and the next run compares against the remote skill.
- More than one: an adoption error that lists the ids and versions and writes nothing, because `display_name` is not
  unique and `apply` does not guess.

The plan asks `(y)es / (n)o / (d)etails` in a terminal or accepts `--yes`. Without a terminal and without `--yes` it
exits 64 with `APPLY_CONFIRMATION_REQUIRED`. A resource edited or deleted outside the files blocks the plan unless
`--force` is passed; deleting the skill directory leaves the skill with a warning until `--prune`, which deletes it
(`DELETE /v1/skills/{skillId}`) and removes its lockfile entry.

`--dry-run` prints the same `would create`, `would update` and `would leave … unchanged` lines and exits 0 even when
the plan is blocked. It downloads the latest version to compare, which is a `GET`, and sends no `POST`. After each
skill it adds a `weight:` line with the uncompressed size, the largest file and whether the package passes the
256 KiB per-file cap and the 30 MiB ceiling;
after an agent it adds the sum of its custom skills that are in the apply against the 1 MiB session budget, saying how
many it could not measure; with no measured custom skill it says `could not check` instead of `fits`. In `--dry-run`,
crossing a cap is a notice, not an error: the exit stays 0. A real `apply` rejects locally a skill package of more
than 30 MiB (31,457,280 bytes) uncompressed before any request, with the same message and exit 1 as `skills create`
and `skills versions create`.

```text
would create skill "summarize-reports"
  weight: 120 KiB (largest file 40 KiB); 0 files over the 256 KiB per-file cap; fits the 30 MiB package ceiling
would create agent "reviewer"
  custom skills: 300 KiB (2 in this apply); fits the 1 MiB session budget
```

A server failure prints the HTTP status and the stable `error_code`, never the package body; a 413 on an upload (what
the server would answer if a package over 30 MiB reached it) says the package exceeds the server's per-request limit,
with the request id. `apply` has no `--json`.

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

The exclusions run before the limits, over what is actually uploaded: 500 files, 32 MB per file and 30 MB in total
(uncompressed). Those are the compiler's ceilings. Every upload is one multipart request and the edge accepts at most
30 MiB uncompressed per package; the multipart envelope (up to 1 MiB) does not count against that limit, so a package
over 30 MiB would fail with a 413 `request_too_large` even when each file is under 32 MB; the CLI cuts locally before
the request in `apply`, `skills create` and `skills versions create`. File uploads under `/v1/files` keep their own
25 MiB limit. A `node_modules` with many files does not make the run fail; it is excluded. Each
excluded path and its reason go to `stderr`, and its content is never read or printed.

## The `display_name` the console sets

The console pre-fills `display_name` with the `name` of the frontmatter, but it is editable. On create `apply`
matches the frontmatter `name` against `display_name`, so a skill saved with a different `display_name` is not
recognized and gets a second skill. `--adopt` matches an untracked skill directory by `display_name`; after adoption,
and for every resource created by `apply`, the lockfile path is what identifies it. Create the skill from its directory
with `apply`, keep the two names equal, or adopt the existing one.

## From the SDK

`client.platform.skills` types the nine methods below. No call sends a beta header: the whole surface uses the
stable form, with `skver_…` version ids, `source` as an object and `latest` resolved by the route. The `POST`s keep
`maxRetries: 0`, and an error is a `PlatformApiError`. `GET /v1/skills` accepts `source` only as `custom`,
`anthropic`, `anthropic_example` or `plugin`; any other value answers 400 `invalid_request_error`. `skills list
--source` passes it through: for a source this CLI version does not know it warns on stderr and sends it anyway.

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
await client.platform.skills.versions.delete(created.id, version.id);
await client.platform.skills.delete(created.id);
```

The CLI exposes the same cycle from a directory or a `.zip`:

```sh
nouter-platform skills create ./skills/summarize-reports
nouter-platform skills versions create <skill-id> ./skills/summarize-reports
nouter-platform skills versions download <skill-id> latest -o summarize-reports.zip
nouter-platform skills versions delete <skill-id> <version> --yes
```

`skills create` lists the `custom` skills of every page before the upload and compares the same value `apply` does:
the `--display-name`, or the `name` of the `SKILL.md` when the flag is absent. A match stops the upload with
`SKILL_NAME_CONFLICT` (exit 1, and `error.code` under `--json`) and names the skill id to add a version to with
`skills versions create <skill-id> <path>`; `--allow-duplicate-name` skips the comparison. A failed list also stops
the upload, with the read message, because the check can't tell whether the name is taken.

`download` is the name of the reference CLI for the route's `content`, and the archive it writes is a package that
`skills create` and `skills versions create` accept again. `skills versions create` reads `versions/latest` before the
upload and stops locally when its `name` differs from the local `SKILL.md`; a skill without versions skips the
comparison and lets the upload decide. `skills versions download` refuses an `-o` destination that is a symlink before
the request, and the check looks at the destination itself, not the parent directories.

`skills versions delete <skill-id> <version> --yes` deletes one version by its `skver_…` id; `latest` is rejected
before the request, and the only version of a skill answers 400, so upload a new version or delete the skill instead.
It needs `skills:admin`, a CLI session asks to confirm it's you, and `--json` prints the deleted object.

`skills delete --yes` lists the agents that use the skill, with `agents list`, before deleting: one line per agent on
stderr, because a deleted skill leaves them without it and without an error. The walk is one request per page, and
archived agents are not checked because `agents list` leaves them out. Without `--yes` the same list comes before the
usage error, and no `DELETE` is sent. `--json` keeps the deleted object on stdout.

## Use a skill from an agent

An agent names a skill in its `skills` list. The list is the reference API's: `type` is `custom` or `anthropic`,
`skill_id` is the `skill_*` returned when a custom skill was created (or the alias of a built-in), and `version` is
optional and defaults to `latest`.

In an `apply` document, a custom skill is recommended as a relative path (or glob) to its skill directory in the
agent's `skills` list; `apply` publishes it first and replaces the path with `{type: custom, skill_id, version}` pinned
to the applied version. Naming it by its display_name with a sibling `name` instead of `skill_id` is still accepted as
a legacy form: `name` is a field of the document, not of the API, and `apply` replaces it with the `skill_*` id before
sending the body. The two fields are exclusive and only a custom skill takes `name`. See
[Publish and apply](#publish-and-apply) for the versions.

```yaml
type: agent
name: reviewer
model: <model-id>
skills:
  - type: custom
    skill_id: skill_01J9F3K2M8
    version: latest
  - type: anthropic
    skill_id: xlsx
mcp_servers:
  - type: url
    name: docs
    url: <the MCP server URL>
    tools:               # an extension of Nouter: the class of each tool
      - name: search
        class: read
tools:
  - type: agent_toolset_20260401
  - type: mcp_toolset
    mcp_server_name: docs
_oma:                    # an extension of Nouter
  policy:
    tools:
      allow: [skill, mcp__docs__search]
metadata:                # an extension of Nouter
  skill_mount: tool_result
```

`_oma.policy.tools.allow` is an extension of Nouter: the reference API does not have a policy or a tool `skill`, so
it uses the skills automatically when they are relevant. It is a top-level field of the document and never a key
under `metadata`, which is string to string: `metadata._oma` is not a form the API accepts. Without `allow`, every
tool that `deny` does not name passes. `metadata.skill_mount` is another extension of Nouter: the reference API does
not have it either, and it is the plain string `metadata.skill_mount`, not `metadata._oma.skill_mount`. `skill` is a
read tool; in the `tool` and `tool_result` modes, the agent only reaches the skills when the policy offers it.

An agent with `skills` must include `agent_toolset_20260401` in its `tools`, or the skills do not load: built-in
tools, including the `skill` and `read` tools that serve a skill body, turn on only with that explicit toolset. The
create succeeds without it (no 400); the session just runs without the skills.

Each server in `mcp_servers` needs its `mcp_toolset` in `tools`; without it, the create gives 400. The name in
`allow` is the runtime's full name, `mcp__<server>__<tool>`, with the server's `name` as written in `mcp_servers`:
there are no wildcards, and each tool goes in its own entry. An external-facing agent (`end_user`) only lets through
tools of class `read` or `draft`, and an MCP tool without a declared class counts as `write`, so it stays blocked even
when `allow` names it: declare its class in `mcp_servers[].tools[]`.

The same body with the SDK, with the `client` of [From the SDK](#from-the-sdk):

```ts
import type { PlatformAgentCreateParams } from "@nouter/platform";

const body: PlatformAgentCreateParams = {
  name: "reviewer",
  model: "<model-id>",
  skills: [
    { type: "custom", skill_id: "skill_01J9F3K2M8", version: "latest" },
    { type: "anthropic", skill_id: "xlsx" },
  ],
  mcp_servers: [
    { type: "url", name: "docs", url: "<the MCP server URL>", tools: [{ name: "search", class: "read" }] },
  ],
  tools: [{ type: "mcp_toolset", mcp_server_name: "docs" }],
  metadata: { skill_mount: "tool_result" },
  _oma: { policy: { tools: { allow: ["skill", "mcp__docs__search"] } } },
};
const agent = await client.beta.agents.create(body, beta);
```

`beta` is the beta header object of [resources](resources.md#read-them-from-the-sdk). `_oma` is part of the SDK's
type; the body is annotated so the entries of `skills` keep their literal `type`.

### Publish and apply

A custom skill can be published in the same run that creates the agent that names it: put the relative path to its
skill directory in the agent's `skills` list, or a glob of skill directories. `apply` publishes the skills before the
agents, resolves each path to the `skill_*` id and pins the version. A legacy `name` (the frontmatter `display_name`)
resolves against the plan or the organization the same way. Without `version`, the reference is pinned to the version
the run publishes, or to the current one when the plan does not publish the skill; `latest` floats and the server
resolves it on every turn; an explicit `skver_…` pins that version. A `skill_id` entry without `version` is not
pinned: it keeps the server's default, `latest`. The same files on a second run print `unchanged`. A path or glob
that matches no skill, or a name that is neither in the plan nor in the organization or matches more than one skill,
is a validation error with exit 1 and no writes.

A `skill_id` where a `name` belongs gets a warning on stderr, in the dry-run and in the apply, and is sent as
written: the API expects the `skill_*` id, and a session with a sandbox fails the turn with
`Managed Skill <id> was not found` when it does not exist. The `--dry-run` shows, under the agent line, what each
name resolves to.

```sh
nouter-platform apply ./skills/summarize-reports ./agents/reviewer.yaml --dry-run
nouter-platform apply ./skills/summarize-reports ./agents/reviewer.yaml --yes
```

Each path is a file or directory: see [the directory](#the-directory) for what a skill directory is.

### The five mount modes

`metadata.skill_mount` chooses how the skill reaches the model:

- `progressive` (default): the skill is a directory in the sandbox and the system lists its name and description;
  the body is read when the turn needs it.
- `budgeted`: like `progressive`, but the list spends at most a share of the context (the runtime's default is 0.02)
  and the rest goes to `tool_search`.
- `tool`: the system lists the ids and the tool `skill` returns the `SKILL.md`.
- `tool_result`: like `tool`, and the body travels as the tool result; it is the mode of an `end_user` session
  without a sandbox.
- `inline`: the whole `SKILL.md` goes to the system; it is the only opt-out of the `tool_result` of an `end_user`.

`progressive` is the default, and an unknown value is treated as `progressive`. An `end_user` session without a
sandbox uses `tool_result` for every mode except `inline`, declared or not; the mount happens only if the policy
allows the `skill` tool. Without that permission, the session loads the skills inline without an error, and `apply`
warns about it.

An `anthropic` skill executes code: in a session without a sandbox it fails with `anthropic_skill_not_supported`.

`apply` warns, by `stderr` and with exit 0, when a custom skill will load inline because
`_oma.policy.tools.allow` does not include `skill` (or `deny` names it), and when `metadata.skill_mount` is outside
the five values. The warning exists since 0.10.1 and only reads the document you apply: on an update, `_oma` and
`metadata` merge, so a document that omits `_oma` keeps the stored policy, which may close `skill`, and the warning
does not show.

### A custom skill that no longer exists

Deleting a skill does not touch the agents and sessions that reference it; the reference stays and is rejected where
it is resolved:

- Creating or updating an agent (`POST /v1/agents`, `POST /v1/agents/{agentId}`) and creating a session
  (`POST /v1/sessions`) return 400 `invalid_request_error` with `error_code` `skill_not_found` (the skill does not
  exist in the workspace) or `skill_version_not_found` (the pinned version does not exist); the message names the id.
  An agent update that does not send `skills` is not checked, so you can still edit the agent and remove the skill.
- The next turn of a session created before the delete ends with a `session.error` of type `unknown_error`,
  `retry_status: { "type": "exhausted" }` and the message `Managed Skill <id> was not found` (or `<id>@<version>`);
  the turn does not reach the model.
- A new run of a deployment with the missing skill ends with `error.type: "skill_not_found_error"`.
- To find who uses a skill, call `GET /v1/agents?include_archived=true` and read `skills` in each agent's current
  version (`agents list` leaves archived agents out); a session or deployment pinned to an older agent version can
  still fail.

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
| `DELETE` | `/v1/skills/{skillId}/versions/{version}` | `skills:admin` |
| `GET` | `/v1/skills/{skillId}/versions/{version}/content` | `skills:read` |

## Pitfalls

- On create, the `name` in the frontmatter is the one `apply` compares against `display_name`; a console
  `display_name` that differs makes a second skill unless you adopt it with `--adopt`. After that, the lockfile path
  identifies the skill.
- A new version replaces the whole file set; send every file again, not just the changed one.
- The exclusions have no opt-in: rename a file you really need instead of expecting a flag.
- A symlink is skipped, not followed: copy the file into the package if it belongs there.
- Deleting the only version of a skill gives 400; upload a new version or delete the skill. `latest` is not accepted
  when deleting a version.

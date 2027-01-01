# Resources as files

`apply` takes six kinds: `agent`, `environment`, `vault`, `memory_store` and `deployment` as YAML, JSON or Markdown
documents, and `skill` as a directory with `SKILL.md`. Each file is tracked by path in `nouter-lock.json`, written
beside the project on the first run and committed with the documents; a resource the files do not name stays in place
unless you pass `--prune`. Start with `--dry-run`, read the plan, confirm in a terminal or pass `--yes`, then apply.
Vault credentials are not declared in a document: create them with `vaults credentials create`.

## Agent and environment documents

An environment is the sandbox the agent runs in. This one is a cloud sandbox with limited networking:

```yaml
apiVersion: platform.nouter.ai/v1
type: environment
name: acme-support
config:
  type: cloud
  networking:
    type: limited
    allowed_hosts: []
```

An agent names the environment implicitly through the session; here it brings a model, a system prompt and an MCP
server whose token comes from the process:

```yaml
apiVersion: platform.nouter.ai/v1
type: agent
name: acme-support
model:
  id: claude-sonnet-4-5
  effort:
    type: high
  speed: standard
system: You answer questions about Acme orders.
mcp_servers:
  - type: stdio
    name: orders
    command: /usr/local/bin/orders-mcp
    args: ["--stdio"]
    env:
      ORDERS_API_TOKEN: "${ORDERS_API_TOKEN}"
tools:
  - type: agent_toolset_20260401
  - type: mcp_toolset
    mcp_server_name: orders
```

All five resource documents (`environment`, `agent`, `vault`, `memory_store` and `deployment`) accept
`apiVersion: platform.nouter.ai/v1`; without it a document is read as `v1`, and another version fails before any
write. A `skill` directory does not carry `apiVersion`. The documented type field is `type`; `kind` is accepted for
compatibility, and if both appear and disagree the command fails. A foreign `kind` such as `kind: Deployment` in a
Kubernetes manifest is skipped while walking a directory and is an error when you name the file.

The type is inferred from `type` (or `kind`), then from the direct parent directory (`agents/`, `environments/`,
`memory_stores/`, `deployments/`, `vaults/`), then from a file-name prefix such as `environment_staging.md` (`vault`
is not inferred from a name). A named Markdown file that matches none is an agent; a named YAML or JSON file that
matches none is an error. A directory walk skips unmatched files. Each file declares one resource; several YAML
documents in one file exit 64.

A `.md` resource file has optional YAML frontmatter and prose. The prose becomes `system` of an agent, `description`
of an environment or memory store, or the initial `user.message` of a deployment. A vault Markdown file cannot have
prose, and declaring `system`, `description` or `initial_events` in the frontmatter when there is prose is an error.

`model.effort.type` is one of `low`, `medium`, `high`, `xhigh` or `max`; `model.speed` is `standard` or `fast`. The
model id must be one the organization's model catalogue serves, or a model alias from the catalogue; there is no fixed
list, and an alias is saved as its canonical `model_id`. `model` is required when creating an agent (`POST /v1/agents`
without it returns 400 `model_required`), and an agent or update with a model the organization cannot use returns 400:
`model_not_enabled` when the model is not enabled for the organization, and `model_card_not_configured` when it is
retired, with no default model fallback. Creating an agent with `POST /v1/agents` in a context without a workspace
project answers 400 `agent_project_required`.

## Apply, plan and rotate

Export the `ci` key and the token the file references, then run the plan:

```sh
nouter-platform apply ./acme --dry-run
nouter-platform apply ./acme --yes
nouter-platform agents list --json
nouter-platform agents get <agent-id>
nouter-platform environments list --json
nouter-platform environments get <environment-id>
```

`agents get` prints `Archived:` with the archive date, or `-` while the agent is active.

`--dry-run` shows what would change, including the servers the file removes. Paths are positional; `-f`/`--file` is
an alias of the paths, and you can repeat or mix both in the order given. `-f -` is rejected with 64: a document from
stdin has no path for the lockfile. A directory is walked recursively: `.yaml`, `.yml`, `.json` and `.md` resources
and skill directories are loaded, unmatched files and `.git`/`node_modules` are skipped, and a referenced resource is
applied before the resource that refers to it. Every document and variable is validated before the first write; if a
server fails, the resources already applied keep their status, the lockfile is updated after each success, the rest
are reported as `not applied` and the command exits 1. Run it again to finish. In the result, each created or updated
resource prints `+ <path>  created    <id>` or `~ <path>  updated    <id>`; unchanged resources keep their
`unchanged` line.

The plan is read-only. In a terminal it asks `(y)es / (n)o / (d)etails`; `--yes` confirms without asking. Without a
terminal and without `--yes`, it prints the plan and exits 64 with `APPLY_CONFIRMATION_REQUIRED` and the exact command
with `--yes` (it never repeats a credential). `--dry-run` exits 0 even when blocked and writes nothing, including the
lockfile. `--verbose`/`-v` adds unchanged resources and full values, with secrets redacted.

## Lockfile, external changes and adoption

`nouter-lock.json` is created in the directory where the first run starts; later runs search upward, or use
`--lock-file <path>`. Its keys are normalized POSIX paths starting with `./`, relative to the lockfile directory. It
stores `version: 1`, `origin` (`base_url`, `organization_id`, `workspace_id`), and for each resource `kind`, `id`,
`version`, `hash`, `stamp` and `fields`. `hash` fingerprints the canonical body sent before `${NAME}` values are
resolved; in a skill it includes file names and contents. `fields` lists top-level field names and `metadata` keys
that the file declared, never values. The file is written atomically after each successful create or update. A
different origin blocks the plan before any write.

With no paths, `apply` reconciles the files the lockfile tracks. A terminal also lists untracked resource files under
the lockfile directory and offers to add them; `--yes` or no terminal reconciles only tracked files and prints a
warning on stderr with the skipped list (or why the directory could not be inspected). No paths and no lockfile exits
64. Run one `apply` at a time per workspace and repository: two concurrent runs are not coordinated.

Before applying, the current server state is compared with the lockfile: the version for agents and skills,
`updated_at` for the rest (pausing or unpausing a deployment is an external change). A resource edited, archived or
deleted outside the files blocks the whole plan with `This plan cannot be applied:` and exit 1. `--force` overwrites
the edit or creates a replacement for an archived or deleted resource; it never unpauses a deployment. A deleted
tracked file leaves its resource with a warning; `--prune` archives it (deletes a skill) and removes its lockfile
entry. If the file and the resource were both removed outside apply, the warning says the resource was archived or
deleted and `--prune` only removes the lockfile entry. `--prune` runs from the resource that uses another to the used
one: deployments, agents, skills, environments, vaults and memory stores. If the lockfile cannot be written after a
change, the applied resources are printed and the error names the resource and its id that was not recorded; use
`--adopt` to record it. A resource that changes after the plan is confirmed fails with "changed while this plan was
waiting; run apply again"; `--force` re-reads it and retries by id. Renaming a file declares a new resource and leaves
the old one until `--prune`.

An untracked file that matches an existing untracked resource of the same kind and name blocks the whole plan, with or
without a lockfile, exits 1 with `APPLY_ADOPT_REQUIRED`, and names the files and resources; `--yes` does not bypass it.
With `--dry-run` the blocked plan exits 0. `--adopt` adopts untracked files that match exactly one existing untracked
resource of the same kind (`name` for agents, environments, deployments and memory stores; `name` against
`display_name` for vaults; `display_name` for skills). More than one candidate fails with `APPLY_ADOPT_AMBIGUOUS` and
lists IDs and versions. `--adopt` only writes the lockfile, keeps existing entries, reports nonmatches as `new` without
creating them, asks for confirmation or `--yes` (without a terminal it exits 64 with `APPLY_CONFIRMATION_REQUIRED`),
and `--dry-run` writes nothing. When nothing matches it prints `No resources adopted.` and does not create a lockfile.
It records the current remote version and the hash of the canonical remote state; the next run compares each file with
the remote resource and shows `update` for differences.

## What the file replaces and what it merges

- `mcp_servers`, `tools` and `skills` of an agent, its `model`, and the `config` of an environment are **replaced
  whole**: what the file sends is the whole value. A list the file omits is cleared, so send the full list.
- Built-in tools turn on only with an explicit `agent_toolset_20260401` entry; `tools: []` (or omitting the list on a
  new agent) means no built-in tools, and a toolset's `default_config` and `configs` decide which built-ins stay on.
  With `skills`, include `agent_toolset_20260401` or the skills do not load: the `skill` and `read` tools that serve
  a skill body are built-in tools.
- An agent accepts up to 20 `mcp_servers`, each with a `name` of 1 to 255 characters and a `url` of up to 2048
  characters; the CLI does not duplicate those limits, and the server rejects anything over them with a 400 it prints
  as it comes.
- `metadata` and `_oma` **merge**: a key the file never set is kept, and `null` removes it. A `metadata` key that was
  set through apply and removed from the file is sent as `null`.
- A resource the file does not name stays in place with a warning; `--prune` archives it (deletes a skill). Renaming a
  resource creates another one and leaves the old one until `--prune`.

Deleting a field that was set through apply clears it on the resource if the API allows it: `description` and
`system` go as `null`, lists such as `tools`, `mcp_servers`, `skills`, `resources` and `vault_ids` go as `[]`, and a
metadata key goes as `null`. The plan shows it as `(clear)`. A field never set through apply, or one the API cannot
clear (such as an agent's `model` or `_oma`), keeps its value and prints a warning. An environment `config` that omits
`networking` (or `packages`) keeps the stored one, and so does `config: null`. To go back to a default, write the
default itself, for example `networking: { type: unrestricted }`; omitting it changes nothing.

The engine limits answer 400 `invalid_request_error` with
`error.details.error_code: "environment_limits_not_supported"` for an unsupported network or no network, also through
`/openai`; package, host or package-manager problems do not carry that code. `_oma.sandbox_image` was removed: sending
it is a 400 naming the field. In
`/v1/environments` a body without `networking` is stored as `limited` with `allowed_hosts: []`; through `/openai` the
absence of `network` is sent as `unrestricted` and answers 400.

## File references

In the text values of the five non-skill resource documents (`agent`, `environment`, `vault`, `memory_store` and
`deployment`), after parsing, a string that starts with `@` is replaced by the content of a local file. Maps and
arrays are walked, keys are not expanded, an `@` in the middle of the text is not a reference, and the content read is
data: it is not parsed again and nested references are not expanded. Skill directories (`SKILL.md`) are not documents
and are not expanded, nor are the documents of `trigger-events` and `sessions`, or any flag.

```yaml
system: "@./prompts/researcher.txt"     # text, or base64 if the file is binary
metadata:
  logo: "@data://./logo.png"            # base64 even when the file is text
  bio: "@file://./bio.txt"              # text; a binary or invalid UTF-8 is an error
```

`@<path>` sends the text when the bytes are valid UTF-8 without NUL and base64 otherwise; `@file://<path>` forces
text and `@data://<path>` forces base64. Text is sent as is, without trimming or normalizing line endings. The rest
after the prefix is the path: a scheme such as `https:` or `http:` after `@` is not a URL, it is a local path that
fails if the file does not exist, and no scheme makes a request. A string that starts with `\@` keeps a literal `@`
(`"\\@user"` in double-quoted YAML or JSON, `\@user` in single quotes or plain YAML); `@`, `@file://` and `@data://`
alone are validation errors.

Relative paths resolve from the real directory of the document. The project tree is the root of the worktree that
holds the document (the first ancestor with `.git`, file or directory), or the document's directory outside a repo.
The real path of the target must be inside the real path of that root: `..` out of the tree, an absolute path outside
and a symlink that points outside are rejected before reading; a symlink inside is followed.
Only regular files are read (a directory, a FIFO, a device, a broken symlink or a cycle is an error); `~` and
environment variables are not expanded.

Each file can be up to 1 MiB (1,048,576 bytes) and the references of one `apply` run up to 4 MiB in total, counted on
the file bytes before base64; more is a validation error with exit 1 before any request. The expansion runs before the
validations and the plan, so `--dry-run` and errors see the expanded content; an error names the document and the
field, never the content or the expanded value; warnings and plan details redact the expanded values they show
(values shorter than 4 characters are not matched by value), and `--dry-run` prints no content values (a resource
`name` is its identity and is shown as usual). An agent `env` still requires `${VAR}` or `"***"` (an expanded literal
is rejected without printing it).

`@path` in an `apply` document can read any file inside its project tree: only apply documents whose file references
you trust.

## From the CLI

`environments create` and `environments update` are the imperative path for one environment; `apply` is the declarative
path for a repository of documents and reconciles by lockfile path. Use the two commands for a one-off change:

```sh
nouter-platform environments create --name acme-support --config '{"type":"cloud"}'
nouter-platform environments update env_123 --description 'Support sandbox'
nouter-platform environments update env_123 --remove-metadata owner --json
```

Both take `--body <path|->`, the body of the route (not an `apply` document): the flags win over its keys. `--config`
is a JSON object with a `type` of `cloud`, `self_hosted` or `none` (or `null`), and `update` replaces the whole config;
in Nouter, `update --config null` resets it to `cloud` instead of keeping the stored one. `--metadata` merges key by
key over the `metadata` of `--body`, and the flag wins on a shared key. `--metadata k=` stores the empty string, so a
key is deleted only with `--remove-metadata` (or `--clear-description` and `--clear-scope` for the other fields). The
server validates the limits: environment `--name` takes 1 to 256 characters and `--metadata` holds at most 16 pairs,
keys of 1 to 64 and values up to 512 characters; the 16-pair cap is the server refinement of the contract, not a
constraint in `openapi.yaml`.

Environment names are not unique: two creates with the same name coexist, and `apply` updates the environment its
lockfile tracks; `--adopt` matches an untracked file by name against an existing untracked environment. The two
write commands don't retry; a create that failed without an HTTP status may have created the environment, so read it
with `environments get` before retrying. Server errors are printed as they come (`describeApiFailure`), with no
translation. Routes and scopes are in [API routes](#api-routes).

## Secrets never go in the file

`${NAME}` interpolation works only in `mcp_servers[].env` and `_oma.acp.agent.env`, and it reads `NAME` from the process
environment. Every value of one `env` must be a `${NAME}` reference or every value must be `"***"`; a literal value is
rejected. The API never returns the value: responses show `"***"`. Putting the secret in the file, in `argv` or in git
is the mistake this rule prevents.

The `env` is not part of the version comparison. To rotate a token whose definition did not change, put the new value in
the environment and run `apply` again with `--rotate-secrets`; it prints `~ <path>  updated    <id>` and never prints
the value.

## Agent versions

Every real change creates a new agent version; a run without changes leaves the agent as it was. A session pins the
version it opened with (`agent.version`), and the history is in the versions route below. `_oma.retention` no longer
exists: sessions have no automatic expiry, and sending it gives 400 `invalid_body`; remove it from the agent file.

## Use a skill from an agent

An agent's `skills` list carries `{type, skill_id, version}`. In an `apply` document, a custom skill can be named
by its display_name with a sibling `name` instead of `skill_id`: the CLI publishes the skills before the agents and
replaces the name with the id and the version. The permission of the tool `skill` goes in
`_oma.policy.tools.allow`, at the top level of the document and never under `metadata` (which is string to string),
and the mount mode goes in `metadata.skill_mount`; both are extensions of Nouter. Pass the skill directories and the
agent files as paths in the same apply. See
[skills](skills.md#use-a-skill-from-an-agent) for the full section.

## Delegate to other agents

An agent delegates to other agents by naming them in its `multiagent` block. In an `apply` document, the entries of
`subagents.predefined_agents`, `workflows.predefined_agents` and `multiagent.agents` can be relative paths to agent
files; the CLI applies the referred agents first and replaces each path with `{type: agent, id, version}` pinned to the
applied version. A `self` entry, an advisor or a direct `agent_…` ID stays as written. A cycle of agent paths is an
error before any request. With `multiagent_20261001`, the roster goes in `subagents.predefined_agents` and workflows
are off:

```yaml
multiagent:
  type: multiagent_20261001
  subagents:
    type: enabled
    inline_agents: { type: disabled }
    predefined_agents:
      - { type: agent, id: agent_01J9F3K2M8 }
  workflows: { type: disabled }
```

`coordinator` declares the whole roster in one `agents` list (1 to 20 entries; at most one `self` and one `advisor`):

```yaml
multiagent:
  type: coordinator
  agents:
    - { type: agent, id: agent_01J9F3K2M8, version: 2 }
    - { type: self }
    - { type: advisor, model: claude-opus-5-5 }
```

A `coordinator` replaces the whole block on `POST /v1/agents/{agentId}`, stores `inline_agents` and `workflows`
disabled (and `subagents` disabled when the roster has only an advisor), and the agent response returns
`{type: "coordinator", agents: [...]}` with resolved references and the advisor last. A referenced member must exist,
not be archived and have no `multiagent` of its own. The full section is in
[the multiagent guide](https://github.com/Nouter-ai/platform/blob/main/docs/integration/multiagent.md). See
[skills](skills.md#use-a-skill-from-an-agent) for the skills list.

## Read them from the SDK

The CLI lists and shows; the SDK reads the full definition. The official Managed Agents tree is under `client.beta`,
with the beta header:

```ts
import { NouterPlatform } from "@nouter/platform";

const client = new NouterPlatform({
  apiKey: process.env.NOUTER_PLATFORM_API_KEY,
  baseURL: process.env.NOUTER_PLATFORM_BASE_URL,
});
const beta = { headers: { "anthropic-beta": "managed-agents-2026-04-01" } };

const agent = await client.beta.agents.retrieve(agentId, {}, beta);
for await (const version of client.beta.agents.versions.list(agent.id, {}, beta)) {
  console.log(version.version);
}
const environment = await client.beta.environments.retrieve(environmentId, {}, beta);
```

## Vaults and credentials

A vault holds the credentials that a session or an integration uses; a vault can be ephemeral, and an ephemeral one
belongs to a session. The responses never return the secret, only the type and the fields that describe it. A vault can
also be declared in an `apply` document with `type: vault` (`kind` is accepted), `name` and optional `metadata`:
`name` matches an existing vault's `display_name` and is sent as `display_name`; a `display_name` field in the document
is ignored and `apply` warns about it on stderr. Only `type` (or its compatibility spelling `kind`), `apiVersion`,
`name`, `display_name`, `metadata` and `_oma` are allowed; any other field is rejected before any request, and the error
names the fields, not their values. `_oma` only takes `ephemeral`, a boolean (`false` removes the mark; write
`_oma: { ephemeral: true }` for a session vault). A `_oma` that is not an object, an unknown key under it or an
`ephemeral` that is not a boolean is rejected before any request, also with `--dry-run`, and the error names the keys,
never their values. Credentials are not part of the document, and the plan and errors never print their values. These
commands cover the thirteen routes:

| Command | What it does | Scope |
| --- | --- | --- |
| `nouter-platform vaults list [--include-archived]` | List the vaults up to `--limit` results (default 30; `--limit 0` reads every page) | `vaults:read` |
| `nouter-platform vaults get <vault-id>` | Show one vault, with its dates and `Ephemeral: yes` when it is | `vaults:read` |
| `nouter-platform vaults create --display-name <name>` | Create one; `--metadata` repeats `key=value` and `--ephemeral` marks a session vault | `vaults:write` |
| `nouter-platform vaults update <vault-id>` | Update the name or patch the metadata | `vaults:write` |
| `nouter-platform vaults archive <vault-id> --yes` | Archive one; irreversible and elevated | `vaults:admin` |
| `nouter-platform vaults delete <vault-id> --yes` | Delete one and its credentials; irreversible and elevated | `vaults:admin` |
| `nouter-platform vaults credentials list <vault-id> [--include-archived]` | List the credentials up to `--limit` results (default 30; `--limit 0` reads every page) | `vaults:read` |
| `nouter-platform vaults credentials get <vault-id> <credential-id>` | Show one credential by type, without its secret | `vaults:read` |
| `nouter-platform vaults credentials create <vault-id> --auth ./cred.json` | Create one from the `auth` JSON of the contract | `vaults:write` |
| `nouter-platform vaults credentials update <vault-id> <credential-id> --auth -` | Push a new token or patch the name and metadata | `vaults:write` |
| `nouter-platform vaults credentials archive <vault-id> <credential-id> --yes` | Archive one; irreversible and elevated | `vaults:admin` |
| `nouter-platform vaults credentials delete <vault-id> <credential-id> --yes` | Delete one; irreversible and elevated | `vaults:admin` |
| `nouter-platform vaults credentials mcp-oauth-validate <vault-id> <credential-id>` | Probe an `mcp_oauth` credential against its MCP server | `vaults:write` |

The flags that shape a write:

| Flag | Where | Effect |
| --- | --- | --- |
| `--auth <path\|->` | credentials create, credentials update | The `auth` object of the contract, from a file or stdin; never inline |
| `--display-name <name>` | vaults create, vaults update, credentials create, credentials update | The name, 1 to 255 characters |
| `--clear-display-name` | credentials update | Send `display_name: null` |
| `--metadata <key=value>` | vaults create, vaults update, credentials create, credentials update | Repeatable; merges key by key; at most 16 pairs, keys 1 to 64, values up to 512 characters |
| `--remove-metadata <key>` | vaults update, credentials update | Repeatable; sends `null` for each key |
| `--include-archived` | vaults list, credentials list | Include the archived ones |
| `--ephemeral` | vaults create | Mark the vault of a session with `_oma.ephemeral` |
| `--yes` | vaults archive, vaults delete, credentials archive, credentials delete | Confirm an irreversible write |

The `auth` type is one of `mcp_oauth`, `static_bearer`, `environment_variable` or `cap_cli`. `cap_cli` is an extension
of Nouter: the reference API does not have it, and `mcp-oauth-validate` rejects it with 400 because it is not an MCP
credential. The secret goes in the file or in stdin and never in `argv`:

```sh
nouter-platform vaults credentials create vlt_123 --auth ./cred.json
nouter-platform vaults credentials update vlt_123 vcrd_456 --auth - < ./cred.json
```

Create refuses a duplicate credential in the same vault (same MCP server URL or same `secret_name`) with 409
`vault_credential_duplicate` and `details.conflicting_credential_id`, the vault's active credential ceiling with 400
`vault_credential_limit_reached`, and a `cap_cli` credential whose `cli_id` the catalog does not accept with 400
`cap_cli_id_not_accepted` (its device flow rejects the same `cli_id` with that code before talking to the provider).
The update cannot change `auth.mcp_server_url` or `auth.secret_name`: 400 `vault_credential_field_immutable`. In
`vaults list`, a `created_after` or `created_before` that is not an ISO-8601 timestamp is 400 `invalid_timestamp`.

## Memory stores

A memory store keeps the memories of one agent or one project as plain UTF-8 files under `/`. Every write leaves a
version: `created`, `modified` or `deleted`, with the content, the actor and the date, so the store is a small audit
trail. A store can also be declared in an `apply` document with `type: memory_store` (`kind` is accepted), `name`,
optional `description` and `metadata`; `apply` tracks it by lockfile path and adopts an existing one by `name`. The
memories are managed with `memory-stores memories`.

```sh
nouter-platform memory-stores create --name notes --description "Project notes"
nouter-platform memory-stores memories create memstore_123 --path /notes/todo.md --content-file ./todo.md
nouter-platform memory-stores memories list memstore_123 --path-prefix /notes/ --depth 1
nouter-platform memory-stores memories get memstore_123 mem_456 --content
nouter-platform memory-stores memory-versions list memstore_123 --operation modified --since 2026-12-01
nouter-platform memory-stores memory-versions redact memstore_123 memver_789 --yes
```

The content enters by `--content` or by `--content-file <path|->`, and it is measured in UTF-8 bytes against 102,400
before the request; `--content ""` is a valid empty memory. `--content` stays in the shell history and shows up in
`ps`: for sensitive content, use `--content-file -`. On the way out, `--content` writes the bytes through a pipe
and the sanitized text in a terminal, and it is mutually exclusive with `--json`. A repeated path is a 409
`memory_path_conflict_error`, and a live head is a 409 `memory_version_live_head` when it is redacted.

| Flag | Where | Effect |
| --- | --- | --- |
| `--name <name>` | stores create, stores update | The name, 1 to 255 characters |
| `--description <text>` | stores create, stores update | Free text, up to 1,024 characters |
| `--clear-description` | stores update | Clears the description with `null` |
| `--metadata <key=value>` | stores create, stores update | Sets one metadata key; repeat it; at most 16 pairs, keys 1 to 64, values up to 512 characters |
| `--remove-metadata <key>` | stores update | Removes one metadata key; repeat it |
| `--include-archived` | stores list | Includes the archived stores |
| `--since <date>` / `--until <date>` | stores list, memory-versions list | Filter by creation date, `YYYY-MM-DD` or RFC 3339 |
| `--path-prefix <prefix>` | memories list | The prefix; it starts and ends with `/`, and it defaults to `/` |
| `--depth <n>` | memories list | `1` groups the deeper memories into `memory_prefix` rows |
| `--view basic\|full` | memories list, memory-versions list | Include the content; a full page holds 20 items |
| `--content <text>` / `--content-file <path\|->` | memories create, memories update | The new content; on create exactly one, on update at most one |
| `--path <path>` | memories create, memories update | The path; in the update it renames the memory |
| `--expected-content-sha256 <sha>` | memories update, memories delete | Make the write conditional; 64 lowercase hex characters |
| `--memory-id <memory-id>` | memory-versions list | Only the versions of this memory |
| `--operation <kind>` | memory-versions list | `created`, `modified` or `deleted` |
| `--api-key-id <api-key-id>` | memory-versions list | Only the versions written with this API key |
| `--service-account-id <service-account-id>` | memory-versions list | Only the versions written with this service account |
| `--session-id <session-id>` | memory-versions list | Only the versions written from this session |
| `--yes` | stores archive and delete, memories delete, versions redact | Confirm an irreversible write |
| `--json` | all fourteen commands | Print the raw object or list |

The routes, with their scope:

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/memory_stores` | `memory:read` |
| `POST` | `/v1/memory_stores` | `memory:write` |
| `GET` | `/v1/memory_stores/{memoryStoreId}` | `memory:read` |
| `POST` | `/v1/memory_stores/{memoryStoreId}` | `memory:write` |
| `DELETE` | `/v1/memory_stores/{memoryStoreId}` | `memory:admin` |
| `POST` | `/v1/memory_stores/{memoryStoreId}/archive` | `memory:admin` |
| `GET` | `/v1/memory_stores/{memoryStoreId}/memories` | `memory:read` |
| `POST` | `/v1/memory_stores/{memoryStoreId}/memories` | `memory:write` |
| `GET` | `/v1/memory_stores/{memoryStoreId}/memories/{memoryId}` | `memory:read` |
| `POST` | `/v1/memory_stores/{memoryStoreId}/memories/{memoryId}` | `memory:write` |
| `DELETE` | `/v1/memory_stores/{memoryStoreId}/memories/{memoryId}` | `memory:admin` |
| `GET` | `/v1/memory_stores/{memoryStoreId}/memory_versions` | `memory:read` |
| `GET` | `/v1/memory_stores/{memoryStoreId}/memory_versions/{memoryVersionId}` | `memory:read` |
| `POST` | `/v1/memory_stores/{memoryStoreId}/memory_versions/{memoryVersionId}/redact` | `memory:admin` |

A store that is mounted on a session appears in `sessions resources list` with its `memory_store_id`. Mounting one is
not a flag of `sessions resources add` yet: that command takes a workspace file with `--file-id`.

## Dreams

A dream reads one memory store and the sessions you give it, reorganizes the store, and leaves the result in place
(`update_existing`) or in another store (`create_new`, the server default). The five routes are in beta and the SDK
sends the `dreaming-2026-04-21` header. A dream starts `pending` or `running` and ends `completed`, `failed` or
`canceled`; a 409 means it is not terminal when archived or canceled.

```sh
nouter-platform dreams list --status completed --since 2026-12-01
nouter-platform dreams get drm_123
nouter-platform dreams create --memory-store-id memstore_123 --session-id ses_1 --session-id ses_2 --model claude-sonnet-4-5
nouter-platform dreams archive drm_123 --yes
nouter-platform dreams cancel drm_123
```

| Flag | Where | Effect |
| --- | --- | --- |
| `--include-archived` | list | Includes the archived dreams |
| `--status <status>` | list | `pending`, `running`, `completed`, `failed` or `canceled`; repeat it or use commas |
| `--since <date>` / `--until <date>` | list | Only dreams created after/before the instant (exclusive), `YYYY-MM-DD` or RFC 3339 |
| `--memory-store-id <id>` | create | Required: the store the dream reads and writes |
| `--session-id <session-id>` | create | Required: 1 to 100 sessions, no duplicates; repeat it |
| `--model <model-id>` | create | Required: the model that runs the dream |
| `--instructions <text>` | create | Free text that steers how the dream reads the sessions, 1 to 4,096 characters |
| `--output-behavior create_new\|update_existing` | create | Where the result goes; without it the server uses `create_new` |
| `--output-memory-store-id <id>` | create | With `update_existing` it is required and must equal `--memory-store-id` |
| `--yes` | archive | Confirm the archival; it can't be undone |
| `--json` | all five commands | Print the raw object or list |

The routes, with their scope:

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/dreams` | `memory:read` |
| `POST` | `/v1/dreams` | `memory:write` |
| `GET` | `/v1/dreams/{dreamId}` | `memory:read` |
| `POST` | `/v1/dreams/{dreamId}/archive` | `memory:write` |
| `POST` | `/v1/dreams/{dreamId}/cancel` | `memory:write` |

`archive` asks for `--yes` and, with a CLI session, for elevation. `create`, `archive` and `cancel` do not retry.

## User profiles

A user profile is one end customer of the workspace: the record the platform keeps for a person outside the
organization. `create` is get-or-create by `--external-id`: an existing customer comes back unchanged instead of
duplicated, and when its name differs from `--name` a warning on stderr points to `user-profiles update`; without
`--external-id` every create makes a new profile. `list` and `get` print `-` for a null `name`.

```sh
nouter-platform user-profiles create --external-id cust_1 --name Ada --relationship resold --metadata team=eu
nouter-platform user-profiles list --external-id cust_1 --enforcement-status unrestricted
nouter-platform user-profiles get uprof_123
nouter-platform user-profiles update uprof_123 --clear-relationship --remove-metadata team
nouter-platform user-profiles delete uprof_123 --yes
nouter-platform user-profiles create-enrollment-url uprof_123
nouter-platform user-profiles action-urls create uprof_123
```

The resource does not pin the legacy beta: without `user-profiles-2026-08-18` the profile comes back with
`external_user_details` and `enforcement_status` and without `trust_grants`. `get` prints both forms: the current one
reads `external_user_details.reference_id` and shows `Enforcement status`, and the legacy one reads `external_id` and
shows `Trust grant`.

`delete` requests the deletion; it does not delete on the spot. The server archives the profile and enqueues an
erasure, so the command prints the erasure request id and its status and says the erasure runs asynchronously. With
that request open, `get`, `update` and `action-urls create` answer 404 `user_profile_not_found`.

The two URLs are bearer credentials for one person: `create-enrollment-url` sends the person to the enrollment of
Claude Platform on AWS, and `action-urls create` signs the `enroll_end_user` action. They go only to the terminal,
never to a log, and only to the person the profile represents. A 404 `user_profile_enrollment_unavailable` means
enrollment is not enabled on the platform; a profile that does not exist is also a 404, and the message says which one
it is.

| Flag | Where | Effect |
| --- | --- | --- |
| `--external-id <id>` | list, create, update | The opaque id of the customer; in create it is required with `--relationship external` |
| `--name <name>` | create, update | The display name, 1 to 255 characters |
| `--access-type application\|passthrough` | create, update | The access type |
| `--relationship external\|resold\|internal` | create, update | The relationship with the customer |
| `--metadata <key=value>` | create, update | Sets one key with a non-empty value; repeat it; at most 16 pairs, keys 1 to 64, values up to 512 characters |
| `--remove-metadata <key>` | update | Deletes one key; this resource deletes with an empty value, not `null` |
| `--clear-external-id`, `--clear-name`, `--clear-access-type`, `--clear-relationship` | update | Send `null` in that field |
| `--include-archived` | list | Includes the archived profiles |
| `--order asc\|desc`, `--order-by created_at\|name` | list | The order of the page |
| `--enforcement-status <status>` | list | `unrestricted`, `pending`, `restricted` or `banned`; repeat it |
| `--yes` | delete | Confirm the erasure request |
| `--json` | all seven commands | Print the raw object or list |

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/user_profiles` | `sessions:read` |
| `POST` | `/v1/user_profiles` | `sessions:write` |
| `GET` | `/v1/user_profiles/{userProfileId}` | `sessions:read` |
| `POST` | `/v1/user_profiles/{userProfileId}` | `sessions:write` |
| `DELETE` | `/v1/user_profiles/{userProfileId}` | `privacy:write` |
| `POST` | `/v1/user_profiles/{userProfileId}/enrollment_url` | `sessions:write` |
| `POST` | `/v1/user_profiles/{userProfileId}/action_urls` | `sessions:write` |

`POST /v1/user_profiles/{userProfileId}/archive` exists in the contract but is outside this guide: the deletion is
requested with `delete`, which archives and enqueues the erasure.

## Service accounts and their workspaces

`service-accounts create` accepts `--description`; `service-accounts update` changes the name, the organization role
or the description (`--clear-description` clears it); `workspaces list|add|remove` manage the membership. The
membership is `{ workspace_id, is_default }`, without a workspace role, and `list` does not paginate: the route reads
one response, which `--limit` caps locally (default 30; `--limit 0` prints all). To create a workspace, add a service
account to it and set its monthly cap without creating any key, an elevated organization session (`login --admin`)
runs `workspaces create`, `service-accounts workspaces add` and `usage limits set --workspace-id <workspace-id>
--ws-month <usd> --yes`. Workspace levels need `--workspace-id`; without it a `ws_*` level exits 64 before the
network. The final developer key is created in the console by the client's person and kept in their own vault.

| Method | Path | Scope |
| --- | --- | --- |
| `POST` | `/v1/oma/service_accounts/{id}` | `service_accounts:admin` |
| `GET` | `/v1/oma/service_accounts/{id}/workspaces` | `service_accounts:read` |
| `POST` | `/v1/oma/service_accounts/{id}/workspaces` | `service_accounts:admin` |
| `DELETE` | `/v1/oma/service_accounts/{id}/workspaces/{workspace_id}` | `service_accounts:admin` |

The three writes need the credential of a person with `service_accounts:admin` and elevation: an organization session
(`npo_`, `login --admin`) passes it; an Admin API key or an organization-scoped API key does not pass the route's
person guard, a workspace session (`nps_`) gets 403 `organization_required`, and a service-account key or a federated
token gets 403 `admin_required`. Reads accept an organization CLI session, a cookie or an organization-scoped API key
with `service_accounts:read`; an Admin API key lacks that scope. A change that gives a workload organization admin
access gets 403 `console_required` and is made from the console. The removal also needs `--yes` because it revokes the
account's keys and tokens in that workspace.

## Workspaces

`workspaces list` follows the cursor up to `--limit` results (default 30; `--limit 0` reads every page).
The archived ones are hidden unless `--include-archived`; the Default is included unless
`--no-include-default` (`--include-default` is its explicit opposite, and the two are exclusive); `--q`
filters by search text and `--id` takes up to 100 ids, repeated or comma-separated.

`workspaces create` and `workspaces update` write one workspace with typed flags; the body only carries the fields
that were passed. `create` answers **201** and is the only workspaces write that does not ask for elevation.
`update` asks for step-up with a CLI session, and the Default only accepts the color and the tags.

```sh
nouter-platform workspaces create --name ci --display-color '#112233' \
  --allowed-inference-geos global,us --default-inference-geo us \
  --message-logs-retention-days 30 --tag env=ci
nouter-platform workspaces update wrkspc_123 --name ci-2 --clear-message-logs-retention --clear-tags
```

The fields are the name (1 to 255 characters), the display color (`#RRGGBB`), the inference residency
(`--allowed-inference-geos`, where `unrestricted` goes alone, and `--default-inference-geo`), the data retention
(`--message-logs-retention-days`, a positive integer that the deployment caps) and the
tags (`--tag key=value`, repeatable, and keys can't start with `anthropic`). The update adds the two clears:
`--clear-message-logs-retention` sends `null` so the workspace inherits again, and
`--clear-tags` sends `{}`. A clear and its value flag are mutually exclusive, and no clear exists for the name or the
color because the contract does not accept `null` there. `workspace_geo` is not a flag: the contract only accepts
`us` and it is immutable.

The update of the Default only accepts the color and the tags; the rest answers 409 `default_workspace_immutable`.
The residency and the retention can answer 409 `workspace_residency_conflict` and `workspace_retention_conflict`.
An organization session (`login --admin`) cannot send the residency or the retention: it gets 403
`organization_session_field_not_allowed`, and the command says to use an Admin API key
(`login --admin --api-key`) or the console.

The writes refuse with `invalid_workspace_name` (400, a name outside 1 to 255 characters),
`invalid_workspace_color` (400, not `#RRGGBB`), `invalid_workspace_tag` (400, a key that starts with `anthropic`),
`workspace_name_taken` (409, also the reserved name `default`, without distinguishing case) and
`workspace_limit_reached` (409, the organization reached `WORKSPACES_MAX_ACTIVE` active workspaces, 100 by default,
and the Default counts). A request that cannot create or repair the Default answers 500
`workspaces.default_missing`, and a deployment without the membership resolver answers 500
`workspaces.membership_unwired`.

| Method | Path | Scope |
| --- | --- | --- |
| `POST` | `/v1/oma/workspaces` | `org_workspaces:admin` |
| `POST` | `/v1/oma/workspaces/{id}` | `org_workspaces:admin` |

The purge of an archived workspace is requested with `POST /v1/oma/workspaces/{id}/purge`, with `confirm` equal to
the current workspace name; `GET` on the same path reads its status. It answers 202 while it runs and 200 once it
finished (completed or failed) and is idempotent. It refuses a workspace that is not archived with 409
`workspace_not_archived`, one archived for less than `WORKSPACE_PURGE_MIN_AGE_DAYS` (30 by default) with 409
`workspace_purge_too_soon`, a confirmation that does not match with 409 `confirm_mismatch`, and the Default with 409
`default_workspace_immutable`; a status read without a purge request is 404 `workspace_purge_request_not_found`.

## Workspace members

A workspace member is one person's access to a workspace, with one of four assignable roles: `workspace_admin`,
`workspace_developer`, `workspace_restricted_developer` or `workspace_user`. `workspace_restricted_developer` has the
same API scopes as `workspace_developer`; its limits are only in the console interface. The organization owner and
admin appear as `implicit` rows, and a row can
carry an `expires_at`; the CLI reads both and does not write an expiry. The five routes need an organization
credential: the session of `nouter-platform login --admin` (an owner or an admin is `workspace_admin` implicit),
which is saved in the `admin` profile without activating it, so use `--profile admin` or
`NOUTER_PLATFORM_PROFILE=admin`; `--profile admin` wins over `NOUTER_PLATFORM_API_KEY`, and you drop the profile to
use the key. An **Admin API key** with `org_workspaces:read` reads and with `org_workspaces:admin` writes, saved with
`nouter-platform login --admin --api-key`; the console works too. An `add` without `expires_at` inherits the actor's
expiry.

```sh
nouter-platform workspaces members list wrkspc_123
nouter-platform workspaces members get wrkspc_123 user_123
nouter-platform workspaces members add wrkspc_123 --user-id user_123 --workspace-role workspace_developer
nouter-platform workspaces members update wrkspc_123 user_123 --workspace-role workspace_admin
nouter-platform workspaces members remove wrkspc_123 user_123 --yes
```

`list` follows the `last_id` cursor with `limit=1000` up to `--limit` results (default 30; `--limit 0`
reads every page), and prints `USER ID`, `NAME`, `EMAIL`, `ROLE`, `IMPLICIT`, `EXPIRES`, `EXPIRED` and
`CREATED`; a null `name`, `email` or `expires_at` prints empty or `-`. `get` prints the same fields as
labels. `list` and `get` do not elevate. The writes go through the CLI elevation, which for the session
asks to confirm it's you for fifteen minutes, and are not retried; `remove` revokes the person's API keys
and CLI sessions, so it needs `--yes`. The CLI has no flag to renew or clear an expiry: remove the member
and add them again. The SDK exposes the five calls as `client.platform.workspaces.members` (`list`, `add`,
`retrieve`, `update` and `remove`, plus the `iterate` cursor).

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/oma/workspaces/{id}/members` | `org_workspaces:read` |
| `POST` | `/v1/oma/workspaces/{id}/members` | `org_workspaces:read` |
| `GET` | `/v1/oma/workspaces/{id}/members/{userId}` | `org_workspaces:read` |
| `POST` | `/v1/oma/workspaces/{id}/members/{userId}` | `org_workspaces:read` |
| `DELETE` | `/v1/oma/workspaces/{id}/members/{userId}` | `org_workspaces:read` |

The scope is the floor: the route also checks the caller's role against the workspace, and only an owner or admin of
the organization, or a `workspace_admin` of that workspace, can write.

## The organization: members, invitations and controls

The organization is the tenant of the credential. The CLI takes its id from `GET /v1/oma/me` (`tenant`, or the first
of `tenants`) and never from a saved profile; a credential without an organization exits 64 and asks for
`nouter-platform login --admin`. The reads accept an organization CLI session (`login --admin`), an Admin API key or
an organization-scoped API key. The writes (`users update`, `users remove`, `invites create`, `invites resend`,
`invites delete` and `ip-allowlist update`) go through the CLI elevation and are not retried; an Admin API key or an
organization-scoped key writes without a step-up. `users list` and `invites list` accept `--email`, `--role`
(repeatable, OR'ed) and, for invites, `--status pending|expired`; other values or an empty value exit 64 before the
request.
The controls below don't take a tenant: their routes belong to the organization of the credential itself.

```sh
nouter-platform organization users list
nouter-platform organization users get user_123
nouter-platform organization users update user_123 --role admin --yes
nouter-platform organization users remove user_123 --yes
nouter-platform organization invites list
nouter-platform organization invites get inv_123
nouter-platform organization invites create --email ana@acme.test --role developer
nouter-platform organization invites create --email ana@acme.test --email luis@acme.test --role developer
nouter-platform organization invites resend inv_123
nouter-platform organization invites delete inv_123 --yes
nouter-platform organization ip-allowlist get
nouter-platform organization ip-allowlist update --ip-range 203.0.113.0/24 --ip-range 198.51.100.0/24
nouter-platform organization compliance get
nouter-platform organization compliance update --state enabled --json
```

`users list` and `invites list` read one response each and `--limit` caps their rows locally (default 30;
`--limit 0` prints all). A member has one of the five roles (`owner`, `admin`, `developer`, `billing` or
`user`), a key count and a creation date. The server applies the rules: only an owner assigns `owner` or
`admin`, and the last owner is protected. Repeating the same role answers success without writing.
`users remove` revokes the member's personal keys and is not idempotent: a retry gives 404, and the CLI
says the member may already be removed. Removing the only member gives 400 `cannot_remove_last_member`; removing
the last owner while other members remain gives 403 `member_last_owner`; a concurrent membership change gives 409
`concurrent_membership_change`.

An invitation carries a role, an email and a 21-day expiration; `invites list` returns the pending and expired ones and
never the accepted ones, while `invites get` adds `accepted_by` and the real status. `invites create` rejects an email
with a live pending invitation (400 `invite_already_exists`, naming the invite) or that belongs to a member (400
`already_member`, naming the user); a batch with any conflict creates nothing and sends no email. Repeat `--email`
from 1 to 50 addresses with the same `--role`: one address
sends `{ email, role }` and keeps its single result, while two or more send one atomic `{ emails, role }` request and
print a table with `EMAIL`, `EMAIL SENT`, `LINK` and `INVITE ID`; `--json` returns the `{ data }` envelope for a batch.
The CLI rejects over 50 addresses or normalized duplicates locally. The link (`url`) is printed on stdout only when the
API has a `PUBLIC_BASE_URL`; the `token` never leaves the `--json` envelope, and when an email didn't go out the CLI
says on stderr to share the link by hand. The notes (no link or unsent email) go to stderr for `invites create` and
`invites resend`, so stdout carries only the result. `invites resend` creates a new invitation for the same email and
role with a new link (also a credential, printed like the one from `create`) and expires the old one in the same
transaction; an accepted invitation gives 409 `member_invitation_already_accepted`, a non-resendable one 409
`member_invitation_not_resendable`, and an admin cannot resend owner or admin invitations.
More than three creations or resends per hour for the same email (or one hundred per organization) answer 429
`invitation_rate_limited` with `Retry-After`, which the command prints in seconds without retrying. `invites delete`
revokes a pending invitation; an accepted or expired one gives 400 `invitation_not_pending` with its message and keeps
the row, and a 404 means the invitation does not exist, belongs to another organization or cannot be revoked by this
credential (a role it cannot give).

The IP allowlist is the network control of the organization. `ip-allowlist get` prints `Apply to admins`, `Updated`,
the `ETag` and the `CIDR | DESCRIPTION` table; without a saved list it prints an empty one with `Updated: -`.
`ip-allowlist update` replaces the whole list with the `--ip-range` flags repeated: it reads the list first with the
same credential, keeps the description of every range that stays (unless `--description <cidr>=<text>` overrides it,
and an empty text removes it), and sends the `ETag` read in `If-Match`; `--if-match` overrides it with one the caller
already has. The `--ip-range` flags and the key of `--description <cidr>=<text>` are taken to the server's normalized
form (`203.0.113.7/24` is `203.0.113.0/24`, `203.0.113.5` is `203.0.113.5/32`, IPv6 in lowercase and short) before
comparing them with the `GET`, so a range written another way keeps its description and does not ask for `--yes`.
The diff goes to stderr: `- <cidr>` for each range that leaves, `+ <cidr>` for each one that enters,
`allowlist: off -> on` when the list was empty and the new one is not, and `apply_to_admins: <before> -> <after>` when
the exemption changes. An empty list leaves every request through in Nouter, so the first entry turns the control on:
that, a removal or a change of `apply_to_admins` needs `--yes`; without it the command prints the diff, exits 64 and
makes only the read. Because an empty list turns the control off, the command requires at least one `--ip-range` and
never sends an empty one by accident. A stale or missing `If-Match` answers 412 `ip_allowlist_precondition_failed`:
nothing is applied, nothing is retried, and the message says to read the list again and retry with the new `ETag`.
The same code comes out before the `PUT` when the list changed while the session was being elevated, and that case
carries no `request_id`. The server saves first and warns after: when the new list has ranges, `apply_to_admins` is on
and the caller's address is not on the list (or the server could not resolve it), the response carries
`warnings: ["caller_ip_not_listed"]`. The command prints that warning on stderr, with the guide link, and still exits 0
because the save is done. With `apply_to_admins` on and the caller's address left out, their next request from that
address gets 403, including the reads: another owner or admin from an allowed address fixes it.

The compliance descriptor is read-only and belongs to the organization. `compliance get` prints the workspace and
inference geos, the default inference geo, the message-log and audit retention, the DPA URL, the legal text
version, the certifications and the `NAME | PURPOSE | LOCATION | DPA` table of subprocessors. `dpa_status` prints
exactly as the server returns it (`signed` or `pending`), without translating or coloring it. The descriptor has no
write: subprocessors and the DPA are changed by the deployment, not by the API.

`compliance update --state enabled|disabled` is a sibling resource, `POST /v1/oma/compliance_settings`: it turns the
Compliance API on or off and does not change the descriptor that `get` returns. `--state` is required and takes only
`enabled` or `disabled`; the CLI always sends the canonical `{"state":{"type":"enabled"}}` or
`{"state":{"type":"disabled"}}`, and repeating the current state is idempotent. It needs `privacy:write` on an
organization credential: a CLI session (`npo_`) elevates, while a workspace key or a workspace CLI session gets 403
`organization_required`. In text it prints `Compliance API: enabled` or `Compliance API: disabled`; `--json` prints
the raw response. A disabled request the organization cannot take exits 1 with `compliance_api_in_use` and the server
message, and a sandbox with restricted network exits 1 with `sandbox_egress_restricted`.

Two organization routes have no CLI command: `POST /v1/oma/tenants/{tenantId}/deletion` answers 409
`organization_not_active` when the organization stopped being `active` while the request was processed, and
`DELETE /v1/oma/support_access/{id}` answers 404 `support_access_not_found` when the id is not a grant the caller can
see (nonexistent, expired, revoked, or hidden while its order is in force).

The SDK exposes the calls as `client.platform.organization.users` (`list`, `retrieve`, `update` and `remove`) and
`client.platform.organization.invites` (`list`, `retrieve`, `create`, `resend` and `delete`), with the contract
types. The controls are `client.platform.organization.ipAllowlist.retrieve()` and
`.replace({ entries, apply_to_admins }, { ifMatch })`, which return `{ data, etag }` because the `ETag` travels in the
header and not in the body, and `client.platform.organization.compliance.retrieve()` with its sibling
`.update({ state: { type: "enabled" } })` (or `disabled`) for the Compliance API switch. The two organization `list`
methods accept `limit` (1 to 1000, default 20), `after_id` and `before_id`, and return `has_more`, `first_id` and
`last_id`; `iterate` walks forward with `last_id` and stops after the first page if an older server omits `has_more`.
Collect the ids before removing or revoking while listing: a deleted id used as `after_id` returns 400
`invalid_cursor`.

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/oma/tenants/{tenantId}/members` | `members:read` |
| `GET` | `/v1/oma/tenants/{tenantId}/members/{userId}` | `members:read` |
| `PATCH` | `/v1/oma/tenants/{tenantId}/members/{userId}` | `members:admin` |
| `DELETE` | `/v1/oma/tenants/{tenantId}/members/{userId}` | `members:admin` |
| `GET` | `/v1/oma/tenants/{tenantId}/invitations` | `members:admin` |
| `POST` | `/v1/oma/tenants/{tenantId}/invitations` | `members:admin` |
| `GET` | `/v1/oma/tenants/{tenantId}/invitations/{invitationId}` | `members:admin` |
| `POST` | `/v1/oma/tenants/{tenantId}/invitations/{invitationId}/resend` | `members:admin` |
| `DELETE` | `/v1/oma/tenants/{tenantId}/invitations/{invitationId}` | `members:admin` |
| `GET` | `/v1/oma/ip_allowlist` | `settings:read` |
| `PUT` | `/v1/oma/ip_allowlist` | `settings:admin` |
| `GET` | `/v1/oma/compliance` | `privacy:read` |
| `POST` | `/v1/oma/compliance_settings` | `privacy:write` (step-up on an organization CLI session) |

## Telemetry destinations

A telemetry destination is an OTLP/HTTP collector of the organization. The flags of each command:

| Command | Flags |
| --- | --- |
| `list` | `--json` |
| `get` | `--json` |
| `create` | `--name`, `--endpoint-url`, `--content-mode`, `--max-content-bytes`, `--headers-file`, `--workspaces`, `--workspace-id`, `--json` |
| `update` | `--name`, `--endpoint-url`, `--content-mode`, `--max-content-bytes`, `--headers-file \| --clear-headers`, `--state`, `--workspaces`, `--workspace-id`, `--clear-workspaces`, `--json` |
| `delete` | `--yes`, `--json` |
| `test` | `--json` |

Creating, updating, deleting and editing the coverage need the organization session of `nouter-platform login
--admin` (owner or admin, elevated for fifteen minutes) or a federated token for a service account with the admin
role; an Admin API key or an organization-scoped API key gets `403 telemetry_key_cannot_manage` there and is only
accepted for `test` with `telemetry:admin`. A workspace CLI session of an owner, admin or developer reads, and a
Workspace Admin edits its own workspace. `--workspaces` takes `all`, `include` or `exclude`; `include` and `exclude`
take `--workspace-id` values, at most 100 per request and at most 1,000 on a destination's list, and `all` takes none.
A `PATCH` that changes the type or sends `--workspace-id` while the stored list has more than 750 workspaces is
refused; a large list is edited with the
workspace routes. `--max-content-bytes` runs from 1,024 to 1,048,576. `--headers-file` reads a JSON object of
string values from a path or `-`, never inline, with a 64 KiB cap and without printing the values or naming the path
in an error. `--content-mode` is `metadata_only` or `content`; `--state` is `enabled` or `disabled`.

## API routes

All of these are in `api/openapi.yaml`.

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/agents` | `agents:read` |
| `POST` | `/v1/agents` | `agents:write` |
| `GET` | `/v1/agents/{agentId}` | `agents:read` |
| `POST` | `/v1/agents/{agentId}` | `agents:write` |
| `POST` | `/v1/agents/{agentId}/archive` | `agents:admin` |
| `GET` | `/v1/agents/{agentId}/versions` | `agents:read` |
| `GET` | `/v1/environments` | `environments:read` |
| `POST` | `/v1/environments` | `environments:write` |
| `GET` | `/v1/environments/{environmentId}` | `environments:read` |
| `POST` | `/v1/environments/{environmentId}` | `environments:write` |
| `POST` | `/v1/environments/{environmentId}/archive` | `environments:admin` |
| `DELETE` | `/v1/environments/{environmentId}` | `environments:admin` |
| `POST` | `/v1/trigger_events` | `triggers:write` |
| `GET` | `/v1/trigger_events/{triggerEventId}` | `triggers:write` |
| `GET` | `/v1/oma/telemetry_destinations` | `telemetry:read` |
| `POST` | `/v1/oma/telemetry_destinations` | `telemetry:admin` |
| `GET` | `/v1/oma/telemetry_destinations/{id}` | `telemetry:read` |
| `PATCH` | `/v1/oma/telemetry_destinations/{id}` | `telemetry:admin` |
| `DELETE` | `/v1/oma/telemetry_destinations/{id}` | `telemetry:admin` |
| `POST` | `/v1/oma/telemetry_destinations/{id}/test` | `telemetry:admin` |
| `GET` | `/v1/oma/telemetry_destinations/{id}/workspaces` | `telemetry:read` |
| `POST` | `/v1/oma/telemetry_destinations/{id}/workspaces/{workspaceId}` | `telemetry:read` (admin or Workspace Admin of the workspace) |
| `DELETE` | `/v1/oma/telemetry_destinations/{id}/workspaces/{workspaceId}` | `telemetry:read` (admin or Workspace Admin of the workspace) |

The two destination reads return a redacted view to callers that cannot manage destinations: `header_names` is
omitted and `endpoint_url` is sanitized.

A send with `user_profile_id` or `session_id` also needs `sessions:write`: it writes a session of another person.

The vault routes, with their scope:

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/vaults` | `vaults:read` |
| `POST` | `/v1/vaults` | `vaults:write` |
| `GET` | `/v1/vaults/{vaultId}` | `vaults:read` |
| `POST` | `/v1/vaults/{vaultId}` | `vaults:write` |
| `DELETE` | `/v1/vaults/{vaultId}` | `vaults:admin` |
| `POST` | `/v1/vaults/{vaultId}/archive` | `vaults:admin` |
| `GET` | `/v1/vaults/{vaultId}/credentials` | `vaults:read` |
| `POST` | `/v1/vaults/{vaultId}/credentials` | `vaults:write` |
| `GET` | `/v1/vaults/{vaultId}/credentials/{credentialId}` | `vaults:read` |
| `POST` | `/v1/vaults/{vaultId}/credentials/{credentialId}` | `vaults:write` |
| `DELETE` | `/v1/vaults/{vaultId}/credentials/{credentialId}` | `vaults:admin` |
| `POST` | `/v1/vaults/{vaultId}/credentials/{credentialId}/archive` | `vaults:admin` |
| `POST` | `/v1/vaults/{vaultId}/credentials/{credentialId}/mcp_oauth_validate` | `vaults:write` |

## Pitfalls

- The secret never goes in the agent file, in `argv` or in the environment list: use `${VAR}` and the process env.
- A list the file sets is replaced whole; send `mcp_servers`, `tools` and `skills` in full. Removing a list that was
  set through apply clears it to `[]`.
- Deleting a field set through apply clears it when the API allows; otherwise a warning says it keeps its value.
- Rotating a secret is explicit: set the new value and run `apply --rotate-secrets`. It also resends a deployment's
  `resources[].authorization_token`, which the API never returns.
- Archiving an agent, environment, session, vault or deployment is idempotent: a second archive returns 200 with the
  same resource and `archived_at` and emits no new event. Workspaces still answer 409 `workspace_archived`.

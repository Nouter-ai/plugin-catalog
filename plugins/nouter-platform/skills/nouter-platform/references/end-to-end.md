# End to end: a site agent, a person and a session

This page takes one agent declared on a site, its MCP server and its people through four steps: the files and `apply`,
the person as a user profile, the per-session credential in a vault, and a message against the environment. The long
form, with the reference for every route, field and error, is the
[Spanish guide in the repo](https://github.com/Nouter-ai/platform/blob/main/docs/integration/site-agent-end-to-end.md).

## 0. Create the workspace, the account and its cap

If the organization doesn't have the agent's workspace yet, this step creates the workspace, the service account the
agent will use and its monthly cap without creating any key. The client's person creates the service account key in
the console and keeps it in their own vault, as the last step.

No credential of the client passes through Nouter, not even for a moment: none of these commands creates, reads,
rotates or prints a developer key or a service account key.

### Step 1: workspace, service account and cap with the organization session

The organization session belongs to an owner or an admin, lasts 24 hours with a 1-hour idle cutoff, and asks for a
fifteen-minute extra confirmation to write. It is not activated automatically: use `--profile admin` or
`NOUTER_PLATFORM_PROFILE=admin`.

On a local machine:

```sh
nouter-platform login --admin
```

On a VM or over SSH, by pasting the code:

```sh
nouter-platform login --admin --paste
```

With `<workspace-id>`, `<service-account-id>` and `<agent-id>` from the responses, and deliberately distinct example
names:

```sh
nouter-platform workspaces create --profile admin --name acme-support --json
nouter-platform service-accounts create --profile admin --name acme-backend \
  --organization-role developer --json
nouter-platform service-accounts workspaces add --profile admin <service-account-id> \
  --workspace-id <workspace-id>
nouter-platform usage limits set --profile admin --workspace-id <workspace-id> --ws-month 50 --yes
```

`workspaces create` returns the `wrkspc_…`; `service-accounts create` returns the `svac_…`. The account role is
explicit: `developer` or `admin`; there is no default. `usage limits set` with the organization session needs
`--workspace-id` (without it the CLI exits 64 before the network) and elevates for fifteen minutes; on a VM the
command offers the elevation itself through the device flow (approve it in any browser), or confirm it beforehand
with `nouter-platform elevate --profile admin` (the device flow is the default on a remote session; `--paste`
remains). If the organization has `org_month`, the workspace cap must be lower; without it, the API accepts the
amount.

### Step 2: environment, agent and caps with the common login

The common login of a person in that workspace uses `--workspace-id`; it cannot be combined with `--device`. Locally:

```sh
nouter-platform login --workspace-id <workspace-id> --profile acme-work
```

On a VM:

```sh
nouter-platform login --workspace-id <workspace-id> --profile acme-work --paste
```

With a `<model-id>` from the organization's model catalogue that has a price:

```sh
nouter-platform environments create --profile acme-work --name acme-env --config '{"type":"none"}' --json
nouter-platform agents create --profile acme-work --name acme-agent --model <model-id> \
  --system 'You help the people who use the Acme site.' --json
nouter-platform usage limits set --profile acme-work --agent-id <agent-id> \
  --conversation 2 --person-day 5 --yes
```

`usage limits set --agent-id` needs an organization owner or admin: the same person from step 1 does it; a workspace
session of a developer, even a `workspace_admin`, gets 403 for `settings:admin`.

### The service account key, in the console

The last step is not a CLI step. The client's person opens
`<base>/keys/service-accounts/<service-account-id>?tab=keys&workspace=<workspace-id>` in the console, where `<base>`
is `https://platform.nouter.ai`. There they create the developer key linked to `acme-backend` and the `acme-support`
workspace, and keep it in their own secret manager. Nouter never sees it, not even for a moment.

### Repeating a create

`workspaces create` with an active repeated name gives 409 `workspace_name_taken` without the existing id;
`service-accounts create` with a repeated name gives 400 `invalid_name` without the existing id. `environments create`
and `agents create` have no uniqueness by name: repeating them creates another resource with another id. Before
repeating, check the list (`workspaces list`, `service-accounts list --workspace-id`, `environments list`,
`agents list`) or use `apply` for the environment and agent files. `service-accounts workspaces add` and
`usage limits set` can be repeated without duplicating.

## 1. The environment and the agent as files

A directory of YAML, JSON or Markdown files is walked recursively and each resource is tracked by path in
`nouter-lock.json`. Keep both files in `resources/`; the documented type field is `type` (`kind` is accepted for
compatibility).

```yaml
type: environment
name: acme-site
config:
  type: none
```

```yaml
type: agent
name: acme-site
model: claude-sonnet-4-5
system: You help the people who use the Acme site.
mcp_servers:
  - type: url
    name: site
    url: <the site MCP URL>
    auth: "vault"
    tools:
      - name: lookup
        class: read
      - name: draft_reply
        class: draft
tools:
  - type: agent_toolset_20260401
    default_config:
      enabled: false
  - type: mcp_toolset
    mcp_server_name: site
_oma:
  external_facing: true
  requires_user_profile: true
```

An agent that talks to the site's people has the effective audience `end_user`, which fixes both files: the environment
is `none` (any other type fails the session with 400 `environment_not_allowed`), MCP tools are `read` or `draft` only,
and the agent must not enable built-in tools: omit `agent_toolset_20260401` or leave it off (an enabled one gives 400
`tool_class_not_allowed`). `requires_user_profile` makes a
session without a profile fail with 400 `user_profile_required`. The model's card needs `pricing`
(`model_pricing_required`). `_oma.retention` no longer exists: remove it from the agent file.

`url` is the site's MCP endpoint: the guide's example is the host `mcp.acme.example.test` and the path `/mcp` over
`https`. The URL lives in the file and the bearer never does; `auth: "vault"` reads the token from the session vault. A
`url` server takes no `env`, and `apply` rejects the file if it does. The `mcp_toolset` turns the server's tools on, one
class per tool.

| The site knows | The field |
|---|---|
| The agent's name | `name` |
| Its instructions | `system` |
| The MCP server URL | `mcp_servers[].url`, with `type: url` and `name: site` |
| Its tools, one by one | `mcp_servers[].tools[]`, each with `name` and `class`; the `mcp_toolset` in `tools[]` |

The `ci` key creates agents and environments. Run the plan first, then apply:

```sh
export NOUTER_PLATFORM_BASE_URL="https://platform.nouter.ai"
export NOUTER_PLATFORM_API_KEY="REDACTED-ci-key"
nouter-platform apply ./resources --dry-run
nouter-platform apply ./resources --yes
```

`--dry-run` prints the detailed plan and exits 0 without writing. In a terminal the real run asks
`(y)es / (n)o / (d)etails`; `--yes` confirms without asking, and without a terminal and without `--yes` the command
prints the plan and exits 64. The first run prints `created` for both resources and writes `nouter-lock.json` in the
directory you run it from; commit it with `resources/` because the lockfile updates each resource by file path. The
second run, with no changes, prints `unchanged`. If the resources already exist before the lockfile, the plan blocks
with `APPLY_ADOPT_REQUIRED`; run `nouter-platform apply ./resources --adopt --yes` to add the matching ones to the
lockfile without creating or updating anything, then apply again. The environment id comes from
`nouter-platform environments list`; the session needs it.

## 2. The person as a user profile

`POST /v1/user_profiles` (beta `user-profiles-2026-08-18`) gets or creates by `external_id`: 201 on create, 200 with
the same profile when it already exists, never 409, and it does not update the existing profile. `external_id` is
opaque, unique per organization, up to 255 characters, with no `@` or spaces. The response carries the `uprof_` id that
the backend sends as `user_profile_id`.

```json
{ "external_id": "site-user-8842", "relationship": "external" }
```

```json
{
  "type": "user_profile",
  "id": "uprof_01siteuser",
  "external_id": "site-user-8842",
  "relationship": "external",
  "name": null,
  "metadata": {},
  "trust_grants": {},
  "created_at": "2026-12-01T09:59:00.000Z",
  "updated_at": "2026-12-01T09:59:00.000Z",
  "archived_at": null
}
```

The person travels as `external_id` and then as `user_profile_id`; it never goes in the profile, session or vault
`metadata`. `relationship: "external"` makes `external_id` required.

## 3. The per-session credential in a vault

One ephemeral vault per session holds the short-lived token (300 s in the example) that the organization's system
issues for the person. The token is never stored: it travels in stdin, or else in a file created with mode `0600` that
you delete after the command. The five steps:

1. Ask the organization's system for the person's short-lived token.
2. Create the vault with `vaults create`, with the name, the metadata and `--ephemeral`. Without the mark, platform
   never deletes it:

   ```sh
   nouter-platform vaults create --display-name "conversation site-8842" \
     --metadata conversation_id=site-8842 --metadata expires_at=2026-12-01T11:00:00.000Z --ephemeral --json
   ```

3. Add the credential with `vaults credentials create`; the `auth` object goes in stdin (`--auth -`) or in a `0600`
   file, never inline. Its `mcp_server_url` must be exactly the agent's `url` from step 1:

   ```sh
   your-token-issuer --json | nouter-platform vaults credentials create <vault-id> --auth - --json
   # or, from a new file only you can read, deleted right after even if the command fails:
   rm -f ./credential.json && (umask 077 && your-token-issuer --json > ./credential.json)
   nouter-platform vaults credentials create <vault-id> --auth ./credential.json --json; rm -f ./credential.json
   ```

4. Create the session with `agent`, `environment_id`, `user_profile_id`, `vault_ids` and `budget`; an `end_user` agent
   without a `budget` or a per-conversation quota fails with 400 `budget_required`.
5. Push the new token with `vaults credentials update` before it expires and before every message; `--auth -` reads the
   new object from stdin. On close, archive the session; platform deletes the ephemeral vault with its credentials:

   ```sh
   nouter-platform vaults credentials update <vault-id> <credential-id> --auth -
   ```

The `auth` input of step 3, from stdin or the file, is the `auth` object of the create body of
`POST /v1/vaults/{vaultId}/credentials`, with its `type` at the root:

```json
{
  "type": "static_bearer",
  "token": "REDACTED-short-lived-token",
  "mcp_server_url": "<the site MCP URL>"
}
```

```json
{
  "agent": { "type": "agent", "id": "agent_01site", "version": 3 },
  "environment_id": "env_01site",
  "user_profile_id": "uprof_01siteuser",
  "vault_ids": ["vlt_01site"],
  "budget": { "max_list_cost": { "amount": "50", "currency": "USD" }, "type": "limit" },
  "metadata": { "conversation_id": "site-8842" }
}
```

The credential update is not the create body: its `auth` object takes `type` and `token`, and rejects `mcp_server_url`
with 400.

```json
{
  "type": "static_bearer",
  "token": "REDACTED-new-short-lived-token"
}
```

Push one credential at a time, before the 240 s mark of the example. If the push fails, the token is not renewed and the
MCP server answers 401 mid-conversation. Do not call `DELETE /v1/vaults/{vaultId}`; archiving the session deletes the
ephemeral vault.

## 4. The test against the environment

Send a message that forces the `read` tool. `POST /v1/sessions/{sessionId}/events`, beta `managed-agents-2026-04-01`:

```json
{
  "events": [
    {
      "type": "user.message",
      "content": [{ "type": "text", "text": "Look up request 8842 with the lookup tool." }]
    }
  ]
}
```

Read `GET /v1/sessions/{sessionId}/events/stream` until the turn's `session.status_idle`. In between, an
`agent.mcp_tool_use` must appear with `name: "mcp__site__lookup"` and `mcp_server_name: "site"`: the runtime prefixes
the tool as `mcp__<server>__<tool>`, not the `lookup` of the file. Then archive with
`POST /v1/sessions/{sessionId}/archive` (200).

| Symptom | Cause | Where it is explained |
|---|---|---|
| 403 on every MCP call | An `auth: "vault"` server has no credential for its exact URL; it never goes anonymous | [The vault and the short-lived credential](https://github.com/Nouter-ai/platform/blob/main/docs/integration/end-user-agents.md#el-vault-y-la-credencial-de-corta-vida) |
| 401 from the MCP server mid-conversation | The token expired: the backend did not push the new one in time | [The MCP server contract](https://github.com/Nouter-ai/platform/blob/main/docs/integration/end-user-agents.md#el-contrato-con-el-servidor-mcp-del-agente) |
| 403 on a `tools/call` | The effective policy does not allow that tool by class, by `tools.deny`, or because it is not in `tools.allow` | [The MCP proxy filter](https://github.com/Nouter-ai/platform/blob/main/docs/integration/end-user-agents.md#el-vault-y-la-credencial-de-corta-vida) |

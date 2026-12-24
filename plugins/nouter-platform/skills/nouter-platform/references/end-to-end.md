# End to end: a site agent, a person and a session

This page takes one agent declared on a site, its MCP server and its people through four steps: the files and `apply`,
the person as a user profile, the per-session credential in a vault, and a message against the environment. The long
form, with the reference for every route, field and error, is the
[Spanish guide in the repo](https://github.com/Nouter-ai/platform/blob/main/docs/integration/site-agent-end-to-end.md).

## 1. The environment and the agent as files

A directory of YAML or JSON applies every `.yaml`, `.yml` and `.json` in name order, environments before agents. Keep
both files in `resources/`.

```yaml
kind: environment
name: acme-site
config:
  type: none
```

```yaml
kind: agent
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
(`model_pricing_required`). `_oma.retention` is administration: an `admin` or `owner` applies it, not the `ci` key.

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
nouter-platform apply -f ./resources --dry-run
nouter-platform apply -f ./resources
```

The first run prints `created`; the second, with no changes, prints `unchanged`. The environment id comes from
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

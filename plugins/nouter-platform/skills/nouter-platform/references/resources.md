# Agents and environments as files

An agent and an environment are YAML or JSON documents with `kind: agent` or `kind: environment`. The CLI reconciles
them with `apply`, which matches by `name` inside the organization of the key and never deletes a resource the file does
not name. Start with `--dry-run`, read the plan and then apply.

## The two files

An environment is the sandbox the agent runs in. This one is a cloud sandbox with limited networking:

```yaml
kind: environment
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
kind: agent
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
  - type: mcp_toolset
    mcp_server_name: orders
```

`model.effort.type` is one of `low`, `medium`, `high`, `xhigh` or `max`; `model.speed` is `standard` or `fast`. The
model id must be one a Model Card of the organization serves: there is no fixed list.

## Apply, plan and rotate

Export the `ci` key and the token the file references, then run the plan:

```sh
nouter-platform apply -f ./acme --dry-run
nouter-platform apply -f ./acme
nouter-platform agents list --json
nouter-platform agents get <agent-id>
nouter-platform environments list --json
nouter-platform environments get <environment-id>
```

`--dry-run` shows what would change, including the servers the file removes. A directory applies every `.yaml`, `.yml`
and `.json` in name order; repeating `-f` applies each path in the order given, and a directory with none of those
extensions is an error. Environments are applied before agents. Every document and variable is validated before the
first write; if a server fails, the resources already applied keep their status, the rest are reported as `not applied`
and the command exits 1. Run it again to finish: it is idempotent by name.

## What the file replaces and what it merges

- `mcp_servers`, `tools` and `skills` of an agent, its `model`, and the `config` of an environment are **replaced
  whole**: what the file sends is the whole value. A list the file omits is cleared, so send the full list.
- `metadata` and `_oma` **merge**: a key the file omits is kept, and `null` removes it.
- A resource the file does not name is never deleted, and renaming a resource creates another one.

An environment `config` that omits `networking` (or `packages`) keeps the stored one, and so does `config: null`. To go
back to a default, write the default itself, for example `networking: { type: unrestricted }`; omitting it changes
nothing.

## Secrets never go in the file

`${NAME}` interpolation works only in `mcp_servers[].env` and `_oma.acp.agent.env`, and it reads `NAME` from the process
environment. Every value of one `env` must be a `${NAME}` reference or every value must be `"***"`; a literal value is
rejected. The API never returns the value: responses show `"***"`. Putting the secret in the file, in `argv` or in git
is the mistake this rule prevents.

The `env` is not part of the version comparison. To rotate a token whose definition did not change, put the new value in
the environment and run `apply` again with `--rotate-secrets`; it prints `updated` and never prints the value.

## Agent versions and retention

Every real change creates a new agent version; a run without changes leaves the agent as it was. A session pins the
version it opened with (`agent.version`), and the history is in the versions route below. The platform settings live
under `_oma`; `_oma.retention.session_days` is the retention of the agent's sessions, and `null` inherits the default.

`_oma.retention` is administration: applying an agent with it needs `agents:admin`, which only an `admin` or `owner`
login has. A `ci` key or a `developer` cannot write it, so that manifest is applied by a person with that session.

## Read them from the SDK

The CLI writes; the SDK reads. The official Managed Agents tree is under `client.beta`, with the beta header:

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

## API routes

All of these are in `api/openapi.yaml`. Hard deletion of an environment exists in the API but is outside this guide.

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

## Pitfalls

- The secret never goes in the agent file, in `argv` or in the environment list: use `${VAR}` and the process env.
- A list the file omits is replaced whole; send `mcp_servers`, `tools` and `skills` in full.
- `_oma.retention` is `agents:admin`; a `ci` key cannot apply it.
- Rotating a secret is explicit: set the new value and run `apply --rotate-secrets`.

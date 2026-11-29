---
name: nouter-platform
description: Integrate a backend with the Nouter platform (@nouter/platform, nouter-platform); not the Anthropic API.
license: Apache-2.0
---

# Nouter platform

This skill is for the **Nouter platform**: the API of agents, sessions, environments and sandboxes that a backend
calls to run work on the user's behalf. It is not the Anthropic API. If the request is about `api.anthropic.com`, the
`@anthropic-ai/sdk` or Claude models by name, this is not the skill: use `claude-api` instead.

## Before you start

- This is Nouter, not Anthropic. If the repo already talks to `@anthropic-ai/sdk` directly, or to
  `api.anthropic.com`, stop and ask: moving a client to Nouter is a decision, not a translation.
- This guide documents `@nouter/platform-cli` `>=0.3.0 <0.4.0`, in lockstep with `@nouter/platform`. Before you use a
  command, run `nouter-platform --version`: if the version is outside that range, install the matching one
  (`npm i -g @nouter/platform-cli@0.3.0`, or the same version as a devDependency of the repo) and check again. The
  paths and flags in this guide are the ones of that range.
- The code calls Nouter through the SDK `@nouter/platform` (sessions, messages, usage) or the CLI `nouter-platform`
  (agents, environments, keys). Raw HTTP only when the user explicitly asks. `client.platform.request` is the raw
  transport for `/v1/oma/…` paths and throws the official `APIError`, not `PlatformApiError`; it is not `curl`. For a
  route outside `/v1/oma` that the SDK does not type (for example `/v1/sessions/{id}/outputs`), call it with
  `client.anthropic.get(path, options)`: `client.anthropic` is the official client, public and readonly.
- `baseURL` is required: the SDK has no default host. It comes from the `baseURL` option or from
  `NOUTER_PLATFORM_BASE_URL`. `NOUTER_PLATFORM_API_KEY` is the CLI's variable; the SDK never reads it, it receives the
  key through `apiKey`.
- The model is never a fixed list: it comes from a Model Card of the organization, with its `model_id` and its price.
- The contract is `api/openapi.yaml` at the pinned commit. If a route or a parameter is not there, it does not exist;
  do not use it from memory.

## Install and get the first key

The console is used once, for the first key. After that, the key travels through the environment, never through
`argv` and never through a file in the repo.

If the repo keeps the `apply` documents (agents and environments as files), add the CLI as a devDependency of that
repo and commit the lockfile, so the code and the CI run the same version:

```sh
npm i -D @nouter/platform-cli
npx nouter-platform apply -f ./acme --dry-run
```

With pnpm, `pnpm add -D @nouter/platform-cli` and `pnpm exec nouter-platform apply -f ./acme --dry-run` do the same.

The global install is for a one-off use:

```sh
npm i -g @nouter/platform-cli
nouter-platform --help
export NOUTER_PLATFORM_BASE_URL=https://platform.nouter.ai
printf '%s' "$NOUTER_PLATFORM_API_KEY" | nouter-platform login --api-key
```

`login --browser` is the other way in. `whoami` says who the key is, and `auth status` says which credential the CLI
would use, without printing it.

## The short tour

1. Describe the environment and the agent as files, check the plan and apply it.
2. Open a session on that agent, send the `user.message` event and read the stream.
3. Read the usage and the cost by day; the cost is a string, and it can be `null`.

```sh
nouter-platform apply -f ./acme --dry-run
nouter-platform apply -f ./acme
nouter-platform agents list --json
```

```ts
import { NouterPlatform } from "@nouter/platform";

const client = new NouterPlatform({
  apiKey: process.env.NOUTER_PLATFORM_API_KEY,
  baseURL: process.env.NOUTER_PLATFORM_BASE_URL,
});
// The session, the stream and the usage are in references/sessions.md and references/models-usage.md.
```

## Commands

The `path` is what follows `nouter-platform`. Every path the CLI has is here, and the flags are the ones the command
accepts.

| Command | What it does |
| --- | --- |
| `nouter-platform login --api-key` | Read the key from stdin and store it for this API URL |
| `nouter-platform logout` | Remove the stored key from this machine |
| `nouter-platform whoami` | Show the organization, the role and the scopes |
| `nouter-platform auth status` | Show which credential the CLI would use, without printing it |
| `nouter-platform version` | Show the CLI version and the version of the SDK it ships |
| `nouter-platform agents list` | List the agents |
| `nouter-platform agents get <agent-id>` | Show one agent |
| `nouter-platform environments list` | List the environments |
| `nouter-platform environments get <environment-id>` | Show one environment |
| `nouter-platform service-accounts list` | List the service accounts |
| `nouter-platform service-accounts create --name ci-runner --organization-role developer` | Create one |
| `nouter-platform service-accounts archive <service-account-id>` | Archive one |
| `nouter-platform federation issuers list` | List the federation issuers |
| `nouter-platform federation issuers create --name github --provider github --issuer-url <url>` | Create one |
| `nouter-platform federation issuers archive <issuer-id>` | Archive one |
| `nouter-platform federation rules list --issuer <issuer-id>` | List the federation rules |
| `nouter-platform federation rules create --name ci --issuer <issuer-id> --service-account <id> --subject-prefix <prefix> --workspace <workspace-id> --scopes <scopes>` | Create one |
| `nouter-platform federation rules archive <rule-id>` | Archive one |
| `nouter-platform federation token` | Exchange the federated identity for a platform access token |
| `nouter-platform apply -f ./acme --dry-run` | Plan the files; drop `--dry-run` to apply them |

## Reading map

| If you are going to… | Read |
| --- | --- |
| get the first key, rotate it, or use service accounts and federation | [auth](references/auth.md) |
| write an agent or an environment as a file and apply it | [resources](references/resources.md) |
| open a session, send an event and read the stream | [sessions](references/sessions.md) |
| call `/v1/messages` or point Claude Code at Nouter | [messages](references/messages.md) |
| read the models, the usage and the cost | [models and usage](references/models-usage.md) |
| tell one error from another and find the `request_id` | [errors](references/errors.md) |
| see what is not in this guide yet, and who owns it | [pending](references/pending.md) |

## Common pitfalls

- The key never goes in the agent file, in `argv` or in a resource file. `login --api-key` reads it from stdin.
- A session stream does not end by itself, and the first resumable event is never the answer.
- `cost_micros` is a string and it can be `null`; do not compare it as a number.
- A `POST` through `client.platform` is not retried. Decisions are not idempotent; run them again only on purpose.
- A `429` carries `Retry-After`; wait that long instead of retrying in a loop.
- Batches are not in the API yet. Do not call a batch route from memory; [pending](references/pending.md) has the
  owner and the plan.

The rest of the contract —deployments and their runs, dreams, memory stores, skills, tunnels, trigger events, user
profiles, vaults, tenants, workspaces, webhooks, telemetry, billing, audit events, privacy, IP allowlists, model cards
and the admin settings— is outside this guide. The test classifies those families by prefix: each `FUERA` entry covers
its path and everything under it, so a new route outside those prefixes fails the test until it is documented. What is
not in `api/openapi.yaml` yet, with its owner, is in [pending](references/pending.md).

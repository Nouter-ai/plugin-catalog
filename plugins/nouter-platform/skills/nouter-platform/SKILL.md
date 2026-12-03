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
- This guide documents `@nouter/platform-cli` `>=0.7.0 <0.8.0`, in lockstep with `@nouter/platform`. Before you use a
  command, run `nouter-platform --version`: if the version is outside that range, install the matching one
  (`npm i -g @nouter/platform-cli@0.7.0`, or the same version as a devDependency of the repo) and check again. The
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
2. Publish a skill from its directory; a second run without changes creates no version.
3. Open a session on that agent, send the `user.message` event and read the stream.
4. Read the usage and the cost by day; the cost is a string, and it can be `null`.

```sh
nouter-platform apply -f ./acme --dry-run
nouter-platform apply -f ./acme
nouter-platform apply -f ./skills/summarize-reports
nouter-platform agents list --json
nouter-platform sessions list --agent <agent-id>
nouter-platform usage --days 7 --group-by day,model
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
| `nouter-platform login --browser` | Log in through the console; a loopback server receives the code |
| `nouter-platform login --paste` | Log in by pasting the `code#state` of a remote session |
| `nouter-platform login --device` | Show a URL and a short code; approve them from any browser, and the CLI waits |
| `nouter-platform logout` | Revoke the CLI session and remove the stored credential |
| `nouter-platform logout --all` | Revoke every CLI session of this user |
| `nouter-platform whoami --json` | Show the organization, role, scopes and the session |
| `nouter-platform auth sessions list` | List this user's CLI sessions |
| `nouter-platform auth sessions revoke <session-id>` | Revoke one of the CLI sessions |
| `nouter-platform elevate` | Confirm it's you for two hours on this CLI session |
| `nouter-platform auth status` | Show which credential the CLI would use, without printing it |
| `nouter-platform version` | Show the CLI version and the version of the SDK it ships |
| `nouter-platform agents list` | List the agents |
| `nouter-platform agents get <agent-id>` | Show one agent |
| `nouter-platform agents archive <agent-id> --yes` | Archive one; needs `agents:admin` or an elevated session |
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
| `nouter-platform workspaces list [--include-archived]` | List them; the archived ones are hidden by default |
| `nouter-platform workspaces get <workspace-id>` | Show one workspace; `default` reads the Default (`GET /v1/oma/workspaces/{id}`) |
| `nouter-platform workspaces archive <workspace-id> --yes` | Archive one; it can't be undone (`POST /v1/oma/workspaces/{id}/archive`) |
| `nouter-platform workspaces rate-limits <workspace-id>` | Read its limits, inherited ones with `--include-inherited` (`GET /v1/oma/workspaces/{id}/rate_limits`) |
| `nouter-platform workspaces rate-limits set <workspace-id> --model <model> --limiter <limiter> --value <n>` | Set one override; `--clear` removes it (`POST /v1/oma/workspaces/{id}/rate_limits`) |
| `nouter-platform privacy export-requests get <export-request-id> --workspace <workspace-id>` | Show one person's data export request; the route asks for its workspace (`GET /v1/oma/privacy/export_requests/{exportRequestId}`) |
| `nouter-platform webhooks list` | List the organization webhook endpoints |
| `nouter-platform webhooks create --url <https-url> --event session.status_idled` | Create an endpoint and print its signing secret once |
| `nouter-platform webhooks get <webhook-id>` | Show one endpoint, with the last four characters of its secret |
| `nouter-platform webhooks update <webhook-id> --status active` | Change the URL, the event types or the status |
| `nouter-platform webhooks delete <webhook-id> --yes` | Delete an endpoint and stop its deliveries |
| `nouter-platform webhooks deliveries <webhook-id> --limit 20` | Read one page of the delivery attempts |
| `nouter-platform webhooks regenerate-signing-secret <webhook-id> --yes` | Rotate the signing secret and print the new one once |
| `nouter-platform apply -f ./acme --dry-run` | Plan the files and a skill directory; drop `--dry-run` to apply them |
| `nouter-platform eval ./evals` | Run an eval suite against an agent and print the report |
| `nouter-platform sessions list --agent <agent-id>` | List the agent sessions, filtered by status, person and date |
| `nouter-platform sessions get <session-id>` | Show one session with its stats and its cost |
| `nouter-platform sessions events <session-id>` | Print the trace of one session, one line per event |
| `nouter-platform sessions create --agent <agent-id> --environment <environment-id>` | Create a session; it needs a workspace credential with `sessions:write` and the environment is required, with no default (`POST /v1/sessions`) |
| `nouter-platform sessions send <session-id> <text>` | Send one `user.message`; the text comes from the positional, `-f` or stdin, one at a time (`POST /v1/sessions/{sessionId}/events`) |
| `nouter-platform sessions stream <session-id>` | Follow a session: the last turn from the history, then the live stream, until idle, terminated or deleted (`GET /v1/sessions/{sessionId}/events/stream`) |
| `nouter-platform sessions archive <session-id> --yes` | Archive one; it can't be undone, a running session gets a 409, and a CLI session asks to confirm it's you (`POST /v1/sessions/{sessionId}/archive`) |
| `nouter-platform sessions outputs list <session-id>` | List the files one session produced (`GET /v1/sessions/{sessionId}/outputs`) |
| `nouter-platform sessions outputs get <session-id> <filename>` | Write one output to a file in 0600, never overwriting without `--force` (`GET /v1/sessions/{sessionId}/outputs/{filename}`) |
| `nouter-platform sessions outputs get <session-id> <filename> --stdout` | Print the output to stdout: sanitized text in a terminal, byte-identical through a pipe |
| `nouter-platform deployments list --agent <agent-id> --status active` | List the deployments, filtered by agent, status, dates and archived (`GET /v1/deployments`) |
| `nouter-platform deployments get <deployment-id>` | Show one deployment with its state, schedule and next runs (`GET /v1/deployments/{deploymentId}`) |
| `nouter-platform deployments create -f deployment.yaml` | Create one from a YAML or JSON document; a `${VAR}` token comes from the environment (`POST /v1/deployments`) |
| `nouter-platform deployments update <deployment-id> -f patch.yaml` | Update it with a partial document (`POST /v1/deployments/{deploymentId}`) |
| `nouter-platform deployments pause <deployment-id>` | Pause it; a paused deployment does not run (`POST /v1/deployments/{deploymentId}/pause`) |
| `nouter-platform deployments unpause <deployment-id>` | Unpause it (`POST /v1/deployments/{deploymentId}/unpause`) |
| `nouter-platform deployments archive <deployment-id> --yes` | Archive it; it can't be undone and stays paused (`POST /v1/deployments/{deploymentId}/archive`) |
| `nouter-platform deployments run <deployment-id>` | Run it now; a paused or archived one does not run (`POST /v1/deployments/{deploymentId}/run`) |
| `nouter-platform deployment-runs list --trigger event` | List the runs, filtered by deployment, agent, trigger and outcome (`GET /v1/deployment_runs`) |
| `nouter-platform deployment-runs get <run-id>` | Show one run with its trigger, session or error (`GET /v1/deployment_runs/{deploymentRunId}`) |
| `nouter-platform models list` | List the catalogue, with its lifecycle and data policy (`GET /v1/models`) |
| `nouter-platform models get <model-id>` | One model by exact id, with its data policy (`GET /v1/models/{modelId}`) |
| `nouter-platform usage --days 7 --group-by day,model` | Read the usage and the cost, one page at a time |
| `nouter-platform usage limits --agent-id <agent-id>` | Read the effective usage limits of the organization, or of an agent |
| `nouter-platform usage rate-limits` | Read the deployment's request limits per minute and per day, and one entry per API key |
| `nouter-platform keys list` | List the organization API keys, without the key value |
| `nouter-platform keys create --name acme --preset backend` | Create a key and print it once |
| `nouter-platform keys rotate <key-id> --grace-period-seconds 3600 --yes` | Rotate a key with a grace period and print the new one once |
| `nouter-platform keys revoke <key-id> --yes` | Revoke a key; warns when it is the key this process uses |

## Logging in from an agent

- An agent must not run `login --paste` or ask the user to paste the code in the chat; tell the user to run
  `nouter-platform login` in their own terminal. The `code#state` is a credential: never ask for it, echo it or
  store it.
- On a machine without a browser, the person can run `nouter-platform login --device`: the CLI prints a URL and a
  short code and waits while they approve them from any browser. The device code is never shown. Until the server
  supports it, a remote session without a flag still pastes a code; `--device` forces the new flow and falls back to
  paste on a server that does not have it.
- The same applies to `elevate`: the person approves it in their own terminal, and the agent never asks for the code
  or pastes it on their behalf.

## Reading map

| If you are going to… | Read |
| --- | --- |
| get the first key, rotate it, or use service accounts and federation | [auth](references/auth.md) |
| write an agent or an environment as a file and apply it | [resources](references/resources.md) |
| publish a skill from its directory, with its versions and its limits | [skills](references/skills.md) |
| run an eval suite before applying an agent | [evals](references/evals.md) |
| take an agent declared on a site to a tested session with per-session credentials | [end to end](references/end-to-end.md) |
| open a session, send an event and read the stream | [sessions](references/sessions.md) |
| call `/v1/messages` or point Claude Code at Nouter | [messages](references/messages.md) |
| read the models, the usage and the cost | [models and usage](references/models-usage.md) |
| manage the organization webhook endpoints, their deliveries and the signing secret | [webhooks](references/webhooks.md) |
| create or change a deployment, fire it, or read its runs | [deployments](references/deployments.md) |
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
- `sessions` reads agent sessions, not the login sessions of `auth sessions`, and it needs a **workspace** credential:
  an organization key gets a 403 `workspace_required`.
- `sessions outputs get` writes at 0600 and does not overwrite without `--force`; in a terminal `--stdout` only prints
  text (a binary goes with `-o` or a redirect), and the filename is a name, not a path.
- `sessions send` takes the text from one place: the positional, `-f` or stdin. A message that starts with `-` goes
  after `--`, or through `-f` or stdin.
- `sessions stream` seeds the last turn first: from the newest `user.message` (inclusive), or the whole history if
  there is none. A stop in that seed ends the command; without one it stays listening, so pass it a session that is
  waiting for an answer. The stop is `Idle (<reason>).` or `Session terminated.` on stderr, and Ctrl-C exits 130.
- `sessions archive` asks for `--yes`, can't be undone, and a CLI session asks to confirm it's you; a `running`
  session gives 409 `session_running`, so wait until it is idle.
- `workspaces` (`GET /v1/oma/workspaces`) reads with `org_workspaces:read` and archives or sets limits with
  `org_workspaces:admin`. A CLI session gets a 403 `organization_required`, and so does a workspace key; use an
  **Admin API key** of the organization.
- `models list` reads with a login session; a workspace key needs `models:read` (the `backend` preset does not include
  it, and `GET /v1/models` also accepts `messages:write`). An Admin API key does not work: it has no `models:read` and
  the catalogue route is workspace-scoped.
- `privacy export-requests get` reads with an **Admin API key** with `privacy:read` or `privacy:write`, which an
  owner or an admin creates. A CLI session or a workspace key gets a 403 `organization_required`, and the route also
  asks for `--workspace`.
- The session cost is in cents (`"4"` is `$0.04`) and the usage cost is in micro-USD (`"3402110"` is `$3.402110`).
  Do not mix the two units, and do not convert one into the other.
- A skill is published from its directory. A console `display_name` that differs from the frontmatter `name` makes
  `apply` create a second skill; see [skills](references/skills.md).

The rest of the contract —dreams, memory stores, tunnels, trigger events, user profiles and vaults (beyond the
path in [end to end](references/end-to-end.md)), tenants, telemetry, billing, audit events, the creation and download
of person data exports, IP allowlists, model cards and the admin settings— is outside this guide. The
test classifies those families by prefix: each `FUERA` entry covers its path and everything under it, unless it fixes
methods, which covers only those; a new route outside them fails the test until it is documented. What is not in
`api/openapi.yaml` yet, with its owner, is in [pending](references/pending.md).

## Feedback

Report product bugs, feature requests and questions at
https://github.com/Nouter-ai/feedback. Use the "Bug report / Error", "Feature
request / Funcionalidad" or "Question / Pregunta" form. In the "Product /
Producto" field, "This feedback channel / Este canal de feedback" is for
feedback about the channel itself.
Only bugs and features of Nouter products.
What a single customer needs belongs to that customer's implementation, not to
an issue. Never include customer data. Agents: read
https://github.com/Nouter-ai/feedback/blob/main/AGENTS.md before opening one.
Security issues go through the repository's private vulnerability reporting.
If your GitHub account is an Enterprise Managed User (EMU), follow the
feedback repository's README.

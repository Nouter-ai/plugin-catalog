# Deployments and their runs

A deployment pins an agent version to an environment and fires it on a schedule, on demand, or on an event. Each time
it fires, the platform records a **deployment run**: the session it created, or the error that stopped it.

The routes live under `/v1/deployments` and `/v1/deployment_runs`, and every call carries the beta header
`anthropic-beta: managed-agents-2026-04-01`. The CLI reaches them through the typed SDK resource
`client.beta.deployments`, which adds that header itself.

## The credential

Every deployment route is a **workspace** route. A CLI session (`nps_`) and a workspace API key work; an
organization key gets `403 workspace_required`. The scopes follow the verb:

| What you do | Scope |
| --- | --- |
| `list`, `get`, `deployment-runs list`, `deployment-runs get` | `deployments:read` |
| `create`, `update`, `pause`, `unpause`, `run` | `deployments:write` |
| `archive` | `deployments:admin` |

`archive` is in the elevated routes: with a CLI session the CLI asks the person for a step-up, like `agents archive`.
The CLI does not inspect the key: it sends the request and, if the server cuts it, describes the status and the code.

```sh
export NOUTER_PLATFORM_API_KEY=...   # a workspace credential
export NOUTER_PLATFORM_BASE_URL=https://platform.nouter.ai
nouter-platform deployments list
```

## The routes

| Method | Path |
| --- | --- |
| GET | /v1/deployments |
| POST | /v1/deployments |
| GET | /v1/deployments/{deploymentId} |
| POST | /v1/deployments/{deploymentId} |
| POST | /v1/deployments/{deploymentId}/archive |
| POST | /v1/deployments/{deploymentId}/pause |
| POST | /v1/deployments/{deploymentId}/unpause |
| POST | /v1/deployments/{deploymentId}/run |
| GET | /v1/deployment_runs |
| GET | /v1/deployment_runs/{deploymentRunId} |

## The document

`create`, `update` and `run` read one YAML or JSON document with `-f <path|->`: `-` reads it from stdin as YAML,
which accepts JSON, and the document **is** the request body, with no `kind`, no `spec`, no wrapper. `run`'s document
is optional (`initial_events` — a `user.message` or `user.define_outcome` —, `metadata` and `user_profile_id`); without
it the run uses the deployment's own values. The server validates the body. Copy the body from the API reference and
keep it in the repository.

```yaml
agent: { type: agent, id: agent_01J9F3K2M8, version: 3 }
environment_id: env_01J9F3K2M8
name: nightly-report
initial_events:
  - type: user.message
    content:
      - { type: text, text: Build the daily report and stop. }
schedule:
  type: cron
  expression: "0 9 * * 1-5"
  timezone: UTC
```

`agent`, `environment_id`, `initial_events` and `name` are required; `budget`, `description`, `metadata`, `resources`,
`schedule` and `vault_ids` are optional. The server is strict: an unknown field is a `400`. The CLI does not copy
that schema, so a change in the contract does not need a CLI release.

`update` takes a partial document. The fields it sends are replaced and the rest stay as they are; `null` clears
`budget`, `description`, `metadata`, `resources`, `schedule` and `vault_ids`.

Three refusals belong to the document. A `create` when the organization already has 1000 non-archived deployments
answers `400 deployment_limit_reached`: existing deployments keep working, and archiving one frees a slot. A `create`
or `update` that leaves a `schedule` on an agent with `requiresUserProfile: true` answers
`400 scheduled_deployment_requires_user_profile`. The internal environment the `/openai` runtime creates per session
answers `400 session_runtime_environment_reserved` on `create` and `update`.

```sh
nouter-platform deployments create -f deployment.yaml
nouter-platform deployments update <deployment-id> -f patch.yaml
```

## Declare it with `apply`

A deployment can also live in the repository as a resource document, tracked by path in `nouter-lock.json`. Write
`type: deployment` (the documented field; `kind` is accepted for compatibility), or put it in `deployments/`, or name it
with a `deployment_` prefix. The document has the same fields as the API body; `name` is the identity.

```yaml
type: deployment
name: nightly-report
agent: ./agents/reporter.md
environment_id: ../environments/cloud.yaml
resources:
  - path: ../memory_stores/notes.yaml
    access: read_write
schedule:
  type: cron
  expression: "0 9 * * 1-5"
  timezone: UTC
initial_events:
  - type: user.message
    content:
      - { type: text, text: Build the daily report and stop. }
```

In an `apply` document, `agent` and `environment_id` accept a relative path to those resource files, and each
`resources[].path` accepts a relative path to a memory store; the CLI applies the referred resources first and replaces
the paths with the IDs (and the agent version) applied in the same run. Direct IDs such as `agent_…` and `env_…` stay
accepted. A Markdown deployment file turns its prose into a `user.message` with one text block in `initial_events`; if
the frontmatter already has `initial_events`, the file is rejected as ambiguous.

```sh
nouter-platform apply ./deployments/nightly-report.md --dry-run
nouter-platform apply ./deployments/nightly-report.md --yes
```

The plan asks for confirmation in a terminal or accepts `--yes`; without a terminal and without `--yes` it exits 64
with `APPLY_CONFIRMATION_REQUIRED`. Pausing or unpausing a deployment outside the files is an external change and
blocks the plan until `--force`; `--force` never unpauses a deployment. Deleting the file leaves the deployment with a
warning until `--prune` archives it. A tracked deployment created before the lockfile blocks the plan with
`APPLY_ADOPT_REQUIRED`; `--adopt` adds it to the lockfile by `name` without creating or updating anything.

## The `${VAR}` token

A `resources` entry of type `github_repository` carries an `authorization_token`, the GitHub token the session uses to
clone. It is write-only and the server never returns it. In the file it must be a `${VAR}` reference, never a literal:

```yaml
resources:
  - type: github_repository
    url: <github-repository-url>
    authorization_token: ${GITHUB_TOKEN}
```

The CLI interpolates `GITHUB_TOKEN` from the environment before the request. A literal value is rejected without
printing it, and an undefined variable fails naming the variable, both before any request. That way the token does
not end up in a file that goes to git or in `argv`. The API never returns the token, so a changed token in `apply` is
not detected by the normal diff: run `apply --rotate-secrets` to send the resolved deployment token again.

```sh
GITHUB_TOKEN=... nouter-platform deployments create -f deployment.yaml
```

## Lifecycle

`pause` and `unpause` are reversible and ask no confirmation; a paused deployment suppresses autonomous triggers
(scheduled and event runs), while manual runs remain allowed. `archive` asks `--yes`, cannot be undone, and leaves
the deployment paused for good; an archived deployment does not run. `run` fires it now and returns the run it
created; `-f` overrides the run with the document's `initial_events`, `metadata` and `user_profile_id`.

The CLI prints the state the console shows, not the raw `status` (which is only `active` or `paused`): `archived` when
`archived_at` is set, `error` when `paused_reason.type` is `error`, and `paused` or `active` otherwise.

```sh
nouter-platform deployments pause <deployment-id>
nouter-platform deployments unpause <deployment-id>
nouter-platform deployments run <deployment-id> -f run.yaml
nouter-platform deployments archive <deployment-id> --yes
```

`pause` and `unpause` return `409` when the deployment is already in that state, and `unpause` also when it is not
ready (for example, an archived agent). `archive` is idempotent: a second archive returns `200` with the same
deployment and the first `archived_at`, without emitting another event. The CLI does not turn the `pause`/`unpause`
409 into successes: it describes the status and the code.

A `run` with an `error` in the response did not start a session. The CLI prints `Run <id> failed to start: <message>
(<type>).` and exits 1, also with `--json`; a run that started prints the session id. The request carries an
`Idempotency-Key`, so a retry of the same run does not open a second session.

## List and read

`deployments list` filters by `--agent`, `--status active|paused`, `--since`/`--until` and `--include-archived` (the
archived are hidden by default). `deployments get` prints the state, the agent, the environment, the schedule with its
last run (`Last run`, after `Schedule` and before `Upcoming runs`, omitted when `schedule.last_run_at` is null or
empty), its next runs, the budget and the resources.

```sh
nouter-platform deployments list --agent <agent-id> --status active
nouter-platform deployments get <deployment-id>
```

## The runs

`deployment-runs list` filters by `--deployment`, `--agent` (a Nouter extension of the contract, the SDK does not type
it), `--trigger schedule|manual|event`, `--errors` (`has_error=true`) and `--since`/`--until`. The table has one row
per run: the outcome (`started` or `error`), the trigger, the deployment, the agent, the session and the moment.

`deployment-runs get` prints the trigger and, depending on its shape, the scheduled time or the event id. Exactly one
of `session_id` and `error` is non-null: a run that created a session has no error, and a run that failed has no
session.

```sh
nouter-platform deployment-runs list --deployment <deployment-id> --errors
nouter-platform deployment-runs list --trigger event --since 2026-11-01
nouter-platform deployment-runs get <run-id>
```

Both lists follow `next_page` up to `--limit` results (default 30; `--limit 0` reads every page); the CLI does not
expose `--page`. `--json` prints the raw response of one run, or the array of all runs of the list.

# Sessions, events and the stream

A session is one agent running in one environment on behalf of one person. The backend creates it with the `backend`
key, sends a `user.message` event and reads the SSE stream. The stream is the live path; the event history is the
canonical one.

The Managed Agents resources are the official tree under `client.beta`, and every call carries the beta header
`anthropic-beta: managed-agents-2026-04-01`.

## Open the session

The create body names the agent by id and version, the environment and the person; the backend finds the agent by
name with `agents.list` and passes its `id` and `version`.
`user_profile_id` is set at create and cannot change after; `GET /v1/sessions?user_profile_id=` filters the list and the
usage accepts the same filter.

```js
import { NouterPlatform } from "@nouter/platform";

const client = new NouterPlatform({
  apiKey: process.env.NOUTER_PLATFORM_API_KEY,
  baseURL: process.env.NOUTER_PLATFORM_BASE_URL,
});
const beta = { headers: { "anthropic-beta": "managed-agents-2026-04-01" } };

const session = await client.beta.sessions.create(
  {
    agent: { type: "agent", id: agentId, version: agentVersion },
    environment_id: environmentId,
    user_profile_id: profileId,
  },
  beta,
);
```

`agent.version` pins the agent version the session runs; the version is what `apply` last created.

## Send the message and read the stream

Open the stream **before** sending the event, so nothing is lost between the two. Then send the user message:

```js
const stream = await client.beta.sessions.events.stream(session.id, {}, beta);
await client.beta.sessions.events.send(
  session.id,
  { events: [{ type: "user.message", content: [{ type: "text", text: "Where is order 1234?" }] }] },
  beta,
);
```

The stream is SSE and **does not end by itself**: stop reading when you have what you need. A connection lasts at most
one hour (`SSE_MAX_DURATION_SECONDS`, 3600); after that it closes and the client reconnects with `Last-Event-ID`.

## The resumable event and `Last-Event-ID`

Only persisted, already-processed events carry an `id:`; the delta frames (`event_start`, `event_delta`) do not. The
first resumable event is **never the answer**: `agent.message` arrives after processing the `user.message`. An event
that is still queued (`processed_at` null, such as a just-accepted `user.message`) has no SSE id, and resuming with one
gives `400`. Save the id of a processed event and reconnect with the header:

```js
let lastEventId;
for await (const event of stream) {
  if (typeof event.processed_at === "string") {
    lastEventId = event.id;
    break;
  }
}

const resumed = await client.beta.sessions.events.stream(session.id, {}, {
  headers: { "anthropic-beta": "managed-agents-2026-04-01", "Last-Event-ID": lastEventId },
});
for await (const event of resumed) {
  if (event.type === "agent.message") {
    console.log(event.content.map((block) => block.text ?? "").join(""));
    break;
  }
}
```

The replay window is every persisted event after the id, in history order, with no time or count limit. Tolerate
duplicates by event id at the reconnect edge: the newer copy of the same id wins. The deltas are best-effort and are not
resent; the persisted `agent.message` is the authoritative content. A `Last-Event-ID` that is not an event of that
session gives `400`, and a `503` with `Retry-After: 1` means the live subscription was not ready; reconnect with the
same header and backoff. When in doubt, read the history at `GET /v1/sessions/{sessionId}/events`.

The `event_deltas[]` query of the event stream and the thread stream accepts only `agent.message` and `agent.thinking`,
up to 100 values: more values is 400 `event_deltas_limit_exceeded`, and another value is 400
`event_deltas_value_invalid`.

## Outputs, resources and threads

- **Outputs** are the files the agent produced, typed as `client.platform.sessions.outputs` (`list` and `content`).
  Both calls send the `anthropic-beta: managed-agents-2026-04-01` header themselves, so they take no `beta` options.
  The list does not paginate: it returns `{ data, has_more: false }` and accepts no cursor. `content` returns the raw
  `Response`, not text, so the bytes survive; **read or cancel `body`** or the connection stays taken. The two routes
  are `/v1/sessions/…`, so they do not go through `client.platform.request`.
- **Resources** are what the session mounts (a repository, a file, a memory store), through
  `client.beta.sessions.resources` (`list`, `add`, `retrieve`, `update`, `delete`).
- **Threads** are the sub-conversations the agent spawns, through `client.beta.sessions.threads` (`list`, `retrieve`,
  `archive`); each has its own events at `threads/{threadId}/events` and its own stream at
  `threads/{threadId}/stream`. The list accepts `limit` and `page` only: unlike `ant`, this API takes no `statuses`.

```js
import { writeFile } from "node:fs/promises";

const outputs = await client.platform.sessions.outputs.list(session.id);
for (const output of outputs.data) console.log(output.filename, output.size_bytes);

const response = await client.platform.sessions.outputs.content(session.id, "report.csv");
const bytes = new Uint8Array(await response.arrayBuffer());
await writeFile("report.csv", bytes);

for await (const thread of client.beta.sessions.threads.list(session.id, {}, beta)) {
  console.log(thread.id);
}
let repository;
for await (const resource of client.beta.sessions.resources.list(session.id, {}, beta)) {
  console.log(resource.id, resource.type);
  if (resource.type === "github_repository") repository ??= resource;
}
// Only a `github_repository` resource takes a new token.
const rotated = await client.beta.sessions.resources.update(
  repository.id,
  { session_id: session.id, authorization_token: process.env.GITHUB_TOKEN },
  beta,
);
// `rotated` doesn't carry the token: never print the request body.
```

If you only need the response headers, `await response.body?.cancel()` releases the connection without reading the
bytes; a body left unread keeps it taken.

## Read the sessions from the CLI

The CLI reads the same history without writing code:

```sh
nouter-platform sessions list --agent <agent-id> --status idle --since 2026-11-01
nouter-platform sessions get <session-id>
nouter-platform sessions events <session-id> --type span.model_request_end
```

`sessions list` filters by `--agent`, `--agent-version` (it needs `--agent`), `--user-profile`, `--status` (repeated
or comma-separated), `--since`/`--until` (a date or RFC 3339) and `--order`, and `--include-archived` adds the archived
ones; each row carries `MODEL` between `AGENT` and `USER` (the session's `agent.model.id`, `-` when absent). `get`
prints the session with its stats, its tokens and its cost, and in text prints `Model:` after `Agent:` with the
resolved model the session runs with (overrides applied, `-` when absent); `--json` and `sessions update` do not
change. `events` prints the trace, one line per event.
Every session carries its cost in `usage.list_cost` (whole cents, rounded to the nearest cent), with or without a
budget: without one it is the sum of its model requests in the usage ledger. The detail also brings
`_oma.effective_budget`: the spend cap enforced now and where it comes from (`session`, `agent`, `organization` or
`deployment`), or `null` when no cap applies. It is the cap in effect now, not the one at creation, and `get` prints it
as `Budget: $0.50 USD (organization)`.
The three accept `--json` for the raw response. These commands read agent sessions, not the login sessions of
`auth sessions`, and they need a workspace credential: an organization key gets a 403 `workspace_required`.

The threads of a multiagent session have their own commands. `threads list` prints one row per thread, with its
status, agent, parent, created time, `CONTEXT` (from `context_size`, between `CREATED` and `COST`), cost and whether
it is archived; `CONTEXT` and `Context` print `-` when `context_size` is missing or null. `threads get` prints the
detail lines of one thread; `threads events` prints its trace, one line per event; `threads stream` follows one
thread until `session.thread_status_idle` or `session.thread_status_terminated`, and `--json` writes NDJSON.
`threads archive` asks for `--yes`, can't be undone and leaves the thread `terminated`. A thread that is not `idle`
answers 409 `session_thread_not_idle`, and a thread with an open workflow run answers 400 `workflow_run_open` until the
run ends.

```sh
nouter-platform sessions threads list <session-id>
nouter-platform sessions threads get <session-id> <thread-id>
nouter-platform sessions threads events <session-id> <thread-id>
nouter-platform sessions threads stream <session-id> <thread-id> --json
nouter-platform sessions threads archive <session-id> <thread-id> --yes
```

`sessions update` changes a session with only the fields you pass: `--title <title>` or `--clear-title`,
`--metadata key=value` and `--remove-metadata key` (a patch, where the removal sends `null`), `--budget <usd>` or
`--clear-budget --yes` (removing the budget is one-way), `--vault-id`, repeated, and `--agent`, a JSON object with
`tools` and/or `mcp_servers` (the only fields updatable mid-session, replacing the whole value; the session must not
be running). It prints the session detail, or the raw response with `--json`, and a failed request warns that the
change may have been applied anyway. The server enforces the limits: `--title` takes 1 to 500 characters and
`--metadata` holds at most 16 pairs, keys of 1 to 64 and values up to 512 characters; the 16-pair cap is the server
refinement of the contract. `tools: []` or `tools: null` clears the session's tools (`null` and `[]` are the same for
list fields); with skills in effect it returns 400 `agent_tools_required_for_skills` and the message names the `skill`
tool for an `end_user` agent in a `none` environment (unless `skill_mount` is `inline`), otherwise `read`.

```sh
nouter-platform sessions update <session-id> --title "Order 1234"
nouter-platform sessions update <session-id> --metadata team=payments --remove-metadata scratch
nouter-platform sessions update <session-id> --vault-id <vault-id> --budget 5
nouter-platform sessions update <session-id> --agent '{"tools":[],"mcp_servers":[]}'
```

The `span.*` events are the trace of each model request: `span.model_request_end` shows its input and output tokens.
The body of the request to the model is not in the API yet; [pending](pending.md) has the route and its owner.

## Run a session from the CLI

The cycle is `create`, `stream`, `send` and `archive`. They need a workspace credential with `sessions:write` and
`sessions:read`: a workspace key, or a CLI session of someone with that role; an Admin API key of the organization
gets a 403 `workspace_required`. `--environment` is required at create, and there is no default one.

`--user-profile` sets `user_profile_id`; `--budget` takes dollars with up to two decimals (`5` or `5.25`);
`--agent-version` pins one version of the agent instead of the last one; `--title` takes up to 500 characters; and
`--metadata key=value` is repeatable, with the last value winning for a key, at most 16 pairs, keys of 1 to 64 and
values up to 512 characters (server-validated). `--agent` also takes a JSON object (`type` `agent_with_overrides`
with `id`
and optional `model`, `tools`, `mcp_servers`, `skills` and `system`): each field replaces the agent's value for
the session and is not merged; `--agent-version` can't be used with the object. `--async-tools enabled|disabled`
turns on work while tool calls run (disabled by default; `enabled` fails on models that do not support it);
`--initial-event '<json>'` and `--resource '<json>'` are repeatable JSON objects for `initial_events` (up to 50,
`user.message` or `user.define_outcome`, at most one outcome and 100 file-sourced document blocks) and `resources`
(up to 500 `file` and 8 `memory_store`); `--vault-id <id>` is repeatable for `vault_ids`; `--conversation-key <key>`
sets `conversation_key`. The CLI rejects an unknown enum value, a non-object JSON or an empty value before the
request; the server validates the limits. A 4xx from the create proves the session was not created, so the "run
`sessions list`" warning only appears when there was no response or a 5xx.

The server's refusals on a session carry their code: `budget_amount_not_positive` (400) when
`budget.max_list_cost.amount` is not a positive integer, `workflows_not_supported_for_audience` (400) for an `end_user`
session with an agent whose `multiagent.workflows.type` is `enabled`, `session_runtime_environment_reserved` (400) for
the internal session-runtime environment of `/openai`, and `model_effort_not_supported` (400) when the model does not
support the requested effort level. `sessions archive` answers 400 `workflow_run_open` while a workflow run is open,
before the 409 `session_running`, and so does `sessions update` that changes `agent`.

`sessions send` sends a `user.message` from the positional, `-f <path>` or stdin (one place at a time), or any of
the seven contract events with `--event '<json>'` (repeatable) or `--events-file <path>` (a JSON array or an object
with `events`): `user.message`, `user.interrupt` (optionally with `session_thread_id`), `user.tool_confirmation`
(`result` `allow` or `deny`, `tool_use_id`, and `deny_message` only with `deny`), `user.custom_tool_result`,
`user.define_outcome`, `user.tool_result` and `system.message`. Because it can approve or deny a tool call, it is the
scriptable path for a session waiting on confirmation. Unknown event types, invalid JSON, non-objects and empty
values exit 64 before the request; events can't be mixed with a positional or `-f` message and don't read stdin (so
`--api-key-stdin` works with them), and the server validates the shape and rules of each event. `-f <path|->` is
always the message (`-` reads it from stdin), even when its text is JSON; `--events-file` is the events document. A
`user.tool_confirmation` whose target carries an `evaluated_permission` other than `"ask"` is 400
`tool_confirmation_not_ask`. `search_result` blocks in `user.tool_result` and `user.custom_tool_result` accept an
optional `cache_control` (`{ type: "ephemeral", ttl?: "5m" | "1h" }`); it is stored, returned with the event and
forwarded to the model provider in the native block, while other providers render the block as plain text and ignore
it.

A turn that reaches 500 consecutive model replies that only call server-side tools, or an ACP agent that returns
`max_turn_requests`, ends with a `session.error` of type `tool_use_limit_reached_error`, `retry_status: exhausted` and
the session idle with `stop_reason: retries_exhausted`; continue with a new `user.message`. Turns that call sandbox or
client tools no longer stop at a step limit. A turn that reaches the 60-minute execution time limit, or the ACP
per-turn timeout, closes with `unknown_error`, the message `The turn reached the execution time limit.`,
`retry_status: exhausted` and `stop_reason: retries_exhausted`.

```sh
nouter-platform sessions create --agent <agent-id> --environment <environment-id> --title "Order 1234"
nouter-platform sessions create --agent <agent-id> --environment <environment-id> --agent-version 3 \
  --metadata team=api --metadata env=dev
nouter-platform sessions create --agent '{"type":"agent_with_overrides","id":"<agent-id>","model":"<model-id>"}' \
  --environment <environment-id>
nouter-platform sessions create --agent <agent-id> --environment <environment-id> --async-tools enabled \
  --initial-event '{"type":"user.message","content":[{"type":"text","text":"Hola"}]}' \
  --resource '{"type":"file","file_id":"<file-id>"}' --vault-id <vault-id> --conversation-key support-1234
nouter-platform sessions stream <session-id>       # in another terminal, before sending
nouter-platform sessions send <session-id> "Where is order 1234?"
nouter-platform sessions send <session-id> --event '{"type":"user.tool_confirmation","result":"deny","tool_use_id":"<tool-use-id>","deny_message":"not now"}'
nouter-platform sessions send <session-id> --events-file events.json
nouter-platform sessions archive <session-id> --yes
```

`sessions stream` first reads the history backwards from the newest event to the newest `user.message`, inclusive,
and prints that turn in order; with no `user.message` it seeds the whole history. Then it follows the live stream and
stops on `session.status_idle` (exit 0, or 1 with `retries_exhausted` or `credential_failed`),
`session.status_terminated` and `session.deleted`. A stream that closes without a stop exits 1 with the message to run
it again, and Ctrl-C exits 130. Agent text goes to stdout, while `[tool: …]`, `[error: …]`, `[redacted]` and
`Idle (…)` go to stderr, so a pipe receives only the answer; `--json` writes one NDJSON event per line.

Starting the seed at the newest `user.message` is what makes `send` and `stream` work back to back: an idle from an
earlier turn does not end the command. A session that is already `terminated` or archived at open prints that there
is nothing to stream and exits 0, without opening the stream.

`--event-delta agent.message` (or `agent.thinking`, repeatable or comma-separated) sends `event_deltas[]` on the
stream; with `--json` each `event_start` and `event_delta` frame prints as its own NDJSON line as it arrives, without
an `id` of its own, and in text the delta text streams to stdout as it arrives, sanitized. The full `agent.message`
still arrives once it is persisted. The same flag works on `sessions threads stream`.

`sessions archive` asks for `--yes` and can't be undone. A CLI session asks to confirm it's you before archiving, and
a `running` session gets a 409 `session_running`: wait until it goes idle. A second archive returns 200 with the same
session and archived timestamp. The command does not retry that 409.

## Attach the terminal and delete

`sessions connect` attaches the terminal to a session: it prints the full history, follows the live stream with
`Last-Event-ID` and sends each line you type as a `user.message`. It needs an interactive terminal with
`sessions:read` and `sessions:write`; in scripts, use `sessions stream` and `sessions send`. A line that starts with
`:` is a command: `:allow <tool-use-id>` and `:deny <tool-use-id> [reason]` answer a tool call waiting for approval
(`user.tool_confirmation`), `:interrupt` stops the agent (`user.interrupt`) and `:quit` or `:detach` detaches. A
literal message that starts with `:` goes as `::texto`. When a `session.status_idle` reports
`stop_reason.type: requires_action`, the view prints the pending `event_ids`. In `terminated`, `deleted` or archived
the view is read-only and nothing is sent. Ctrl-C and Ctrl-D detach with exit 0 and `Detached.`; the session keeps
running, and connecting again loads its full history.

```sh
nouter-platform sessions connect <session-id>
nouter-platform sessions connect <session-id> --verbose
```

`sessions delete` removes one session for good with `DELETE /v1/sessions/{sessionId}`: its events, threads,
resources, initial events and memory-store links go with it. It asks for `--yes` and needs `sessions:admin`; a
`running` session gets a 409 `session_running`. An archived session can be deleted, and a second delete gives a 404
`Session <id> does not exist; it may already have been deleted.`. A network failure does not prove the delete did
not happen: run `sessions list` first. Before deleting or archiving more than one session, follow
[Deleting and irreversible operations](../SKILL.md#deleting-and-irreversible-operations): list them, count them and
wait for an explicit yes.

A CI regression suite that opens sessions and deletes them uses a service account with `sessions:admin`: that
credential deletes without elevation and needs nothing else. A person's CLI session (`nps_`/`npo_`) confirms once
with `nouter-platform elevate`: a command that asks for elevation on a remote machine or without a terminal offers the
elevation itself through the device flow (it prints the URL and the pairing code and waits for the browser approval),
while on a local interactive terminal it opens the browser; in CI without a terminal it does not offer the step-up,
so a non-interactive script uses the service account.

```sh
nouter-platform sessions delete <session-id> --yes
```

## API routes

All of these are in `api/openapi.yaml`. Archiving a session is the normal end of a conversation; `sessions delete`
removes a session for good, with its events, threads, resources, initial events and memory-store links, and
`sessions resources delete` removes one resource.

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/sessions` | `sessions:read` |
| `POST` | `/v1/sessions` | `sessions:write` |
| `GET` | `/v1/sessions/{sessionId}` | `sessions:read` |
| `POST` | `/v1/sessions/{sessionId}` | `sessions:write` |
| `DELETE` | `/v1/sessions/{sessionId}` | `sessions:admin` |
| `POST` | `/v1/sessions/{sessionId}/archive` | `sessions:write` |
| `GET` | `/v1/sessions/{sessionId}/events` | `sessions:read` |
| `POST` | `/v1/sessions/{sessionId}/events` | `sessions:write` |
| `GET` | `/v1/sessions/{sessionId}/events/stream` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/outputs` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/outputs/{filename}` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/resources` | `sessions:read` |
| `POST` | `/v1/sessions/{sessionId}/resources` | `sessions:write` |
| `GET` | `/v1/sessions/{sessionId}/resources/{resourceId}` | `sessions:read` |
| `POST` | `/v1/sessions/{sessionId}/resources/{resourceId}` | `sessions:write` |
| `DELETE` | `/v1/sessions/{sessionId}/resources/{resourceId}` | `sessions:admin` |
| `GET` | `/v1/sessions/{sessionId}/threads` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/threads/{threadId}` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/threads/{threadId}/events` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/threads/{threadId}/stream` | `sessions:read` |
| `POST` | `/v1/sessions/{sessionId}/threads/{threadId}/archive` | `sessions:write` |

## Pitfalls

- Open the stream before sending the event; the stream does not end by itself.
- `sessions stream` seeds the last turn and skips an event id it already printed. It stays listening until a stop
  event, so a session that never goes idle keeps it open until Ctrl-C (exit 130).
- The first resumable event is not the answer, and a queued event is not an anchor: resuming with it gives `400`.
- `user_profile_id` is fixed at create and cannot change after.
- An output download returns a `Response`: read `arrayBuffer()`/`text()` or cancel `body`, or the connection stays
  taken.
- Every Managed Agents call needs `anthropic-beta: managed-agents-2026-04-01`; `client.platform.sessions.outputs` sends
  it for you.

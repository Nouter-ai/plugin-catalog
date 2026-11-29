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

## Outputs, resources and threads

- **Outputs** are the files the agent produced. List them and download one by name. The pinned SDK has no typed
  `sessions.outputs` resource, so call these two routes through the official client, which is public and readonly:
  ``await client.anthropic.get(`/v1/sessions/${sessionId}/outputs`)``. `client.platform.request` does not apply here:
  it only takes `/v1/oma/…` paths.
- **Resources** are what the session mounts (a repository, a file, a memory store), through
  `client.beta.sessions.resources` (`list`, `add`, `retrieve`, `delete`).
- **Threads** are the sub-conversations the agent spawns, through `client.beta.sessions.threads` (`list`, `retrieve`,
  `archive`), each with its own events and stream under `threads/{threadId}/events`.

```js
for await (const thread of client.beta.sessions.threads.list(session.id, {}, beta)) {
  console.log(thread.id);
}
for await (const resource of client.beta.sessions.resources.list(session.id, {}, beta)) {
  console.log(resource.id);
}
```

## API routes

All of these are in `api/openapi.yaml`. Archiving a session is the normal end of a conversation; hard deletion of a
session or a resource is outside this guide.

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/sessions` | `sessions:read` |
| `POST` | `/v1/sessions` | `sessions:write` |
| `GET` | `/v1/sessions/{sessionId}` | `sessions:read` |
| `POST` | `/v1/sessions/{sessionId}` | `sessions:write` |
| `POST` | `/v1/sessions/{sessionId}/archive` | `sessions:write` |
| `GET` | `/v1/sessions/{sessionId}/events` | `sessions:read` |
| `POST` | `/v1/sessions/{sessionId}/events` | `sessions:write` |
| `GET` | `/v1/sessions/{sessionId}/events/stream` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/outputs` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/outputs/{filename}` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/resources` | `sessions:read` |
| `POST` | `/v1/sessions/{sessionId}/resources` | `sessions:write` |
| `GET` | `/v1/sessions/{sessionId}/resources/{resourceId}` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/threads` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/threads/{threadId}` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/threads/{threadId}/events` | `sessions:read` |
| `GET` | `/v1/sessions/{sessionId}/threads/{threadId}/stream` | `sessions:read` |
| `POST` | `/v1/sessions/{sessionId}/threads/{threadId}/archive` | `sessions:write` |

## Pitfalls

- Open the stream before sending the event; the stream does not end by itself.
- The first resumable event is not the answer, and a queued event is not an anchor: resuming with it gives `400`.
- `user_profile_id` is fixed at create and cannot change after.
- Every Managed Agents call needs `anthropic-beta: managed-agents-2026-04-01`.

# Messages and Claude Code

`POST /v1/messages` and `POST /v1/messages/count_tokens` speak the shape of the Anthropic Messages API, so Claude Code
and any client of that API can call the platform instead of a gateway. The platform adds the key, the model definition
and the ledger; it does not translate the body or the stream.

The long form —the provider passthrough, the privacy rules and every status— is in the integration guide
([messages-api.md](https://github.com/Nouter-ai/platform/blob/main/docs/integration/messages-api.md)); this page is the
tour. A model not enabled for the organization is a `404`, and the envelopes are in [errors](errors.md).

## The official client

`client.anthropic` is a full `Anthropic` client from `@anthropic-ai/sdk`, mounted at the platform base URL. Its
`messages` resource is the official one: `create`, `stream` and `countTokens`. The key goes in `apiKey`, which the SDK
sends as `x-api-key` for the platform. The SDK resolves the credential as `apiKey`/`authToken` option > the `profile`
option > `NOUTER_PLATFORM_API_KEY` > the active CLI profile, so `new NouterPlatform()` takes the credential that
`nouter-platform login` wrote. For `/v1/messages` use a credential with `messages:write`, not a CLI session; an
organization inference key with `messages:write` also sends `anthropic-workspace-id` with the workspace it picks, and
a federation token travels as `Authorization: Bearer` (with `credentials` or `authToken`).

```ts
import { NouterPlatform } from "@nouter/platform";

const client = new NouterPlatform({
  apiKey: process.env.NOUTER_PLATFORM_API_KEY,
  baseURL: process.env.NOUTER_PLATFORM_BASE_URL,
});

const reply = await client.anthropic.messages.create({
  model: "claude-sonnet-5-5", // the model's model_id, not a list the SDK knows
  max_tokens: 1024,
  messages: [{ role: "user", content: "Where is order 1234?" }],
  speed: "standard",
});

const { input_tokens } = await client.anthropic.messages.countTokens({
  model: "claude-sonnet-5-5",
  messages: [{ role: "user", content: "Where is order 1234?" }],
});
```

## The flag and the models

`MESSAGES_API_ENABLED` mounts only these two routes. When it is off (the default), an authenticated request to either
route gets a `404`, and `GET /v1/models` does not depend on the flag.

The `model` in the body is a model enabled for the organization: the route looks the value up by its `model_id` and
forwards its real model to the gateway. A model alias from the catalogue is accepted too: it resolves to the
canonical `model_id` for the lookup, and the response keeps the exact string sent; usage and cost record the
canonical model id. There is no fixed list, and a model not enabled for the organization is a `404` whose body is the
same as another organization's model. Models of the Anthropic protocol (`ant`, `anthropic`, `ant-compatible`) serve
the route, and so do models that declare `messages_api`; a model of another protocol without it is a `400`
`invalid_request_error` that names the `messages_api` field and carries no `error_code`. On a batch, the worker
records that refusal as `wrong_protocol`.

## Stop reasons and refusals

`stop_reason` is the provider's string: `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `pause_turn`, `refusal`,
`model_context_window_exceeded` or `schema_enforcement_failed`. On models later than Claude 5.5, a response with
structured outputs or strict tool calls can stop with `schema_enforcement_failed` when the output didn't match the
schema: discard the response and don't run its tool calls. A refusal is a 200 response with `stop_reason: "refusal"`
and a `stop_details` object (`type: "refusal"`, `category` and `explanation`), or `null` for every other stop reason;
new categories can appear. In a stream, both arrive in the `delta` of the `message_delta` event.

## The speed

`speed` is a first-level body field, `"standard"` (the default) or `"fast"`, as in the Anthropic API. The response's
`usage.speed` reports the speed that ran; a provider downgrade of a `fast` request to standard is reported and billed
as standard. The price is the speed's: `speeds.fast.pricing` of the model, usually above standard.

Fast belongs to the model and its surfaces. A model without `speeds.fast` answers `400` `invalid_request_error` with
`error.details.error_code: "model_speed_not_supported"`, and so does a fast whose `surfaces` does not include
`messages`. A fast whose policy is not zero retention with a DPA and has no operator acceptance is
`model_speed_not_external_eligible`. The model, its speeds and its policy are in
[models and usage](models-usage.md).

A `speed` other than `"standard"` or `"fast"` (and not `null`) answers 400 `invalid_request_error` with
`error.details.error_code: "invalid_speed"`. `diagnostics`, when present, must be `null` or an object whose
`previous_message_id` is a string of 1 to 256 characters or `null`; any other value is 400 with
`error.details.error_code: "invalid_diagnostics"`. `count_tokens` does not validate `diagnostics` and drops the field.

## Counting tokens

`countTokens` hits `POST /v1/messages/count_tokens`. It is not always supported: when the provider answers `404` or
`405`, the platform normalizes it to a `404` `not_found_error` with `count_tokens is not supported for model X`. There
is no local estimate; count differently or skip the estimate.

`count_tokens` has its own per-organization requests-per-minute limit (5,000 by default), separate from Messages and
from the per-key or per-member bucket. When it is enabled the route does not consume the per-key/per-member bucket and
no longer emits `RateLimit-*`; it returns 429 `rate_limit_error` with
`error.details.error_code: "count_tokens_rate_limited"` and `anthropic-ratelimit-requests-*`. With the limit set to 0,
the route falls back to the per-key/per-member bucket as before. `GET /v1/oma/rate_limits` lists it as
`count_tokens_requests_per_minute`.

## Files in a message

`POST /v1/messages` and `POST /v1/messages/count_tokens` accept a Nouter Files API `file_id` in a top-level
`document` or `image` block of a `user` message (`source: { type: "file", file_id }`). The credential also needs
`files:read` (otherwise 403 `permission_error` with `scope_insufficient`). Up to 100 distinct files may be referenced
per request; repeated ids are looked up and read once, and each appearance counts toward the expansion. The file is
looked up in the workspace of the request and sent inline (base64 for PDFs and images, UTF-8 text for `text/plain`);
a missing, foreign, deleted or expired file returns 404 `File <id> was not found`. The 32 MiB body limit applies to
the received body plus the file expansion, and large expansions can answer 529 `overloaded_error` with
`Retry-After: 5`.

## Pre-warming the cache

A request with `max_tokens: 0` populates the prompt cache without generating a
response. Put `cache_control` on the last block shared with the follow-up
request (typically the `system` prompt or the tool definitions), not on the
placeholder user message, which can be any non-empty text (the CLI example uses
`warmup`); otherwise the cache entry is keyed to the placeholder and the
follow-up will not hit it. Use the same thinking configuration and
`output_config.effort` as the follow-up requests: those values are rendered
into the prompt, so a pre-warm with a different configuration writes an entry
your real traffic never hits.

The response has `content: []`, `stop_reason: "max_tokens"` and a fully
populated `usage`; no output tokens are billed. A pre-warm incurs a cache write
charge if the prefix is not already cached; check
`usage.cache_creation_input_tokens` to confirm a write occurred. The cache TTL
still applies: with the default five-minute cache, send a new pre-warm at least
every five minutes, or use the one-hour cache duration for longer gaps.

The API rejects `max_tokens: 0` with an `invalid_request_error` when the request
carries `stream: true`, extended thinking (`thinking.type: "enabled"`),
structured outputs (`output_config.format`) or `tool_choice` of
`{"type": "tool", ...}` or `{"type": "any"}`, and inside a Message Batch.

## From the CLI

The two routes have a command each, over the same models and the same key:

```sh
nouter-platform messages create --model claude-sonnet-5-5 \
  --message '{"role":"user","content":"Where is order 1234?"}' --max-tokens 1024
nouter-platform messages create --model claude-sonnet-5-5 \
  --message '{"role":"user","content":"warmup"}' --max-tokens 0
nouter-platform messages count-tokens --model claude-sonnet-5-5 \
  --message '{"role":"user","content":"Where is order 1234?"}'
# an organization inference key with messages:write picks the workspace
nouter-platform messages count-tokens --model claude-sonnet-5-5 --workspace-id wrkspc_123 \
  --message '{"role":"user","content":"Where is order 1234?"}'
```

The default output is text: `create` prints the text blocks of `content` on stdout and one line of metadata on
stderr (`model=<id> stop_reason=<reason> input_tokens=<n> output_tokens=<n>`, with `-` in what is missing), and
`count-tokens` prints `Input tokens: <n>`. With `--json`, both print the raw response on stdout and nothing on stderr.

The credential has to carry `messages:write`: a workspace API key, an organization-scoped API key, a federation token
(`NOUTER_PLATFORM_FEDERATION_*`), or an API key or token sent as a bearer by `--auth-token-stdin`. A CLI session of
`login` (`nps_`/`npo_`) exits 1 in the CLI before the request, from a saved profile, `NOUTER_PLATFORM_API_KEY` or
either stdin flag. A federation token and any credential piped with `--auth-token-stdin` go as Bearer in the
`Authorization` header, without `x-api-key`. A workspace key uses its own workspace; an organization inference key with
`messages:write` picks the workspace with the global `--workspace-id` (or `NOUTER_PLATFORM_WORKSPACE_ID`, or the
profile's `workspaceId`, which is not applied when `NOUTER_PLATFORM_API_KEY` wins), sent as `anthropic-workspace-id`;
without a workspace the server answers 400 `invalid_request_error`. With a federation token the workspace comes from
the exchange and the header, if sent, must match it or the server answers 404 `not_found_error`. An Admin key or an
organization key without `messages:write` gets 403 `workspace_required`. The `backend` and `ci` presets do not include
`messages:write`. The header is sent only on this family: a profile's `workspaceId` never travels on other commands,
and `--workspace-id` on a command that does not use it exits 64.

With `--max-tokens 0` the request pre-warms the prompt cache without generating a response: `stdout` stays empty, the
metadata line shows `stop_reason=max_tokens`, and `--json` prints the raw response with
`usage.cache_creation_input_tokens`. `messages count-tokens` has no `--max-tokens` and its request does not carry
that field.

`--tool` (repeatable), `--tool-choice`, `--thinking`, `--stop-sequence` (repeatable), `--output-config`,
`--cache-control`, `--metadata` and `--diagnostics` travel as top-level flags and win over `--body`. `--metadata`
takes a JSON object. `--diagnostics` takes a JSON object with `previous_message_id` (`{"previous_message_id":null}`
in the first turn) or `null` to turn diagnostics off. `--stream` streams the answer: text deltas go to stdout (one
newline per text block, like without streaming), the metadata line to stderr, and `--json` prints one event per line;
a stream that ends without `message_stop` exits 1 because the response is incomplete. A `stream: true` in `--body`
needs `--stream`.

Two divergences from the reference: `--message` takes strict JSON, not the unquoted example; and `--body <path|->`
carries the fields without a flag (`temperature`, `top_p`, `top_k`, `inference_geo`…) mixed into the body, with the
flags winning.

## Message Batches

The Message Batches API sends up to 100,000 Messages requests in one call and reads the results as JSONL. It depends
on the environment: enabled in staging and off in prod, where the six routes answer 404 (the 404 of `create` and
`list` in the CLI adds `Message Batches may be disabled in this environment.`). A batch belongs to a **workspace**:
a workspace key runs it in its own, and an organization inference key with `messages:write` chooses it with
`anthropic-workspace-id` (without the header, a 400). An Admin key or an organization key without `messages:write`
gets a `403` `workspace_required` on all six. A batch is `in_progress` until it ends; canceling it moves it to
`canceling` and then `ended`. It expires 24 hours after `created_at`, and its results stay downloadable for 29 days,
after which the batch is archived.

The body of `POST /v1/messages/batches` is `{ "requests": [{ "custom_id", "params" }] }`, from 1 to 100,000 requests
and at most 256 MiB. `custom_id` is 1 to 64 characters of `[a-zA-Z0-9_-]`, unique in the batch; `params` is the body
of `POST /v1/messages` without `stream`. The route parses the body as it arrives and answers `200` with the
`message_batch` in `in_progress`; it does not queue inside the request. `request_counts` reports everything as
`processing` until the batch ends, then the real counts.

A request the batch cannot run (`stream: true`, `speed`, `fallbacks`, a missing `max_tokens`) does not reject the
batch: that request ends `errored` with `invalid_request_error`. A model the policy rejects also ends `errored` with
`invalid_request_error`, and the worker records its policy code (`model_not_enabled`, `model_pricing_required`, …) or
`wrong_protocol`; a key it cannot decrypt ends `api_error` without an `error_code`.

| Method | Path | What it does |
| --- | --- | --- |
| `POST` | `/v1/messages/batches` | Create a batch; `200` with the `message_batch` in `in_progress` |
| `GET` | `/v1/messages/batches` | List the workspace's batches, newest first; `limit` 1 to 1000, cursor `before_id`/`after_id` |
| `GET` | `/v1/messages/batches/{batchId}` | Read one batch; another workspace's batch is a `404` |
| `POST` | `/v1/messages/batches/{batchId}/cancel` | Cancel; idempotent while `canceling`, `400` once `ended` |
| `DELETE` | `/v1/messages/batches/{batchId}` | Delete an `ended` batch; an in-progress one is a `400` |
| `GET` | `/v1/messages/batches/{batchId}/results` | Download the JSONL; `400` before `ended`, `404` once archived |

The JSONL is one line per request, `{"custom_id": …, "result": …}`, with `result.type` equal to `succeeded`,
`errored`, `canceled` or `expired`; an `errored` carries the usual `error` envelope. The download is
`application/x-jsonl` with `Content-Disposition: attachment`. The platform assembles the file after the batch ends, so
an early download can get a `503` with `Retry-After`: retry then, do not poll faster. `results_url` is set once the
batch ended and is not archived; it is `null` before that and after the 29-day archive.

### From the CLI

The six commands take the same credential and workspace rules as `messages create` (an API key with
`messages:write`, not a CLI session; an organization key chooses the workspace with `--workspace-id`):

```sh
nouter-platform messages batches create --body requests.json
cat requests.json | nouter-platform messages batches create --body -
nouter-platform messages batches list --limit 100 --after-id msgbatch_01
nouter-platform messages batches get msgbatch_01
nouter-platform messages batches cancel msgbatch_01
nouter-platform messages batches delete msgbatch_01 --yes
nouter-platform messages batches results msgbatch_01
nouter-platform messages batches results msgbatch_01 -o results.jsonl --force
nouter-platform messages batches results msgbatch_01 --format jsonl --transform custom_id
```

`create` sends the file or stdin as a stream, without loading it into memory, and exits 1 before the request for a
file over 256 MiB; `-` does not read a terminal and can't be combined with `--api-key-stdin` or `--auth-token-stdin`.
A local failure reading the file or stdin is reported as such, not as a network error. It never retries, so a
network failure says the call may have reached the server and points to `messages batches list`; an unreadable or
truncated 2xx says the batch may have been created and points there too. `list` follows the cursor up to `--limit`
results (default 30; `--limit 0` for every page), newest first: `--before-id` starts with the batches before that id
in the list (more recent) and `--after-id` with the ones after it (older).
`cancel` is idempotent while `canceling` and takes no `--yes`; `delete` needs `--yes` and only deletes an `ended`
batch. `results` streams the JSONL one result per line, prints errors such as `batch_not_finished` (400) or an
archived batch (404) as they come without waiting, always calls the effective `--base-url` (never the `results_url` of
the batch) and with `-o` writes to a temporary file in the same directory, renames it in 0600, refuses an existing
file without `--force` and rejects a symlink; `-o` can't be combined with `--json`, `--format`, `--transform` or `-r`.

The typed client `client.anthropic.messages.batches` covers `create`, `retrieve`, `list`, `cancel`, `delete` and
`results`; `results` follows the absolute `results_url` of the batch, so only use it when `results_url` is on the
same host. The `message_batch` and the JSONL are in `api/openapi.yaml`.

## Point Claude Code at the platform

Claude Code appends `/v1/messages` to `ANTHROPIC_BASE_URL` and talks with the Anthropic variables:

```sh
export ANTHROPIC_BASE_URL=https://platform.nouter.ai
export ANTHROPIC_AUTH_TOKEN="$NOUTER_PLATFORM_API_KEY"
unset ANTHROPIC_API_KEY ANTHROPIC_CUSTOM_HEADERS
claude -p "hello"
```

- **Without `ANTHROPIC_BASE_URL` there is no migration:** Claude Code keeps talking to its own API. The value is the
  platform URL with no trailing slash; the route is appended.
- **One key, in one place:** `ANTHROPIC_AUTH_TOKEN` travels as `Authorization: Bearer`, and `ANTHROPIC_API_KEY` as
  `x-api-key`. Either one; two different values in the same request are a `401`.
- **Coming from another gateway**, clear `ANTHROPIC_API_KEY` and `ANTHROPIC_CUSTOM_HEADERS`, which that gateway used,
  and make sure no other `ANTHROPIC_BASE_URL` is left in the profile.
- **An organization inference key** sends `anthropic-workspace-id` with the workspace of the request; without it the
  server answers 400 `invalid_request_error`. A workspace key uses its own workspace.
- Claude Code sends `anthropic-version` and its `anthropic-beta`; the platform forwards them and returns the SSE stream
  unchanged.

## The statuses you will see

| Status | `error.type` | When |
| --- | --- | --- |
| 400 | `invalid_request_error` | a missing `anthropic-workspace-id` on an organization key; a model that is neither Anthropic protocol nor `messages_api`; a model the policy rejects or a speed it does not support (with `error.details.error_code`) |
| 401 | `authentication_error` | a console cookie; a CLI session of `login`; two different credentials in one request |
| 403 | `permission_error` | a credential that is not an API key |
| 404 | `not_found_error` | a `model` not enabled for the organization, a `count_tokens` the provider does not support, or an `anthropic-workspace-id` that does not match the workspace of the credential |
| 413 | `request_too_large` | a body above 32 MiB |
| 429 | `rate_limit_error` | the organization limit is spent, or `count_tokens` hits `count_tokens_rate_limited`; it carries `Retry-After` in seconds |
| 503 | `api_error` | a workspace rate limit with a ceiling could not be read; `Retry-After: 5` and `error.details.error_code: "rate_limit_unavailable"` |
| 5xx | `api_error` | the provider key could not be decrypted (502, no `error_code` here; the sandbox inference proxy answers `{ error, error_code: "key_unavailable" }`) or the gateway call failed |

The model-policy codes come in `error.details.error_code`: `model_not_enabled` when the organization disabled the
model, `model_pricing_required` when the policy needs a price and the model has none, `model_not_external_eligible`
when the model is not eligible, and `model_speed_not_supported` or `model_speed_not_external_eligible` for a `fast`
the model or its policy does not allow. The whole set is in the
[errors section](https://github.com/Nouter-ai/platform/blob/main/docs/integration/messages-api.md#los-errores) of the
integration guide.

## API routes

Both are in `api/openapi.yaml` and need `messages:write`; a console cookie is not a credential here.

| Method | Path | Scope |
| --- | --- | --- |
| `POST` | `/v1/messages` | `messages:write` |
| `POST` | `/v1/messages/count_tokens` | `messages:write` |

A message that references a file with `file_id` also needs `files:read`.

## Pitfalls

- The route needs a credential with `messages:write`, not a console cookie or a CLI session of `login` (`nps_`/`npo_`);
  two different credentials in one request are a `401`.
- An organization inference key needs `anthropic-workspace-id`; without it the server answers 400, not 403.
- `ANTHROPIC_BASE_URL` has no trailing slash, and the other `ANTHROPIC_*` variables of an old gateway are cleared.
- `count_tokens` can be a `404`; do not assume every model supports it.
- `speed: "fast"` needs `speeds.fast` on the model and, for `messages`, `messages` in its `surfaces`.

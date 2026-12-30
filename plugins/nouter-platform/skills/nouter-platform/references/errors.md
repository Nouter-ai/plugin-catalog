# Errors and the request id

An error from the platform comes in one of two envelopes, and it always carries a `request_id`. The SDK turns it into
`PlatformApiError` for the typed `/v1/oma` resources; the official surfaces throw the official `APIError`. The
`request_id` is what support needs; the body is not, and the key never leaves the process.

## The two envelopes

The `/v1` routes and the `v1` family of `/v1/oma` use the `ApiError` envelope:

```json
{
  "type": "error",
  "error": {
    "type": "permission_error",
    "message": "This request needs the agents:write scope.",
    "retryable": false,
    "retry_after_ms": 1000,
    "details": { "error_code": "scope_insufficient" }
  },
  "request_id": "req_1Zx4Cv7Bn2Mq5Wr8Ty3Up6Ka"
}
```

The `text` family of `/v1/oma` —the API keys, the model cards, `me`…— uses a flat body, optionally with a stable
`error_code`:

```json
{ "error": "This request needs the keys:write scope.", "error_code": "scope_insufficient", "request_id": "req_6Yt3Gb8Nk1Pw4Qz7Hc2Lm5Sd" }
```

- `request_id` is `req_` plus 24 base62 characters. It comes in the body and in the `request-id` and `x-request-id`
  headers. An incoming `X-Request-Id` that matches `^[A-Za-z0-9_.:-]{8,128}$` is kept; anything else is replaced, not
  rejected.
- `error.type` follows the status: `401` is `authentication_error`, `403` is `permission_error`, `404` is
  `not_found_error`, `413` is `request_too_large`, `429` is `rate_limit_error`, `529` is `overloaded_error`, and the
  other `4xx` are `invalid_request_error`; the other `5xx` are `api_error`.
- `retryable` is always there in the `ApiError` envelope. It is `true` for `408`, `429`, `500`, `502`, `503`, `504` and
  `529`, and `false` for the rest, with two exceptions that also send `x-should-retry: false`: a `504` from the timeout
  of a write, and a `503` that left an `Idempotency-Key` in "might have applied".
- `details.error_code` is the stable code of the cause (`scope_insufficient`, `admin_required`, `quota_exhausted`,
  `spend_limit_reached`, `api_key_rate_limited`, `skill_not_found`, `agent_archived_error`, `internal_error` on a 500
  `api_error` when the feedback intake cannot compute the person's pseudonyms…). A client shows an `error.type` or a
  code it does not know as it comes instead of breaking: the list can grow.

## `PlatformApiError`

The typed resources of `client.platform` (for example `apiKeys`, `usage` and `modelCards`) throw a `PlatformApiError`,
which reads both envelopes into one shape:

| Field | Type | Holds |
| --- | --- | --- |
| `status` | `number` | the HTTP status; `0` when there was no response |
| `type` | `string` | `permission_error`, `rate_limit_error`, … |
| `errorCode` | `string \| null` | `details.error_code`, `error_code`, or `null` |
| `details` | `Record<string, unknown> \| null` | the envelope's `details`, or `{ scope }` in the text envelope |
| `retryable` | `boolean` | whether the call can be retried |
| `requestId` | `string \| null` | the `request_id` for support, or `null` |
| `retryAfterSeconds` | `number \| null` | the seconds of `Retry-After` on a `429` or `503`, or `null` |

`retryAfterSeconds` comes from the `Retry-After` response header, in whole seconds, and is `null` when the response
does not carry it; it does not change `retryable`. It also carries the human `message`, from `Error`. `retryable`
depends on the envelope: in the `ApiError` envelope it is the body's `error.retryable === true` and nothing else, so a
`5xx` the body marks not retryable stays `false`; in the `text` envelope, which has no `retryable`, it is `true` for
`429` or `5xx`; and when there was no response at all (a connection error or a timeout) it is `true`.

```ts
import { NouterPlatform, PlatformApiError } from "@nouter/platform";

const client = new NouterPlatform({
  apiKey: process.env.NOUTER_PLATFORM_API_KEY,
  baseURL: process.env.NOUTER_PLATFORM_BASE_URL,
});

try {
  await client.platform.usage.list({ days: "7" });
} catch (error) {
  if (error instanceof PlatformApiError) {
    console.error(error.status, error.type, error.errorCode, error.retryable, error.requestId);
    // Send error.requestId to support; retry only when error.retryable is true.
  }
  throw error;
}
```

## Minimum client version

The `v1` and `text` families of `/v1/oma` answer with `Nouter-Platform-Min-Client: <version>`, the minimum version of
the Nouter client packages the server announces, and with `Vary: User-Agent`. When the operator set a date and the
caller is one of our clients below that minimum, the response adds `Nouter-Platform-Min-Client-Sunset: <HTTP-date>`.
The header is informative: it changes neither the status nor the body. The CLI warns once per process on `stderr`
when its version is below the minimum, and the SDK calls `onClientVersionAdvisory` once per instance (with
`clientVersion` defaulting to `PLATFORM_SDK_VERSION`); without a callback the SDK prints nothing. With enforcement
on, a request from a Nouter client below the minimum —`OPTIONS` aside— gets `400 invalid_request_error` with
`error.details.error_code: "client_outdated"` and the fields `component` (`cli` or `sdk`), `current_version`,
`min_version` and `update_command`; in the SDK it is a `PlatformApiError` with `errorCode === "client_outdated"` and
those fields in `details`. Update with `npm install -g @nouter/platform-cli@latest` for the CLI or
`npm install @nouter/platform@latest` for the SDK.

## The official `APIError`

The official surfaces —`client.anthropic`, `client.beta` and the raw `client.platform.request`— throw the
`@anthropic-ai/sdk` error, not `PlatformApiError`. Catch `APIError` there and read its `status`, the body's
`error.error.type` and its `requestID`; a request that never got a response is an `APIConnectionError`.

## Retrying

A `POST` through `client.platform` is **not** retried: the SDK sets `maxRetries: 0`, because a retried create can mint
two keys, rotate twice or duplicate a delete. Only run it again on purpose. The official surfaces keep the official
policy, which honors `Retry-After`. A `429` is `rate_limit_error` and carries `Retry-After` in seconds (and the
`RateLimit-*` headers); wait that long instead of looping.

## The CLI

Every outcome has a stable exit code; with `--json`, an error also carries `error.code` (`USAGE` for a usage error).

| Code | When |
|---|---|
| 0 | The command succeeded. |
| 1 | The command failed: an API error, a 404, a refused request. |
| 2 | The outcome is unknown: `logout` could not reach the server, or `doctor` and `auth status` could not verify it. |
| 64 | The command was used incorrectly: a missing `--yes`, an invalid option, an unknown command or profile. |
| 75 | The login or the elevation could not start, or the request to start it failed. |
| 77 | Authentication or permission: a session limit, an installation mismatch, or elevation required. |
| 130 | The command was interrupted with Ctrl-C. |

For an API failure it prints the status, the type, the code and the `request_id`, and for a `4xx` the server's
`message`: `the server answered 400 (invalid_request_error): SKILL.md name must use lowercase letters, digits, and
hyphens, request req_…`. The message is sanitized to one line, redacted (`Bearer` tokens and the `oma_`, `nps_`,
`npo_` and `np_live_`/`np_test_`/`np_dev_` patterns become `[redacted]`) and truncated to 2000 characters, so a server
that repeats a credential does not leak it; a `5xx` carries no message. A `403` by scope shows `missing scope <scope>`
when the server names it. With `--json` the error envelope adds `type`, `scope` and `request_id` next to `code` and
`message`. The CLI masks the key in `argv` before anything else. A `403` by scope is a `permission_error`; in the
`text` family it says which scope is missing with `error_code: "scope_insufficient"`, and an admin-only write says
`admin_required`.

A `403` by credential names the credentials the route accepts (for example an Admin API key, an organization session,
an organization-scoped API key or a workspace credential) instead of a generic refusal;
`organization_session_route_not_allowed` says to drop `--profile admin` when the route accepts a workspace session. A
command whose route accepts only an Admin API key or an organization-scoped API key (`organization` in its `Access:`
line) gets a hint that names only those two, with the scope it needs, and not the `login --admin` session. A
`400` of validation names the field and, for an enum, the accepted values (`Invalid request field types[]: expected
one of "user.message", …`). `sessions events --type` rejects an unknown type locally with exit 64, lists the 43 types
of this CLI version and says to update the CLI (`npm install -g @nouter/platform-cli@latest`) if the type is new.

### An API key that stops working

An invalid, expired, revoked or disabled API key gets the same `401 authentication_error` (`Invalid API key`): the
server does not say which. A command prints `Could not list agents: the server answered 401 (authentication_error):
Invalid API key, request req_…` with exit 1; `auth status` prints `Valid: no` and `Validity error: Could not read the
account: …` with exit 77 (with `--json`, `valid: false` and `validity_code: "authentication_error"`). `keys list`
cannot be run with the key that stopped working: it needs another credential (`nouter-platform login` with another
key, or the console). With that credential, `keys list --status expired`, `--status disabled` or `--status archived`
(a revoked key) finds it, and the `EXPIRES` column shows the date. An expired key cannot be reactivated (`409
key_expired`): create a new key. A disabled key is turned back on with `keys update <key-id> --status active`; a
revoked key cannot be turned back on.

## Member and invitation codes

The organization member and invitation routes use these stable codes. `member_conflict` stays for `PATCH
/v1/oma/tenants/{tenantId}/members/{userId}` and `DELETE /v1/oma/me`; the member removal adds two codes of its own
and keeps `member_last_owner` when it would leave the organization without an owner:

| Status | `error_code` | When |
| --- | --- | --- |
| 400 | `cannot_remove_last_member` | `DELETE …/members/{userId}` on the organization's only member. |
| 409 | `concurrent_membership_change` | The member removal lost a race with another membership write. |
| 403 | `member_last_owner` | The removal would leave the organization without an owner (the last owner with other members). |
| 400 | `invite_already_exists` | `POST …/invitations` for an email that already has a pending invitation; the message names the invitation. |
| 400 | `already_member` | `POST …/invitations` for an email that already belongs to a member of that organization; the message names the user. |
| 400 | `invalid_limit`, `invalid_cursor` | A paginated list has a `limit` outside 1..1000 or both cursors together or a cursor that does not anchor. |

## Pitfalls

- Keep the `request_id`; it is the only thing support needs, and it is in the body and in the `request-id` header.
- A `POST` of `client.platform` is not retried; run it again only when you know it is safe.
- `PlatformApiError` is not what `client.anthropic` or `client.beta` throw; those are the official `APIError`.
- The CLI prints the status, the type, the code, the missing `scope`, the `request_id` and, for a `4xx`, the sanitized
  message; the key is redacted before printing.

# Models, usage and cost

The models an organization can call are those enabled for it in the platform catalogue. An agent points at one with
`agent.model = model_id`; a model alias from the catalogue is accepted and stored as its canonical `model_id`. The
usage is the ledger of every model request, grouped by day, model,
agent, its version, person, session or API key; the cost is a string in micro-USD.

## The catalogue and `/v1/models`

`models list` reaches `GET /v1/models` with a workspace CLI session (its role gives it `models:read` or
`messages:write`), a workspace key with one of those scopes, or an organization-scoped API key of an owner or admin;
the organization session (`login --admin`) isn't accepted on that route and an Admin API key lacks `models:read`.

`GET /v1/models` lists the models in the official Anthropic shape — `data[]` with `type: "model"`, `id`,
`display_name`, `created_at`, plus `has_more`, `first_id` and `last_id` — and every model adds an `_oma` block:
`data_policy`, `data_policy_verification`, `external_eligible`, `is_default`, `art`, `labels`, `serves_messages`,
`speeds`, `catalogue` and `sampling`. `_oma.is_default` comes from the organization's catalog access in `catalog`
mode and is always `false` in `cards` mode. The official `ModelInfo` type does not declare `_oma`, so read it from
the raw response.

`GET /v1/models/{modelId}` takes the canonical model id or an alias from the catalogue and always returns the
canonical id as `id`; an unknown id or alias is 404. The list does not repeat aliases.

The model's `_oma.data_policy` carries, besides `retention` and `dpa`, the provider's own terms for the data:
`retention_days` and `training`, each with its source in `retention_source` and `training_source`. A documented value
always comes with an https URL: `models get` prints it next to the value, and `models list` shows only `yes`, `no` or
`undocumented` in the `TRAINING` column. `training: "undocumented"` means the provider does not say; it does not
mean "no": never read it as "does not train".

```ts
import { NouterPlatform } from "@nouter/platform";

const client = new NouterPlatform({
  apiKey: process.env.NOUTER_PLATFORM_API_KEY,
  baseURL: process.env.NOUTER_PLATFORM_BASE_URL,
});

for await (const model of client.anthropic.models.list()) {
  console.log(model.id, model.display_name);
}

const one = await client.anthropic.models.retrieve("claude-sonnet-5-5");
```

A model carries its endpoint, its pricing and its data policy; provider keys are never returned. The catalogue is
managed by the operator: a write to `/v1/oma/model_cards` with an organization credential answers 403 `Only the
operator manages model cards`. A self-hosted installation with model cards manages them with `/v1/oma/model_cards`
as an owner or an admin, and the admin guide
([models.md](https://github.com/Nouter-ai/platform/blob/main/docs/integration/models.md)) is the long form. A card no
longer has its own default: `is_default` is not part of `/v1/oma/model_cards` (it was removed from the responses and
from the contract), and an old `is_default` on create or update is ignored. The model is required when creating an
agent and is stored on the version; a model alias resolves to its canonical id.

Saving a card with `POST /v1/oma/model_cards` or `POST /v1/oma/model_cards/{id}` answers 400
`{ "error": ..., "error_code": "invalid_provider" }` when `provider` is not a non-empty string; the list answers 400
`{ error: { type: "invalid_request_error", code: "invalid_timestamp", message } }` for a `created_after` or
`created_before` that is not an ISO-8601 timestamp. Saving an agent or starting a session whose model the policy
rejects answers 400 `invalid_request_error` with `error.details.error_code` set to one of `model_not_enabled`,
`model_not_external_eligible`, `model_pricing_required`, `model_speed_not_supported`,
`model_speed_not_external_eligible`, `model_effort_not_supported`, `model_card_credential_missing` (a model with no
credential of its own and no auth header) or `model_card_api_not_allowed` (a model whose API is outside the egress
guard).

## Model access

An owner or an admin chooses which models the organization can use in the console or through the Admin API. The
organization's default model cannot be disabled, and neither can its last enabled one; both cases return 409 with the
active agents and deployments that still depend on the model. Reading and changing access need an organization
credential: `org_models:read` for the reads and `org_models:admin` for the writes. A workspace key does not work.

- `GET /v1/oma/model_access` lists the non-retired models with `enabled` and `is_default`, paged by `after_id`.
- `GET /v1/oma/model_access/{model_id}` reads one row and its `dependencies`.
- `POST /v1/oma/model_access/{model_id}` enables the model; `{"is_default": true}` also makes it the default. It is
  idempotent, and a retired model returns 409 `model_retired`.
- `DELETE /v1/oma/model_access/{model_id}` disables it; it is idempotent, and the default or the last enabled model
  returns 409.

The CLI wraps the writes with `org_models:admin` and CLI elevation: `nouter-platform models enable <model-id>`,
`nouter-platform models default <model-id>` and `nouter-platform models disable <model-id> [--yes]`. `disable` reads
the dependencies and asks for confirmation in a terminal; outside one it requires `--yes`. A change can take up to a
minute to apply, and a request while a newly enabled model is still being set up answers 503 `api_error` with
`x-should-retry: true` and `Retry-After: 5`.

```ts
const access = await client.platform.modelAccess.list();
await client.platform.modelAccess.enable("claude-sonnet-5-5");
await client.platform.modelAccess.setDefault("claude-sonnet-5-5");
const detail = await client.platform.modelAccess.get("claude-sonnet-5-5");
await client.platform.modelAccess.disable("claude-sonnet-5-5");
```

## The usage

`GET /v1/oma/usage` reads the ledger. Send `days=7|30|90` or an explicit `starting_at`/`ending_at` (at most 366 days),
and `group_by[]` with up to five dimensions per request from `day`, `model`, `agent`, `agent_version`,
`user_profile`, `session`, `api_key`, `workspace` and `service_tier`; the CLI exposes the first six. A row grouped by
`agent_version` carries it, `null` when the request has no version. The response is
`{ from, to, ending_at, group_by, rows, next_page }`, plus `models`, `sessions` and `line_items` for the console.
Paging is `limit` (up to 10 000 rows) and the opaque `page` from `next_page`.

```ts
const usage = await client.platform.usage.list({ days: "7", group_by: ["day", "model"] });
for (const row of usage.rows) {
  console.log(row.day, row.model, row.cost_micros); // a string in micro-USD, or null
}
```

- **`cost_micros` is a string**, and it can be `null`: the model has no price for any request in that row. 1 cent of USD
  is 10 000 micro-USD. Never compare it as a number; parse it when you need to sum.
- **`unpriced_requests`** counts the requests of the row without a price. A row with `unpriced_requests > 0` is a
  partial total, not the full cost. It is never more than `requests`.
- `requests` counts model requests and `error_requests` the ones that ended in error; `cancelled_requests` are stream
  cuts and `estimated_requests` are billed from an estimate. `server_tool_use.web_search_requests` is the number of
  web search requests made in the row. The response declares `currency: "USD"`.
- The detail is near real time and best-effort; the rollups are daily. Reading needs the `usage:read` scope.

The CSV export is the same report: `client.platform.usage.export({ days: "7" })` hits `GET /v1/oma/usage/export` with
`format=csv` and returns the text.

## The cost report

`GET /v1/oma/cost` reads the cost of the organization in a range: `starting_at` and `ending_at`, `time_bucket_width`
(`1m`, `1h` or `1d`), up to five `group_by[]` dimensions (the 17 of the contract's enum; `cost_type` and `token_type`
don't count) and the same `*_ids[]` filters as the usage report. Each row has its `group` and a `cost` whose `amount`
and `list_amount` are decimal strings in cents with six decimals (`currency: "USD"`). `order_by` is `amount`,
`list_amount` or `time`; pass the response's `next_page` back as `page`, an opaque cursor tied to the same filters.
`requests` is `null` on the charge rows and with `cost_type` or `token_type`, so a total adds only the numbers it has.
Reading needs `usage:read`; a workspace key only sees its own workspace.

```ts
const cost = await client.platform.cost.list({
  starting_at: "2026-11-01",
  ending_at: "2026-12-01",
  group_by: ["model"],
  limit: 1000,
});
for (const row of cost.data) {
  console.log(row.group.model, row.cost.amount); // a string in cents with six decimals, like "41280.000000"
}
```

The range is floored to the bucket and the end is exclusive: without `time_bucket_width` the bucket is one hour
(`1h`), so the current hour is never in the report and a request made minutes ago appears only once its hour closes;
with `time_bucket_width: "1m"` (at most 24 hours of range) it appears once its minute closes. Without `starting_at` or
`ending_at` the server reads the last 7 full UTC days, up to the start of today, so today is not included.
`data_refreshed_at` is `null` when the range has no rows. The usage ledger (`GET /v1/oma/usage`, `usage --group-by
model`) has no such floor and includes the requests up to now, so for spend from the current hour read the ledger, or
wait for the bucket to close to see it here.

The SDK sends both range extremes and serializes the arrays as `group_by[]=model`; `next_page` is still yours to
follow, because `limit` only sets the page size. `context_windows: ["0-200k"]` filters by context tier (`0-200k` or
`200k-1M`, with OR between values) and excludes runtime and search charges, which have no tier. Grouping or filtering
by an actor needs `members:read` and answers
`403 scope_insufficient` without it: use an Admin API key with `members:read` (and `usage:read`) or an
organization-scoped API key with those scopes; the organization session (`login --admin`) isn't accepted on
`/v1/oma/cost`, and a workspace CLI session does not have `members:read`. `api_key_id` is a filter, not a replacement
for the actor: `--group-by api_key_id` never asks for that scope, but it does not tell you who made the request.

## The usage from the CLI

`nouter-platform usage` reads one page of the same ledger:

```sh
nouter-platform usage --days 7 --group-by day,model
nouter-platform usage --since 2026-11-01 --until 2026-11-30 --group-by model
nouter-platform usage --days 30 --group-by agent,agent_version --user-profile <profile-id>
```

`--days` takes `7`, `30` (the default) or `90`, and it does not combine with `--since`/`--until`; a date is
`YYYY-MM-DD` or RFC 3339, inclusive. `--group-by` is repeated or comma-separated, up to five of `day` (the default),
`model`, `agent`, `agent_version`, `user_profile` and `session`. `--bucket` takes `1m`, `1h` or `1d`; `--order-by`
takes `total_tokens`, `output_tokens`, `uncached_input_tokens`, `requests` or `time`, and `--order` takes `asc` or
`desc`. The filters are the contract's: `--api-key-id` (an empty value asks for the rows without a key), `--model`,
`--actor-id`, `--environment-id`, `--deployment-id` and `--agent-id` repeat or take a comma-separated list;
`--actor-type`, `--inference-geo`, `--speed`, `--context-window` and `--service-tier` repeat with values of their enum;
and `--user-profile` and `--workspace-id` take one value. An invalid enum value or an empty filter exits 64 before the
request. `--limit` is the rows of that one page, from 1 to 10 000 (1 000 by default); it is not the result cap that
the list commands accept.

The command prints one page and does not follow `next_page` by itself: on stderr it writes the full command that
repeats the page, with every flag that was used, and exits 0. The cursor alone is not enough, because it carries the
grouping and not the range:

```sh
Next page: nouter-platform usage --group-by day,model --days 7 --page <cursor>
```

Follow that command with the new `--page`; if the cursor has characters the shell interprets, it comes quoted. `--json`
prints the whole response, including `models`, `sessions` and `line_items`, and the same warning goes to stderr. The
cost of this report is `cost_micros`, in micro-USD with six decimals (`"3402110"` is `US$3.40211`); the session detail
of `sessions get` shows the list cost in cents (`"4"` is `US$0.04`). The two units never meet.

## The limits

An owner or an admin sets the limits in the console; the guide reads the effective ones. The owner or the admin can
also set them from the CLI session: `POST /v1/oma/usage_limits` takes the closed organization authority
`settings:admin`, only for that role, and asks for the session elevation first (`403 ELEVATION_REQUIRED` without it;
`403 admin_required` for any other role, before the elevation). The write command is the CLI's, not this guide's.
`GET /v1/oma/usage_limits` (no `agent_id` is the organization, with one is that agent) returns one entry per level with
`max_cost_micros` (the value of that level, `null` when it has none), `effective_max_cost_micros` (what applies, `null`
when it is off) and `effective_from`, which says where the value comes from: `agent` (the agent's own row),
`organization` (the organization's setting), `workspace` (the workspace caps `ws_day` and `ws_month`), `deployment` (the
deployment default) or `null` (off, or no cap). The schema also lists `user`, but none of these seven levels comes from
a member: `user` shows up in `GET /v1/oma/usage_limits/user_month`, the monthly cap per member, where it marks a
member's own override.

What each level caps:

- `conversation`: the spend of one session.
- `person_day`: what one person spends in a day through the agent.
- `agent_day`: what the agent spends in a day.
- `org_day` and `org_month`: the organization's daily and monthly spend.
- `ws_day` and `ws_month`: the workspace's daily and monthly spend. They live in the workspace only: they do not inherit
  from the organization or from the deployment default, and the first cap reached between them and `org_*` stops.

The CLI reads the same response: `nouter-platform usage limits` reads the organization's effective limits and
`nouter-platform usage limits --agent-id <agent-id>` reads an agent's. The table shows each cap in dollars
(`US$200.00`, with more decimals only when a cap does not fall on a whole cent) and `no limit` when the level is off;
`--json` prints the whole object, with the caps in micro-USD. An organization CLI session (`login --admin`) can read
them on servers with API 0.5.0 or newer.

`usage limits set` sets them the same way from the CLI: each level takes dollars with up to two decimals
(`--org-month 200` sends `200000000` micros) and `--clear` sends `null`. With `--agent-id` it writes the three levels
of that agent (`conversation`, `person_day`, `agent_day`). A workspace CLI session of an owner or an admin elevates
first and then writes; on servers with API 0.5.0 or newer an organization CLI session (`login --admin`) is also
accepted for the organization and agent levels (an older server returns 403
`organization_session_route_not_allowed`, and the CLI names the credential to use instead); an Admin API key with
`settings:admin` writes without elevation, and an organization-scoped API key with that scope also writes. A workspace
API key can't carry `settings:admin`.
A level with `max_cost_micros: null` inherits: the agent from the organization, and the organization from the deployment
default. A `"0"` turns that level off. An agent lists `conversation`, `person_day` and `agent_day`; the organization
also lists `org_day` and `org_month`, and the workspace caps `ws_day` and `ws_month` (the daily and monthly cap of the
workspace, `--ws-day` and `--ws-month` in `usage limits set`). `GET /v1/oma/usage_limits/consumption` shows the spend
per level and subject for a day (`day`, `kind`, `agent_id` and `user_profile_id` filter it), with `spent_micros`,
`limit_micros` and `resets_at`. Only subjects that spent something get a row; a level with a limit and no spend does
not.

`GET /v1/oma/usage_limits/notices` lists the 80 % and 100 % notices already sent, newest first, with the level, the
subject, the period, the threshold, the limit that was crossed and `sent_at` in RFC 3339. `kind`, `subject_id`,
`threshold`, `period` and `since` filter it. It does not carry the spend: read it in `/usage_limits/consumption`.
`PUT /v1/oma/usage_limits/user_month` writes up to 500 member overrides at once, atomically (`limits[]` with `user_id`
and `max_cost_micros` in micro-USD or `null`). More than 500 rows answers 400 `too_many_limits`; one bad row rejects
the whole request with 400 `invalid_limit_row` and its `details.errors[]` carries `invalid_user_id`,
`invalid_limit_amount`, `duplicate_user_id` or `unknown_member`. `GET /v1/oma/usage_limits/user_month?user_id=<id>`
and `DELETE /v1/oma/usage_limits/user_month/{userId}` answer 404 `unknown_member` for a person who is not a member of
the organization. The notices filters answer 400 `unknown_limit_kind`, `invalid_subject_id`, `invalid_threshold` (80
or 100), `invalid_period` (`YYYY-MM` or `YYYY-MM-DD`) or `invalid_since` (RFC 3339).

```ts
const limits = await client.platform.usageLimits.get({ agent_id: "agent_01assistant" });
for (const entry of limits.data) {
  console.log(entry.kind, entry.effective_max_cost_micros, entry.effective_from);
}

const consumption = await client.platform.usageLimits.consumption({ day: "2026-12-01" });
for (const row of consumption.data) {
  console.log(row.kind, row.spent_micros, row.limit_micros, row.resets_at);
}
```

## The request limits and the 429

`GET /v1/oma/rate_limits` reads the deployment's request limits: `data[]` is an open union by `type`, with `limit`
(an integer, or `null` when it is off), `current.count` and `peak_per_minute_24h`. Since D-5 it also lists one entry
per active API key (`scope: "api_key"`, `type: "api_key_requests_per_minute"`), whose 429 is
`error.details.error_code: "api_key_rate_limited"`. It also lists `count_tokens_requests_per_minute`, the
per-organization limit of `POST /v1/messages/count_tokens` (5,000 by default); when enabled, that route does not
consume the per-key bucket and no longer emits `RateLimit-*`, and its 429 is `count_tokens_rate_limited` with
`anthropic-ratelimit-requests-*`. With the limit set to 0 it falls back to the per-key bucket. The values are the
deployment's; this route only reads them.

The response also has a top-level `model_groups` array: one entry per visible model group in the scope, in
`/v1/models` order, without the `*` wildcard and without groups with no visible models; a visible model without a
group gets its own entry whose `group.id` is the model id. Each entry carries the group, its visible models and
aliases (ids before aliases), and `input_tokens_per_minute`, `output_tokens_per_minute` and `requests_per_minute`
with the effective `limit`, `org_limit`, `source`, `error_code` and `peak_per_minute_24h` (the busiest minute of the
last 24 hours). `data` ends with `files_requests_per_minute`, the per-organization Files limit and its 24-hour peak.
The route follows the scope rule of `rate_limit_use`: an owner, admin or billing cookie without `workspace_id` reads
the whole organization and with `workspace_id` that workspace; a member cookie accepts its own `workspace_id`; an
organization API key or an Admin API key with `usage:read` reads the organization; `x-active-workspace` does not
choose the scope; `api_key_requests_per_minute` entries only appear in workspace scope. A model disabled for the
organization is left out of `models` like in `/v1/models`, and a group with every model disabled is not listed.

```ts
const rateLimits = await client.platform.rateLimits.list();
for (const entry of rateLimits.data) {
  console.log(entry.type, entry.limit, entry.current.count);
}
```

The organization's ceiling is `GET /v1/oma/rate_limits/organization`: the effective value per model and limiter and
the deployment default it inherits (`source: "deployment"`), with the override a workspace sets in
`GET /v1/oma/workspaces/{id}/rate_limits`. `effective_value` and `org_limit` are the deployment ceiling, so they are
positive and `null` when the limiter is off. The ceiling and workspace routes publish the legacy limiter names,
including `input_tokens_per_minute` for the cache-aware input limiter;
`POST /v1/oma/workspaces/{id}/rate_limits` also accepts `input_tokens_per_minute_cache_aware` as an alias of the same
limiter and still publishes `input_tokens_per_minute`.

`POST /v1/oma/workspaces/{id}/rate_limits` takes a partial `limits[]`: `model` is a workspace model id, alias or `*`,
and `value` is `null` (clear the override and inherit) or an integer `0` or greater. A `0` is a real ceiling that
blocks every model of the group in that workspace; `value` and `effective_value` may be `0`, while `org_limit` is the
deployment ceiling and is `null` when the limiter is off. A value above the organization ceiling is stored and the
lower of the two is enforced. A value set for a model is stored for its `model_group`, so every model of the group
shares it and the responses expand one line per model id. A known limiter that Nouter does not measure yet returns 400
`unsupported_limiter`; a `batch` or `web_search` group returns 400 `unsupported_group_type`; a model without a rate
limit group returns 400 `invalid_model`. A `value` that is negative, decimal, text or above the limiter's maximum
answers 400 `invalid_rate_limit`.

The organization's rate limit groups are `GET /v1/oma/rate_limits/organization/groups`: one entry per group
(`type: "rate_limit"`, `group`, `models` with the visible model ids and aliases, `null` for `batch` and `web_search`,
and `limits` with the active ceilings), with the reference limiter names: `input_tokens_per_minute_cache_aware` in
place of the legacy `input_tokens_per_minute`. `batch` and `web_search` have `limits: []` because Nouter has no
configurable limiter for them yet; a `model_group` whose deployment ceilings are all `0` also has `limits: []`. An
empty `limits: []` does not mean "no limit": a `model_group` with `limits: []` (including one whose deployment ceilings
are all `0` or off) can still have a workspace override set, while `batch` and `web_search` reject workspace overrides
with 400 `unsupported_group_type`. Batch requests are governed by the organization's concurrency
(`maxInFlightPerOrg`). `group_type` filters by group type, `model` returns the single entry that contains a model id
or alias (404 `model_not_found`), and `limit` (1 to 1000) and `page` page the list. An unknown `group_type` is 400
`invalid_group_type`. Reading these routes needs `org_workspaces:read`; with a session cookie only an owner or an
admin, and a workspace key gets 403 `organization_required`.

```ts
const groups = await client.platform.rateLimits.listOrganizationGroups({ group_type: "model_group" });
for (const entry of groups.data) console.log(entry.group.id, entry.models, entry.limits);
```

The CLI reads the same response: `nouter-platform usage rate-limits` prints the request limits per minute and per day
with their current counts, one row per model group and limiter (with the group's `display_name` or id as subject and
`—` in `CURRENT`), the Files limit and one entry per API key. The table has a `LIMITER` column between `TYPE` and
`SCOPE` (only the workspace and model-group rows carry one, the rest show `-`) and prints `no limit` for a null
`limit`; an unknown `type` in `data` is skipped; `--json` prints the whole object. A workspace credential reads its
workspace; an Admin API key or an organization-scoped API key with `usage:read` reads the organization; the
`login --admin` session isn't accepted.

A `429` is `rate_limit_error` and carries `Retry-After` in seconds. Wait that long instead of retrying in a loop; the
spend limits are soft, so several requests already in flight can cross the limit. The codes depend on what tripped:
`quota_exhausted`, `spend_limit_reached`, `daily_session_quota`, `rate_limited`, `stream_limit_reached`,
`workspace_rate_limited`, `api_key_rate_limited` or `count_tokens_rate_limited`. When `/v1/messages` cannot read a
workspace rate limit that has a ceiling, it fails closed with 503 `api_error`, `Retry-After: 5` and
`error.details.error_code: "rate_limit_unavailable"`. The envelopes and the retry policy are in [errors](errors.md).

## API routes

All of these are in `api/openapi.yaml`; each route requires the scope in the table. Writing `/v1/oma/usage_limits`
needs `settings:admin` (see above).

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/models` | `models:read` or `messages:write` |
| `GET` | `/v1/models/{modelId}` | `models:read` |
| `GET` | `/v1/oma/cost` | `usage:read` |
| `GET` | `/v1/oma/usage` | `usage:read` |
| `GET` | `/v1/oma/usage/export` | `usage:read` |
| `GET` | `/v1/oma/usage_limits` | `usage:read` |
| `GET` | `/v1/oma/usage_limits/consumption` | `usage:read` |
| `GET` | `/v1/oma/usage_limits/notices` | `usage:read` |
| `GET` | `/v1/oma/rate_limits` | `usage:read` |
| `GET` | `/v1/oma/rate_limits/organization` | `org_workspaces:read` |
| `GET` | `/v1/oma/rate_limits/organization/groups` | `org_workspaces:read` |
| `GET` | `/v1/oma/workspaces/{id}/rate_limits` | `org_workspaces:read` |
| `POST` | `/v1/oma/workspaces/{id}/rate_limits` | `org_workspaces:admin` |

## Pitfalls

- `cost_micros` is a string and it can be `null`; do not compare it as a number.
- A row with `unpriced_requests > 0` is a partial total, not the full cost.
- A `max_cost_micros: null` is not zero: it inherits from the next level up, and `null` on the organization inherits the
  deployment default.
- A `429` carries `Retry-After`; the spend limits are soft, so the limit can be crossed by requests already in flight.
- A workspace override of `0` blocks the group (`429 workspace_rate_limited`); it is not "off" or "inherit". `null`
  clears the override. `batch` and `web_search` list `limits: []` because Nouter has no configurable limiter yet; that
  does not mean unlimited, and those groups reject workspace overrides with 400 `unsupported_group_type`. A
  `model_group` with `limits: []` (including one whose deployment ceilings are `0`) is also not unlimited and can still
  take a workspace override.

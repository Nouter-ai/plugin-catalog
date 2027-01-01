# Authentication, keys and federation

Every call to the platform carries one credential: an API key (`np_…`), a federated token (`oma_oat_…`) or a CLI
session. The key is minted once and lives in the environment, never in `argv` and never in a file in the repo. The
console is used for the first key and to revoke; the rest is the CLI or the SDK.

The SDK uses `https://platform.nouter.ai` when no URL is configured: `baseURL` > `NOUTER_PLATFORM_BASE_URL` > the
profile's `baseUrl` > `DEFAULT_BASE_URL`, which is `https://platform.nouter.ai`. A stored credential without a recorded
URL is never sent to the default. Its credential resolves as `apiKey`/`authToken` option > the `profile` option >
`NOUTER_PLATFORM_API_KEY` > the active CLI profile; `new NouterPlatform()` takes the credential that `nouter-platform
login` wrote.

## The first key

1. Sign in to the console at `https://platform.nouter.ai`, open *API keys* and create a key with a preset and an
   optional `expires_at`.
2. Copy the value now. It is shown once, at creation or after a rotation, and the API never returns it again.
3. Store it in the environment or in a secret manager. `login --api-key` reads it from stdin; it never goes in `argv`.

The console is not a step of the tour: after the first key, everything happens through the CLI or the SDK.

## The presets and the scopes

The console offers two presets, copied in the SDK as `KEY_PRESETS`, one per consumer:

| Preset | Scopes | For |
| --- | --- | --- |
| `backend` | `sessions:admin`, `vaults:write`, `agents:read`, `usage:read`, `triggers:write`, `privacy:write` | the organization backend: sessions, people, credentials, usage |
| `ci` | `agents:write`, `agents:override`, `environments:write`, `skills:write`, `sessions:write`, `models:read` | CI: agents and environments |

A scope is `<resource>:<level>`. `admin` includes `write` and `write` includes `read`. A scope list is never empty and
never has duplicates, and `admin` is the irreversible level: archiving an agent or an environment, and the settings,
ask for it. Two rules matter when a backend mints keys:

- Scopes are not edited. To change them, rotate the key or create another one.
- A key never mints something more powerful than the caller: the target scopes must be inside the caller's effective
  scopes, and a key with an `agent_id` or an `expires_at` cannot mint one without it.

`agents:override` is implied by `agents:admin`, not by `agents:write`; it lets a session redefine the agent.

## Install the CLI and log in

The CLI reads `NOUTER_PLATFORM_API_KEY` when it is in the process; otherwise it uses the key stored by `login` for the
profile in effect. The variable may hold an API key or a CLI session; a session travels as `Authorization: Bearer`,
like the stored one. `NOUTER_PLATFORM_BASE_URL` sets the API host for both.

A profile has two files and one marker, like `ant`: `configs/<profile>.json` holds what is not secret (`baseUrl`,
`workspaceId`, `organizationId`, `credentialKind`), `credentials/<profile>.json` holds the credential in 0600 under a
0700 directory, and `active_config` is a one-line file with the active profile. They live in
`~/.config/nouter-platform` or under `$XDG_CONFIG_HOME`. A `config.json` of an older CLI is read as the profile
`default`; the first write of `default` copies it to `configs/default.json` and `credentials/default.json` and keeps the
old file until `logout` of `default` removes it, warning when it was readable by others. A migration that finds the old
file without 0600 exits 77 `STORAGE_INSECURE` without writing, also with `NOUTER_PLATFORM_BASE_URL`; a session stored
before profiles keeps working.

```sh
npm i -g @nouter/platform-cli
printf '%s' "$NOUTER_PLATFORM_API_KEY" | nouter-platform login --api-key
nouter-platform login --browser
nouter-platform login --paste
nouter-platform login --organization-id tn_123 --profile work
nouter-platform organizations list
nouter-platform login --profile work --api-key
nouter-platform profile set organization_id tn_123 --profile work
nouter-platform whoami --json
nouter-platform auth status
nouter-platform auth print-credentials --profile admin --access-token
nouter-platform auth sessions list --json
nouter-platform auth sessions revoke <session-id>
nouter-platform auth sessions revoke --all --yes
nouter-platform elevate
nouter-platform elevate --device
nouter-platform elevate --paste
nouter-platform elevate --json
nouter-platform logout
nouter-platform logout --all
nouter-platform profile list
nouter-platform profile get --profile work
nouter-platform profile set workspace_id wrkspc_123 --profile work
nouter-platform profile activate work
```

`login --api-key` is the non-interactive path for CI and for terminals without a browser. `login --browser` opens the
console at `/cli/login` and waits for the approval on a loopback server; the code never shows in the terminal.
`login --paste` prints the console URL and reads the `code#state` from stdin without echo, for a remote session (SSH,
Codespaces or a Linux machine without a display). With no flag the CLI detects a remote session, says which signal
it saw and uses the device flow: it prints a URL, a short code and how long the code lasts, and the person approves
from any browser. `--browser` and `--paste` win over the detection.

The approval page names the organization first. On the first sign-in under a profile, with one organization it is
shown and with more than one the person chooses it before continuing; the profile stores the organization and later
logins are bound to it. To use another organization, run `nouter-platform login --organization-id <id> --profile
<profile>` or run `profile set organization_id <organization-id>` (and `workspace_id` if needed) and log in again;
`profile set organization_id` only prepares the next login and does not change the current credential.
`nouter-platform organizations list` shows the organizations of the current profile with `id`, `name` and `role`;
it needs a CLI session (an API key gets 403 `person_required`), prints the array with `--json`, and does not change
the active profile or organization. Use one profile per sign-in and switch with `nouter-platform profile activate`;
switching organization without signing in again is not part of this CLI. The page does not change the organization
active in the console.

`login --organization-id <id>` works in loopback, paste and device (and with `--admin`); `--api-key` does not accept it
because the key already carries its organization. It overrides the organization saved in the profile for that
sign-in. A saved workspace belongs to the organization saved in the profile, so it is not sent when `--organization-id`
requests another one; an explicit `--workspace-id` is still sent and the page validates it against the chosen
organization. When the profile in effect already has a CLI session, before opening the browser or asking for the
device code the CLI asks `GET /v1/oma/me/organizations` with that session and compares the requested id; the list is
never printed or included in an error. If the id is not one of the person's organizations, it exits 1 with the same
message for a foreign or a nonexistent organization, suggests `nouter-platform organizations list` and says to use
another profile (`--profile <name>`) or run `nouter-platform logout` first to enter with another account; if the
check cannot run (network, an expired session or a 403), the sign-in continues and the server decides. The final
`Logged in to <organization>` line shows the organization name.

The device flow sends the profile's organization (or the one passed with `--organization-id`) in
`x-nouter-organization-id`, adds `organization_id` to the URL it prints, and the page shows it fixed; with no
organization, the person chooses it before the code. A profile organization with a shape other than `tn_…` exits 64
before the network and names `profile set organization_id` (an explicit `--organization-id` is validated instead). An
explicit `--organization-id` with no `tn_` id, or with a missing value, also exits 64 before the network without
repeating the value. `login --admin` follows the same rule in its `admin` profile, including `--organization-id`. On
Linux without a display and without a TTY, `CI` set (not empty or `false`) fails fast with exit 64 and says to use
workload identity federation or an API key;
without `CI` (or with it empty or `false`) the remote
login uses the device flow. A login that names a profile with `--profile` or `NOUTER_PLATFORM_PROFILE` leaves it
active and says which profile it is.

The profile of a run is `--profile`, then `NOUTER_PLATFORM_PROFILE`, then `active_config`, then `default`. The
credential that wins is `NOUTER_PLATFORM_API_KEY`, then the named profile, then federation, then the active profile,
then `default`; an empty variable counts as unset. `NOUTER_PLATFORM_API_KEY` beats the profile for any command, so
unset it when you switch profiles.

`--base-url <url>` sets the API host of one run and wins over `NOUTER_PLATFORM_BASE_URL`, the profile's `base_url`
and the credential's issuing URL, also with `--profile`; it is not saved. A stored credential is never sent to a
different installation: the CLI exits 77 `WRONG_INSTALLATION` before the network, and the message names the source.
`NOUTER_PLATFORM_API_KEY` is not tied to a host and can go to `--base-url`. The URL must use `https`; plain `http` is
allowed only for loopback hosts (`localhost`, any address in `127.0.0.0/8` or `::1`), and userinfo is rejected without
echoing it.

`--workspace-id wrkspc_123` selects the workspace of `messages create` and `messages count-tokens` as
`anthropic-workspace-id`; precedence is `--workspace-id` > `NOUTER_PLATFORM_WORKSPACE_ID` > the profile's `workspaceId`
(not applied when `NOUTER_PLATFORM_API_KEY` wins). The variable still feeds the federation exchange and the profile does
not. A command with its own `--workspace-id` keeps it (in `service-accounts list` it filters the list and doesn't
choose the workspace); any other command with the global exits 64. The header is sent only on the messages family.

`auth status` says which credential the CLI would use without printing it, names its kind from the prefix
(`Credential: CLI session (organization)`, `admin key`, `API key` or `federation (rule …)`, and `(none)` without a
credential), prints the effective `Base URL` and its `Base URL source` (`flag`, `environment`, `profile`, `credential`
or `default`), and checks it against the server with `GET /v1/oma/me`: it exits 0 when the credential works, 1 without
a credential, 77 when the server rejects it (or it belongs to another installation) and 2 when it could not check
(network or 5xx), in text and with `--json`. A rejection prints `Validity error:` with the server's reason. Federation
is not exchanged: `Valid: not checked`. With a CLI session it also shows `Expires at` and `Idle cutoff`. Checking
counts as use: it resets the idle timeout, not the session's maximum lifetime. Don't poll it from scripts. With
`--json` it adds `"schema": 2`, the credential source and kind, `valid`, `validity_error`, `validity_code` (the
server's code, such as `SESSION_IDLE`, `SESSION_EXPIRED` or `SESSION_REVOKED`, or `null`), `expires_at`, `idle_cutoff`,
the config directory, the two real file paths, the base URL and its source (`base_url_source`), the stored workspace,
`installation_mismatch` and the `layout` (`legacy` or `profiles`). `auth print-credentials` shows
the same card of the
profile, and with `--access-token` prints only the credential, without quotes or spaces, for `$(...)`; it is the only
command that prints a secret. It reads the stored profile only: it does not consider `NOUTER_PLATFORM_API_KEY` or the
federation, and with an `nps_` session it checks `/me` even without `--access-token`. A `nps_` session has no refresh:
if it expired, the command fails with the log-in-again text and prints nothing.

`nouter-platform login --admin` opens the console and waits for an owner or an admin to approve the organization
sign-in; the code comes back on a loopback server, or with `--paste` from a remote machine, and `--device` is rejected
for this purpose. It follows the same organization rule: the first time, the person chooses (or the page names) the
organization where they are owner or admin, and later sign-ins are bound to the organization saved in the profile. The
CLI stores an `admin_session` in the profile `admin` (or the one `--profile` names) and does not activate it, so the
active profile does not change; use it with `--profile admin` or `NOUTER_PLATFORM_PROFILE=admin`. `elevate` does not
change: it stays fixed to the organization of the session it elevates. The session covers the whole organization, not
a single workspace, lives 24 hours with a 1-hour idle cutoff, manages members, invitations and workspaces, and asks for
a step-up of fifteen minutes that `elevate` confirms; `nouter-platform logout --profile admin` revokes it. It also
reads and sets `/v1/oma/usage_limits`: `usage limits --workspace-id <workspace-id>` reads the workspace levels,
`usage limits set --workspace-id <workspace-id> --ws-month <usd> --yes` sets them (without `--workspace-id` a `ws_*`
level exits 64 before the network), and `usage limits set --agent-id <agent-id> --conversation <usd> --yes` sets an
agent's caps as an owner or admin. A workspace CLI session, an Admin API key and an organization-scoped API key are
also accepted on those two routes; `consumption`, `notices` and `user_month` are not. Developer API keys and service
account keys are created in the console and kept by the client's person; the CLI never creates or prints them.

`login --admin --api-key` stores an Admin API key of the organization in the profile `admin` (or the one `--profile`
names), with `credentialKind: "admin_key"`, and does not activate it, like the browser sign-in. Only `--profile`
changes which profile it is: `NOUTER_PLATFORM_PROFILE` does not override it, so an administration credential cannot
land in the everyday profile by surprise. A CLI session of a workspace or a workspace key that reaches an
organization-only route gets the `403 organization_required`, and `workspaces rate-limits` (read and `set`) names the
way out: `nouter-platform login --admin`, an Admin API key, or the console.

`whoami` shows the organization, the acting user (`User: <name> <email>`), the credential kind with its trimmed prefix
(`Credential:`), the key name, id and expiry (`Credential name:`, `Credential id:`, `Credential expires at:`) when
the server reports them, the service account when the credential is one, the role of the key creator (of the service
account for a service-account key, of the acting user otherwise) and the scopes; organization scopes that need
another credential are marked with `*`. With `--json` it also prints the installation and the session limits (expiry
at seven days, the 24-hour idle cutoff and `elevated_until`).
`logout` revokes the session in the server and then removes the local credential of the profile in effect, keeping its
config; if the server does not answer it removes the local one and exits 2. `logout --all` does the same for every local
profile with the per-session route and removes them all; it does not revoke the sessions of other machines. The
whole-account revocation moved to `auth sessions revoke --all`, which sends `DELETE /v1/oma/cli/sessions` and needs
`--yes` or an interactive confirmation; without a terminal and without `--yes` it is a usage error and removes no local
file. `auth sessions list` lists the user's sessions, `auth sessions revoke <session-id>` revokes one, and `elevate`
renews the step-up that the destructive verbs ask for: two hours for a workspace session and fifteen minutes for an
organization session. Before opening the page or showing the code, `elevate` prints the organization, the workspace
(or the role in an organization session), the account and the profile being elevated, or the credential source when it
is not in a profile (`Source: API key (NOUTER_PLATFORM_API_KEY)`, for example), and repeats them when it finishes — for
example, `Elevated for two hours in Acme (Production) as ana@example.com. Profile: "work".`; if `/me` does not answer,
it keeps the short message and points to `whoami`. The step-up that a command offers on its own prints the same
information on stderr, and `elevate --json` prints the login envelope on stdout plus `role`, `elevated` and
`elevated_for_minutes`, with `profile` null outside a profile and the URL, code and messages on stderr. `elevate` opens
the console's elevation page (`/cli/elevate`), and on a remote machine it uses the device flow by default: it prints a
URL and a pairing code and waits for the approval from any browser, without opening one. The console shows the
command the CLI reported, as the CLI sent it and without arguments or ids. `elevate --paste` works from a remote
machine: the person opens the URL in any browser and pastes the code back in their own terminal. The paste asks again
with the same URL while the request is valid and explains what was pasted wrong — six digits, a URL or a
`code#state` from another attempt — without repeating the value; an expired request exits 75. An organization session
pastes too: `login --admin --paste` approves an organization sign-in from a remote machine; the elevation of an
`npo_` uses the device flow like a workspace session (`elevate --device` or a remote `elevate` without a flag) and
also accepts `elevate --paste`, which reads `<code>#<state>`. `login --admin` without a flag on a remote host cuts
with exit 64 before any request and offers `--browser` or `--paste`: run it on the local machine, add `--browser`
when the editor forwards this machine's localhost ports to the browser, or add `--paste` to approve it from this
terminal. `--device` is not available for `login --admin`.

`profile list`, `profile get`, `profile set` and `profile activate` are local: they read or write the two files and
`active_config` without a request. `profile get` shows the real config and credential paths, its `Layout:` (`legacy`
or `profiles`) and its `Credential kind:`, and explains a missing organization or credential kind. `profile set`
creates the named profile when it does not exist and says `(created)`. The CLI `profile` is not the `user-profiles` API
resource of the console.

`login --device` falls back to `--paste` only on an interactive terminal and without `--json`; with `--json` or no TTY
it fails with exit 75 and `LOGIN_START_FAILED` and says to run `login --paste`. The hosted `platform.nouter.ai`
offers the device flow; an installation that does not falls back to `login --paste`. The device flow prints the URL,
the code and how long the code lasts; when the code expires it exits 75 with `LOGIN_TIMEOUT` and an error that says
the code expired. `login --admin` does not admit device; `elevate` accepts `--device` for workspace and organization
sessions and uses it by default on a remote session. If the server cannot deliver the elevation code in device mode,
`elevate` falls back to `--paste` on an interactive terminal without `--json`; with `--json` or without a TTY it exits
75 with `LOGIN_START_FAILED` and says to run `elevate --paste`.

Login errors in `--json` carry `code`: the server's code, `LOGIN_FAILED` when it sends none, or `NOT_THE_API` for a
3xx or a non-API answer in the code flow and `--api-key`. The login error text does not add the URL, like `ant`; the
host is in `--debug`.

On the `/v1/oma/cli` routes the refusals carry their code: `loopback_required` (400) when an organization login
(`login_admin`) asks for `mode: "device"` (only loopback or paste; paste requires `state`); the elevation of an `npo_`
accepts `device` in the current deployment, and a server without it rejects it with the same code; `invalid_code`
(400) for a wrong `pairing_code` or step-up code, with `details.attempts_left` while the attempt stays
approvable; `approve` with a `pairing_code` and `POST /v1/oma/cli/device/verify` with a `user_code` answer `429` with
`error.type: "rate_limit_error"`, `retryable: true` and `Retry-After`, without `error_code`, when the attempts run out
(respect `Retry-After` and start over); `request_locked` (410) once `POST /v1/oma/cli/authorize/reauth/verify` runs out
of attempts, and the CLI starts over; `too_many_sends` (429, `Retry-After: 300`) when `POST …/authorize/reauth` passed
the attempt's send cap; `step_up_unavailable` (409 `permission_error`) without a mail sender or an email for the
account; `account_changed` (409) when `approve` or `deny` carries an `expected_user_id` that is not the cookie's user;
`scopes_changed` (409) when the `scopes_digest` of `approve` no longer matches what it would grant; `request_used`
(410 on `GET /v1/oma/cli/authorize/{request_id}` and its `/scopes`, 400 on `approve`/`deny` of a used or denied
attempt) and `request_expired` (400 on `approve`/`deny` of an expired attempt; a GET of an unused expired attempt is
404); and `organization_admin_required` (403) when the approval or its `/scopes` preview is asked without an owner or
admin of the organization. Listing or revoking sessions needs the browser or a CLI session: `session_required` (403)
on `GET /v1/oma/cli/sessions` and `DELETE /v1/oma/cli/sessions/{id}`, while `DELETE /v1/oma/cli/sessions/current` and
`DELETE /v1/oma/cli/sessions` need a CLI session (`cli_session_required`, 403). After `CLI_LEGACY_LOGIN_UNTIL`, the
old `cli-tokens` route of `/v1/oma/me` answers 410 `cli_update_required`, with
`{ "error": "Update the CLI to 0.4.0", "error_code": "cli_update_required" }`. A workspace CLI session (`nps_`) gets
403 `cli_session_not_allowed` on the whole members and invitations router, where an organization session (`npo_`)
enters.

`doctor` treats an answer as the API's only when it is not a 3xx or HTML and carries a server mark
(`nouter-api-version`, `request-id`/`x-request-id`, or `request_id` in the JSON body). It prints `<url> (from
<source>)` on its `server` line, also for `unreachable` and `version not reported`, and reports a non-API answer,
including a 3xx or a 5xx without marks, as `answered <status> (<media>, not the API)` with
`skew    unknown: the host did not answer as the API`; `--json` adds `not_the_api: true` with `reachable: false`.
Boolean flags accept `=true` and `=false` (the last one wins; any other value exits 64 naming the flag).

An agent must not run `login --paste` or ask the user to paste the code in the chat. On a machine without a browser
(SSH, Codespaces, a VM or a Linux box without a display) the agent can run `nouter-platform login` (or
`nouter-platform login --device`): the CLI prints a URL, a short code and how long it lasts, and the agent shows
them to the person and waits for the approval from any browser, never asking the person to paste a code or a URL.
Because the login stays open until the person approves it and many tools show output only when a command ends, run
`nouter-platform login` in the background or send its output to a file, read the URL and the code from that output,
show them to the person, and then wait for the command to finish. The `code#state` is a credential: never ask for
it, echo it or store it. The same applies to `elevate`: on a remote machine the CLI prints the URL and the pairing
code, the person approves it in their own browser, and the agent never asks for the code or pastes it on their
behalf. A command that asks for elevation on a remote machine or without a terminal offers the elevation itself,
shows the URL and the code, and continues when the person approves it.

The CLI refuses to send a stored key whose URL differs from the effective base URL (`--base-url`,
`NOUTER_PLATFORM_BASE_URL` or the profile); run `login` again against that URL. A key from the variable is accepted
with any URL. A CLI session token (`nps_…`) is stored in 0600 under a 0700 directory; a file another user can read is
rejected with `STORAGE_INSECURE` and exit 77. A stored credential is bound to the installation that issued it: when
`--base-url`, `NOUTER_PLATFORM_BASE_URL`, `profile set base_url` or a `configs/<profile>.json` points elsewhere,
`whoami`, `logout` and `auth print-credentials` exit 77 with `WRONG_INSTALLATION` without sending the secret, and the
message says whether the URL came from `--base-url`, `NOUTER_PLATFORM_BASE_URL` or the profile; run `login` again
against the new URL. The CLI does not follow redirects with a credential: a 3xx is a host error and its `Location` is
not printed.

## Create, rotate and revoke a key

From the SDK, the `client.platform.apiKeys` resource wraps the `/v1/oma/api_keys` routes, including `retrieve(id)` for
`keys get`. The `key` travels only in the create and rotate responses. The credential that calls `create` or `rotate`
needs `keys:write` (and `keys:admin` for a key of someone else); neither the `backend` nor the `ci` preset carries it,
so these calls run with the console session or with a key minted with `keys:write`.

```sh
nouter-platform keys list --json
nouter-platform keys get ak_0123456789abcdef --json
nouter-platform keys create --name acme-backend --preset backend
nouter-platform keys create --scopes agents:read,usage:read --expires-at 2027-05-30T14:05:27.000Z
nouter-platform keys create --name acme-sa --service-account-id svac_… --workspace-id wrkspc_…
nouter-platform keys rotate ak_… --grace-period-seconds 3600 --yes
nouter-platform keys revoke ak_… --yes
```

`keys list` reads `GET /v1/oma/api_keys` and shows `id`, `name`, `prefix`, `CREDENTIAL` (`workspace` or
`environment`), `KEY TYPE` (`user`, `service_account` or `legacy_workspace`, from the server's `key_type`; empty if an
older server omits it), `PRINCIPAL` (the name of the user or service account the API sends, with
`(service account)` for a service account; `user <id>` or `service account <id>` when the name is absent, `null` or
empty, and `-` without a principal), `status`, `scopes`, `expires_at` and `last_used_at`; the key value never comes
back, only the `prefix`. `last_used_at` is updated at most every 5 minutes, not on every request, and both the table
and `--json` print it as RFC 3339 UTC. `--status` (`active`, `archived`, `disabled` or
`expired`), `--workspace-id`, `--service-account-id`, `--created-by-user-id`, `--scope` (`workspace` or
`organization`), `--key-type` (`user`, `service_account` or `legacy_workspace`; `legacy_admin` is not accepted here
because Admin API keys live in `/v1/oma/admin_keys`) and `--principal-id` filter in the API query; an invalid or empty
value exits 64 before the request. `--limit` caps the rows locally (default 30; `--limit 0` prints all).

`keys get <key-id>` reads `GET /v1/oma/api_keys/{id}` (`client.platform.apiKeys.retrieve(id)`) and prints one key,
without the key value: `ID`, `Name`, `Prefix`, `Credential`, `Key type`, `Principal`, `Status`, `Scopes`, `Expires`
and `Last used`, one per line, with `-` when a value is absent (and `-` in `Key type` if an older server omits
`key_type`). `Principal` is `<name> (user <id>)` or `<name> (service account <id>)` when the API sends a name, and
`user <id>` or `service account <id>` when the name is absent, `null` or empty. It needs `keys:read`, like the list.
`--json` prints the raw key with the dates in RFC 3339, principal `name` included. An empty id
exits 64 and `.` or `..` exits 1, both before any request; an unknown key or one from another workspace gives 404.

`keys create` posts to `POST /v1/oma/api_keys`. `--preset backend|ci` expands `KEY_PRESETS` and cannot be combined with
`--scopes`; `--expires-at` takes an ISO 8601 instant and `--agent-id` binds the key to one agent.
`--service-account-id svac_…` mints a key for a service account, and `--workspace-id wrkspc_…` picks the workspace
where that key lives; `--workspace-id` needs `--service-account-id`, and the CLI checks both prefixes before calling the
API. The new key is printed once on `stdout`, one line, so it can be redirected or piped to the secret manager; the
metadata (id, name, scopes, expiry) goes to `stderr`. With `--json`, `stdout` carries the whole response, `key`
included. The key never appears in an error message, not even when the server repeats it in the body of a failed
request.

Organization-scoped keys are created in the Nouter console, not with `keys create`; `keys list --scope organization`
shows them, and `keys get`, `keys update` and `keys revoke` work on them once they exist.

An expiry in the past or more than two years away answers 400 `invalid_expires_at`, and a create or rotate with
scopes beyond the caller's answers 403 `key_scopes_beyond_caller`.

```ts
import { NouterPlatform, KEY_PRESETS } from "@nouter/platform";

const client = new NouterPlatform({
  apiKey: process.env.NOUTER_PLATFORM_API_KEY,
  baseURL: process.env.NOUTER_PLATFORM_BASE_URL,
});

const created = await client.platform.apiKeys.create({
  name: "acme backend",
  scopes: KEY_PRESETS.backend,
  expires_at: "2027-05-30T14:05:27.000Z",
});
// created.key is shown once; persist it in the secret manager, never in the repo.

const rotated = await client.platform.apiKeys.rotate(created.id, { grace_period_seconds: 0 });
await client.platform.apiKeys.disable(rotated.id);
await client.platform.apiKeys.revoke(rotated.id);
```

Rotating returns `201` with the new key (same name, scopes, agent and expiry) and `rotated_from`. With
`grace_period_seconds` at 0 the old key is revoked at once; otherwise it keeps working until that many seconds pass. A
key that is already rotated and still in its grace, or an expired one, is not rotated again (`409`). `GET /v1/oma/me`
(through `client.platform.me.get()`) returns the role and the effective scopes of the key.

`keys rotate <key-id>` posts to `POST /v1/oma/api_keys/{id}/rotate`. It needs `--yes`; without it the command names the
key it would touch and exits `1` without calling the API. `--grace-period-seconds` defaults to `0` (the old key dies at
once). The new key is printed once on `stdout`, one line, with the metadata (id, name, expiry) on `stderr`; `--json`
carries the whole response, `key` included. Before rotating, the CLI resolves the target key's `prefix` with `keys list`
and warns on `stderr` if it is the key this process is authenticated with: once the grace ends, the CLI is left without
a credential. The comparison uses the first 12 characters for an environment key and 8 for the rest; with a federated
token (bearer transport) there is no key to compare. If `keys list` answers `403` (a credential with `keys:write` but
not `keys:read`), the command warns and still rotates.

`keys revoke <key-id>` sends `DELETE /v1/oma/api_keys/{id}` (`client.platform.apiKeys.revoke`). It needs `--yes`;
without it the command names the key it would touch and exits `1` without calling the API. Before revoking, the CLI
runs the same own-key check as `keys rotate` and warns on `stderr` when the key is the one this process is
authenticated with; with a federated token (bearer transport) there is no key to compare, and a `403` from the list is
a warning, not a block. `--json` prints the `api_key_deleted` response. Give the `id`, not the value. A key of
a service account or a federated token gets `403` `admin_required` on the writes of service accounts and federation: an
inhuman identity does not mint another, so those writes need a person's credential. An organization session
(`login --admin`, `npo_`) passes them when it is elevated; a workspace session (`nps_`) gets `403`
`organization_required`. A change that gives a workload organization admin access gets `403` `console_required` and is
made from the console.

## Service accounts

A **service account** (`svac_…`) is a non-human identity of the organization: no email, password or console login, with
an organization role (`developer` or `admin`) and a membership per workspace. Writes need a person's credential: an
organization CLI session (`login --admin`) with elevation reaches them; an Admin API key and an organization-scoped API
key do not pass the route's person guard. Reads of a service account, an issuer or a rule accept an organization CLI
session, a cookie or an organization-scoped API key with the `read` scope; an Admin API key lacks those scopes and a
workspace key or workspace CLI session gets `403 organization_required`.

```sh
nouter-platform service-accounts list --json
nouter-platform service-accounts create --name ci-runner --organization-role developer --description "Build bot"
nouter-platform service-accounts update <service-account-id> --organization-role admin
nouter-platform service-accounts update <service-account-id> --description "New description"
nouter-platform service-accounts update <service-account-id> --clear-description
nouter-platform service-accounts archive <service-account-id>
```

`create` accepts an optional `--description` (empty string valid; the server caps it at 2000). `update` changes the
name, the organization role or the description (`--description` replaces it; `--clear-description` sends `null`, and
the two are mutually exclusive), and `workspaces list|add|remove` manage the membership with its three routes (see
[resources](resources.md#service-accounts-and-their-workspaces)). `service-accounts list`,
`federation issuers list` and `federation rules list` follow `next_page` up to `--limit` results (default 30;
`--limit 0` reads every page). In `service-accounts list`, `--workspace-id` filters the list to the accounts that
are members of that workspace and doesn't choose the workspace; `NOUTER_PLATFORM_WORKSPACE_ID` and the profile's
`workspaceId` don't filter it. The value goes to the API unchecked and its 404 `workspace_not_found` is shown as
an error. The writes need a person's credential with `service_accounts:admin`.

`name` matches `^[a-z0-9-]+$` and is unique in the organization; `organization_role` is `developer` or `admin`.
Archiving is an idempotent soft delete that revokes the keys and federated tokens of the account in the same
transaction.

## Workload identity federation

Three pieces chain together: the **service account** that acts, a federation **issuer** (`fdis_…`, a trusted OIDC
provider: GitHub Actions, GCP, AWS or custom) and a federation **rule** (`fdrl_…`) that ties the issuer to the account,
with the JWT it accepts (`match`), the workspace, the scopes and the token lifetime. The workload asks its provider for
a JWT, exchanges it at `POST /v1/oauth/token` for a short-lived opaque token (`oma_oat_…`) and calls the API with
`Authorization: Bearer oma_oat_…`. There is no refresh token: when it expires, exchange a new JWT.

```sh
nouter-platform federation issuers list --json
nouter-platform federation issuers create --name github-actions --provider github \
  --issuer-url https://token.actions.githubusercontent.com
nouter-platform federation issuers archive <issuer-id>
nouter-platform federation rules list --issuer <issuer-id>
nouter-platform federation rules create --name acme-ci --issuer <issuer-id> \
  --service-account <service-account-id> --subject-prefix 'repo:acme/platform:ref:refs/heads/main' \
  --audience platform.nouter.ai --workspace <workspace-id> --scopes sessions:write,agents:read
nouter-platform federation rules archive <rule-id>
nouter-platform federation token --json
```

A workload is configured with environment variables. `NOUTER_PLATFORM_FEDERATION_RULE_ID` turns federation on; with it
set, `NOUTER_PLATFORM_ORGANIZATION_ID` and `NOUTER_PLATFORM_IDENTITY_TOKEN` or `NOUTER_PLATFORM_IDENTITY_TOKEN_FILE` are
required, and `NOUTER_PLATFORM_SERVICE_ACCOUNT_ID` and `NOUTER_PLATFORM_WORKSPACE_ID` are optional (they are needed
when the rule covers more than one workspace). The CLI exchanges the JWT, caches the token until `expires_in - 30`
seconds and sends it as `Authorization: Bearer`; `federation token` always exchanges, even when
`NOUTER_PLATFORM_API_KEY` is set.

The precedence is the one above: `NOUTER_PLATFORM_API_KEY`, then a named profile, then federation, then the active
profile and `default`; `auth status` shows which would win. The token is the smaller of the rule's lifetime and twice
the JWT's remaining life, never under 60 seconds, capped by the issuer and by `FEDERATION_TOKEN_MAX_TTL_SECONDS`. A
denial is always the same `401 authentication_error` with `Authentication failed`; the reason stays in the federation
auth history, never in the response.

`@nouter/platform` exchanges the same assertion from the same `NOUTER_PLATFORM_*` variables (the value wins over
the file; an empty variable is unset) and sends the token as `Authorization: Bearer`, without `X-Api-Key`. The
precedence is constructor options (`apiKey`, `authToken`, `credentials`, `profile`), then `NOUTER_PLATFORM_API_KEY`,
then `NOUTER_PLATFORM_PROFILE`, then federation, then the active profile and `default`; no `ANTHROPIC_*` variable is
read. With the rule set and the organization or assertion missing, the constructor throws `WorkloadIdentityError`
naming the missing variable instead of falling back to the active profile; that is a behavior change for a workload
that already had the rule set. The official `TokenCache` refreshes at 120/30 seconds and concurrent calls share one
exchange; the assertion file is reread at each exchange, and a single-use `jti` is cached per process, so two
processes with the same JWT get `jti_reused`. Exchange failures are `WorkloadIdentityError` (`statusCode`, `body`,
`requestId`), with the assertion and tokens redacted and fixed messages for network and identity-file errors. Pass an
explicit `credentials` provider to bring your own token source: it is mutually exclusive with `apiKey`, `authToken`
and `profile`, and its exchange is the integrator's code, while the SDK sends the resulting Bearer only to the
client's `baseURL`.

`federation issuers update` and `federation rules update` write with `federation:admin`, and
`federation rules workspaces list|add|remove` read and write the membership of a rule. The three writes are
`personOnly` and need elevation from a CLI session; editing an issuer or a rule that backs an admin target from a CLI
session gets 403 `console_required` and is made from the console. `update` sends only what you pass: `--jwks-url`
replaces the whole JWKS configuration, and the match and the target of a rule are replaced whole. `workspaces remove`
doesn't ask for confirmation and isn't idempotent in Nouter: a workspace that wasn't a member gives 404
`workspace_not_found`, and leaving the rule without one gives 400 `invalid_body`.

## API routes

All of these are in `api/openapi.yaml`; the scope is the one the route asks for.

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/oma/api_keys` | `keys:read` |
| `GET` | `/v1/oma/api_keys/{id}` | `keys:read` |
| `POST` | `/v1/oma/api_keys` | `keys:write` |
| `PATCH` | `/v1/oma/api_keys/{id}` | `keys:write` (`keys:admin` for a key of someone else) |
| `DELETE` | `/v1/oma/api_keys/{id}` | `keys:write` (`keys:admin` for a key of someone else) |
| `POST` | `/v1/oma/api_keys/{id}/rotate` | `keys:write` |
| `GET` | `/v1/oma/me` | any credential |
| `GET` | `/v1/oma/service_accounts` | `service_accounts:read` |
| `POST` | `/v1/oma/service_accounts` | `service_accounts:admin` |
| `GET` | `/v1/oma/service_accounts/{id}` | `service_accounts:read` |
| `POST` | `/v1/oma/service_accounts/{id}/archive` | `service_accounts:admin` |
| `GET` | `/v1/oma/federation_issuers` | `federation:read` |
| `POST` | `/v1/oma/federation_issuers` | `federation:admin` |
| `GET` | `/v1/oma/federation_issuers/{id}` | `federation:read` |
| `POST` | `/v1/oma/federation_issuers/{id}` | `federation:admin` |
| `POST` | `/v1/oma/federation_issuers/{id}/archive` | `federation:admin` |
| `GET` | `/v1/oma/federation_rules` | `federation:read` |
| `POST` | `/v1/oma/federation_rules` | `federation:admin` |
| `GET` | `/v1/oma/federation_rules/{id}` | `federation:read` |
| `POST` | `/v1/oma/federation_rules/{id}` | `federation:admin` |
| `POST` | `/v1/oma/federation_rules/{id}/archive` | `federation:admin` |
| `GET` | `/v1/oma/federation_rules/{id}/workspaces` | `federation:read` |
| `POST` | `/v1/oma/federation_rules/{id}/workspaces` | `federation:admin` |
| `DELETE` | `/v1/oma/federation_rules/{id}/workspaces/{workspace_id}` | `federation:admin` |
| `POST` | `/v1/oauth/token` | public: the signed assertion is the credential |

## Pitfalls

- The key never goes in `argv`, in an agent file or in a resource file. `login --api-key` reads it from stdin.
- `_oma.retention` no longer exists: sending it gives 400 `invalid_body`; remove it from the agent file.
- The federated token goes as `Authorization: Bearer oma_oat_…`, never as `x-api-key`.
- A stored key is only sent to the URL it was minted for; a different `NOUTER_PLATFORM_BASE_URL` needs a new `login`.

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
- This guide documents `@nouter/platform-cli` `>=0.27.0 <0.28.0`, in lockstep with `@nouter/platform`. Before you use a
  command, run `nouter-platform --version`: if the version is outside that range, install the matching one
  (`npm i -g @nouter/platform-cli@0.27.0`, or the same version as a devDependency of the repo) and check again. The
  paths and flags in this guide are the ones of that range.
- The code calls Nouter through the SDK `@nouter/platform` (sessions, messages, usage) or the CLI `nouter-platform`
  (agents, environments, keys). Raw HTTP only when the user explicitly asks. `client.platform.request` is the raw
  transport for `/v1/oma/…` paths and throws the official `APIError`, not `PlatformApiError`; it is not `curl`. For a
  route outside `/v1/oma` that the SDK does not type (for example `/v1/sessions/{id}/outputs`), call it with
  `client.anthropic.get(path, options)`: `client.anthropic` is the official client, public and readonly.
- The SDK uses `https://platform.nouter.ai` (exported as `DEFAULT_BASE_URL`) when no URL is set: `baseURL` >
  `NOUTER_PLATFORM_BASE_URL` > the profile's `baseUrl` > the default. A stored credential without a recorded URL is
  never sent to the default. Its credential resolves as `apiKey`/`authToken` option > the `profile` option >
  `NOUTER_PLATFORM_API_KEY` > the active CLI profile; `new NouterPlatform()` takes the profile `nouter-platform login`
  wrote, and an `nps_`/`npo_` credential goes as `Authorization: Bearer`.
- The model is never a fixed list: it comes from the platform catalogue enabled for the organization, with its
  `model_id` and its price. A model alias from the catalogue is accepted where a model is chosen: `/v1/messages`,
  `count_tokens` and batch results keep the exact string sent, and agents and sessions store the canonical
  `model_id`.
- The contract is `api/openapi.yaml` at the pinned commit. If a route or a parameter is not there, it does not exist;
  do not use it from memory.
- The server announces a minimum client version in `Nouter-Platform-Min-Client`; the CLI warns on `stderr` and the SDK
  calls `onClientVersionAdvisory`. With enforcement on, an outdated client gets `400` with `error_code:
  "client_outdated"` and `update_command`; the headers and the error are in `references/errors.md`.

## Deleting and irreversible operations

Before deleting or archiving more than one resource, list which ones (id and name), say how many and with which
criterion you selected them, and wait for an explicit yes. A request such as "delete the old ones" is not that yes:
show the list and the count first, and do not start until the person confirms. This applies even when the command
takes `--yes`, and to a script or loop that deletes or archives items one by one.

If you run without a person (cron or CI), write the script and do not execute it: hand over the script, the
criterion and the dry-run list and count for someone to review and schedule. Do not delete or archive anything in
that case.

Sessions have no deadline or automatic deletion: nothing removes them until someone runs `sessions delete`. A
scheduled cleanup filters by both `created_at` and `updated_at`, so a session that is still active is not deleted
just because it is old. This cron example lists the candidates and only deletes with `--apply --yes`, which the
person reviews and adds to the crontab. The ids to delete come only from the JSON filter, never from the displayed
text (a title can carry a newline); the display escapes the title with `JSON.stringify`, and the delete loop keeps
going on errors and exits non-zero if any deletion failed:

```sh
#!/usr/bin/env bash
set -euo pipefail

# Write this script for a person to review and schedule; do not run it yourself.
# After review, in the crontab: 0 3 * * * /path/to/delete-old-sessions.sh --apply --yes
days="${DAYS:-30}"
cutoff="$(date -u -d "$days days ago" +%Y-%m-%dT%H:%M:%SZ)"
snapshot="$(mktemp)"
trap 'rm -f "$snapshot"' EXIT
nouter-platform sessions list --until "$cutoff" --include-archived --limit 0 --json > "$snapshot"

ids="$(node -e '
  const cutoff = Date.parse(process.argv[2]);
  const sessions = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
  for (const s of sessions) {
    if (s.status !== "running" && Date.parse(s.created_at) < cutoff && Date.parse(s.updated_at) < cutoff) {
      console.log(s.id);
    }
  }
' "$snapshot" "$cutoff")"
count="$(printf '%s\n' "$ids" | grep -c . || true)"
echo "Sessions created and last updated before $cutoff: $count"
node -e '
  const cutoff = Date.parse(process.argv[2]);
  const sessions = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
  for (const s of sessions) {
    if (s.status !== "running" && Date.parse(s.created_at) < cutoff && Date.parse(s.updated_at) < cutoff) {
      console.log([s.id, s.status, s.created_at, s.updated_at, JSON.stringify(s.title ?? "")].join("\t"));
    }
  }
' "$snapshot" "$cutoff"

if [ "${1:-}" != "--apply" ] || [ "${2:-}" != "--yes" ]; then
  echo "Dry run: review the list, then rerun with --apply --yes."
  exit 0
fi

failed=0
deleted=0
while IFS= read -r id; do
  [ -n "$id" ] || continue
  if nouter-platform sessions delete "$id" --yes </dev/null; then
    deleted=$((deleted + 1))
  else
    echo "Failed to delete $id" >&2
    failed=$((failed + 1))
  fi
done <<< "$ids"
echo "Deleted: $deleted; failed: $failed"
[ "$failed" -eq 0 ]
```

The same rule covers bulk archives, redactions and writes that cannot be undone, such as `memory-stores
memory-versions redact` or removing several workspaces, members, keys or destinations.

## Install and get the first key

The console is used once, for the first key. After that, the key travels through the environment, never through
`argv` and never through a file in the repo.

If the repo keeps the `apply` documents (agents, environments, skills, vaults, memory stores and deployments as
files), add the CLI as a devDependency of that repo and commit `nouter-lock.json` with the documents, so the code and
the CI run the same version and reconcile the same resources:

```sh
npm i -D @nouter/platform-cli
npx nouter-platform apply ./acme --dry-run
```

With pnpm, `pnpm add -D @nouter/platform-cli` and `pnpm exec nouter-platform apply ./acme --dry-run` do the same.

The global install is for a one-off use:

```sh
npm i -g @nouter/platform-cli
nouter-platform --help
export NOUTER_PLATFORM_BASE_URL=https://platform.nouter.ai
printf '%s' "$NOUTER_PLATFORM_API_KEY" | nouter-platform login --api-key
```

The global install takes the recommended `latest` tag; `next` carries the next version while it is verified.
`npm i -g @nouter/platform-cli@next` opts into it.

`login --browser` is the other way in. The approval page names the organization first: on the first sign-in under a
profile, the person chooses it if the account belongs to more than one, and the profile keeps and binds later logins
to it; for another organization, run `nouter-platform login --organization-id <id> --profile <profile>` or run
`profile set organization_id` and log in again. `profile set organization_id` only prepares the next login and does
not change the current credential. `nouter-platform organizations list` shows the organizations of the current
profile. `login --organization-id <id>` works with `--browser`, `--paste`, `--device` and `--admin`; it overrides the
profile organization for that sign-in, does not carry over a saved workspace from another organization, and
`--api-key` does not accept it. When the profile already has a CLI session and the requested organization is not one
of the person's, the CLI fails before opening the browser or requesting the device code, with the same message for a
nonexistent or foreign organization, and points to `organizations list` plus using another profile (`--profile`) or
running `logout` first, without printing the list; if the check cannot run (network or an expired session), the
sign-in continues and the server decides. To use several
organizations, keep one profile per sign-in and switch with `profile activate`; switching organization without
signing in again is not supported. The page does not switch the organization of the console. `whoami` says who the
key is, and `auth status` says which credential the CLI would use, without printing it.

The CLI keeps one **profile** per credential, like `ant`: `login --profile work` stores it, `--profile work` (or
`NOUTER_PLATFORM_PROFILE=work`) picks it for one run, and `profile list` shows which one is active. `--profile` is the
only source: it ignores `NOUTER_PLATFORM_API_KEY` and `NOUTER_PLATFORM_BASE_URL` and uses the profile's URL, or the URL
its credential was issued for; without any URL the CLI uses `https://platform.nouter.ai`. `--base-url` wins over that
URL and over `NOUTER_PLATFORM_BASE_URL` for one run, and a stored credential is never sent to another installation
(exit 77). Without `--profile`, the key wins over
`NOUTER_PLATFORM_PROFILE` and the active profile, and the CLI warns on stderr. The variable may hold an API key or a
CLI session; a session travels as `Authorization: Bearer`, like the stored one. The CLI `profile` is not the
`user-profiles` API resource of the console.

For administration, `nouter-platform login --admin` opens the console and waits for an owner or an admin to approve an
organization sign-in; it follows the same organization rule in the profile `admin`. It stores an `admin_session` (24
hours, 1 hour idle) in the profile `admin` and does not activate it: use it with `nouter-platform whoami --profile
admin` or `NOUTER_PLATFORM_PROFILE=admin`, and revoke it with `nouter-platform logout --profile admin`. The session
covers the whole organization, not a single workspace, and manages members, invitations and workspaces; the
destructive verbs ask for a step-up of fifteen minutes, which `nouter-platform elevate` confirms. Before opening the
page or showing the code, `elevate` names the organization, workspace (or role for an organization session), account
and profile being elevated (or the credential source when it is not in a profile), and repeats them at the end;
`elevate --json` prints the envelope on stdout, with `profile` null outside a profile, and sends the same messages to
stderr. On a remote machine, `elevate` uses the device flow by default: it prints a URL and a pairing code and waits
for the approval from any browser. The console shows the command the CLI reported, without arguments or ids. The same
organization session reads and sets the spend caps: `usage limits
--workspace-id <workspace-id>` reads the workspace levels, `usage limits set --workspace-id <workspace-id> --ws-month
<usd> --yes` sets them, and `usage limits set --agent-id <agent-id> --conversation <usd> --yes` sets an agent's caps
as an owner or admin. A `ws_*` level with the organization session needs `--workspace-id` (exit 64 without it). The
complete workspace, service account and cap recipe is in
[end-to-end](references/end-to-end.md#0-create-the-workspace-the-account-and-its-cap); the final developer key is
created in the console by the client's person, never by the CLI.

## The short tour

1. Describe the environment and the agent as files, check the plan and apply it.
2. Publish a skill from its directory; a second run without changes creates no version.
3. Open a session on that agent, send the `user.message` event and read the stream.
4. Read the usage and the cost by day; the cost is a string, and it can be `null`.

```sh
nouter-platform apply ./acme --dry-run
nouter-platform apply ./acme --yes
nouter-platform apply ./skills/summarize-reports --yes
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

List commands accept `--limit <n>`, the maximum results to print, from 1 to 10000 with a default of 30;
`--limit 0` reads every page. The CLI stops asking for pages once it has the maximum and, when more results are
available, writes `Showing <n> results; more are available (use --limit 0 for all).` to stderr, also with `--json`.
`usage` and `webhooks deliveries` read one page: their `--limit` is the rows of that page, with `--page` as the
cursor. `feedback list`, `profile list` and `auth sessions list` take no `--limit`.

| Command | What it does |
| --- | --- |
| `nouter-platform login --api-key` | Read the key from stdin and store it for this API URL |
| `nouter-platform login --browser` | Log in through the console; a loopback server receives the code, the short console link says when it expires, and the CLI prints the pairing code to compare with the page |
| `nouter-platform login --paste` | Log in by pasting the `code#state` of a remote session; the short console link says when it expires and the CLI prints the pairing code to compare with the page |
| `nouter-platform login --workspace-id <workspace-id>` | Sign in to that workspace from the browser or a pasted code; the sign-in is bound to that workspace (the console shows it without a picker and rejects any other with 400 `workspace_mismatch`); without the flag, an interactive login sends the workspace saved in the profile in effect, which is also bound, and retries once without `workspace_id` if workspaces are disabled; to use another workspace sign in under a new profile, change the profile's workspace or pass another `--workspace-id`; not available with `--device`, `--admin` or `--api-key` |
| `nouter-platform login --organization-id <id>` | Request that organization for the sign-in from the browser, a pasted code or `--device` (also with `--admin`); overrides the profile organization, does not send a saved workspace from another organization, checks the requested id with the profile's CLI session before starting, and `--api-key` does not accept it |
| `nouter-platform login --device` | Show a URL, a short code and how long it lasts, and wait for the approval from any browser; a remote session without a mode flag uses it (on Linux without a display and without a TTY, `CI` fails fast and points to workload identity federation or an API key, and without `CI` it uses the device flow); `--paste` is the alternative; the hosted `platform.nouter.ai` offers it, and an installation that does not falls back to paste on an interactive terminal without `--json`, while `--json` or no TTY exits 75; accepts `--organization-id <id>` |
| `nouter-platform login --admin` | Open the console, or paste a `code#state` with `--paste`, and wait for an organization sign-in; accepts `--organization-id <id>`; the CLI stores an `admin_session` of 24 hours (1 hour idle) in the profile `admin`, which it does not activate; the session covers the whole organization, not a single workspace |
| `nouter-platform login --admin --api-key` | Store an Admin API key from stdin in the profile `admin` without activating it; only `--profile` changes which profile it is and `NOUTER_PLATFORM_PROFILE` does not |
| `nouter-platform logout` | Revoke the CLI session of the profile in effect and remove its credential |
| `nouter-platform logout --profile work` | The same for the profile `work`, which keeps its non-secret config |
| `nouter-platform logout --all` | Revoke the local session of every profile, remove all the credentials and delete every profile with its config; it does not touch other machines |
| `nouter-platform whoami --json` | Show the organization, the person and the kind of credential (with a clipped prefix, never the whole value), the key name, id and expiry when the server reports them, the service account when the credential is one, the role (of the key creator for a personal API key), the scopes with organization ones marked with `*`, and the session |
| `nouter-platform auth sessions list` | List this user's CLI sessions |
| `nouter-platform auth sessions revoke <session-id>` | Revoke one of the CLI sessions |
| `nouter-platform auth sessions revoke --all --yes` | Revoke every CLI session of this user, other machines included; it needs `--yes` or a terminal, and it does not touch the local profiles |
| `nouter-platform elevate` | Confirm it's you on this CLI session: two hours, or fifteen minutes for an organization session; `--device` prints a URL and a pairing code and waits for the approval from any browser (the default on a remote session), and `--paste` reads the `code#state`; names the organization, workspace or role, account and profile (or credential source outside a profile) before and after, and `--json` prints the envelope on stdout with `profile` null outside a profile and the messages on stderr |
| `nouter-platform auth status` | Show which credential the CLI would use and whether the server accepts it, without printing it: 0 valid, 1 no credential, 77 rejected and 2 not checked; `--json` adds `"schema": 2` and exits with the same codes |
| `nouter-platform auth print-credentials` | Show the profile, its source, base URL and workspace; never the secret |
| `nouter-platform auth print-credentials --profile admin --access-token` | Print only the credential, without quotes or spaces, for `$(...)`; it is the only command that prints a secret |
| `nouter-platform profile list` | List the CLI profiles with the active one marked, without credentials |
| `nouter-platform profile get --profile work` | Show one profile, its real config and credential paths, its `Layout:` and its `Credential kind:` |
| `nouter-platform profile set workspace_id wrkspc_123 --profile work` | Write `workspace_id`, `base_url` or `organization_id` in a profile, creating it if it does not exist, without touching its credential; `organization_id` only prepares the next login |
| `nouter-platform profile activate work` | Make `work` the active profile for the next commands |
| `nouter-platform version` | Show the CLI version and the version of the SDK it ships |
| `nouter-platform completion <shell>` | Print the completion script for `bash`, `zsh`, `fish` or `powershell` to stdout; it is local and does not call the API |
| `nouter-platform doctor` | Compare the API version this CLI embeds with the `nouter-api-version` the server serves and show the skew; exits 0 within one minor, 1 incompatible and 2 unreachable, and `--json` prints `{cli, server, skew}` with `server.base_url_source` |
| `nouter-platform agents list [--include-archived]` | List the agents; with `--include-archived` the table adds an `ARCHIVED` column (`yes` or `-`) |
| `nouter-platform agents get <agent-id>` | Show one agent |
| `nouter-platform agents create --name <name> --model <model>` | Create one (`POST /v1/agents`, `agents:write`); a model is required, via `--model` or the `--body` document; `--system`, `--description`, `--tool`, `--mcp-server`, `--skill`, `--metadata`, `--multiagent` and `--body` carry the body |
| `nouter-platform agents update <agent-id>` | Update one and replace only what you pass (`POST /v1/agents/{agentId}`, `agents:write`); `--body`, the same flags, and `--version` to guard against concurrent overwrites |
| `nouter-platform agents archive <agent-id> --yes` | Archive one; needs `agents:admin` or an elevated session |
| `nouter-platform agents versions <agent-id>` | List up to `--limit` versions (default 30; `--limit 0` for every page) with their date and model (`GET /v1/agents/{agentId}/versions`, `agents:read`) |
| `nouter-platform environments list [--include-archived]` | List the environments; with `--include-archived` the table adds an `ARCHIVED` column (`yes` or `-`) |
| `nouter-platform environments get <environment-id>` | Show one environment |
| `nouter-platform environments archive <environment-id> --yes` | Archive one; needs `environments:admin` or an elevated session (`POST /v1/environments/{environmentId}/archive`) |
| `nouter-platform environments create --name <name>` | Create one (`POST /v1/environments`, `environments:write`); `--config`, `--description`, `--metadata`, `--scope` and `--body` carry the body |
| `nouter-platform environments update <environment-id>` | Update one and replace only what you pass (`POST /v1/environments/{environmentId}`, `environments:write`); `--clear-description`, `--clear-scope` and `--remove-metadata` clear a field |
| `nouter-platform environments delete <environment-id> --yes` | Delete one and its record; it can't be undone and needs `environments:admin` or an elevated session (`DELETE /v1/environments/{environmentId}`) |
| `nouter-platform user-profiles list [--include-archived]` | List the user profiles, up to `--limit` results (default 30; `--limit 0` for every page) (`GET /v1/user_profiles`, `sessions:read`); `--external-id`, `--order`, `--order-by` and `--enforcement-status` filter, and the archived ones are hidden by default |
| `nouter-platform user-profiles get <user-profile-id>` | Show one profile with its metadata and enforcement status (`GET /v1/user_profiles/{userProfileId}`, `sessions:read`); after a delete it gives 404 |
| `nouter-platform user-profiles create` | Register an end customer with flat flags (`POST /v1/user_profiles`, `sessions:write`); it is get-or-create by `--external-id`: an existing one comes back unchanged and a `--name` that differs warns on stderr |
| `nouter-platform user-profiles update <user-profile-id>` | Update only what you pass (`POST /v1/user_profiles/{userProfileId}`, `sessions:write`); `--clear-external-id`, `--clear-name`, `--clear-access-type` and `--clear-relationship` send null, and `--remove-metadata` deletes a key |
| `nouter-platform user-profiles delete <user-profile-id> --yes` | Request the deletion: it archives the profile and enqueues an asynchronous erasure (`DELETE /v1/user_profiles/{userProfileId}`); needs `privacy:write`: a workspace CLI session asks for elevation, and an Admin API key or an organization-scoped API key with that scope writes without it; `login --admin` is not accepted |
| `nouter-platform user-profiles create-enrollment-url <user-profile-id>` | Not available on Nouter: the call (`POST /v1/user_profiles/{userProfileId}/enrollment_url`, `sessions:write`) answers 404 `user_profile_enrollment_unavailable`; an unknown profile gives 404 `user_profile_not_found` |
| `nouter-platform user-profiles action-urls create <user-profile-id>` | Not available on Nouter: the call for `enroll_end_user` (`POST /v1/user_profiles/{userProfileId}/action_urls`, `sessions:write`) answers 404 `user_profile_enrollment_unavailable`; an unknown profile gives 404 `user_profile_not_found` |
| `nouter-platform vaults list [--include-archived]` | List the vaults, up to `--limit` results (default 30; `--limit 0` for every page) (`GET /v1/vaults`, `vaults:read`); the archived ones are hidden by default |
| `nouter-platform vaults get <vault-id>` | Show one vault with its dates and status (`GET /v1/vaults/{vaultId}`, `vaults:read`) |
| `nouter-platform vaults create --display-name <name>` | Create one; `--metadata` repeats key=value and `--ephemeral` marks the vault of a session (`POST /v1/vaults`, `vaults:write`) |
| `nouter-platform vaults update <vault-id>` | Update the name with `--display-name` or patch the metadata with `--metadata` and `--remove-metadata` (`POST /v1/vaults/{vaultId}`, `vaults:write`) |
| `nouter-platform vaults archive <vault-id> --yes` | Archive one; it can't be undone, needs `vaults:admin` or an elevated session (`POST /v1/vaults/{vaultId}/archive`) |
| `nouter-platform vaults delete <vault-id> --yes` | Delete one and its credentials; it can't be undone, needs `vaults:admin` or an elevated session (`DELETE /v1/vaults/{vaultId}`) |
| `nouter-platform vaults credentials list <vault-id> [--include-archived]` | List the credentials, up to `--limit` results (default 30; `--limit 0` for every page) and without secrets (`GET /v1/vaults/{vaultId}/credentials`, `vaults:read`); the archived ones are hidden by default |
| `nouter-platform vaults credentials get <vault-id> <credential-id>` | Show one credential, never its secret (`GET /v1/vaults/{vaultId}/credentials/{credentialId}`, `vaults:read`) |
| `nouter-platform vaults credentials create <vault-id> --auth ./credential.json` | Create one; `--auth` reads the JSON from a file or stdin (`-`), never inline, and `--display-name` and `--metadata` go apart (`POST /v1/vaults/{vaultId}/credentials`, `vaults:write`) |
| `nouter-platform vaults credentials update <vault-id> <credential-id> --auth -` | Push a new token; the type can't change, `--clear-display-name` clears the name and `--remove-metadata` clears a key (`POST /v1/vaults/{vaultId}/credentials/{credentialId}`, `vaults:write`) |
| `nouter-platform vaults credentials archive <vault-id> <credential-id> --yes` | Archive one; it can't be undone, needs `vaults:admin` or an elevated session (`POST /v1/vaults/{vaultId}/credentials/{credentialId}/archive`) |
| `nouter-platform vaults credentials delete <vault-id> <credential-id> --yes` | Delete one; it can't be undone, needs `vaults:admin` or an elevated session (`DELETE /v1/vaults/{vaultId}/credentials/{credentialId}`) |
| `nouter-platform vaults credentials mcp-oauth-validate <vault-id> <credential-id>` | Probe an `mcp_oauth` credential against its MCP server (`POST /v1/vaults/{vaultId}/credentials/{credentialId}/mcp_oauth_validate`, `vaults:write`); it does not elevate |
| `nouter-platform memory-stores list [--include-archived]` | List the memory stores, up to `--limit` results (default 30; `--limit 0` for every page) (`GET /v1/memory_stores`, `memory:read`); the archived ones are hidden by default |
| `nouter-platform memory-stores get <memory-store-id>` | Show one store with its dates, status and metadata (`GET /v1/memory_stores/{memoryStoreId}`, `memory:read`) |
| `nouter-platform memory-stores create --name <name>` | Create one; `--metadata` repeats key=value and `--description` is free text (`POST /v1/memory_stores`, `memory:write`) |
| `nouter-platform memory-stores update <memory-store-id>` | Update the name, the description or the metadata with only what you pass; `--clear-description` and `--remove-metadata` clear a field (`POST /v1/memory_stores/{memoryStoreId}`, `memory:write`) |
| `nouter-platform memory-stores archive <memory-store-id> --yes` | Archive one; it can't be undone and needs `memory:admin` or an elevated session (`POST /v1/memory_stores/{memoryStoreId}/archive`) |
| `nouter-platform memory-stores delete <memory-store-id> --yes` | Delete one; it can't be undone and needs `memory:admin` or an elevated session (`DELETE /v1/memory_stores/{memoryStoreId}`) |
| `nouter-platform memory-stores memories list <memory-store-id>` | List its memories, up to `--limit` results (default 30; `--limit 0` for every page), with `--path-prefix`, `--depth` and `--view` (`GET /v1/memory_stores/{memoryStoreId}/memories`, `memory:read`) |
| `nouter-platform memory-stores memories get <memory-store-id> <memory-id>` | Show one memory; `--content` prints only its content and `--json` the raw object (`GET /v1/memory_stores/{memoryStoreId}/memories/{memoryId}`, `memory:read`) |
| `nouter-platform memory-stores memories create <memory-store-id> --path <path> --content <text>` | Create one; the content comes from `--content` or `--content-file`, up to 102,400 bytes, and a repeated path is a 409 (`POST /v1/memory_stores/{memoryStoreId}/memories`, `memory:write`) |
| `nouter-platform memory-stores memories update <memory-store-id> <memory-id>` | Change the content, the path (a rename) or both, with only what you pass; `--expected-content-sha256` makes it conditional (`POST /v1/memory_stores/{memoryStoreId}/memories/{memoryId}`, `memory:write`) |
| `nouter-platform memory-stores memories delete <memory-store-id> <memory-id> --yes` | Delete one; it can't be undone, needs `memory:admin` or an elevated session, and `--expected-content-sha256` makes it conditional (`DELETE /v1/memory_stores/{memoryStoreId}/memories/{memoryId}`) |
| `nouter-platform memory-stores memory-versions list <memory-store-id>` | List the versions, newest first and up to `--limit` results (default 30; `--limit 0` for every page), with the audit filters (`GET /v1/memory_stores/{memoryStoreId}/memory_versions`, `memory:read`) |
| `nouter-platform memory-stores memory-versions get <memory-store-id> <memory-version-id>` | Show one version; `--content` prints only its content and `--json` the raw object (`GET /v1/memory_stores/{memoryStoreId}/memory_versions/{memoryVersionId}`, `memory:read`) |
| `nouter-platform memory-stores memory-versions redact <memory-store-id> <memory-version-id> --yes` | Scrub the content of a historical version; it can't be undone, needs `memory:admin`, and a live head is a 409 (`POST /v1/memory_stores/{memoryStoreId}/memory_versions/{memoryVersionId}/redact`) |
| `nouter-platform dreams list [--include-archived]` | List the dreams, up to `--limit` results (default 30; `--limit 0` for every page) (`GET /v1/dreams`, `memory:read`); the archived ones are hidden by default |
| `nouter-platform dreams get <dream-id>` | Show one dream with its status, model, outputs and usage (`GET /v1/dreams/{dreamId}`, `memory:read`) |
| `nouter-platform dreams create --memory-store-id <memory-store-id> --session-id <session-id> --model <model-id>` | Start a dream; `--session-id` repeats and takes 1 to 100, and `--output-behavior update_existing` needs `--output-memory-store-id` (`POST /v1/dreams`, `memory:write`) |
| `nouter-platform dreams archive <dream-id> --yes` | Archive one; it can't be undone, needs `memory:write`, and a CLI session asks to confirm it's you (`POST /v1/dreams/{dreamId}/archive`) |
| `nouter-platform dreams cancel <dream-id>` | Stop a pending or running dream; it doesn't retry (`POST /v1/dreams/{dreamId}/cancel`, `memory:write`) |
| `nouter-platform service-accounts list --workspace-id wrkspc_123` | List the service accounts; `--workspace-id` filters the list to one workspace and doesn't choose the workspace (`GET /v1/oma/service_accounts`, `service_accounts:read`, an organization CLI session or an organization-scoped API key) |
| `nouter-platform service-accounts create --name ci-runner --organization-role developer [--description <text>]` | Create one; `--description` is optional and an empty string is valid (`POST /v1/oma/service_accounts`, an elevated organization CLI session) |
| `nouter-platform service-accounts archive <service-account-id>` | Archive one |
| `nouter-platform service-accounts get <service-account-id>` | Show one with its role and status (`GET /v1/oma/service_accounts/{id}`, `service_accounts:read`, an organization credential) |
| `nouter-platform service-accounts update <service-account-id> --name <name> --organization-role developer` | Change the name, the organization role or the description (`--description` replaces it, `--clear-description` sends null), with only what you pass (`POST /v1/oma/service_accounts/{id}`, `service_accounts:admin`, an elevated organization CLI session) |
| `nouter-platform service-accounts workspaces list <service-account-id>` | List the workspace memberships, with the implicit Default first (`GET /v1/oma/service_accounts/{id}/workspaces`, `service_accounts:read`) |
| `nouter-platform service-accounts workspaces add <service-account-id> --workspace-id <workspace-id>` | Add the account to a workspace; the membership has no role (`POST /v1/oma/service_accounts/{id}/workspaces`, `service_accounts:admin`) |
| `nouter-platform service-accounts workspaces remove <service-account-id> <workspace-id> --yes` | Remove the membership; it revokes the account's keys and tokens in that workspace (`DELETE /v1/oma/service_accounts/{id}/workspaces/{workspace_id}`, `service_accounts:admin`) |
| `nouter-platform federation issuers list` | List the federation issuers |
| `nouter-platform federation issuers create --name github --provider github --issuer-url <url>` | Create one |
| `nouter-platform federation issuers archive <issuer-id>` | Archive one |
| `nouter-platform federation issuers get <issuer-id>` | Show one with its provider, JWKS and token lifetime (`GET /v1/oma/federation_issuers/{id}`, `federation:read`, an organization credential) |
| `nouter-platform federation issuers update <issuer-id> --name renamed` | Edit only what you pass; `--jwks-url` replaces the whole JWKS (`POST /v1/oma/federation_issuers/{id}`, `federation:admin`, an organization credential with elevation) |
| `nouter-platform federation rules list --issuer <issuer-id>` | List the federation rules |
| `nouter-platform federation rules create --name ci --issuer <issuer-id> --service-account <id> --subject-prefix <prefix> --workspace <workspace-id> --scopes <scopes>` | Create one |
| `nouter-platform federation rules archive <rule-id>` | Archive one |
| `nouter-platform federation rules get <rule-id>` | Show one with its target, match and scopes (`GET /v1/oma/federation_rules/{id}`, `federation:read`, an organization credential) |
| `nouter-platform federation rules update <rule-id> --name ci --subject-prefix repo:acme/` | Edit only what you pass; the match and the target are replaced whole (`POST /v1/oma/federation_rules/{id}`, `federation:admin`, an organization credential with elevation) |
| `nouter-platform federation rules workspaces list <rule-id>` | List the workspaces of a rule with the default one marked (`GET /v1/oma/federation_rules/{id}/workspaces`, `federation:read`, an organization credential) |
| `nouter-platform federation rules workspaces add <rule-id> --workspace-id <workspace-id>` | Enable the rule for one workspace (`POST /v1/oma/federation_rules/{id}/workspaces`, `federation:admin`, an organization credential with elevation) |
| `nouter-platform federation rules workspaces remove <rule-id> <workspace-id>` | Remove one workspace; it isn't idempotent and a missing membership gives 404 (`DELETE /v1/oma/federation_rules/{id}/workspaces/{workspace_id}`, `federation:admin`, an organization credential with elevation) |
| `nouter-platform federation token` | Exchange the federated identity for a platform access token |
| `nouter-platform workspaces list [--include-archived] [--q <text>] [--id <id>]...` | List them; the archived ones are hidden by default, the Default is included unless `--no-include-default` (`--include-default` is its exclusive opposite), `--q` filters by search text and `--id` takes up to 100 ids, repeated or comma-separated (`GET /v1/oma/workspaces`) |
| `nouter-platform workspaces get <workspace-id>` | Show one workspace; `default` reads the Default (`GET /v1/oma/workspaces/{id}`) |
| `nouter-platform workspaces create --name <name> [--display-color <#RRGGBB>]` | Create a workspace with its residency, retention and tags; it is the only workspaces write that doesn't ask for elevation (`POST /v1/oma/workspaces`, `org_workspaces:admin`) |
| `nouter-platform workspaces update <workspace-id> [--name <name>]` | Update one workspace; the Default only accepts the color and the tags, and a clear sends `null` (`POST /v1/oma/workspaces/{id}`, `org_workspaces:admin`, elevation) |
| `nouter-platform workspaces archive <workspace-id> --yes` | Archive one; it can't be undone (`POST /v1/oma/workspaces/{id}/archive`) |
| `nouter-platform workspaces rate-limits <workspace-id>` | Read its limits, inherited ones with `--include-inherited` (`GET /v1/oma/workspaces/{id}/rate_limits`) |
| `nouter-platform workspaces rate-limits set <workspace-id> --model <model> --limiter <limiter> --value <n>` | Set one override; `--clear` removes it (`POST /v1/oma/workspaces/{id}/rate_limits`, `org_workspaces:admin`, an Admin API key or an organization-scoped API key; `login --admin` is not accepted) |
| `nouter-platform workspaces members list <workspace-id>` | List the members of one workspace, explicit and implicit; an organization CLI session or an Admin API key with `org_workspaces:read` (`GET /v1/oma/workspaces/{id}/members`) |
| `nouter-platform workspaces members get <workspace-id> <user-id>` | Show one member with their role, expiry and person; an organization CLI session or an Admin API key with `org_workspaces:read` (`GET /v1/oma/workspaces/{id}/members/{userId}`) |
| `nouter-platform workspaces members add <workspace-id> --user-id <user-id> --workspace-role <role>` | Add a person to the workspace; an organization CLI session or an Admin API key with `org_workspaces:admin`, and a CLI session asks for elevation (`POST /v1/oma/workspaces/{id}/members`) |
| `nouter-platform workspaces members update <workspace-id> <user-id> --workspace-role <role>` | Change the role of one member; an organization CLI session or an Admin API key with `org_workspaces:admin`, and a CLI session asks for elevation (`POST /v1/oma/workspaces/{id}/members/{userId}`) |
| `nouter-platform workspaces members remove <workspace-id> <user-id> --yes` | Remove one member and revoke their keys and sessions; an organization CLI session or an Admin API key with `org_workspaces:admin`, and a CLI session asks for elevation (`DELETE /v1/oma/workspaces/{id}/members/{userId}`) |
| `nouter-platform workspaces service-accounts list <workspace-id>` | List the service accounts that are explicit members of one workspace; an organization CLI session or personal API key with `service_accounts:read` (`GET /v1/oma/workspaces/{id}/service_accounts`) |
| `nouter-platform organization users list [--email <email>] [--role <role>]...` | List the members of the organization with their role and key count, following the cursor up to `--limit` (0 = all); filters by email and roles (OR'ed) (`GET /v1/oma/tenants/{tenantId}/members`, `members:read`, an organization credential) |
| `nouter-platform organization users get <user-id>` | Show one member with their role, key count and creation date (`GET /v1/oma/tenants/{tenantId}/members/{userId}`, `members:read`, an organization credential) |
| `nouter-platform organization users update <user-id> --role <role> --yes` | Change one member's role; the server applies the rules (an admin can't touch owner or admin, and the last owner is protected) (`PATCH /v1/oma/tenants/{tenantId}/members/{userId}`, `members:admin`, an elevated organization credential) |
| `nouter-platform organization users remove <user-id> --yes` | Remove one member and revoke their keys; it is not idempotent, so a retry gives 404; the only member gives 400 `cannot_remove_last_member`, the last owner with other members 403 `member_last_owner`, and a race 409 `concurrent_membership_change` (`DELETE /v1/oma/tenants/{tenantId}/members/{userId}`, `members:admin`, an elevated organization credential) |
| `nouter-platform organization invites list [--email <email>] [--role <role>]... [--status pending\|expired]...` | List the pending and expired invitations with their role and expiration, following the cursor up to `--limit` (0 = all); accepted ones are not in the list; filters by email, roles and status (`GET /v1/oma/tenants/{tenantId}/invitations`, `members:admin`, an organization credential) |
| `nouter-platform organization invites get <invite-id>` | Show one invitation with its real status and who accepted it; a revoked one gives 404 (`GET /v1/oma/tenants/{tenantId}/invitations/{invitationId}`, `members:admin`, an organization credential) |
| `nouter-platform organization invites create --email <email> [--email <email>]... --role <role>` | Create one invitation or an atomic batch of up to 50 emails with the same role; a batch prints a table per email with whether its email was sent and its link, `--json` returns `{ data }`, and the notes (no link or unsent email) go to stderr; an email with a live pending invitation gives 400 `invite_already_exists` and an existing member gives 400 `already_member`, rejecting the whole batch (`POST /v1/oma/tenants/{tenantId}/invitations`, `members:admin`, an elevated organization credential) |
| `nouter-platform organization invites resend <invite-id>` | Resend an invitation: creates a new invitation with a new link and expires the previous one; an accepted or non-resendable invitation gives 409, a member or another pending invitation gives 400, and an admin cannot resend owner or admin invitations (`POST /v1/oma/tenants/{tenantId}/invitations/{invitationId}/resend`, `members:admin`, an elevated organization credential) |
| `nouter-platform organization invites delete <invite-id> --yes` | Revoke one pending invitation; an accepted or expired invitation gives 400 `invitation_not_pending` (the message says which), and a 404 means it does not exist, belongs to another organization or this credential cannot revoke its role (`DELETE /v1/oma/tenants/{tenantId}/invitations/{invitationId}`, `members:admin`, an elevated organization credential) |
| `nouter-platform organization ip-allowlist get` | Show the IP allowlist of the organization with its ETag; `--json` adds `etag` (`null` without the header) and the value feeds `--if-match`; without a saved list it prints an empty one (`GET /v1/oma/ip_allowlist`, `settings:read`, an organization credential) |
| `nouter-platform organization ip-allowlist update --ip-range <cidr>` | Replace the whole list; repeat `--ip-range` and set `--description <cidr>=<text>`, `--apply-to-admins` or `--no-apply-to-admins`; it reads the ETag and sends `If-Match` (`--json` returns the new `etag` for `--if-match`), and turning the control on (an empty list becoming non-empty), a removal or a change of `apply_to_admins` needs `--yes` (`PUT /v1/oma/ip_allowlist`, `settings:admin`, an elevated organization credential) |
| `nouter-platform organization compliance get` | Show the descriptor of the deployment: workspace and inference geos, the default geo, the retention, the subprocessors with their DPA status, the DPA URL, the legal text version and the certifications (`GET /v1/oma/compliance`, `privacy:read`, an organization credential) |
| `nouter-platform organization compliance update --state enabled` | Turn the Compliance API on or off; it changes the API state, not the descriptor that `get` returns, is idempotent, and asks for `privacy:write` with step-up on an organization session; a disabled request can fail with `compliance_api_in_use` (`POST /v1/oma/compliance_settings`, an elevated organization credential) |
| `nouter-platform organizations list` | List the organizations of the person with the id, the name and the normalized role; needs a CLI session (an API key gets `person_required`), does not change the active profile or organization, and `--json` prints the array (`GET /v1/oma/me/organizations`) |
| `nouter-platform privacy export-requests get <export-request-id> --workspace <workspace-id>` | Show one person's data export request; the route asks for its workspace (`GET /v1/oma/privacy/export_requests/{exportRequestId}`, `privacy:read`, an Admin API key or an organization-scoped API key; `login --admin` is not accepted) |
| `nouter-platform webhooks list` | List the organization webhook endpoints (Admin API key with `webhooks:admin`; `login --admin` is not accepted) |
| `nouter-platform webhooks create --url <https-url> --event session.status_idled` | Create an endpoint and print its signing secret once (Admin API key with `webhooks:admin`; Admin key writes without elevation) |
| `nouter-platform webhooks get <webhook-id>` | Show one endpoint, with the last four characters of its secret (Admin API key) |
| `nouter-platform webhooks update <webhook-id> --status active` | Change the URL, the event types, the status, the name or the description (Admin API key) |
| `nouter-platform webhooks delete <webhook-id> --yes` | Delete an endpoint and stop its deliveries (Admin API key) |
| `nouter-platform webhooks deliveries <webhook-id> --limit 20` | Read one page of the delivery attempts; `--limit` is the rows of that page and `--page` the cursor (Admin API key) |
| `nouter-platform webhooks regenerate-signing-secret <webhook-id> --yes` | Rotate the signing secret and print the new one once (Admin API key) |
| `nouter-platform telemetry-destinations list` | List the organization's telemetry destinations, disabled ones included; callers that cannot manage them get the redacted view (`GET /v1/oma/telemetry_destinations`, `telemetry:read`, a workspace CLI session, `login --admin`, an organization API key or a federated service-account token) |
| `nouter-platform telemetry-destinations get <destination-id>` | Show one with its endpoint, mode, header names (never the values), coverage and delivery health; callers that cannot manage it get no header names and a sanitized endpoint (`GET /v1/oma/telemetry_destinations/{id}`, `telemetry:read`, a workspace CLI session, `login --admin`, an organization API key or a federated service-account token) |
| `nouter-platform telemetry-destinations create --name collector --endpoint-url <https-url> --content-mode metadata_only` | Register one; `--headers-file` reads the headers from a file or stdin and their values are never printed (`POST /v1/oma/telemetry_destinations`, `telemetry:admin`, an elevated `login --admin` session or a federated token for a service account with the admin role) |
| `nouter-platform telemetry-destinations update <destination-id> --state disabled` | Change only what you pass; `--headers-file` sends headers that merge by name (a value sets or replaces, omitted stay; the file takes only string values), `--clear-headers` reads the destination and sends `null` for each stored header name with `If-Match` of its `ETag` (with no stored headers it sends nothing and says so; if the credential cannot see the names it explains instead), and `--clear-workspaces` sends `type all` (`PATCH /v1/oma/telemetry_destinations/{id}`, `telemetry:admin`, an elevated `login --admin` session or a federated token for a service account with the admin role) |
| `nouter-platform telemetry-destinations delete <destination-id> --yes` | Delete it; it can't be restored (`DELETE /v1/oma/telemetry_destinations/{id}`, `telemetry:admin`, an elevated `login --admin` session or a federated token for a service account with the admin role) |
| `nouter-platform telemetry-destinations test <destination-id>` | Send one test span without retries; the test never changes the destination's state or health, so a 3xx or an invalid address leaves it as it was (`POST /v1/oma/telemetry_destinations/{id}/test`, `telemetry:admin`, an elevated `login --admin` session, an Admin API key or an organization API key, or a federated token for a service account with the admin role) |
| `nouter-platform telemetry-destinations workspaces list <destination-id>` | List the workspaces on a destination's list, newest first, up to `--limit` (default 30; 0 for all) (`GET /v1/oma/telemetry_destinations/{id}/workspaces`, `telemetry:read`, a workspace CLI session, `login --admin`, an organization key or a federated service-account token) |
| `nouter-platform telemetry-destinations workspaces add <destination-id> --workspace-id <workspace-id>` | Add one workspace to the list; it is idempotent, elevates and a destination with type `all` has no list (`POST /v1/oma/telemetry_destinations/{id}/workspaces/{workspaceId}`, `telemetry:read`, a workspace CLI session, an elevated `login --admin` session or a federated token for a service account with the admin role) |
| `nouter-platform telemetry-destinations workspaces remove <destination-id> <workspace-id>` | Remove one workspace from the list without asking; a workspace that isn't on the list gives 404 (`DELETE /v1/oma/telemetry_destinations/{id}/workspaces/{workspaceId}`, `telemetry:read`, a workspace CLI session, an elevated `login --admin` session or a federated token for a service account with the admin role) |
| `nouter-platform apply ./acme --dry-run` | Reconcile files and skill directories with the platform. Takes positional paths; `-f`/`--file` is an alias of the paths in the same order; `-f -` is rejected with 64 because a stdin document has no path for the lockfile; each file declares one resource. The six kinds are `agent`, `environment`, `skill`, `vault`, `memory_store` and `deployment`. The type comes from a top-level `type` (documented; `kind` is accepted for compatibility, and both disagreeing is an error; a foreign `kind` is skipped in a directory walk and an error when named), then the parent directory (`agents/`, `environments/`, `memory_stores/`, `deployments/`, `vaults/`), then a file-name prefix such as `environment_staging.md` (not for `vault`). Markdown carries frontmatter and prose: the prose becomes `system` of an agent, `description` of an environment or memory store, or the initial `user.message` of a deployment (`initial_events` of a deployment; a vault cannot have prose; declaring both in frontmatter and prose is an error). Resources reference each other by relative path or glob: `skills`, `tools` (YAML/JSON files), agent entries in `multiagent.subagents.predefined_agents`, `multiagent.workflows.predefined_agents` and `multiagent.agents`, and `agent`, `environment_id` and `resources[].path` of a deployment; each reference is pinned to the version applied in the run, direct IDs such as `agent_…` stay accepted, and an unmatched path or glob is an error. A custom skill may still be named by `name` (the frontmatter `display_name`), a legacy form; prefer the path. The first run writes `nouter-lock.json` in the cwd and later runs search upward, or use `--lock-file <path>`. The lockfile records `version`, `origin` (`base_url`, `organization_id`, `workspace_id`), and per POSIX `./` path its `kind`, `id`, `version`, `hash`, `stamp` and `fields` (top-level field names and `metadata` keys, never values); another origin blocks the plan; each successful create or update writes the lockfile atomically. Deleting a field that was in the lockfile clears it when the API allows (`null`, `[]` or a metadata key as `null`), shown as `(clear)` in the plan; a field never set or one the API cannot clear keeps its value with a warning. Run one `apply` at a time per workspace and repository: concurrent runs are not coordinated. Without paths, untracked files are offered in a terminal and, with `--yes` or no terminal, skipped with a warning on stderr listing them (or why the scan failed). `--prune` runs from the resource that uses another to the used one: deployment, agent, skill, environment, vault, memory_store; if the file and the resource were both deleted outside apply, it only removes the lockfile entry. If writing the lockfile fails, the applied resources and the unrecorded resource with its id are reported and `--adopt` records it. With no paths, `apply` reconciles only tracked files, offers untracked files in a terminal and skips them with `--yes` without a terminal; no paths and no lockfile exits 64. The plan is read-only; in a terminal it asks `(y)es / (n)o / (d)etails`; without a terminal and without `--yes` it prints the plan and exits 64 with `APPLY_CONFIRMATION_REQUIRED` and the exact command with `--yes` (never a credential); `--dry-run` prints the detailed plan and exits 0 without writing or sending changes, even when blocked; `--verbose`/`-v` lists unchanged resources and full values, secrets redacted. A resource edited, archived or deleted outside the files ends the plan with `This plan cannot be applied:` and exits 1; `--force` overwrites it or creates a replacement, never unpausing a deployment. A deleted tracked file leaves the resource with a warning; `--prune` archives it (deletes a skill) and drops its lockfile entry. An untracked file matching an existing untracked resource of the same kind (`name`, or `display_name` for a skill) blocks the whole plan with `APPLY_ADOPT_REQUIRED` (exit 1, `--yes` does not bypass; `--dry-run` prints it and exits 0); `--adopt` adopts only matching files, writes only the lockfile, keeps existing entries, reports nonmatches as `new` without creating them, fails with `APPLY_ADOPT_AMBIGUOUS` listing IDs and versions when more than one matches, and prints `No resources adopted.` without creating a lockfile when nothing matches. A server failure keeps what was applied, marks the rest `not applied` and exits 1. In the result, each created or updated resource prints `+ <path>  created    <id>` or `~ <path>  updated    <id>`; unchanged resources keep their `unchanged` line. A vault matches `name` against `display_name` on create (sent as `display_name`; a `display_name` field is ignored with a warning on stderr), and after adoption by lockfile path; its plan and errors never print credential values. Text values starting with `@` in the five non-skill resource documents read a local file (`@path`, `@file://`, `@data://`) relative to the document and inside the project tree, at most 1 MiB per file and 4 MiB per run. `--rotate-secrets` also resends a deployment's `resources[].authorization_token`, which the API does not return. An agent accepts up to 20 `mcp_servers`, each with a `name` of 1 to 255 characters and a `url` of up to 2048 characters; the server rejects anything over these limits; a skill directory over 30 MiB (31,457,280 bytes) uncompressed is rejected locally before any request, as in `skills create`; `--dry-run` only warns |
| `nouter-platform skills list [--source <source>]` | List the skills of the workspace, with the source and the latest version (`GET /v1/skills`, `skills:read`); `--source` takes `custom`, `anthropic`, `anthropic_example` or `plugin`, another value is 400 `invalid_request_error`, and the CLI warns on stderr for a source it does not know and sends it anyway |
| `nouter-platform skills get <skill-id>` | Show one skill with its source, latest version and dates (`GET /v1/skills/{skillId}`, `skills:read`) |
| `nouter-platform skills create <path>` | Upload a skill directory or a `.zip` and print its id and display name; `--display-name` sets the label, a repeated one stops the upload unless `--allow-duplicate-name`; needs `skills:write` (`POST /v1/skills`) |
| `nouter-platform skills versions list <skill-id>` | List up to `--limit` versions (default 30; `--limit 0` for every page), newest first, with their date, name and description (`GET /v1/skills/{skillId}/versions`, `skills:read`) |
| `nouter-platform skills versions get <skill-id> <version>` | Show one version by its id or `latest`, resolved by the route (`GET /v1/skills/{skillId}/versions/{version}`, `skills:read`) |
| `nouter-platform skills versions create <skill-id> <path>` | Upload a complete new version from a directory or a `.zip`; the `SKILL.md` name must match the skill's (`POST /v1/skills/{skillId}/versions`, `skills:write`) |
| `nouter-platform skills versions download <skill-id> <version>` | Write the version's zip to `-o` or `./<name>.zip`, in 0600, never overwriting without `--force`; `--stdout` prints it (`GET /v1/skills/{skillId}/versions/{version}/content`, `skills:read`) |
| `nouter-platform skills versions delete <skill-id> <version> --yes` | Delete one version by its id; it can't be undone, asks for `--yes` and needs `skills:admin`; a CLI session asks to confirm it's you; the only version gives 400 (upload a new version or delete the skill) and `latest` is rejected (`DELETE /v1/skills/{skillId}/versions/{version}`) |
| `nouter-platform skills delete <skill-id> --yes` | Delete a skill and every version; an agent that references it loses it without error; needs `skills:admin`; a CLI session asks to confirm it's you (`DELETE /v1/skills/{skillId}`) |
| `nouter-platform sessions list --agent <agent-id>` | List the agent sessions, filtered by status, person and date |
| `nouter-platform sessions get <session-id>` | Show one session with its stats and its cost |
| `nouter-platform sessions events <session-id>` | Print the trace of one session, one line per event; `--type` filters by one or more of the 43 event types (`user.message`, `agent.message`, `span.model_request_end`…) and `--since`/`--until` by date |
| `nouter-platform sessions create --agent <agent-id> --environment <environment-id>` | Create a session; `--agent` takes an id or a JSON object with overrides (`model`, `tools`, `mcp_servers`, `skills`, `system`), each replacing the agent's value for the session without merging; `--async-tools enabled\|disabled`, `--initial-event '<json>'` and `--resource '<json>'` (repeatable), `--vault-id <id>` (repeatable) and `--conversation-key <key>` set the contract fields, with the server validating the limits; it needs a workspace credential with `sessions:write` and the environment is required, with no default (`POST /v1/sessions`) |
| `nouter-platform sessions send <session-id> [<text>] [-f <path\|->]` | Send one `user.message` from the positional, `-f` or stdin (`-f -` reads it from stdin; one place at a time, and `-f` is always the message, even JSON), or any contract event with `--event '<json>'` (repeatable) or `--events-file <path>` (a JSON array or an object with `events`): `user.message`, `user.interrupt`, `user.tool_confirmation` (approve or deny a tool call), `user.custom_tool_result`, `user.define_outcome`, `user.tool_result` and `system.message`; events can't be mixed with a message and the server validates shape and rules (`POST /v1/sessions/{sessionId}/events`) |
| `nouter-platform sessions stream <session-id> [--event-delta <type>]` | Follow a session: the last turn from the history, then the live stream, until idle, terminated or deleted (`GET /v1/sessions/{sessionId}/events/stream`); `--event-delta` takes `agent.message` or `agent.thinking`, repeatable or comma-separated, and sends `event_deltas[]`: with `--json` each `event_start` and `event_delta` frame prints as its own NDJSON line as it arrives (no `id` is added), and in text the delta text streams to stdout as it arrives, sanitized; the full `agent.message` still arrives |
| `nouter-platform sessions connect <session-id>` | Attach the terminal to a session: it prints the full history, follows the live stream and sends what you type as a `user.message`; `:allow`, `:deny` and `:interrupt` answer a tool call, `:quit` and Ctrl-C detach with `Detached.`, and in terminated or archived it is read-only (`GET /v1/sessions/{sessionId}/events`, `sessions:read` and `sessions:write`) |
| `nouter-platform sessions archive <session-id> --yes` | Archive one; it can't be undone, a running session gets a 409, and a CLI session asks to confirm it's you (`POST /v1/sessions/{sessionId}/archive`) |
| `nouter-platform sessions delete <session-id> --yes` | Delete one for good with its events, threads, resources and memory-store links; an archived session can be deleted, a second delete gives 404, a running one gets a 409. It needs `sessions:admin`: a service account with it deletes without elevation, and a person's CLI session confirms once with `nouter-platform elevate` (`DELETE /v1/sessions/{sessionId}`) |
| `nouter-platform sessions outputs list <session-id>` | List the files one session produced (`GET /v1/sessions/{sessionId}/outputs`) |
| `nouter-platform sessions outputs get <session-id> <filename>` | Write one output to a file in 0600, never overwriting without `--force` (`GET /v1/sessions/{sessionId}/outputs/{filename}`) |
| `nouter-platform sessions outputs get <session-id> <filename> --stdout` | Print the output to stdout: sanitized text in a terminal, byte-identical through a pipe |
| `nouter-platform sessions resources add <session-id> --file-id <file-id>` | Mount a file already in the workspace; the server picks the path unless `--mount-path` is given, it doesn't retry (`POST /v1/sessions/{sessionId}/resources`, `sessions:write`) |
| `nouter-platform sessions resources list <session-id>` | List the resources mounted on one session, up to `--limit` results (default 30; `--limit 0` for every page); a memory store shows its `memory_store_id` (`GET /v1/sessions/{sessionId}/resources`, `sessions:read`) |
| `nouter-platform sessions resources get <session-id> <resource-id>` | Show one resource as the detail lines of its type; a memory store is read by its `memory_store_id` (`GET /v1/sessions/{sessionId}/resources/{resourceId}`, `sessions:read`) |
| `nouter-platform sessions resources update <session-id> <resource-id>` | Rotate the GitHub token of a repository resource; the token comes from stdin, never `argv` (`POST /v1/sessions/{sessionId}/resources/{resourceId}`, `sessions:write`) |
| `nouter-platform sessions resources delete <session-id> <resource-id> --yes` | Delete one resource; it can't be undone, it needs `sessions:admin` and a CLI session asks to confirm it's you (`DELETE /v1/sessions/{sessionId}/resources/{resourceId}`) |
| `nouter-platform sessions threads list <session-id>` | List the threads of a multiagent session, primary first then children in spawn order, with `PARENT`, `CONTEXT` (from `context_size`) and `ARCHIVED` columns, up to `--limit` results (default 30; `--limit 0` for every page) (`GET /v1/sessions/{sessionId}/threads`, `sessions:read`) |
| `nouter-platform sessions threads get <session-id> <thread-id>` | Show one thread as detail lines: status, agent, parent, stats, `Context` (from `context_size`) and cost (`GET /v1/sessions/{sessionId}/threads/{threadId}`, `sessions:read`) |
| `nouter-platform sessions threads archive <session-id> <thread-id> --yes` | Archive one thread; it can't be undone, it frees its place under the 25-child limit, and the thread stays `terminated` (`POST /v1/sessions/{sessionId}/threads/{threadId}/archive`, `sessions:write`) |
| `nouter-platform sessions threads events <session-id> <thread-id>` | List the events of one thread, one row per event, with no type or date filter (`GET /v1/sessions/{sessionId}/threads/{threadId}/events`, `sessions:read`) |
| `nouter-platform sessions threads stream <session-id> <thread-id> [--event-delta <type>]` | Follow one thread until idle or terminated, one line per event, NDJSON with `--json`; a thread's stream doesn't replay earlier events; `--event-delta` works as on `sessions stream` (`GET /v1/sessions/{sessionId}/threads/{threadId}/stream`, `sessions:read`) |
| `nouter-platform sessions update <session-id> --title <title>` | Update the title, a metadata patch, the budget, the vault ids or `--agent` (a JSON object with `tools`/`mcp_servers`, the only fields updatable mid-session, replacing the whole value while the session is not running) of a session, with only the fields you pass, and print the session detail or the raw response with `--json` (`POST /v1/sessions/{sessionId}`, `sessions:write`) |
| `nouter-platform deployments list --agent <agent-id> --status active` | List the deployments, filtered by agent, status, dates and archived (`GET /v1/deployments`) |
| `nouter-platform deployments get <deployment-id>` | Show one deployment with its state, schedule, last run and next runs (`GET /v1/deployments/{deploymentId}`) |
| `nouter-platform deployments create -f <path\|->` | Create one from a YAML or JSON document; `-` reads it from stdin, and a `${VAR}` token comes from the environment (`POST /v1/deployments`) |
| `nouter-platform deployments update <deployment-id> -f <path\|->` | Update it with a partial document; `-` reads it from stdin (`POST /v1/deployments/{deploymentId}`) |
| `nouter-platform deployments pause <deployment-id>` | Pause it; autonomous triggers (scheduled and event runs) are suppressed, while manual runs remain allowed (`POST /v1/deployments/{deploymentId}/pause`) |
| `nouter-platform deployments unpause <deployment-id>` | Unpause it (`POST /v1/deployments/{deploymentId}/unpause`) |
| `nouter-platform deployments archive <deployment-id> --yes` | Archive it; it can't be undone and stays paused (`POST /v1/deployments/{deploymentId}/archive`) |
| `nouter-platform deployments run <deployment-id> -f <path\|->` | Run it now; `-f` sends the YAML or JSON document as the body (`initial_events`, `metadata`, `user_profile_id`), `-` reads it from stdin, and without it the deployment's own values are used; an active or paused one runs, an archived one does not (`POST /v1/deployments/{deploymentId}/run`) |
| `nouter-platform deployment-runs list --trigger event` | List the runs, filtered by deployment, agent, trigger and outcome (`GET /v1/deployment_runs`) |
| `nouter-platform deployment-runs get <run-id>` | Show one run with its trigger, session or error (`GET /v1/deployment_runs/{deploymentRunId}`) |
| `nouter-platform trigger-events send -f <path\|->` | Send an event that runs a deployment, from a YAML or JSON document with one object (`-` reads it from stdin) (`POST /v1/trigger_events`, `triggers:write`); the idempotency key goes in the body, and the CLI prints it on stderr |
| `nouter-platform trigger-events get <trigger-event-id>` | Show one trigger event with its status, attempts, run or session and error (`GET /v1/trigger_events/{triggerEventId}`, `triggers:write`) |
| `nouter-platform models list [--lifecycle <stage>]` | List the catalogue, with its lifecycle and data policy; `--lifecycle` takes `active`, `deprecated` or `retired`, repeated or comma-separated, and without it the server lists `active` and `deprecated` (`GET /v1/models`; workspace CLI session or workspace key with `models:read`/`messages:write`, or an organization-scoped API key; not `login --admin` or an Admin API key) |
| `nouter-platform models get <model-id>` | One model by id or alias, with its data policy; prints the `Knowledge cutoff` line from `_oma.catalogue.knowledge_cutoff`, or `-` when it is null or the server omits it; the response carries the canonical id (`GET /v1/models/{modelId}`) |
| `nouter-platform models enable <model-id>` | Enable one model for the organization (`POST /v1/oma/model_access/{model_id}`, `org_models:admin`, CLI elevation); idempotent; a retired model returns 409 `model_retired`. `--json` prints the raw response |
| `nouter-platform models disable <model-id> [--yes]` | Show the active agents and deployments using the model and ask before disabling it in a terminal; outside a terminal pass `--yes` (`GET /v1/oma/model_access/{model_id}`, `DELETE /v1/oma/model_access/{model_id}`, `org_models:admin`, CLI elevation); the default and the last enabled model return 409 |
| `nouter-platform models default <model-id>` | Make one model the organization default, enabling it if it was off, in one transaction; the previous default stops being the default (`POST /v1/oma/model_access/{model_id}` with `is_default: true`, `org_models:admin`, CLI elevation) |
| `nouter-platform files list [--scope-id <session-id>]` | List the workspace files, up to `--limit` results (default 30; `--limit 0` for every page); `--scope-id` reads one session's (`GET /v1/files`, needs `files:read`) |
| `nouter-platform files get <file-id>` | One file's metadata and whether it can be downloaded (`GET /v1/files/{fileId}`, needs `files:read`) |
| `nouter-platform files upload <path>` | Upload one file of less than 25 MiB (26,214,400 bytes); a file you upload can't be downloaded again (`POST /v1/files`, needs `files:write`) |
| `nouter-platform files download <file-id>` | Write one file to `-o` or `./<filename>`, in 0600, never overwriting without `--force` (`GET /v1/files/{fileId}/content`, needs `files:read`) |
| `nouter-platform files delete <file-id> --yes` | Delete one file for good (`DELETE /v1/files/{fileId}`, needs `files:admin`) |
| `nouter-platform messages create --model <model-id> --message <json> --max-tokens <n>` | Send messages and print the text; `--model` takes an id or an alias and the response keeps the string sent; a credential with `messages:write`: a workspace API key, an organization key with `--workspace-id`, a federation token, or a bearer by `--auth-token-stdin`; a CLI session fails locally (`POST /v1/messages`) |
| `nouter-platform messages count-tokens --model <model-id> --message <json>` | Count the tokens of a message without creating it, with the same credential and `messages:write` (`POST /v1/messages/count_tokens`) |
| `nouter-platform messages batches create --body <path\|->` | Create a Message Batch from a JSON `{"requests":[...]}` of up to 100,000 requests and 256 MiB, sent as a stream and never retried; needs `messages:write` and depends on the environment (`POST /v1/messages/batches`) |
| `nouter-platform messages batches list` | List the workspace's batches newest first, up to `--limit` results (default 30; `--limit 0` for every page), with `--before-id` (more recent) or `--after-id` (older) as the cursor (`GET /v1/messages/batches`) |
| `nouter-platform messages batches get <batch-id>` | Show one batch and poll it; another workspace's batch is a 404 (`GET /v1/messages/batches/{batchId}`) |
| `nouter-platform messages batches cancel <batch-id>` | Cancel a batch before it ends; idempotent while `canceling`, a 400 once `ended` (`POST /v1/messages/batches/{batchId}/cancel`) |
| `nouter-platform messages batches delete <batch-id> --yes` | Delete an `ended` batch for good; an in-progress one is a 400 and `--yes` is required (`DELETE /v1/messages/batches/{batchId}`) |
| `nouter-platform messages batches results <batch-id>` | Stream the JSONL one result per line; `-o` writes in 0600 and never overwrites without `--force` (`GET /v1/messages/batches/{batchId}/results`) |
| `nouter-platform usage --days 7 --group-by day,model` | Read the usage and the cost, one page at a time; `--bucket 1m\|1h\|1d`, `--order-by total_tokens\|output_tokens\|uncached_input_tokens\|requests\|time`, `--order asc\|desc`, and the contract's filters: `--api-key-id`, `--model`, `--actor-id`, `--actor-type`, `--environment-id`, `--deployment-id`, `--inference-geo`, `--speed`, `--context-window`, `--agent-id`, `--service-tier`, `--user-profile` and `--workspace-id` (`GET /v1/oma/usage`) |
| `nouter-platform usage cost --since 2026-11-01 --until 2026-11-30 --group-by model` | Read the organization's cost report up to `--limit` rows (default 30; `--limit 0` for every page; `--page-size` 1 to 1000, default 1000, sets the page; `--bucket 1m\|1h\|1d` sets `time_bucket_width`, `1h` by default, and the range floors to the bucket with an exclusive end, so the current hour is not in the report), in cents with six decimals; filters `--workspace-id`, `--model`, `--agent-id`, `--session-id`, `--actor-id`, `--actor-type`, `--user-profile`, `--service-tier`, `--token-type`, `--environment-id`, `--deployment-id`, `--inference-geo`, `--speed`, `--api-key-id` and `--cost-type` (`GET /v1/oma/cost`, `usage:read`) |
| `nouter-platform usage limits [--agent-id <agent-id>] [--workspace-id <workspace-id>]` | Read the effective usage limits of the organization, a workspace or an agent; a workspace credential, on servers with API 0.5.0 or newer an organization CLI session (`login --admin`), an Admin API key or an organization-scoped API key with `usage:read` (`GET /v1/oma/usage_limits`) |
| `nouter-platform usage limits set --org-month 200 --yes` | Set or clear the spend limits in dollars; a workspace CLI session with elevation, on servers with API 0.5.0 or newer an organization CLI session (`login --admin`) for the organization and agent levels, an Admin API key or an organization-scoped API key with `settings:admin`; a workspace key is not accepted; `--workspace-id <workspace-id>` is required to set workspace levels with an organization session (`POST /v1/oma/usage_limits`) |
| `nouter-platform usage rate-limits` | Read the request limits per minute and per day, including the `count_tokens_requests_per_minute` limit, the visible model groups with their three limiters and 24-hour peaks, the Files limit and one entry per API key; a workspace credential, an Admin API key or an organization-scoped API key with `usage:read` (`GET /v1/oma/rate_limits`) |
| `nouter-platform keys list [--created-by-user-id <id>]` | List the organization API keys with `CREDENTIAL` (`workspace`/`environment`), `KEY TYPE` (`user`/`service_account`/`legacy_workspace`, from the server's `key_type`; empty if an older server omits it) and `PRINCIPAL` (the name the API sends, with `(service account)` for a service account; `user <id>` or `service account <id>` without a name, `-` without a principal), without the key value; `LAST USED` is updated at most every 5 minutes; `--status`, `--workspace-id`, `--service-account-id`, `--created-by-user-id`, `--scope`, `--key-type` and `--principal-id` filter in the API query; `--scope all` lists in one paginated list the workspace keys the credential can see plus the organization keys, needs an organization-scoped API key (the `login` and `login --admin` sessions get 403) and rejects `--workspace-id`; `legacy_admin` is not accepted here (`GET /v1/oma/api_keys`) |
| `nouter-platform keys get <key-id>` | Show one API key by id without the key value: `ID`, `Name`, `Prefix`, `Credential`, `Key type`, `Principal` (`<name> (user <id>)` or `<name> (service account <id>)` when the API sends a name; `user <id>` or `service account <id>` without it), `Status`, `Scopes`, `Expires` and `Last used` (`-` when absent); `--json` prints the raw key with dates in RFC 3339 and the principal `name` (`GET /v1/oma/api_keys/{id}`, `keys:read`) |
| `nouter-platform keys create --name acme --preset backend` | Create a workspace key and print it once; organization-scoped keys are created in the Nouter console, and the CLI lists them with `keys list --scope organization` |
| `nouter-platform keys rotate <key-id> --grace-period-seconds 3600 --yes` | Rotate a key with a grace period and print the new one once |
| `nouter-platform keys revoke <key-id> --yes` | Revoke a key; warns when it is the key this process uses |
| `nouter-platform keys update <key-id> --status disabled` | Rename a key or enable/disable it; the scopes are not edited, they are rotated (`PATCH /v1/oma/api_keys/{id}`, `keys:write`, an elevated CLI session) |
| `nouter-platform feedback bug --title <title> --fields report.json --yes` | Open a bug issue in the feedback repository with the form the platform serves; the file carries every required field (`forms` names them), `--field id=value` repeats, `--fields <file>` takes JSON or YAML (`-` is stdin), `--title` and each missing field are asked in a terminal, without `--yes` it previews and confirms (without a terminal it names every missing required field and exits 64), and `--dry-run` prints the issue it would create without sending it |
| `nouter-platform feedback feature --title <title> --fields request.json --yes` | Request a feature the same way, with the required fields in the file; in a terminal it asks the missing fields and previews the text of each checkbox and the public repository, a similar open issue asks for `--confirm-duplicate`, and `--no-input` turns every question into exit 64 or 1 naming the flag |
| `nouter-platform feedback question --title <title> --fields question.json --yes` | Ask a question the same way, with the fields of the question form; `--dry-run`, the interactive preview and `--no-input` work as in the other two |
| `nouter-platform feedback forms [bug\|feature\|question]` | Print the fields of each feedback form: id, type, required, label, the dropdown options as `key: label` and the text of each checkbox; `--json` prints `{version, forms}` with the keys |
| `nouter-platform feedback show <n>` | Show one feedback issue with its state, labels, votes, body and replies (`--json` prints the raw object) |
| `nouter-platform feedback vote <n>` | Vote for one feedback issue; voting again is not an error and the command says it was already voted (`--json` prints the raw object) |
| `nouter-platform feedback comment <n> --body <text>` | Comment on one issue; `--body-file <path>` reads the text from a file (`-` is stdin) and, without either, it reads the pipe unless `--no-input` (`--json` prints the raw object) |
| `nouter-platform feedback list --json` | List the feedback issues you opened, voted for or commented on; `--cursor` reads the next page, which the command names on stderr |

`webhooks` needs an **Admin API key with `webhooks:admin`**; `login --admin` is not accepted. An Admin API key is
stored with `nouter-platform login --admin --api-key` in the profile `admin`, which it does not activate, so when the
active profile is a workspace key run the command with `--profile admin` (or `NOUTER_PLATFORM_PROFILE=admin`); without
it the CLI answers `403 organization_required` and names the flag. `--profile admin` wins over
`NOUTER_PLATFORM_API_KEY`.

`trigger-events send` takes the body of `POST /v1/trigger_events` as a YAML or JSON document with one object
(`-f -` reads it from stdin); the `idempotency_key` travels in the body, and the CLI generates a v4 UUID when neither
the document nor `--idempotency-key` has one, prints the key on stderr before the request, and never retries the
POST. A new event answers 202 and a repeated key with the same body answers 200, both printed the same way; the same
key with another body is 409 `idempotency_key_reused`. Follow the event with
`nouter-platform trigger-events get <trigger-event-id>` and the run with
`nouter-platform deployment-runs list --trigger event` or `nouter-platform deployment-runs get <run-id>`; a full queue
answers 429 `too_many_pending_events` with `Retry-After` in seconds. A send with `user_profile_id` or `session_id`
also needs `sessions:write`.

## Telemetry destinations

`telemetry-destinations` registers the OTLP/HTTP collectors of the organization's traces. `list`, `get` and
`workspaces list` need `telemetry:read`, with an organization key, the organization session of
`nouter-platform login --admin` (only owner or admin), a workspace CLI session of an owner, admin or developer, or a
federated token for a service account with the admin or developer role. `create`, `update` and `delete` need
`telemetry:admin`, with only the organization session of `login --admin` (only owner or admin; it elevates for
fifteen minutes) or a federated token for a service account with the admin role; an Admin API key or an
organization-scoped API key gets `403 telemetry_key_cannot_manage`. `test` needs `telemetry:admin` and also accepts
those two keys, besides the session and the federated token. A workspace CLI session gets `403 admin_required` and
its message points to `login --admin`. A session of `login --admin` minted before grant version 2 does not have the
two scopes until you sign in again. A
caller that cannot manage destinations still reads them: `header_names` is omitted and `endpoint_url` comes
sanitized (no userinfo or query, secrets redacted). The headers are write-only: `create` and `update` read them from
a JSON object in `--headers-file <path|->`, never inline, and neither the flag nor `get` ever prints their values,
only their names. `create` answers 201 and is not retried. `update` sends only the fields you pass; `headers` merges
into the stored headers by name (case-insensitively): a string sets or replaces one, `null` removes it and omitted
headers stay. `--clear-headers` reads the destination and sends `null` for each stored header name with `If-Match` of
its `ETag`; with no stored headers it sends nothing and says so, and if the credential cannot see the stored header
names it explains instead of sending anything. `headers: {}` without an origin change answers 400
`telemetry_header_invalid`, and changing the origin of `--endpoint-url` clears the stored headers first. When the
request sets at least one string, each stored header not resent counts as 4,096 bytes toward the 16,384-byte limit, so
changing one header of a destination with four or more others needs resending the others' values; a patch with only
`null` values does not apply that total. A header-only patch whose host changed while it ran answers 409
`telemetry_destination_conflict`; use `If-Match` with the `ETag` of `get`. `--clear-workspaces` covers every workspace
again (sends `type all`). The four writes (`create`, `update`, `delete`, `test`) elevate. `test` sends one real span,
and a destination that fails still exits 0 with `Test failed: <error>`; the test never changes the destination's
state or health, so a 3xx or an invalid address leaves it as it was (only real delivery disables it).

The workspace list of an `include` or `exclude` destination is read with `workspaces list` and changed with
`workspaces add` and `workspaces remove`; both writes need `telemetry:read` with a workspace CLI session (Workspace
Admin of that workspace), an elevated `login --admin` session or a federated token for a service account with the
admin role; an API key gets `403 telemetry_key_cannot_manage`, and neither is retried. A
destination whose workspaces type is `all` has no list and answers 400
`telemetry_workspace_scope_unsupported`; change its coverage with
`nouter-platform telemetry-destinations update <destination-id> --workspaces include` (or
`exclude`). `add` is idempotent, and `remove` doesn't ask for confirmation: a workspace that isn't on the list gives
404 `telemetry_destination_workspace_not_found`, so read the list before removing.

## Service accounts and their workspaces

A service account is a non-human identity of the organization with an organization role (`developer` or `admin`) and
a membership per workspace. `name` matches `^[a-z0-9-]+$` and is unique; `update` changes the name, the role or both
with only the flags you pass, and needs at least one of them:

```sh
nouter-platform service-accounts update <service-account-id> --name renamed
nouter-platform service-accounts update <service-account-id> --organization-role admin --json
nouter-platform service-accounts workspaces list <service-account-id>
nouter-platform service-accounts workspaces add <service-account-id> --workspace-id <workspace-id>
nouter-platform service-accounts workspaces remove <service-account-id> <workspace-id> --yes
```

The membership is `{ workspace_id, is_default }`: Nouter has no workspace role for a service account, so `add` has no
`--workspace-role` and there is no membership update. `list` does not paginate and returns the implicit Default first.
`add` is idempotent, and an archived workspace gives 409 `workspace_archived`. `remove` needs `--yes` because it
revokes the account's keys and tokens in that workspace; the removal is idempotent: a membership that is already gone
and the implicit Default both return 200 without changes, and an archived workspace gives 400 `workspace_archived`.

`update`, `workspaces add` and `workspaces remove` need the credential of a person with `service_accounts:admin` and
elevation. An organization session from `login --admin` (`npo_`) passes it when it is elevated; a workspace session
(`nps_`) gets 403 `organization_required`, so use `nouter-platform login --admin`; a service-account key or a federated
token gets 403 `admin_required`, so use a personal key with `service_accounts:admin` or an organization session with
elevation. A change that gives a workload organization admin access, such as `update --organization-role admin` on the
target of a live federation rule, gets 403 `console_required` and is made from the console.
The other direction, `workspaces service_accounts`, is not a command: the route does not exist yet.

## Federation

A federation issuer (`fdis_…`) is the OIDC provider a workload trusts, and a federation rule (`fdrl_…`) ties it to a
service account with a match, a workspace, scopes and a token lifetime. `update` changes only the flags you pass:
`--jwks-url` replaces the whole JWKS configuration, and the match and the target of a rule are replaced whole, so
`--subject-prefix`, `--audience` or `--claim` rebuild the match and it needs a prefix or a claim.

```sh
nouter-platform federation issuers update <issuer-id> --name github-actions
nouter-platform federation rules update <rule-id> --service-account <id> --subject-prefix repo:acme/ \
  --workspace <workspace-id>
nouter-platform federation rules workspaces list <rule-id>
nouter-platform federation rules workspaces add <rule-id> --workspace-id <workspace-id>
nouter-platform federation rules workspaces remove <rule-id> <workspace-id>
```

The membership is `{ workspace_id, is_default }`, and when the rule applies to all workspaces the server synthesizes
those of the target. `add` refuses a rule that applies to all and a target that isn't a member of the workspace;
`remove` isn't idempotent: a workspace that wasn't a member gives 404, and leaving the rule without one gives 400.

The editions and every write of the membership need a person's credential with `federation:admin` and elevation; an
organization session from `login --admin` (`npo_`) passes it when elevated, and a service-account key or a federated
token gets 403 `admin_required`. Editing an issuer or a rule that backs an admin target from a CLI session gets 403
`console_required` and is made from the console. `workspaces list` is a read: it doesn't elevate.

## Memory stores

A memory store keeps the memories of an agent or a project as UTF-8 files under `/`, and every write leaves a
version. The cycle is store, memory, version: create the store once, write its memories by path, and read the versions
to audit or to redact a historical one. `apply` can declare a store with `type: memory_store` (`kind` is accepted; it is
matched by `name` when adopted, with optional `description` and `metadata`); the memories are written with
`memory-stores memories`.

```sh
nouter-platform memory-stores create --name notes --description "Project notes"
nouter-platform memory-stores memories create memstore_123 --path /notes/todo.md --content-file ./todo.md
nouter-platform memory-stores memories list memstore_123 --path-prefix /notes/ --depth 1
nouter-platform memory-stores memories get memstore_123 mem_456 --content
nouter-platform memory-stores memory-versions redact memstore_123 memver_789 --yes
```

The content enters by `--content` or by `--content-file <path|->`, up to 102,400 UTF-8 bytes measured before the
request; `-` reads stdin and a repeated path is a 409. `--content` stays in the shell history and shows up in `ps`:
for sensitive content, use `--content-file -`. On the way out, `--content` prints the bytes through a pipe and
the sanitized text in a terminal, and it cannot be combined with `--json`. Store archives and deletes, memory deletes
and version redacts ask for `--yes` and cannot be undone; deleting a store makes it, its memories and its versions
unreachable through the API (the server does not purge them).
A store mounted on a session appears in `sessions resources list` by its `memory_store_id`.
[resources](references/resources.md#memory-stores) has the full flag and route tables.

## Dreams

A dream reads a memory store and the sessions you give it, reorganizes the store, and leaves the result in
place or in another store. The five routes are in beta: the SDK sends the `dreaming-2026-04-21` header for
you, and they need `memory:read` or `memory:write`. `dreams list` reads up to `--limit` results (default 30;
`--limit 0` reads every page) and hides the archived ones; `dreams create` answers 201 and needs
`--memory-store-id`, `--session-id` (1 to 100, without duplicates) and `--model`. `dreams archive` cannot be
undone, asks for `--yes` and, with a CLI session, asks to confirm it's you (elevation); `dreams cancel` stops
a pending or running dream and does not retry. Archiving or canceling a dream that is not terminal answers a
409. [resources](references/resources.md#dreams) has the full flag and route tables.

## Logging in from an agent

- An agent must not run `login --paste` or ask the user to paste the code in the chat. On a machine without a
  browser (SSH, Codespaces, a VM or a Linux box without a display), the agent can run `nouter-platform login`
  (or `nouter-platform login --device`): the CLI prints a URL, a short code and how long it lasts, and the agent
  shows them to the person and waits for the approval from any browser, never asking the person to paste a code or
  a URL. The device code is never shown. Because the login stays open until the person approves it and many tools
  show output only when a command ends, run `nouter-platform login` in the background or send its output to a file,
  read the URL and the code from that output, show them to the person, and then wait for the command to finish.
- The hosted `platform.nouter.ai` offers the device flow. If a server does not, an interactive terminal without
  `--json` falls back to `--paste`; with `--json` or without a TTY it exits 75 with `LOGIN_START_FAILED` and says to
  run `login --paste`. In CI
  (`CI` set to a value other than empty or `false`) on Linux without a display and without a TTY, `login` fails fast
  with exit 64 and says to use workload identity federation or an API key. The `code#state` is a credential: never
  ask for it, echo it or store it. The paste asks again with the same URL while the request is valid and explains
  what was pasted wrong — six digits, a URL or a code from another attempt — without repeating the value; an
  expired request exits 75, and without an interactive stdin it reads once and exits 64.
- An organization sign-in (`login --admin`) pastes too: on a remote host (SSH, Codespaces, a VM)
  `login --admin --paste` prints the URL and reads `<code>#<state>`. The elevation of an `npo_` uses the device flow
  like a workspace session: `elevate --device`, or a remote `elevate` without a flag, prints a URL and a pairing code
  and waits for the approval from any browser; `elevate --paste` remains. Without a flag, `login --admin` cuts
  with exit 64 before any request and offers `--browser` or `--paste`: run it on the local machine, add `--browser`
  when the editor forwards this machine's localhost ports, or add `--paste` to approve it from this terminal.
  `--device` is not available for `login --admin`; `elevate` accepts it for workspace and organization sessions.
- The same applies to `elevate`: on a remote machine the CLI prints the URL and the pairing code, the person approves
  it in their own browser, and the agent never asks for the code or pastes it on their behalf. A command that asks
  for elevation on a remote machine or without a terminal offers the elevation itself, shows the URL and the code,
  and continues when the person approves it.

## Reading map

| If you are going to… | Read |
| --- | --- |
| get the first key, rotate it, or use service accounts and federation | [auth](references/auth.md) |
| write an agent, environment, vault or memory store as a file and apply it | [resources](references/resources.md) |
| keep a memory store with its memories and versions, and read them | [resources](references/resources.md#memory-stores) |
| publish a skill from its directory, with its versions and its limits, and use it from an agent | [skills](references/skills.md) |
| take an agent declared on a site to a tested session with per-session credentials | [end to end](references/end-to-end.md) |
| open a session, send an event and read the stream | [sessions](references/sessions.md) |
| call `/v1/messages` or point Claude Code at Nouter | [messages](references/messages.md) |
| read the models, the usage and the cost | [models and usage](references/models-usage.md) |
| manage the organization webhook endpoints, their deliveries and the signing secret | [webhooks](references/webhooks.md) |
| create or change a deployment, fire it, or read its runs | [deployments](references/deployments.md) |
| read, upload, download or delete a workspace file | [files](references/files.md) |
| tell one error from another and find the `request_id` | [errors](references/errors.md) |
| see what is not in this guide yet, and who owns it | [pending](references/pending.md) |

## Common pitfalls

- The server validates resource limits; the CLI only checks the shape. `--metadata` holds at most 16 pairs, keys of
  1 to 64 characters and values up to 512 characters (the 16-pair cap is the server refinement of the contract);
  `--title` takes up to 500 characters on `sessions create` and 1 to 500 on `sessions update`; environment `--name`
  takes 1 to 256; the `--name` of memory stores and user profiles and the `--display-name` of vaults and credentials
  take 1 to 255.
- The key never goes in the agent file, in `argv` or in a resource file. `login --api-key` reads it from stdin.
  For one run without saving it, pipe it to `--api-key-stdin` (or a bearer token to `--auth-token-stdin`; a CLI
  session `nps_` or `npo_` goes as a bearer token from either flag): it wins over every other credential, and the
  command can no longer read its own input from stdin (`--body -`, `-f -` and `login --api-key` exit 64).
- A session stream does not end by itself, and the first resumable event is never the answer.
- `cost_micros` is a string and it can be `null`; do not compare it as a number.
- A `POST` through `client.platform` is not retried. Decisions are not idempotent; run them again only on purpose.
- A `429` carries `Retry-After`; wait that long instead of retrying in a loop.
- To read one field, use `--transform <path> -r` (`agents list --transform id -r`) instead of piping `--json`
  through another tool; `--format jsonl` prints one line per item. An item of a list or an event of a stream without a
  match prints in full, like `ant`, and the command exits 0. A single resource whose path matches nothing exits 1 with
  nothing on stdout. `--transform` only works on commands with `--json`. `profile list`, `organization users list`,
  `organization invites list` and `feedback list` print an object, so there the path runs on the whole object
  (`--transform 'data.#.email'`), not per item.
- Global flags work on every command: `--base-url <url>` picks the API host for the run, and `--workspace-id
  <wrkspc_...>` picks the workspace of `messages create`, `messages count-tokens` and `messages batches` as
  `anthropic-workspace-id`
  (`--workspace-id` > `NOUTER_PLATFORM_WORKSPACE_ID` > the profile's `workspaceId`, which is not applied when
  `NOUTER_PLATFORM_API_KEY` wins; the variable also feeds the federation exchange). A command with its own
  `--workspace-id` keeps it (in `service-accounts list` it filters the list and doesn't choose the workspace);
  any other command with the global exits 64.
- `--format-error auto|json|jsonl|pretty|yaml` and `--transform-error <path>` format the error envelope on stderr in
  any command, with or without `--json`; `--format-error` wins over `--json` and `--format` for errors. `pretty` is
  the same view for people as `auto`, and with `--transform` or `-r` both turn into `json`. `--transform-error` runs
  on the envelope (`error.message`): a path without a match prints the whole envelope with the same exit code, an
  invalid path exits 64, and `-r` prints a selected string without quotes, sanitized to one line. `raw`, `explore`
  and unknown values exit 64 naming the flag and listing the valid formats.
- `--color` and `--no-color` are accepted in any position and have no effect: the output has no color. The last one
  wins, and `NO_COLOR` and `FORCE_COLOR` are not read.
- `--debug` prints each HTTP request and response to stderr (`Request Content:` and `Response Content:`) without
  changing stdout or the exit code. Credentials, tokens and secrets in headers, query and bodies come out as
  `<REDACTED>`, but message content does not: read the log before pasting it anywhere. Control bytes, bidi controls,
  invisible characters, U+2028/U+2029, variation selectors and tags come out escaped as `\uXXXX`.
- The `organization` commands take an organization credential: `login --admin` or an Admin API key. The writes
  elevate and don't retry. `invites create` (repeat `--email` up to 50 with the same role for one atomic batch) and
  `invites resend` print the link, which carries the token: treat it as a credential; the bare token only comes out
  with `--json`. Their notes (no link or unsent email) go to stderr, so stdout carries only the result.
- `messages batches` depends on the environment: enabled in staging and off in prod, where the routes answer 404 and
  the 404 of `create` and `list` adds `Message Batches may be disabled in this environment.`. A batch takes from 1 to
  100,000 requests, at most 256 MiB, expires 24 hours after creation, bills at half the list price and keeps its
  results for 29 days. `create` sends the body as a stream and never retries; `results` streams JSONL and never
  follows the `results_url` of the batch.
- `sessions` reads agent sessions, not the login sessions of `auth sessions`, and it needs a **workspace** credential:
  an organization key gets a 403 `workspace_required`.
- `files upload` takes one regular file (a FIFO or a device is refused) of less than 25 MiB (26,214,400 bytes),
  with a `--mime-type` as `type/subtype`; without the flag, common extensions are inferred and anything else goes
  as `application/octet-stream`. What you upload stays `downloadable: false`: `files download` refuses it before
  the content, and
  only files a tool created can be downloaded. `files delete` needs `--yes` and, with a CLI login, elevation, like
  `sessions archive`.
- `sessions outputs get` writes at 0600 and does not overwrite without `--force`; in a terminal `--stdout` only prints
  text (a binary goes with `-o` or a redirect), and the filename is a name, not a path.
- `sessions resources update` reads the GitHub token from stdin, never from `argv`; the prompt goes to `stderr` and the
  token is never printed.
- `sessions resources delete` asks for `--yes`, needs `sessions:admin`, and a CLI session asks to confirm it's you.
- `sessions send` takes the text from one place: the positional, `-f <path|->` (`-` reads stdin) or stdin. A message
  that starts with `-` goes after `--`, or through `-f` or stdin. It also sends any contract event with
  `--event '<json>'` (repeatable) or
  `--events-file <path>` (a JSON array or an object with `events`), including `user.tool_confirmation` to approve or
  deny a tool call; `-f` is always the message, even when its text is JSON. An unknown type, invalid JSON or empty
  value exits 64 before the request, events can't be mixed with a positional or `-f` message and don't read stdin,
  and the server validates the shape and rules of each event.
- `sessions stream` seeds the last turn first: from the newest `user.message` (inclusive), or the whole history if
  there is none. A stop in that seed ends the command; without one it stays listening, so pass it a session that is
  waiting for an answer. The stop is `Idle (<reason>).` or `Session terminated.` on stderr, and Ctrl-C exits 130.
- `sessions stream --event-delta agent.message` (or `agent.thinking`, repeatable or comma-separated) sends
  `event_deltas[]`; with `--json` each `event_start` and `event_delta` frame prints as its own NDJSON line as it
  arrives, without an `id` of its own, and in text the delta text streams to stdout as it arrives, sanitized; the full
  `agent.message` still arrives. The same flag works on `sessions threads stream`.
- `sessions archive` asks for `--yes`, can't be undone, and a CLI session asks to confirm it's you; a `running`
  session gives 409 `session_running`, so wait until it is idle. `sessions delete` gives the same 409 on a
  `running` session.
- `sessions connect` prints the whole history at open and stays read-only in `terminated`, `deleted` or archived.
  Detaching (`:quit`, Ctrl-C, Ctrl-D) exits 0 with `Detached.` and the session keeps running; connecting again loads
  its history from the start.
- `sessions delete` is a hard delete that cascades to the events, threads, resources, initial events and memory-store
  links. An archived session can be deleted and a second delete gives 404; a network failure does not prove that it
  did not happen, so run `sessions list` before retrying.
- A regression suite that opens sessions with a person's CLI session cannot delete them without elevation: run the
  suite with a service account that has `sessions:admin` (the `backend` preset includes it), which deletes without
  elevation, or elevate once with `nouter-platform elevate` before deleting.
- `sessions threads stream` does not replay earlier events, unlike `sessions stream`: it only prints what happens
  from the moment it opens, so read `sessions threads events` for the history.
- `sessions threads archive` leaves the thread in `terminated`; it is not a hard delete, and the session keeps its
  record of the thread.
- `sessions update --clear-budget` is one-way: a session without a budget cannot get one back, so it asks for `--yes`
  and the failure of the request does not prove that the change was not applied. Run `sessions get` before retrying.
- `sessions update --vault-id` works in Nouter even though the vendored SDK documentation marks vault ids on
  `sessions.update` as unsupported; the route reads `vault_ids` from the body.
- `workspaces` (`GET /v1/oma/workspaces`) reads with `org_workspaces:read` and archives or sets limits with
  `org_workspaces:admin`. A workspace session gets a 403 `organization_required`, and so does a workspace key; use
  the organization session of `nouter-platform login --admin` or an **Admin API key** of the organization.
  `workspaces rate-limits set` is not accepted by the organization session: it takes an **Admin API key** or an
  organization-scoped API key with `org_workspaces:admin`.
- `workspaces create` creates one with `--name`, `--display-color`, `--allowed-inference-geos`,
  `--default-inference-geo`, `--message-logs-retention-days` and repeatable
  `--tag key=value` flags; it sends only the fields passed and is the only workspaces write that does not go through
  the elevation. `workspaces update` changes the same fields and adds `--clear-message-logs-retention`
  and `--clear-tags`, which send `null` and `{}` so the workspace inherits again and
  loses its tags; a clear and its value flag are mutually exclusive. The Default only accepts the color and the tags:
  the rest answers 409 `default_workspace_immutable`, and the residency and the retention can answer 409
  `workspace_residency_conflict` and `workspace_retention_conflict`. `unrestricted` goes alone in
  `--allowed-inference-geos`, and `workspace_geo` is not a flag: the contract only accepts `us` and it is immutable.
  An organization session (`login --admin`) cannot send the residency or the retention: it gets 403
  `organization_session_field_not_allowed`, and the CLI says to use an Admin API key (`login --admin --api-key`) or
  the console. The SDK exposes the two calls as `client.platform.workspaces.create` and `update`.
- `workspaces members` administers the membership of one workspace: `list` and `get` read, `add` and `update`
  set the role, and `remove` takes the person out. The five routes need an organization credential with the
  workspace role check: the session of `nouter-platform login --admin`, saved in the `admin` profile without
  activating it, so run the command with `--profile admin` or `NOUTER_PLATFORM_PROFILE=admin`, or an **Admin
  API key** with `org_workspaces:read` to read and `org_workspaces:admin` to write; the console works too.
  `--profile admin` wins over `NOUTER_PLATFORM_API_KEY`: drop the profile to use the key. The four assignable
  roles are `workspace_admin`, `workspace_developer`, `workspace_restricted_developer` and
  `workspace_user`; the CLI does not write `workspace_billing`. `workspace_restricted_developer` has the same API
  scopes as `workspace_developer`; its limits are only in the console interface. `add`, `update` and `remove`
  go through the CLI elevation, which for the session asks
  to confirm it's you for fifteen minutes, while `list` and `get` do not elevate; `remove` revokes the
  person's API keys and CLI sessions, so it needs `--yes`. The CLI does not write `expires_at`: `add` without
  the flag inherits the actor's expiry, and there is no flag to renew or clear one, so an expired member is
  removed with `remove` and added again with `add`. The list reads up to `--limit` results (default 30;
  `--limit 0` reads every page) and prints `expires_at` and `expired` when the server sends them.
- `models list` reads with a workspace CLI session (its role has `models:read` or `messages:write`), a workspace key
  with one of those scopes (the `backend` preset does not include them) or an organization-scoped API key of an
  owner/admin. The organization session (`login --admin`) is not accepted on `/v1/models` and an Admin API key has no
  `models:read`.
- `messages create`, `messages count-tokens` and the six `messages batches` commands need a credential with
  `messages:write`; a CLI session of `login`
  (`nps_`/`npo_`) fails in the CLI before the request, and the `backend` and `ci` presets do not include that scope.
  A workspace key uses its workspace; an organization inference key with `messages:write` picks it with
  `--workspace-id wrkspc_123` (`anthropic-workspace-id`), or with `NOUTER_PLATFORM_WORKSPACE_ID` / the profile's
  `workspaceId` (not applied when `NOUTER_PLATFORM_API_KEY` wins); without a workspace the server answers 400. A
  federation token (`NOUTER_PLATFORM_FEDERATION_*`) is sent as `Authorization: Bearer`; its workspace comes from the
  exchange and the header, if sent, must match or the server answers 404. An API key or token piped with
  `--auth-token-stdin` also goes as Bearer. `--max-tokens 0` pre-warms the prompt cache without generating a
  response: the answer has `content: []`, `stop_reason: "max_tokens"` and the `usage`; put `cache_control` on the
  last block shared with the follow-up request (the `system` array or the tools, not the placeholder message) and
  keep the same thinking and `output_config.effort` as the follow-up. A pre-warm bills the cache write when the
  prefix is not cached, and the cache TTL keeps running. `stream: true`, extended thinking, structured outputs,
  `tool_choice` `tool`/`any` and batches reject it with `invalid_request_error`; `count-tokens` has no
  `--max-tokens`.
- The two `messages` commands take the core flags plus `--body`: the fields without a flag (`temperature`, `top_p`,
  `top_k`, `inference_geo`…) travel in the `--body` JSON. `messages create` also takes `--tool`, `--tool-choice`,
  `--thinking`, `--output-config`, `--cache-control`, `--stop-sequence`, `--metadata` and `--diagnostics` (JSON
  objects; `--diagnostics` takes `previous_message_id`, `{"previous_message_id":null}` in the first turn, or `null`
  to turn them off) and `--stream`; the flags win over `--body`.
- `messages batches create` takes its body only from `--body <path|->`, a JSON `{"requests":[...]}`; `list` takes
  `--limit`, `--before-id` and `--after-id`; `delete` needs `--yes`; and `results` takes `-o <path>` and `--force`,
  not `--json`, `--format`, `--transform` or `-r` together with `-o`, and streams one result per line with them.
- `privacy export-requests get` reads with an **Admin API key** or an organization-scoped API key with `privacy:read`
  (or `privacy:write`), which an owner or an admin creates; `login --admin` is not accepted. A CLI session or a
  workspace key gets a 403 `organization_required`, and the route also asks for `--workspace`.
- `keys update` changes the name or the status, not the scopes: those are rotated. `--status` takes `active` or
  `disabled`; the Claude reference also lists `archived` and `inactive`, which this API does not have. A CLI session
  asks to confirm it's you, and disabling the key this process uses leaves the CLI without a credential.
- `service-accounts get`, `federation issuers get` and `federation rules get` read routes of the organization: an
  Admin API key or an organization key with `service_accounts:read` / `federation:read` reaches them; a CLI session or
  a workspace key gets a 403 `organization_required`.
- `environments archive` asks for `--yes`, can't be undone, and a CLI session asks to confirm it's you; the route needs
  `environments:admin`, which a `developer` does not have.
- `environments delete` is a hard delete, unlike `environments archive`: it removes the environment and asks for
  `--yes` and an elevated session. Prefer archiving unless the record itself has to go; the reference does not say
  what happens to the sessions or the work of that environment.
- `user-profiles create` is get-or-create by `--external-id`: an existing `external_id` comes back unchanged, the server
  answers 200 in both cases and the output says `Saved`. It does not update the name: if the returned name differs from
  `--name`, a warning on stderr points to `user-profiles update`. A repeated `--external-id` does not create a second
  profile, and without it every create makes a new one.
- `user-profiles delete` does not delete on the spot: it archives the profile and enqueues an erasure, so the output
  names the erasure request and says it runs asynchronously. Once requested, `get`, `update` and `action-urls create`
  give 404 `user_profile_not_found`.
- Without the legacy beta the profile comes back in the current form: `external_user_details` and `enforcement_status`
  instead of `external_id` and `trust_grants`. `user-profiles get` still prints the legacy form if a server sends it.
- `user-profiles create-enrollment-url` and `user-profiles action-urls create` print a bearer URL: it is a one-use
  credential, give it only to the person the profile represents, and never put it in a log or an issue. A 404
  `user_profile_enrollment_unavailable` means enrollment is not enabled on the platform; a missing profile is also a
  404, and the message says which one it is.
- `environments create` and `environments update` are the imperative path for one environment; `apply` is the
  declarative path for a repository of documents, reconciled by lockfile path. Environment names are not unique in
  Nouter: two creates with the same name coexist, and `apply` updates the resource its lockfile tracks; `--adopt`
  matches an untracked file by name against an existing untracked environment.
- `environments update --config` replaces the whole config, and `--config null` resets it to `cloud` in Nouter (it does
  not keep the stored one); omit `--config` to keep it. `--clear-description`, `--clear-scope` and `--remove-metadata`
  send `null`, while `--metadata` merges key by key over the `metadata` of `--body` and `--metadata k=` stores an empty
  string instead of deleting the key.
- The two environment writes don't retry and carry no `Idempotency-Key`: a create that failed without an HTTP status
  may have created the environment, so read it with `environments get` before retrying. Server errors are shown as they
  come (`describeApiFailure`), with no translation.
- `vaults credentials create` and `vaults credentials update` take the `auth` object from a file or from stdin with
  `--auth -`; an inline JSON value is rejected before any request and the message never repeats it. Reading errors do
  not name the path either: the path could be the token itself.
- The seven POSTs (three of a vault and four of a credential) and the two DELETEs (vault and credential) don't retry and
  carry no `Idempotency-Key`: a create that
  failed without an HTTP status may have created the vault or the credential, so read it with `vaults get` or
  `vaults credentials get` before retrying.
- An ephemeral vault is deleted by archiving its session, not with `vaults delete`; see
  [end to end](references/end-to-end.md#3-the-per-session-credential-in-a-vault).
- Archiving a vault cascades to all its credentials and purges their secrets; deleting it does too. A credential
  keeps working only while its vault exists.
- `cap_cli` is an extension of Nouter: the reference API does not have that credential type. It is accepted by
  `vaults credentials create` and `vaults credentials update`, but `vaults credentials mcp-oauth-validate` rejects it
  with 400 because it is not an MCP credential.
- The session cost is in cents (`"4"` is `US$0.04`) and the usage cost is in micro-USD (`"3402110"` is `US$3.40211`).
  Do not mix the two units, and do not convert one into the other.
- `usage cost` reads the org report of `GET /v1/oma/cost` in cents with six decimals: `"41280.000000"` is `US$412.80`,
  not micro-USD, and `client.platform.cost.list` returns the same string. `requests` is `null` on the charge rows
  (`session_usage` and `web_search`) and on every row with `group_by[]=cost_type` or `token_type`; the table prints
  `-` and the footer adds only the numbers it has. Grouping or filtering by an actor needs `members:read` and answers
  `403 scope_insufficient` without it; use an Admin API key or organization-scoped API key with `members:read` (the
  `login --admin` session is not accepted and a workspace CLI session lacks the scope). `api_key_id` never asks for that
  scope. `--context-window` (`0-200k` or
  `200k-1M`) filters by the request context tier and excludes runtime and search charges, which have no tier. The
  range floors to `--bucket` (`1h` by default; `1m` allows at most 24 hours) and the end is exclusive, so the current
  hour is not in the report; without flags it reads the last 7 full UTC days (today excluded), and `data_refreshed_at`
  is `null` when there are no rows. For spend from the current hour use `usage --group-by model`, which reads the
  ledger up to now.
- A skill is published from its directory and followed by lockfile path. On create, `apply` matches the frontmatter
  `name` against the `display_name` of custom skills; a console `display_name` that differs from `name` makes it
  create a second skill unless you adopt it with `--adopt`; see [skills](references/skills.md).
- `skills create` takes a directory with `SKILL.md` at its root or a `.zip`, and `skills versions create` uploads a
  complete version, not a delta; the `name` of the `SKILL.md` does not change between versions. Every upload must be
  less than 25 MiB, and `skills versions download` writes the zip in 0600 and refuses to overwrite without `--force`.
  `skills create` reads every page of the `custom` skills first: the upload stops with `SKILL_NAME_CONFLICT` when the
  display name repeats, and the message names the skill to add a version to; `--allow-duplicate-name` skips the
  check.
- `skills delete` deletes the skill and every version, can't be undone and asks for `--yes`. An agent that references
  it keeps the reference and its session runs without that skill, without an error; it needs `skills:admin` and a CLI
  session asks to confirm it's you.
- `skills versions delete` deletes one version by its `skver_…` id, can't be undone and asks for `--yes`; `latest` is
  rejected before the request. Deleting the only version of a skill gives 400: upload a new version or delete the
  skill. It needs `skills:admin`, and a CLI session asks to confirm it's you.
- The skills routes use the stable form: version ids are `skver_…`, `skills versions get <skill-id> latest` travels to
  the route in one request and no call sends a beta header.
- Skills are workspace-scoped: the reads need `skills:read`; `skills delete` and `skills versions delete` need
  `skills:admin`, which only an `owner` or `admin` login or a key with that scope has.
- `apply` covers the six kinds: agents, environments, skills, vaults, memory stores and deployments. The five
  resource documents (all except a skill directory) accept `apiVersion: platform.nouter.ai/v1` (a document without
  it is read as `v1`, and another version fails before any write); a `skill` directory does not carry `apiVersion`.
  A vault document takes `name` and optional `metadata`; credentials are created with `vaults credentials`, not in
  the document, and the plan and errors never print their values. The memories of a store are files under `/`; their
  content goes by `--content-file` when it is long, and it is measured in UTF-8 bytes against 102,400 before the
  request, so the limit is not the character count. A skill package over 30 MiB (31,457,280 bytes) uncompressed is
  rejected locally before any request, as in `skills create`; `--dry-run` only warns. `-f -` is not accepted by
  `apply`: it exits 64 and asks for a file instead.
- Text values of the five non-skill `apply` documents starting with `@` read a local file: `@path` sends text when it
  is UTF-8 without NUL and base64 otherwise, `@file://` forces text, `@data://` forces base64, and `\@` keeps a
  literal `@`. Paths resolve from the real directory of the document inside its project tree (the worktree root, or
  the document directory outside a repo); `..` out, an absolute path outside and a symlink that escapes are rejected
  before reading, and only regular files are read. Limits are 1 MiB per file and 4 MiB per run, counted before
  base64; errors name the document and field without printing content, warnings and plan details redact expanded
  values (values shorter than 4 characters are not matched by value), and `--dry-run` prints no content values (the
  resource `name` is its identity and is shown as usual). See
  [file references](references/resources.md#file-references).
- `-f -` reads the document or message from stdin in `sessions send`, `deployments create`, `update` and `run` and
  `trigger-events send`; a terminal or `--api-key-stdin`/`--auth-token-stdin` in the same run exits 64 before
  reading. The five document commands cap the input at 32 MiB and exit 1 past it; `sessions send` sends the message
  as it is, without a local cap. The five document commands read YAML, which accepts JSON, with the same rules as a
  file.
- `memory-stores memories get --content` is exclusive with `--json`; a `null` content (an empty memory or a redacted
  version) prints nothing and exits 0. `memory-stores memory-versions redact` is irreversible, asks for `--yes` and a
  live head is a 409 `memory_version_live_head`; it runs the elevation step-up when the server asks for it.
- Deleting a memory store makes it, its memories and its versions unreachable through the API (the server does not
  purge them); archiving it does not remove anything. A store mounted on a session shows up in `sessions resources list`
  by its `memory_store_id`; `sessions resources add` only mounts files for now.

The rest of the contract —dreams, tunnels, trigger events, tenants, billing, audit events, the creation
and download of person data exports, IP allowlists, model cards and the admin settings— is
outside this guide. The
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

The CLI opens the same issues: `nouter-platform feedback bug --title "<title>"` (also `feature` and
`question`) reads the form from the platform and takes `--field id=value` or `--fields <file>`
(`-` reads stdin). `nouter-platform feedback forms` prints the fields, the keys of the dropdowns and
the text of each checkbox; a dropdown takes the short key or the exact label, and the platform always
receives the key (in a terminal a dropdown also takes the option number). `feedback <kind> --help`
points to `feedback forms <kind>`.
Without `--title` it asks for one when both stdin and stdout are a terminal, and without `--yes` it
asks each field that did not come by flag, with a confirmation per checkbox; `--yes` only skips the
final confirmation. The preview prints the text of each confirmed checkbox and warns that the issue
is public in `Nouter-ai/feedback`, and it first asks the platform for a `dryRun` to show the real
labels and body, keeping the local preview if that call fails. Without a terminal the error names
every missing required field together, the single case keeps `Missing required field: a.`, and it
exits 64; `--dry-run` prints the issue it would create without sending it.
`--customer <organization>` in any of the three records which customer a partner asks for; it is
private and never shown in the public issue, and the CLI says so once before sending. Without it the
notice names the organization of the login when the platform returns one.
`nouter-platform feedback list` shows the issues of the person,
`nouter-platform feedback show <n>` reads one, `nouter-platform feedback vote <n>` votes and
`nouter-platform feedback comment <n> --body "<text>"` comments (`--body-file -` or the pipe read the
text from stdin). With `--json`, `show`, `list`, `vote` and `comment` print the raw object and an
error leaves stdout empty and writes `{error:{...}}` to stderr; `--no-input` never asks and names the
missing flag. The command is on by default; `NOUTER_PLATFORM_FEEDBACK=0` turns it off and it leaves
the help.

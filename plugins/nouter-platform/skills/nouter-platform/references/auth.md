# Authentication, keys and federation

Every call to the platform carries one credential: an API key (`np_…`), a federated token (`oma_oat_…`) or a CLI
session. The key is minted once and lives in the environment, never in `argv` and never in a file in the repo. The
console is used for the first key and to revoke; the rest is the CLI or the SDK.

`baseURL` is required and the SDK has no default host, so set `NOUTER_PLATFORM_BASE_URL` (for example
`https://platform.nouter.ai`) in the same process. `NOUTER_PLATFORM_API_KEY` is the CLI's variable; the SDK never reads
it, it receives the key through `apiKey` when the backend builds the client.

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
| `ci` | `agents:write`, `agents:override`, `environments:write`, `skills:write`, `sessions:write`, `models:read` | CI: agents, environments and evals |

A scope is `<resource>:<level>`. `admin` includes `write` and `write` includes `read`. A scope list is never empty and
never has duplicates, and `admin` is the irreversible level: archiving an agent or an environment, and the settings,
ask for it. Two rules matter when a backend mints keys:

- Scopes are not edited. To change them, rotate the key or create another one.
- A key never mints something more powerful than the caller: the target scopes must be inside the caller's effective
  scopes, and a key with an `agent_id` or an `expires_at` cannot mint one without it.

`agents:override` is implied by `agents:admin`, not by `agents:write`; it lets a session redefine the agent.

## Install the CLI and log in

The CLI reads `NOUTER_PLATFORM_API_KEY` when it is in the process; otherwise it uses the key stored by `login` in
`~/.config/nouter-platform/config.json`. `NOUTER_PLATFORM_BASE_URL` sets the API host for both.

```sh
npm i -g @nouter/platform-cli
printf '%s' "$NOUTER_PLATFORM_API_KEY" | nouter-platform login --api-key
nouter-platform login --browser
nouter-platform whoami
nouter-platform auth status
nouter-platform logout
```

`login --api-key` is the non-interactive path for CI and for terminals without a browser. `login --browser` opens the
console at `/cli/login` and waits for the approval on a loopback server; until the console ships that page, use
`--api-key`. `whoami` shows the organization, the role and the scopes. `auth status` says which credential the CLI would
use (`API key (NOUTER_PLATFORM_API_KEY)`, `federation (rule …)`, `login token` or `none`) without exchanging anything
and without printing it. `logout` only removes the local credential; revoke the key in the console.

The CLI refuses to send a stored key whose URL differs from `NOUTER_PLATFORM_BASE_URL`; run `login` again against that
URL. A key from the variable is accepted with any URL.

## Create, rotate and revoke a key

From the SDK, the `client.platform.apiKeys` resource wraps the `/v1/oma/api_keys` routes. The `key` travels only in the
create and rotate responses. The credential that calls `create` or `rotate` needs `keys:write` (and `keys:admin` for a
key of someone else); neither the `backend` nor the `ci` preset carries it, so these calls run with the console session
or with a key minted with `keys:write`.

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

`DELETE /v1/oma/api_keys/{id}` revokes a key (`client.platform.apiKeys.revoke`). Give the `id`, not the value. A key of
a service account or a federated token gets `403` `admin_required` on the writes of service accounts and federation: an
inhuman identity does not mint another, so those writes need a person's credential.

## Service accounts

A **service account** (`svac_…`) is a non-human identity of the organization: no email, password or console login, with
an organization role (`developer` or `admin`) and a membership per workspace. Writes need a person's credential; reads
accept any credential with the `read` scope.

```sh
nouter-platform service-accounts list --json
nouter-platform service-accounts create --name ci-runner --organization-role developer
nouter-platform service-accounts archive <service-account-id>
```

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
nouter-platform federation issuers create --name github-actions --provider github --issuer-url https://token.actions.githubusercontent.com
nouter-platform federation issuers archive <issuer-id>
nouter-platform federation rules list --issuer <issuer-id>
nouter-platform federation rules create --name acme-ci --issuer <issuer-id> --service-account <service-account-id> --subject-prefix 'repo:acme/platform:ref:refs/heads/main' --audience platform.nouter.ai --workspace <workspace-id> --scopes sessions:write,agents:read
nouter-platform federation rules archive <rule-id>
nouter-platform federation token --json
```

A workload is configured with environment variables. `NOUTER_PLATFORM_FEDERATION_RULE_ID` turns federation on; with it
set, `NOUTER_PLATFORM_ORGANIZATION_ID` and `NOUTER_PLATFORM_IDENTITY_TOKEN` or `NOUTER_PLATFORM_IDENTITY_TOKEN_FILE` are
required, and `NOUTER_PLATFORM_SERVICE_ACCOUNT_ID` and `NOUTER_PLATFORM_WORKSPACE_ID` are optional (they are needed
when the rule covers more than one workspace). The CLI exchanges the JWT, caches the token until `expires_in - 30`
seconds and sends it as `Authorization: Bearer`; `federation token` always exchanges, even when
`NOUTER_PLATFORM_API_KEY` is set.

The precedence is `NOUTER_PLATFORM_API_KEY`, then federation, then the key stored by `login`; `auth status` shows which
would win. The token is the smaller of the rule's lifetime and twice the JWT's remaining life, never under 60 seconds,
capped by the issuer and by `FEDERATION_TOKEN_MAX_TTL_SECONDS`. A denial is always the same `401 authentication_error`
with `Authentication failed`; the reason stays in the federation auth history, never in the response.

## API routes

All of these are in `api/openapi.yaml`; the scope is the one the route asks for.

| Method | Path | Scope |
| --- | --- | --- |
| `GET` | `/v1/oma/api_keys` | `keys:read` |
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
| `POST` | `/v1/oma/federation_issuers/{id}/archive` | `federation:admin` |
| `GET` | `/v1/oma/federation_rules` | `federation:read` |
| `POST` | `/v1/oma/federation_rules` | `federation:admin` |
| `GET` | `/v1/oma/federation_rules/{id}` | `federation:read` |
| `POST` | `/v1/oma/federation_rules/{id}/archive` | `federation:admin` |
| `POST` | `/v1/oauth/token` | public: the signed assertion is the credential |

## Pitfalls

- The key never goes in `argv`, in an agent file or in a resource file. `login --api-key` reads it from stdin.
- A `ci` key cannot edit an agent with `_oma.retention`; that manifest needs `agents:admin`, from an `admin` or `owner`.
- The federated token goes as `Authorization: Bearer oma_oat_…`, never as `x-api-key`.
- A stored key is only sent to the URL it was minted for; a different `NOUTER_PLATFORM_BASE_URL` needs a new `login`.

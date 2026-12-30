# Organization webhooks

The CLI manages the webhook endpoints of the organization: create, read, update, delete, read the delivery attempts
and rotate the signing secret. The endpoints receive the events the organization emits, and the console and the CLI
are two clients of the same API.

## The credential

Every route is an organization route and needs an **Admin API key with `webhooks:admin`**, the reads included. A
cookie or an organization-scoped API key can also reach it, but the CLI's documented credential for this family is the
Admin API key. A CLI workspace session (`nps_`) and the organization session (`login --admin`, `npo_`) get `403
organization_required` or `organization_session_route_not_allowed`; `login --admin` is not accepted here, and
`login --admin --api-key` stores the Admin API key in the profile `admin`, which it does not activate: when the active
profile is a workspace key, run the command with `--profile admin` or `NOUTER_PLATFORM_PROFILE=admin`; without it the
CLI answers `403 organization_required` and names the flag, and `--profile admin` wins over
`NOUTER_PLATFORM_API_KEY`. An Admin API key without the scope gets `403 admin_required`. There is no step-up for this
family: `elevate` does not change the answer.

```sh
export NOUTER_PLATFORM_API_KEY=...   # the Admin API key with webhooks:admin
export NOUTER_PLATFORM_BASE_URL=https://platform.nouter.ai
nouter-platform webhooks list
```

## The routes

| Method | Path |
| --- | --- |
| GET | /v1/oma/webhooks |
| POST | /v1/oma/webhooks |
| GET | /v1/oma/webhooks/{id} |
| PATCH | /v1/oma/webhooks/{id} |
| DELETE | /v1/oma/webhooks/{id} |
| GET | /v1/oma/webhooks/{id}/deliveries |
| POST | /v1/oma/webhooks/{id}/regenerate_signing_secret |

The CLI reaches them through `client.platform.request`: the SDK has no typed resource for webhooks yet.

## Create

`--url` is the destination: `https:` on port 443, without credentials, and a host that resolves only to public
addresses. `--event` names at least one event type; it may be repeated or take commas. The CLI joins and deduplicates
the list and sends it as `event_types`. `--name` and `--description` are optional labels for your own use; the CLI
sends them as written (empty string included) and omits the key when the flag is absent, leaving the field `null`.
`--name` is up to 255 characters and `--description` up to 2000; a longer value answers 400 `invalid_body` on create
and update.

```sh
nouter-platform webhooks create --url <https-url> --event session.status_idled --event session.updated
nouter-platform webhooks create --url <https-url> --event session.status_idled --name Deploy --description "Deploy hooks"
nouter-platform webhooks create --url <https-url> --event session.status_idled,session.updated --json
```

Without `--json`, the signing secret is the only thing on stdout, exactly as the server sent it, and the metadata goes
to stderr. Redirect stdout to a secret store and leave stderr on the terminal:

```sh
nouter-platform webhooks create --url <https-url> --event session.status_idled > ./webhook-secret.txt
```

With `--json`, stdout is the endpoint with its `secret`. No read returns the secret again: `list` and `get` only show
`secret_last4`. `list` reads one response and `--limit` caps its rows locally (default 30; `--limit 0` prints all).

## Update

`update` sends only the fields given. `--event` replaces the whole set; `--status` takes `active` or `disabled`.
`--name` and `--description` set the labels as written; `--clear-name` and `--clear-description` send `null`, and each
one can't be used together with its value flag. Disabling stops the deliveries and the events that happen meanwhile
are never delivered. Reactivating a disabled endpoint revalidates the stored URL on the server: if it stopped
resolving to a public address, the request fails with `400 webhook_url_invalid`.

```sh
nouter-platform webhooks update <webhook-id> --status disabled
nouter-platform webhooks update <webhook-id> --url <https-url> --event session.deleted
nouter-platform webhooks update <webhook-id> --name Deploy --description "Deploy hooks"
nouter-platform webhooks update <webhook-id> --clear-description
nouter-platform webhooks update <webhook-id> --status active
```

`list` prints a `NAME` column and `get` prints `NAME` and `DESCRIPTION` after `ID`; both show `-` when the field is
`null` or absent, and fold a value onto one line.

## Delete

The delete is hard: it removes the endpoint and stops its deliveries, and there is no undo. Without `--yes` the CLI
does not call the API; it prints what it would delete and exits 1.

```sh
nouter-platform webhooks delete <webhook-id> --yes
```

## Deliveries

`deliveries` reads one page of the attempts of an endpoint, newest first. `--limit` goes from 1 to 100 and defaults
to 20; `--page` takes the cursor of the next page. The table has one row per attempt: the event type and id, the
status, the attempts, the last response (the status code, or the error when there is no code) and the time.

```sh
nouter-platform webhooks deliveries <webhook-id>
nouter-platform webhooks deliveries <webhook-id> --limit 50 --page <cursor>
```

When the response has `has_more` and a `next_page`, the CLI prints the full command for the next page on stderr. With
`--json`, stdout is the whole envelope, `{data, has_more, next_page}`, so a script can chain the cursor.

The record is not durable and lives seven days. After the last attempt fails, the event is dropped: a page can be
shorter than the limit even when there were more events.

## Rotate the signing secret

`regenerate-signing-secret` replaces the secret and prints the new one once on stdout, with the metadata on stderr. The
old secret stops working immediately: there is no grace period, so update the receiver before or in the same
deployment. Without `--yes` the CLI does not call the API.

```sh
nouter-platform webhooks regenerate-signing-secret <webhook-id> --yes > ./webhook-secret.txt
```

The rotation works on a disabled endpoint too, and it stays disabled: the command changes only the secret and does not
activate the endpoint. With `--json`, stdout is the endpoint with its `secret`.

## Errors

The CLI reports the status and the stable code of the API, never the message of the server:

| Status | Code | What it means |
| --- | --- | --- |
| 400 | `webhook_url_invalid` | The URL is not https on 443, has credentials, or its host is not public |
| 400 | `webhook_event_type_invalid` | The list is empty or has an event type the server does not know |
| 400 | `webhook_endpoint_limit_reached` | The organization reached its limit of endpoints |
| 404 | `webhook_endpoint_not_found` | The id does not exist or has another form; the answer is the same |
| 403 | `admin_required` | The Admin API key does not have `webhooks:admin` |
| 403 | `organization_required` | The credential is a CLI session of a workspace, not an organization key |
| 403 | `organization_session_route_not_allowed` | The credential is an organization CLI session (`npo_`), which this route doesn't accept |

## Event types

The contract closes `event_types` to the event types the server knows; any other value answers
`400 webhook_event_type_invalid`. The full list is in the API reference of `POST /v1/oma/webhooks`; there is no
endpoint that lists them. The CLI does not keep a copy, so a type the server accepts works without a CLI release.
Examples: `session.status_idled`, `session.updated`, `session.deleted`, `workspace.archived`,
`user.spend_limit_warning` and `invoice.paid`.

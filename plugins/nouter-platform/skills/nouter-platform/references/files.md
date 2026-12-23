# Files

The workspace keeps files: the ones uploaded with the CLI, and the ones a tool of a session left. They are not
scoped to an end user, a conversation or a session: any credential of the workspace reaches them, and a file stays
until it is deleted.

The CLI reads and writes them through the stable Files API of the SDK, `client.anthropic.files` (`upload`, `list`,
`retrieveMetadata`, `download` and `delete`). It does not send the `files-api-2025-04-14` beta, which the reference
already marks deprecated.

## The commands

| Command | What it does |
| --- | --- |
| `nouter-platform files list [--scope-id <session-id>]` | List the workspace up to `--limit` results (default 30; `--limit 0` reads every page) (`GET /v1/files`) |
| `nouter-platform files get <file-id>` | The metadata and `downloadable` (`GET /v1/files/{fileId}`) |
| `nouter-platform files upload <path> [--mime-type <type>]` | Upload one file of less than 25 MiB (26,214,400 bytes) (`POST /v1/files`) |
| `nouter-platform files download <file-id> [-o <path>] [--stdout] [--force]` | Write one file, in 0600 (`GET /v1/files/{fileId}/content`) |
| `nouter-platform files delete <file-id> --yes` | Delete one file for good (`DELETE /v1/files/{fileId}`) |

`list`, `get`, `upload` and `delete` accept `--json` for the raw object or array. `download` does not: it writes
bytes.

## Pagination and the scope

`files list` follows `next_page` with `limit=100` (the cap of the application) up to `--limit` results
(default 30; `--limit 0` reads every page); there is no `--before-id` or `--after-id`. Without
`--scope-id` it lists the whole workspace, including the rows that have a session scope. With
`--scope-id <session-id>` it lists only the files of that scope. Every text of the table is sanitized, and
the columns are `ID`, `FILENAME`, `SIZE`, `MIME TYPE`, `CREATED`, `SCOPE` and `DOWNLOADABLE`.

## Upload, download and delete

`files upload` sends one file per call, with the basename as `filename` and the `--mime-type`; without the flag, the
MIME comes from common extensions and anything else goes as `application/octet-stream`. It opens the path (a symlink
to a regular file is followed), checks the `fstat` of the descriptor and reads at most 26,214,401 bytes; a directory,
a FIFO, a device, an unreadable path and a file of 26,214,400 bytes or more are rejected before the request. The
`--mime-type` must be a
`type/subtype` with the token characters of RFC 9110: a value with a CRLF, a `;`, a space or no subtype is a usage
error. The server compares the `content-length` of the whole multipart, so a file just below the limit can still
get a 413; it comes out as `request_too_large`. From the part's filename the server keeps the last component, and an
absent or empty name becomes `unnamed` (plus the extension of a known MIME type); the stored name must be 1 to 500
code points without control characters, or the upload answers 400 `invalid_request_error` with
`error.details.error_code: "invalid_filename"`.

**A file you upload stays `downloadable: false`**, like the reference: `files download` reads it in
`retrieveMetadata` and refuses it before asking for the content. Only files a tool created can be downloaded.

`files download` writes to `-o <path>` or to `./<filename>` (the name comes from `files get`, not from
`Content-Disposition`), creates the file in 0600, does not overwrite without `--force` and does not create
directories. It does not follow a symlink: an `-o` destination that is a symlink fails with its own text before the
content request, and the check looks at the destination itself, not the parent directories. `--stdout` prints the
content: through a pipe the bytes are exact, and in a terminal
only sanitized text is printed, so a binary goes with `-o` or a redirect. `--stdout` is exclusive with `-o` and
`--force`.

`files delete` is irreversible and asks for `--yes`, and with a CLI login it asks for elevation, like `sessions
archive`: run `nouter-platform elevate` and try again. A file is never renamed: to change its content, upload a new
one and delete the old one.

## Scopes

The family `files` takes the level of the verb. `list`, `get` and `download` ask for `files:read`; `upload`, for
`files:write`; `delete`, for `files:admin`, because a `DELETE` takes the admin level. A `developer` login session
reads and uploads, and its delete gets a 403. An `owner` or an `admin` reaches everything. The route is
workspace-scoped: an organization key or an Admin API key gets a 403 `workspace_required`, and the `backend` and
`ci` presets do not include `files`, so a workspace key needs `files:write` or `files:admin` explicitly.

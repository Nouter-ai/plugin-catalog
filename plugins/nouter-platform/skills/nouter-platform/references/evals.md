# Evals

An eval is a suite of conversations with an agent, each with its graders. The `eval` command loads the suite,
creates an ephemeral benchmark, runs the Sessions, scores the cases and deletes the run and the benchmark at the
end. The suite lives in the repo; a run spends model and sandbox.

With a CLI session (`nps_`), and unless `--keep`, it reads `elevated_until` from
`GET /v1/oma/cli/sessions` before creating anything: if it is not in the future it asks to confirm it's you (the
step-up), and without a TTY it exits 77 and creates nothing. An Admin API key never elevates. `--keep` skips the
preflight and the deletion. If the session cannot be read, it is treated as not elevated: that includes an `nps_`
session from `NOUTER_PLATFORM_API_KEY` that does not match the profile's `sessionId`, which asks for the step-up and,
without a TTY, exits 77. If the elevation expires during the run, the two deletes retry with the step-up; if they
still fail, the warning names `nouter-platform eval cleanup --run <id> --benchmark <id> --yes`.

## The suite format

```text
evals/
├── suite.yaml                 # optional manifest
└── <case-name>/
    ├── prompt.md              # frontmatter + body: the user message
    ├── case.yaml              # optional: several turns, setup, canary, budget
    └── graders/
        └── <grader-name>.md   # frontmatter: type and options; body: pattern or script
```

A directory is a case if it has `prompt.md` or `case.yaml`; it also needs at least one file under `graders/`. A
subdirectory that is not a case and is not named `graders` is ignored. The suite directory defaults to `evals` and
must be relative without `..`.

### `suite.yaml`

All keys are optional and an unknown key is an error:

| Key | What it sets |
| --- | --- |
| `schema_version` | The format version; today it only accepts `"1"`. |
| `name` | The suite name; defaults to the directory name. |
| `description` | Free text for the manifest. |
| `agent` | The id of the agent to evaluate; `--agent` overrides it. |
| `environment` | The id of the environment for the Sessions; `--environment` overrides it. |
| `threshold` | The minimum for each case, from 0 to 1; defaults to 1. |
| `runs` | The trials per case, from 1 to 20; defaults to 3. |
| `concurrency` | The trials at a time, from 1 to 32; defaults to 4. |
| `timeout_seconds` | The time for each trial; the case can override it. |
| `budget_per_case` | The cost cap per case, in cents; the case can override it. |
| `vaults` | The vaults for every case; a case can override them with its own `vaults`. |

`timeout_seconds` and `budget_per_case` are inherited: a case without its own value uses the manifest one. The
command flag wins over the manifest and the manifest wins over the default.

### The case

- `prompt.md` holds the only message. The body is the user text; the frontmatter accepts `name` (defaults to the
  directory name), `description`, `tags` and `timeout_seconds`. The `name` matches
  `[A-Za-z0-9][A-Za-z0-9._-]{0,127}`.
- `case.yaml` is for a multi-turn case: `messages` is the complete list and the body of `prompt.md` is not used.
  If both are present, it is an error. It accepts `messages`, `setup_files`, `setup_script`, `timeout_seconds`,
  `canary`, `budget`, `vaults`, `tags` and `description`. A `runs` inside the case is not accepted: runs are set in
  the manifest or with `--runs`.
- `vaults` is a list of non-empty ids; `[]` means no vault for that case and wins over the manifest. The runner
  never sees a secret: it only passes the ids to the Session.
- `setup_files` is a list of `{ path, content }`; `setup_script` runs in the Session sandbox. `canary` marks a
  control case. `budget` is in cents, as an integer or a string of digits.

### The graders

Each file under `graders/` is a grader with a required `type`, a positive `weight` (defaults to 1) and the options
of its type. The name is the file without `.md` and does not repeat within the case.

| Type | Options | What it measures |
| --- | --- | --- |
| `regex` | `flags` (`i`, `m`, `s`, `u`), `match` | The text contains or does not contain the body pattern. |
| `tool_used` | `tool`, `expect: used \| not_used` | A tool was called or not called, by name. |
| `file_exists` | `path`, `expect: exists` | The agent wrote the file in the Session. |
| `script` | `timeout_seconds` | The body is bash: it runs in the Session sandbox and its exit 0 passes. |

In `regex`, `flags` accepts `i`, `m`, `s` and `u`; `match` picks `contains` or `not_contains`. A type or option
outside the table is an error naming the grader; it is never silently ignored. The `reward` sent is always a
`composite`: each grader is a component with its weight, and its value is 0 or 1.

## Vaults and the user profile

`--vault <vault-id>` attaches that vault to every Session of the cases and may be repeated; it replaces the
`vaults:` of the suite and of the cases. Without the flag, `vaults:` in `suite.yaml` is the default and a case can
override it with `vaults:` in its `case.yaml`; `vaults: []` in a case means no vault. An empty list in `suite.yaml`
is an error. A vault that does not exist or is archived fails the run with 404 `Vault <id> was not found` before
any trial starts.

```text
nouter-platform eval ./evals --vault vault_test
```

If the agent policy has `requires_user_profile`, the platform gives each trial a synthetic profile and archives it
when the run closes; the suite does not set one. A credential of type `environment_variable` is exposed to the
agent as an environment variable: if the agent prints it, the value stays in the Session trajectory. Prefer
`static_bearer` or `mcp_oauth` credentials for eval vaults.

## Score and threshold

The score of a case is the mean of its trials. The score of a trial is the weighted mean of the graders. A case
passes when the score is greater than or equal to the threshold; the command exits 1 if any case stays below.

A case with an error does not score: if the task did not end `completed`, if a trial has an `error`, if a trial
carries no `reward` or if no trial was scored, the case is `ERROR`, not `0`, and fails closed. An unstable case
does not pass just because its mean is high. The `overallScore` aggregate is informative and does not decide on
its own. There is no baseline or `Δ`: the command runs one arm, the agent as it is.

## Version and hash

The run uses the agent version in effect when the run is created. The CLI reads `GET /v1/agents/{agentId}` first
and stores `id`, `version` and `model`; with `--agent-version <n>` it fails before creating anything if the version
does not match. At the end it reads the agent again: if the version changed during the run, every case becomes an
error and the command exits 1, because the report is not comparable. The window is the run; a Model Card change
under the same version is not detected.

The report carries `suite.hash`, the SHA-256 of the exact bytes of the suite: one line per consumed file,
`path\0sha256(bytes)\n`, sorted by path. Hidden files and the `results/` directory are not included. In JSON the
value carries the `sha256:` prefix. The hash changes with any byte of the files the suite read.

## Output and exit codes

Without `--json` it prints the plan, the run id as soon as it exists, a per-case table and a summary. With `--json`
it prints only the versioned document (`schemaVersion: 1`), with the same content in camelCase; it does not carry
the text of the cases or of the files. The document goes only to stdout and the `{ "error": { "code": "…" } }`
envelope only to stderr. With `--json` the run id line (`run <id> created; <n> cases`) goes to stderr as soon as the
run exists, so stderr is not pure JSON: that line comes before any error envelope. If the command fails before
producing the report, there is no document.

| Code | When |
| --- | --- |
| 0 | Every case scored at or above the threshold, with no errors. |
| 1 | A case below the threshold or with an error, the suite did not load, the run failed, or the API failed. |
| 2 | Partial run: `--max-cost-usd` stopped trials before they started; the report is still written. |
| 64 | Invalid `eval` usage: unknown flag, out-of-range value, or an absolute directory or one with `..`. |
| 77 | The CLI session is not elevated and there is no TTY: run `nouter-platform elevate` and try again. |
| 130 | Interrupted with SIGINT (Ctrl-C) or SIGTERM. |

A code 2 wins over 0 and 1, but it is partial, not a pass: the trials that started are still scored and can be below
the threshold or in error. `partialReason` is `cost_ceiling` when the ceiling stopped trials and `cost_unavailable`
when the list cost could not be read and the run stopped to avoid spending blind; the table prints a closing line and
the JSON document carries `partial`, `partialReason`, `run.maxCostUsd` and `run.listCostCents`. If the server does not
confirm the ceiling it was sent, the CLI cancels the run, deletes the ephemeral resources and exits 1. A run that does
not finish within `--wait-timeout` also exits 1. If the process is interrupted it prints
`interrupted; run <id> keeps running on the platform` on stderr and exits 130; the run is not
cancelled, and it can be cancelled through the API.

The CLI uses `POST /v1/oma/evals/benchmarks` to create the ephemeral benchmark, `POST /v1/oma/evals/runs` to start
the run, `GET /v1/oma/evals/runs/{runId}` to wait for it and `DELETE /v1/oma/evals/runs/{runId}` and
`DELETE /v1/oma/evals/benchmarks/{benchmarkId}` to delete the run and the benchmark at the end. It does not write
`results/` or a `report.html`: the report is stdout and CI archives it with a redirection.

## The `apply` gate

`apply --require-eval <suite>` runs the suite before applying and is opt-in: without the flag, `apply` spends no
model. The flag does not combine with `--dry-run`.

1. It requires exactly one `kind: agent` document in the input; with zero or more than one it is a usage error and
   nothing is written.
2. If the plan leaves that agent `unchanged`, it does not run the suite: there is nothing to apply and the live
   agent already is the one in the file.
3. It reads the manifest `environment` and validates it before creating anything; without `environment` in
   `suite.yaml` it is an error. The gate measures the agent, not the environment: if the document also changes an
   environment, the suite runs against the environment that already existed. Every `env` value of the document
   must come from `${VAR}`: a `"***"`, which `apply` accepts to keep the stored secret, fails with
   `--require-eval needs every env value via ${VAR}; nothing was written` and writes nothing.
4. It creates a candidate agent with the document body and the `${VAR}` already resolved, named
   `<name truncated to 48>-eval-<8 hex>`. The manifest `agent` is ignored: the subject is the document.
5. It runs the suite with the manifest `threshold`, `runs` and `concurrency`. If it is not green, it prints the
   report, archives the candidate and writes none of the documents; the command exits 1.
6. If it is green, it runs normal `apply` (environments first, agents after) and archives the candidate.

The candidate is archived in a `finally`, also on error or abort. If archiving fails, it warns on stderr with the
id and the exit code does not change. The gate has no `--json`: it always prints the human report. An invalid
directory in `--require-eval` is an `apply` usage error and exits 1, not 64.

The candidate runs with the real environment and MCP credentials of the document, so a suite can have side effects
(writing files, calling APIs). Design the cases with that in mind. On SIGINT (Ctrl-C) or SIGTERM the CLI stops waiting,
archives the candidates that run created (and waits for an archive already in progress), with a 10-second limit in
total, and exits 130 without applying anything, even if the run had just passed; a second signal exits at once, and
whatever it could not archive is listed on stderr. Leftover agents named `*-eval-*` can be found with
`nouter-platform agents list --json` and archived with `nouter-platform agents archive <id> --yes`, which needs
`agents:admin` or an elevated session.

## Cost and security

Each run pays for `cases × runs` managed Sessions plus sandbox. The CLI prints that number before creating the
run; when every selected case has a budget it also prints their sum (`Σ budget × runs`). `--runs 1` is for
iterating and 3 is the default to trust a change. The per-conversation cap is the case `budget`, in cents; the
organization spend caps are the overall ceiling.

`--max-cost-usd <usd>` (at most six decimals, greater than zero) caps the run's list-price cost estimate, not the
bill: it is checked before each trial starts, trials already in flight finish, and it does not include session hours
or the sandbox. Without the flag there is no ceiling, and there is no confirmation prompt: review the printed plan,
the budget cap and the ceiling, and pass the flag explicitly in CI. The run closes `completed` with `partial: true`
and exits 2 with the partial results. The gate pays for a full suite per `apply` attempt, on top of the apply itself.

The case `budget` (`budget` in `case.yaml` or `budget_per_case` in `suite.yaml`), in cents, is a per-case cap; it
does not replace the run's total ceiling, and it does not make a server that ignores `--max-cost-usd` apply one. If
the server does not confirm the ceiling, the CLI cancels the run, deletes the ephemeral resources and exits 1 with
`RUN_START_FAILED`; the message names `--max-cost-usd`, the missing capability and `budget_per_case`.

Cases are repo files and carry no secrets. The CLI does not interpolate `${VAR}` in the suite: a `${VAR}` in a
case stays literal. The report carries no credentials or case content, and parse errors show path, line and
column, not the text of the line. The agent runs in a managed Session; `setup_script` and the `script` grader run
in the sandbox of that Session, not on the developer machine. The `script` network depends on what the environment
allows, and its stdout/stderr is not printed: only the verdict and the exit code.

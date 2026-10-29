# OZT read-only inspection

Inspected on 29 October 2026 for the separate work-interruption tracker plan.

Repository: `/home/dhyan/Documents/Github/dhyan/hobby/openZohoConnect/`.

HEAD: `cd57dbe55d1e7931ec66d6afcdb117116014cf29`. Findings describe the working-tree source, not a claim about a published npm release or a running deployment.

## Inspection boundary

Read source, manifests, tests, repository guidance, and documentation. Did not install dependencies, build, run tests, execute OZT commands, authenticate, inspect credential stores, contact the broker, or submit Zoho data. `ozt` was not found on this inspection shell's PATH; that does not prove it is unavailable in the user's interactive terminal. No OZT files were written.

The initial and final observed Git status contained the existing type change to `AGENTS.md` and untracked `AGENTS.md.bak.20261029-233456`. These were left alone. The selected future tracker directory did not exist when inspected.

Document verification checked the local links, balanced code fences, acceptance IDs A01-A44 and the absence of the proposed project directory. OZT's final observed HEAD and Git status matched the initial observations. No OZT runtime or live API tests were run.

`AGENTS.md` resolves to the user's dotfiles guidance. Its required planning workflows were read. The design interview settled release platforms, sync scope, schedule approval, profile isolation, and migration ownership. The referenced caveman skill was absent from the searched skill directories; no skill was installed or altered. This inspection and its documents use normal prose.

## Architecture as implemented

OZT is an npm workspace using ESM TypeScript and Node.js 22 or newer. The root manifest reports version `1.0.0`; the user-facing CLI manifest and Commander version are `0.1.0`. Do not infer a wire-protocol version from the root version.

| Package | Implementation and responsibility | Evidence |
| --- | --- | --- |
| `@dhyantd/open-zoho-tui` | Commander 14 CLI, React 19 + Ink 6 TUI, Fuse.js search, shared `OztServices` | `packages/cli/package.json`; `packages/cli/src/index.ts:8`; `packages/cli/src/services.ts:135` |
| `@dhyantd/open-zoho-tui-core` | Zod schemas, JSON configuration/state, AES-GCM credential files, durable timer and pending queue | `packages/core/src/state.ts:29`; `schemas.ts:5`; `credentials.ts:37`; `timer.ts:29` |
| `@dhyantd/open-zoho-tui-zoho-client` | Native-fetch Zoho Projects v3 client, runtime validation, pagination and response-shape normalization | `packages/zoho-client/src/index.ts:184` |
| private broker package | Fastify 5, rate limits, Redis, OAuth device initiation/polling, refresh and revoke | `packages/broker/src/index.ts:18` |

The TUI and CLI call the same service class. Metadata and task caches live in process memory, with approximately five-minute metadata TTLs and a one-minute task TTL. The persistent local storage is JSON, not SQLite and not a complete offline Zoho replica.

The OAuth broker handles authentication only. After authentication, OZT calls Zoho Projects directly. There is no local HTTP automation server or socket protocol to attach to.

Source build commands are `npm run build`, `npm run dev:cli -- <arguments>`, `npm run dev:broker`, and `npm run start:broker`. The CLI package exposes `ozt -> ./dist/index.js`. The documented global development link is `npm link --workspace @dhyantd/open-zoho-tui`. These were identified, not executed.

## Executable commands

Global form: `ozt [--json] [--no-input] <command>`. Put global flags first. `--no-input` is registered, but is not a separately implemented interaction policy throughout the application. Run an explicit subcommand for automation. Bare `ozt` opens the TUI only when stdin and stdout are terminals; otherwise it prints help and the top-level handler exits with code 1.

| Command | Implemented arguments and effects |
| --- | --- |
| `--help`, `help [command]`, `--version` | Commander help and version |
| `auth login` | Starts device authorization, emits URL/code, polls, saves local credential |
| `auth status` | Returns whether a readable local credential exists; does not validate current Zoho access |
| `auth logout` | Attempts broker revocation before deleting local credential; broker failure can prevent local deletion |
| `init` | Required `--portal`; optional `--project`, `--tasklist`, `--broker-url`, `--billing`, `--timezone` |
| `config get [key]` | Reads configuration, including effective broker URL |
| `config set <key> <value>` | Writes shared profile configuration |
| `config unset <key>` | Removes optional setting; cannot unset `brokerUrl` |
| `task list` | Configured project's tasks; without a project, portal `/mytasks`, not every task in the portal |
| `task show <reference>` | Resolves reference using task list, then fetches details; needs configured project |
| `task create` | Required `--name`; `--tasklist` or configured default; optional `--description`, `--field <name=value...>` |
| `task update <reference>` | Optional `--name`, `--status <id>`, `--description`; no due-date or estimate flag |
| `task move <reference> --tasklist <id>` | Moves between task lists within configured project |
| `time start <task>` | Optional `--notes`, `--billing`; one local timer; task reference not remotely resolved at start |
| `time status` | Active timer or `{ "active": false }` |
| `time stop` | Optional `--duration`; creates local pending record, does not itself sync |
| `time cancel` | Discards active timer without creating a log |
| `time add [task]` | Exactly one task reference or `--general <name>`; required `--duration`; optional `--date`, `--notes`, `--billing`; local enqueue only |
| `time list` | All local queue/history records, not a query of Zoho's remote timesheets |
| `time sync` | Attempts every local record whose current state is `pending` |

Config keys are `brokerUrl`, `portalId`, `projectId`, `tasklistId`, `billing`, `timezone`, `projectsApiOrigin`, and `accountsServer`.

There are no executable `portal list`, `project list`, per-command `--portal`/`--project`, selective sync, queue update/delete/retry, remote time-log lookup, or external idempotency-key commands. Portal/project discovery methods exist in the client and TUI services, but are not exposed as direct CLI subcommands.

Task references resolve exact ID/key first, then a unique case-insensitive name substring. Automation should use immutable string task IDs, not fuzzy names.

TUI workspaces are Tasks, Time Logs, and Settings. Keys include `1/2/3`, project selector `p`, refresh `r`, help `?`, task create/edit/move `n/e/m`, timer start `t`, manual time `a`, timer stop `x`, cancel `Shift+X`, and queue sync `s` in Time Logs. TUI save forms can save locally or save then sync. The tracker must not drive the Ink screen or share its running timer.

## Authentication and credentials

1. Broker registers a Zoho non-browser OAuth application. Client secret stays on that broker.
2. `POST /v1/oauth/device/start` calls Zoho `/oauth/v3/device/code`.
3. `GET /v1/oauth/device/:attemptId` polls `/oauth/v3/device/token`; the broker handles supported datacenter redirects.
4. Successful login returns an access token, refresh token, installation binding credential, accounts server, Projects API origin, and expiry.
5. OZT stores the refresh credential and origin metadata locally. Access tokens are cached in memory; later processes obtain a fresh token through `POST /v1/oauth/refresh`.
6. Logout uses `POST /v1/oauth/revoke`, which calls Zoho's revoke endpoint.

Broker scope list is `ZohoProjects.portals.READ`, `ZohoProjects.projects.READ`, `ZohoProjects.users.READ`, `ZohoProjects.tasklists.READ`, `ZohoProjects.tasks.ALL`, `ZohoProjects.timesheets.ALL`, `ZohoProjects.custom_fields.READ`, and `AaaServer.profile.Read`. The tracker cannot narrow this existing broker's grants through the CLI.

Broker Redis stores short-lived device attempts and one-year refresh-token-hash bindings to a hashed installation credential and accounts-server origin. It does not retain completed users' plaintext refresh tokens. Refresh and revoke nevertheless receive plaintext refresh credentials over the broker connection. Broker trust and HTTPS are therefore material.

OZT uses AES-256-GCM for `credentials.enc`, with a generated `credential.key` or managed `OZT_CREDENTIAL_KEY` override. Generated files use owner permissions. This is not an OS keychain. Reading both local files under the same account defeats the at-rest separation.

Storage selection is `OZT_DATA_DIR` first, then Windows LocalAppData, macOS Application Support, or Linux `$XDG_DATA_HOME/open-zoho-tui`, falling back to `~/.local/share/open-zoho-tui`. Files include `config.json`, `state.json`, `credentials.enc`, and `credential.key`. State updates use an exclusive lock file and atomic temporary-file rename. A hard process kill can leave the lock file behind. No automatic stale-lock recovery was found.

Broker URL precedence is runtime `OZT_BROKER_URL`, saved config, embedded build default, then `http://127.0.0.1:8787`. The broker's datacenter map chooses the Projects origin separately from generic OAuth `api_domain`. Never derive a Projects hostname by blindly reusing `api_domain`.

Evidence: `packages/cli/src/services.ts:139`, `:158`, `:176`, `:323`, `:327`, `:357`; `packages/broker/src/index.ts:27`, `:38`, `:77`, `:137`, `:155`; `packages/core/src/credentials.ts:7`; `packages/core/src/state.ts:21`.

## Zoho Projects APIs implemented in the client

All paths below are relative to the selected Projects API origin. Projects requests send `Authorization: Bearer <access-token>` and JSON bodies for writes. IDs must remain strings.

| Operation | Method and path |
| --- | --- |
| Portals | `GET /api/v3/portals` |
| Projects | `GET /api/v3/portal/{portal}/projects` |
| Project users | `GET /api/v3/portal/{portal}/projects/{project}/users` |
| Project tasks | `GET /api/v3/portal/{portal}/projects/{project}/tasks` |
| My tasks without configured project | `GET /api/v3/portal/{portal}/mytasks` |
| Task lists | `GET /api/v3/portal/{portal}/projects/{project}/tasklists` |
| Task statuses | `GET /api/v3/portal/{portal}/settings/global-statuses?module=tasks` |
| Module discovery | `GET /api/v3/portal/{portal}/settings/modules` |
| Task field metadata | `GET /api/v3/portal/{portal}/module/{taskModuleId}/fields` |
| Task detail | `GET /api/v3/portal/{portal}/projects/{project}/tasks/{task}` |
| Task create | `POST /api/v3/portal/{portal}/projects/{project}/tasks` |
| Task update | `PATCH /api/v3/portal/{portal}/projects/{project}/tasks/{task}` |
| Task move | `POST /api/v3/portal/{portal}/projects/{project}/tasks/{task}/move`, body `target_tasklist_id` |
| Task or general time create | `POST /api/v3/portal/{portal}/projects/{project}/log` |

The time-create payload contains `date`, `hours` in OZT's `HH:MM` representation, `bill_status`, and `notes`. Task logs add `module: { id: taskId, type: "task" }`; general logs add `log_name` and `module: { type: "general" }`. No start/end instants or external key are passed by OZT. Its response parser accepts several tenant response shapes and returns the Zoho log ID.

The client lists pages with `page`/`per_page=200`, up to 100 pages; a top-level array ends paging after that response. Do not promise unbounded or provably complete imports. Unsupported/missing fields and tenant pagination variations require a visible import warning.

HTTP calls have a 30-second timeout. Errors preserve nested Zoho error text. `ZohoError` has HTTP status, retryable, uncertain, and optional retry-after fields, but CLI errors do not serialize all these fields.

Evidence: `packages/zoho-client/src/index.ts:191`, `:218`, `:256` through `:379`; payload construction `packages/cli/src/services.ts:553`. Unit fixtures in `test/zoho-client.test.ts` corroborate task/general payloads, not live tenant compatibility.

The official [Zoho time-log operations reference](https://projectsapi.zoho.com/api-docs/time_logs/time_log_operations) confirms the create route and task/general module types. Zoho also documents remote read/update/delete APIs that this OZT CLI does not expose. Do not confuse broader Zoho capability with available OZT commands. The [task reference](https://projectsapi.zoho.com/api-docs/tasks) documents the broader task API.

## Structured output and queue behavior

Most successful `--json` commands emit one JSON value plus newline. Arrays have no common response envelope or schema version. Errors caught at the CLI top level become `{ "error": "message" }` on stdout. Commander argument/help errors are a separate output path and must be tested; do not assume every parser error is JSON.

`auth login --json` emits a device-start object and later an authenticated object on separate lines. Parse this as a stream of JSON records. Do not try to parse the entire login output as one object.

Exit codes are 0 for command completion, 1 for ordinary errors, and 75 when an uncaught retryable `ZohoError` reaches the top-level handler. `time sync` catches per-record errors internally and returns result records. Consequently, exit 0 can include failed records. Inspect states and `zohoId`, then reconcile with `time list`.

A pending log contains UUID `id`, exactly one of `taskRef` or `generalName`, `projectId`, `date`, whole positive `minutes`, `notes`, `billing`, state, and creation time; possibly `zohoId` and `lastError`. It has no portal or account identity. Sync uses the profile's current portal. Changing that portal while logs exist can misroute submissions.

State progression is nominally `pending -> submitting -> submitted`. Initial POST network rejection becomes `uncertain`; other failures return to `pending`. The schema also accepts `needs_review`, but no user-facing command to resolve it was found. No startup recovery of `submitting`, selective submission, or remote reconciliation was found.

Important safety limits:

- A 5xx response is treated as retryable and not uncertain. A malformed successful response can fail validation and return the record to pending. Neither outcome proves a POST had no effect.
- Concurrent sync processes can both snapshot the same pending queue; file locking is around updates, not around the complete remote-submit operation. The adapter must serialize whole operations.
- Failed pending records cannot be edited or excluded by a CLI flag. One questionable pending record can prevent a safe later bulk sync for that profile.
- OZT rounds each stopped timer to the nearest minute with a minimum of one minute. The tracker should keep seconds and aggregate before export instead of forwarding every short segment.
- Manual `time add` defaults its date to UTC; timer stop uses configured timezone and assigns one date to the full interval. The tracker must split at local midnight and pass `--date` explicitly.

Evidence: `packages/cli/src/index.ts:12`, `:19`, `:104`, `:138`; `packages/cli/src/services.ts:501`, `:519`, `:543`; `packages/core/src/schemas.ts:36`; `packages/core/src/timer.ts:25`.

## Documentation differences and a credential finding

Use executable source over older intentions. `plan/plan.md` mentions oclif, OS-keyring storage, automatic remote deduplication, cross-project moves, and private distribution. The current code uses Commander, local encrypted files, no remote log lookup, same-project moves, and public-package manifests. `DEPLOYMENT.md` suggests `ozt portal list` in a smoke test, but that command is absent. `PUBLISHING.md` has an outdated `UNLICENSED` statement; the current package manifests and license identify MIT.

`start.md` contains a client-secret-like value and client ID. Values were not copied into these deliverables. If the secret is live or was ever live, its owner should rotate it and remove it from distributable documentation/history through a separate authorized task. This plan does not require that file or credential.

## Integration recommendation

Use an optional Rust subprocess adapter around the installed OZT executable, with a dedicated `OZT_DATA_DIR` per connection and portal, a separate login, immutable account/portal binding, serialized project configuration changes, and a tracker-owned export ledger. Never read/decrypt the normal TUI credential files, write its JSON state, or call its start/stop timer commands.

Keep a provider interface so manual export is always available and a future independent connector can replace OZT without changing time accounting. Do not import OZT's private service class from a relative source path, embed Ink, add a Node runtime to the mandatory desktop package, or turn the broker into a task proxy.

The queue limitations above are part of the implementation contract. A safe integration must sometimes stop and ask for remote reconciliation. If unattended, selective, exactly-once-style delivery becomes a product requirement, the unchanged OZT CLI is insufficient; build a separately scoped direct connector after approval.

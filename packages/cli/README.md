# osina: Osina from the terminal

`osina` is a terminal program through which a person or their agent (Claude
Code, Codex, a CI script) does in Osina the same things the person does in the
browser, and nothing beyond that. The program acts on the person's behalf with
an **access key** (`osk_…`) that the person issues in the browser (Settings →
Access keys) or gets with `osina login`. A key has a level:

| Level | In `--json` | What it allows |
|---|---|---|
| Read only | `read` | View projects, tasks, the feed, gates, failures, spend |
| Work | `work` | Plus create, stop and revert tasks, write to the feed, answer the Manager, retry a step after a failure, edit the project |
| Settings | `settings` | Work plus **project settings and connections**: acceptance rules, programs and repositories, autotests, custom agents and role models, keys and secrets. **No** human decisions |
| Decisions | `decisions` | Work plus **human decisions** (Gates 1–4, merging, approvals of commands on a remote host, extending the spend cap, “The project works”, starting a pipeline bypassing Gate 1). **No** settings |
| Decisions and settings | `settings+decisions` | Both rights (deleting a whole project needs both) |

Settings and decisions are separate rights: a settings key never makes a gate
decision, and a decisions key never changes a project setting. Both are issued
only with the person's password and live at most 180 days (30 by default).

A **contract** (what will be done and how it is checked) is shown as
“Agreement” in the web app; the program calls it a contract everywhere
(`osina contract …`). Terms in one sentence each: `osina help concepts`.

The server decides the rights. The program only refuses early (exit code 11)
when it already knows the key lacks a right. All commands:
`docs/osina-cli-commands.md`; terms: [`GLOSSARY.md`](GLOSSARY.md).

The program speaks English only. Text that comes from the server as data (the
feed, the Manager's questions, task titles) stays in the task's language.

## Install

From the server (Node.js 22 or newer is required):

```sh
curl -fsSL https://app.osina.ai/cli/install.sh | sh
```

The script downloads the program as one file, checks its checksum and puts it
in `~/.local/bin/osina`. To update: `osina update`.

From source:

```sh
pnpm install
pnpm --filter @self/shared build
pnpm --filter @self/cli build
ln -s "$PWD/packages/cli/dist/main.js" ~/.local/bin/osina
```

**Bump the version when you change the program** (`package.json` and
`src/version.ts`): `osina update` decides by the version.

## Sign in

```sh
osina login
osina login --level read --name ci --no-browser
osina login --with-token < key.txt
osina whoami
osina auth status
osina logout
```

`osina login` opens the browser on the page “Allow the program on this
computer to work on your behalf?”; the person presses “Allow” and the key comes
back to the program on this computer (a settings or decisions key needs the
password). Without a browser the program prints the link and picks up the key
by itself once the person presses “Allow”. An agent without a terminal signs in
in two calls: `osina login --no-wait --json` (exit code 12, the link is in
`error.details.url`; the person presses “Allow”, nothing to send back), then
`osina login --resume`, which waits for the press (up to 5 minutes; `--for 0`
checks once). `osina login --resume --code <code>` still works.
`osina skill install` teaches Claude Code or Codex to use the program.
A ready key (CI) goes only as a stream or in the `OSINA_TOKEN` variable, never
as an argument. The key is stored in the macOS Keychain on macOS and in a 0600
file in the config folder elsewhere (one line after the sign-in says where);
`--store keychain|file` chooses explicitly, `osina auth status` shows where the
key is.

## The agent's main path

```sh
osina guide
osina link <project>
osina task create --title "Request form" --from-file brief.md
osina task wait 3f9a1c07 --json
osina task view 3f9a1c07
osina task log 3f9a1c07 --follow --for 10m
osina task answer 3f9a1c07 --recommended
osina task say 3f9a1c07 "Here is the mockup" --attach ./mockup.png
osina contract view 3f9a1c07
osina contract approve 3f9a1c07 --dry-run
osina contract approve 3f9a1c07 --expect <state-token from task attention>
osina failure retry 3f9a1c07
```

`task wait` returns as soon as the task needs something: what (`kind`), who
decides (`who`: `agent` means the agent itself; `human-decision` means a human
decision, only on the person's instruction; `key-too-low` means a higher key
is needed; `browser-only` means browser only), what to read (`nextRead`) and
the decision commands (`nextDecide`: objects `{command, who, level}`, without
`--yes`). The exit code says the same without reading the fields: 0, the agent
may act; 11, a higher key is needed; 12, a human decision or browser only; 14,
the task is closed; `task attention` also gives 6, the task works on its own
and needs nothing.

## Help

- `osina --help` lists objects and service commands; `osina help <object>`
  lists actions; `osina help <command>` says what it does, which key it needs,
  whether it is a human decision, and gives an example.
- A typo in a command gives “Did you mean …”.
- Decisions are named the same at every gate: `approve` accepts, `return` sends
  back with comments. “View / change” pairs are `view` / `set`. Everything
  about a project is under `osina project`.
- How long to wait for a task is `--for`; `--timeout` is only the server
  response timeout.

## Experimental commands

Browser actions without a regular command are available as
`osina x <group> <action>` (list: `osina --help --all`). The body is
`--data '{…}'` or `--from-file`; the help does not say which fields to send;
names and fields will change, the response shape is not pinned (`--json` has
`"unpinned": true`).

```sh
osina x task revert-preview --task 3f9a1c07-0000-4000-8000-000000000001
```

## Output

- `--json` prints exactly one object on stdout:
  `{"ok":true,"data":…,"untrusted":[…]}` or
  `{"ok":false,"error":{"code","message","next","details"}}`.
- `untrusted` lists the `data` field paths with untrusted text (goals, criteria,
  PR descriptions, QA findings, failure texts, task and project titles, the
  feed): `contracts[].goal`; `["*"]` means the whole response is passed through
  from the server as is. For a person such text is printed in lines marked `│ `.
- Data goes to stdout, progress and errors to stderr.
- Dates are ISO (`2026-12-09 14:05`), numbers use the `en-US` format.
- The program does not accept a placeholder from a hint (`<comments>`, `<id>`):
  exit code 2.

## Exit codes

| Code | Meaning | What to do |
|---|---|---|
| 0 | Done | Go on |
| 1 | Unexpected error | Report it with the `--json` output |
| 2 | Invalid call | Fix the command (`osina help <command>`) |
| 3 | Refused on the merits | Read `error.next` |
| 4 | Not signed in or the key is invalid | Sign in again: `osina login` |
| 5 | Service unavailable | Retry later |
| 6 | The task works on its own / the wait ended | Wait again later |
| 7 | The program is outdated | `osina update` |
| 8 | Confirmation needed | Without a terminal, `--yes`, only with the person's consent |
| 9 | Not found | Check the id |
| 10 | Done, but the response was not read | Check the result, do not repeat blindly |
| 11 | The key lacks a right (another key level is needed) | Call the person or use a key of the needed level (`error.details.requiredLevel`) |
| 12 | A human decision or browser only | Call the person (`webUrl`) |
| 13 | Access denied, signing in will not help | Tell the person |
| 14 | The task is closed | Nothing to wait for |
| 130 | Interrupted (Ctrl-C) | A write may have gone through: check |

Error codes (`error.code`) are Latin words joined by hyphens; the table is
`packages/shared/src/cli-error-codes.ts` and `docs/osina-cli-commands.md`.

## Environment

| Variable | What it sets |
|---|---|
| `OSINA_TOKEN` | Access key; overrides the saved one |
| `OSINA_URL` | Osina server URL (the release build defaults to `https://app.osina.ai`; a build from source has no default) |
| `OSINA_PROJECT` | Default project |
| `OSINA_CONFIG_DIR` | Where to keep the settings (default `~/.config/osina`) |
| `NO_COLOR` | No color |

## For engineers

- Regular commands: `src/read-commands.ts`, `write-commands.ts`,
  `gate-commands.ts`, `decision-commands.ts`, `project-commands.ts`,
  `admin-commands.ts`, `service.ts`; their words are the stable action names
  (`CLI_MANUAL_ACTIONS` in `packages/shared/src/cli-surface.ts`).
  Experimental ones: `src/generated.ts`.
- English titles and reasons of the action table (for the program and the
  server's answers to a key): `packages/shared/src/cli-surface-en.ts`. The table
  itself stays in Russian: the Russian project documents are built from it.
- Everything the program assumes about the server is in `src/contract.ts`.
- A build from source (`dist/main.js`) has NO default server: without `--url`, `OSINA_URL` or a saved sign-in it refuses with exit code 2; only the release build (`scripts/bundle.mjs`) bakes in `https://app.osina.ai`, so always run development builds as `OSINA_URL=http://127.0.0.1:<port> OSINA_CONFIG_DIR=$(mktemp -d) node dist/main.js …`.
- Tests: `pnpm --filter @self/cli test` (a fake `node:http` server, no
  network); `hints.test.ts` checks that every hint and every example from
  `guide`, this file and the reference is accepted by the program;
  `english.test.ts` checks that the program output has no Cyrillic.
- End-to-end check against a real server: `pnpm test:e2e:cli` from the root.

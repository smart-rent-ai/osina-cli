# osina — Osina from the terminal

`osina` is the command-line program for [Osina](https://app.osina.ai). Through
it a person, or the person's own agent (Claude Code, Codex, a script), does in
Osina the same things the person does in the browser: creates tasks, reads the
task feed, answers the Manager, looks at pull requests, accepts gates. Nothing
beyond that.

This repository holds the **complete source** of the program that
`app.osina.ai` hands out, so you can read exactly what you run and check that
the file you downloaded is built from it.

## Install

Node.js 22 or newer is required.

```sh
curl -fsSL https://app.osina.ai/cli/install.sh | sh
```

The script downloads one file, checks its checksum and puts it in
`~/.local/bin/osina`. Update with `osina update`.

To let an agent connect on its own, give it this prompt:

> Connect me to Osina: read https://app.osina.ai/cli/agent.md and follow the
> steps. When you need my confirmation, send me the link.

## What the program can and cannot do

- It acts **on your behalf, with your rights**, using an access key (`osk_…`)
  that you approve in the browser (`osina login`). The key lives on your
  computer: in the macOS Keychain on macOS, elsewhere in a file only you can
  read.
- Keys have a level: read, work, settings, decisions. A work key cannot make
  your decisions (gates, merging); the program says so and asks you instead.
- It talks only to the Osina server you signed in to. It sends no telemetry.
- Every action made with a key is shown in the task feed as done through
  Osina CLI.

Full command reference: `osina help`, the agent's guide: `osina guide`, the
details: [`packages/cli/README.md`](packages/cli/README.md).

## Check that the served program is built from this source

```sh
git clone https://github.com/smart-rent-ai/osina-cli && cd osina-cli
./verify.sh
```

`verify.sh` downloads the program from `app.osina.ai`, rebuilds it from this
checkout with the same release time and compares the bytes. Each commit in this
repository says which version and build it produces (`osina 0.14.11, build
…`); if the server runs another build, the script tells you which commit to
check out.

## Build from source

```sh
pnpm install
pnpm build          # the one-file program: packages/cli/dist/bundle/osina.mjs
pnpm test
```

## Layout

- `packages/cli` — the program.
- `packages/shared` — rules shared with the Osina server: the list of actions
  and their rights, error and exit codes, what a task needs from a person.
  The program includes them; they are here so the source is complete.

Comments in the code are partly in Russian: the program is developed together
with the Osina server in one repository, and this repository is published from
it automatically. Each commit names its source commit.

## Reporting a problem

Bugs and questions: [issues](https://github.com/smart-rent-ai/osina-cli/issues).
Security problems: please report privately through
[GitHub security advisories](https://github.com/smart-rent-ai/osina-cli/security/advisories/new),
not in a public issue.

## License

[MIT](LICENSE).

/**
 * Справочник команд `docs/osina-cli-commands.md` — собирается из самой
 * программы (ревью дизайна 08.12, находка 10): только то, что программа умеет
 * сейчас, теми же словами, что `osina help <команда>`. Тест `reference.test.ts`
 * сверяет файл со сборкой; обновить файл — `pnpm --filter @self/cli docs`.
 */
import { CLI_ERROR_CODES, CLI_EXIT, CLI_EXIT_MEANING, CLI_EXIT_MEANING_RU, CLI_EXIT_TABLE_HEAD_RU, CLI_SURFACE, cliErrorExitText, cliNamesOf } from "@self/shared"
import { COMMON_FLAGS, URL_FLAG_HELP_REFERENCE, type Command, type FlagSpec } from "./command.js"
import { forPeople, isExperimental, levelBadge } from "./help.js"
import { allCommands } from "./run.js"
import { CLI_VERSION } from "./version.js"

const GROUP_TITLE: Readonly<Record<string, string>> = {
  "": "Sign-in and service",
  task: "Tasks: view, drive, decide",
  contract: "Gate 1: contract",
  pr: "Gate 2: PR",
  check: "Gate 3: check",
  failure: "Failures",
  project: "Project: settings, launch, acceptance, connections",
  admin: "Administration (view only)",
}

const ORDER = ["", "task", "contract", "pr", "check", "failure", "project", "admin"]

const groupOf = (c: Command): string => (c.words.length === 1 || c.words[0] === "auth" ? "" : (c.words[0] ?? ""))

const flagRow = (f: FlagSpec): string =>
  `| \`--${f.name}${f.value === undefined ? "" : ` ${f.value}`}\`${f.short === undefined ? "" : ` (\`-${f.short}\`)`} | ${f.help.replace(/\|/g, "\\|")} |`

const commandSection = (c: Command): string => {
  const name = ["osina", ...c.words].join(" ")
  const details = forPeople(c.details())
  return [
    `### \`${name}\``,
    "",
    `${c.summary}.${levelBadge(c) === null ? "" : ` Key: [${levelBadge(c) ?? ""}].`}`,
    "",
    "```text",
    `${name}${c.args === undefined ? "" : ` ${c.args}`} [flags]`,
    "```",
    ...(details === "" ? [] : ["", ...details.split("\n").map((l) => `${l}  `)]),
    "",
    "```sh",
    ...c.examples,
    "```",
    ...(c.flags.length === 0 ? [] : ["", "| Flag | What it sets |", "|---|---|", ...c.flags.map(flagRow)]),
  ].join("\n")
}

const cell = (t: string): string => t.replace(/\|/g, "\\|")

/**
 * Таблица кодов завершения с реакцией агента — из `CLI_EXIT_MEANING`. Русская
 * (`"ru"`, из `CLI_EXIT_MEANING_RU`) — для проектного документа `docs/osina-cli.md`.
 */
export const exitCodesTable = (lang: "en" | "ru" = "en"): string => {
  const meaning = lang === "ru" ? CLI_EXIT_MEANING_RU : CLI_EXIT_MEANING
  const head = lang === "ru" ? CLI_EXIT_TABLE_HEAD_RU : "| Code | Meaning | What the calling agent does |"
  return [head, "|---|---|---|", ...Object.values(CLI_EXIT).map((e) => `| ${e} | ${cell(meaning[e].title)} | ${cell(meaning[e].agent)} |`)].join("\n")
}

/** Таблица всех кодов отказов: код завершения, смысл, что делать — из `CLI_ERROR_CODES`. */
export const errorCodesTable = (): string =>
  [
    "| `error.code` | Exit code | Stable | Meaning | What to do |",
    "|---|---|---|---|---|",
    // Стабильные — первыми (оценка 3, п. 12); остальные могут меняться.
    ...Object.entries(CLI_ERROR_CODES)
      .sort(([a, x], [b, y]) => (x.stable === y.stable ? a.localeCompare(b) : x.stable === true ? -1 : 1))
      .map(([code, i]) => `| \`${code}\` | ${cliErrorExitText(i)} | ${i.stable === true ? "stable" : "may change"} | ${cell(i.meaning)} | ${cell(i.next)} |`),
  ].join("\n")

/** Сколько действий таблицы закреплены строгим видом ответа (`pinned`) — одно число на весь документ. */
export const pinnedCount = (): number => CLI_SURFACE.filter((r) => r.kind === "key" && r.pinned).length

export const commandsReference = (): string => {
  const all = allCommands()
  const manual = all.filter((c) => !isExperimental(c))
  const experimental = all.filter(isExperimental)
  const keyActions = CLI_SURFACE.flatMap((r) => (r.kind === "key" ? cliNamesOf(r) : []))
  const groups = ORDER.filter((g) => manual.some((c) => groupOf(c) === g))
  return [
    "# Osina CLI: command reference",
    "",
    "<!-- This file is generated from the program: pnpm --filter @self/cli docs. Do not edit by hand; a test compares it with the program. -->",
    "",
    `The \`osina\` program ${CLI_VERSION}. All regular commands, in the same words as \`osina help <command>\`.`,
    "Principles, key levels, the server contract and open questions (in Russian): `docs/osina-cli.md`. Terms: `packages/cli/GLOSSARY.md`.",
    "",
    "## Summary",
    "",
    `- Regular commands: ${manual.length}. Experimental (\`osina x <group> <command>\`): ${experimental.length}.`,
    `- Key actions in the action table: ${keyActions.length}; with a strict (pinned) response shape: ${pinnedCount()}.`,
    "- A task is an argument: the full id or its first 8 characters. A project is `--project`, `OSINA_PROJECT` or the folder link (`osina link`).",
    "- Gate decisions: `approve` accepts, `return` sends back with comments. “View / change” is `view` / `set`.",
    "- How long to wait for a task is `--for`; `--timeout` is only the server response timeout.",
    "- A human decision without a terminal needs `--yes` (otherwise exit code 8) and `--expect <state-token>` (otherwise exit code 2): for a task, from `osina task attention`; for a project, from `osina project view`. This holds for every decision, including `osina x <group> <command>` and `osina api`.",
    "",
    "## Text in commands",
    "",
    "One rule (evaluation 4, item 11): a command's text goes as the second argument or with `--from-file <file>` (`-` reads stdin), never both.",
    "Named text flags exist only where a command takes two different texts.",
    "",
    "| Where | How the text goes | Why |",
    "|---|---|---|",
    "| Comments, notes, instructions, messages (`contract/pr/check/task return`, `pr/check approve`, `check decide`, `task ssh-request deny`, `task conflict return/to-developer`, `failure fix`, `task say`, `task answer`) | second argument or `--from-file <file>` | one text per command |",
    "| `task create` | `--title <text>` and the brief: `--brief <text>` or `--from-file <file>` | two different texts: the title and the brief |",
    "| `project ssh add` | the key: `--from-file <file>` only; `--note <text>` — what the access is for | two texts, one of them a secret (never an argument) |",
    "| `project acceptance set` | `--note <text>` (repeatable) | a list of special instructions, not one text |",
    "| Secrets (`project secret add`, keys) | `--from-file <file>` only | an argument is visible in the process list |",
    "| `project attachment add` | `--file <file>` | a file to upload as is, not text |",
    "| `osina api`, `osina x <group> <command>` | `--data <JSON|@file>` or `--from-file <file>` | a JSON request body, not text |",
    "",
    "## Common flags",
    "",
    "| Flag | What it sets |",
    "|---|---|",
    // Справочник собирается из исходников, а читают его про выпущенную программу: у --url — адрес по
    // умолчанию «той сборки, что у вас» (osina version его показывает), без сборочного адреса (Д6).
    ...COMMON_FLAGS.map((f) => (f.name === "url" ? { ...f, help: URL_FLAG_HELP_REFERENCE } : f)).map(flagRow),
    "",
    "## Exit codes",
    "",
    exitCodesTable(),
    "",
    ...groups.flatMap((g) => [`## ${GROUP_TITLE[g] ?? g}`, "", ...manual.filter((c) => groupOf(c) === g).flatMap((c) => [commandSection(c), ""])]),
    "## Error codes",
    "",
    `All \`error.code\` values (${Object.keys(CLI_ERROR_CODES).length}) are the same for the server and the program: Latin words joined by hyphens. A refusal that arrives without its own hint gets the hint from this table.`,
    "",
    errorCodesTable(),
    "",
    "## Experimental commands",
    "",
    "The other browser actions: `osina x <the action name words>` (a dot becomes a space). Names and fields will change,",
    "the response shape is not pinned (`\"unpinned\": true`), the body is `--data '<JSON>'` or `--from-file <file>`. The list with levels: `osina --help --all`.",
    "",
    "```sh",
    "osina x task revert-preview --task 3f9a1c07-0000-4000-8000-000000000001",
    "```",
    "",
  ].join("\n")
}

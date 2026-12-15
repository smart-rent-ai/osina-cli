/** Точка входа без побочных эффектов: разобрать аргументы, выполнить команду, вернуть код завершения. */
import { COMMON_FLAGS, findCommand, flagBool, parseCommandArgs, type Command, type FlagSpec } from "./command.js"
import { cachedKeyFor, findToken, readConfig } from "./config.js"
import { CliError, EXIT, usageError } from "./errors.js"
import { generatedCommand, keyActions } from "./generated.js"
import { commandHelp, groupHelp, HELP_TOPICS, suggestCommands, topHelp } from "./help.js"
import type { Io } from "./io.js"
import { asCliError, Output } from "./output.js"
import { READ_COMMANDS } from "./read-commands.js"
import { GATE_COMMANDS } from "./gate-commands.js"
import { PROJECT_COMMANDS } from "./project-commands.js"
import { HANDWRITTEN_ACTIONS, SERVICE_COMMANDS } from "./service.js"
import { dryRunText, genericDryRun, writesNothing } from "./dry-run.js"
import { CLI_VERSION } from "./version.js"
import { WRITE_COMMANDS } from "./write-commands.js"
import { DECISION_COMMANDS } from "./decision-commands.js"
// Администрирование — только просмотр (С9).
import { ADMIN_COMMANDS } from "./admin-commands.js"

/** Все команды: служебные и сгенерированные из таблицы (кроме действий, у которых есть ручная команда). */
export const allCommands = (): readonly Command[] => [
  ...SERVICE_COMMANDS,
  ...READ_COMMANDS,
  ...WRITE_COMMANDS,
  ...GATE_COMMANDS,
  ...DECISION_COMMANDS,
  ...PROJECT_COMMANDS,
  ...ADMIN_COMMANDS,
  ...keyActions()
    .filter((a) => !HANDWRITTEN_ACTIONS.has(a.name))
    .map(generatedCommand),
]

const SERVICE_WORDS: ReadonlySet<string> = new Set(SERVICE_COMMANDS.map((c) => c.words.join(" ")))

/** Общие флаги, которые не мешают показать справку или версию. */
const PRESENTATION_FLAGS: ReadonlySet<string> = new Set(["--json", "--quiet", "-q", "--no-color"])
const HELP_WORDS: ReadonlySet<string> = new Set(["--help", "-h", "help"])

/** Заглушка из подсказки: `<замечания>`, `<id>`, `"<что не сошлось>"` — целиком в угловых скобках. */
const PLACEHOLDER_RE = /^\s*<[^<>]{1,60}>\s*$/

/**
 * Заглушку из подсказки программа не принимает за настоящий текст или id
 * (ревью дизайна 08.12, находка 11): агент, скопировавший подсказку как есть,
 * получает код 2, а не «замечания» вида «<замечания>» в ленте задачи.
 */
const assertNoPlaceholders = (name: string, values: Readonly<Record<string, unknown>>, positionals: readonly string[]): void => {
  const flagged = Object.entries(values).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x] as const) : [[k, v] as const]))
  const bad =
    positionals.find((p) => PLACEHOLDER_RE.test(p)) ??
    flagged.flatMap(([k, v]) => (typeof v === "string" && (PLACEHOLDER_RE.test(v) || PLACEHOLDER_RE.test(v.slice(v.indexOf("=") + 1))) ? [`--${k}`] : []))[0]
  if (bad === undefined) return
  throw new CliError({
    code: "placeholder-text",
    exit: EXIT.usage,
    message: `A placeholder from a hint was passed instead of a value (${bad.startsWith("--") ? bad : bad.trim()}); the command did nothing`,
    next: `Put the real text or id in place of <…>. Help: osina help ${name}`,
  })
}

/**
 * Слова неизвестной команды для сообщения — БЕЗ значений аргументов (живой
 * проход 10.12): известное начало имени и следующее слово, только если оно
 * есть в словаре команд; остальное — «…». Значение аргумента (id, текст,
 * случайно секрет) в сообщение не попадает, как и в отказе разбора.
 */
export const commandWordsOf = (commands: readonly Command[], typed: readonly string[]): string => {
  let n = 0
  while (n < typed.length && commands.some((c) => c.words.length > n && typed.slice(0, n + 1).every((w, i) => c.words[i] === w))) n++
  const vocabulary = new Set(commands.flatMap((c) => c.words))
  const next = typed[n]
  const shown = [...typed.slice(0, n), ...(next !== undefined && vocabulary.has(next) ? [next] : [])]
  return shown.length < typed.length ? [...shown, "…"].join(" ") : shown.join(" ")
}

/** Общие флаги по имени (`--json`, `-q`, `--url` …) — для разбора строки до команды. */
const COMMON_BY_NAME: ReadonlyMap<string, FlagSpec> = new Map(COMMON_FLAGS.flatMap((f) => [[`--${f.name}`, f] as const, ...(f.short === undefined ? [] : [[`-${f.short}`, f] as const])]))

/**
 * ОБЩИЕ ФЛАГИ В ЛЮБОМ МЕСТЕ СТРОКИ (оценка 4, п. 6): `osina --json whoami`,
 * `osina -q task list`, `osina --url … whoami` — то же, что с флагами после
 * команды. Общие флаги перед первым словом команды переносятся в конец (у
 * строкового — вместе со значением); остальное не трогается.
 */
export const hoistCommonFlags = (argv: readonly string[]): readonly string[] => {
  const lead: string[] = []
  let i = 0
  while (i < argv.length) {
    const a = argv[i] ?? ""
    const f = COMMON_BY_NAME.get(a.split("=", 1)[0] ?? "")
    if (f === undefined) break
    lead.push(a)
    i++
    if (f.type === "string" && !a.includes("=") && i < argv.length) {
      lead.push(argv[i] ?? "")
      i++
    }
  }
  return lead.length === 0 || i >= argv.length ? argv : [...argv.slice(i), ...lead]
}

export const run = async (rawArgv: readonly string[], io: Io): Promise<number> => {
  const argv = hoistCommonFlags(rawArgv)
  const json = argv.includes("--json")
  const out = new Output(io, { json, quiet: argv.includes("--quiet") || argv.includes("-q"), noColor: argv.includes("--no-color") })
  io.onInterrupt(() =>
    out.finalFailure(
      new CliError({
        code: "interrupted",
        exit: EXIT.interrupted,
        message: "Interrupted (Ctrl-C)",
        next: "If the command changed something, the write may already have reached the server and run: check the result with a view command and do not repeat blindly",
      }),
    ),
  )
  /** Справка: человеку — текстом, с `--json` — одним объектом. */
  const help = (text: string): number => {
    if (out.json) out.jsonOk({ help: text }, false)
    else out.data(text)
    return EXIT.ok
  }
  const commands = allCommands()
  try {
    const core = argv.filter((a) => !PRESENTATION_FLAGS.has(a))
    const all = core.includes("--all")
    const bare = core.filter((a) => a !== "--all")
    if (bare.length === 0 || (bare.length === 1 && HELP_WORDS.has(bare[0] ?? ""))) return help(topHelp(commands, SERVICE_WORDS, all))
    if (bare.length === 1 && bare[0] === "--version") {
      if (out.json) out.jsonOk({ version: CLI_VERSION }, false)
      else out.data(`osina ${CLI_VERSION}`)
      return EXIT.ok
    }
    // `osina help <команда>` — то же, что `osina <команда> --help`.
    const target = bare[0] === "help" ? bare.slice(1) : null
    // Темы справки, которые не команды: concepts, errors, exit-codes (оценка 3, п. 9, 13).
    const topic = target !== null && target.length === 1 ? HELP_TOPICS[target[0] ?? ""] : undefined
    if (topic !== undefined) return help(topic())
    const words = target ?? argv
    const found = findCommand(commands, words)
    if (found === null) {
      const typed = words.filter((a) => !a.startsWith("-"))
      // Начало имени нескольких команд — список этих команд (`osina task`, `osina x task`).
      for (let n = typed.length; n >= 1; n--) {
        const prefix = typed.slice(0, n)
        const known = commands.some((c) => c.words.length > n && prefix.every((w, i) => c.words[i] === w))
        if (!known) continue
        if (n === typed.length || target !== null) return help(groupHelp(prefix, commands))
        break
      }
      const like = suggestCommands(commands, typed)
      throw new CliError({
        code: "unknown-command",
        exit: EXIT.usage,
        message: `No command “osina ${commandWordsOf(commands, typed)}”`,
        next: like.length > 0 ? `Did you mean: ${like.map((c) => `osina ${c}`).join(", ")}` : "List of commands: osina --help",
      })
    }
    if (target !== null) return help(commandHelp(found.command, all))
    // `--help --all` — справка для инженера: с адресами запросов.
    if (all && (found.rest.includes("--help") || found.rest.includes("-h"))) return help(commandHelp(found.command, true))
    const { values, positionals } = parseCommandArgs(found.command, found.rest)
    if (flagBool(values, "help")) return help(commandHelp(found.command))
    const name = found.command.words.join(" ")
    assertNoPlaceholders(name, values, positionals)
    // Пустой отпечаток (`--expect ""`) — неверный вызов, а не «состояние
    // изменилось» (живой проход 10.12, Д5): сверять нечего, перечитывать незачем.
    const expectGiven = values.expect
    if (typeof expectGiven === "string" && expectGiven.trim() === "") {
      throw new CliError({
        code: "expect-empty",
        exit: EXIT.usage,
        message: "The state token is empty (--expect \"\"); the command did nothing",
        next: "Take the state token from the expect field: osina task attention <task> (task decisions) or osina project view <project> (project decisions)",
      })
    }
    if (flagBool(values, "dry-run") && found.command.supportsDryRun !== true) {
      // Изменяющая команда без своего пробного запуска — общий: что ушло бы,
      // уровень, обратимость, какие флаги потребует настоящий (оценка 3, п. 10).
      // Уровень сохранённого ключа (прошлый `whoami`/вход) — без сети: пробный
      // запуск скажет, откажет ли настоящий кодом 11 (живой проход 15.12).
      const token = await findToken(io).catch(() => null)
      const keyLevel = token === null ? null : (cachedKeyFor(await readConfig(io), token.token)?.level ?? null)
      const plan = genericDryRun(found.command, values, keyLevel)
      if (plan !== null) {
        if (out.json) out.jsonOk(plan, false)
        else out.data(dryRunText(plan))
        return EXIT.ok
      }
      throw usageError(
        writesNothing(found.command)
          ? `“osina ${name}” only reads: it changes nothing, so there is nothing to dry-run; run it without --dry-run`
          : `“osina ${name}” has no dry run (--dry-run); the command did nothing`,
        name,
        "dry-run-unsupported",
      )
    }
    const config = await readConfig(io)
    return await found.command.run({ io, out, config, values, positionals, command: found.command })
  } catch (e) {
    return out.failure(asCliError(e))
  }
}

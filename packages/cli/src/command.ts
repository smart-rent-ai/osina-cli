/**
 * Команда программы и разбор аргументов.
 *
 * Разбор — встроенный `node:util` `parseArgs` (Node 22), без зависимостей:
 * программа ставится одним файлом с сервера, и каждая зависимость — лишний
 * код в цепочке поставки. Сверху — только выбор команды по первым словам
 * (`osina task create …`), справка и проверка числа позиционных аргументов.
 */
import { parseArgs } from "node:util"
import type { Config } from "./config.js"
import { CliError, EXIT, type ExitCode, usageError } from "./errors.js"
import type { Io } from "./io.js"
import type { Output } from "./output.js"
import { CLI_DEFAULT_SERVER } from "./version.js"

export interface FlagSpec {
  readonly name: string
  readonly short?: string
  readonly type: "string" | "boolean"
  readonly multiple?: boolean
  /** Заглушка значения в справке: `<файл>`. */
  readonly value?: string
  readonly help: string
}

export type FlagValues = Readonly<Record<string, string | boolean | readonly (string | boolean)[] | undefined>>

export interface Ctx {
  readonly io: Io
  readonly out: Output
  readonly config: Config
  readonly values: FlagValues
  readonly positionals: readonly string[]
  readonly command: Command
}

export interface Command {
  /** Слова команды после `osina`: `["task", "create"]`. */
  readonly words: readonly string[]
  /** Одна строка: что делает. */
  readonly summary: string
  /** Флаги команды (общие добавляются сами). */
  readonly flags: readonly FlagSpec[]
  /** Позиционные аргументы для строки «Вызов»: `<метод> <путь>`. */
  readonly args?: string
  readonly maxPositionals: number
  /** Действие таблицы, которое делает команда (у служебных — нет или `whoami`). */
  readonly action?: string
  /** Горячее ли действие команды (для пометки `*` в списках; у решений человека звёздочки нет). */
  readonly hot?: boolean
  /**
   * Другие действия таблицы, которые команда может выполнить (составные
   * команды: просмотр и правка, ключ и SSH). Пометка уровня в справке
   * считается по таблице из `action` и `actions` — руками не пишется
   * (оценка 3, п. 5).
   */
  readonly actions?: readonly string[]
  /** Подробная справка без строки «Вызов» и без флагов. */
  readonly details: () => string
  /**
   * Понимает ли команда `--dry-run`. Остальные получают код 2
   * `dry-run-unsupported` ещё до запуска (проверка — одна, в `run.ts`).
   */
  readonly supportsDryRun?: boolean
  /**
   * Запросы, которые по этим флагам отправит настоящий запуск, с телами — для
   * общего пробного запуска (`dry-run.ts`): поля тела поднимают уровень
   * (`--repo` у `project create` требует «настроек»; живой проход 15.12).
   * Нет — действия команды с пустым телом, отправится одно из них.
   */
  readonly dryRunRequests?: (values: FlagValues) => readonly { readonly action: string; readonly body: unknown }[]
  /** Примеры вызова (каждый разбирается программой — проверяет тест). */
  readonly examples: readonly string[]
  readonly run: (ctx: Ctx) => Promise<ExitCode>
}

/**
 * Описание `--url` называет адрес по умолчанию ЭТОЙ сборки (живой проход 10.12,
 * Д6): сборщик выпуска вшивает свой адрес (`scripts/bundle.mjs`), и справка не
 * должна обещать другой; у сборки из исходников адреса по умолчанию нет.
 */
export const urlFlagHelp = (defaultServer: string | null): string =>
  `Osina server URL (otherwise OSINA_URL, then the one saved at sign-in, then ${defaultServer === null ? "nothing: a development build has no default" : `this build's default ${defaultServer}`})`

/** `--url` в справочнике (собран из исходников, читают про выпущенную программу): адрес — тот, что вшит в сборку. */
export const URL_FLAG_HELP_REFERENCE =
  "Osina server URL (otherwise OSINA_URL, then the one saved at sign-in, then the default built into the release build: osina version --offline shows it; a development build has none)"

export const COMMON_FLAGS: readonly FlagSpec[] = [
  { name: "json", type: "boolean", help: "Exactly one JSON object on stdout: {ok,data} or {ok:false,error}" },
  { name: "yes", short: "y", type: "boolean", help: "Confirm the action in advance (without a terminal and without --yes: exit code 8)" },
  { name: "dry-run", type: "boolean", help: "Send nothing: show what would be sent, the key level, whether it can be undone and what the real run needs (every command that changes something; a read-only command: exit code 2)" },
  { name: "quiet", short: "q", type: "boolean", help: "No progress messages" },
  { name: "no-color", type: "boolean", help: "No color (same as NO_COLOR)" },
  { name: "url", type: "string", value: "<url>", help: urlFlagHelp(CLI_DEFAULT_SERVER) },
  { name: "timeout", type: "string", value: "<duration>", help: "How long to wait for the server response, with retries: 90s, 5m (default 60s)" },
  { name: "idempotency-key", type: "string", value: "<key>", help: "Repeat a write that broke off (exit code 10) with the key from error.details.idempotencyKey: the server will not run it twice. A write that broke off is retried with its key automatically" },
  { name: "help", short: "h", type: "boolean", help: "Help" },
]

/** Найти команду по первым словам: самое длинное совпадение. */
export const findCommand = (
  commands: readonly Command[],
  argv: readonly string[],
): { readonly command: Command; readonly rest: readonly string[] } | null => {
  let best: Command | null = null
  for (const c of commands) {
    if (c.words.length > argv.length) continue
    if (!c.words.every((w, i) => argv[i] === w)) continue
    if (best === null || c.words.length > best.words.length) best = c
  }
  return best === null ? null : { command: best, rest: argv.slice(best.words.length) }
}

type ParseOptions = Record<string, { type: "string" | "boolean"; short?: string; multiple?: boolean }>

/** Похоже на имя флага — его можно назвать в отказе. */
const FLAG_NAME_RE = /^--?[a-z][a-z0-9-]{0,40}$/

/**
 * Текст отказа разбора БЕЗ текста аргументов: сообщение `parseArgs` повторяет
 * аргумент целиком (а это бывает секрет, переданный по ошибке аргументом —
 * например приватный ключ `-----BEGIN …`). Называется только имя флага, если
 * аргумент на него похож, и флаги самой команды, упомянутые в сообщении.
 */
export const parseErrorText = (msg: string, args: readonly string[], known: readonly string[]): string => {
  const bad = args.find((a) => a.startsWith("-") && msg.includes(`'${a}'`)) ?? args.find((a) => a.startsWith("-") && a.length > 1 && msg.includes(a))
  if (bad !== undefined) {
    const flag = bad.split("=", 1)[0] ?? ""
    return FLAG_NAME_RE.test(flag) ? `unknown flag ${flag}` : "an argument starts with “-”; the text is not shown, it may be a secret"
  }
  const flags = known.filter((k) => msg.includes(`--${k} `) || msg.includes(`--${k}'`) || msg.includes(`--${k}=`))
  return flags.length > 0
    ? `error in flag ${flags.map((f) => `--${f}`).join(", ")} (no value, or the value starts with “-”; the text is not shown)`
    : "the arguments could not be parsed (the text is not shown, it may be a secret)"
}

/** Разобрать флаги и позиционные аргументы команды. Ошибка — код 2. */
export const parseCommandArgs = (
  command: Command,
  rest: readonly string[],
): { readonly values: FlagValues; readonly positionals: readonly string[] } => {
  const options: ParseOptions = {}
  for (const f of [...COMMON_FLAGS, ...command.flags]) {
    options[f.name] = { type: f.type, ...(f.short === undefined ? {} : { short: f.short }), ...(f.multiple === true ? { multiple: true } : {}) }
  }
  const name = command.words.join(" ")
  let values: FlagValues
  let positionals: readonly string[]
  try {
    const parsed = parseArgs({ args: [...rest], options, allowPositionals: true, strict: true })
    values = parsed.values
    positionals = parsed.positionals
  } catch (e) {
    throw usageError(`Invalid call: ${parseErrorText(e instanceof Error ? e.message : String(e), rest, Object.keys(options))}`, name)
  }
  if (values.help !== true && positionals.length > command.maxPositionals) {
    // Только число: лишним аргументом часто оказывается секрет (ALL-73, ревью С7–С8).
    const extra = positionals.length - command.maxPositionals
    throw usageError(`Extra arguments: ${extra} (the text is not shown, it may be a secret)`, name)
  }
  return { values, positionals }
}

export const flagString = (values: FlagValues, name: string): string | undefined => {
  const v = values[name]
  return typeof v === "string" ? v : undefined
}

export const flagBool = (values: FlagValues, name: string): boolean => values[name] === true

export const flagList = (values: FlagValues, name: string): readonly string[] => {
  const v = values[name]
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string")
  return typeof v === "string" ? [v] : []
}

/** `90s`, `5m`, `2h` или число секунд → миллисекунды. */
export const parseDuration = (raw: string): number => {
  const m = /^(\d+)(ms|s|m|h)?$/.exec(raw.trim())
  if (m === null) {
    throw new CliError({ code: "invalid-args", exit: EXIT.usage, message: `Invalid duration: ${raw}`, next: "Example: --timeout 90s, --timeout 5m" })
  }
  const n = Number(m[1])
  if (n <= 0) {
    throw new CliError({ code: "invalid-args", exit: EXIT.usage, message: `The duration must be greater than zero: ${raw}`, next: "Example: --timeout 90s, --timeout 5m" })
  }
  const unit = m[2] ?? "s"
  const factor = unit === "ms" ? 1 : unit === "s" ? 1000 : unit === "m" ? 60_000 : 3_600_000
  return n * factor
}

export const DEFAULT_TIMEOUT_MS = 60_000

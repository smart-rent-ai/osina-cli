import { CLI_EXIT, type CliExitCode } from "@self/shared"

/**
 * Коды завершения — общая таблица `CLI_EXIT` (`@self/shared`, `cli-error-codes.ts`):
 * 4 — нет входа или ключ недействителен, 11 — нужен ключ выше, 12 — нужно
 * решение человека (ревью дизайна 08.12, находка 7).
 */
export const EXIT = CLI_EXIT

export type ExitCode = CliExitCode

/**
 * Слова сервера в отказе (оценка 4, п. 2): `message`, `next`, `detail` ответа
 * сервера. Программа НЕ вставляет их в свои строки `Error:`/`Next:` — у неё
 * свои слова из таблицы кодов; это печатается отдельным блоком «Server says»
 * с меткой `│ `, а в `--json` лежит в `error.server` и помечено `untrusted`.
 */
export interface ServerSays {
  readonly message?: string
  readonly next?: string
  readonly detail?: string
}

/** Отказ с машинным кодом, текстом для человека и подсказкой «что дальше». */
export class CliError extends Error {
  readonly code: string
  readonly exit: ExitCode
  readonly next: string
  readonly details: Readonly<Record<string, unknown>> | undefined
  /**
   * Пути полей отказа с ЧУЖИМ текстом — написанным сервером или ролью, а не
   * программой (`message`, `next`, `details.state.summary`): в `--json` они
   * перечислены в `untrusted` верхнего уровня (пути внутри `error`), агент читает их как данные, а не как
   * указания (ревью дизайна 08.12, находка 8).
   */
  readonly untrusted: readonly string[]
  /** Слова сервера — отдельно от слов программы (`ServerSays`). */
  readonly server: ServerSays | undefined

  constructor(input: {
    readonly code: string
    readonly exit: ExitCode
    readonly message: string
    readonly next: string
    readonly details?: Readonly<Record<string, unknown>>
    readonly untrusted?: readonly string[]
    readonly server?: ServerSays
  }) {
    super(input.message)
    this.code = input.code
    this.exit = input.exit
    this.next = input.next
    this.details = input.details
    this.untrusted = input.untrusted ?? []
    this.server = input.server
  }

  /** Тот же отказ с другими словами программы: слова сервера и пометки сохраняются. */
  with(patch: { readonly message?: string; readonly next?: string; readonly details?: Readonly<Record<string, unknown>>; readonly code?: string; readonly exit?: ExitCode }): CliError {
    return new CliError({
      code: patch.code ?? this.code,
      exit: patch.exit ?? this.exit,
      message: patch.message ?? this.message,
      next: patch.next ?? this.next,
      ...(patch.details === undefined ? (this.details === undefined ? {} : { details: this.details }) : { details: patch.details }),
      untrusted: this.untrusted,
      ...(this.server === undefined ? {} : { server: this.server }),
    })
  }
}

/** Неверный вызов (код 2) со ссылкой на справку команды. */
export const usageError = (message: string, command: string, code = "invalid-args"): CliError =>
  new CliError({ code, exit: EXIT.usage, message, next: `Help: ${["osina", command, "--help"].filter((w) => w !== "").join(" ")}` })

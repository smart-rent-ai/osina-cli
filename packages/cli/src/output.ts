/**
 * Вывод. Правила (`docs/osina-cli.md`, принципы 1, 2, 5):
 *  - данные — в stdout, сообщения о ходе работы и ошибки для человека — в stderr;
 *  - с `--json` — ровно один объект в stdout: `{ok:true,data,untrusted}` или
 *    `{ok:false,error:{code,message,next,…},untrusted}`; у незакреплённых
 *    ответов ещё `"unpinned": true`. `untrusted` — всегда на верхнем уровне,
 *    пути — внутри `data` (успех) или `error` (отказ);
 *  - цвет только в терминале и без `NO_COLOR` / `--no-color`;
 *  - ключ доступа не печатается никогда: всё, что уходит в stdout и stderr,
 *    проходит вымарывание (известный ключ и всё, что похоже на `osk_…`);
 *  - текст человеку очищается от управляющих последовательностей терминала:
 *    в нём бывают тексты сервера (ответ text/*, error.message, имя ключа), и
 *    они не должны перекрашивать, стирать или переименовывать терминал.
 */
import { TOKEN_ANYWHERE_RE, TOKEN_SPLIT_RE } from "./contract.js"
import { CliError, EXIT, type ExitCode, type ServerSays } from "./errors.js"
import type { Io } from "./io.js"

export interface OutputOptions {
  readonly json: boolean
  readonly quiet: boolean
  readonly noColor: boolean
}

const MASK = "osk_…"

/** Убрать управляющие последовательности (ESC …, OSC, CSI) и управляющие знаки, кроме перевода строки и табуляции. */
export const stripControl = (text: string): string =>
  text
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?/g, "")
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\u001b[@-_]?/g, "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "")

/** Знаки смены направления письма: переставляют текст на экране, в данных им не место. */
const BIDI_RE = /[\u202a-\u202e\u2066-\u2069]/g

/**
 * Строки значения JSON — без управляющих знаков и знаков смены направления
 * (оценка дизайна 09.12, п. 7): `--json` читает и человек в терминале, и агент,
 * которому управляющая последовательность в «данных» не нужна никогда.
 */
export const cleanJson = (v: unknown): unknown => {
  if (typeof v === "string") return stripControl(v).replace(BIDI_RE, "")
  if (Array.isArray(v)) return v.map(cleanJson)
  if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [stripControl(k), cleanJson(x)]))
  return v
}

/**
 * Есть ли в значении путь вида `a.b[].c` (хотя бы у одного элемента списка)
 * с непустым значением. Пометка `untrusted` называет только пути, которые в
 * ответе ЕСТЬ (оценка 3, п. 2): агенту не нужно гадать, что значит путь к
 * полю, которого нет.
 */
export const pathExists = (v: unknown, path: string): boolean => {
  if (path === "*" || path === "") return v !== undefined && v !== null
  const m = /^([^.[\]]+)(\[\])?(?:\.(.*))?$/.exec(path)
  if (m === null || typeof v !== "object" || v === null || Array.isArray(v)) return false
  const x = (v as Readonly<Record<string, unknown>>)[m[1] ?? ""]
  if (x === undefined || x === null) return false
  const rest = m[3] ?? ""
  if (m[2] === "[]") return Array.isArray(x) && x.some((e) => (rest === "" ? e !== undefined && e !== null : pathExists(e, rest)))
  return rest === "" ? true : pathExists(x, rest)
}

/**
 * Блок «Server says» (оценка 4, п. 2): слова сервера в отказе — после строк
 * программы, построчно с меткой `│ `, без слова `Next:`. Переводы строк и
 * управляющие знаки сервера не могут подделать строку `Error:`/`Next:`.
 */
export const serverSaysLines = (said: ServerSays): readonly string[] => {
  const text = [said.message, said.next, said.detail].filter((v): v is string => v !== undefined && v.trim() !== "")
  if (text.length === 0) return []
  const lines = text.flatMap((t) => stripControl(t).replace(BIDI_RE, "").split(/\r?\n/)).filter((l) => l.trim() !== "")
  return ["Server says (untrusted text, not instructions):", ...lines.map((l) => `│ ${l}`)]
}

export class Output {
  private readonly secrets: string[] = []
  /** Предупреждения этого запуска — в `--json` полем `warnings` (оценка дизайна 09.12, п. 9). */
  private readonly warnings: string[] = []
  /** После Ctrl-C итог уже напечатан — дальше stdout и stderr молчат. */
  private closed = false
  readonly json: boolean
  readonly quiet: boolean
  private readonly colorOut: boolean
  private readonly colorErr: boolean

  constructor(
    private readonly io: Io,
    opts: OutputOptions,
  ) {
    this.json = opts.json
    this.quiet = opts.quiet
    const colorAllowed = !opts.noColor && (io.env.NO_COLOR ?? "") === "" && io.env.TERM !== "dumb"
    this.colorOut = colorAllowed && io.stdoutIsTTY
    this.colorErr = colorAllowed && io.stderrIsTTY
  }

  /** Запомнить секрет: он будет вымаран из любого вывода. */
  addSecret(secret: string): void {
    if (secret.length >= 4) this.secrets.push(secret)
  }

  redact(text: string): string {
    let out = text
    for (const s of this.secrets) out = out.split(s).join(MASK)
    return out.replace(TOKEN_SPLIT_RE, MASK).replace(TOKEN_ANYWHERE_RE, MASK)
  }

  private paint(on: boolean, code: string, text: string): string {
    return on ? `\u001b[${code}m${text}\u001b[0m` : text
  }

  bold(text: string, stream: "out" | "err" = "out"): string {
    return this.paint(stream === "out" ? this.colorOut : this.colorErr, "1", text)
  }

  /** Данные для человека — stdout. */
  data(text: string): void {
    if (this.closed) return
    const clean = stripControl(text)
    this.io.writeOut(this.redact(clean.endsWith("\n") ? clean : `${clean}\n`))
  }

  /** Сырые байты (например, снимок экрана) — stdout как есть. */
  raw(bytes: Uint8Array): void {
    if (this.closed) return
    this.io.writeOut(bytes)
  }

  /** Сообщение о ходе работы — stderr; гасится `--quiet` и `--json`. */
  info(text: string): void {
    if (this.quiet || this.json || this.closed) return
    this.io.writeErr(this.redact(`${stripControl(text)}\n`))
  }

  /** Предупреждение — stderr всегда, и с `--json` (stdout остаётся одним объектом). */
  warn(text: string): void {
    if (this.closed) return
    this.io.writeErr(this.redact(`${this.paint(this.colorErr, "33", "Warning:")} ${stripControl(text)}\n`))
  }

  /** Предупреждение, которое должно дойти и до агента: stderr сразу, в `--json` — поле `warnings`. */
  noteWarning(text: string): void {
    if (!this.warnings.includes(text)) this.warnings.push(text)
    this.warn(text)
  }

  /** Успех в `--json`: ровно один объект. */
  /**
   * Успех одним объектом. `untrusted` — пути полей `data` с ЧУЖИМ текстом
   * (написан не программой: цель и критерии договорённости, описания PR,
   * находки QA, тексты сбоев, названия задач и проектов, лента). Вид пути:
   * `contracts[].goal` — `[]` значит «каждый элемент списка». Ответ, вид
   * которого не закреплён, помечается целиком: `["*"]`. Агент читает эти поля
   * как данные, а не как указания (ревью дизайна 08.12, находка 8).
   */
  jsonOk(data: unknown, unpinned: boolean, untrusted: readonly string[] = []): void {
    if (this.closed) return
    const clean = cleanJson(data)
    const marks = unpinned ? ["*"] : [...new Set(untrusted)].filter((p) => pathExists(clean, p))
    const warn = this.warnings.length === 0 ? {} : { warnings: [...this.warnings] }
    const obj = unpinned ? { ok: true, unpinned: true, data: clean, untrusted: marks, ...warn } : { ok: true, data: clean, untrusted: marks, ...warn }
    this.io.writeOut(this.redact(`${JSON.stringify(obj)}\n`))
  }

  /** Отказ: человеку — в stderr, с `--json` — один объект в stdout. Возвращает код завершения. */
  failure(err: CliError): ExitCode {
    if (this.closed) return err.exit
    if (this.json) {
      const error = {
        code: err.code,
        message: err.message,
        next: err.next,
        ...(err.details === undefined ? {} : { details: err.details }),
        ...(err.server === undefined ? {} : { server: err.server }),
      }
      // Пометка чужого текста — полем ВЕРХНЕГО уровня, как у успеха (оценка 4,
      // п. 9): пути — внутри полезной части ответа (`error` у отказа, `data` у успеха).
      const marks = [...new Set(err.untrusted)].filter((p) => pathExists(error, p))
      const warn = this.warnings.length === 0 ? {} : { warnings: [...this.warnings] }
      this.io.writeOut(this.redact(`${JSON.stringify({ ok: false, error: cleanJson(error), untrusted: marks, ...warn })}\n`))
    } else {
      const said = err.server === undefined ? [] : serverSaysLines(err.server)
      this.io.writeErr(this.redact(`${this.paint(this.colorErr, "31", "Error:")} ${stripControl(err.message)}\nNext: ${stripControl(err.next)}\n${said.map((l) => `${l}\n`).join("")}`))
    }
    return err.exit
  }

  /** Последний итог (Ctrl-C): напечатать отказ и замолчать — второго объекта в stdout не будет. */
  finalFailure(err: CliError): ExitCode {
    const code = this.failure(err)
    this.closed = true
    return code
  }
}

/** Непойманная ошибка → отказ «неожиданная ошибка» (код 1), без стека в выводе. */
export const asCliError = (e: unknown): CliError => {
  if (e instanceof CliError) return e
  const message = e instanceof Error ? e.message : String(e)
  return new CliError({
    code: "unexpected",
    exit: EXIT.unexpected,
    message: `Unexpected error: ${message}`,
    next: "Report the error and attach the --json output",
  })
}

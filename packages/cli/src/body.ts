/**
 * Тело запроса из флагов: `--data '<JSON>'`, `--data @файл` (`@-` — stdin),
 * `--from-file <файл>` (`-` — stdin), `--field поле=значение` (значение
 * true/false/null/число понимается как есть, иначе строка),
 * `--raw-field поле=значение` (всегда строка), `--not-a-secret`.
 * Поле через точку — вложенное: `--field payload.acceptance.way=self`.
 *
 * Секреты — только файлом или через stdin: у записей подключений и секретов
 * `--data '<JSON>'` и `--field` в аргументах запрещены (аргументы видны в
 * списке процессов). Текст ошибки разбора не цитирует тело — в нём может быть
 * секрет.
 */
import { readFile } from "node:fs/promises"
import { flagBool, flagList, flagString, type Ctx } from "./command.js"
import { isRecord } from "./contract.js"
import { CliError, EXIT, usageError } from "./errors.js"

const readSource = async (ctx: Ctx, path: string): Promise<string> => {
  if (path === "-") return ctx.io.readStdin()
  try {
    return await readFile(path, "utf8")
  } catch {
    throw new CliError({ code: "file-not-readable", exit: EXIT.usage, message: `Could not read the file ${path}`, next: "Check the file path" })
  }
}

const typed = (raw: string): unknown => {
  if (raw === "true") return true
  if (raw === "false") return false
  if (raw === "null") return null
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw)
  return raw
}

/** Имена, через которые `--field` дотянулся бы до прототипа объекта. */
const FORBIDDEN_PARTS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"])

const setAt = (obj: Record<string, unknown>, path: string, value: unknown, command: string): void => {
  const parts = path.split(".")
  if (parts.some((p) => p === "" || FORBIDDEN_PARTS.has(p))) {
    throw usageError(`Field ${path}: empty parts and the names __proto__, constructor, prototype are not allowed`, command, "invalid-field")
  }
  let cur = obj
  for (const part of parts.slice(0, -1)) {
    const next = Object.hasOwn(cur, part) ? cur[part] : undefined
    if (next === undefined) {
      const created: Record<string, unknown> = {}
      cur[part] = created
      cur = created
    } else if (isRecord(next)) {
      cur = next
    } else {
      throw usageError(`Field ${path}: ${part} is already set to a non-object`, command)
    }
  }
  cur[parts[parts.length - 1] ?? path] = value
}

export interface BodyOptions {
  /** Можно ли тело аргументом (`--data '<JSON>'`, `--field`). У секретов — нельзя. */
  readonly allowInline: boolean
  readonly command: string
}

/** Тело из флагов; `undefined` — флагов тела нет. */
export const bodyFromFlags = async (ctx: Ctx, opts: BodyOptions): Promise<unknown> => {
  const data = flagString(ctx.values, "data")
  const fromFile = flagString(ctx.values, "from-file")
  const fields = flagList(ctx.values, "field")
  const rawFields = flagList(ctx.values, "raw-field")
  const notASecret = flagBool(ctx.values, "not-a-secret")
  if (data !== undefined && fromFile !== undefined) throw usageError("--data and --from-file cannot be combined: choose one", opts.command)

  const inline = data !== undefined && !data.startsWith("@")
  if (!opts.allowInline && (inline || fields.length > 0 || rawFields.length > 0)) {
    throw new CliError({
      code: "secret-as-argument",
      exit: EXIT.usage,
      message: "This writes a secret: the body cannot be passed as an argument, arguments are visible in the process list",
      next: `Pass the body as a file or via stdin: osina ${opts.command} --from-file <file> (or --from-file - < file)`,
    })
  }

  let text: string | undefined
  if (fromFile !== undefined) text = await readSource(ctx, fromFile)
  else if (data !== undefined) text = data.startsWith("@") ? await readSource(ctx, data.slice(1)) : data

  let body: unknown
  if (text !== undefined) {
    try {
      body = JSON.parse(text)
    } catch {
      throw usageError("The request body is not JSON (the body text is not shown: it may contain a secret)", opts.command, "invalid-json")
    }
  }
  if (fields.length === 0 && rawFields.length === 0 && !notASecret) return body

  if (body === undefined) body = {}
  if (!isRecord(body)) throw usageError("--field and --not-a-secret only extend an object body", opts.command)
  const obj = body
  const put = (spec: string, asString: boolean): void => {
    const eq = spec.indexOf("=")
    if (eq <= 0) throw usageError(`A field is set as field=value: ${spec}`, opts.command)
    const key = spec.slice(0, eq)
    const raw = spec.slice(eq + 1)
    setAt(obj, key, asString ? raw : typed(raw), opts.command)
  }
  for (const f of fields) put(f, false)
  for (const f of rawFields) put(f, true)
  if (notASecret) obj.secretConfirmed = true
  return obj
}

/** Общая подготовка команд, которые ходят на сервер: адрес, срок, ключ, проект. */
import { CLI_IDEMPOTENCY_KEY_RE } from "@self/shared"
import { DEFAULT_TIMEOUT_MS, flagString, parseDuration, type Ctx } from "./command.js"
import { assertTokenServer, cachedKeyFor, requireToken, resolveServer, resolveServerForToken, type CachedKey, type FoundToken } from "./config.js"
import { CliError, EXIT } from "./errors.js"
import { HttpClient } from "./http.js"
import type { Io } from "./io.js"

/** Клиент сервера. `server` — уже выбранный адрес (для запроса с ключом — `resolveServerForToken`). */
export const clientFor = (ctx: Ctx, server: string = resolveServer(ctx.io, flagString(ctx.values, "url"), ctx.config)): HttpClient => {
  const t = flagString(ctx.values, "timeout")
  const timeoutMs = t === undefined ? DEFAULT_TIMEOUT_MS : parseDuration(t)
  // Метка повтора записи (С5): своя — проверяется здесь, иначе новая на каждую запись.
  const idempotencyKey = flagString(ctx.values, "idempotency-key")
  if (idempotencyKey !== undefined && !CLI_IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
    throw new CliError({ code: "bad-idempotency-key", exit: EXIT.usage, message: "--idempotency-key: 8–200 Latin letters, digits and _ . : -", next: "Do not set the key; the program generates one itself" })
  }
  return new HttpClient(
    ctx.io,
    { server, timeoutMs, ...(idempotencyKey === undefined ? {} : { idempotencyKey }) },
    (text) => ctx.out.info(text),
  )
}

export interface Session {
  readonly client: HttpClient
  readonly found: FoundToken
  /** Сведения о ключе, сохранённые при прошлом `whoami`/`login` (если это тот же ключ). */
  readonly cached: CachedKey | null
  /** Предупреждение: в stderr сразу, в `--json` — полем `warnings`. */
  readonly warn: (text: string) => void
}

export const openSession = async (ctx: Ctx): Promise<Session> => {
  const found = await requireToken(ctx.io)
  ctx.out.addSecret(found.token)
  const client = clientFor(ctx, resolveServerForToken(ctx.io, flagString(ctx.values, "url"), ctx.config, found))
  assertTokenServer(found, client.server, ctx.config)
  return { client, found, cached: cachedKeyFor(ctx.config, found.token), warn: (text) => ctx.out.noteWarning(text) }
}

/** Привязка папки: `osina.project` в `.git/config` текущего репозитория. */
export const GIT_PROJECT_KEY = "osina.project"

/** Привязка читается только из настройки репозитория (`--local`): глобальная `~/.gitconfig` проект не задаёт. */
export const gitProject = async (io: Io): Promise<string | null> => {
  const r = await io.exec("git", ["-C", io.cwd, "config", "--local", "--get", GIT_PROJECT_KEY])
  const v = r.stdout.trim()
  return r.code === 0 && v !== "" ? v : null
}

/** Проект: `--project` → `OSINA_PROJECT` → привязка папки → отказ (код 2). */
export const resolveProject = async (io: Io, flag: string | undefined): Promise<string> => {
  if (flag !== undefined && flag !== "") return flag
  const env = io.env.OSINA_PROJECT
  if (env !== undefined && env !== "") return env
  const linked = await gitProject(io)
  if (linked !== null) return linked
  throw new CliError({
    code: "project-required",
    exit: EXIT.usage,
    message: "No project given",
    next: "Pass --project <id> or link the folder: osina link <id>",
  })
}
